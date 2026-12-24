/** @vitest-environment node */
import { type ChildProcess, execFileSync, fork } from "node:child_process";
import { closeSync, constants, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { lstat, mkdir, mkdtemp, opendir, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "../../shared/i18n";
import type { FileStamp, Task } from "../../shared/model";
import { fileGuard } from "../guard";
import { Store } from "../store/store";
import { AgentEngine, type AgentFunnel } from "./agent";
import { FOLDER_ANSWER_MS, filesIn, folderThere, listFolder, pathKey, sameAsCopies, stampOf } from "./listing";
import { TaskRunner } from "./runner";

// The helper is the real one, unless a test names a stand-in. In the real one a folder can be made to hang, see `hold`.
const helpers = vi.hoisted(() => ({ preload: "", standIn: "", started: [] as ChildProcess[] }));
vi.mock("node:child_process", async () => {
  const actual = await vi.importActual<typeof import("node:child_process")>("node:child_process");
  const fork = (helper: string, options: object) => {
    const started = actual.fork(helpers.standIn || helper, { ...options, execArgv: ["--require", helpers.preload] });
    helpers.started.push(started);
    return started;
  };
  return { ...actual, fork, default: { ...actual, fork } };
});

// A drive that doesn't answer, for the app's own process: every read of a path through a folder named here waits for
// ever, and is listed in `waiting`. The helper's reads of it hang through `hold`.
const frozen = vi.hoisted(() => ({ names: new Set<string>(), waiting: [] as string[] }));
vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  const onDrive = (path: unknown) =>
    String(path)
      .split(/[\\/]/)
      .some((part) => frozen.names.has(part));
  const wrap = <F extends (path: never, ...rest: never[]) => Promise<unknown>>(read: F) =>
    ((path: never, ...rest: never[]) => {
      if (!onDrive(path)) return read(path, ...rest);
      frozen.waiting.push(String(path));
      return new Promise(() => {});
    }) as F;
  const reads = {
    access: wrap(actual.access),
    lstat: wrap(actual.lstat),
    open: wrap(actual.open),
    readdir: wrap(actual.readdir),
    readFile: wrap(actual.readFile),
    realpath: wrap(actual.realpath),
    stat: wrap(actual.stat),
  };
  return { ...actual, ...reads, default: { ...actual, ...reads } };
});

/** Makes the folder with this name stop answering, for the app's process and the helper alike. */
function freeze(name: string) {
  frozen.names.add(name);
  return hold(name);
}

/** Where `hold` puts its named pipes. The helper reads the pipe with a folder's name, if there is one, before the folder. */
let gates: string;

/** Makes the helper's read of every folder with this name hang, as a network folder's can, in the middle of a system call. */
function hold(name: string) {
  const gate = join(gates, name);
  execFileSync("mkfifo", [gate]);
  let pipe: number | null = null;
  return {
    /** Waits until the helper hangs on it. */
    async reached() {
      await until(() => {
        try {
          // Only opens once something is reading the pipe.
          pipe ??= openSync(gate, constants.O_WRONLY | constants.O_NONBLOCK);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== "ENXIO") throw err;
        }
        return pipe !== null;
      });
    },
    /** Lets the read go on, or end in this error. */
    open(err = "") {
      rmSync(gate);
      if (pipe === null) return;
      if (err) writeSync(pipe, err);
      closeSync(pipe);
    },
  };
}

/** A stand-in for the helper, which runs this code. */
async function standIn(code: string) {
  helpers.standIn = join(gates, "stand-in.mjs");
  await writeFile(helpers.standIn, code);
}

async function until(there: () => boolean) {
  for (const start = performance.now(); performance.now() - start < 4_000 && !there(); ) await wait(5);
  expect(there()).toBe(true);
}
/** How a helper ended: killed by a signal, or with an exit code. */
async function ended(helper: ChildProcess | undefined) {
  await until(() => helper?.exitCode !== null || helper?.signalCode !== null);
  return helper?.signalCode ?? helper?.exitCode;
}

