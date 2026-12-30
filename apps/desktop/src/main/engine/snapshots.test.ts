/** @vitest-environment node */
import { execFile } from "node:child_process";
import {
  access,
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineEvent, FolderCopy, Task } from "../../shared/model";
import { fileGuard } from "../guard";
import { Store } from "../store/store";
import { spaceOf, Versions, versionsIn } from "../versions";
import { deletesFiles } from "./agent";
import type { Engine, RunContext } from "./engine";
import { TaskRunner } from "./runner";
import type { Entry } from "./snapshotHelper";
import { byCommand, byRival, newWork, SNAPSHOT, type SnapshotDeps, Snapshots, Watch, whose } from "./snapshots";

// Every copy, look and restore starts the real helper process, which takes its time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });
const SOON = { timeout: 20_000 };

const run = promisify(execFile);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** How far off the disk's times may be here: this disk keeps them well, so the tests needn't wait for seconds. */
const SLACK = 60;
/** Longer than that, so what changes on either side is told apart. */
const APART = 150;

let home: string;
let work: string;
let kept: string;
let bin: string;
let store: Store;
let script: (context: RunContext) => AsyncIterable<EngineEvent>;
let prompts: (string | null)[];
let logged: string[];
/** What the Trash refuses, by name. */
let stuck: Set<string>;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "tost-work-snapshots-")));
  work = join(home, "project");
  kept = join(home, "data", "kept");
  bin = join(home, "bin");
  for (const dir of [work, kept, bin]) await mkdir(dir, { recursive: true });
  store = new Store(":memory:");
  prompts = [];
  logged = [];
  stuck = new Set();
});
afterEach(() => rm(home, { recursive: true, force: true }));

