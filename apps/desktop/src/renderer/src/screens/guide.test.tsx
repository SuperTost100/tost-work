import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { GuideHelp } from "@/components/GuideHelp";
import { createMemoryApi, type MemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { textOf, write } from "@/testing";
import type { Task } from "../../../shared/model";

let api: MemoryApi;
beforeEach(() => {
  api = createMemoryApi();
});

/** Opens the app, set up at a level and in a language, and the guide from the Help menu. */
const openApp = async (level: "beginner" | "intermediate" = "beginner", language: "en" | "it" = "en") => {
  await api.settings.update({ setupDone: true, welcomed: __APP_VERSION__, level, language });
  render(<Root api={api} />);
  await screen.findByRole("textbox", { name: language === "it" ? "Descrivi cosa ti serve" : "Describe what you need" });
};
const press = (action: Parameters<MemoryApi["pressMenu"]>[0]) => act(async () => api.pressMenu(action));
const openGuide = async (level?: "beginner" | "intermediate", language?: "en" | "it") => {
  await openApp(level, language);
  await press("guide");
};
const index = () => screen.getByRole("navigation", { name: "Guide articles" });
const row = (name: string | RegExp) => within(index()).getByRole("button", { name });
const field = () => screen.getByRole("searchbox", { name: "Search the guide" });
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const key = (name: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key: name });

describe("the guide's page", () => {
  it("opens on its first page, and an article takes the focus to its title", async () => {
    await openGuide();
    await title("Guide");
    fireEvent.click(row("Restore a file or folder"));
    expect(document.activeElement).toBe(await title("Restore a file or folder"));
    expect(row("Restore a file or folder").getAttribute("aria-current")).toBe("page");
    // The guide's name leads back to its first page.
    fireEvent.click(within(screen.getByRole("navigation", { name: "Guide" })).getByRole("button", { name: "Guide" }));
    expect(document.activeElement).toBe(await title("Guide"));
  });

  it("doesn't open behind a dialog that waits for an answer", async () => {
    await openApp();
    await press("new-project");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    await press("guide");
    expect(screen.queryByRole("navigation", { name: "Guide articles" })).toBeNull();
  });

  it("is in Italian for an Italian user", async () => {
    await openGuide("beginner", "it");
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Articoli della guida" })).getByRole("button", {
        name: "La tua prima attività",
      }),
    );
    await title("La tua prima attività");
    expect(document.documentElement.lang).toBe("it");
  });

  it("moves through the list with the arrows, as one stop for Tab", async () => {
    await openGuide();
    const buttons = within(index())
      .getAllByRole("button")
      .filter((b) => b.dataset.row);
    expect(buttons.map((b) => b.tabIndex).filter((n) => n === 0)).toHaveLength(1);
    act(() => field().focus());
    key("ArrowDown");
    expect(document.activeElement).toBe(buttons[0]);
    key("ArrowDown");
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons.map((b) => b.tabIndex).indexOf(0)).toBe(1);
    key("End");
    expect(document.activeElement).toBe(buttons.at(-1));
    key("ArrowDown");
    expect(document.activeElement).toBe(buttons.at(-1));
    key("Home");
    key("ArrowUp");
    expect(document.activeElement).toBe(field());
  });

  it("draws its figures as pictures the keyboard skips", async () => {
    await openGuide();
    fireEvent.click(row("Your first task"));
    await title("Your first task");
    const [box] = screen.getAllByRole("img", { name: /New task box/ });
    expect(box?.querySelector("[inert]")).not.toBeNull();
    // The button for deep research carries its name, as on New task.
    expect(box?.querySelector("[aria-pressed]")?.textContent).toBe("Deep research");
    await waitFor(() => expect(box?.textContent).toContain("Write a proposal for Ferraris Trasporti"));
  });

  it("draws each of the five figures", async () => {
    await openGuide();
    for (const [article, texts] of [
      ["Restore a file or folder", ["ferraris-proposal.docx", "Whole folder"]],
      ["Create a skill", ["Generate skill"]],
      ["Your first task", ["Mark as checked"]],
    ] as const) {
      fireEvent.click(row(article));
      await title(article);
      const drawn = [...document.querySelectorAll(".gfig")].map((f) => f.textContent).join(" ");
      for (const text of texts) expect(drawn).toContain(text);
    }
  });

  it("follows a link to a heading, and keeps the place on a trip to another section", async () => {
    await openGuide();
    fireEvent.click(row("Restore a file or folder"));
    await title("Restore a file or folder");
    const page = document.querySelector(".gread") as HTMLElement;
    page.scrollTop = 240;
    fireEvent.scroll(page);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    await screen.findByRole("heading", { level: 1, name: "Projects" });
    await press("guide");
    await title("Restore a file or folder");
    expect((document.querySelector(".gread") as HTMLElement).scrollTop).toBe(240);
    // Another article starts from its top.
    fireEvent.click(row("Create a skill"));
    await title("Create a skill");
    expect((document.querySelector(".gread") as HTMLElement).scrollTop).toBe(0);
  });
});