const running = () => new AbortController().signal;
let folder: string;
let lines: Record<string, unknown>[];
const log = { write: (line: object) => void lines.push(line as Record<string, unknown>) };

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), "tw-listing-")));
  gates = await mkdtemp(join(tmpdir(), "tw-gates-"));
  lines = [];
  helpers.started = [];
  helpers.standIn = "";
  frozen.names.clear();
  frozen.waiting = [];
  helpers.preload = join(gates, "preload.cjs");
  await writeFile(
    helpers.preload,
    `const { existsSync } = require("node:fs");
    const disk = require("node:fs/promises");
    const { basename, join } = require("node:path");
    const { lstat, open, readdir, readFile, stat } = disk;
    const gated = (read) => async (path, ...rest) => {
      const gate = join(${JSON.stringify(gates)}, basename(String(path)));
      const err = existsSync(gate) ? await readFile(gate, "utf8") : "";
      if (err) throw new Error(err);
      return read(path, ...rest);
    };
    disk.lstat = gated(lstat);
    disk.open = gated(open);
    disk.readdir = gated(readdir);
    disk.stat = gated(stat);
    require("node:module").syncBuiltinESMExports();`,
  );
});
afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  // However a listing went, no helper is left.
  for (const helper of helpers.started) await ended(helper);
  await rm(folder, { recursive: true });
  await rm(gates, { recursive: true });
});

