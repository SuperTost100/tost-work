import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { createMemoryApi } from "@/lib/memoryApi";
import { useSkillEdits } from "@/lib/useSkillEdits";
import { Root } from "@/Root";
import { Skills } from "./Skills";

/** Skills with the edits the app keeps above it. */
function Page(props: Omit<Parameters<typeof Skills>[0], "edits">) {
  return <Skills {...props} edits={useSkillEdits(props.api, "New skill")} />;
}

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (name: string | RegExp) => {
  const target = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(target);
  });
};

/** Presses a button in the confirmation card. */
const answer = async (name: string) => {
  const card = await screen.findByRole("alertdialog");
  await act(async () => {
    fireEvent.click(within(card).getByRole("button", { name }));
  });
};

afterEach(() => vi.restoreAllMocks());

/** The formatted editor, once it has started. */
const stepsBox = async (name = "What to do") => {
  const box = await screen.findByRole("textbox", { name });
  await waitFor(() => expect(box.getAttribute("contenteditable")).not.toBeNull());
  return box;
};

/** Puts text in the formatted editor as a paste does, formatting included. */
const typeSteps = async (html: string) => {
  const box = await stepsBox();
  // The plain-text copy a paste also carries, read the way a browser reads it.
  const text = new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
  await act(async () => {
    fireEvent.paste(box, {
      clipboardData: {
        types: ["text/html", "text/plain"],
        getData: (type: string) => (type === "text/html" ? html : text),
      },
    });
  });
};

