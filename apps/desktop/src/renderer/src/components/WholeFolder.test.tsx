import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LanguageContext } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import type { FolderCopy, FolderPlan, Task } from "../../../shared/model";
import { FolderNote, folderFate, folderRow, WholeFolder } from "./WholeFolder";

afterEach(cleanup);

const at = new Date(new Date().setHours(15, 2, 0, 0)).toISOString();
const folder: FolderCopy = { msg: 0, at, dir: "folder-1", changed: 3, files: [] };
const task = (over: Partial<Task> = {}): Task =>
  ({
    id: "t1",
    projectId: "p",
    workdir: "/work",
    status: "done",
    files: [{ path: "/work/offer.docx", kind: "update", role: "made" }],
    messages: [{ from: "user", text: "Update the prices", at }],
    createdAt: at,
    folder,
    ...over,
  }) as Task;
const say = (over: Partial<Task>, copy?: Partial<FolderCopy>) =>
  folderRow(task({ ...(copy ? { folder: { ...folder, ...copy } } : {}), ...over }), "en");

describe("the row for the whole folder", () => {
  it("offers a restore, an undo, or the reason there's neither", () => {
    expect(say({})).toEqual({ say: "folder.before", action: "restore" });
    expect(say({ status: "running" })).toEqual({ say: "folder.running" });
    expect(say({ status: "needs-you" })).toEqual({ say: "folder.running" });
    expect(say({}, { changed: 0 })).toEqual({ say: "folder.same" });
    expect(say({}, { dir: undefined, off: "large", size: 38e9 })).toEqual({ say: "folder.large", size: "38 GB" });
    expect(say({}, { dir: undefined, off: "large" })).toEqual({ say: "folder.many" });
    expect(say({}, { dir: undefined, off: "room" })).toEqual({ say: "folder.room" });
    expect(say({}, { dir: undefined, off: "failed" })).toEqual({ say: "folder.failed" });
    expect(say({}, { removed: true })).toEqual({ say: "folder.removed" });
    const restored = { at, back: [], trashed: [] };
    expect(say({}, { restored })).toEqual({ say: "folder.restored", action: "undo" });
    expect(say({}, { restored, removed: true })).toEqual({ say: "folder.restored" });
    const failed = [{ path: "/work/a", why: "locked" as const }];
    expect(say({}, { restored: { ...restored, failed } })).toEqual({ say: "folder.partly", action: "details" });
  });

  it("says nothing for a quick edit, and that there's no copy for a task from before", () => {
    expect(say({ projectId: null })).toBeNull();
    expect(say({ folder: undefined })).toEqual({ say: "folder.old" });
    expect(say({ folder: undefined, files: [] })).toBeNull();
    // An older version of the app ran the task's last message, so the copy is from the one before.
    const messages = [...task().messages, { from: "user" as const, text: "Go on", at, followUp: true }];
    expect(say({ messages })).toEqual({ say: "folder.old" });
    // An answer carries on with the same message.
    expect(say({ messages: [...task().messages, { from: "user", text: "2027", at }] })?.action).toBe("restore");
  });
});

const plan: FolderPlan = {
  at,
  back: [
    { path: "/work/offer.docx", by: "changed" },
    { path: "/work/2026/prices.xlsx", by: "deleted" },
  ],
  trash: ["/work/offer.pdf"],
  stays: [{ path: "/work/notes.docx", why: "you", at: new Date(new Date().setHours(15, 20, 0, 0)).toISOString() }],
};

function show(files: Partial<TostWorkApi["files"]>, over: Partial<Task> = {}, onError = vi.fn(), busy = false) {
  const api = { files } as unknown as TostWorkApi;
  const ui = (t: Task) => (
    <LanguageContext.Provider value="en">
      <WholeFolder api={api} task={t} busy={busy} onError={onError} />
    </LanguageContext.Provider>
  );
  const { rerender } = render(ui(task(over)));
  return { onError, update: (t: Partial<Task>) => rerender(ui(task(t))) };
}
const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