describe("a folder's listing", () => {
  it("has every file and folder, dotfolders and empty folders too, and goes into no symlinked folder", async () => {
    const outside = join(folder, "elsewhere");
    const work = join(folder, "work");
    await mkdir(join(work, "Clienti", "Rossi & C", "2026"), { recursive: true });
    await mkdir(join(work, ".nascosta"));
    await mkdir(join(work, "vuota"));
    await mkdir(outside);
    await writeFile(join(outside, "secret.txt"), "not listed");
    await writeFile(join(work, "Note.txt"), "v1");
    await writeFile(join(work, "Clienti", "Rossi & C", "2026", "Offerta.txt"), "offer");
    await writeFile(join(work, ".nascosta", "dati.json"), "{}");
    await symlink(join(work, "Note.txt"), join(work, "link to a file"));
    await symlink(outside, join(work, "link to a folder"));
    await symlink(join(work, "gone"), join(work, "link to nothing"));
    // The task can name its folder by a link: the paths it sees are under that name.
    const named = join(folder, "named");
    await symlink(work, named);

    const listed = await listFolder(named, log, running());
    const stamp = (size: number) => ({ mtimeMs: expect.any(Number), size });
    const expected: Record<string, unknown> = {
      ".nascosta": null,
      ".nascosta/dati.json": stamp(2),
      Clienti: null,
      "Clienti/Rossi & C": null,
      "Clienti/Rossi & C/2026": null,
      "Clienti/Rossi & C/2026/Offerta.txt": stamp(5),
      "Note.txt": stamp(2),
      "link to a file": stamp(2),
      "link to a folder": null,
      "link to nothing": null,
      vuota: null,
    };
    expect(Object.fromEntries(listed ?? [])).toEqual(
      Object.fromEntries(
        Object.entries(expected).map(([name, s]) => [
          pathKey(join(work, name)),
          { path: join(named, name), stamp: s, ...(s ? { changedAt: expect.any(Number) } : {}) },
        ]),
      ),
    );
    // The same entries Node's own recursive listing finds.
    const all: string[] = [];
    for await (const entry of await opendir(work, { recursive: true }))
      all.push(pathKey(join(entry.parentPath, entry.name)));
    expect([...(listed ?? new Map()).keys()].sort()).toEqual(all.sort());
  });

  it("gives a link's own change time, not the one of the file it leads to", async () => {
    await writeFile(join(folder, "old.csv"), "a");
    await wait(50);
    await symlink(join(folder, "old.csv"), join(folder, "alias.csv"));
    const listed = await listFolder(folder, log, running());
    const changedAt = (name: string) => listed?.get(pathKey(join(folder, name)))?.changedAt;
    expect(changedAt("old.csv")).toBe((await lstat(join(folder, "old.csv"))).ctimeMs);
    expect(changedAt("alias.csv")).toBe((await lstat(join(folder, "alias.csv"))).ctimeMs);
    expect(changedAt("alias.csv")).toBeGreaterThan(changedAt("old.csv") ?? Number.POSITIVE_INFINITY);
  });

  it("takes names with spaces, quotes, accents and line breaks", async () => {
    const work = join(folder, 'L\'Offerta "finale"\nè già 100%');
    const inside = join(work, "perché no\u2028", "$(date) `x` \\ 👍.txt");
    await mkdir(join(inside, ".."), { recursive: true });
    await writeFile(inside, "v1");
    const listed = await listFolder(work, log, running());
    expect([...(listed ?? new Map()).values()]).toEqual([
      { path: join(inside, ".."), stamp: null },
      { path: inside, stamp: { mtimeMs: expect.any(Number), size: 2 }, changedAt: expect.any(Number) },
    ]);
  });

  it("has all of a folder that comes in several messages, and nothing of an empty one", async () => {
    const names = Array.from({ length: 2_100 }, (_, n) => `sub ${n}`);
    for (const name of names) await mkdir(join(folder, name));
    const listed = await listFolder(folder, log, running());
    expect([...(listed ?? new Map()).keys()].sort()).toEqual(names.map((name) => pathKey(join(folder, name))).sort());
    expect((await listFolder(join(folder, "sub 7"), log, running()))?.size).toBe(0);
  });

  it("is missing for a folder with too many entries, and says so in the log", async () => {
    for (const name of ["a", "b", "c"]) await mkdir(join(folder, name));
    const helper = fork(join(import.meta.dirname, "listingHelper.ts"), {});
    const answer = new Promise((resolve) => helper.once("message", resolve));
    helper.send({ folder, max: 2 });
    expect(await answer).toEqual({ real: folder, total: 3 });
    helper.kill("SIGKILL");

    await standIn("process.on('message', ({ max }) => process.send({ real: '/', total: max + 1 }))");
    expect(await listFolder(folder, log, running())).toBeNull();
    expect(lines).toEqual([{ type: "listing.skipped", reason: "too many files", max: 200_000 }]);
  });

  it("ends at once when Stop comes while a read hangs, and the helper with it", async () => {
    await mkdir(join(folder, "slow"));
    const slow = hold("slow");
    const stop = new AbortController();
    const listing = listFolder(folder, log, stop.signal);
    await slow.reached();
    stop.abort();
    expect(await listing).toBeNull();
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
    expect(lines).toEqual([]);
  });

  it("isn't held up by others that were stopped while they hung", async () => {
    await mkdir(join(folder, "slow"));
    await mkdir(join(folder, "other", "sub"), { recursive: true });
    const slow = hold("slow");
    const stop = new AbortController();
    const hung = [1, 2, 3].map(() => listFolder(join(folder, "slow"), log, stop.signal));
    await until(() => helpers.started.length === 3);
    await slow.reached();
    stop.abort();
    expect(await Promise.all(hung)).toEqual([null, null, null]);
    expect((await listFolder(join(folder, "other"), log, running()))?.size).toBe(1);
  });

  it("is missing when a subfolder can't be read, and says so in the log", async () => {
    for (const name of ["a", "b", "c"]) await mkdir(join(folder, name));
    const b = hold("b");
    const listing = listFolder(folder, log, running());
    await b.reached();
    b.open("EACCES: permission denied");
    expect(await listing).toBeNull();
    expect(lines).toEqual([{ type: "listing.failed", message: "EACCES: permission denied" }]);
  });

  it("is missing when the folder isn't there", async () => {
    expect(await listFolder(join(folder, "gone"), log, running())).toBeNull();
    expect(lines).toEqual([
      { type: "listing.failed", message: `ENOENT: no such file or directory, realpath '${join(folder, "gone")}'` },
    ]);
  });
});

