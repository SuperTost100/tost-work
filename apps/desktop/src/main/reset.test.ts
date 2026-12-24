/** @vitest-environment node */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JobChange } from "../shared/api";
import { DEFAULT_SETTINGS, type Job, type Project, type Settings, type Task } from "../shared/model";
import { DebugLogs } from "./debugLog";
import { FakeEngine, PROPOSAL_SCRIPT } from "./engine/fake";
import { TaskRunner } from "./engine/runner";
import { dataFolders, folderIn, Reset, type ResetDeps, taskFolders } from "./reset";
import { Store } from "./store/store";

// Every test works in a throwaway folder of its own, never in the app's real data.
const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const at = "2026-12-15T09:00:00.000Z";
const task = (id: string, projectId: string | null, workdir: string, more: Partial<Task> = {}): Task => ({
  id,
  projectId,
  title: id,
  brief: `brief of ${id}`,
  attachments: [],
  workdir,
  model: "m",
  effort: "medium",
  status: "done",
  steps: [],
  files: [],
  messages: [],
  question: null,
  approval: null,
  review: null,
  error: null,
  createdAt: at,
  updatedAt: at,
  ...more,
});
const job = (id: string, projectId: string, last: Job["last"]): Job => ({
  id,
  projectId,
  title: id,
  brief: "Every Monday",
  schedule: { repeat: "weekly", days: [1], time: "09:00" },
  missed: "skip",
  output: "",
  on: true,
  skip: null,
  handled: at,
  last,
  createdAt: at,
  updatedAt: at,
});
const write = (path: string, text = "x") => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, text);
};

/**
 * An app's data in a temporary folder: the database, logs, kept copies, pasted files and quick edits, next to a home
 * with two project folders and the Skills folder, as on a computer that has used Tost Work for a while.
 */
function setup(trials?: ResetDeps["trials"]) {
  const root = mkdtempSync(join(tmpdir(), "tost-work-reset-"));
  made.push(root);
  const userData = join(root, "userData");
  const folders = dataFolders(userData, join(root, "temp"));
  const home = join(root, "home");
  const skillFile = join(home, "Documents", "Tost Work", "Skills", "offerte", "SKILL.md");
  write(skillFile, "# Offerte");
  const alpi = join(home, "Documents", "Alpi");
  const brera = join(home, "Documents", "Brera");
  write(join(alpi, "Proposta.docx"), "proposal");
  write(join(brera, "Listino.xlsx"), "prices");
  mkdirSync(userData, { recursive: true });
  const store = new Store(join(userData, "tost-work.db"));
  const project = (id: string, folder: string): Project => ({
    id,
    name: id,
    description: "",
    folder,
    instructions: `Instructions of ${id}`,
    createdAt: at,
  });
  store.saveProject(project("alpi", alpi));
  store.saveProject(project("brera", brera));
  store.saveSettings({ ...DEFAULT_SETTINGS, setupDone: true, name: "Giulia", language: "it", debug: true });
  store.saveValue("attachFolder", alpi);
  // A pasted screenshot sent with Alpi's task, and a file of the project's folder attached as it is.
  const pasted = join(folders.pasted, "p1", "screenshot.png");
  write(pasted);
  store.saveTask(task("a1", "alpi", alpi, { attachments: [pasted, join(alpi, "Proposta.docx")] }));
  store.saveTask(task("a2", "alpi", alpi, { status: "needs-you" }));
  store.saveTask(task("b1", "brera", brera));
  const quick = join(folders.quick, "q1");
  write(join(quick, "copy.docx"));
  store.saveTask(task("q1", null, quick));
  store.saveJob(job("j-alpi", "alpi", { at, taskId: "a1" }));
  store.saveJob(job("j-brera", "brera", { at, taskId: "b1" }));
  for (const id of ["a1", "a2", "b1", "q1"]) {
    write(join(folders.kept, id, `1-${id}-old.docx`));
    write(join(userData, "logs", "tasks", `${id}.jsonl`));
  }
  write(join(userData, "logs", "app.log"));
  write(join(userData, "logs", "events.log"));
  write(join(userData, "agents", "codex", "config.toml"));
  write(join(userData, "course-key.json"), "{}");
  write(folders.databaseCopies[0] as string, "old database");
  const calls: string[] = [];
  const changes: JobChange[] = [];
  const saved: Settings[] = [];
  const runner = {
    startsSettled: async () => {
      calls.push("startsSettled");
    },
    stopEverything: async () => {
      calls.push("stopEverything");
    },
    stopProject: async (id: string) => {
      calls.push(`stopProject ${id}`);
    },
    projectStays: (id: string) => {
      calls.push(`projectStays ${id}`);
    },
  };
  const reset = new Reset({
    store,
    runner,
    trials: trials ?? {
      reset: async () => {
        calls.push("trials");
        return [];
      },
    },
    logs: new DebugLogs(join(userData, "logs"), () => true),
    folders,
    jobChanged: (change) => changes.push(change),
    settingsSaved: (settings) => saved.push(settings),
    log: () => {},
  });
  return { root, userData, folders, store, reset, calls, changes, saved, alpi, brera, skillFile, pasted, quick };
}

