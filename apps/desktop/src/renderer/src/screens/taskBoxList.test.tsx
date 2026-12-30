import { EditorView } from "@milkdown/kit/prose/view";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { clearListings } from "@/lib/boxList";
import { createMemoryApi } from "@/lib/memoryApi";
import { clearUnsent } from "@/lib/useUnsent";
import { Root } from "@/Root";
import type { Settings } from "../../../shared/model";

const FOLDER = "/home/giulia/Ferraris";

/** Every editor view made, since the page itself doesn't lead to its view. */
let views: MockInstance;
beforeAll(() => {
  // jsdom lays nothing out, and the editor measures the caret to put the list by it.
  const none = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Object.assign(Range.prototype, { getClientRects: none, getBoundingClientRect: () => new DOMRect() });
  Object.assign(Element.prototype, { getClientRects: none });
});
beforeEach(() => {
  clearListings();
  clearUnsent();
  views = vi.spyOn(EditorView.prototype as unknown as { updatePluginViews: () => void }, "updatePluginViews");
});

const box = async () => {
  const el = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(".composer .ProseMirror[contenteditable=true]");
    if (!found) throw new Error("The task box's editor hasn't started");
    return found;
  });
  const view = views.mock.contexts.findLast((v) => (v as EditorView).dom === el) as EditorView;
  return { el, view };
};

/** Types a key at a time, through the editor's own input handling first, as the keyboard does. */
const type = async (text: string) => {
  const { view } = await box();
  await act(async () => {
    view.focus();
    for (const key of text) {
      const { from, to } = view.state.selection;
      const typed = () => view.state.tr.insertText(key, from, to);
      if (!view.someProp("handleTextInput", (f) => f(view, from, to, key, typed))) view.dispatch(typed());
    }
  });
};
const press = async (key: string, more: KeyboardEventInit = {}) => {
  const { el } = await box();
  await act(async () => {
    fireEvent.keyDown(el, { key, ...more });
  });
};
const list = () => screen.queryByRole("listbox");
const rows = () => screen.queryAllByRole("option").map((row) => row.textContent);
const text = async () => (await box()).el.textContent;

/** The button that turns deep research on and off, beside "+". */
const research = () => screen.getByRole("button", { name: "Deep research" });

const setup = async (project = true, settings: Partial<Settings> = {}) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, welcomed: __APP_VERSION__, ...settings });
  if (project) await api.projects.create({ name: "Ferraris", folder: FOLDER });
  const proposals = await api.skills.create("Sales proposals");
  await api.skills.create("Meeting minutes");
  api.folderFiles = ["listino 2027.xlsx", "Clienti/proposta.docx", "note.md"];
  render(<Root api={api} />);
  await box();
  return { api, proposals, start: vi.spyOn(api.tasks, "start") };
};