describe("the helper that lists a folder", () => {
  it("ends when the app is gone, even while a read hangs", async () => {
    await mkdir(join(folder, "slow"));
    const slow = hold("slow");
    const listing = listFolder(folder, log, running());
    await slow.reached();
    helpers.started[0]?.disconnect();
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
    expect(await listing).toBeNull();
  });

  it("has nothing of the app's environment, so no token or key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-test");
    await standIn("process.on('message', () => process.send({ failed: Object.keys(process.env).join() }))");
    await listFolder(folder, log, running());
    const [names] = lines.map((line) => line.message);
    expect(names).toContain("UV_THREADPOOL_SIZE");
    expect(names).not.toContain("ANTHROPIC_API_KEY");
    expect(names).not.toContain("HOME");
  });

  for (const [what, code, message] of [
    ["can't start", "import './not-there.mjs'", "The listing helper ended early (1)"],
    ["crashes", "process.on('message', () => { throw new Error('crash') })", "The listing helper ended early (1)"],
    ["is killed", "process.kill(process.pid, 'SIGKILL')", "The listing helper ended early (SIGKILL)"],
    [
      "ends partway",
      "process.send({ real: '/', total: 2 }); process.disconnect()",
      "The listing helper ended early (0)",
    ],
    ["sends words", "process.send('garbage')", expect.any(String)],
    ["sends nothing", "process.send(null)", expect.any(String)],
    ["sends entries of no folder", "process.send({ entries: [['a']] })", expect.any(String)],
    [
      "sends entries that aren't",
      "process.send({ real: '/', total: 1 }); process.send({ entries: [7] })",
      expect.any(String),
    ],
  ] as const)
    it(`leaves the listing missing when it ${what}`, async () => {
      await standIn(code);
      expect(await listFolder(folder, log, running())).toBeNull();
      expect(lines).toEqual([{ type: "listing.failed", message }]);
    });

  it("leaves the listing missing when there's no program to run", async () => {
    vi.spyOn(process, "execPath", "get").mockReturnValue(join(folder, "not there"));
    expect(await listFolder(folder, log, running())).toBeNull();
    expect(lines).toEqual([{ type: "listing.failed", message: expect.stringContaining("ENOENT") }]);
  });

  it("is killed on Stop even when all of it hangs", async () => {
    const stuck = hold("stuck");
    await standIn(`import { readFileSync } from "node:fs";
      readFileSync(${JSON.stringify(join(gates, "stuck"))});`);
    const stop = new AbortController();
    const listing = listFolder(folder, log, stop.signal);
    await stuck.reached();
    stop.abort();
    expect(await listing).toBeNull();
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
    expect(lines).toEqual([]);
  });
});

describe("the check that a folder is there", () => {
  it("is true for a folder, and false for a missing path, a file and a path through a file", async () => {
    await writeFile(join(folder, "notes.txt"), "");
    expect(await folderThere(folder)).toBe(true);
    expect(await folderThere(join(folder, "Nowhere"))).toBe(false);
    expect(await folderThere(join(folder, "notes.txt"))).toBe(false);
    expect(await folderThere(join(folder, "notes.txt", "inside"))).toBe(false);
  });

  it("throws any other error, so a folder that can't be read isn't taken for a missing one", async () => {
    await mkdir(join(folder, "locked"));
    const locked = hold("locked");
    const there = folderThere(join(folder, "locked"));
    await locked.reached();
    locked.open("EACCES: permission denied");
    await expect(there).rejects.toThrow("EACCES: permission denied");
  });

  it("says the folder isn't answering when the time is up, and kills the helper", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await mkdir(join(folder, "frozen"));
    const drive = freeze("frozen");
    const there = folderThere(join(folder, "frozen"));
    await drive.reached();
    vi.advanceTimersByTime(FOLDER_ANSWER_MS);
    await expect(there).rejects.toThrow(
      translate("en", "error.folderNotAnswering", { folder: join(folder, "frozen") }),
    );
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
    expect(vi.getTimerCount()).toBe(0);
    expect(frozen.waiting).toEqual([]);
    drive.open();
  });

  it("ends at once on Stop, and kills the helper", async () => {
    await mkdir(join(folder, "frozen"));
    const drive = freeze("frozen");
    const stop = new AbortController();
    const there = folderThere(join(folder, "frozen"), stop.signal);
    await drive.reached();
    stop.abort();
    await expect(there).rejects.toThrow();
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
    drive.open();
  });

  it("fails when the helper sends no answer", async () => {
    await standIn("process.on('message', () => process.send({ real: '/', total: 0 }))");
    await expect(folderThere(folder)).rejects.toThrow("The folder check sent no answer");
    await standIn("process.on('message', () => process.exit(3))");
    await expect(folderThere(folder)).rejects.toThrow("The folder check ended early (3)");
  });
});