describe("the card for the whole folder", () => {
  it("lists what comes back, what goes and what stays, and restores only once confirmed", async () => {
    const restoreFolder = vi.fn(async () => task());
    show({ folderPlan: async () => plan, restoreFolder });
    await press(/The whole folder/);
    const card = within(screen.getByRole("alertdialog", { name: "Restore the folder as it was at 15:02?" }));
    expect(card.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "offer.docx · changed by the AI",
      "2026/prices.xlsx · deleted by the AI",
      "offer.pdf · made by the AI",
      "notes.docx · you changed it at 15:20, after the AI",
    ]);
    expect(restoreFolder).not.toHaveBeenCalled();
    await press("Restore the folder");
    expect(restoreFolder).toHaveBeenCalledWith("t1");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("drops a card made for the message before, also one that was still on its way", async () => {
    const later = { folder: { ...folder, dir: "folder-2" } };
    const { update } = show({ folderPlan: async () => plan });
    await act(async () => fireEvent.click(screen.getByRole("button")));
    expect(screen.queryByRole("alertdialog")).toBeTruthy();
    update(later);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    cleanup();
    let answer = (_: FolderPlan) => {};
    const slow = show({ folderPlan: () => new Promise<FolderPlan>((resolve) => (answer = resolve)) });
    await act(async () => fireEvent.click(screen.getByRole("button")));
    slow.update(later);
    await act(async () => answer(plan));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("can't be pressed while another task works in the folder, and says so", () => {
    show({}, {}, vi.fn(), true);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("You can restore it when the other task working in this folder stops")).toBeTruthy();
  });

  it("offers nothing to confirm when there's nothing to restore", async () => {
    show({ folderPlan: async () => ({ ...plan, back: [], trash: [] }) });
    await press(/The whole folder/);
    expect(screen.queryByRole("button", { name: "Restore the folder" })).toBeNull();
    expect(screen.getByText(/There's nothing to restore/)).toBeTruthy();
  });

  it("stays open with the reason when the restore couldn't start", async () => {
    show({ folderPlan: async () => plan, restoreFolder: () => Promise.reject(new Error("Nothing was changed")) });
    await press(/The whole folder/);
    await press("Restore the folder");
    expect(screen.getByRole("alert").textContent).toBe("Nothing was changed");
  });

  it("says exactly what didn't come back, and lets the user try again or undo", async () => {
    const restored = {
      at,
      back: ["/work/offer.docx"],
      trashed: ["/work/offer.pdf"],
      failed: [{ path: "/work/2026/prices.xlsx", why: "locked" as const }],
    };
    const partly = { folder: { ...folder, restored } };
    const undoFolder = vi.fn(async () => ({ task: task(), stayed: [] }));
    const { update } = show({
      folderPlan: async () => plan,
      restoreFolder: async () => {
        update(partly);
        return task(partly);
      },
      undoFolder,
    });
    await press(/The whole folder/);
    await press("Restore the folder");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "2026/prices.xlsx · it's open in another app",
      "offer.docx",
      "offer.pdf",
    ]);
    await press("Close");
    await press(/Only partly restored/);
    await press("Undo");
    expect(undoFolder).toHaveBeenCalledWith("t1");
  });

  it("names the files an undo left as they are", async () => {
    const restored = { at, back: ["/work/offer.docx"], trashed: [] };
    const stayed = [{ path: "/work/offer.docx", why: "changed" as const }];
    const { onError } = show(
      { undoFolder: async () => ({ task: task(), stayed }) },
      { folder: { ...folder, restored } },
    );
    await press(/Restored as it was at 15:02/);
    expect(onError.mock.calls[0]?.[0].message).toBe(
      "Undone, except for these files, which stayed as they are: offer.docx",
    );
  });
});

describe("after a restore", () => {
  it("says so in the conversation, with what stayed", () => {
    const { container } = render(<FolderNote task={task()} to={at} />);
    expect(container.textContent).toBe(
      "You restored the folder as it was at 15:02. This answer's changes to the files are undone.",
    );
    cleanup();
    const partly = render(<FolderNote task={task()} to={at} left={["/work/a.docx", "/work/b.docx"]} />);
    expect(partly.container.textContent).toMatch(/only part .* stayed as they were: a\.docx, b\.docx\./);
  });

  it("knows what became of each file, also one in a folder that went to the Trash", () => {
    const t = task({ folder: { ...folder, restored: { at, back: ["/work/a"], trashed: ["/work/out"] } } });
    expect(["/work/a", "/work/out/b.pdf", "/work/outside.pdf"].map((p) => folderFate(t, p))).toEqual([
      "back",
      "trash",
      null,
    ]);
  });
});