describe("skills", () => {
  it("starts empty, makes a skill, edits and saves it", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Skills");
    expect(await screen.findByText("No skills yet.")).toBeTruthy();

    await click("Write it yourself");
    const name = await screen.findByLabelText("Skill name");
    expect((name as HTMLInputElement).value).toBe("New skill");
    // Nothing changed yet, so there's nothing to save.
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);

    fireEvent.change(name, { target: { value: "Proposal writer" } });
    fireEvent.change(screen.getByLabelText("When to use it"), { target: { value: "A client asks for a proposal." } });
    await typeSteps("<ol><li><p>Read the call <strong>notes</strong>.</p></li></ol>");
    await click("Save");
    // Saved as Markdown, with the bold kept.
    expect((await api.skills.list()).find((s) => s.id === "proposal-writer")?.steps).toBe(
      "1. Read the call **notes**.",
    );

    expect((await api.skills.list()).filter((s) => !s.builtIn)).toMatchObject([
      { id: "proposal-writer", title: "Proposal writer", description: "A client asks for a proposal." },
    ]);
    expect(screen.getByRole("button", { name: "Proposal writer" }).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
    // The blank skill wasn't a version, so the first save is version 1.
    expect(screen.getByText(/^Version 1/)).toBeTruthy();
  });

  /** The page's New skill button, which the new skill's own row in the list shares its name with. */
  const newSkill = async () => {
    const button = (await screen.findAllByRole("button", { name: /^New skill/ })).find((b) =>
      b.classList.contains("btn"),
    );
    if (!button) throw new Error("No New skill button");
    await act(async () => {
      fireEvent.click(button);
    });
  };
  const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
  const own = async (api: ReturnType<typeof createMemoryApi>) =>
    (await api.skills.list()).filter((s) => !s.builtIn).map((s) => s.title);

  it("keeps a new skill as a draft while the user opens other skills and sections, and saves it only on Save", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Old one", { description: "An old thing." });
    render(<Root api={api} />);
    await click("Skills");
    await newSkill();
    fireEvent.click(screen.getByRole("radio", { name: "Write it yourself" }));
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    fireEvent.change(field("When to use it"), { target: { value: "An invoice is late." } });
    await typeSteps("<p>Write politely.</p>");
    await click("Add a file");
    expect(await screen.findByText("letter-bank.docx")).toBeTruthy();

    // No question on the way out, nothing in the user's skills, and the draft in the list.
    await click(/^Old one/);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(field("Skill name").value).toBe("Old one");
    expect(await own(api)).toEqual(["Old one"]);
    await click("New task");
    await click("Skills");
    expect(field("Skill name").value).toBe("Old one");
    await click(/^Reminders\s*Draft/);
    expect(field("When to use it").value).toBe("An invoice is late.");
    await waitFor(async () => expect((await stepsBox()).textContent).toContain("Write politely."));

    await click("Save");
    expect((await api.skills.list()).find((s) => s.title === "Reminders")).toMatchObject({
      description: "An invoice is late.",
      steps: "Write politely.",
      files: ["letter-bank.docx"],
    });
    expect(screen.queryByText("Draft")).toBeNull();
    expect(await api.skills.unsaved()).toBeNull();
  });

  it("has one new skill at a time: New skill leads back to it, and Delete the draft frees the place", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Old one");
    render(<Root api={api} />);
    await click("Skills");
    // One left empty goes by itself, so New skill starts another with no message.
    await newSkill();
    await click(/^Old one/);
    expect(screen.queryByText("Draft")).toBeNull();
    await newSkill();
    expect(screen.queryByText(/already have a new skill/)).toBeNull();
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    await click(/^Old one/);
    await newSkill();
    expect(field("Skill name").value).toBe("Reminders");
    expect(screen.getByText(/^You already have a new skill in progress/)).toBeTruthy();
    await click("Delete the draft");
    await answer("Delete");
    await waitFor(() => expect(field("Skill name").value).toBe("Old one"));
    await newSkill();
    expect(field("Skill name").value).toBe("New skill");
    expect(await own(api)).toEqual(["Old one"]);
  });

  it("brings the new skill back in a window opened again", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Old one");
    const view = render(<Root api={api} />);
    await click("Skills");
    await newSkill();
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    await waitFor(async () => expect(await api.skills.unsaved()).toContain("Reminders"));
    view.unmount();
    // What the closed window left can come after the list of skills.
    const { unsaved } = api.skills;
    vi.spyOn(api.skills, "unsaved").mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return unsaved();
    });
    render(<Root api={api} />);
    await click("Skills");
    // Until it's back, nothing on the page can start another new skill over it.
    expect(screen.queryByRole("button", { name: /^New skill/ })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(((await screen.findByLabelText("Skill name")) as HTMLInputElement).value).toBe("Reminders");
  });

  it("starts no new skill over the one coming back, also after a skill was dropped on the page", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const view = render(<Root api={api} />);
    await click("Skills");
    await click("Write it yourself");
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    await waitFor(async () => expect(await api.skills.unsaved()).toContain("Reminders"));
    view.unmount();
    const left = await api.skills.unsaved();
    let release = (_: string | null) => {};
    vi.spyOn(api.skills, "unsaved").mockReturnValue(new Promise((resolve) => (release = resolve)));
    const { container } = render(<Root api={api} />);
    await click("Skills");
    const files = [new File(["x"], "minutes.zip")];
    await act(async () => {
      fireEvent.drop(container.querySelector(".main") as HTMLElement, { dataTransfer: { types: ["Files"], files } });
    });
    await waitFor(async () => expect(await own(api)).toEqual(["minutes"]));
    expect(screen.queryByRole("button", { name: /^New skill/ })).toBeNull();
    await act(async () => release(left));
    await click(/^Reminders/);
    expect(field("Skill name").value).toBe("Reminders");
  });

  it("brings a saved skill's unsaved changes back in a window opened again", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Brand voice");
    await api.skills.create("Price table");
    const view = render(<Root api={api} />);
    await click("Skills");
    await click(/^Price table/);
    fireEvent.change(field("Skill name"), { target: { value: "Prices" } });
    await waitFor(async () => expect(await api.skills.unsaved()).toContain("Prices"));
    view.unmount();
    render(<Root api={api} />);
    await click("Skills");
    expect(((await screen.findByLabelText("Skill name")) as HTMLInputElement).value).toBe("Prices");
    await click("Save");
    await waitFor(async () => expect((await own(api)).sort()).toEqual(["Brand voice", "Prices"]));
    // Nothing is left to bring back.
    expect(await api.skills.unsaved()).toBeNull();
  });

  it("takes a file off the new skill before it's saved", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Old one");
    render(<Root api={api} />);
    await click("Skills");
    await newSkill();
    fireEvent.click(screen.getByRole("radio", { name: "Write it yourself" }));
    await click("Add a file");
    expect(await screen.findByText("letter-bank.docx")).toBeTruthy();
    await click("Remove letter-bank.docx");
    expect(screen.queryByText("letter-bank.docx")).toBeNull();
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    await click("Save");
    expect((await api.skills.list()).find((s) => s.title === "Reminders")?.files).toEqual([]);
  });

  it("saves the new skill once, and keeps what's typed or opened while it's being saved", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Old one");
    render(<Root api={api} />);
    await click("Skills");
    await newSkill();
    fireEvent.click(screen.getByRole("radio", { name: "Write it yourself" }));
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    const create = api.skills.create;
    let answer = () => {};
    const asked = vi.spyOn(api.skills, "create").mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => {
        answer = resolve;
      });
      return create(...args);
    });
    await click("Save");
    // Emptied again while it's being saved, it still isn't free for another new skill.
    fireEvent.change(field("Skill name"), { target: { value: "New skill" } });
    await newSkill();
    expect(screen.getByText(/^You already have a new skill in progress/)).toBeTruthy();
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    fireEvent.change(field("When to use it"), { target: { value: "Typed meanwhile." } });
    // What the save has already taken can't change until it's done.
    for (const name of ["Delete the draft", "Add a file"])
      expect(screen.getByRole("button", { name }).hasAttribute("disabled")).toBe(true);
    // Leaving Skills and coming back finds the save still on its way.
    await click("New task");
    await click("Skills");
    expect((await screen.findByRole("button", { name: "Save" })).hasAttribute("disabled")).toBe(true);
    await act(async () => answer());
    await waitFor(() => expect(screen.queryByText("Draft")).toBeNull());
    expect(asked).toHaveBeenCalledTimes(1);
    // It's the saved skill now, in the list, with the text typed meanwhile as a change to save.
    expect(await screen.findByRole("button", { name: /^Reminders/ })).toBeTruthy();
    expect(field("Skill name").value).toBe("Reminders");
    expect(field("When to use it").value).toBe("Typed meanwhile.");
    expect(screen.getByRole("img", { name: "Unsaved changes" })).toBeTruthy();
  });

  it("keeps the draft when saving it fails", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Old one");
    render(<Root api={api} />);
    await click("Skills");
    await newSkill();
    fireEvent.change(field("Skill name"), { target: { value: "Reminders" } });
    vi.spyOn(api.skills, "create").mockRejectedValueOnce(new Error("The disk is full"));
    await click("Save");
    expect(await screen.findByText(/The disk is full/)).toBeTruthy();
    expect(field("Skill name").value).toBe("Reminders");
    await click("Save");
    await waitFor(async () => expect((await own(api)).sort()).toEqual(["Old one", "Reminders"]));
  });

  it("keeps a skill's unsaved changes while another is open, and deletes a skill once confirmed", async () => {
    const api = createMemoryApi();
    await api.skills.create("Brand voice", { description: "A text for clients." });
    await api.skills.create("Price table", { description: "A client asks for prices." });
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");

    fireEvent.change(field("When to use it"), { target: { value: "Changed" } });
    await click(/^Price table/);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(field("When to use it").value).toBe("A client asks for prices.");
    expect(screen.getAllByRole("img", { name: "Unsaved changes" })).toHaveLength(1);
    await click(/^Brand voice/);
    expect(field("When to use it").value).toBe("Changed");
    expect((await api.skills.list()).find((s) => s.title === "Brand voice")?.description).toBe("A text for clients.");
    await click("Save");
    expect(screen.queryByRole("img", { name: "Unsaved changes" })).toBeNull();
    await click(/^Price table/);

    await click("Add a file");
    expect(await screen.findByText("template.docx")).toBeTruthy();

    // Delete is in the skill's … menu, as for a task.
    api.pickInMenu("delete");
    await click("More for Price table");
    const ask = await screen.findByRole("alertdialog");
    expect(within(ask).getByText('Delete "Price table"?')).toBeTruthy();
    expect(within(ask).getByText("Its folder goes to the Trash.")).toBeTruthy();
    // Cancel keeps it.
    await answer("Cancel");
    expect((await api.skills.list()).filter((s) => !s.builtIn)).toHaveLength(2);
    await click("More for Price table");
    await answer("Delete");
    await waitFor(async () =>
      expect((await api.skills.list()).filter((s) => !s.builtIn).map((s) => s.title)).toEqual(["Brand voice"]),
    );
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Brand voice");
  });

  it("opens the same menu on right-click, and Rename puts the cursor in the name", async () => {
    const api = createMemoryApi();
    await api.skills.create("Brand voice");
    await api.skills.create("Price table");
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");

    api.pickInMenu("rename");
    const row = screen.getByRole("button", { name: "Price table" });
    await act(async () => {
      fireEvent.contextMenu(row);
    });
    const name = screen.getByLabelText("Skill name") as HTMLInputElement;
    expect(name.value).toBe("Price table");
    expect(document.activeElement).toBe(name);

    // Deleting a skill that isn't open leaves the open one on screen.
    api.pickInMenu("delete");
    await act(async () => {
      fireEvent.contextMenu(screen.getByRole("button", { name: "Brand voice" }));
    });
    await answer("Delete");
    expect((await api.skills.list()).filter((s) => !s.builtIn).map((s) => s.title)).toEqual(["Price table"]);
    expect(name.value).toBe("Price table");
  });

  it("exports a skill as a .zip from its menu, and shows an error the way other actions do", async () => {
    const api = createMemoryApi();
    const brand = await api.skills.create("Brand voice");
    await api.skills.create("Price table");
    const exported = vi.fn(async (_id: string) => {});
    api.skills.exportZip = exported;
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");

    api.pickInMenu("export");
    await click("More for Brand voice");
    expect(exported).toHaveBeenCalledTimes(1);
    expect(exported).toHaveBeenCalledWith(brand.id);

    api.skills.exportZip = async () => {
      throw new Error("The disk is full");
    };
    await click("More for Brand voice");
    expect(await screen.findByText(/The disk is full/)).toBeTruthy();
  });

  it("moves the editor off a skill that was opened while it was being deleted", async () => {
    const api = createMemoryApi();
    await api.skills.create("Brand voice");
    await api.skills.create("Price table");
    const realRemove = api.skills.remove;
    let finish = () => {};
    api.skills.remove = (id) =>
      new Promise((resolve) => {
        finish = () => void realRemove(id).then(resolve);
      });
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");

    api.pickInMenu("delete");
    await click("More for Price table");
    await answer("Delete");
    await click("Price table");
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Price table");
    await act(async () => finish());
    expect(screen.queryByRole("button", { name: "Price table" })).toBeNull();
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Brand voice");
  });

  it("keeps the editor on a skill that's still there when two deletes finish together", async () => {
    const api = createMemoryApi();
    await api.skills.create("Brand voice");
    await api.skills.create("Price table");
    await api.skills.create("Zoom notes");
    const realRemove = api.skills.remove;
    const pending: (() => Promise<void>)[] = [];
    api.skills.remove = (id) =>
      new Promise((resolve) => {
        pending.push(() => realRemove(id).then(resolve));
      });
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");
    // Brand voice is open; delete it and the next one, then let both finish at once.
    api.pickInMenu("delete");
    await click("More for Brand voice");
    await answer("Delete");
    await click("More for Price table");
    await answer("Delete");
    await act(async () => {
      await Promise.all(pending.map((finish) => finish()));
    });
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Zoom notes");
  });

  it("shows the built-in guides read-only, and Duplicate makes an editable copy", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Skills");
    // With none of their own yet, the page invites the user to make one, and lists the guides.
    expect(await screen.findByText("No skills yet.")).toBeTruthy();
    await click("Word documents");
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByText("Comes with Tost Work · read-only")).toBeTruthy();
    await click("Duplicate to edit");
    const name = screen.getByLabelText("Skill name") as HTMLInputElement;
    expect(name.readOnly).toBe(false);
    expect((await api.skills.list()).filter((s) => !s.builtIn).map((s) => s.id)).toEqual(["word-documents-copy"]);
  });

  it("lists the guides again in the new language when it changes while Skills is open", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Skills");
    await click("Word documents");
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Word documents");

    await act(async () => api.changeSettings({ language: "it" }));
    // The open guide changes too: its name, its description and its steps.
    await click("Documenti Word");
    expect(screen.queryByRole("button", { name: "Word documents" })).toBeNull();
    await waitFor(() =>
      expect((screen.getByLabelText("Nome della skill") as HTMLInputElement).value).toBe("Documenti Word"),
    );
    expect((screen.getByLabelText("Quando usarla") as HTMLTextAreaElement).value).toMatch(/^Crea o modifica/);
    // The steps' editor is named in the new language too.
    expect((await stepsBox("Cosa fare")).textContent).toMatch(/^Chi lavora in azienda/);

    await act(async () => api.changeSettings({ language: "en" }));
    await click("Word documents");
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Word documents");
  });

  it("keeps the newest language when the first list comes back after the one for a language change", async () => {
    const api = createMemoryApi();
    const list = api.skills.list;
    let hold = true;
    let release = () => {};
    api.skills.list = async () => {
      const result = await list();
      if (hold) {
        hold = false;
        await new Promise<void>((done) => {
          release = done;
        });
      }
      return result;
    };
    render(<Root api={api} />);
    await click("Skills");
    await act(async () => api.changeSettings({ language: "it" }));
    await screen.findByRole("button", { name: "Documenti Word" });
    // The English list, asked for first, comes back last.
    await act(async () => release());
    expect(screen.getByRole("button", { name: "Documenti Word" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Word documents" })).toBeNull();
  });

  it("keeps the user's own skills, and what is typed in the open one, when the language changes", async () => {
    const api = createMemoryApi();
    await api.skills.create("Brand voice");
    render(<Root api={api} />);
    await click("Skills");
    fireEvent.change(await screen.findByLabelText("Skill name"), { target: { value: "Brand voice 2" } });

    await act(async () => api.changeSettings({ language: "it" }));
    await screen.findByRole("button", { name: "Documenti Word" });
    expect((screen.getByLabelText("Nome della skill") as HTMLInputElement).value).toBe("Brand voice 2");
    expect(screen.getByRole("button", { name: "Salva" }).hasAttribute("disabled")).toBe(false);
  });

  it("makes a copy of a guide in Italian with the Italian steps", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, language: "it" });
    render(<Root api={api} />);
    await click("Skill");
    expect(await screen.findByText("Ancora nessuna skill.")).toBeTruthy();
    await click("Documenti Word");
    await click("Duplica per modificarla");
    const [copy] = (await api.skills.list()).filter((s) => !s.builtIn);
    expect(copy).toMatchObject({ id: "documenti-word-copia", title: "Documenti Word (copia)" });
    expect(copy?.steps).toMatch(/^Chi lavora in azienda/);
  });

  it("keeps a version on each save, and puts an old one back once confirmed", async () => {
    const api = createMemoryApi();
    const made = await api.skills.create("Proposal writer");
    await api.skills.save(made.id, { title: "Proposal writer", description: "", steps: "Read the notes." });
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");
    await typeSteps("<p>Round prices.</p>");
    // Versions save on their own: there's no note to write.
    expect(screen.queryByLabelText("What changed, if you like")).toBeNull();
    await click("Save");
    await waitFor(() => expect(document.querySelector(".vers .current")?.textContent).toMatch(/^v2/));
    expect(screen.getByText(/^Version 2/)).toBeTruthy();

    await click("Restore v1");
    const card = await screen.findByRole("alertdialog");
    expect(within(card).getByText("Put version 1 back?")).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Restore" }).classList.contains("danger")).toBe(true);
    await answer("Cancel");
    expect(screen.getByText(/^Version 2/)).toBeTruthy();
    await click("Restore v1");
    await answer("Restore");
    await waitFor(async () => expect((await stepsBox()).textContent).toBe("Read the notes."));
    // v1 is current again, with v2 still there to put back.
    expect(await screen.findByText(/^Version 1/)).toBeTruthy();
    expect(document.querySelector(".vers .current")?.textContent).toMatch(/^v1/);
    expect(screen.getByRole("button", { name: "Restore v2" })).toBeTruthy();
    expect(screen.queryByText(/^v3/)).toBeNull();
  });

  it("imports a skill, and says how many tasks used it", async () => {
    const api = createMemoryApi();
    const tasks = [{ skillsUsed: ["meeting-notes"] }, { skillsUsed: ["meeting-notes", "@word", "word"] }] as never[];
    render(
      <ConfirmProvider>
        <Page api={api} tasks={tasks} />
      </ConfirmProvider>,
    );
    await click("Import a skill");
    expect(((await screen.findByLabelText("Skill name")) as HTMLInputElement).value).toBe("Meeting notes");
    expect(screen.getByText("Version 1 · used 2 times · Available in every project")).toBeTruthy();
  });

  it("imports every skill dropped on the page, and opens the last one", async () => {
    const api = createMemoryApi();
    const imported: (File | undefined)[] = [];
    const realImport = api.skills.import;
    api.skills.import = (dropped) => {
      imported.push(dropped);
      return realImport(dropped);
    };
    render(
      <ConfirmProvider>
        <Page api={api} />
      </ConfirmProvider>,
    );
    const page = (await screen.findByRole("button", { name: "Import a skill" })).closest(".main") as HTMLElement;
    const files = [new File(["zip"], "brief.zip"), new File([""], "quotes")];
    const dataTransfer = { types: ["Files"], files, dropEffect: "none" };
    fireEvent.dragOver(page, { dataTransfer });
    expect(screen.getByText("Drop a skill's folder or a .zip to import it")).toBeTruthy();
    await act(async () => {
      fireEvent.drop(page, { dataTransfer });
    });
    expect(imported.map((f) => f?.name)).toEqual(["brief.zip", "quotes"]);
    expect(screen.queryByText("Drop a skill's folder or a .zip to import it")).toBeNull();
    expect(((await screen.findByLabelText("Skill name")) as HTMLInputElement).value).toBe("quotes");
    expect(screen.getAllByRole("button", { name: /^brief/ }).length).toBeGreaterThan(0);
  });

  it("imports the other dropped skills when one can't come in, and names the one that couldn't", async () => {
    const api = createMemoryApi();
    const realImport = api.skills.import;
    api.skills.import = (dropped) =>
      dropped?.name === "notes.txt" ? Promise.reject(new Error("That folder has no SKILL.md")) : realImport(dropped);
    render(
      <ConfirmProvider>
        <Page api={api} />
      </ConfirmProvider>,
    );
    const page = (await screen.findByRole("button", { name: "Import a skill" })).closest(".main") as HTMLElement;
    const files = [new File([""], "notes.txt"), new File(["zip"], "quotes.zip")];
    await act(async () => {
      fireEvent.drop(page, { dataTransfer: { types: ["Files"], files } });
    });
    expect(((await screen.findByLabelText("Skill name")) as HTMLInputElement).value).toBe("quotes");
    expect(screen.getByRole("alert").textContent).toBe("notes.txt: That folder has no SKILL.md");
  });

  it("makes one copy of a guide however often Duplicate is clicked while it works", async () => {
    const api = createMemoryApi();
    const realDuplicate = api.skills.duplicate;
    let finish = () => {};
    let calls = 0;
    api.skills.duplicate = (id) => {
      calls++;
      return new Promise((resolve) => {
        finish = () => void realDuplicate(id).then(resolve);
      });
    };
    render(<Root api={api} />);
    await click("Skills");
    await click("Word documents");
    const button = screen.getByRole("button", { name: "Duplicate to edit" });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await act(async () => finish());
    expect(calls).toBe(1);
  });
});