describe("the files the task box lists for @", () => {
  const limits = { files: 100, entries: 1000, ms: 5000 };
  /** Writes empty files, making their folders. */
  const put = async (...paths: string[]) => {
    for (const path of paths) {
      await mkdir(dirname(join(folder, path)), { recursive: true });
      await writeFile(join(folder, path), "");
    }
  };

  it("names the files by their path from the folder, the last changed first", async () => {
    await put("listino 2027.xlsx", "archivio/listino 2027.xlsx", "Perché [v2]/@note `x`.md");
    await utimes(join(folder, "archivio/listino 2027.xlsx"), new Date(2020, 0, 1), new Date(2020, 0, 1));
    await utimes(join(folder, "listino 2027.xlsx"), new Date(2021, 0, 1), new Date(2021, 0, 1));
    expect(await filesIn(folder)).toEqual({
      files: ["Perché [v2]/@note `x`.md", "listino 2027.xlsx", "archivio/listino 2027.xlsx"],
      cut: false,
    });
  });

  it("leaves out hidden files, what programs keep for themselves and every link", async () => {
    const outside = await mkdtemp(join(tmpdir(), "tost-outside-"));
    await writeFile(join(outside, "segreto.txt"), "");
    await put("a.txt", ".env", ".git/config", "node_modules/x/index.js", "~$a.docx", "b/Thumbs.db", "b/c.txt");
    await symlink(outside, join(folder, "fuori"));
    await symlink(join(outside, "segreto.txt"), join(folder, "link.txt"));
    await symlink(folder, join(folder, "b", "giro"));
    const { files } = await filesIn(folder);
    expect(files.toSorted()).toEqual(["a.txt", "b/c.txt"]);
    await rm(outside, { recursive: true });
  });

  it("stops at its limits, deepest files first to go, and says so", async () => {
    await put("a.txt", "b.txt", "sotto/c.txt", "sotto/ancora/d.txt");
    const few = await filesIn(folder, { ...limits, files: 2 });
    expect(few.cut).toBe(true);
    expect(few.files.toSorted()).toEqual(["a.txt", "b.txt"]);
    expect((await filesIn(folder, { ...limits, entries: 3 })).cut).toBe(true);
    expect((await filesIn(folder, { ...limits, files: 4 })).cut).toBe(false);
  });

  it("gives what it has found when a subfolder doesn't answer in time", async () => {
    await put("a.txt", "pronta/b.txt", "lenta/c.txt");
    const slow = freeze("lenta");
    const { files, cut } = await filesIn(folder, { ...limits, ms: 1000 });
    expect(files.toSorted()).toEqual(["a.txt", "pronta/b.txt"]);
    expect(cut).toBe(true);
    slow.open();
  });

  it("fails when the folder isn't there", async () => {
    await expect(filesIn(join(folder, "sparita"))).rejects.toThrow();
  });
});

describe("comparing files with their copies", () => {
  it("is true only for a file inside the folder that holds its copy's bytes", async () => {
    const work = join(folder, "work");
    const elsewhere = join(folder, "elsewhere");
    await mkdir(work);
    await mkdir(elsewhere);
    const copy = join(folder, "copy.txt");
    await writeFile(copy, "v1");
    await writeFile(join(work, "same.txt"), "v1");
    await writeFile(join(work, "changed.txt"), "v9");
    await writeFile(join(work, "longer.txt"), "v1 and more");
    await writeFile(join(elsewhere, "same.txt"), "v1");
    await symlink(join(elsewhere, "same.txt"), join(work, "link.txt"));
    await symlink(elsewhere, join(work, "linked folder"));
    const files = ["same.txt", "changed.txt", "longer.txt", "gone.txt", "link.txt", join("linked folder", "same.txt")];
    const same = await sameAsCopies(
      work,
      files.map((name) => [join(work, name), copy]),
      running(),
    );
    expect(Object.fromEntries(files.map((name, at) => [name, same[at]]))).toEqual({
      "same.txt": true,
      "changed.txt": false,
      "longer.txt": false,
      "gone.txt": false,
      "link.txt": false,
      [join("linked folder", "same.txt")]: false,
    });
  });

  it("rejects when the files don't answer in time, and kills the helper", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await writeFile(join(folder, "note.txt"), "v1");
    await writeFile(join(folder, "frozen copy"), "v1");
    const drive = freeze("frozen copy");
    const same = sameAsCopies(folder, [[join(folder, "note.txt"), join(folder, "frozen copy")]], running());
    await drive.reached();
    vi.advanceTimersByTime(FOLDER_ANSWER_MS);
    await expect(same).rejects.toThrow("didn't answer in time");
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
    expect(frozen.waiting).toEqual([]);
    drive.open();
  });

  it("rejects at once on Stop, and kills the helper", async () => {
    await writeFile(join(folder, "note.txt"), "v1");
    await writeFile(join(folder, "frozen copy"), "v1");
    const drive = freeze("frozen copy");
    const stop = new AbortController();
    const same = sameAsCopies(folder, [[join(folder, "note.txt"), join(folder, "frozen copy")]], stop.signal);
    await drive.reached();
    stop.abort();
    await expect(same).rejects.toThrow();
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
    drive.open();
  });
});

