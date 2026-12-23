/** @vitest-environment node */
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, truncate, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KeptCopy, Task } from "../shared/model";
import { FakeEngine } from "./engine/fake";
import { TaskRunner } from "./engine/runner";
import { fileGuard } from "./guard";
import { Store } from "./store/store";
import { pastLimits, spaceOf, type Version, Versions, versionsIn } from "./versions";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 23, 12);

let root: string;
let kept: string;
let work: string;
let store: Store;
let runner: TaskRunner;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "tw-versions-"));
  kept = join(root, "kept");
  work = join(root, "work");
  await mkdir(work);
  store = new Store(":memory:");
  runner = new TaskRunner(
    store,
    new FakeEngine(undefined, 0),
    () => {},
    () => new Date(NOW).toISOString(),
    fileGuard(
      kept,
      async () => {},
      () => new Date(NOW),
    ),
  );
});
afterEach(() => rm(root, { recursive: true, force: true }));

const versions = (over: Partial<ConstructorParameters<typeof Versions>[0]> = {}) =>
  new Versions({ kept, store, runner, log: () => {}, now: () => NOW, ...over });

/** A task with a copy of `size` bytes for each of `days` ago, as the guard leaves them. */
async function taskWith(over: Partial<Task>, days: number[], size = 1000): Promise<Task> {
  const made = runner.create({ projectId: null, brief: "Rivedi il preventivo", workdir: work });
  const copies: KeptCopy[] = [];
  await mkdir(join(kept, made.id), { recursive: true });
  for (const [i, ago] of days.entries()) {
    const at = NOW - ago * DAY;
    const path = join(work, `file ${i}.txt`);
    const copy = join(kept, made.id, `${at}-0000000${i}-file ${i}.txt`);
    await writeFile(copy, Buffer.alloc(size, "v"));
    copies.push({ path, copy, at: new Date(at).toISOString(), reason: "overwrite" });
  }
  const task: Task = { ...made, status: "done", reviewedAt: new Date(NOW).toISOString(), kept: copies, ...over };
  store.saveTask(task);
  return task;
}
const left = async (task: Task) => (await readdir(join(kept, task.id))).length;
const saved = (task: Task) => store.getTask(task.id) as Task;

describe("versionsIn", () => {
  it("dates a copy by its name, and by the file itself when the name has no time", async () => {
    await mkdir(join(kept, "t1"), { recursive: true });
    await writeFile(join(kept, "t1", `${NOW - DAY}-0123abcd-a.txt`), "12345");
    await writeFile(join(kept, "t1", "b.txt"), "123");
    await utimes(join(kept, "t1", "b.txt"), new Date(NOW - 5 * DAY), new Date(NOW - 5 * DAY));
    expect((await versionsIn(kept)).map((v) => ({ taskId: v.taskId, at: v.at, size: spaceOf([v]) }))).toEqual([
      { taskId: "t1", at: NOW - 5 * DAY, size: 3 },
      { taskId: "t1", at: NOW - DAY, size: 5 },
    ]);
  });

  it("follows no links and finds nothing in a folder that isn't there", async () => {
    expect(await versionsIn(kept)).toEqual([]);
    await mkdir(join(kept, "t1"), { recursive: true });
    await writeFile(join(work, "theirs.txt"), "the user's");
    await symlink(join(work, "theirs.txt"), join(kept, "t1", `${NOW}-0123abcd-theirs.txt`));
    await symlink(work, join(kept, "t2"));
    expect(await versionsIn(kept)).toEqual([]);
  });
});