describe("a skill's text, formatted or in Markdown", () => {
  const STEPS =
    "## Prices\n\n* Always **without VAT**.\n\n<!-- To review in January -->\n\n<example>\n\nDear client.\n\n</example>";

  /** The app at a level, with one skill whose text has what the formatted view can't show. */
  const setUp = async (level: "beginner" | "intermediate", skillView: "formatted" | "markdown" = "formatted") => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, level, skillView });
    const made = await api.skills.create("Proposals");
    await api.skills.save(made.id, { title: "Proposals", description: "A client asks for a proposal.", steps: STEPS });
    const save = vi.spyOn(api.skills, "save");
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");
    return { api, save };
  };
  const pick = async (view: "Formatted" | "Markdown") => {
    const radio = await screen.findByRole("radio", { name: view });
    await act(async () => {
      fireEvent.click(radio);
    });
  };
  const markdownBox = () =>
    screen.findByRole("textbox", { name: "What to do, in Markdown" }) as Promise<HTMLTextAreaElement>;
  const saveButton = () => screen.getByRole("button", { name: "Save" });

  it("switches views without changing the text, and remembers the last view", async () => {
    const { api, save } = await setUp("intermediate");
    await stepsBox();
    expect(await screen.findByText(/^3 grey lines: they stay in the file as they are/)).toBeTruthy();
    await pick("Markdown");
    expect((await markdownBox()).value).toBe(STEPS);
    await pick("Formatted");
    await stepsBox();
    await pick("Markdown");
    expect((await markdownBox()).value).toBe(STEPS);
    expect(saveButton().hasAttribute("disabled")).toBe(true);
    expect(save).not.toHaveBeenCalled();
    await waitFor(async () => expect((await api.settings.get()).skillView).toBe("markdown"));
  });

  it("opens in the view used last", async () => {
    await setUp("intermediate", "markdown");
    expect((await markdownBox()).value).toBe(STEPS);
    expect((screen.getByRole("radio", { name: "Markdown" }) as HTMLInputElement).checked).toBe(true);
  });

  it("keeps a Markdown edit as typed, in the formatted view too and when saved", async () => {
    const { save } = await setUp("intermediate");
    await pick("Markdown");
    const edited = STEPS.replace("* Always", "* Always\n* Never by phone,");
    fireEvent.change(await markdownBox(), { target: { value: edited } });
    await pick("Formatted");
    const box = await stepsBox();
    await waitFor(() => expect(box.querySelectorAll("li")).toHaveLength(2));
    await click("Save");
    expect(save).toHaveBeenLastCalledWith("proposals", {
      title: "Proposals",
      description: "A client asks for a proposal.",
      steps: edited,
    });
  });

  it("saves an edit made in the formatted view with the grey lines unchanged", async () => {
    const { save } = await setUp("intermediate");
    await typeSteps("Net-");
    await click("Save");
    expect(save.mock.lastCall?.[1].steps).toBe(
      "## Net-Prices\n\n- Always **without VAT**.\n\n<!-- To review in January -->\n\n<example>\n\nDear client.\n\n</example>",
    );
  });

  it("leads from the line about the grey lines to the Markdown", async () => {
    await setUp("intermediate");
    await click("Open in Markdown");
    expect((await markdownBox()).value).toBe(STEPS);
  });

  it("has only the formatted view at Beginner, where the line doesn't lead to Markdown", async () => {
    await setUp("beginner", "markdown");
    await stepsBox();
    expect(screen.queryByRole("radiogroup", { name: "How to edit the text" })).toBeNull();
    expect(
      await screen.findByText("3 grey lines: the editor can't show them, and they stay in the file as they are."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open in Markdown" })).toBeNull();
  });
});