/** A task on the real engine and runner, with a stand-in for the CLI. With `command` it runs one that Stop cuts short. */
function setup(workdir = folder, keptDir?: string, command = false) {
  const started: unknown[] = [];
  const closed: string[] = [];
  let end = () => {};
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  const funnel = {
    models: async () => [{ id: "m", efforts: [{ id: "medium" }], defaultEffort: "medium" }],
    stream: (input: unknown) => {
      started.push(input);
      const finishReason = command ? "cancelled" : "stop";
      const result = ended.then(() => ({ text: "Fatto.", toolCalls: [], deniedActions: [], finishReason }));
      return {
        result,
        async *[Symbol.asyncIterator]() {
          yield { type: "session", sessionId: "s1" };
          if (command) yield { type: "tool.start", id: "c1", name: "Bash", input: { command: "python3 make.py" } };
          await result;
        },
      };
    },
  } as unknown as AgentFunnel;
  const engine = new AgentEngine(funnel, () => "it", { codexHook: async () => {}, claudeFolder: async () => {} });
  engine.attachTools({
    open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }),
    close: (token) => closed.push(token),
  });
  const store = new Store(":memory:");
  const guard = keptDir ? fileGuard(keptDir, (path) => rm(path)) : undefined;
  const runner = new TaskRunner(store, engine, () => {}, undefined, guard);
  const { id } = runner.create({
    projectId: "p",
    brief: "Prepara il preventivo",
    workdir,
    ...(command ? { provider: "claude" } : {}),
  });
  const get = () => store.getTask(id) as Task;
  return { runner, store, engine, id, get, started, closed, end };
}

