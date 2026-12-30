import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { createMemoryApi, type MemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { answerLine, Board } from "@/screens/Board";
import { textOf, write } from "@/testing";
import { DEFAULT_SETTINGS, type Task } from "../../../shared/model";

const intermediate = { name: "Giulia", level: "intermediate" as const, setupDone: true };

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (target: HTMLElement | Promise<HTMLElement>) => {
  const el = await target;
  await act(async () => {
    fireEvent.click(el);
  });
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const group = (name: string) => screen.findByRole("region", { name });
// The sidebar lists recent tasks by title too, so rows are looked for on the board only.
const inBoard = () => within(document.querySelector(".board-page") as HTMLElement);
const row = (name: string) => inBoard().findByRole("button", { name });
/** Opens a task from the sidebar's Recent. */
const openRecent = async (title: RegExp) =>
  click((await screen.findAllByRole("button", { name: title }))[0] as HTMLElement);

/** A memory API with a task of each kind: a question, an approval, one saved for later, and one finished. */
async function seeded(): Promise<{
  api: MemoryApi;
  ids: Record<"asking" | "approving" | "later" | "finished", string>;
}> {
  const api = createMemoryApi(intermediate);
  const proposals = await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
  const site = await api.projects.create({ name: "Website", folder: "/home/giulia/Website" });
  const asking = await api.tasks.start({ projectId: proposals.id, brief: "Proposal for Alpi", attachments: [] });
  const approving = await api.tasks.start({ projectId: site.id, brief: "Supplier contracts summary" });
  api.emit(approving.id, { type: "withdrawn", id: "q1" });
  api.emit(approving.id, {
    type: "approval",
    approval: { id: "a1", action: "overwrite", paths: ["/home/giulia/Website/contracts.xlsx"] },
  });
  const later = await api.tasks.saveForLater({ projectId: site.id, brief: "Write three case studies" });
  const finished = await api.tasks.start({ projectId: proposals.id, brief: "Proposal for Ferraris" });
  await api.tasks.answer(finished.id, ["The client"]);
  return { api, ids: { asking: asking.id, approving: approving.id, later: later.id, finished: finished.id } };
}

const openBoard = async (api: MemoryApi) => {
  render(<Root api={api} />);
  await click(button("Board"));
  return screen.findByRole("heading", { level: 1, name: "Board" });
};

beforeEach(() => {
  // The memory API's day, so its tasks are this week's whatever the date the tests run on.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(Date.UTC(2026, 9, 26, 12)) });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the board", () => {
  it("lists every task by status, and the filters narrow it with their counts", async () => {
    const { api } = await seeded();
    await openBoard(api);

    const needsYou = await group("Needs you");
    expect(within(needsYou).getByRole("button", { name: "Proposal for Alpi" })).toBeTruthy();
    expect(within(needsYou).getByText("Asks: Who pays the insurance?")).toBeTruthy();
    expect(within(needsYou).getByText("This task wants to replace contracts.xlsx")).toBeTruthy();
    expect(within(await group("Drafts")).getByText("Saved, not started")).toBeTruthy();
    const done = await group("Done in the last 7 days");
    expect(within(done).getByText("to check")).toBeTruthy();
    // In the line under the name, and in the Files column, which only a wide list shows.
    expect(within(done).getAllByText("Proposta.docx")).toHaveLength(2);
    // Each row names its project.
    expect(within(done).getByText("Proposals")).toBeTruthy();

    const filters = screen.getByRole("radiogroup", { name: "Filter" });
    expect(within(filters).getByRole("radio", { name: "Needs you 2" })).toBeTruthy();
    await click(within(filters).getByRole("radio", { name: "To check 1" }));
    expect(screen.queryByRole("region", { name: "Needs you" })).toBeNull();
    expect(inBoard().getByRole("button", { name: "Proposal for Ferraris" })).toBeTruthy();
    await click(within(filters).getByRole("radio", { name: "Needs you 2" }));
    expect(inBoard().queryByRole("button", { name: "Proposal for Ferraris" })).toBeNull();
    expect(inBoard().getByRole("button", { name: "Supplier contracts summary" })).toBeTruthy();
  });

  it("saves a brief for later from the home's task box, and it waits in Drafts", async () => {
    const api = createMemoryApi(intermediate);
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    const start = vi.spyOn(api.tasks, "start");
    render(<Root api={api} />);
    const box = await screen.findByRole("textbox", { name: "Describe what you need" });
    await write(box, "Draft the newsletter");
    await click(button("Save for later"));

    expect(textOf(box)).toBe("");
    expect(start).not.toHaveBeenCalled();
    const [saved] = await api.tasks.listAll();
    expect(saved).toMatchObject({ status: "draft", brief: "Draft the newsletter", projectId: "p1" });
    await click(button("Board"));
    expect(within(await group("Drafts")).getByRole("button", { name: "Draft the newsletter" })).toBeTruthy();
  });

  it("saves one from New with a brief and a project", async () => {
    const api = createMemoryApi(intermediate);
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    await api.projects.create({ name: "Website", folder: "/home/giulia/Website" });
    await openBoard(api);
    await click(button("New"));
    const dialog = await screen.findByRole("dialog");
    await write(within(dialog).getByLabelText("Request"), "Rewrite About");
    fireEvent.change(within(dialog).getByLabelText("Project"), { target: { value: "p2" } });
    await click(within(dialog).getByRole("button", { name: "Save for later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await api.tasks.listAll())[0]).toMatchObject({ status: "draft", projectId: "p2", brief: "Rewrite About" });
    expect(within(await group("Drafts")).getByText("Website")).toBeTruthy();
  });

  it("starts a task saved for later from its row and goes to it", async () => {
    const { api, ids } = await seeded();
    await openBoard(api);
    const todo = await group("Drafts");
    await click(within(todo).getByRole("button", { name: "Start" }));
    // The task screen, where it works and asks its question.
    expect(await screen.findByText("Who pays the insurance?")).toBeTruthy();
    expect((await api.tasks.get(ids.later))?.status).toBe("needs-you");
  });

  it("shows what a task asks as one line in its row, and its choices only in the side panel", async () => {
    const { api, ids } = await seeded();
    const decide = vi.spyOn(api.tasks, "decide");
    await openBoard(api);
    const needsYou = await group("Needs you");
    expect(within(needsYou).getByText(/contracts\.xlsx/)).toBeTruthy();
    expect(within(needsYou).queryByRole("button", { name: "Replace" })).toBeNull();
    expect(within(needsYou).queryByRole("button", { name: "Don't save" })).toBeNull();
    await click(row("Supplier contracts summary"));
    const panel = await screen.findByRole("complementary", { name: "Supplier contracts summary" });
    await click(within(panel).getByRole("button", { name: "Don't save" }));
    expect(decide).toHaveBeenCalledWith(ids.approving, "discard");
  });

  it("answers a single question from the side panel", async () => {
    const { api, ids } = await seeded();
    const answer = vi.spyOn(api.tasks, "answer");
    const asked = (await api.tasks.get(ids.asking))?.question;
    const option = asked?.options[0] ?? "";
    expect(option).not.toBe("");
    await openBoard(api);
    await click(row("Proposal for Alpi"));
    const panel = await screen.findByRole("complementary", { name: "Proposal for Alpi" });
    expect(within(panel).getByText(asked?.text ?? "")).toBeTruthy();
    await click(within(panel).getByRole("button", { name: option }));
    expect(answer).toHaveBeenCalledWith(ids.asking, [option]);
  });

  it("sends a question that takes several answers to the task, where the boxes are", async () => {
    const { api, ids } = await seeded();
    act(() =>
      api.emit(ids.asking, {
        type: "question",
        question: { id: "m1", text: "Which sections?", options: ["Calendar", "Prices"], many: true },
      }),
    );
    await openBoard(api);
    await click(row("Proposal for Alpi"));
    const panel = await screen.findByRole("complementary", { name: "Proposal for Alpi" });
    expect(within(panel).getByText("Which sections?")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Calendar" })).toBeNull();
    expect(within(panel).getByRole("button", { name: "Reply in task" })).toBeTruthy();
  });

  it("answers an approval from the side panel too", async () => {
    const { api, ids } = await seeded();
    const decide = vi.spyOn(api.tasks, "decide");
    await openBoard(api);
    await click(row("Supplier contracts summary"));
    const panel = await screen.findByRole("complementary", { name: "Supplier contracts summary" });
    expect(within(panel).getByText(/contracts\.xlsx/)).toBeTruthy();
    await click(within(panel).getByRole("button", { name: "Replace" }));
    expect(decide).toHaveBeenCalledWith(ids.approving, "allow");
  });

  it("shows a brief written with bold and lists as plain text in the side panel", async () => {
    const api = createMemoryApi(intermediate);
    await api.tasks.saveForLater({
      projectId: null,
      brief: "**Scrivi** tre casi\n\n- uno *breve*\n- due",
      attachments: [],
    });
    await openBoard(api);
    await click(await row("Scrivi tre casi"));
    const panel = await screen.findByRole("complementary", { name: "Scrivi tre casi" });
    expect(panel.querySelector(".bbrief")?.textContent).toBe("Scrivi tre casi\n\nuno breve\ndue");
  });

  it("opens a summary beside the list, which Escape or a second click closes", async () => {
    const { api } = await seeded();
    await openBoard(api);
    const ferraris = await row("Proposal for Ferraris");
    await click(ferraris);
    const panel = await screen.findByRole("complementary", { name: "Proposal for Ferraris" });
    expect(within(panel).getByText("Proposal for Ferraris", { selector: "p" })).toBeTruthy();
    expect(within(panel).getByText("Proposta.docx")).toBeTruthy();
    expect(ferraris.getAttribute("aria-expanded")).toBe("true");
    await click(ferraris);
    expect(screen.queryByRole("complementary", { name: "Proposal for Ferraris" })).toBeNull();

    await click(ferraris);
    await act(async () => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(screen.queryByRole("complementary", { name: "Proposal for Ferraris" })).toBeNull();

    // Open task goes to the task.
    await click(ferraris);
    const again = await screen.findByRole("complementary", { name: "Proposal for Ferraris" });
    await click(within(again).getByRole("button", { name: "Open task" }));
    expect(await screen.findByText("Check against your request")).toBeTruthy();
  });

  it("marks finished work checked from the side panel, which clears its to-check tag", async () => {
    const { api, ids } = await seeded();
    await openBoard(api);
    await click(row("Proposal for Ferraris"));
    const panel = await screen.findByRole("complementary", { name: "Proposal for Ferraris" });
    await click(within(panel).getByRole("button", { name: "Mark as checked" }));
    expect((await api.tasks.get(ids.finished))?.reviewedAt).toBeTruthy();
    await waitFor(() => expect(inBoard().queryByText("to check")).toBeNull());
    const filters = screen.getByRole("radiogroup", { name: "Filter" });
    expect(within(filters).getByRole("radio", { name: "To check" })).toBeTruthy();
    // Nothing left to mark.
    expect(within(panel).queryByRole("button", { name: "Mark as checked" })).toBeNull();
  });

  it("groups by project from the display menu, and remembers it", async () => {
    const { api } = await seeded();
    await openBoard(api);
    await click(button("Display options"));
    await click(await screen.findByRole("menuitemradio", { name: "Project" }));
    await waitFor(async () => expect((await api.settings.get()).boardGroup).toBe("project"));
    expect(await group("Proposals")).toBeTruthy();
    expect(within(await group("Website")).getByRole("button", { name: "Write three case studies" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Drafts" })).toBeNull();
  });

  it("in columns, starts a Drafts card dropped on Running, and does nothing with other drops", async () => {
    const { api, ids } = await seeded();
    const startSaved = vi.spyOn(api.tasks, "startSaved");
    const review = vi.spyOn(api.tasks, "markReviewed");
    await openBoard(api);
    await click(button("Columns"));
    await waitFor(async () => expect((await api.settings.get()).boardView).toBe("columns"));
    const todo = await group("Drafts");
    const card = within(todo).getByRole("button", { name: "Write three case studies" });
    expect(card.getAttribute("draggable")).toBe("true");
    // A card that's working can't be picked up.
    expect(inBoard().getByRole("button", { name: "Proposal for Alpi" }).getAttribute("draggable")).toBe("false");

    // Dropped on Done, a Drafts card stays where it was.
    fireEvent.dragStart(card);
    fireEvent.dragOver(screen.getByRole("region", { name: "Done" }));
    fireEvent.drop(screen.getByRole("region", { name: "Done" }));
    fireEvent.dragEnd(card);
    expect(startSaved).not.toHaveBeenCalled();
    expect(review).not.toHaveBeenCalled();

    fireEvent.dragStart(card);
    fireEvent.dragOver(screen.getByRole("region", { name: "Running" }));
    await act(async () => {
      fireEvent.drop(screen.getByRole("region", { name: "Running" }));
    });
    expect(startSaved).toHaveBeenCalledWith(ids.later);
    // The board stays open; the card has left Drafts.
    expect(screen.getByRole("heading", { level: 1, name: "Board" })).toBeTruthy();
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Drafts" })).queryByRole("button")).toBeNull(),
    );
  });

  it("in columns, marks a card to check dropped on Done", async () => {
    const { api, ids } = await seeded();
    await api.settings.update({ boardView: "columns" });
    await openBoard(api);
    const card = within(await group("To check")).getByRole("button", { name: "Proposal for Ferraris" });
    fireEvent.dragStart(card);
    fireEvent.dragOver(screen.getByRole("region", { name: "Done" }));
    await act(async () => {
      fireEvent.drop(screen.getByRole("region", { name: "Done" }));
    });
    expect((await api.tasks.get(ids.finished))?.reviewedAt).toBeTruthy();
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "Done" })).getByRole("button", { name: "Proposal for Ferraris" }),
      ).toBeTruthy(),
    );
  });
});

describe("the finished task screen", () => {
  it("marks the work checked near its check, and opening it alone doesn't", async () => {
    const { api, ids } = await seeded();
    render(<Root api={api} />);
    await openRecent(/Proposal for Ferraris/);
    expect(await screen.findByText("Check against your request")).toBeTruthy();
    expect((await api.tasks.get(ids.finished))?.reviewedAt).toBeUndefined();
    const top = document.querySelector(".main .top") as HTMLElement;
    expect(within(top).getByText("to check")).toBeTruthy();
    await click(button("Mark as checked"));
    await waitFor(() => expect(within(top).queryByText("to check")).toBeNull());
    expect(screen.queryByRole("button", { name: "Mark as checked" })).toBeNull();
    expect((await api.tasks.get(ids.finished))?.reviewedAt).toBeTruthy();
  });

  it("starts a task saved for later from its screen, which has no follow-up box until then", async () => {
    const { api, ids } = await seeded();
    render(<Root api={api} />);
    await openRecent(/Write three case studies/);
    expect(await screen.findByText("Saved for later. Not started yet.")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Ask for a follow-up" })).toBeNull();
    await click(button("Start"));
    expect(await screen.findByText("Who pays the insurance?")).toBeTruthy();
    expect((await api.tasks.get(ids.later))?.status).toBe("needs-you");
  });
});

describe("the task menu on the board", () => {
  const confirm = async (name: string) => {
    const card = await screen.findByRole("alertdialog");
    await click(within(card).getByRole("button", { name }));
  };

  it("opens from a row's … and from a right-click, and starts, checks and unchecks", async () => {
    const { api, ids } = await seeded();
    const menu = vi.spyOn(api.tasks, "menu");
    await openBoard(api);

    api.pickInMenu("review");
    await act(async () => {
      fireEvent.contextMenu(await row("Proposal for Ferraris"));
    });
    expect(menu).toHaveBeenLastCalledWith(ids.finished);
    await waitFor(async () => expect((await api.tasks.get(ids.finished))?.reviewedAt).toBeTruthy());
    await waitFor(() => expect(inBoard().queryByText("to check")).toBeNull());

    api.pickInMenu("unreview");
    await click(inBoard().getByRole("button", { name: "Options for Proposal for Ferraris" }));
    await waitFor(async () => expect((await api.tasks.get(ids.finished))?.reviewedAt).toBeUndefined());
    expect(await inBoard().findByText("to check")).toBeTruthy();

    // Start goes to the task, as its Start button does.
    api.pickInMenu("start");
    await click(inBoard().getByRole("button", { name: "Options for Write three case studies" }));
    expect(menu).toHaveBeenLastCalledWith(ids.later);
    expect(await screen.findByText("Who pays the insurance?")).toBeTruthy();
    expect((await api.tasks.get(ids.later))?.status).toBe("needs-you");
  });

  it("has a … on every card and in the side panel, and deletes after asking", async () => {
    const { api, ids } = await seeded();
    await api.settings.update({ boardView: "columns" });
    await openBoard(api);
    const card = within(await group("To check")).getByRole("button", { name: "Options for Proposal for Ferraris" });
    expect(card).toBeTruthy();

    await click(inBoard().getByRole("button", { name: "Write three case studies" }));
    const panel = await screen.findByRole("complementary", { name: "Write three case studies" });
    api.pickInMenu("delete");
    await click(within(panel).getByRole("button", { name: "Options for Write three case studies" }));
    await confirm("Cancel");
    expect(await api.tasks.get(ids.later)).toBeTruthy();
    await act(async () => {
      fireEvent.contextMenu(inBoard().getByRole("button", { name: "Write three case studies" }));
    });
    await confirm("Delete");
    expect(await api.tasks.get(ids.later)).toBeNull();
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Write three case studies" })).toBeNull());
    expect(inBoard().queryByRole("button", { name: "Write three case studies" })).toBeNull();
  });

  it("renames on the row, or in the panel's head when picked there", async () => {
    const { api, ids } = await seeded();
    await openBoard(api);
    api.pickInMenu("rename");
    await click(inBoard().getByRole("button", { name: "Options for Write three case studies" }));
    const field = within(await group("Drafts")).getByRole("textbox", { name: "Rename" });
    await write(field, "Case studies");
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(await row("Case studies")).toBeTruthy();
    expect((await api.tasks.get(ids.later))?.title).toBe("Case studies");

    await click(row("Case studies"));
    const panel = await screen.findByRole("complementary", { name: "Case studies" });
    await click(within(panel).getByRole("button", { name: "Options for Case studies" }));
    const inPanel = within(panel).getByRole("textbox", { name: "Rename" });
    await write(inPanel, "Three case studies");
    // Escape keeps the old name, and leaves the panel open.
    fireEvent.keyDown(inPanel, { key: "Escape" });
    expect(within(panel).queryByRole("textbox")).toBeNull();
    expect((await api.tasks.get(ids.later))?.title).toBe("Case studies");
    expect(screen.getByRole("complementary", { name: "Case studies" })).toBeTruthy();
  });

  it("offers only what the task's state allows", async () => {
    const { api, ids } = await seeded();
    // Start isn't in a finished task's menu, so picking it there does nothing.
    api.pickInMenu("start");
    expect(await api.tasks.menu(ids.finished)).toBeNull();
    api.pickInMenu("review");
    expect(await api.tasks.menu(ids.later)).toBeNull();
    expect(await api.tasks.menu(ids.finished)).toBe("review");
  });
});

describe("a task saved for later, opened", () => {
  it("shows its brief, files and project in the task box, and saves the changes without starting", async () => {
    const api = createMemoryApi(intermediate);
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    await api.projects.create({ name: "Website", folder: "/home/giulia/Website" });
    const saved = await api.tasks.saveForLater({
      projectId: "p1",
      brief: "Write three case studies",
      attachments: ["/home/giulia/notes.txt"],
    });
    const startSaved = vi.spyOn(api.tasks, "startSaved");
    render(<Root api={api} />);
    await openRecent(/Write three case studies/);

    const box = await screen.findByRole("textbox", { name: "Describe what you need" });
    await waitFor(() => expect(textOf(box)).toBe("Write three case studies"));
    expect(screen.getByRole("button", { name: "Remove notes.txt" })).toBeTruthy();
    const saveChanges = screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement;
    // Nothing to save until something changes.
    expect(saveChanges.disabled).toBe(true);

    await write(box, "Write two case studies");
    await click(screen.getByRole("button", { name: "Remove notes.txt" }));
    await click(document.querySelector(".under .pick") as HTMLElement);
    await click(await screen.findByRole("menuitem", { name: "Website" }));
    await click(saveChanges);

    await waitFor(async () =>
      expect(await api.tasks.get(saved.id)).toMatchObject({
        status: "draft",
        title: "Write two case studies",
        brief: "Write two case studies",
        projectId: "p2",
        attachments: [],
      }),
    );
    expect(startSaved).not.toHaveBeenCalled();
    expect(saveChanges.disabled).toBe(true);
  });

  it("starts with the brief as edited", async () => {
    const api = createMemoryApi(intermediate);
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    const saved = await api.tasks.saveForLater({ projectId: "p1", brief: "Write three case studies" });
    render(<Root api={api} />);
    await openRecent(/Write three case studies/);
    const box = await screen.findByRole("textbox", { name: "Describe what you need" });
    await write(box, "Write one case study, for Alpi");
    await click(button("Start"));

    expect(await screen.findByText("Who pays the insurance?")).toBeTruthy();
    expect(await api.tasks.get(saved.id)).toMatchObject({
      status: "needs-you",
      brief: "Write one case study, for Alpi",
    });
  });
});

describe("the home's Drafts", () => {
  it("lists the tasks saved for later, with Start, and no Recent of its own", async () => {
    const { api, ids } = await seeded();
    render(<Root api={api} />);
    const todo = await screen.findByRole("region", { name: "Drafts" });
    expect(within(todo).getByText("Write three case studies")).toBeTruthy();
    expect(within(todo).getByText("Website")).toBeTruthy();
    // Only tasks saved for later: the finished one is in the sidebar's Recent tasks, not here.
    expect(within(todo).queryByText("Proposal for Ferraris")).toBeNull();
    const main = within(document.querySelector(".main") as HTMLElement);
    expect(main.queryByText("Recent tasks")).toBeNull();

    await click(within(todo).getByRole("button", { name: "Start: Write three case studies" }));
    expect(await screen.findByText("Who pays the insurance?")).toBeTruthy();
    expect((await api.tasks.get(ids.later))?.status).toBe("needs-you");
  });

  it("opens a task from its row, and shows nothing without tasks saved for later", async () => {
    const api = createMemoryApi(intermediate);
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    await api.tasks.start({ projectId: "p1", brief: "Proposal for Alpi" });
    const { unmount } = render(<Root api={api} />);
    await screen.findAllByText("Proposal for Alpi");
    expect(screen.queryByRole("region", { name: "Drafts" })).toBeNull();
    unmount();

    await api.tasks.saveForLater({ projectId: "p1", brief: "Write three case studies" });
    render(<Root api={api} />);
    const todo = await screen.findByRole("region", { name: "Drafts" });
    await click(within(todo).getByRole("button", { name: /^Write three case studies/ }));
    expect(await screen.findByText("Saved for later. Not started yet.")).toBeTruthy();
  });
});

describe("the message after saving for later", () => {
  it("says where the task went from the home, and Open opens it", async () => {
    const api = createMemoryApi(intermediate);
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    render(<Root api={api} />);
    const box = await screen.findByRole("textbox", { name: "Describe what you need" });
    await write(box, "Draft the newsletter");
    await click(button("Save for later"));
    const status = document.querySelector(".toasts [role=status]") as HTMLElement;
    expect(within(status).getByText("Saved to Drafts")).toBeTruthy();
    await click(within(status).getByRole("button", { name: "Open" }));
    expect(await screen.findByText("Saved for later. Not started yet.")).toBeTruthy();
    expect(within(status).queryByText("Saved to Drafts")).toBeNull();
  });

  it("comes after New on the board too, and Escape closes it", async () => {
    const api = createMemoryApi(intermediate);
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    await openBoard(api);
    await click(button("New"));
    const dialog = await screen.findByRole("dialog");
    await write(within(dialog).getByLabelText("Request"), "Rewrite About");
    await click(within(dialog).getByRole("button", { name: "Save for later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Saved to Drafts")).toBeTruthy();
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "Escape" });
    });
    expect(screen.queryByText("Saved to Drafts")).toBeNull();
  });
});

describe("finished tasks older than a week", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 9, day, 9)).toISOString();
  const done = (id: string, day: number): Task => ({
    id,
    projectId: null,
    title: id,
    brief: id,
    attachments: [],
    workdir: "/tmp",
    model: "m",
    effort: "medium",
    status: "done",
    reviewedAt: at(day),
    steps: [],
    files: [],
    messages: [],
    question: null,
    approval: null,
    review: null,
    error: null,
    createdAt: at(day),
    updatedAt: at(day),
  });

  it("wait behind Show older at the end of Done", async () => {
    const api = createMemoryApi(intermediate);
    render(
      <ConfirmProvider>
        <Board
          api={api}
          tasks={[done("This week", 28), done("Two weeks ago", 15), done("Last month", 2)]}
          projects={[]}
          settings={{ ...DEFAULT_SETTINGS, ...intermediate }}
          onSettings={() => {}}
          allowNoProject
          onOpenTask={() => {}}
          onTaskChanged={() => {}}
          onSavedForLater={() => {}}
          onTaskMenu={() => {}}
          onError={() => {}}
          now={new Date(Date.UTC(2026, 9, 30, 12))}
        />
      </ConfirmProvider>,
    );
    const doneGroup = await group("Done in the last 7 days");
    expect(within(doneGroup).getByRole("button", { name: "This week" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Two weeks ago" })).toBeNull();
    await click(within(doneGroup).getByRole("button", { name: "Show 2 older" }));
    expect(screen.getByRole("button", { name: "Two weeks ago" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Last month" })).toBeTruthy();
    // A date for another day.
    expect(screen.getByText("28 Oct")).toBeTruthy();
    await click(screen.getByRole("button", { name: "Hide older" }));
    expect(screen.queryByRole("button", { name: "Last month" })).toBeNull();
  });

  it("puts Hide older only in the column that had older tasks", async () => {
    const api = createMemoryApi(intermediate);
    render(
      <ConfirmProvider>
        <Board
          api={api}
          tasks={[done("Last month", 2), { ...done("Saved", 29), status: "draft", reviewedAt: undefined }]}
          projects={[]}
          settings={{ ...DEFAULT_SETTINGS, ...intermediate, boardView: "columns" }}
          onSettings={() => {}}
          allowNoProject
          onOpenTask={() => {}}
          onTaskChanged={() => {}}
          onSavedForLater={() => {}}
          onTaskMenu={() => {}}
          onError={() => {}}
          now={new Date(Date.UTC(2026, 9, 30, 12))}
        />
      </ConfirmProvider>,
    );
    await click(await screen.findByRole("button", { name: "Show 1 older" }));
    expect(screen.getAllByRole("button", { name: "Hide older" })).toHaveLength(1);
  });
});

describe("a running task's line", () => {
  const at = new Date(Date.UTC(2026, 9, 26, 9)).toISOString();
  const running = (id: string, steps: Task["steps"]): Task => ({
    id,
    projectId: null,
    title: id,
    brief: id,
    attachments: [],
    workdir: "/tmp",
    model: "m",
    effort: "medium",
    status: "running",
    steps,
    files: [],
    messages: [],
    question: null,
    approval: null,
    review: null,
    error: null,
    createdAt: at,
    updatedAt: at,
  });
  const tasks = [
    running("Quiet one", []),
    running("Planned one", [
      { text: "Read the price list", status: "done" },
      { text: "Write the quote", status: "in_progress" },
      { text: "Check the totals", status: "pending" },
    ]),
  ];
  const board = (boardView: "list" | "columns") =>
    render(
      <ConfirmProvider>
        <Board
          api={createMemoryApi(intermediate)}
          tasks={tasks}
          projects={[]}
          settings={{ ...DEFAULT_SETTINGS, ...intermediate, boardView }}
          onSettings={() => {}}
          allowNoProject
          onOpenTask={() => {}}
          onTaskChanged={() => {}}
          onSavedForLater={() => {}}
          onTaskMenu={() => {}}
          onError={() => {}}
        />
      </ConfirmProvider>,
    );

  it("on a card, doesn't say again what its working tag says", async () => {
    board("columns");
    const column = await group("Running");
    expect(within(column).getByText("working")).toBeTruthy();
    expect(within(column).queryByText("Working")).toBeNull();
    expect(within(column).getByText("working · 2 of 3")).toBeTruthy();
    expect(within(column).getByText("Write the quote")).toBeTruthy();
    expect(within(column).queryByText(/Step 2 of 3/)).toBeNull();
  });

  it("in the list, where the group has no tag, still says it's working and which step", async () => {
    board("list");
    const running = await group("Running");
    expect(within(running).getByText("Working")).toBeTruthy();
    expect(within(running).getByText("Step 2 of 3 · Write the quote")).toBeTruthy();
  });
});

describe("the list's wide columns", () => {
  const at = new Date(Date.UTC(2026, 9, 26, 9)).toISOString();
  const made = (name: string) => ({ path: `/tmp/${name}`, kind: "add" as const, role: "made" as const });
  const task = (id: string, extra: Partial<Task>): Task => ({
    id,
    projectId: null,
    title: id,
    brief: id,
    attachments: [],
    workdir: "/tmp",
    provider: "codex",
    model: "gpt-6.1-terra",
    effort: "medium",
    choice: "balanced",
    status: "done",
    reviewedAt: at,
    steps: [],
    files: [],
    messages: [],
    question: null,
    approval: null,
    review: null,
    error: null,
    createdAt: at,
    updatedAt: at,
    ...extra,
  });
  const board = (tasks: Task[]) =>
    render(
      <ConfirmProvider>
        <Board
          api={createMemoryApi(intermediate)}
          tasks={tasks}
          projects={[]}
          settings={{ ...DEFAULT_SETTINGS, ...intermediate }}
          onSettings={() => {}}
          allowNoProject
          onOpenTask={() => {}}
          onTaskChanged={() => {}}
          onSavedForLater={() => {}}
          onTaskMenu={() => {}}
          onError={() => {}}
          skills={[{ id: "proposals", title: "Sales proposals" }]}
        />
      </ConfirmProvider>,
    );
  const rowOf = async (name: string) => (await row(name)).parentElement as HTMLElement;
  const column = (el: HTMLElement, name: "bfiles" | "bwith") => el.querySelector(`.${name}`)?.textContent;

  it("names two files a task made, then how many more, leaving out the ones it deleted", async () => {
    board([
      task("Three files", {
        files: [
          made("offer.docx"),
          made("prices.xlsx"),
          { path: "/tmp/old.pdf", kind: "delete", role: "made" },
          made("notes.pdf"),
          { path: "/tmp/brief.pdf", kind: "update", role: "used" },
        ],
      }),
      task("One file", { files: [made("table.xlsx")] }),
    ]);
    expect(column(await rowOf("Three files"), "bfiles")).toBe("offer.docxprices.xlsx+1");
    expect(column(await rowOf("One file"), "bfiles")).toBe("table.xlsx");
  });

  it("gives a finished task's answer as a line of its own, kept apart from the line that names its files", async () => {
    board([
      task("Answered", {
        files: [made("offer.docx")],
        messages: [
          { from: "user", text: "Write it", at },
          { from: "agent", text: "Working on it.", at },
          { from: "agent", text: "I wrote the **offer**, with the 2027 prices.", at },
        ],
      }),
      task("Failed", { status: "failed", error: "No network", messages: [{ from: "agent", text: "Halfway", at }] }),
    ]);
    const answered = await rowOf("Answered");
    expect(answered.querySelector(".s-says")?.textContent).toBe("I wrote the offer, with the 2027 prices.");
    expect(answered.querySelector(".s-line")?.textContent).toBe("offer.docx");
    // A task that didn't finish keeps its one line, which says what went wrong.
    const failed = await rowOf("Failed");
    expect(failed.querySelector(".s-says")).toBeNull();
    expect(failed.querySelector(".s-line")?.textContent).toBe("Error: No network");
  });

  it("says which skill and AI made the task, and nothing for one saved for later", async () => {
    board([
      task("Chosen skill", { skillsChosen: ["proposals"], skillsUsed: ["@word", "proposals"], provider: "claude" }),
      task("Three skills", { skillsChosen: ["proposals", "minutes", "prices"], provider: "claude" }),
      task("Read a guide", { skillsUsed: ["@word"], choice: "custom", model: "gpt-6.1-sol" }),
      task("No skill", { choice: "fast" }),
      task("Saved", { status: "draft", reviewedAt: undefined }),
    ]);
    expect(column(await rowOf("Chosen skill"), "bwith")).toBe("Sales proposalsClaude · Balanced");
    // Of several the user chose, the first and how many more, with all of them in the tooltip.
    const three = await rowOf("Three skills");
    expect(column(three, "bwith")).toBe("Sales proposals+2Claude · Balanced");
    expect(three.querySelector(".bwith [title]")?.getAttribute("title")).toBe("Sales proposals, minutes, prices");
    // A skill missing from the list shows by its folder name.
    expect(column(await rowOf("Read a guide"), "bwith")).toBe("wordChatGPT · GPT-6.1 Sol");
    expect(column(await rowOf("No skill"), "bwith")).toBe("ChatGPT · Fast");
    expect(column(await rowOf("Saved"), "bwith")).toBe("");
  });
});

describe("the list's skill titles", () => {
  it("come from the skills list even when the Skills section is off", async () => {
    const api = createMemoryApi({ ...intermediate, sections: { skills: false } });
    const project = await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    const made = await api.tasks.start({ projectId: project.id, brief: "Write the offer" });
    api.emit(made.id, { type: "activity", kind: "skill", target: "@word" });
    await api.tasks.answer(made.id, ["Yes"]);
    const guide = (await api.skills.list()).find((s) => s.id === "@word");
    await openBoard(api);
    const with_ = (await row("Write the offer")).parentElement?.querySelector(".bwith")?.textContent ?? "";
    expect(guide?.title).toBeTruthy();
    expect(with_.startsWith(guide?.title ?? "-")).toBe(true);
  });

  it("with Skills off, are read only while the board is open", async () => {
    const api = createMemoryApi({ ...intermediate, sections: { skills: false } });
    const list = vi.spyOn(api.skills, "list");
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await click(button("Projects"));
    await screen.findByRole("heading", { level: 1, name: "Projects" });
    expect(list).not.toHaveBeenCalled();
    await click(button("Board"));
    await screen.findByRole("heading", { level: 1, name: "Board" });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("with Skills off, fall back to the folder names without an error when the list can't be read", async () => {
    const api = createMemoryApi({ ...intermediate, sections: { skills: false } });
    const made = await api.tasks.start({ projectId: null, brief: "Write the offer" });
    api.emit(made.id, { type: "activity", kind: "skill", target: "@word" });
    await api.tasks.answer(made.id, ["Yes"]);
    api.skills.list = () => Promise.reject(new Error("The skills folder can't be read."));
    await openBoard(api);
    const with_ = (await row("Write the offer")).parentElement?.querySelector(".bwith")?.textContent ?? "";
    expect(with_.startsWith("word")).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a row's answer line", () => {
  const says = (...texts: string[]) =>
    answerLine({ messages: texts.map((text, i) => ({ from: i % 2 ? "agent" : "user", text, at: "" })) });

  it("is the AI's last message, as plain text on one line without its headings", () => {
    expect(
      says(
        "Brief",
        "First",
        "Follow-up",
        "## Done\n\n- Read the **notes** and `prices.xlsx`\n1. Wrote [the offer](offer.docx)\n> *Check* clause 4",
      ),
    ).toBe("Read the notes and prices.xlsx Wrote the offer Check clause 4");
  });

  it("keeps underscores and lone asterisks that aren't Markdown, and leaves out code fences", () => {
    expect(says("Brief", "Saved spese_ottobre.xlsx, 3 * 4 rows\n```\nok\n```")).toBe(
      "Saved spese_ottobre.xlsx, 3 * 4 rows ok",
    );
  });

  it("keeps the underscores of a name in code, and leaves out strikethrough marks and ~~~ fences", () => {
    expect(says("Brief", "Open `__init__.py` and ~~delete~~ keep it\n~~~\nok\n~~~")).toBe(
      "Open __init__.py and delete keep it ok",
    );
  });

  it("keeps the text in code as it is", () => {
    expect(says("Brief", "Put `=A2*B2+C2*D2` in E2, then `**kwargs`")).toBe("Put =A2*B2+C2*D2 in E2, then **kwargs");
  });

  it("is empty when the last message is the user's, so a follow-up never shows the answer before it", () => {
    expect(says("Brief", "Wrote the offer", "Make it shorter")).toBe("");
  });

  it("is empty before the AI says anything, and keeps at most 300 characters", () => {
    expect(says("Brief")).toBe("");
    expect(says("Brief", "a".repeat(1000))).toHaveLength(300);
  });
});