describe("a skill written by the AI", () => {
  const DRAFT = {
    title: "Payment reminders",
    description: "An invoice is past due.",
    steps: "1. Read the invoice.\n2. Write a polite reminder.",
    decided: ["a polite tone", "a reply within 7 days"],
    provider: "codex" as const,
  };
  /** The nth time the window asked the AI to write. */
  const nth = (api: ReturnType<typeof createMemoryApi>, n: number) => {
    const write = api.writes[n];
    if (!write) throw new Error(`No write number ${n}`);
    return write;
  };
  const describeBox = () => screen.findByRole("textbox", { name: "Describe the skill to the AI" });
  const describeIt = async (text: string) => {
    fireEvent.change(await describeBox(), { target: { value: text } });
  };
  const newSkill = async (settings: Parameters<typeof createMemoryApi>[0] = { name: "Giulia", setupDone: true }) => {
    const api = createMemoryApi(settings);
    await api.skills.create("Old one");
    render(<Root api={api} />);
    await click("Skills");
    await click("New skill");
    await screen.findByLabelText("Skill name");
    return api;
  };

  it("fills the fields as they arrive and saves nothing until Save", async () => {
    const api = await newSkill();
    // The write button waits for a description; an example gives one.
    expect(screen.getByRole("button", { name: "Write the skill" }).hasAttribute("disabled")).toBe(true);
    await click("Example: Payment reminders");
    expect((await describeBox()).getAttribute("value") ?? (await describeBox()).textContent).toContain("invoice");
    await click("Write the skill");
    expect(api.writes).toHaveLength(1);
    // Below Advanced the app picks the AI: nothing is sent, and there's no picker.
    expect(nth(api, 0).pick).toBeUndefined();
    expect(screen.queryByRole("button", { name: /AI that writes the skill/ })).toBeNull();
    expect(await screen.findByText("Starting the AI")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);

    await act(async () => nth(api, 0).progress({ ai: "ChatGPT", fields: { title: "Payment reminders" } }));
    expect(await screen.findByText('ChatGPT is writing "When to use it"')).toBeTruthy();
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Payment reminders");

    await act(async () => nth(api, 0).done(DRAFT));
    expect(await screen.findByText("Draft written by ChatGPT")).toBeTruthy();
    expect(
      screen.getByText("You hadn't said these, so the AI decided them: a polite tone and a reply within 7 days."),
    ).toBeTruthy();
    expect((screen.getByLabelText("When to use it") as HTMLTextAreaElement).value).toBe("An invoice is past due.");
    expect(screen.queryByRole("textbox", { name: "Describe the skill to the AI" })).toBeNull();
    // Still only a draft.
    expect((await own(api)).map((s) => s.title)).toEqual(["Old one"]);

    await click("Save");
    expect((await api.skills.list()).find((s) => s.title === "Payment reminders")).toMatchObject({
      description: "An invoice is past due.",
      steps: DRAFT.steps,
    });
    // A saved skill isn't empty any more, so neither the box nor the note comes back.
    expect(screen.queryByText("Draft written by ChatGPT")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Describe the skill to the AI" })).toBeNull();
  });

  it("keeps a name the user typed, and brings the box back with Rewrite and Discard the draft", async () => {
    const api = await newSkill();
    fireEvent.change(screen.getByLabelText("Skill name"), { target: { value: "Reminders" } });
    await describeIt("Remind clients about late invoices");
    await click("Write the skill");
    await act(async () => nth(api, 0).done(DRAFT));
    await screen.findByText("Draft written by ChatGPT");
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Reminders");

    await click("Rewrite");
    expect(((await describeBox()) as HTMLTextAreaElement).value).toBe("Remind clients about late invoices");
    expect(screen.queryByText("Draft written by ChatGPT")).toBeNull();
    await click("Write the skill");
    expect(api.writes).toHaveLength(2);
    await act(async () => nth(api, 1).done({ ...DRAFT, decided: [], provider: "claude" }));
    expect(await screen.findByText("Draft written by Claude")).toBeTruthy();
    expect(screen.queryByText(/so the AI decided them/)).toBeNull();

    await click("Discard the AI's text");
    expect(screen.queryByLabelText("When to use it")).toBeNull();
    expect(((await describeBox()) as HTMLTextAreaElement).value).toBe("Remind clients about late invoices");
  });

  it("stops, and says why a run failed with the description kept", async () => {
    const api = await newSkill();
    await describeIt("Something");
    await click("Write the skill");
    await click("Stop");
    expect(nth(api, 0).stopped).toBe(true);
    expect(await screen.findByRole("button", { name: "Write the skill" })).toBeTruthy();
    expect(screen.queryByText(/Draft written by/)).toBeNull();

    await click("Write the skill");
    await act(async () => nth(api, 1).fail("ChatGPT isn't reachable."));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The skill wasn't written, and your description is still here. ChatGPT isn't reachable.",
    );
    expect(((await describeBox()) as HTMLTextAreaElement).value).toBe("Something");
    // Changing the description clears the old failure.
    await describeIt("Something else");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("goes on writing while the user opens another skill or section, and fills the draft it was asked for", async () => {
    const api = await newSkill();
    await describeIt("Something");
    await click("Write the skill");
    await click(/^Old one/);
    expect(nth(api, 0).stopped).toBe(false);
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe("Old one");
    // One skill at a time.
    await describeIt("Something else");
    expect(screen.getByText('The AI is writing "New skill". It can write this one once it\'s done.')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Write the skill" }).hasAttribute("disabled")).toBe(true);
    await click("New task");
    await act(async () => nth(api, 0).done(DRAFT));
    await click("Skills");
    expect(((await describeBox()) as HTMLTextAreaElement).value).toBe("Something else");
    await click(/^Payment reminders\s*Draft/);
    expect(screen.getByText("Draft written by ChatGPT")).toBeTruthy();
    expect((screen.getByLabelText("When to use it") as HTMLTextAreaElement).value).toBe(DRAFT.description);
  });

  it("stops writing a draft that's deleted", async () => {
    const api = await newSkill();
    await describeIt("Something");
    await click("Write the skill");
    await click("Delete the draft");
    await answer("Delete");
    expect(nth(api, 0).stopped).toBe(true);
    await act(async () => nth(api, 0).done(DRAFT));
    expect(screen.queryByText("Draft")).toBeNull();
  });

  it("asks who writes a new skill, and gives back the user's own text when the AI's is discarded", async () => {
    const api = await newSkill();
    // With the AI chosen there's only its box; by hand, only the fields.
    expect((screen.getByRole("radio", { name: "Have the AI write it" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText("When to use it")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Write it yourself" }));
    expect(screen.queryByRole("textbox", { name: "Describe the skill to the AI" })).toBeNull();
    fireEvent.change(screen.getByLabelText("When to use it"), { target: { value: "Mine" } });
    // The choice stays while the user types. Back to the AI, what's typed stays in sight, with a line about it.
    fireEvent.click(screen.getByRole("radio", { name: "Have the AI write it" }));
    expect((screen.getByLabelText("When to use it") as HTMLTextAreaElement).value).toBe("Mine");
    expect(screen.getByText(/^The AI's text takes the place of what's below/)).toBeTruthy();
    await describeIt("Something");
    await click("Write the skill");
    await act(async () => nth(api, 0).done(DRAFT));
    expect((screen.getByLabelText("When to use it") as HTMLTextAreaElement).value).toBe(DRAFT.description);
    await click("Discard the AI's text");
    expect((screen.getByLabelText("When to use it") as HTMLTextAreaElement).value).toBe("Mine");
  });

  it("writes a new skill from the page's invitation", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Skills");
    await describeIt("Minutes of our Monday meeting");
    await click("Write the skill");
    expect((await screen.findByLabelText("Skill name")) as HTMLInputElement).toBeTruthy();
    await waitFor(() => expect(api.writes).toHaveLength(1));
    await act(async () => nth(api, 0).done({ ...DRAFT, title: "Meeting minutes" }));
    expect(((await screen.findByLabelText("Skill name")) as HTMLInputElement).value).toBe("Meeting minutes");
    expect(screen.getByText("Draft written by ChatGPT")).toBeTruthy();
  });

  it("shows the steps read-only as soon as they arrive", async () => {
    const api = await newSkill();
    await describeIt("Something");
    await click("Write the skill");
    expect(screen.queryByRole("textbox", { name: "What to do" })).toBeNull();
    await act(async () =>
      nth(api, 0).progress({
        ai: "ChatGPT",
        fields: { title: DRAFT.title, description: DRAFT.description, steps: DRAFT.steps },
      }),
    );
    const steps = await stepsBox();
    await waitFor(() => expect(steps.textContent).toContain("Read the invoice."));
    expect(steps.getAttribute("contenteditable")).toBe("false");

    // After Stop the steps the AI sent are gone, because none of them were the user's.
    await click("Stop");
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "What to do" })).toBeNull());
    fireEvent.click(screen.getByRole("radio", { name: "Write it yourself" }));
    expect((await stepsBox()).textContent).not.toContain("invoice");
  });

  /** Skills with nothing open yet, and the description typed in the page's invitation. */
  const invited = async (api = createMemoryApi()) => {
    const shown = render(<Root api={api} />);
    await click("Skills");
    await describeIt("Minutes of our Monday meeting");
    return shown;
  };
  const own = async (api: ReturnType<typeof createMemoryApi>) => (await api.skills.list()).filter((s) => !s.builtIn);

  it("keeps the description and the reason in the new skill when the AI fails from the invitation", async () => {
    const api = createMemoryApi();
    await invited(api);
    await click("Write the skill");
    await act(async () => nth(api, 0).fail("ChatGPT isn't reachable."));
    expect((await screen.findByRole("alert")).textContent).toContain("ChatGPT isn't reachable.");
    expect(((await describeBox()) as HTMLTextAreaElement).value).toBe("Minutes of our Monday meeting");
    expect(await own(api)).toEqual([]);
    // Deleted, it leads back to the invitation.
    await click("Delete the draft");
    await answer("Delete");
    expect(await screen.findByText("No skills yet.")).toBeTruthy();
  });

  it("stops the AI when the window closes", async () => {
    const api = createMemoryApi();
    const { unmount } = await invited(api);
    await click("Write the skill");
    unmount();
    expect(nth(api, 0).stopped).toBe(true);
  });

  it("offers the AI to write with from Advanced, and the full list only at Expert", async () => {
    const advanced = await newSkill({ name: "Giulia", setupDone: true, level: "advanced" });
    const trigger = await screen.findByRole("button", { name: /AI that writes the skill: Thorough/ });
    await click("AI that writes the skill: Thorough");
    expect(await screen.findByRole("menuitemradio", { name: /Balanced/ })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Choose the model…" })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitemradio", { name: /Balanced/ }));
    });
    await describeIt("Something");
    await click("Write the skill");
    expect(nth(advanced, 0).pick).toEqual({ preset: "balanced" });
    expect(trigger).toBeTruthy();
  });

  it("offers the full list at Expert", async () => {
    await newSkill({ name: "Giulia", setupDone: true, level: "expert" });
    await click(/AI that writes the skill/);
    expect(await screen.findByRole("menuitem", { name: "Choose the model…" })).toBeTruthy();
  });
});