describe("a task in a folder that's slow to list", () => {
  const shown = (task: Task) => (task.activity ?? []).map((line) => line.kind);

  let slow: ReturnType<typeof hold>;
  beforeEach(async () => {
    await mkdir(join(folder, "slow"));
    slow = hold("slow");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  it("says it's looking through the folder after two seconds, before the AI starts", async () => {
    const { runner, id, get, started, closed, end } = setup();
    const run = runner.start(id);
    await slow.reached();
    vi.advanceTimersByTime(1_900);
    await wait(20);
    expect(shown(get())).toEqual([]);
    vi.advanceTimersByTime(200);
    await until(() => shown(get()).length > 0);
    expect(shown(get())).toEqual(["folder"]);
    expect(get().status).toBe("running");
    expect(started).toEqual([]);
    slow.open();
    await until(() => get().sessionId === "s1");
    end();
    expect((await run).status).toBe("done");
    expect(shown(get())).toEqual(["folder"]);
    expect(closed).toEqual(["tok"]);
  });

  it("says nothing when the listing is quick, or when it's the one at the run's end that's slow", async () => {
    const { runner, id, get, started, end } = setup();
    slow.open();
    const run = runner.start(id);
    await until(() => started.length === 1);
    expect(vi.getTimerCount()).toBe(0);
    const last = hold("slow");
    end();
    await last.reached();
    vi.advanceTimersByTime(60_000);
    await wait(20);
    last.open();
    expect((await run).status).toBe("done");
    expect(shown(get())).toEqual([]);
  });

  for (const [when, ms] of [
    ["before the two seconds", 0],
    ["after them", 2_100],
  ] as const)
    it(`stops at once, ${when}, without starting the AI`, async () => {
      const { runner, store, id, get, started, closed, end } = setup();
      // A file an earlier run made, which the user has saved since.
      const saved = join(folder, "Note.txt");
      await writeFile(saved, "the user's");
      store.saveTask({ ...get(), own: [saved], ownSeen: { [saved]: { mtimeMs: 1, size: 1 } } });
      const run = runner.start(id);
      await slow.reached();
      vi.advanceTimersByTime(ms);
      await wait(20);
      runner.stop(id);
      expect((await run).status).toBe("stopped");
      expect(get().own).toEqual([]);
      expect(shown(get())).toEqual(ms ? ["folder"] : []);
      expect(await ended(helpers.started.at(-1))).toBe("SIGKILL");
      expect(closed).toEqual(["tok"]);
      expect(vi.getTimerCount()).toBe(0);
      slow.open();
      await wait(20);
      expect(started).toEqual([]);
      expect(get().status).toBe("stopped");
      // The same task runs on the next message.
      runner.followUp(id, "Riprova");
      const again = runner.start(id, "Riprova");
      await until(() => started.length === 1);
      end();
      expect((await again).status).toBe("done");
    });

  it("stops within seconds when the folder doesn't answer the look for what a command made", async () => {
    const { runner, id, get, closed, end } = setup(folder, undefined, true);
    slow.open();
    const run = runner.start(id);
    await until(() => shown(get()).length > 0);
    slow = hold("slow");
    const before = helpers.started.length;
    runner.stop(id);
    end();
    const status = await Promise.race([run.then((task) => task.status), wait(8_000).then(() => "still running")]);
    expect(status).toBe("stopped");
    expect(helpers.started.length).toBe(before + 1);
    expect(await ended(helpers.started.at(-1))).toBe("SIGKILL");
    expect(closed).toEqual(["tok"]);
  }, 20_000);

  it("ends a command Stop cut short, and settles what the task owns, before it looks for what the command made", async () => {
    const { engine, get, end } = setup(folder, undefined, true);
    slow.open();
    // The task's own from an earlier run, and gone by the end of this one, so what it owns changes.
    const old = join(folder, "old.csv");
    await writeFile(old, "a");
    const task = { ...get(), own: [old], ownSeen: { [old]: (await stampOf(old)) as FileStamp } };
    const stop = new AbortController();
    const events: string[] = [];
    const reading = (async () => {
      const run = engine.run({
        task,
        project: null,
        workdir: folder,
        followUp: null,
        signal: stop.signal,
        byCommand: () => () => true,
      });
      for await (const event of run) {
        if (event.type === "command") events.push(event.on ? "command starts" : "command ends");
        if (event.type === "own") events.push(`owns ${event.paths.length}`);
        if (event.type === "file") events.push(basename(event.change.path));
        if (event.type === "stopped") events.push("stopped");
      }
    })();
    await until(() => events.length > 0);
    await writeFile(join(folder, "table.csv"), "a;b");
    await rm(old);
    stop.abort();
    end();
    await reading;
    expect(events).toEqual(["command starts", "command ends", "owns 0", "table.csv", "stopped"]);
  });

  it("stamps what the task owned before it looks into whose the new files are, and Stop ends that look", async () => {
    const { engine, get, end } = setup();
    slow.open();
    const [old, made] = [join(folder, "old.csv"), join(folder, "new.csv")];
    await writeFile(old, "a");
    const task = { ...get(), own: [old], ownSeen: { [old]: (await stampOf(old)) as FileStamp } };
    const stop = new AbortController();
    const owned: Record<string, FileStamp>[] = [];
    const run = engine.run({
      task,
      project: null,
      workdir: folder,
      followUp: null,
      signal: stop.signal,
      byAnother: async (path) => {
        if (path !== made) return false;
        // The user saves the task's file while a drive takes its time over the new one, and then presses Stop.
        await writeFile(old, "the user's");
        stop.abort();
        return new Promise(() => {});
      },
    });
    for await (const event of run) {
      if (event.type === "session") {
        await writeFile(old, "ab");
        await writeFile(made, "x");
        end();
      }
      if (event.type === "own") owned.push(event.seen);
    }
    expect(owned).toEqual([{ [old]: { mtimeMs: expect.any(Number), size: 2 } }]);
  });

  it("stops at once when the listing at the run's end is slow", async () => {
    const { runner, id, started, closed, end } = setup();
    slow.open();
    const run = runner.start(id);
    await until(() => started.length === 1);
    slow = hold("slow");
    end();
    await slow.reached();
    runner.stop(id);
    expect((await run).status).toBe("done");
    expect(await ended(helpers.started.at(-1))).toBe("SIGKILL");
    expect(closed).toEqual(["tok"]);
  });
});

describe("a task in a folder that doesn't answer", () => {
  let drive: ReturnType<typeof hold>;
  let workdir: string;
  beforeEach(async () => {
    workdir = join(folder, "frozen");
    await mkdir(workdir);
    drive = freeze("frozen");
  });
  afterEach(() => drive.open());

  it("stops at once while its folder is checked, and the app's process doesn't wait on the drive", async () => {
    const { runner, id, get, started } = setup(workdir);
    const run = runner.start(id);
    await until(() => get().status === "running");
    await wait(200);
    runner.stop(id);
    const status = await Promise.race([run.then((task) => task.status), wait(2_000).then(() => "still running")]);
    expect(status).toBe("stopped");
    // A read the app's process sent to the drive would keep the app from quitting until the drive answers.
    expect(frozen.waiting).toEqual([]);
    expect(started).toEqual([]);
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
  });

  it("keeps Resume on a task stopped by quitting when Stop comes during the folder check", async () => {
    const { runner, store, id, get, started } = setup(workdir);
    store.saveTask({ ...get(), status: "stopped", interrupted: true, sessionId: "s1" });
    runner.resume(id);
    await until(() => get().status === "running");
    await wait(200);
    runner.stop(id);
    await until(() => get().status === "stopped");
    expect(get().interrupted).toBe(true);
    expect(started).toEqual([]);
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
  });

  it("fails after fifteen seconds, saying the folder doesn't answer", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { runner, id, get, started } = setup(workdir);
    const run = runner.start(id);
    await drive.reached();
    vi.advanceTimersByTime(14_900);
    await wait(20);
    expect(get().status).toBe("running");
    vi.advanceTimersByTime(200);
    const task = await run;
    expect(task.status).toBe("failed");
    expect(task.error).toBe(translate("en", "error.folderNotAnswering", { folder: workdir }));
    expect(frozen.waiting).toEqual([]);
    expect(started).toEqual([]);
    expect(await ended(helpers.started[0])).toBe("SIGKILL");
  });
});

describe("a task whose replaced file doesn't answer when the run ends", () => {
  it("ends after fifteen seconds, and keeps the file listed with its copy", async () => {
    const keptDir = await mkdtemp(join(tmpdir(), "tw-listing-kept-"));
    const note = join(folder, "note.txt");
    await writeFile(note, "v1");
    const { runner, engine, id, get, started, end } = setup(folder, keptDir);
    const run = runner.start(id);
    await until(() => started.length > 0);
    // Codex asks to write the file, the user allows it, and the command never changes it.
    const asked = engine.gate(id, {
      session_id: "s1",
      turn_id: "u1",
      cwd: folder,
      hook_event_name: "PreToolUse",
      model: "m",
      permission_mode: "bypassPermissions",
      tool_name: "Bash",
      tool_input: { command: "printf 'v9' > note.txt" },
      tool_use_id: "call_1",
    });
    await until(() => get().approval != null);
    await runner.decide(id, "allow");
    expect(await asked).toEqual({ decision: "allow" });
    const copy = get().kept?.[0]?.copy as string;
    const drive = freeze(basename(copy));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    end();
    await drive.reached();
    vi.advanceTimersByTime(FOLDER_ANSWER_MS);
    const task = await run;
    expect(task.status).toBe("done");
    expect(task.files.find((f) => f.path === note)).toEqual({ path: note, kind: "update", role: "made" });
    expect(task.kept?.map((k) => k.copy)).toEqual([copy]);
    // A read the app's process sent to the drive would keep the app from quitting until the drive answers.
    expect(frozen.waiting).toEqual([]);
    expect(await ended(helpers.started.at(-1))).toBe("SIGKILL");
    drive.open();
    // Read past the mocked drive, which still doesn't answer the app's process.
    expect(readFileSync(copy, "utf8")).toBe("v1");
    await rm(keptDir, { recursive: true });
  });
});