describe("pastLimits", () => {
  const v = (days: number, size: number, taskId = "t"): Version => ({
    taskId,
    path: `${days}`,
    at: NOW - days * DAY,
    parts: new Map([[`${taskId} ${days}`, size]]),
  });
  const none = () => false;
  const paths = (list: Version[]) => list.map((x) => x.path);

  it("takes the ones past the age, and keeps one exactly that old", () => {
    expect(paths(pastLimits([v(91, 1), v(90, 1), v(1, 1)], none, { days: 90, max: null }, NOW))).toEqual(["91"]);
  });

  it("takes the oldest until the rest fits, whichever limit comes first", () => {
    const list = [v(1, 40), v(50, 40), v(10, 40), v(100, 40)];
    expect(paths(pastLimits(list, none, { days: null, max: 80 }, NOW))).toEqual(["100", "50"]);
    expect(paths(pastLimits(list, none, { days: 90, max: 120 }, NOW))).toEqual(["100"]);
    expect(paths(pastLimits(list, none, { days: null, max: null }, NOW))).toEqual([]);
  });

  it("counts the versions that stay, and never takes them", () => {
    const list = [v(100, 90, "open"), v(5, 10), v(1, 10)];
    expect(paths(pastLimits(list, (x) => x.taskId === "open", { days: 30, max: 100 }, NOW))).toEqual(["5"]);
  });
});

