import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { createMemoryApi } from "@/lib/memoryApi";

const FOLDER = "/Users/giulia/Alpi Logistica";
const click = (el: HTMLElement) =>
  act(async () => {
    fireEvent.click(el);
  });

/** The app open on a quick edit that has finished, with one project beside it. */
async function opened({ finish = true } = {}) {
  const api = createMemoryApi();
  const project = await api.projects.create({ name: "Alpi Logistica", description: "", folder: FOLDER });
  const { id } = await api.tasks.start({ projectId: null, brief: "Fix the typos", attachments: ["/tmp/quote.docx"] });
  if (finish) {
    api.emit(id, { type: "withdrawn", id: (await api.tasks.get(id))?.question?.id ?? "" });
    api.emit(id, { type: "file", change: { path: "/tmp/quote.docx", kind: "update", role: "made" } });
    api.emit(id, { type: "message", text: "I fixed six typos." });
    api.emit(id, { type: "done" });
  }
  render(<App userName="Giulia" api={api} />);
  const [row] = await screen.findAllByText("Fix the typos");
  await click(row as HTMLElement);
  return { api, id, project };
}

const button = () => screen.getByRole("button", { name: "Move to project" });
const pick = async (name: string) => {
  await click(button());
  await click(await screen.findByRole("menuitem", { name }));
};
const card = () => screen.findByRole("alertdialog", { name: "Move this task to Alpi Logistica?" });

describe("moving a quick edit into a project", () => {
  it("says what happens, moves it, and shows it as a task of the project", async () => {
    const { api, id, project } = await opened();
    api.inFolder.set(FOLDER, ["quote.docx"]);
    const revealed = vi.spyOn(api.tasks, "reveal");
    await pick("Alpi Logistica");
    const asks = await card();
    await within(asks).findByText("Will move into the project folder");
    expect(
      within(asks)
        .getAllByRole("listitem")
        .map((line) => line.textContent),
    ).toEqual([
      'quote.docx (edited by the AI), saved as "quote 2.docx" because a file with that name already exists',
      "Your original file, unchanged",
      "The existing quote.docx in the project",
      "The conversation, which continues in the project",
    ]);
    expect((await api.tasks.get(id))?.projectId).toBeNull();

    await click(within(asks).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(await api.tasks.get(id)).toMatchObject({ projectId: project.id, workdir: FOLDER });
    expect(screen.queryByRole("button", { name: "Move to project" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save a copy" })).toBeNull();
    expect(screen.queryByText(/outside any project/)).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: /Fix the typos/ })).toBeTruthy();

    expect(screen.getByText("Moved to Alpi Logistica")).toBeTruthy();
    const toast = screen.getByText("Moved to Alpi Logistica").closest(".toast") as HTMLElement;
    await click(within(toast).getByRole("button", { name: "Show in folder" }));
    expect(revealed).toHaveBeenCalledWith(id);
  });

  it("leaves everything as it was on Cancel, and keeps the card up with the reason when the move fails", async () => {
    const { api, id } = await opened();
    await pick("Alpi Logistica");
    await click(within(await card()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((await api.tasks.get(id))?.projectId).toBeNull();

    const move = vi.spyOn(api.tasks, "move").mockRejectedValueOnce(new Error("There isn't enough free space"));
    await pick("Alpi Logistica");
    await screen.findByText("Your original file, unchanged");
    const yes = within(await card()).getByRole("button", { name: "Move" });
    // Two clicks before the first one is answered.
    await act(async () => {
      fireEvent.click(yes);
      fireEvent.click(yes);
    });
    expect(move).toHaveBeenCalledOnce();
    expect(within(await card()).getByRole("alert").textContent).toContain("There isn't enough free space");
    expect((await api.tasks.get(id))?.projectId).toBeNull();
    await click(within(await card()).getByRole("button", { name: "Move" }));
    await waitFor(async () => expect((await api.tasks.get(id))?.projectId).toBeTruthy());
  });

  it("can't go ahead when what would happen can't be told, and says why", async () => {
    const { api } = await opened();
    vi.spyOn(api.tasks, "movePlan").mockRejectedValue(new Error("The project's folder isn't there any more"));
    await pick("Alpi Logistica");
    expect((await within(await card()).findByRole("alert")).textContent).toContain("isn't there any more");
    expect(within(await card()).getByRole("button", { name: "Move" })).toHaveProperty("disabled", true);
  });

  it("is off while the task waits for the user", async () => {
    await opened({ finish: false });
    expect(button()).toHaveProperty("disabled", true);
    expect(button().title).toBe("Available once the task stops");
  });

  it("asks from the task's menu too, and into a project made on the spot", async () => {
    const { api, id, project } = await opened();
    api.pickInMenu(`move:${project.id}`);
    const rows = screen.getAllByText("Fix the typos");
    await act(async () => {
      fireEvent.contextMenu(rows[0] as HTMLElement);
    });
    await click(within(await card()).getByRole("button", { name: "Cancel" }));

    await pick("New project…");
    const dialog = await screen.findByRole("dialog");
    await click(within(dialog).getByRole("button", { name: "Choose folder" }));
    fireEvent.change(within(dialog).getAllByRole("textbox")[0] as HTMLElement, { target: { value: "Ferraris" } });
    await click(within(dialog).getByRole("button", { name: "Create project" }));
    const asks = await screen.findByRole("alertdialog", { name: "Move this task to Ferraris?" });
    await within(asks).findByText("Your original file, unchanged");
    await click(within(asks).getByRole("button", { name: "Move" }));
    const made = (await api.projects.list()).find((p) => p.name === "Ferraris");
    await waitFor(async () => expect((await api.tasks.get(id))?.projectId).toBe(made?.id));
  });
});