describe("the guide's search", () => {
  it("finds articles, opens the first with Enter and keeps the words", async () => {
    await openGuide();
    fireEvent.change(field(), { target: { value: "restore" } });
    await within(index()).findByText(/^\d+ articles?$/);
    expect(within(index()).getAllByRole("listitem")[0]?.querySelector("mark")).not.toBeNull();
    fireEvent.keyDown(field(), { key: "Enter" });
    await title("Restore a file or folder");
    expect((field() as HTMLInputElement).value).toBe("restore");
    fireEvent.keyDown(field(), { key: "Escape" });
    expect((field() as HTMLInputElement).value).toBe("");
    expect(row("Your first task")).toBeTruthy();
  });

  it("with nothing found, asks the AI in a new task without a project, and gives the draft back after", async () => {
    await api.projects.create({ name: "Alpi Logistica", folder: "/Alpi Logistica" });
    await openApp();
    const box = () => screen.getByRole("textbox", { name: "Describe what you need" });
    await write(box(), "A draft of mine");
    await press("guide");
    fireEvent.change(field(), { target: { value: "how do I print" } });
    fireEvent.click(await within(index()).findByRole("button", { name: "Ask the AI" }));
    await waitFor(() => expect(textOf(box())).toBe("how do I print"));
    expect(screen.getByText("No project")).toBeTruthy();
    // Left as it was, the question gives its place back.
    await press("guide");
    await press("new-task");
    await waitFor(() => expect(textOf(box())).toBe("A draft of mine"));
    expect(screen.getAllByText("Alpi Logistica").length).toBeGreaterThan(0);

    await press("guide");
    fireEvent.click(await within(index()).findByRole("button", { name: "Ask the AI" }));
    await waitFor(() => expect(textOf(box())).toBe("how do I print"));
    fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    await screen.findByRole("heading", { level: 1, name: /how do I print/ });
    expect((await api.tasks.list())[0]).toMatchObject({ brief: "how do I print", projectId: null });
    await press("new-task");
    await waitFor(() => expect(textOf(box())).toBe("A draft of mine"));
  });
});

