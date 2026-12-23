/** @vitest-environment node */
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EngineEvent, FileChange, Project, Task } from "../shared/model";
import type { Engine } from "./engine/engine";
import { TaskRunner } from "./engine/runner";
import { readablePath } from "./files";
import { fileGuard } from "./guard";
import { chipsSinceMove, copyNew, QuickEditMoves } from "./moveQuickEdit";
import { Store } from "./store/store";
import { UserError } from "./userError";

const AT = "2026-12-23T10:00:00.000Z";

/** An error as the file system gives it. */
const failure = (code: string) => Object.assign(new Error(`${code}: it failed`), { code });

let base: string;
let quick: string;
let work: string;
let project: string;
let store: Store;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "tw-move-")));
  quick = join(base, "quick");
  work = join(quick, "q1");
  project = join(base, "Alpi Logistica");
  await mkdir(work, { recursive: true });
  await mkdir(project);
  store = new Store(":memory:");
  store.saveProject({
    id: "p1",
    name: "Alpi Logistica",
    description: "",
    folder: project,
    instructions: "",
    createdAt: AT,
  });
});

afterEach(async () => {
  store.close();
  await rm(base, { recursive: true, force: true });
});

/** Writes files, each with the text given, making their folders. */
async function put(folder: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, name)), { recursive: true });
    await writeFile(join(folder, name), text);
  }
}

/** Every file under a folder, by its path in it, with its text. */
async function tree(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true }).catch(() => [])) {
    const path = join(entry.parentPath, entry.name);
    if (entry.isFile()) found[relative(folder, path).split(sep).join("/")] = await readFile(path, "utf8");
  }
  return found;
}

const made = (path: string, kind: FileChange["kind"] = "add"): FileChange => ({ path, kind, role: "made" });

function save(task: Partial<Task> = {}): Task {
  const full: Task = {
    id: "t1",
    projectId: null,
    title: "Correct the quote",
    brief: "Correct the quote",
    attachments: [],
    workdir: work,
    model: "m",
    effort: "medium",
    status: "done",
    steps: [],
    files: [],
    messages: [{ from: "user", text: "Correct the quote", at: AT }],
    question: null,
    approval: null,
    review: null,
    error: null,
    createdAt: AT,
    updatedAt: AT,
    ...task,
  };
  store.saveTask(full);
  return full;
}

/** A runner on the store, with the moves, whose copies can be made to fail, and what it logged. */
function setup(copyFile: typeof copyNew = copyNew, run: Engine["run"] = async function* () {}) {
  const logged: string[] = [];
  const log = (_level: string, message: string) => void logged.push(message);
  const moves = new QuickEditMoves(store, quick, log, copyFile);
  const engine = { run, answer: () => false, decide: () => false } as unknown as Engine;
  const runner = new TaskRunner(
    store,
    engine,
    () => {},
    () => AT,
    fileGuard(join(base, "kept"), async () => {}),
  );
  const move = () => runner.moveToProject("t1", "p1", (task, into) => moves.copy(task, into));
  const plan = () => {
    const { task, project: into } = runner.movable("t1", "p1");
    return moves.plan(task, into);
  };
  return { moves, runner, move, plan, logged };
}

const now = () => {
  const task = store.getTask("t1");
  if (!task) throw new Error("The task is gone");
  return task;
};