describe("folderIn", () => {
  it("gives the folder right inside the root that holds the path", () => {
    expect(folderIn("/data/pasted", "/data/pasted/p1/shot.png")).toBe("/data/pasted/p1");
    expect(folderIn("/data/pasted", "/data/pasted/p1")).toBe("/data/pasted/p1");
  });

  it("gives nothing for the root itself, a path outside it, or a folder whose name only starts the same", () => {
    expect(folderIn("/data/pasted", "/data/pasted")).toBeNull();
    expect(folderIn("/data/pasted", "/data/other/shot.png")).toBeNull();
    expect(folderIn("/data/pasted", "/data/pasted-old/shot.png")).toBeNull();
    expect(folderIn("/data/pasted", "/data/pasted/../kept/t1")).toBeNull();
  });
});

describe("taskFolders", () => {
  const folders = { kept: "/data/kept", pasted: "/data/pasted", quick: "/tmp/tost-work/quick" };

  it("takes a task's kept copies, its pasted files and its quick edit's folder, never its project's folder", () => {
    const quick = task("q", null, "/tmp/tost-work/quick/r1", {
      attachments: ["/data/pasted/p1/shot.png"],
      messages: [{ from: "user", text: "and this", at, attachments: ["/data/pasted/p2/more.png"] }],
    });
    const inProject = task("t", "alpi", "/home/g/Alpi", { attachments: ["/home/g/Alpi/Proposta.docx"] });
    expect(taskFolders([quick, inProject], folders).sort()).toEqual([
      "/data/kept/q",
      "/data/kept/t",
      "/data/pasted/p1",
      "/data/pasted/p2",
      "/tmp/tost-work/quick/r1",
    ]);
  });

  it("takes the temporary folder of a quick edit moved into a project, and only one the app made", () => {
    const from = (path: string) => task("t", "alpi", "/home/g/Alpi", { moved: { from: path, files: [] } });
    expect(taskFolders([from("/tmp/tost-work/quick/r1")], folders)).toEqual([
      "/data/kept/t",
      "/tmp/tost-work/quick/r1",
    ]);
    expect(taskFolders([from("/home/g/Documents")], folders)).toEqual(["/data/kept/t"]);
  });

  it("leaves out a task id that would reach outside the kept copies' folder", () => {
    expect(taskFolders([task("../agents", "alpi", "/home/g/Alpi")], folders)).toEqual([]);
  });
});