describe("an article about a section that's hidden", () => {
  const JOBS = "Schedule a recurring job";

  it("says its level in the index, and turns the section on and off from its card", async () => {
    await openGuide();
    fireEvent.click(row(`${JOBS} intermediate`));
    await title(JOBS);
    const page = within(document.querySelector(".gread") as HTMLElement);
    expect(page.getByText("Jobs is shown from Intermediate up.")).toBeTruthy();
    for (const b of page.getAllByRole<HTMLButtonElement>("button", { name: "Open Jobs" }))
      expect(b.disabled).toBe(true);

    fireEvent.click(page.getByRole("button", { name: "Turn on Jobs" }));
    await page.findByText("Jobs is now in the sidebar.");
    expect((await api.settings.get()).sections).toEqual({ jobs: true });
    expect(row(JOBS)).toBeTruthy();
    expect(document.activeElement).toBe(page.getAllByRole("button", { name: "Open Jobs" })[0]);

    fireEvent.click(page.getByRole("button", { name: "Turn it off again" }));
    await page.findByText("Jobs is shown from Intermediate up.");
    expect((await api.settings.get()).sections).toEqual({});
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Turn on Jobs" }));

    fireEvent.click(page.getByRole("button", { name: "Open Level and sections" }));
    await screen.findByRole("heading", { level: 1, name: "Level and sections" });
    fireEvent.click(screen.getByRole("button", { name: "Back to article" }));
    await title(JOBS);
  });

  it("has no card at a level that shows it, and says it's off when the user turned it off", async () => {
    await openGuide("intermediate");
    fireEvent.click(row(JOBS));
    await title(JOBS);
    expect(document.querySelector(".glevel")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    });
    fireEvent.click(await screen.findByRole("switch", { name: "Jobs" }));
    await waitFor(async () => expect((await api.settings.get()).sections).toEqual({ jobs: false }));
    await press("guide");
    await screen.findByText("Jobs is turned off.");
    expect(row(`${JOBS} off`)).toBeTruthy();
  });

  it("opens the place its button names, with the way back to the article", async () => {
    await openGuide("intermediate");
    fireEvent.click(row(JOBS));
    await title(JOBS);
    const page = within(document.querySelector(".gread") as HTMLElement);
    fireEvent.click(page.getAllByRole("button", { name: "Open Jobs" })[0] as HTMLElement);
    await screen.findByRole("heading", { level: 1, name: "Jobs" });
    expect(screen.getByText(`Guide: ${JOBS}`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to article" }));
    await title(JOBS);
    expect(screen.queryByText(`Guide: ${JOBS}`)).toBeNull();
  });

  it("goes back to the article that opened the place, also after another one was read", async () => {
    await api.projects.create({ name: "Alpi Logistica", folder: "/Alpi Logistica" });
    await openGuide("intermediate");
    fireEvent.click(row("Create a skill"));
    await title("Create a skill");
    const page = within(document.querySelector(".gread") as HTMLElement);
    fireEvent.click(page.getAllByRole("button", { name: "Open Skills" })[0] as HTMLElement);
    fireEvent.click(await screen.findByRole("button", { name: "How to create a skill" }));
    fireEvent.click(row(JOBS));
    await title(JOBS);
    fireEvent.click(within(screen.getByRole("navigation", { name: "Guide" })).getByRole("button", { name: "Skills" }));
    await screen.findByText("Guide: Create a skill");
    fireEvent.click(screen.getByRole("button", { name: "Back to article" }));
    await title("Create a skill");
  });
});

describe("the ways into the guide", () => {
  it("opens from Settings, above Keyboard shortcuts, and leads back there", async () => {
    await openApp();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const guide = await screen.findByRole("button", { name: "Guide" });
    expect(guide.nextElementSibling?.textContent).toBe("Keyboard shortcuts");
    fireEvent.click(guide);
    await title("Guide");
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Guide" })).getByRole("button", { name: "Settings" }),
    );
    await screen.findByRole("heading", { level: 1, name: "Level and sections" });
  });

  it("lists articles in the sidebar's search, under tasks and projects", async () => {
    await api.projects.create({ name: "Restore the archive", folder: "/Archive" });
    await openApp();
    const search = screen.getByRole("combobox", { name: "Search tasks, projects, and the guide" });
    await act(async () => write(search, "restore"));
    const options = await waitFor(() => {
      const found = screen.getAllByRole("option");
      expect(found.length).toBeGreaterThan(1);
      return found;
    });
    expect(options[0]?.textContent).toBe("Restore the archive");
    const article = options.find((o) => o.textContent === "Restore a file or folder");
    fireEvent.mouseDown(article as HTMLElement);
    await title("Restore a file or folder");
  });

  it("links to the article from the empty pages of Skills and Jobs", async () => {
    await api.projects.create({ name: "Alpi Logistica", folder: "/Alpi Logistica" });
    await openApp("intermediate");
    fireEvent.click(screen.getByRole("button", { name: "Skills" }));
    fireEvent.click(await screen.findByRole("button", { name: "How to create a skill" }));
    await title("Create a skill");
    // Back to where the link was.
    fireEvent.click(within(screen.getByRole("navigation", { name: "Guide" })).getByRole("button", { name: "Skills" }));
    await screen.findByRole("button", { name: "How to create a skill" });

    fireEvent.click(screen.getByRole("button", { name: "Jobs" }));
    fireEvent.click(await screen.findByRole("button", { name: "How to create your first job" }));
    await title("Schedule a recurring job");
  });

  it("opens at the heading that says what can still be done, from a folder that can't go back", async () => {
    const project = await api.projects.create({ name: "Alpi Logistica", folder: "/Alpi Logistica" });
    // The memory API copies no folder, so the task says it was too large.
    const large = (task: Task): Task => ({
      ...task,
      status: "done",
      folder: { msg: 0, at: task.createdAt, files: [], off: "large", size: 3.1e9 },
    });
    const { list, get } = api.tasks;
    api.tasks.list = async () => (await list()).map(large);
    api.tasks.get = async (id) => {
      const task = await get(id);
      return task && large(task);
    };
    const { id } = await api.tasks.start({ projectId: project.id, brief: "Update the prices", attachments: [] });
    await openApp();
    await act(async () => api.openFromOutside(id));
    fireEvent.click(await screen.findByRole("button", { name: "What you can do instead" }));
    await title("Restore a file or folder");
    expect(document.activeElement?.id).toBe("guide-cant");
  });

  it("has no link where there's no guide to open", () => {
    render(<GuideHelp on="skills" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