describe("moving a quick edit into a project", () => {
  it("takes the file as the AI left it and the ones it made, and makes it a task of the project", async () => {
    await put(work, { "quote.docx": "new", "summary.docx": "made" });
    const [quote, summary] = [join(work, "quote.docx"), join(work, "summary.docx")];
    const before = save({
      attachments: [quote],
      files: [made(quote, "update"), made(summary)],
      messages: [{ from: "user", text: "Correct the quote", at: AT, attachments: [quote] }],
      sessionId: "s1",
    });
    const { move, plan } = setup();
    expect(await plan()).toEqual({
      files: [
        { name: "quote.docx", as: "quote.docx", folder: false, by: "edited" },
        { name: "summary.docx", as: "summary.docx", folder: false, by: "made" },
      ],
      gone: [],
      originals: ["quote.docx"],
    });
    expect(now()).toEqual(before);
    expect(await tree(project)).toEqual({});

    const moved = await move();
    expect(moved).toEqual(now());
    expect(await tree(project)).toEqual({ "quote.docx": "new", "summary.docx": "made" });
    expect(moved).toMatchObject({
      projectId: "p1",
      workdir: project,
      attachments: [join(project, "quote.docx")],
      files: [made(join(project, "quote.docx"), "update"), made(join(project, "summary.docx"))],
      sessionId: "s1",
      updatedAt: AT,
      moved: {
        from: work,
        sessionId: "s1",
        files: [
          { from: quote, to: join(project, "quote.docx") },
          { from: summary, to: join(project, "summary.docx") },
        ],
      },
    });
    expect(moved.moving).toBeUndefined();
    expect(moved.messages[0]?.attachments).toEqual([join(project, "quote.docx")]);
    expect(store.listProjectTasks("p1")).toHaveLength(1);
    // Previews read the files at their new place, and the temporary folder is gone.
    expect(await readablePath(moved, join(project, "quote.docx"))).toBe(join(project, "quote.docx"));
    expect(await readdir(quick)).toEqual([]);
  });

  it("gives a taken name a number and leaves what's there alone", async () => {
    await put(work, { "quote.docx": "mine", "site/index.html": "page", "site/css/a.css": "css" });
    await put(project, { "quote.docx": "theirs", "quote 2.docx": "theirs too", "site/index.html": "their page" });
    save({ files: [made(join(work, "quote.docx")), made(join(work, "site/index.html"))] });
    const { move, plan } = setup();
    expect((await plan()).files).toEqual([
      { name: "quote.docx", as: "quote 3.docx", folder: false, by: "made" },
      { name: "site", as: "site 2", folder: true, by: "made" },
    ]);
    expect((await move()).files.map((f) => f.path)).toEqual([
      join(project, "quote 3.docx"),
      join(project, "site 2", "index.html"),
    ]);
    expect(await tree(project)).toEqual({
      "quote.docx": "theirs",
      "quote 2.docx": "theirs too",
      "quote 3.docx": "mine",
      "site/index.html": "their page",
      // What a folder holds stays together, so the page still finds its style sheet.
      "site 2/index.html": "page",
      "site 2/css/a.css": "css",
    });
  });

  it("takes the next number when a name is taken between the check and the copy", async () => {
    await put(work, { "quote.docx": "mine" });
    save({ files: [made(join(work, "quote.docx"))] });
    let raced = false;
    const { move } = setup(async (from, to) => {
      if (!raced) await writeFile(to, "someone else's");
      raced = true;
      return copyNew(from, to);
    });
    expect((await move()).files).toEqual([made(join(project, "quote 2.docx"))]);
    expect(await tree(project)).toEqual({ "quote.docx": "someone else's", "quote 2.docx": "mine" });
  });

  it("doesn't take a name through a link that leads nowhere", async () => {
    await put(work, { "quote.docx": "mine" });
    await symlink(join(base, "elsewhere.docx"), join(project, "quote.docx"));
    save({ files: [made(join(work, "quote.docx"))] });
    expect((await setup().move()).files).toEqual([made(join(project, "quote 2.docx"))]);
    expect(await tree(base)).not.toHaveProperty("elsewhere.docx");
  });

  it("tells apart two names a Mac or Windows disk takes as one", async () => {
    await put(work, { "Quote.docx": "one", "quote.docx": "two" });
    // A disk that compares names without case holds only one of them.
    if ((await readdir(work)).length < 2) return;
    save({ files: [made(join(work, "Quote.docx")), made(join(work, "quote.docx"))] });
    const names = (await setup().plan()).files.map((f) => f.as.toLowerCase()).sort();
    expect(names).toEqual(["quote 2.docx", "quote.docx"]);
  });

  it("takes files the AI made without saying so, and leaves hidden ones and links where they are", async () => {
    await put(work, { "quote.docx": "q", "unreported.xlsx": "x", ".cache/a": "c" });
    await put(base, { "secret.txt": "secret" });
    await symlink(join(base, "secret.txt"), join(work, "link.txt"));
    save({ files: [made(join(work, "quote.docx")), made(join(work, "link.txt"))] });
    const { move, plan, logged } = setup();
    expect(await plan()).toMatchObject({ gone: [] });
    const moved = await move();
    expect(await tree(project)).toEqual({ "quote.docx": "q", "unreported.xlsx": "x" });
    // The link leads out of the folder, so its target was never the task's file.
    expect(moved.files).toEqual([made(join(project, "quote.docx"))]);
    expect(await tree(base)).toMatchObject({ "secret.txt": "secret", "quick/q1/.cache/a": "c" });
    expect(logged.join()).toContain("still holds files");
  });

  it("moves the conversation when the working copy is gone, folder and all", async () => {
    const quote = join(work, "quote.docx");
    save({ attachments: [quote], files: [made(quote, "update")], sessionId: "s1" });
    await rm(work, { recursive: true });
    const { move, plan } = setup();
    expect(await plan()).toEqual({ files: [], gone: ["quote.docx"], originals: ["quote.docx"] });
    expect(await move()).toMatchObject({
      projectId: "p1",
      workdir: project,
      files: [],
      attachments: [],
      sessionId: "s1",
    });
    expect(await tree(project)).toEqual({});
  });

  it("restores a kept version at the file's new place, and one of a deleted file under a free name", async () => {
    await put(work, { "quote.docx": "new" });
    await put(base, { "kept/t1/a": "old quote", "kept/t1/b": "old notes" });
    await put(project, { "notes.docx": "theirs" });
    const [quote, notes] = [join(work, "quote.docx"), join(work, "notes.docx")];
    save({
      files: [made(quote, "update"), made(notes, "delete")],
      kept: [
        { path: quote, copy: join(base, "kept/t1/a"), at: AT, reason: "overwrite" },
        { path: notes, copy: join(base, "kept/t1/b"), at: AT, reason: "overwrite" },
      ],
    });
    const { move, runner } = setup();
    expect((await move()).files.map((f) => f.path)).toEqual([
      join(project, "quote.docx"),
      join(project, "notes 2.docx"),
    ]);
    await runner.restore("t1", join(project, "quote.docx"));
    await runner.restore("t1", join(project, "notes 2.docx"));
    expect(await tree(project)).toEqual({
      "quote.docx": "old quote",
      "notes.docx": "theirs",
      "notes 2.docx": "old notes",
    });
  });

  it("makes the files the task made the user's, so the AI asks before changing them", async () => {
    await put(work, { "a.docx": "a" });
    const a = join(work, "a.docx");
    save({ status: "stopped", own: [a], ownSeen: { [a]: { mtimeMs: 1, size: 1 } } });
    const moved = await setup().move();
    expect(await tree(project)).toEqual({ "a.docx": "a" });
    expect(moved.own).toBeUndefined();
    expect(moved.ownSeen).toBeUndefined();
  });

  it("numbers a name the project has in another case", async () => {
    await put(work, { "quote.docx": "mine" });
    await put(project, { "Quote.docx": "theirs" });
    save();
    await setup().move();
    expect(await tree(project)).toEqual({ "Quote.docx": "theirs", "quote 2.docx": "mine" });
  });

  it("refuses a project inside the quick edit's own folder, and leaves everything there", async () => {
    await put(work, { "quote.docx": "mine", "inner/their.txt": "theirs" });
    const before = save();
    const into = { ...store.getProject("p1"), folder: join(work, "inner") } as Project;
    store.saveProject(into);
    await expect(setup().move()).rejects.toThrow(/inside this quick edit's temporary folder/);
    expect(now()).toEqual(before);
    expect(await tree(work)).toEqual({ "quote.docx": "mine", "inner/their.txt": "theirs" });
  });

  it("removes nothing through a link that took the quick edit's folder's place", async () => {
    const elsewhere = join(base, "elsewhere");
    await put(elsewhere, { "quote.docx": "theirs" });
    await rm(work, { recursive: true, force: true });
    await symlink(elsewhere, work);
    save();
    await setup().move();
    expect(await tree(elsewhere)).toEqual({ "quote.docx": "theirs" });
  });

  it("keeps the files a message points to, under their new names and where the ones that stay are", async () => {
    const elsewhere = join(base, "list.pdf");
    await put(work, { "logo.png": "mine" });
    await put(project, { "logo.png": "theirs" });
    const text = `Use [logo.png](<./logo.png>), [old.png](<./old.png>) and [list.pdf](<${elsewhere}>)`;
    save({ brief: text, attachments: [join(work, "logo.png")], messages: [{ from: "user", text, at: AT }] });
    const now = `Use [logo 2.png](<./logo 2.png>), [old.png](<${join(work, "old.png")}>) and [list.pdf](<${elsewhere}>)`;
    const moved = await setup().move();
    expect(moved.messages[0]?.text).toBe(now);
    expect(moved.brief).toBe(now);
  });

  it("moves a chip whose file nothing else in the task names", async () => {
    await put(work, { "logo.png": "mine", "b/one.txt": "one" });
    await put(project, { "logo.png": "theirs", "b/x.txt": "theirs" });
    const text = "Use [logo.png](<./logo.png>) and [one.txt](<./b/one.txt>)";
    save({ brief: text, messages: [{ from: "user", text, at: AT }] });
    const moved = await setup().move();
    expect(moved.messages[0]?.text).toBe("Use [logo 2.png](<./logo 2.png>) and [one.txt](<./b 2/one.txt>)");
    // One written before the move and sent after it.
    const unsent = `Now [logo.png](<${join(work, "logo.png")}>), [one.txt](<${join(work, "b/one.txt")}>), [c](<${join(base, "c")}>)`;
    expect(chipsSinceMove(moved, unsent)).toBe(
      `Now [logo 2.png](<${join(project, "logo 2.png")}>), [one.txt](<${join(project, "b 2/one.txt")}>), [c](<${join(base, "c")}>)`,
    );
  });

  it("names the files' new places in a message a sandbox held back", async () => {
    await put(work, { "logo.png": "l" });
    await put(project, { "logo.png": "theirs" });
    const logo = join(work, "logo.png");
    save({ status: "failed", attachments: [logo], sandboxRun: { followUp: `Use this\n- ${logo}` } });
    expect((await setup().move()).sandboxRun).toEqual({ followUp: `Use this\n- ${join(project, "logo 2.png")}` });
  });
});

describe("a move that fails", () => {
  const files = { "a.docx": "a".repeat(10), "b/one.txt": "one", "b/two.txt": "two" };
  const quickEdit = async () => {
    await put(work, files);
    await put(project, { "b/theirs.txt": "theirs" });
    return save({ files: Object.keys(files).map((name) => made(join(work, name))) });
  };

  it.each([
    ["ENOSPC", "error.moveFull"],
    ["EROFS", "error.moveReadOnly"],
    ["EACCES", "error.moveReadOnly"],
    ["EIO", "error.moveFailed"],
  ])("half way with %s leaves the quick edit as it was and nothing in the project", async (code, key) => {
    const before = await quickEdit();
    const { move } = setup(async (from, to) => {
      if (!from.endsWith("two.txt")) return copyNew(from, to);
      // What a full disk leaves: the start of the file.
      await writeFile(to, "tw");
      throw failure(code);
    });
    await expect(move()).rejects.toMatchObject({ key });
    expect(await tree(project)).toEqual({ "b/theirs.txt": "theirs" });
    expect(await readdir(project)).toEqual(["b"]);
    expect(await tree(work)).toEqual(files);
    expect(now()).toEqual(before);
    // And it can be tried again.
    await setup().move();
    expect(await tree(project)).toMatchObject({ "a.docx": files["a.docx"], "b 2/two.txt": "two" });
  });

  it("says so when the project's folder is missing or can't be written in", async () => {
    const before = await quickEdit();
    const { move, plan } = setup();
    await chmod(project, 0o555);
    // Root can write anywhere, so there the folder has to be missing for this to fail.
    if (process.getuid?.() !== 0) await expect(move()).rejects.toMatchObject({ key: "error.moveReadOnly" });
    await chmod(project, 0o755);
    await rm(project, { recursive: true });
    await expect(plan()).rejects.toMatchObject({ key: "error.moveNoFolder" });
    await expect(move()).rejects.toMatchObject({ key: "error.moveNoFolder" });
    expect(now()).toEqual(before);
    expect(await tree(work)).toEqual(files);
  });

  it("doesn't move a file that was saved while it was being copied", async () => {
    await quickEdit();
    const { move } = setup(async (from, to) => {
      const was = await copyNew(from, to);
      if (from.endsWith("a.docx")) await writeFile(from, "saved in Word just now");
      return was;
    });
    await expect(move()).rejects.toMatchObject({ key: "error.moveChanged" });
    expect(now().projectId).toBeNull();
    expect(await readFile(join(work, "a.docx"), "utf8")).toBe("saved in Word just now");
    expect(await tree(project)).toEqual({ "b/theirs.txt": "theirs" });
  });

  it("leaves a file something else put where one was going, and the copy of one that went meanwhile", async () => {
    await quickEdit();
    const { move } = setup(async (from, to) => {
      // Another program is first with this name, and what it wrote is also how the quick edit's file starts.
      if (from.endsWith("two.txt")) await writeFile(to, "tw");
      const was = await copyNew(from, to);
      if (from.endsWith("one.txt")) await rm(from);
      return was;
    });
    await expect(move()).rejects.toMatchObject({ key: "error.moveFailed" });
    expect(await tree(project)).toEqual({ "b/theirs.txt": "theirs", "b 2/one.txt": "one", "b 2/two.txt": "tw" });
    expect(now()).toMatchObject({ projectId: null, workdir: work });
  });

  it("takes the copies back when the task can't be saved, or its project went meanwhile", async () => {
    await quickEdit();
    const { runner, moves } = setup();
    const removed = runner.moveToProject("t1", "p1", async (task, into) => {
      const copied = await moves.copy(task, into);
      store.removeProject("p1");
      return copied;
    });
    await expect(removed).rejects.toMatchObject({ key: "error.noProject" });
    expect(await tree(project)).toEqual({ "b/theirs.txt": "theirs" });
    expect(now()).toMatchObject({ projectId: null, workdir: work });
    expect(now().moving).toBeUndefined();
  });
});

describe("a move a crash cut short", () => {
  /** The task and folders as a crash leaves them, `copied` being what had reached the project. */
  const crashed = async (copied: Record<string, string>) => {
    await put(work, { "a.docx": "the quote", "b/one.txt": "one", "b/two.txt": "two" });
    await put(project, copied);
    await mkdir(join(project, "b"), { recursive: true });
    const pair = (name: string) => ({ from: join(work, name), to: join(project, name) });
    save({
      moving: {
        folder: project,
        files: ["a.docx", "b/one.txt", "b/two.txt"].map(pair),
        folders: [join(project, "b")],
      },
    });
  };

  it("is taken back at the next start, half-copied file and all", async () => {
    await crashed({ "a.docx": "the quote", "b/one.txt": "o", "theirs.txt": "theirs" });
    await setup().moves.recover();
    expect(await readdir(project)).toEqual(["theirs.txt"]);
    expect(now().moving).toBeUndefined();
    expect(now().projectId).toBeNull();
    expect(Object.keys(await tree(work))).toHaveLength(3);
  });

  it("never takes back a file that isn't the move's, or the only copy left", async () => {
    await crashed({ "a.docx": "someone else's", "b/one.txt": "one, and more", "b/two.txt": "two" });
    await rm(join(work, "b/two.txt"));
    await setup().moves.recover();
    expect(await tree(project)).toEqual({
      "a.docx": "someone else's",
      "b/one.txt": "one, and more",
      "b/two.txt": "two",
    });
    expect(now().moving).toBeUndefined();
  });

  it("waits for a project's folder that isn't there, and doesn't stand in the way of another move", async () => {
    await crashed({ "a.docx": "the quote" });
    const away = join(base, "Unplugged");
    store.saveTask({ ...now(), moving: { folder: away, files: [], folders: [] } });
    const { moves, move } = setup();
    await moves.recover();
    expect(now().moving?.folder).toBe(away);
    await rm(join(project, "a.docx"));
    expect(await move()).toMatchObject({ projectId: "p1" });
    expect(now().moving).toBeUndefined();
  });

  it("goes first when the user moves the task again right away", async () => {
    await crashed({ "a.docx": "the quo" });
    const { moves, move } = setup();
    void moves.recover();
    await move();
    expect(await tree(project)).toEqual({ "a.docx": "the quote", "b/one.txt": "one", "b/two.txt": "two" });
  });
});

describe("when a quick edit may move", () => {
  it.each([
    [{ status: "running" }, "error.waitToMove"],
    [{ status: "needs-you" }, "error.waitToMove"],
    [{ status: "draft" }, "error.startFirst"],
    [{ projectId: "p1" }, "error.alreadyInProject"],
  ] as [Partial<Task>, string][])("refuses %j", (task, key) => {
    save(task);
    expect(() => setup().runner.movable("t1", "p1")).toThrow(expect.objectContaining({ key }));
  });

  it("refuses a project that doesn't exist", () => {
    save();
    expect(() => setup().runner.movable("t1", "nope")).toThrow(UserError);
  });

  it("moves once on a double click, and nothing else touches the task meanwhile", async () => {
    await put(work, { "quote.docx": "q" });
    save({ files: [made(join(work, "quote.docx"))], interrupted: true });
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const { runner, move } = setup(async (from, to) => {
      await held;
      return copyNew(from, to);
    });
    const first = move();
    const moving = expect.objectContaining({ key: "error.moving" });
    await expect(move()).rejects.toEqual(moving);
    await expect(runner.start("t1", "More")).rejects.toEqual(moving);
    await expect(runner.restore("t1", join(work, "quote.docx"))).rejects.toEqual(moving);
    expect(() => runner.followUp("t1", "More")).toThrow(moving);
    expect(() => runner.resume("t1")).toThrow(moving);
    expect(() => runner.remove("t1")).toThrow(expect.objectContaining({ key: "error.stopBeforeDelete" }));
    await expect(runner.stopEverything()).rejects.toMatchObject({ key: "error.savingFiles" });
    // A rename isn't in the way, and stays.
    runner.rename("t1", "The Ferraris quote");
    release();
    expect(await first).toMatchObject({ projectId: "p1", title: "The Ferraris quote" });
    expect(await tree(project)).toEqual({ "quote.docx": "q" });
    expect(runner.isMoving("t1")).toBe(false);
  });

  it("works in the project's folder from the next message, and says where the files went until the AI heard it", async () => {
    await put(work, { "quote.docx": "q" });
    save({ files: [made(join(work, "quote.docx"))], sessionId: "s1" });
    const runs: { workdir: string; told: boolean | undefined; project: string | undefined }[] = [];
    const events: EngineEvent[][] = [
      // The first run fails before the AI does anything, as it does when the plan's limit is reached.
      [
        { type: "session", sessionId: "s1" },
        { type: "failed", error: "limit" },
      ],
      [{ type: "message", text: "Done" }, { type: "done" }],
      [],
    ];
    const { runner, move } = setup(copyNew, async function* ({ task, workdir, project: into }) {
      runs.push({ workdir, told: task.moved?.told, project: into?.id });
      yield* events[runs.length - 1] ?? [];
    });
    await move();
    for (let i = 0; i < 3; i++) await runner.start("t1", "Go on");
    expect(runs).toEqual([
      { workdir: project, told: undefined, project: "p1" },
      { workdir: project, told: undefined, project: "p1" },
      { workdir: project, told: true, project: "p1" },
    ]);
  });
});