const trash = async (path: string) => {
  const name = path.split("/").at(-1) ?? "";
  if (stuck.has(name)) throw new Error("There's no Trash on this drive");
  await rename(path, join(bin, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${name}`));
};

/** The app's runner over a scripted agent, with real copies of a real folder. */
function app(deps: Partial<SnapshotDeps> = {}) {
  const engine = {
    defaults: async () => ({ provider: "codex" as const, model: "m", effort: "low" }),
    run: (context: RunContext) => {
      prompts.push(context.followUp);
      return script(context);
    },
    answer: () => false,
    decide: () => false,
  } as unknown as Engine;
  const snapshots = new Snapshots({
    kept,
    data: join(home, "data"),
    slack: SLACK,
    trash,
    log: (_level, message) => logged.push(message),
    ...deps,
  });
  const runner = new TaskRunner(
    store,
    engine,
    () => {},
    undefined,
    fileGuard(kept, trash),
    undefined,
    (_level, message) => logged.push(message),
    undefined,
    undefined,
    undefined,
    snapshots,
  );
  return { runner, snapshots };
}

let projectId = "";
function newTask(runner: TaskRunner, workdir = work): Task {
  projectId ||= "p";
  if (!store.getProject(projectId)) {
    const at = new Date().toISOString();
    store.saveProject({ id: projectId, name: "Project", folder: work, instructions: "", createdAt: at } as never);
  }
  return runner.create({ projectId, brief: "Update the price list", workdir });
}
const saved = (task: Task) => store.getTask(task.id) as Task;

/** A command of the agent's: what runs while it does. */
async function* command(run: () => Promise<unknown>): AsyncGenerator<EngineEvent> {
  yield { type: "command", on: true, at: Date.now() };
  await run();
  yield { type: "command", on: false, at: Date.now() };
}
const program = (file: string, ...args: string[]) => command(() => run(file, args, { cwd: work }));
const made = (name: string, kind: "add" | "update" | "delete" = "add"): EngineEvent => ({
  type: "file",
  change: { path: join(work, name), kind, role: "made" },
});
const done: EngineEvent = { type: "done" };

const put = async (name: string, text: string) => {
  await mkdir(join(work, name, ".."), { recursive: true });
  await writeFile(join(work, name), text);
};
const read = (name: string) => readFile(join(work, name), "utf8");
const there = (name: string) =>
  lstat(join(work, name)).then(
    () => true,
    () => false,
  );
/** The whole folder as text: each path with its content, or what it is. Links aren't followed. */
async function picture(folder = ""): Promise<string[]> {
  const lines: string[] = [];
  for (const entry of (await readdir(join(work, folder))).sort()) {
    const name = join(folder, entry);
    const info = await lstat(join(work, name));
    if (info.isSymbolicLink()) lines.push(`${name} -> ${await readlink(join(work, name))}`);
    else if (info.isDirectory()) lines.push(`${name}/`, ...(await picture(name)));
    else lines.push(`${name} ${JSON.stringify(await read(name))}${info.mode & 0o100 ? " runs" : ""}`);
  }
  return lines;
}
const names = (paths: string[]) => paths.map((p) => p.slice(work.length + 1)).sort();

describe("putting the whole folder back (#31)", () => {
  it("gives back a file a command deleted that nothing recognised as a deletion", async () => {
    await put("prices.xlsx", "the only copy");
    await put("clean.cjs", 'require("node:fs").rmSync("prices.xlsx")');
    expect(deletesFiles("node clean.cjs")).toBe(false);
    script = async function* () {
      yield* program(process.execPath, "clean.cjs");
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    expect(await there("prices.xlsx")).toBe(false);
    // The file's own row offers Restore as well.
    expect(saved(task).files).toEqual([{ path: join(work, "prices.xlsx"), kind: "delete", role: "made" }]);
    expect(saved(task).kept).toHaveLength(1);
    const plan = await runner.folderPlan(task.id);
    expect(plan).toMatchObject({ back: [{ path: join(work, "prices.xlsx"), by: "deleted" }], trash: [], stays: [] });
    const after = await runner.restoreFolder(task.id);
    expect(await read("prices.xlsx")).toBe("the only copy");
    expect(after.folder?.restored).toMatchObject({ back: [join(work, "prices.xlsx")], trashed: [] });
    expect(after.folder?.restored?.failed).toBeUndefined();
  });

  it("gives a deleted file back from its own row, also when its folder went with it", async () => {
    await put("2026/spring/prices.txt", "spring");
    script = async function* () {
      yield* command(() => rm(join(work, "2026"), { recursive: true }));
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await runner.restore(task.id, join(work, "2026/spring/prices.txt"));
    expect(await read("2026/spring/prices.txt")).toBe("spring");
    // Then there's nothing left of it to put back with the folder.
    expect((await runner.folderPlan(task.id)).back).toEqual([]);
  });

  it("puts back what changed, moves what was made to the Trash, and undoes it all", async () => {
    await put("offer.docx", "v1");
    await put("notes.txt", "mine");
    await put("run.sh", "#!/bin/sh\n");
    await chmod(join(work, "run.sh"), 0o755);
    await utimes(join(work, "offer.docx"), new Date(1_700_000_000_000), new Date(1_700_000_000_000));
    await mkdir(join(work, "empty"));
    await symlink("notes.txt", join(work, "link"));
    const before = await picture();
    script = async function* () {
      yield* command(async () => {
        await writeFile(join(work, "offer.docx"), "v2, longer");
        await rm(join(work, "run.sh"));
        await rm(join(work, "empty"), { recursive: true });
        await rm(join(work, "link"));
        await symlink("offer.docx", join(work, "link"));
        await mkdir(join(work, "out/pdf"), { recursive: true });
        await writeFile(join(work, "out/pdf/offer.pdf"), "pdf");
        await writeFile(join(work, "out/list.csv"), "csv");
        await symlink("/etc", join(work, "away"));
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const theirs = await picture();
    const plan = await runner.folderPlan(task.id);
    expect(plan.back.map((b) => `${b.path.slice(work.length + 1)} ${b.by}`).sort()).toEqual([
      "empty deleted",
      "link changed",
      "offer.docx changed",
      "run.sh deleted",
    ]);
    // A folder the agent made goes as one.
    expect(names(plan.trash)).toEqual(["away", "out"]);
    await runner.restoreFolder(task.id);
    expect(await picture()).toEqual(before);
    expect((await stat(join(work, "offer.docx"))).mtimeMs).toBe(1_700_000_000_000);
    expect((await stat(join(work, "run.sh"))).mode & 0o777).toBe(0o755);
    expect((await stat("/etc")).isDirectory()).toBe(true);
    expect((await readdir(bin)).map((name) => name.split("-").at(-1))).toEqual(["out"]);
    const { task: undone, stayed } = await runner.undoFolder(task.id);
    expect(stayed).toEqual([]);
    expect(undone.folder?.restored).toBeUndefined();
    expect(await picture()).toEqual(theirs);
    // And back again, as often as the user likes.
    await runner.restoreFolder(task.id);
    expect(await picture()).toEqual(before);
  });

  it("puts back a file that became a folder, a folder that became a file, and one that became a link", async () => {
    await put("a", "a file");
    await put("b/one.txt", "1");
    await put("b/deep/two.txt", "2");
    await put("c/three.txt", "3");
    await put("d", "not a link");
    const outside = join(home, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "three.txt"), "someone else's");
    const before = await picture();
    script = async function* () {
      yield* command(async () => {
        await rm(join(work, "a"));
        await put("a/inside.txt", "x");
        await rm(join(work, "b"), { recursive: true });
        await put("b", "a file now");
        await rm(join(work, "c"), { recursive: true });
        await symlink(outside, join(work, "c"));
        await rm(join(work, "d"));
        await symlink(join(outside, "three.txt"), join(work, "d"));
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const theirs = await picture();
    const after = await runner.restoreFolder(task.id);
    expect(after.folder?.restored?.failed).toBeUndefined();
    expect(await picture()).toEqual(before);
    expect(await readFile(join(outside, "three.txt"), "utf8")).toBe("someone else's");
    expect((await runner.undoFolder(task.id)).stayed).toEqual([]);
    expect(await picture()).toEqual(theirs);
    expect(await readFile(join(outside, "three.txt"), "utf8")).toBe("someone else's");
  });

  it("leaves a file the user changed after the agent, and names it with when", async () => {
    await put("offer.docx", "v1");
    await put("prices.xlsx", "p1");
    await put("gone.txt", "g1");
    script = async function* () {
      yield* command(async () => {
        await writeFile(join(work, "offer.docx"), "the agent's");
        await writeFile(join(work, "prices.xlsx"), "the agent's too");
        await writeFile(join(work, "gone.txt"), "the agent's three");
        await put("out/report.txt", "made");
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await writeFile(join(work, "offer.docx"), "the user's own words");
    await rm(join(work, "gone.txt"));
    await put("out/mine.txt", "the user's");
    const plan = await runner.folderPlan(task.id);
    expect(plan.stays).toEqual([
      expect.objectContaining({ path: join(work, "gone.txt"), why: "gone" }),
      expect.objectContaining({ path: join(work, "offer.docx"), why: "you", at: expect.any(String) }),
    ]);
    // The user's file keeps the agent's folder: only the agent's file in it goes.
    expect(names(plan.trash)).toEqual(["out/report.txt"]);
    await runner.restoreFolder(task.id);
    expect(await read("offer.docx")).toBe("the user's own words");
    expect(await read("prices.xlsx")).toBe("p1");
    expect(await there("gone.txt")).toBe(false);
    expect(await read("out/mine.txt")).toBe("the user's");
    expect(await there("out/report.txt")).toBe(false);
  });

  it("leaves what changed between opening the card and confirming it", async () => {
    await put("offer.docx", "v1");
    script = async function* () {
      yield* command(() => writeFile(join(work, "offer.docx"), "the agent's"));
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    expect((await runner.folderPlan(task.id)).back).toHaveLength(1);
    await writeFile(join(work, "offer.docx"), "saved while the card was open");
    const after = await runner.restoreFolder(task.id);
    expect(await read("offer.docx")).toBe("saved while the card was open");
    expect(after.folder?.restored).toMatchObject({ back: [], trashed: [] });
  });

  it("never touches what the user did in the folder while the agent worked", async () => {
    await put("offer.docx", "v1");
    await put("mine.docx", "m1");
    await put("old/old.txt", "o1");
    script = async function* () {
      // The user works before the agent's first command and after its last.
      await writeFile(join(work, "mine.docx"), "the user's new words");
      await put("new/letter.docx", "the user's letter");
      await rm(join(work, "old/old.txt"));
      await sleep(APART);
      yield* command(() => writeFile(join(work, "offer.docx"), "the agent's"));
      await sleep(APART);
      await put("later.txt", "the user's too");
      await writeFile(join(work, "offer.docx"), "the user corrected it");
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const plan = await runner.folderPlan(task.id);
    expect(plan.back).toEqual([]);
    expect(plan.trash).toEqual([]);
    expect(await picture()).toContain('mine.docx "the user\'s new words"');
    script = async function* () {
      yield* command(() => writeFile(join(work, "offer.docx"), "again"));
      yield done;
    };
    runner.followUp(task.id, "Once more");
    await runner.start(task.id, "Once more");
    await runner.restoreFolder(task.id);
    // The copy is from the last message, so it has what the user had by then.
    expect(await read("offer.docx")).toBe("the user corrected it");
    expect(await read("mine.docx")).toBe("the user's new words");
    expect(await read("new/letter.docx")).toBe("the user's letter");
    expect(await read("later.txt")).toBe("the user's too");
    expect(await there("old/old.txt")).toBe(false);
  });

  it("counts a file the agent names as its own even with no command, and where it moved one from", async () => {
    await put("offer.docx", "v1");
    await put("draft.txt", "draft");
    script = async function* () {
      await writeFile(join(work, "offer.docx"), "the agent's");
      yield made("offer.docx", "update");
      await rename(join(work, "draft.txt"), join(work, "final.txt"));
      yield { ...made("final.txt", "update"), from: join(work, "draft.txt") } as EngineEvent;
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await runner.restoreFolder(task.id);
    expect(await picture()).toEqual(['draft.txt "draft"', 'offer.docx "v1"']);
  });

  it("goes back to before the last instruction, through the answers and decisions after it", async () => {
    await put("offer.docx", "v1");
    await put("prices.xlsx", "p1");
    await put("old.txt", "o1");
    script = async function* () {
      yield* command(() => writeFile(join(work, "offer.docx"), "first half"));
      yield { type: "question", question: { id: "q", text: "Which year?", options: ["2026", "2027"] } };
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    expect(saved(task).status).toBe("needs-you");
    // While it waits, the user changes a file the agent hasn't touched yet.
    await writeFile(join(work, "prices.xlsx"), "the user's new prices");
    script = async function* () {
      yield* command(async () => {
        await writeFile(join(work, "offer.docx"), "second half");
        await writeFile(join(work, "prices.xlsx"), "the agent's prices");
      });
      yield { type: "approval", approval: { id: "a", action: "delete", paths: [join(work, "old.txt")] } };
      yield done;
    };
    runner.answer(task.id, ["2027"]);
    await expect.poll(() => saved(task).status === "needs-you" && !runner.isRunning(task.id), SOON).toBe(true);
    await expect(runner.folderPlan(task.id)).rejects.toThrow(/Wait for the task/);
    script = async function* () {
      yield* command(() => writeFile(join(work, "offer.docx"), "third half"));
      yield done;
    };
    await runner.decide(task.id, "allow");
    await expect.poll(() => saved(task).status === "done" && !runner.isRunning(task.id), SOON).toBe(true);
    expect(await there("old.txt")).toBe(false);
    await runner.restoreFolder(task.id);
    expect(await read("offer.docx")).toBe("v1");
    expect(await read("prices.xlsx")).toBe("the user's new prices");
    expect(await read("old.txt")).toBe("o1");
  });

  it("keeps two tasks in one folder apart", async () => {
    await put("a.txt", "a1");
    await put("b.txt", "b1");
    await put("both.txt", "x1");
    const { runner } = app();
    const [one, two] = [newTask(runner), newTask(runner)];
    let letTwoEnd = () => {};
    const twoMayEnd = new Promise<void>((resolve) => (letTwoEnd = resolve));
    let twoStarted = () => {};
    const twoWorks = new Promise<void>((resolve) => (twoStarted = resolve));
    let oneStarted = () => {};
    const oneWorks = new Promise<void>((resolve) => (oneStarted = resolve));
    script = async function* ({ task }) {
      if (task.id === two.id) {
        await oneWorks;
        await writeFile(join(work, "b.txt"), "two's");
        yield made("b.txt", "update");
        await put("two.txt", "two made it");
        yield made("two.txt");
        await writeFile(join(work, "both.txt"), "two's part");
        yield made("both.txt", "update");
        twoStarted();
        await twoMayEnd;
      } else {
        yield* command(async () => {
          oneStarted();
          await twoWorks;
          await writeFile(join(work, "a.txt"), "one's");
          await writeFile(join(work, "both.txt"), "one's part");
        });
        yield made("a.txt", "update");
        yield made("both.txt", "update");
      }
      yield done;
    };
    const running = [runner.start(one.id), runner.start(two.id)];
    await running[0];
    // Not while the other works there.
    await expect(runner.folderPlan(one.id)).rejects.toThrow(/Another task is running in the same folder/);
    letTwoEnd();
    await Promise.all(running);
    const plan = await runner.folderPlan(one.id);
    expect(names(plan.back.map((b) => b.path))).toEqual(["a.txt"]);
    expect(plan.trash).toEqual([]);
    // The other's files changed while this one's command ran, so the card says they stay.
    expect(plan.stays.map((s) => `${s.path.slice(work.length + 1)} ${s.why}`).sort()).toEqual([
      "b.txt other",
      "both.txt other",
      "two.txt other",
    ]);
    await runner.restoreFolder(one.id);
    expect(await read("a.txt")).toBe("a1");
    expect(await read("b.txt")).toBe("two's");
    expect(await read("both.txt")).toBe("one's part");
    expect(await read("two.txt")).toBe("two made it");
    await runner.restoreFolder(two.id);
    expect(await read("b.txt")).toBe("b1");
    expect(await there("two.txt")).toBe(false);
    expect(await read("a.txt")).toBe("a1");
  });

  it("does what the user wrote after a stop, and tells the agent what was undone with the next message", async () => {
    await put("offer.docx", "v1");
    const { runner } = app();
    script = async function* () {
      yield* command(() => put("first.txt", "from the first message"));
      yield made("first.txt");
      yield done;
    };
    const task = newTask(runner);
    await runner.start(task.id);
    runner.followUp(task.id, "Go on");
    script = async function* ({ signal }) {
      yield* command(async () => {
        await writeFile(join(work, "offer.docx"), "half do");
        await put("second.txt", "from the second");
      });
      yield made("second.txt");
      yield made("offer.docx", "update");
      await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      yield { type: "stopped" };
    };
    const run = runner.start(task.id, "Go on");
    await expect.poll(() => saved(task).files.some((f) => f.path.endsWith("offer.docx")), SOON).toBe(true);
    runner.stop(task.id);
    await run;
    await runner.restoreFolder(task.id);
    expect(await picture()).toEqual(['first.txt "from the first message"', 'offer.docx "v1"']);
    script = async function* () {
      yield done;
    };
    runner.followUp(task.id, "Try another way");
    await runner.start(task.id, "Try another way");
    expect(prompts.at(-1)).toMatch(/^Since the last answer the user had Tost Work put[^\n]*\n\nTry another way$/);
    // The list is as it was before the undone message, and there's no going back to that message any more.
    expect(names(saved(task).files.map((f) => f.path))).toEqual(["first.txt"]);
    await expect(runner.undoFolder(task.id)).rejects.toThrow(/No backup of the folder/);
    runner.followUp(task.id, "And again");
    await runner.start(task.id, "And again");
    expect(prompts.at(-1)).toBe("And again");
  });

  it("undoes around a file the user changed after the restore", async () => {
    await put("offer.docx", "v1");
    await put("prices.xlsx", "p1");
    script = async function* () {
      yield* command(async () => {
        await writeFile(join(work, "offer.docx"), "the agent's");
        await writeFile(join(work, "prices.xlsx"), "the agent's prices");
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await runner.restoreFolder(task.id);
    await writeFile(join(work, "offer.docx"), "the user went on from v1");
    const { stayed } = await runner.undoFolder(task.id);
    expect(stayed).toEqual([{ path: join(work, "offer.docx"), why: "changed" }]);
    expect(await read("offer.docx")).toBe("the user went on from v1");
    expect(await read("prices.xlsx")).toBe("the agent's prices");
  });
});

describe("a question about the app on checked work (#222)", () => {
  const guide: EngineEvent = { type: "activity", kind: "guide", target: "restore" };
  /** A task whose work was checked, then a question whose run does `then`. */
  const asked = async (then: () => AsyncGenerator<EngineEvent>) => {
    await put("prices.txt", "v1");
    script = async function* () {
      yield* command(() => writeFile(join(work, "prices.txt"), "v2, longer"));
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    runner.markReviewed(task.id);
    script = then;
    runner.followUp(task.id, "How do I put a file back?");
    await runner.start(task.id, "How do I put a file back?");
    return { runner, task };
  };

  it("leaves the task to check when only the folder's copy tells what the run changed", async () => {
    const { task } = await asked(async function* () {
      yield guide;
      yield* command(() => rm(join(work, "prices.txt")));
      yield done;
    });
    expect(saved(task).files).toEqual([{ path: join(work, "prices.txt"), kind: "delete", role: "made" }]);
    expect(saved(task).reviewedAt).toBeUndefined();
  });

  it("leaves it to check when the run made a file nobody named", async () => {
    const { task } = await asked(async function* () {
      yield guide;
      yield* command(() => put("new.txt", "new"));
      yield done;
    });
    expect(saved(task).reviewedAt).toBeUndefined();
  });

  it("keeps it checked through a try that failed, unless that try changed something", async () => {
    const answer = async (runner: TaskRunner, id: string) => {
      script = async function* () {
        yield guide;
        yield done;
      };
      runner.followUp(id, "Again");
      await runner.start(id, "Again");
    };
    const failed: EngineEvent = { type: "failed", error: "Offline" };
    const offline = await asked(async function* () {
      yield failed;
    });
    expect(saved(offline.task).status).toBe("failed");
    await answer(offline.runner, offline.task.id);
    expect(saved(offline.task).reviewedAt).toBeTruthy();

    const changed = await asked(async function* () {
      yield* command(() => put("prices.txt", "v3, much longer"));
      yield failed;
    });
    await answer(changed.runner, changed.task.id);
    expect(saved(changed.task).reviewedAt).toBeUndefined();
  });
});

describe("when something goes wrong", () => {
  const change = async function* (): AsyncGenerator<EngineEvent> {
    yield* command(async () => {
      await writeFile(join(work, "offer.docx"), "the agent's");
      await put("made.txt", "made");
      await put("other.txt", "made too");
    });
    yield done;
  };

  it("says exactly what didn't go when the Trash refuses, and finishes on a second try", async () => {
    await put("offer.docx", "v1");
    script = change;
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    stuck.add("made.txt");
    const partly = (await runner.restoreFolder(task.id)).folder?.restored;
    expect(partly).toMatchObject({
      back: [join(work, "offer.docx")],
      trashed: [join(work, "other.txt")],
      failed: [{ path: join(work, "made.txt"), why: "trash" }],
    });
    expect(await picture()).toEqual(['made.txt "made"', 'offer.docx "v1"']);
    stuck.clear();
    const whole = (await runner.restoreFolder(task.id)).folder?.restored;
    expect(whole?.failed).toBeUndefined();
    expect(names(whole?.trashed ?? [])).toEqual(["made.txt", "other.txt"]);
    expect(await picture()).toEqual(['offer.docx "v1"']);
    // One undo takes both back.
    await runner.undoFolder(task.id);
    expect(await picture()).toEqual(['made.txt "made"', 'offer.docx "the agent\'s"', 'other.txt "made too"']);
  });

  it("goes on with the other files when one can't be written", async () => {
    await put("closed/a.txt", "a1");
    await put("open/b.txt", "b1");
    script = async function* () {
      yield* command(async () => {
        await writeFile(join(work, "closed/a.txt"), "a2");
        await writeFile(join(work, "open/b.txt"), "b2");
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await chmod(join(work, "closed"), 0o555);
    const { folder } = await runner.restoreFolder(task.id);
    await chmod(join(work, "closed"), 0o755);
    expect(folder?.restored).toMatchObject({
      back: [join(work, "open/b.txt")],
      failed: [{ path: join(work, "closed/a.txt"), why: "error" }],
    });
    expect(await picture()).toEqual(["closed/", 'closed/a.txt "a2"', "open/", 'open/b.txt "b1"']);
  });

  it("changes nothing when it can't first copy what it's about to replace", async () => {
    await put("offer.docx", "v1");
    script = change;
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const theirs = await picture();
    const files = join(kept, task.id, saved(task).folder?.dir ?? "", "files");
    await chmod(files, 0o555);
    await expect(runner.restoreFolder(task.id)).rejects.toThrow(
      /could not back up (offer\.docx|made\.txt|other\.txt) before replacing it, so the folder was left unchanged/,
    );
    await chmod(files, 0o755);
    expect(await picture()).toEqual(theirs);
    expect(saved(task).folder?.restored).toBeUndefined();
    expect(saved(task).folder?.doing).toBeUndefined();
    await runner.restoreFolder(task.id);
    expect(await picture()).toEqual(['offer.docx "v1"']);
  });

  it("finds after a crash what the restore had done, and finishes it", async () => {
    await put("offer.docx", "v1");
    script = change;
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    // The app goes down as the first file reaches the Trash.
    const real = trash;
    const crash = app({
      trash: async (path) => {
        await real(path);
        await new Promise(() => {});
      },
    });
    void crash.runner.restoreFolder(task.id);
    await expect.poll(async () => (await readdir(bin)).length, SOON).toBe(1);
    expect(saved(task).folder?.doing).toBe("restore");
    const again = app().runner;
    await again.settleFolders();
    const { restored } = saved(task).folder ?? {};
    expect(restored?.trashed).toHaveLength(1);
    expect(restored?.back).toEqual([]);
    expect(restored?.failed?.map((f) => f.why)).toEqual(["cut", "cut"]);
    await again.restoreFolder(task.id);
    expect(await picture()).toEqual(['offer.docx "v1"']);
    await again.undoFolder(task.id);
    expect(await picture()).toEqual(['made.txt "made"', 'offer.docx "the agent\'s"', 'other.txt "made too"']);
  });

  it("never undoes over what the user saved while the restore was at work", async () => {
    await put("offer.docx", "v1");
    script = change;
    const saving = async (path: string) => {
      await trash(path);
      await writeFile(join(work, "offer.docx"), "saved by the user meanwhile");
    };
    const { runner } = app({ trash: saving });
    const task = newTask(runner);
    await runner.start(task.id);
    const { folder } = await runner.restoreFolder(task.id);
    expect(folder?.restored?.failed).toEqual([{ path: join(work, "offer.docx"), why: "changed" }]);
    const { stayed } = await runner.undoFolder(task.id);
    expect(stayed).toEqual([{ path: join(work, "offer.docx"), why: "changed" }]);
    expect(await read("offer.docx")).toBe("saved by the user meanwhile");
    expect(await read("made.txt")).toBe("made");
  });

  it("doesn't move to the Trash what the user changed or added after it was copied", async () => {
    script = async function* () {
      yield* command(async () => {
        await put("made.txt", "made");
        await put("out/a.txt", "made");
        await put("gone/b.txt", "made");
      });
      yield done;
    };
    const { runner, snapshots } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const inside = snapshots as unknown as { save: (...args: unknown[]) => Promise<unknown> };
    const save = inside.save.bind(snapshots);
    vi.spyOn(inside, "save").mockImplementation(async (...args) => {
      const saved = await save(...args);
      await put("made.txt", "the user went on");
      await put("out/mine.txt", "the user's");
      return saved;
    });
    const { folder } = await runner.restoreFolder(task.id);
    expect(await picture()).toEqual([
      'made.txt "the user went on"',
      "out/",
      'out/a.txt "made"',
      'out/mine.txt "the user\'s"',
    ]);
    expect(folder?.restored).toMatchObject({ trashed: [join(work, "gone")] });
    expect(names(folder?.restored?.failed?.map((f) => f.path) ?? [])).toEqual(["made.txt", "out"]);
  });

  it("leaves a file the user added to the agent's folder between two runs of one message", async () => {
    script = async function* () {
      yield* command(() => put("out/a.txt", "made"));
      yield { type: "question", question: { id: "q", text: "Which year?", options: ["2026", "2027"] } };
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await put("out/deep/mine.txt", "the user's");
    script = async function* () {
      yield* command(() => put("out/b.txt", "made too"));
      yield done;
    };
    runner.answer(task.id, ["2027"]);
    await expect.poll(() => saved(task).status === "done" && !runner.isRunning(task.id), SOON).toBe(true);
    expect(names((await runner.folderPlan(task.id)).trash)).toEqual(["out/a.txt", "out/b.txt"]);
    await runner.restoreFolder(task.id);
    expect(await picture()).toEqual(["out/", "out/deep/", 'out/deep/mine.txt "the user\'s"']);
  });

  it("puts back a file that had become a folder, when the first try stopped after the folder went", async () => {
    await put("plan", "the plan");
    script = async function* () {
      yield* command(async () => {
        await rm(join(work, "plan"));
        await put("plan/a.txt", "made");
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const crash = app({
      trash: async (path) => {
        await trash(path);
        await new Promise(() => {});
      },
    });
    void crash.runner.restoreFolder(task.id);
    await expect.poll(async () => (await readdir(bin)).length, SOON).toBe(1);
    const again = app().runner;
    await again.settleFolders();
    expect(await picture()).toEqual([]);
    await again.restoreFolder(task.id);
    expect(await picture()).toEqual(['plan "the plan"']);
    await again.undoFolder(task.id);
    expect(await picture()).toEqual(["plan/", 'plan/a.txt "made"']);
  });

  it("can still finish an undo that stopped inside a folder", async () => {
    script = async function* () {
      yield* command(async () => {
        await put("out/a.txt", "made");
        await put("out/b.txt", "made too");
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await runner.restoreFolder(task.id);
    // The app goes down once the undo has made the folder again, before the files in it.
    store.saveTask({ ...saved(task), folder: { ...(saved(task).folder as FolderCopy), doing: "undo" } });
    await mkdir(join(work, "out"));
    const again = app().runner;
    await again.settleFolders();
    expect(saved(task).folder?.doing).toBeUndefined();
    expect(saved(task).folder?.restored).toBeDefined();
    await again.undoFolder(task.id);
    expect(await picture()).toEqual(["out/", 'out/a.txt "made"', 'out/b.txt "made too"']);
    expect(saved(task).folder?.restored).toBeUndefined();
  });

  it("can still finish an undo when the process that writes stops halfway", async () => {
    await put("offer.docx", "v1");
    script = async function* () {
      yield* command(async () => {
        await writeFile(join(work, "offer.docx"), "the agent's");
        await put("out/a.txt", "made");
      });
      yield done;
    };
    const { runner, snapshots } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await runner.restoreFolder(task.id);
    const inside = snapshots as unknown as { ask: (question: object) => Promise<unknown> };
    const ask = inside.ask.bind(snapshots);
    const dying = vi.spyOn(inside, "ask").mockImplementation(async (question) => {
      if (!("apply" in question)) return ask(question);
      await mkdir(join(work, "out"));
      throw new Error("The folder's copy ended early (SIGKILL)");
    });
    const { stayed } = await runner.undoFolder(task.id);
    expect(names(stayed.map((f) => f.path))).toEqual(["offer.docx", "out/a.txt"]);
    dying.mockRestore();
    await runner.undoFolder(task.id);
    expect(await picture()).toEqual(['offer.docx "the agent\'s"', "out/", 'out/a.txt "made"']);
  });

  it("puts no single file back while the folder it's in is being restored for another task", async () => {
    await put("offer.docx", "v1");
    await put("prices.xlsx", "p1");
    script = async function* () {
      yield* command(() => writeFile(join(work, "prices.xlsx"), "the first agent's"));
      yield made("prices.xlsx", "update");
      yield done;
    };
    let refused: unknown;
    const { runner } = app({
      trash: async (path) => {
        const [copy] = saved(first).kept ?? [];
        refused = await runner.restore(first.id, copy?.path ?? "").catch((err: unknown) => err);
        await trash(path);
      },
    });
    const first = newTask(runner);
    await runner.start(first.id);
    script = change;
    const second = newTask(runner);
    await runner.start(second.id);
    await runner.restoreFolder(second.id);
    expect(refused).toMatchObject({ key: "error.folderBusy" });
    expect(await read("prices.xlsx")).toBe("the first agent's");
  });

  it("starts no new message while it can't tell what a cut restore did, and keeps its copies", async () => {
    await put("offer.docx", "v1");
    script = change;
    const { runner, snapshots } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await runner.restoreFolder(task.id);
    const { dir = "" } = saved(task).folder ?? {};
    store.saveTask({ ...saved(task), folder: { ...(saved(task).folder as FolderCopy), doing: "undo" } });
    const recover = vi.spyOn(snapshots, "recover").mockRejectedValue(new Error("The drive isn't there"));
    runner.followUp(task.id, "Go on");
    await runner.start(task.id, "Go on");
    expect(saved(task)).toMatchObject({ status: "failed", folder: { dir, doing: "undo" } });
    expect(await readdir(join(kept, task.id))).toContain(dir);
    recover.mockRestore();
    await runner.start(task.id, "Go on");
    expect(saved(task).status).toBe("done");
  });

  it("tells the agent of the restore until one has heard, and what stayed", async () => {
    await put("offer.docx", "v1");
    await put("prices.xlsx", "p1");
    script = async function* () {
      yield* command(async () => {
        await writeFile(join(work, "offer.docx"), "the agent's");
        await writeFile(join(work, "prices.xlsx"), "the agent's");
      });
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await writeFile(join(work, "prices.xlsx"), "the user's own");
    await runner.restoreFolder(task.id);
    script = async function* () {
      yield { type: "failed", error: "You're offline" };
    };
    runner.followUp(task.id, "Go on");
    await runner.start(task.id, "Go on");
    script = async function* () {
      yield done;
    };
    await runner.start(task.id, "Go on");
    expect(prompts.at(-1)).toBe(prompts.at(-2));
    expect(prompts.at(-1)).toMatch(/^Since the last answer/);
    expect(prompts.at(-1)).toContain("These stayed as they were before the restore: prices.xlsx.");
    runner.followUp(task.id, "And again");
    await runner.start(task.id, "And again");
    expect(prompts.at(-1)).toBe("And again");
  });

  it("knows after a crash during the run what the agent had done", async () => {
    await put("offer.docx", "v1");
    await put("prices.xlsx", "p1");
    script = async function* () {
      yield* command(() => writeFile(join(work, "offer.docx"), "the agent's"));
      yield made("offer.docx", "update");
      await new Promise(() => {});
    };
    const crashed = app().runner;
    const task = newTask(crashed);
    void crashed.start(task.id);
    const note = () => readFile(join(kept, task.id, saved(task).folder?.dir ?? "-", "work.json"), "utf8");
    await expect.poll(() => note().catch(() => ""), SOON).toContain("offer.docx");
    store.saveTask({ ...saved(task), status: "stopped", interrupted: true });
    const { runner } = app();
    await runner.settleFolders();
    expect(saved(task).folder?.changed).toBe(1);
    await runner.restoreFolder(task.id);
    expect(await read("offer.docx")).toBe("v1");
  });

  it("doesn't take a copy that was cut short for a whole one, and clears it away", async () => {
    await put("offer.docx", "v1");
    script = change;
    const { runner } = app();
    const task = newTask(runner);
    const cut = join(kept, task.id, `folder-${Date.now()}-0123abcd`);
    await mkdir(join(cut, "files"), { recursive: true });
    await writeFile(join(cut, "files", "x"), "half");
    store.saveTask({ ...saved(task), status: "stopped", interrupted: true });
    const versions = new Versions({ kept, store, runner, log: () => {} });
    await versions.cleanUp();
    expect(await readdir(join(kept, task.id))).toEqual([]);
  });

  it("doesn't put back a copy that isn't whole", async () => {
    await put("offer.docx", "v1");
    script = change;
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const files = join(kept, task.id, saved(task).folder?.dir ?? "", "files");
    for (const name of await readdir(files)) await writeFile(join(files, name), "");
    const { folder } = await runner.restoreFolder(task.id);
    expect(folder?.restored?.failed).toEqual([{ path: join(work, "offer.docx"), why: "error" }]);
    expect(await read("offer.docx")).toBe("the agent's");
  });

  it("says the copy went when it isn't on disk any more", async () => {
    await put("offer.docx", "v1");
    script = change;
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    await rm(join(kept, task.id), { recursive: true });
    await expect(runner.restoreFolder(task.id)).rejects.toThrow(/were removed/);
    expect(saved(task).folder?.removed).toBe(true);
    expect(await read("offer.docx")).toBe("the agent's");
  });
});

describe("the copy before each message", () => {
  const nothing = async function* (): AsyncGenerator<EngineEvent> {
    yield done;
  };

  it("isn't made of a folder that's too large, and says how large", async () => {
    await put("video.mp4", "x".repeat(600));
    script = nothing;
    const { runner } = app({ max: 500 });
    const task = newTask(runner);
    expect((await runner.start(task.id)).status).toBe("done");
    expect(saved(task).folder).toMatchObject({ off: "large", size: 600 });
    expect(await readdir(join(kept, task.id)).catch(() => [])).toEqual([]);
    await expect(runner.restoreFolder(task.id)).rejects.toThrow(/No backup of the folder/);
  });

  it("isn't made when it would fill the disk", async () => {
    await put("a.txt", "a");
    script = nothing;
    const { runner } = app({ room: Number.MAX_SAFE_INTEGER });
    const task = newTask(runner);
    expect((await runner.start(task.id)).status).toBe("done");
    expect(saved(task).folder?.off).toBe("room");
  });

  it("copies only what changed, and shares the rest with other tasks in the folder", async () => {
    await put("big.bin", "b".repeat(10_000));
    await put("small.txt", "s1");
    await sleep(APART);
    script = nothing;
    const { runner } = app();
    const [one, two] = [newTask(runner), newTask(runner)];
    await runner.start(one.id);
    await runner.start(two.id);
    const both = await versionsIn(kept);
    expect(both).toHaveLength(2);
    expect(spaceOf(both)).toBe(10_002);
    await put("small.txt", "s2!");
    runner.followUp(one.id, "Go on");
    await runner.start(one.id, "Go on");
    // One snapshot a task, however many messages.
    expect((await readdir(join(kept, one.id))).filter((name) => SNAPSHOT.test(name))).toHaveLength(1);
    expect(spaceOf(await versionsIn(kept))).toBe(10_005);
    // Freeing one task's frees only what no other version has.
    runner.markReviewed(one.id);
    const versions = new Versions({ kept, store, runner, log: () => {} });
    expect((await versions.space()).free).toEqual({ size: 3, versions: 1, tasks: 1 });
    expect((await versions.free()).freed).toBe(3);
    expect(saved(one).folder?.removed).toBe(true);
    expect(saved(two).folder?.removed).toBeUndefined();
    await expect(runner.folderPlan(one.id)).rejects.toThrow(/were removed/);
  });

  it("counts the copies a restore makes for its undo, and lets them go once undone", async () => {
    await put("list.txt", "short");
    script = async function* () {
      yield* program("/bin/sh", "-c", "printf 'a much longer list' > list.txt");
      yield done;
    };
    const { runner } = app();
    const task = newTask(runner);
    await runner.start(task.id);
    const files = async () => {
      const dir = join(kept, task.id, saved(task).folder?.dir ?? "", "files");
      const sizes = await Promise.all((await readdir(dir)).map(async (name) => (await stat(join(dir, name))).size));
      return sizes.reduce((a, b) => a + b, 0);
    };
    for (let round = 0; round < 2; round++) {
      await runner.restoreFolder(task.id);
      expect(await files()).toBe(5 + 18);
      expect(spaceOf(await versionsIn(kept))).toBe(5 + 18);
      await runner.undoFolder(task.id);
      expect(await read("list.txt")).toBe("a much longer list");
      expect(await files()).toBe(5);
      expect(spaceOf(await versionsIn(kept))).toBe(5);
    }
  });

  it("leaves the user's version alone when it couldn't be copied again before the agent went on", async () => {
    await put("offer.docx", "v1");
    await put("prices.xlsx", "p1");
    script = async function* () {
      yield* command(() => writeFile(join(work, "offer.docx"), "the agent's"));
      yield { type: "question", question: { id: "q", text: "Which year?", options: ["2026"] } };
      yield done;
    };
    const { runner } = app({ max: 100 });
    const task = newTask(runner);
    await runner.start(task.id);
    await writeFile(join(work, "prices.xlsx"), "u".repeat(200));
    script = async function* () {
      yield* command(() => writeFile(join(work, "prices.xlsx"), "the agent's prices"));
      yield done;
    };
    runner.answer(task.id, ["2026"]);
    await expect.poll(() => saved(task).status === "done" && !runner.isRunning(task.id), SOON).toBe(true);
    const plan = await runner.folderPlan(task.id);
    expect(names(plan.back.map((b) => b.path))).toEqual(["offer.docx"]);
    expect(plan.stays).toEqual([{ path: join(work, "prices.xlsx"), why: "nocopy" }]);
    await runner.restoreFolder(task.id);
    expect(await read("prices.xlsx")).toBe("the agent's prices");
  });

  it("leaves out the app's own data, and what other programs leave beside open files", async () => {
    await put("a.txt", "a");
    await put("~$offer.docx", "lock");
    script = async function* () {
      yield* command(async () => {
        await put("~$prices.xlsx", "lock");
        await rm(join(work, "~$offer.docx"));
      });
      yield done;
    };
    kept = join(work, "app", "kept");
    const { runner } = app({ kept, data: join(work, "app") });
    const task = newTask(runner);
    await runner.start(task.id);
    const manifest = JSON.parse(
      await readFile(join(kept, task.id, saved(task).folder?.dir ?? "", "manifest.json"), "utf8"),
    );
    expect(manifest.entries.map((e: Entry) => e.path)).toEqual(["a.txt"]);
    expect(await runner.folderPlan(task.id)).toMatchObject({ back: [], trash: [], stays: [] });
  });

  it("stops at once, and keeps no half copy", async () => {
    await put("a.txt", "a");
    script = nothing;
    const { runner } = app();
    const task = newTask(runner);
    const run = runner.start(task.id);
    runner.stop(task.id);
    expect((await run).status).toBe("stopped");
    expect(prompts).toEqual([]);
    expect(await readdir(join(kept, task.id)).catch(() => [])).toEqual([]);
  });

  it("isn't made for a task without a project, and an old task says there's none", async () => {
    script = nothing;
    const { runner } = app();
    const quick = runner.create({ projectId: null, brief: "Fix this", workdir: work });
    await runner.start(quick.id);
    expect(saved(quick).folder).toBeUndefined();
    await expect(runner.folderPlan(quick.id)).rejects.toThrow(/No backup of the folder/);
    await access(work);
  });
});

describe("whose", () => {
  const entry = (path: string, ctimeMs: number): Entry => ({
    path,
    kind: "file",
    mode: 0o644,
    mtimeMs: ctimeMs,
    ctimeMs,
    size: 1,
    ino: 1,
  });
  const none = { ours: [], others: [], theirs: [] };
  const key = (path: string) => path;
  const at = 1_000_000_000_000;
  const changed = (path: string, when: number) => ({ path, was: entry(path, at - 1), now: entry(path, when) });
  const run = (windows: [number, number | null][], named: [string, number][] = []) => ({
    ...newWork("/p", at),
    windows,
    named: new Map(named),
  });
  const split = (...args: Parameters<typeof whose>) => {
    const { ours, others } = whose(...args);
    return { ours: ours.map((o) => o.path), others: others.map((o) => `${o.path} ${o.why}`) };
  };

  it("leaves a change that two tasks' commands could both have made", () => {
    const mine = run([[at, at + 10_000]]);
    expect(split([changed("x", at + 5_000)], none, mine, [run([[at + 4_000, null]])], key)).toEqual({
      ours: [],
      others: ["x maybe"],
    });
    expect(split([changed("x", at + 5_000)], none, mine, [run([[at + 8_000, null]])], key).ours).toEqual(["x"]);
  });

  it("takes a file nobody named for a command's work only when it changed while just that run's commands ran", () => {
    const during = run([[at - 10_000, at]]);
    const earlier = run([[at - 60_000, at - 30_000]]);
    expect(byCommand(during, [earlier])("x", at)).toBe(true);
    // Still running when the app looks.
    expect(byCommand(run([[at, null]]), [])("x", at)).toBe(true);
    // A file the user saved while no command ran, one another task could have made, and ones already listed.
    expect(byCommand(earlier, [])("x", at)).toBe(false);
    expect(byCommand(during, [run([[at, null]])])("x", at)).toBe(false);
    expect(byCommand(run([[at, null]], [["X", at]]), [])("x", at)).toBe(false);
    expect(byCommand(during, [run([], [["x", at]])])("x", at)).toBe(false);
  });

  it("doesn't blame a command for a file that went before it ran", () => {
    const gone = (goneBy: number) => ({ path: "x", was: entry("x", at - 1), now: null, goneBy });
    const mine = run([[at + 60_000, at + 61_000]]);
    expect(split([gone(at + 30_000)], none, mine, [], key)).toEqual({ ours: [], others: [] });
    expect(split([gone(at + 60_500)], none, mine, [], key).ours).toEqual(["x"]);
  });

  it("doesn't take what changed as the app closed for the agent's", () => {
    const cut = { ...run([[at, at + 10_000]]), cut: { at: at + 10_000, busy: true } };
    expect(split([changed("x", at + 5_000), changed("y", at + 600_000)], none, cut, [], key)).toEqual({
      ours: ["x"],
      others: ["y unclear"],
    });
  });

  it("takes no change made while a card waited for the user", () => {
    let now = at;
    const watch = new Watch("/p", () => now);
    watch.command(true, at);
    now = at + 5_000;
    watch.pause();
    now = at + 60_000;
    watch.carryOn();
    now = at + 61_000;
    watch.command(false, now);
    watch.end();
    expect(watch.work.windows).toEqual([
      [at, at + 5_000],
      [at + 60_000, at + 61_000],
    ]);
  });
});

it("leaves to another task the files it was working on when this one began, whoever ran a command since", async () => {
  // Both run commands now, and the other one ran its first before this one began.
  const [mine, other] = [newWork(work, 10_000), newWork(work, 0)];
  mine.windows.push([11_000, null]);
  other.windows.push([1_000, 2_000], [11_000, null]);
  const file = join(work, "Costs.xlsx");
  const itsOwn = { at: 1_500, usersOwn: 7_000 };
  // The program's temporary file is gone by now, and nothing on the disk says who took it away.
  const temporary = join(work, ".Costs.xlsx.tmp");
  await writeFile(file, "x");
  for (const path of [file, temporary]) {
    expect(await byRival(mine, [other], path, 10_000, itsOwn.at)).toBe(true);
    expect(await byRival(mine, [other], path, 10_000, itsOwn.usersOwn)).toBe(false);
  }
  // The other one has run nothing since, so the change is this one's.
  other.windows.pop();
  for (const path of [file, temporary]) expect(await byRival(mine, [other], path, 10_000, itsOwn.at)).toBe(false);
});