describe("a trial of a skill's draft", () => {
  /** A skill with steps, open in Skills. */
  const opened = async (settings: Parameters<typeof createMemoryApi>[0] = { name: "Giulia", setupDone: true }) => {
    const api = createMemoryApi(settings);
    const skill = await api.skills.create("Proposals");
    await api.skills.save(skill.id, { title: "Proposals", description: "A proposal.", steps: "1. Use the template." });
    render(<Root api={api} />);
    await click("Skills");
    await screen.findByLabelText("Skill name");
    return api;
  };
  const trialRun = (api: ReturnType<typeof createMemoryApi>, n: number) => {
    const run = api.trialRuns[n];
    if (!run) throw new Error(`No trial number ${n}`);
    return run;
  };
  const askBox = () => screen.getByRole("textbox", { name: "What to ask" }) as HTMLTextAreaElement;

  it("runs the skill as on screen, says up front that the AI asks nothing, and shows what it did", async () => {
    const api = await opened();
    // An unsaved change, which the trial uses.
    fireEvent.change(screen.getByLabelText("When to use it"), { target: { value: "A client asks for a proposal." } });
    await click("Try it");
    const column = await screen.findByRole("complementary", { name: "Trial" });
    expect(
      within(column).getByText(
        "In a trial the AI asks you nothing: it decides by itself and tells you what it decided.",
      ),
    ).toBeTruthy();
    // No file is needed, and the request says so until the user changes it.
    expect(askBox().value).toBe("Use this skill on an example you make up.");
    await click("Choose files…");
    expect(askBox().value).toBe("Use this skill on this file.");
    expect(within(column).getByText("letter-bank.docx")).toBeTruthy();

    await click("Start the trial");
    expect(trialRun(api, 0).input).toEqual({
      skillId: "proposals",
      draft: { title: "Proposals", description: "A client asks for a proposal.", steps: "1. Use the template." },
      files: ["/Users/giulia/Documents/letter-bank.docx"],
      ask: "Use this skill on this file.",
    });
    expect(await within(column).findByText("Starting the AI")).toBeTruthy();
    await act(async () =>
      trialRun(api, 0).update({ activity: [{ kind: "read", target: "letter-bank.docx", at: "", ids: ["c1"] }] }),
    );
    expect(within(column).queryByText("Starting the AI")).toBeNull();

    await act(async () =>
      trialRun(api, 0).update({
        status: "done",
        answer: "I wrote the proposal.",
        decided: [{ text: "The offer is valid for 30 days" }],
        made: ["/tmp/trial/files/Proposta.docx"],
        endedAt: new Date(Date.parse(trialRun(api, 0).trial.startedAt) + 48_000).toISOString(),
      }),
    );
    expect(await within(column).findByText("I wrote the proposal.")).toBeTruthy();
    expect(within(column).getByText("The offer is valid for 30 days")).toBeTruthy();
    expect(within(column).getByText("unsaved draft · GPT-6.1 Terra · 48 s")).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(column).getByRole("button", { name: "Open" }));
    });
    expect(trialRun(api, 0).opened).toEqual(["/tmp/trial/files/Proposta.docx"]);
    await click("Save a copy…");
    expect(await within(column).findByText("Saved in /Users/giulia/Desktop")).toBeTruthy();

    // A change to the skill afterwards marks the result as the earlier text's.
    fireEvent.change(screen.getByLabelText("When to use it"), { target: { value: "Something else." } });
    expect(within(column).getByText(/You changed the skill after this trial/)).toBeTruthy();
    // Trying again replaces the trial.
    await click("Try again");
    expect(trialRun(api, 0).discarded).toBe(true);
    expect(trialRun(api, 1).input.draft.description).toBe("Something else.");
    // Nothing of it is a task.
    expect(await api.tasks.list()).toEqual([]);
  });

  /** A trial started from an open skill and ended, having made one file. */
  const endedTrial = async (api: ReturnType<typeof createMemoryApi>, n: number) => {
    await act(async () =>
      trialRun(api, n).update({ status: "done", answer: "Done.", made: [`/tmp/t${n}/Proposta.docx`] }),
    );
    return screen.findByRole("complementary", { name: "Trial" });
  };

  it("takes the last file error away once the next try works", async () => {
    const api = await opened();
    await click("Try it");
    await click("Start the trial");
    const column = await endedTrial(api, 0);
    const saveCopy = api.trials.saveCopy;
    api.trials.saveCopy = async () => {
      throw new Error("The Desktop is full.");
    };
    await click("Save a copy…");
    expect((await within(column).findByRole("alert")).textContent).toContain("The Desktop is full.");
    api.trials.saveCopy = saveCopy;
    await click("Save a copy…");
    expect(await within(column).findByText("Saved in /Users/giulia/Desktop")).toBeTruthy();
    expect(within(column).queryByText("The Desktop is full.")).toBeNull();

    // Opening a file starts without the error of the one before.
    const open = api.trials.open;
    api.trials.open = async () => {
      throw new Error("No app opens it.");
    };
    await act(async () => {
      fireEvent.click(within(column).getByRole("button", { name: "Open" }));
    });
    expect(await within(column).findByText("No app opens it.")).toBeTruthy();
    api.trials.open = open;
    await act(async () => {
      fireEvent.click(within(column).getByRole("button", { name: "Open" }));
    });
    expect(within(column).queryByText("No app opens it.")).toBeNull();
  });

  it("doesn't show a save that finished after the next trial started as that trial's", async () => {
    const api = await opened();
    await click("Try it");
    await click("Start the trial");
    await endedTrial(api, 0);
    const saveCopy = api.trials.saveCopy;
    let finish = () => {};
    api.trials.saveCopy = (id) => new Promise((done) => (finish = () => done(saveCopy(id))));
    await click("Save a copy…");
    await click("Try again");
    const column = await endedTrial(api, 1);
    await act(async () => finish());
    expect(within(column).queryByText(/^Saved in/)).toBeNull();
  });

  it("frees Start when the user closes a trial that's still starting, and keeps a newer start waiting", async () => {
    const api = await opened();
    const start = api.trials.start;
    const letStart: (() => void)[] = [];
    api.trials.start = (input) => new Promise((done) => letStart.push(() => done(start(input))));
    const startButton = () => screen.getByRole("button", { name: "Start the trial" });
    await click("Try it");
    await click("Start the trial");
    await click("Close the trial");
    await click("Try it");
    expect(startButton().hasAttribute("disabled")).toBe(false);
    await click("Start the trial");
    // The closed trial's start answers now: the new one is still on its way.
    await act(async () => letStart[0]?.());
    expect(startButton().hasAttribute("disabled")).toBe(true);
    await act(async () => letStart[1]?.());
    api.trials.start = start;
    expect(await screen.findByText("Starting the AI")).toBeTruthy();
  });

  it("says why a trial stopped, and ends it when the user closes the column or leaves the skill", async () => {
    const api = await opened();
    await click("Try it");
    await click("Start the trial");
    await act(async () => trialRun(api, 0).update({ status: "failed", error: "ChatGPT isn't reachable." }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The trial stopped. ChatGPT isn't reachable. The skill and your files are as they were.",
    );
    await click("Try again");
    await click("Stop");
    expect(trialRun(api, 1).stopped).toBe(true);
    expect(await screen.findByText("You stopped the trial. The skill and your files are as they were.")).toBeTruthy();
    await click("Close the trial");
    expect(trialRun(api, 1).discarded).toBe(true);
    expect(screen.queryByRole("complementary", { name: "Trial" })).toBeNull();

    await click("Try it");
    await click("Start the trial");
    await click("New skill");
    expect(trialRun(api, 2).discarded).toBe(true);
  });

  it("lets the user choose the AI from Advanced, and runs on the app's choice below it", async () => {
    const below = await opened();
    await click("Try it");
    expect(screen.queryByRole("button", { name: /AI for the trial/ })).toBeNull();
    await click("Start the trial");
    expect(trialRun(below, 0).input.pick).toBeUndefined();
  });

  it("starts no trial while the AI writes the skill, from a trial column already open too", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.skills.create("Old one");
    render(<Root api={api} />);
    await click("Skills");
    await click("New skill");
    await click("Try it");
    fireEvent.change(await screen.findByRole("textbox", { name: "Describe the skill to the AI" }), {
      target: { value: "Remind clients about late invoices" },
    });
    await click("Write the skill");
    const start = screen.getByRole("button", { name: "Start the trial" });
    expect(start.hasAttribute("disabled")).toBe(true);
    await act(async () => {
      fireEvent.click(start);
    });
    expect(api.trialRuns).toEqual([]);
  });

  it("drops a trial that starts after its column closed, and keeps one when the skill gets a new name", async () => {
    const api = await opened();
    const release = api.holdTrialStarts();
    await click("Try it");
    await click("Start the trial");
    await click("Close the trial");
    await click("Try it");
    await act(async () => release());
    // The first trial answered after its column closed: it goes, and the open column stays empty.
    expect(trialRun(api, 0).discarded).toBe(true);
    const column = screen.getByRole("complementary", { name: "Trial" });
    expect(within(column).getByRole("button", { name: "Start the trial" })).toBeTruthy();

    const renamed = api.holdTrialStarts();
    await click("Start the trial");
    fireEvent.change(screen.getByLabelText("Skill name"), { target: { value: "Offers" } });
    await click("Save");
    await act(async () => renamed());
    expect(trialRun(api, 1).discarded).toBe(false);
    expect(await within(column).findByText("Starting the AI")).toBeTruthy();
  });

  it("marks the result as the earlier skill's when a file is added to the skill after the trial", async () => {
    const api = await opened();
    await click("Try it");
    await click("Start the trial");
    await act(async () => trialRun(api, 0).update({ status: "done", answer: "Done." }));
    const column = await screen.findByRole("complementary", { name: "Trial" });
    expect(within(column).queryByText(/You changed the skill after this trial/)).toBeNull();
    await click("Add a file");
    expect(await within(column).findByText(/You changed the skill after this trial/)).toBeTruthy();
  });

  it("sends the AI picked at Advanced", async () => {
    const api = await opened({ name: "Giulia", setupDone: true, level: "advanced" });
    await click("Try it");
    await click(/AI for the trial: Balanced/);
    await act(async () => {
      fireEvent.click(await screen.findByRole("menuitemradio", { name: /Thorough/ }));
    });
    await click("Start the trial");
    expect(trialRun(api, 0).input.pick).toEqual({ preset: "thorough" });
  });
});