describe("Reset.app", () => {
  it("lists the trials' files it couldn't delete and resets the rest, but stops at a trial that can't be stopped", async () => {
    // A trial's file that stays, and a trial's log that was locked when the trials went but goes with the other logs.
    const left: string[] = [];
    const s = setup({ reset: async () => left });
    const stays = join(s.userData, "trials", "trial-1", "files", "Proposta.docx");
    const logGoes = join(s.userData, "logs", "tasks", "trial-1.jsonl");
    write(stays);
    write(logGoes);
    left.push(stays, logGoes);
    // One in a folder that can't be read: it can't be checked, so it may still be there.
    const shut = join(s.userData, "trials", "trial-2");
    const unchecked = join(shut, "files", "Bozza.docx");
    write(unchecked);
    left.push(unchecked);
    chmodSync(shut, 0o000);
    const { leftOver } = await s.reset.app().finally(() => chmodSync(shut, 0o700));
    expect(leftOver).toEqual(process.platform === "win32" ? [stays] : [stays, unchecked]);
    expect(s.store.listProjects()).toEqual([]);

    const t = setup({
      reset: async () => {
        throw new Error("a trial is still running");
      },
    });
    await expect(t.reset.app()).rejects.toThrow("a trial is still running");
    expect(t.store.listProjects()).not.toEqual([]);
  });

  it("clears the app's records and files, and leaves the folders, the files, the skills and the sign-ins", async () => {
    const s = setup();
    const { settings, leftOver, compactFailed } = await s.reset.app();

    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(leftOver).toEqual([]);
    expect(compactFailed).toBe(false);
    expect(settings.setupDone).toBe(false);
    expect(s.saved).toEqual([DEFAULT_SETTINGS]);
    expect(s.store.listProjects()).toEqual([]);
    expect(s.store.listAllTasks()).toEqual([]);
    expect(s.store.listJobs()).toEqual([]);
    expect(s.store.value("attachFolder")).toBeNull();
    expect(s.changes).toEqual([
      { id: "j-alpi", removed: true },
      { id: "j-brera", removed: true },
    ]);
    // The trials stop and go with the tasks.
    expect(s.calls).toEqual(["startsSettled", "stopEverything", "trials"]);
    for (const gone of [
      s.folders.kept,
      s.folders.pasted,
      s.folders.quick,
      s.folders.databaseCopies[0] as string,
      join(s.userData, "logs", "tasks"),
      join(s.userData, "logs", "app.log"),
    ])
      expect(existsSync(gone), gone).toBe(false);
    // What isn't Tost Work's to clear.
    expect(readFileSync(join(s.alpi, "Proposta.docx"), "utf8")).toBe("proposal");
    expect(readFileSync(join(s.brera, "Listino.xlsx"), "utf8")).toBe("prices");
    expect(readFileSync(s.skillFile, "utf8")).toBe("# Offerte");
    expect(existsSync(join(s.userData, "agents", "codex", "config.toml"))).toBe(true);
    expect(existsSync(join(s.userData, "course-key.json"))).toBe(true);
    expect(existsSync(join(s.userData, "logs", "events.log"))).toBe(true);
  });

  it("leaves no deleted text in the database's file", async () => {
    const s = setup();
    await s.reset.app();
    s.store.close();
    for (const name of ["tost-work.db", "tost-work.db-wal"]) {
      const file = join(s.userData, name);
      if (!existsSync(file)) continue;
      const bytes = readFileSync(file).toString("latin1");
      expect(bytes).not.toContain("brief of a1");
      expect(bytes).not.toContain("Instructions of alpi");
      expect(bytes).not.toContain("Giulia");
    }
  });

  it("changes nothing when the working tasks can't be stopped", async () => {
    const s = setup();
    const reset = new Reset({
      store: s.store,
      trials: { reset: async () => [] },
      runner: {
        startsSettled: async () => {},
        stopEverything: async () => {
          throw new Error("A task is still working");
        },
        stopProject: async () => {},
        projectStays: () => {},
      },
      logs: new DebugLogs(join(s.userData, "logs"), () => true),
      folders: s.folders,
      jobChanged: () => {},
      settingsSaved: () => {},
      log: () => {},
    });
    await expect(reset.app()).rejects.toThrow("A task is still working");
    expect(s.store.listAllTasks()).toHaveLength(4);
    expect(existsSync(s.folders.kept)).toBe(true);
    expect(reset.busy).toBe(false);
  });

  it("refuses a second reset while one runs, and is busy until it's over", async () => {
    const s = setup();
    let release = () => {};
    const reset = new Reset({
      store: s.store,
      trials: { reset: async () => [] },
      runner: {
        startsSettled: async () => {},
        stopEverything: () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
        stopProject: async () => {},
        projectStays: () => {},
      },
      logs: new DebugLogs(join(s.userData, "logs"), () => true),
      folders: s.folders,
      jobChanged: () => {},
      settingsSaved: () => {},
      log: () => {},
    });
    const first = reset.app();
    expect(reset.busy).toBe(true);
    await expect(reset.project("alpi")).rejects.toThrow("A reset is already in progress");
    release();
    await first;
    expect(reset.busy).toBe(false);
  });
});