describe("the list in the task box", () => {
  it('opens only where "/" or "@" starts a word, and leaves what was typed alone', async () => {
    await setup();
    await type("il 24/12 a giulia@example.com in Documenti/2026");
    expect(list()).toBeNull();
    await type(" /");
    expect(list()).not.toBeNull();
    await type(" ");
    expect(list()).toBeNull();
    await type("@");
    expect(list()).not.toBeNull();
    await press("Escape");
    expect(list()).toBeNull();
    // Closed with Escape, it stays closed for the rest of the word.
    await type("note");
    expect(list()).toBeNull();
    expect(await text()).toBe("il 24/12 a giulia@example.com in Documenti/2026 / @note");
  });

  it("opens at the start of a new line and of a list's item, and a new line closes it", async () => {
    await setup();
    await type("uno");
    await press("Enter", { shiftKey: true });
    await type("/");
    expect(list()).not.toBeNull();
    await press("Enter", { shiftKey: true });
    expect(list()).toBeNull();
    await type("- @");
    expect(list()).not.toBeNull();
  });

  it("says when nothing matches, closes at the next space, and Enter there sends nothing", async () => {
    const { start } = await setup();
    await type("chiedi a @zz");
    expect(list()?.textContent).toContain('No file matches "zz" in Ferraris.');
    expect(screen.getAllByRole("status").some((s) => s.textContent?.includes('No file matches "zz"'))).toBe(true);
    await press("Enter");
    expect(list()).toBeNull();
    expect(start).not.toHaveBeenCalled();
    await press("Enter");
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief: "chiedi a @zz" }));
  });

  it("closes at a space once nothing matches, and goes on while a name with a space does", async () => {
    await setup();
    await type("@listino 2");
    await waitFor(() => expect(rows()).toEqual(["listino 2027.xlsx"]));
    await type("9 ");
    expect(list()).toBeNull();
    expect(await text()).toBe("@listino 29 ");
  });

  it("takes the item lit with Tab too, and leaves Tab alone when there's nothing to take", async () => {
    await setup();
    await type("/deep");
    await press("Tab", { shiftKey: true });
    expect(list()).not.toBeNull();
    await press("Tab");
    expect(list()).toBeNull();
    expect(await text()).toBe("");
    expect(research().getAttribute("aria-pressed")).toBe("true");
    await type("Update @listino");
    await waitFor(() => expect(rows()).toEqual(["listino 2027.xlsx"]));
    await press("Tab");
    expect(await text()).toContain("listino 2027.xlsx");
    // Without a list, or with one that found nothing, Tab moves on to the next control as anywhere else.
    const { el } = await box();
    expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(true);
    await type("@zzz");
    expect(fireEvent.keyDown(el, { key: "Tab" })).toBe(true);
  });

  it("puts a file in the text as a chip with the arrows and Enter, sends it named in full, and Undo takes it back", async () => {
    const { start } = await setup();
    await type("Aggiorna @");
    await waitFor(() => expect(rows()).toEqual(["listino 2027.xlsx", "proposta.docxClienti", "note.md"]));
    await press("ArrowDown");
    await press("Enter", { ctrlKey: true });
    expect(start).not.toHaveBeenCalled();
    const { el } = await box();
    expect(el.querySelector(".mention")?.getAttribute("title")).toBe(`${FOLDER}/Clienti/proposta.docx`);
    expect(el.textContent).toBe("Aggiorna proposta.docx ");
    // What's typed right after is undone by itself, then the choice.
    await type("ora");
    await press("z", { ctrlKey: true });
    expect(el.textContent).toBe("Aggiorna proposta.docx ");
    await press("z", { ctrlKey: true });
    expect(el.textContent).toBe("Aggiorna @");
    await press("z", { ctrlKey: true, shiftKey: true });
    await type("subito");
    // Ctrl+Enter sends now that the list is closed.
    await press("Enter", { ctrlKey: true });
    const brief = `Aggiorna [proposta.docx](<${FOLDER}/Clienti/proposta.docx>) subito`;
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief }));
  });

  it("shows the chip in the sent message, where a click opens the file", async () => {
    const { api } = await setup();
    const open = vi.spyOn(api.files, "open").mockResolvedValue(undefined);
    await type("Leggi @note");
    await waitFor(() => expect(rows()).toEqual(["note.md"]));
    await press("Enter");
    await press("Enter");
    const chip = await screen.findByRole("button", { name: "Open note.md" });
    expect(chip.closest(".you")?.textContent).toBe("Leggi note.md");
    fireEvent.click(chip);
    expect(open).toHaveBeenCalledWith(expect.any(String), `${FOLDER}/note.md`);
    // It counts as one of the task's own files from then on.
    fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    await waitFor(() => expect(document.querySelector(".composer [aria-label='Ask for a follow-up']")).toBeTruthy());
    await type("@");
    const own = await screen.findByRole("group", { name: "In this task" });
    expect(
      within(own)
        .getAllByRole("option")
        .map((row) => row.title),
    ).toContain(`${FOLDER}/note.md`);
  });

  it("opens the menus the box already has, with the focus back in the text after", async () => {
    await setup();
    await type("/project");
    await press("Enter");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ferraris" }));
    const { el } = await box();
    await waitFor(() => expect(document.activeElement).toBe(el));
    expect(el.textContent).toBe("");
  });

  it("offers the ways to get a file without a project, and never asks for a folder", async () => {
    const { api } = await setup(false);
    const inFolder = vi.spyOn(api.files, "inFolder");
    await type("@");
    expect(rows()).toEqual(["Attach files…", "Choose project…"]);
    expect(inFolder).not.toHaveBeenCalled();
  });

  it("types on while the folder is read, and shows the files when they come", async () => {
    const { api } = await setup();
    let answer = () => {};
    vi.spyOn(api.files, "inFolder").mockReturnValue(
      new Promise((resolve) => {
        answer = () => resolve({ folder: FOLDER, files: ["nota spese.xlsx"], cut: false });
      }),
    );
    await type("@nota s");
    expect(list()?.textContent).toContain("Loading folder…");
    await act(async () => answer());
    expect(rows()).toEqual(["nota spese.xlsx"]);
  });

  it("closes after a space once the folder is read and has no such file, so Enter sends", async () => {
    const { api, start } = await setup();
    let answer = () => {};
    vi.spyOn(api.files, "inFolder").mockReturnValue(
      new Promise((resolve) => {
        answer = () => resolve({ folder: FOLDER, files: ["nota spese.xlsx"], cut: false });
      }),
    );
    await type("chiedi a @zz domani");
    expect(list()?.textContent).toContain("Loading folder…");
    await act(async () => answer());
    expect(list()).toBeNull();
    await press("Enter");
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief: "chiedi a @zz domani" }));
  });

  it.each(["beginner", "expert"] as const)(
    "starts a deep research at %s from the list, and takes it back",
    async (level) => {
      const { start } = await setup(true, { level });
      const pick = async (on: boolean) => {
        await type("/deep");
        expect(rows()).toEqual(["Deep research…"]);
        expect(!!list()?.querySelector(".menu-check")).toBe(on);
        await press("Enter");
        expect(research().getAttribute("aria-pressed")).toBe(String(!on));
      };
      await pick(false);
      await pick(true);
      await pick(false);
      await type("Electric vans");
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Prepare research plan" })));
      expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief: "Electric vans", research: true }));
    },
  );

  it("turns deep research on and off from one button, as often as it's clicked, with the mouse or the keys", async () => {
    const { start } = await setup(true);
    const button = research();
    // A click with the mouse counts one, and a key press none.
    const press = async (detail: number) =>
      act(async () => {
        button.focus();
        fireEvent.click(button, { detail });
      });
    const { el } = await box();
    for (const on of [true, false, true, false]) {
      await press(1);
      expect(button.getAttribute("aria-pressed")).toBe(String(on));
      expect(button.title).toBe(on ? "Turn off deep research" : "Deep research");
      expect(document.querySelector(".md-placeholder > span")?.textContent).toBe(
        on ? "What do you want to research?" : "Type / for skills and actions, @ to reference a file",
      );
      expect(document.activeElement).toBe(el);
    }
    for (const on of [true, false, true]) {
      await press(0);
      expect(button.getAttribute("aria-pressed")).toBe(String(on));
      expect(document.activeElement).toBe(button);
    }
    // The same button all along, with nothing about it anywhere else in the row.
    expect(research()).toBe(button);
    expect(document.querySelector(".composer .atts")?.textContent).toBe("");
    await type("Electric vans");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Prepare research plan" })));
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief: "Electric vans", research: true }));
  });

  it("shows a research under way in a task as pressed, where the button can't take it back", async () => {
    const { api } = await setup(true);
    await act(async () => void fireEvent.click(research()));
    await type("Electric vans");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Prepare research plan" })));
    await waitFor(() => expect(document.querySelector(".composer [aria-label='Ask for a follow-up']")).toBeNull());
    await waitFor(() => expect(document.querySelector(".you")).toBeTruthy());
    expect(research().getAttribute("aria-pressed")).toBe("true");
    expect((research() as HTMLButtonElement).disabled).toBe(true);
    await type("/");
    expect(rows()).not.toContain("Deep research…");
    expect(api.researchActs).toEqual([]);
  });

  it.each(["leaves it", "sends it"])(
    "keeps the research picked for a draft out of a question from the guide, when the user %s",
    async (what) => {
      const { api, start } = await setup(true);
      const button = async (name: string | RegExp) => {
        const target = await screen.findByRole("button", { name });
        await act(async () => void fireEvent.click(target));
      };
      await type("/deep");
      await press("Enter");
      await type("Electric vans");
      await act(async () => api.pressMenu("guide"));
      await button("Ask the AI (uses the guide)");
      expect(research().getAttribute("aria-pressed")).toBe("false");
      if (what === "sends it") {
        // The user goes elsewhere before it has started.
        const now = api.tasks.start;
        let go = () => {};
        api.tasks.start = (input) => new Promise((ok) => (go = () => ok(now(input))));
        await button("Start task");
        await button("Skills");
        await act(async () => go());
        api.tasks.start = now;
        await waitFor(() => expect(start).toHaveBeenCalledOnce());
        expect(start.mock.calls[0]?.[0]).not.toHaveProperty("research");
      } else await button("Skills");
      await button(/^New task/);
      await button("Prepare research plan");
      expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ brief: "Electric vans", research: true }));
    },
  );

  it("is a combobox while it lists something, with the row Enter takes, and a named text field otherwise", async () => {
    await setup();
    const { el } = await box();
    expect(el.getAttribute("role")).toBe("textbox");
    expect(el.getAttribute("aria-label")).toBe("Describe what you need");
    expect(document.querySelector(".md-placeholder > span")?.textContent).toBe(
      "Type / for skills and actions, @ to reference a file",
    );
    await type("/");
    expect(el.getAttribute("role")).toBe("combobox");
    expect(el.getAttribute("aria-controls")).toBe(list()?.id);
    await press("ArrowUp");
    const lit = document.getElementById(el.getAttribute("aria-activedescendant") ?? "");
    expect(lit?.textContent).toBe("Choose model…");
    expect(lit?.getAttribute("aria-selected")).toBe("true");
    await press("Escape");
    expect(el.getAttribute("role")).toBe("textbox");
    expect(el.hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("leaves the keys to a word being composed", async () => {
    const { start } = await setup();
    await type("@note");
    await waitFor(() => expect(rows()).toEqual(["note.md"]));
    const { el } = await box();
    fireEvent.compositionStart(el);
    await press("Enter", { isComposing: true });
    expect(list()).not.toBeNull();
    expect(await text()).toBe("@note");
    expect(start).not.toHaveBeenCalled();
  });
});

describe("the skills in a message", () => {
  const chips = (within = ".composer") =>
    [...document.querySelectorAll(`${within} .mention.skill`)].map((chip) => chip.textContent);
  /** Takes the first row of the list for `query`. */
  const pick = async (query: string, key = "Enter") => {
    await type(`/${query}`);
    await press(key);
  };
  const followUpBox = async () =>
    waitFor(() => expect(document.querySelector(".composer [aria-label='Ask for a follow-up']")).toBeTruthy());

  it("has no button for them under the box, in Home or in a project", async () => {
    await setup();
    expect(screen.queryByRole("button", { name: /^Skill for this task/ })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /^Projects/ }));
    expect(screen.queryByRole("button", { name: /^Skill for this task/ })).toBeNull();
  });

  it("go where they were typed, several in one message, with Enter, Tab and a click", async () => {
    const { api, proposals, start } = await setup();
    const minutes = (await api.skills.list()).find((s) => s.title === "Meeting minutes");
    await type("Scrivi ");
    await pick("prop");
    expect(await text()).toBe("Scrivi Sales proposals ");
    await type("e poi ");
    await pick("minutes", "Tab");
    await type("a Ferraris");
    expect(await text()).toBe("Scrivi Sales proposals e poi Meeting minutes a Ferraris");
    expect(chips()).toEqual(["Sales proposals", "Meeting minutes"]);
    expect(screen.getAllByRole("img", { name: /^Skill: / }).map((c) => c.getAttribute("aria-label"))).toEqual([
      "Skill: Sales proposals",
      "Skill: Meeting minutes",
    ]);
    await press("Enter");
    const brief = `Scrivi [Sales proposals](<skill:${proposals.id}>) e poi [Meeting minutes](<skill:${minutes?.id}>) a Ferraris`;
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief }));
    // The message shows them in their place, the title names them, and the panel lists both.
    await waitFor(() => expect(chips(".you")).toEqual(["Sales proposals", "Meeting minutes"]));
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({
      title: "Scrivi Sales proposals e poi Meeting minutes a Ferraris",
      skills: [proposals.id, minutes?.id],
    });
    expect(screen.getAllByText("Selected by you")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Skill.*Change$/ })).toBeNull();
  });

  it("are checked in the list once in the text, where picking one again doesn't repeat it", async () => {
    await setup();
    await type("/prop");
    fireEvent.mouseDown(screen.getByRole("option", { name: "Sales proposals" }));
    await waitFor(() => expect(chips()).toEqual(["Sales proposals"]));
    await type("e /");
    const checked = () => screen.getAllByRole("option").filter((row) => row.querySelector(".menu-check"));
    expect(checked().map((row) => row.textContent)).toEqual(["Sales proposals"]);
    expect(rows()[0]).not.toMatch(/Automatic/);
    await type("prop");
    await press("Enter");
    expect(chips()).toEqual(["Sales proposals"]);
    expect(await text()).toBe("Sales proposals e ");
    // Undo brings back what was typed, and then takes the chip out as it came.
    await press("z", { ctrlKey: true });
    expect(await text()).toBe("Sales proposals e /prop");
  });

  it("add to the task's from a follow-up on, and one switched off since goes as plain text", async () => {
    const { api, proposals } = await setup();
    const minutes = (await api.skills.list()).find((s) => s.title === "Meeting minutes");
    await pick("prop");
    await type("Scrivi");
    await press("Enter");
    fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    await followUpBox();
    await pick("minutes");
    await type("anche");
    await press("Enter");
    const now = async () => (await api.tasks.list())[0];
    await waitFor(async () => expect((await now())?.skills).toEqual([proposals.id, minutes?.id]));
    await waitFor(() => expect(chips(".you")).toEqual(["Sales proposals", "Meeting minutes"]));
    expect(chips()).toEqual([]);
    // Off in the project by the time the next message goes: no error, only its title, and the task drops it.
    await followUpBox();
    await pick("minutes");
    await type("di nuovo");
    const [project] = await api.projects.list();
    await api.skills.setOn(minutes?.id ?? "", project?.id ?? "", false);
    await press("Enter");
    await waitFor(async () => expect((await now())?.messages.filter((m) => m.followUp)).toHaveLength(2));
    const task = await now();
    expect(task?.messages.findLast((m) => m.from === "user")?.text).toBe("Meeting minutes di nuovo");
    expect(task?.skills).toEqual([proposals.id]);
    expect(task?.skillsChosen).toEqual([proposals.id, minutes?.id]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stay in a task saved for later, whose editor shows and takes out one saved before they were in the text", async () => {
    const { api, proposals } = await setup(true, { level: "intermediate" });
    const [project] = await api.projects.list();
    const made = await api.tasks.saveForLater({ projectId: project?.id ?? null, brief: "- la proposta" });
    // As one saved before skills were chips, whose brief doesn't name the skill it has.
    Object.assign(made, { skills: [proposals.id] });
    const [row] = await screen.findAllByRole("button", { name: /^la propostaFerraris$/ });
    fireEvent.click(row as HTMLElement);
    await waitFor(() => expect(chips()).toEqual(["Sales proposals"]));
    // Its list stays a list, and showing the skill is no change to save.
    expect(document.querySelector(".composer li")?.textContent).toBe("la proposta");
    const save = () => screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    const { view } = await box();
    await act(async () => view.dispatch(view.state.tr.delete(1, 2)));
    fireEvent.click(save());
    await waitFor(async () => expect((await api.tasks.get(made.id))?.skills).toBeUndefined());
    expect((await api.tasks.get(made.id))?.brief).toBe("- la proposta");
  });
});