describe("the clean-up of earlier versions", () => {
  it("removes old copies on its own, says so on the task and leaves the files alone", async () => {
    const task = await taskWith({}, [120, 10]);
    await writeFile(join(work, "file 0.txt"), "the file now");
    await versions().cleanUp();
    expect(await left(task)).toBe(1);
    expect(saved(task).kept?.map((k) => k.removed ?? false)).toEqual([true, false]);
    // Recent stays in the same order: the user did nothing to the task.
    expect(saved(task).updatedAt).toBe(task.updatedAt);
    expect(await readFile(join(work, "file 0.txt"), "utf8")).toBe("the file now");
    await expect(runner.restore(task.id, join(work, "file 0.txt"))).rejects.toThrow(/has been removed/);
    expect(await readFile(join(work, "file 0.txt"), "utf8")).toBe("the file now");
    expect((await runner.restore(task.id, join(work, "file 1.txt"))).kept?.length).toBe(2);
  });

  it("never removes the copies of a task that works, waits, is still to check or was cut off", async () => {
    const open = [
      await taskWith({ status: "running" }, [400]),
      await taskWith({ status: "needs-you" }, [400]),
      await taskWith({ reviewedAt: undefined }, [400]),
      await taskWith({ status: "stopped", interrupted: true }, [400]),
    ];
    const closed = [await taskWith({ status: "stopped" }, [400]), await taskWith({ status: "failed" }, [400])];
    const all = versions();
    await all.cleanUp();
    for (const t of open) expect(await left(t)).toBe(1);
    for (const t of closed) expect(await left(t)).toBe(0);
    const { freed, space } = await all.free();
    expect(freed).toBe(0);
    expect(space).toMatchObject({ versions: 4, tasks: 4, free: { versions: 0 }, open: { versions: 4 } });
  });

  it("runs once a day", async () => {
    let now = NOW;
    const all = versions({ now: () => now });
    await all.cleanUp();
    const task = await taskWith({}, [120]);
    now += DAY - 1;
    await all.cleanUp();
    expect(await left(task)).toBe(1);
    now += 1;
    await all.cleanUp();
    expect(await left(task)).toBe(0);
  });

  it("frees exactly what it showed, copies of deleted tasks included", async () => {
    await taskWith({}, [1, 2], 700);
    const gone = await taskWith({}, [3], 50);
    store.deleteTask(gone.id);
    const open = await taskWith({ reviewedAt: undefined }, [1], 9);
    const all = versions();
    const before = await all.space();
    expect(before).toEqual({
      size: 1459,
      versions: 4,
      tasks: 3,
      free: { size: 1450, versions: 3, tasks: 2 },
      open: { size: 9, versions: 1, tasks: 1 },
    });
    const done = await all.free();
    expect(done).toMatchObject({ freed: before.free.size, failed: 0, space: { size: 9, free: { versions: 0 } } });
    expect(await left(open)).toBe(1);
  });

  it("leaves a task alone that started changing its files while the clean-up looked", async () => {
    const task = await taskWith({}, [120]);
    const all = versions({
      runner: {
        isRunning: (id) => runner.isRunning(id),
        keepsVersions: (t) => runner.keepsVersions(t),
        versionsGoing: (id, names) => {
          store.saveTask({ ...saved(task), status: "running" });
          return runner.versionsGoing(id, names);
        },
      },
    });
    expect(await all.free()).toMatchObject({ freed: 0, space: { open: { versions: 1 } } });
    expect(saved(task).kept?.[0]?.removed).toBeUndefined();
  });

  it("keeps a copy that is being restored", async () => {
    const task = await taskWith({}, [120]);
    const path = join(work, "file 0.txt");
    await writeFile(path, "the AI's");
    const restoring = runner.restore(task.id, path);
    await versions().cleanUp();
    await restoring;
    expect(await readFile(path, "utf8")).toBe("v".repeat(1000));
    expect(await left(task)).toBe(2);
  });

  it("keeps the copies of a quick edit on its way into a project", async () => {
    const task = await taskWith({}, [120]);
    store.saveProject({ id: "p1", name: "Listini", description: "", folder: work, instructions: "", createdAt: "" });
    let arrive = () => {};
    const copying = new Promise<void>((resolve) => (arrive = resolve));
    const moving = runner.moveToProject(task.id, "p1", async () => {
      await copying;
      return { apply: (t) => t, now: (path) => path, undo: async () => {}, clean: async () => {} };
    });
    expect(await versions().free()).toMatchObject({ freed: 0, space: { open: { versions: 1 } } });
    arrive();
    await moving;
    expect(await left(task)).toBe(1);
  });

  it("counts a copy it couldn't delete, and takes it the next time", async () => {
    const task = await taskWith({}, [120]);
    const log = vi.fn();
    const locked = versions({ log, remove: () => Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) });
    expect(await locked.free()).toMatchObject({ freed: 0, failed: 1, space: { size: 1000 } });
    expect(log).toHaveBeenCalledWith("warn", expect.any(String), expect.any(Error));
    expect(await versions().free()).toMatchObject({ freed: 1000, failed: 0, space: { size: 0 } });
    expect(await left(task)).toBe(0);
  });

  it("takes at the next clean-up what the user removed and couldn't be deleted, whatever its age", async () => {
    const task = await taskWith({}, [1]);
    const locked = versions({ remove: () => Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) });
    expect(await locked.free()).toMatchObject({ freed: 0, failed: 1 });
    // The task works again meanwhile, and it can't use that copy any more.
    store.saveTask({ ...saved(task), status: "running" });
    await versions().cleanUp();
    expect(await left(task)).toBe(0);
  });

  it("does the same for the copy of a whole folder", async () => {
    const task = await taskWith({}, []);
    const dir = `folder-${NOW - DAY}-0123abcd`;
    const copy = join(kept, task.id, dir);
    await mkdir(join(copy, "files"), { recursive: true });
    await writeFile(join(copy, "files", "0"), "offer");
    const entry = { path: "offer.txt", kind: "file", size: 5, mtimeMs: 1, blob: "0" };
    await writeFile(join(copy, "manifest.json"), JSON.stringify({ entries: [entry] }));
    store.saveTask({ ...saved(task), folder: { msg: 0, files: [], dir, at: new Date(NOW - DAY).toISOString() } });
    const locked = versions({ remove: () => Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })) });
    expect(await locked.free()).toMatchObject({ freed: 0, failed: 1 });
    expect(saved(task).folder?.removed).toBe(true);
    store.saveTask({ ...saved(task), status: "running" });
    await versions().cleanUp();
    expect(await left(task)).toBe(0);
  });

  it("keeps a folder's copy while a restore that was cut short isn't worked out", async () => {
    const task = await taskWith({}, []);
    const dir = `folder-${NOW - 400 * DAY}-0123abcd`;
    await mkdir(join(kept, task.id, dir, "files"), { recursive: true });
    await writeFile(join(kept, task.id, dir, "manifest.json"), JSON.stringify({ entries: [] }));
    const folder = { msg: 0, at: new Date(NOW).toISOString(), dir, files: [], changed: 1 };
    store.saveTask({ ...saved(task), folder: { ...folder, doing: "undo" } });
    await versions().cleanUp();
    expect(await left(task)).toBe(1);
    store.saveTask({ ...saved(task), folder });
    await versions().cleanUp();
    expect(await left(task)).toBe(0);
  });

  it("keeps a folder's copy that was finished while the clean-up looked", async () => {
    const task = await taskWith({}, []);
    const copy = join(kept, task.id, `folder-${NOW - DAY}-0123abcd`);
    await mkdir(join(copy, "files"), { recursive: true });
    // The run ends between the look at the disk and the removal, with its copy whole.
    const ending = {
      keepsVersions: () => true,
      versionsGoing: () => false,
      isRunning: () => {
        writeFileSync(join(copy, "manifest.json"), JSON.stringify({ entries: [] }));
        return false;
      },
    };
    await versions({ runner: ending }).cleanUp();
    expect(await left(task)).toBe(1);
  });

  it("counts the copy a task is making now towards the limit", async () => {
    store.saveSettings({ ...store.getSettings(), versionsGb: 1 });
    const old = await taskWith({}, [2, 1]);
    const busy = await taskWith({ status: "running" }, []);
    const files = join(kept, busy.id, `folder-${NOW}-0123abcd`, "files");
    await mkdir(files, { recursive: true });
    await writeFile(join(files, "0"), "");
    // As large as the limit, without taking the space.
    await truncate(join(files, "0"), 1024 ** 3);
    const isRunning = (id: string) => id === busy.id;
    const going = { isRunning, keepsVersions: (t: Task) => isRunning(t.id), versionsGoing: () => true };
    await versions({ runner: going }).cleanUp();
    expect(await left(old)).toBe(0);
    expect(await left(busy)).toBe(1);
  });

  it("removes only what was shown, not the versions of a task that closed since", async () => {
    const [shown, open] = [await taskWith({}, [1]), await taskWith({ status: "running" }, [1])];
    const all = versions();
    expect(await all.space()).toMatchObject({ free: { versions: 1 }, open: { versions: 1 } });
    store.saveTask({ ...saved(open), status: "failed" });
    expect(await all.free()).toMatchObject({ freed: 1000, space: { free: { versions: 1 } } });
    expect(await left(shown)).toBe(0);
    expect(await left(open)).toBe(1);
  });

  it("keeps a copy the next run still counts on, when the user allowed a change after the run ended", async () => {
    const path = join(work, "offer.txt");
    await writeFile(path, "the user's");
    const task = await taskWith({ status: "needs-you" }, []);
    store.saveTask({
      ...saved(task),
      approval: { id: "a1", action: "overwrite", paths: [path], message: "" } as never,
    });
    // The run that follows fails before it starts, as when the sandbox isn't ready.
    vi.spyOn(FakeEngine.prototype, "run").mockImplementation(async function* () {
      yield* [];
      throw new Error("The sandbox isn't ready");
    });
    await runner.decide(task.id, "allow");
    await vi.waitFor(() => expect(saved(task).status).toBe("failed"));
    vi.restoreAllMocks();
    expect(await versions().free()).toMatchObject({ freed: 0, space: { open: { versions: 1 } } });
    expect(await left(task)).toBe(1);
  });

  it("says a copy someone else deleted is gone, and replaces nothing", async () => {
    const task = await taskWith({}, [1]);
    const path = join(work, "file 0.txt");
    await writeFile(path, "the file now");
    await rm(join(kept, task.id), { recursive: true });
    await expect(runner.restore(task.id, path)).rejects.toThrow(/has been removed/);
    expect(await readFile(path, "utf8")).toBe("the file now");
    expect(saved(task).kept).toEqual([{ ...task.kept?.[0], removed: true }]);
  });
});