describe("Reset.project", () => {
  it("clears the project's tasks with their logs, copies and pasted files, and nothing else", async () => {
    const s = setup();
    const done = await s.reset.project("alpi");

    expect(done.taskIds.sort()).toEqual(["a1", "a2"]);
    expect(done.leftOver).toEqual([]);
    expect(done.compactFailed).toBe(false);
    expect(s.calls).toEqual(["startsSettled", "stopProject alpi", "projectStays alpi"]);
    expect(s.store.listProjectTasks("alpi")).toEqual([]);
    expect(s.store.getTask("b1")).toBeDefined();
    expect(s.store.getTask("q1")).toBeDefined();
    // The project keeps its name, instructions and jobs; its job forgets the run that's gone.
    expect(s.store.getProject("alpi")?.instructions).toBe("Instructions of alpi");
    expect(s.store.getJob("j-alpi")?.last).toBeNull();
    expect(s.store.getJob("j-alpi")?.handled).toBe(at);
    expect(s.store.getJob("j-brera")?.last).toEqual({ at, taskId: "b1" });
    expect(s.changes).toEqual([expect.objectContaining({ id: "j-alpi", last: null })]);
    expect(s.store.getSettings().name).toBe("Giulia");
    for (const gone of [
      join(s.folders.kept, "a1"),
      join(s.folders.kept, "a2"),
      join(s.folders.pasted, "p1"),
      join(s.userData, "logs", "tasks", "a1.jsonl"),
      join(s.userData, "logs", "tasks", "a2.jsonl"),
    ])
      expect(existsSync(gone), gone).toBe(false);
    for (const kept of [
      join(s.folders.kept, "b1"),
      join(s.folders.kept, "q1"),
      s.quick,
      join(s.userData, "logs", "tasks", "b1.jsonl"),
      join(s.userData, "logs", "app.log"),
    ])
      expect(existsSync(kept), kept).toBe(true);
    expect(readFileSync(join(s.alpi, "Proposta.docx"), "utf8")).toBe("proposal");
    expect(readFileSync(s.skillFile, "utf8")).toBe("# Offerte");
  });

  it("takes new tasks again when it couldn't stop the project's runs", async () => {
    const s = setup();
    const calls: string[] = [];
    const reset = new Reset({
      store: s.store,
      trials: { reset: async () => [] },
      runner: {
        startsSettled: async () => {},
        stopEverything: async () => {},
        stopProject: async () => {
          throw new Error("A task of this project is still working");
        },
        projectStays: (id) => calls.push(id),
      },
      logs: new DebugLogs(join(s.userData, "logs"), () => true),
      folders: s.folders,
      jobChanged: () => {},
      settingsSaved: () => {},
      log: () => {},
    });
    await expect(reset.project("alpi")).rejects.toThrow("still working");
    expect(s.store.listProjectTasks("alpi")).toHaveLength(2);
    // stopProject undoes its own hold when it fails, as removing a project relies on.
    expect(calls).toEqual([]);
  });

  it("goes on past a folder it can't remove, and names it in its result", async () => {
    const s = setup();
    const locked = join(s.folders.kept, "a1");
    const reset = new Reset({
      store: s.store,
      trials: { reset: async () => [] },
      runner: {
        startsSettled: async () => {},
        stopEverything: async () => {},
        stopProject: async () => {},
        projectStays: () => {},
      },
      logs: new DebugLogs(join(s.userData, "logs"), () => true),
      folders: s.folders,
      jobChanged: () => {},
      settingsSaved: () => {},
      log: () => {},
      remove: async (path) => {
        if (path === locked) throw new Error("EBUSY: resource busy or locked");
        rmSync(path, { recursive: true, force: true });
      },
    });
    const done = await reset.project("alpi");
    expect(done.leftOver).toEqual([locked]);
    expect(existsSync(locked)).toBe(true);
    expect(existsSync(join(s.folders.kept, "a2"))).toBe(false);
    expect(existsSync(join(s.folders.pasted, "p1"))).toBe(false);
    expect(s.store.listProjectTasks("alpi")).toEqual([]);
  });

  it("says so for a project that isn't there", async () => {
    const s = setup();
    await expect(s.reset.project("gone")).rejects.toThrow("That project does not exist");
    expect(s.calls).toEqual([]);
  });
});

describe("Reset while the database can't be compacted", () => {
  const compactFails = (s: ReturnType<typeof setup>) =>
    vi.spyOn(s.store as unknown as { compact(): void }, "compact").mockImplementationOnce(() => {
      // As when the disk fills up during the rewrite: the deletion has already been saved.
      throw new Error("database or disk is full");
    });

  it("still removes the project's tasks with their files, gives their ids, says so, and compacts on a retry", async () => {
    const s = setup();
    const compact = compactFails(s);
    const done = await s.reset.project("alpi");
    expect({ ...done, taskIds: done.taskIds.sort() }).toEqual({
      taskIds: ["a1", "a2"],
      leftOver: [],
      compactFailed: true,
    });
    expect(s.store.listProjectTasks("alpi")).toEqual([]);
    for (const gone of [
      join(s.folders.kept, "a1"),
      join(s.folders.kept, "a2"),
      join(s.folders.pasted, "p1"),
      join(s.userData, "logs", "tasks", "a1.jsonl"),
    ])
      expect(existsSync(gone), gone).toBe(false);
    expect(s.changes).toEqual([expect.objectContaining({ id: "j-alpi", last: null })]);
    expect(s.calls).toEqual(["startsSettled", "stopProject alpi", "projectStays alpi"]);
    expect(await s.reset.project("alpi")).toEqual({ taskIds: [], leftOver: [], compactFailed: false });
    expect(compact).toHaveBeenCalledTimes(2);
  });

  it("still gives the app's new settings, says so, and compacts on a retry", async () => {
    const s = setup();
    const compact = compactFails(s);
    expect(await s.reset.app()).toEqual({ settings: DEFAULT_SETTINGS, leftOver: [], compactFailed: true });
    expect(s.saved).toEqual([DEFAULT_SETTINGS]);
    expect(existsSync(s.folders.kept)).toBe(false);
    expect(await s.reset.app()).toEqual({ settings: DEFAULT_SETTINGS, leftOver: [], compactFailed: false });
    expect(compact).toHaveBeenCalledTimes(2);
  });

  it("names a task's own log it couldn't delete, never the logs folder, along with the failed compaction", async () => {
    const s = setup();
    compactFails(s);
    const stuck = join(s.userData, "logs", "tasks", "a1.jsonl");
    const reset = new Reset({
      store: s.store,
      trials: { reset: async () => [] },
      runner: {
        startsSettled: async () => {},
        stopEverything: async () => {},
        stopProject: async () => {},
        projectStays: () => {},
      },
      logs: {
        removeTask: async (id) => (id === "a1" ? [stuck] : []),
        removeAll: async () => [],
      },
      folders: s.folders,
      jobChanged: () => {},
      settingsSaved: () => {},
      log: () => {},
    });
    const done = await reset.project("alpi");
    expect(done.leftOver).toEqual([stuck]);
    expect(done.compactFailed).toBe(true);
    expect(done.taskIds.sort()).toEqual(["a1", "a2"]);
  });
});

describe("Reset while a task is starting", () => {
  /** A real runner over the test's data, which holds its starts while the reset runs, as the app does. */
  function withRunner(s: ReturnType<typeof setup>) {
    let reset: Reset | null = null;
    const runner = new TaskRunner(
      s.store,
      new FakeEngine(PROPOSAL_SCRIPT, 0),
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      () => (reset?.busy ? "error.resetting" : null),
    );
    reset = new Reset({
      store: s.store,
      trials: { reset: async () => [] },
      runner,
      logs: new DebugLogs(join(s.userData, "logs"), () => true),
      folders: s.folders,
      jobChanged: () => {},
      settingsSaved: () => {},
      log: () => {},
    });
    return { runner, reset };
  }

  it("waits for a start copying its files, which then makes no task, and removes the copies", async () => {
    const s = setup();
    const { runner, reset } = withRunner(s);
    const draft = runner.create({
      projectId: null,
      brief: "Tidy the price list",
      workdir: join(s.folders.quick, "q2"),
    });
    let copied = () => {};
    const copying = new Promise<void>((resolve) => {
      copied = resolve;
    });
    const starting = runner.startSaved(draft.id, async (task) => {
      await copying;
      write(join(task.workdir, "Listino.xlsx"));
      return [join(task.workdir, "Listino.xlsx")];
    });
    const resetting = reset.app();
    setTimeout(copied, 30);
    await expect(starting).rejects.toThrow("A reset is already in progress");
    await resetting;
    expect(s.store.listAllTasks()).toEqual([]);
    expect(existsSync(join(s.folders.quick, "q2"))).toBe(false);
  });

  it("makes no task for a new start whose AI was still being read when the reset began", async () => {
    const s = setup();
    const { runner, reset } = withRunner(s);
    let read = () => {};
    const reading = new Promise<void>((resolve) => {
      read = resolve;
    });
    const starting = runner.prepareStart(
      async () => {
        await reading;
        return runner.defaults();
      },
      ({ provider, model, effort }) =>
        runner.create({ projectId: "brera", brief: "Update the prices", workdir: s.brera, provider, model, effort }),
    );
    const resetting = reset.project("alpi");
    setTimeout(read, 30);
    await expect(starting).rejects.toThrow("A reset is already in progress");
    await resetting;
    expect(s.store.listProjectTasks("brera").map((t) => t.id)).toEqual(["b1"]);
    // Once the reset is over, starts go ahead again.
    const later = await runner.prepareStart(
      async () => runner.defaults(),
      ({ provider, model, effort }) =>
        runner.create({ projectId: "brera", brief: "Update the prices", workdir: s.brera, provider, model, effort }),
    );
    expect(s.store.getTask(later.id)).toBeDefined();
  });

  it("refuses a start asked for while the reset runs", async () => {
    const s = setup();
    const { runner, reset } = withRunner(s);
    const resetting = reset.app();
    await expect(
      runner.prepareStart(
        async () => runner.defaults(),
        () => runner.create({ projectId: null, brief: "x", workdir: join(s.folders.quick, "q3") }),
      ),
    ).rejects.toThrow("A reset is already in progress");
    await resetting;
  });
});
