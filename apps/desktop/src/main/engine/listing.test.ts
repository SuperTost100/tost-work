/** @vitest-environment node */
import { mkdir, mkdtemp, opendir, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../../shared/model";
import { Store } from "../store/store";
import { AgentEngine, type AgentFunnel } from "./agent";
import { listFolder, pathKey } from "./listing";
import { TaskRunner } from "./runner";

// The disk with folders that answer late, as a cloud folder's do: a folder in `held` is read only once `open` is called.
const disk = vi.hoisted(() => ({
  held: new Map<string, { wait: Promise<Error | undefined>; open: (err?: Error) => void }>(),
  /** How many reads wait on a folder in `held`, and the most at once. */
  waiting: 0,
  most: 0,
}));
vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  const readdir = async (path: string, options: { withFileTypes: true }) => {
    const held = disk.held.get(path);
    if (held) {
      disk.most = Math.max(disk.most, ++disk.waiting);
      const err = await held.wait;
      disk.waiting--;
      if (err) throw err;
    }
    return actual.readdir(path, options);
  };
  return { ...actual, readdir, default: { ...actual, readdir } };
});

/** Makes reads of a folder wait until the returned function is called, with the error they end in if any. */
function hold(path: string): (err?: Error) => void {
  let open: (err?: Error) => void = () => {};
  const wait = new Promise<Error | undefined>((resolve) => {
    open = resolve;
  });
  disk.held.set(path, { wait, open });
  return open;
}

/** Lets the disk and everything waiting on it move on: each turn waits for a read of its own. */
const turns = async (count = 50) => {
  for (let n = 0; n < count; n++) await stat(tmpdir());
};
const until = async (there: () => boolean) => {
  for (let n = 0; n < 5000 && !there(); n++) await turns(1);
  expect(there()).toBe(true);
};

const running = () => new AbortController().signal;
let folder: string;
let lines: Record<string, unknown>[];
const log = { write: (line: object) => void lines.push(line as Record<string, unknown>) };

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), "tw-listing-")));
  lines = [];
  disk.most = 0;
});
afterEach(async () => {
  vi.useRealTimers();
  for (const { open } of disk.held.values()) open();
  disk.held.clear();
  await turns();
  await rm(folder, { recursive: true });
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
        Object.entries(expected).map(([name, s]) => [pathKey(join(work, name)), { path: join(named, name), stamp: s }]),
      ),
    );
    // The same entries Node's own recursive listing finds.
    const all: string[] = [];
    for await (const entry of await opendir(work, { recursive: true }))
      all.push(pathKey(join(entry.parentPath, entry.name)));
    expect([...(listed ?? new Map()).keys()].sort()).toEqual(all.sort());
  });

  it("leaves the app running while it reads the subfolders", async () => {
    for (let n = 0; n < 100; n++) await mkdir(join(folder, `sub ${n}`));
    let went = 0;
    let going = true;
    const turn = () => {
      went++;
      if (going) setImmediate(turn);
    };
    setImmediate(turn);
    const listed = await listFolder(folder, log, running());
    going = false;
    expect(listed?.size).toBe(100);
    // Read on the main thread, as a recursive opendir does, the 100 folders pass in a handful of turns.
    expect(went).toBeGreaterThan(50);
  });

  it("keeps a thread free for the rest of the app, however many listings wait", async () => {
    const late: string[] = [];
    for (const task of ["a", "b", "c"])
      for (let n = 0; n < 4; n++) {
        const path = join(folder, task, `slow ${n}`);
        await mkdir(path, { recursive: true });
        hold(path);
        late.push(path);
      }
    const first = listFolder(join(folder, "a"), log, running());
    await until(() => disk.waiting === 2);
    await turns();
    // One listing leaves room for another.
    expect(disk.waiting).toBe(2);
    const rest = ["b", "c"].map((task) => listFolder(join(folder, task), log, running()));
    await until(() => disk.waiting === 3);
    await turns();
    for (const path of late) disk.held.get(path)?.open();
    expect((await Promise.all([first, ...rest])).map((listed) => listed?.size)).toEqual([4, 4, 4]);
    expect(disk.most).toBe(3);
  });

  it("ends at once when Stop comes during a read, and says nothing when that read fails later", async () => {
    const slow = join(folder, "slow");
    await mkdir(slow);
    const open = hold(slow);
    const stop = new AbortController();
    const listing = listFolder(folder, log, stop.signal);
    await until(() => disk.waiting === 1);
    stop.abort();
    expect(await listing).toBeNull();
    expect(disk.waiting).toBe(1);
    open(new Error("EIO"));
    await turns();
    expect(disk.waiting).toBe(0);
    expect(lines).toEqual([]);
  });

  it("is missing when a subfolder can't be read, and says so in the log", async () => {
    for (const name of ["a", "b", "c"]) await mkdir(join(folder, name));
    hold(join(folder, "b"))(new Error("EACCES: permission denied"));
    expect(await listFolder(folder, log, running())).toBeNull();
    expect(lines).toEqual([{ type: "listing.failed", message: "EACCES: permission denied" }]);
  });
});

describe("a task in a folder that's slow to list", () => {
  /** A task on the real engine and runner, with a stand-in for the CLI. */
  function setup() {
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
        const result = ended.then(() => ({ text: "Fatto.", toolCalls: [], deniedActions: [], finishReason: "stop" }));
        return {
          result,
          async *[Symbol.asyncIterator]() {
            yield { type: "session", sessionId: "s1" };
            await result;
          },
        };
      },
    } as unknown as AgentFunnel;
    const engine = new AgentEngine(funnel, () => "it", { codexHook: async () => {} });
    engine.attachTools({
      open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }),
      close: (token) => closed.push(token),
    });
    const store = new Store(":memory:");
    const runner = new TaskRunner(store, engine, () => {});
    const { id } = runner.create({ projectId: "p", brief: "Prepara il preventivo", workdir: folder });
    const get = () => store.getTask(id) as Task;
    return { runner, store, id, get, started, closed, end };
  }
  const shown = (task: Task) => (task.activity ?? []).map((line) => line.kind);

  let open: (err?: Error) => void;
  beforeEach(async () => {
    await mkdir(join(folder, "slow"));
    open = hold(join(folder, "slow"));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  it("says it's looking through the folder after two seconds, before the AI starts", async () => {
    const { runner, id, get, started, closed, end } = setup();
    const run = runner.start(id);
    await until(() => disk.waiting === 1);
    vi.advanceTimersByTime(1_900);
    await turns();
    expect(shown(get())).toEqual([]);
    vi.advanceTimersByTime(200);
    await until(() => shown(get()).length > 0);
    expect(shown(get())).toEqual(["folder"]);
    expect(get().status).toBe("running");
    expect(started).toEqual([]);
    open();
    await until(() => get().sessionId === "s1");
    end();
    expect((await run).status).toBe("done");
    expect(shown(get())).toEqual(["folder"]);
    expect(closed).toEqual(["tok"]);
  });

  it("says nothing when the listing is quick, or when it's the one at the run's end that's slow", async () => {
    const { runner, id, get, started, end } = setup();
    open();
    const run = runner.start(id);
    await until(() => started.length === 1);
    expect(vi.getTimerCount()).toBe(0);
    const last = hold(join(folder, "slow"));
    end();
    await until(() => disk.waiting === 1);
    vi.advanceTimersByTime(60_000);
    await turns();
    last();
    expect((await run).status).toBe("done");
    expect(shown(get())).toEqual([]);
  });

  for (const [when, wait] of [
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
      await until(() => disk.waiting === 1);
      vi.advanceTimersByTime(wait);
      await turns();
      runner.stop(id);
      expect((await run).status).toBe("stopped");
      expect(get().own).toEqual([]);
      expect(shown(get())).toEqual(wait ? ["folder"] : []);
      expect(disk.waiting).toBe(1);
      expect(closed).toEqual(["tok"]);
      expect(vi.getTimerCount()).toBe(0);
      // The read that was left answers, and nothing starts then either.
      open();
      await turns();
      expect(started).toEqual([]);
      expect(get().status).toBe("stopped");
      // The same task runs on the next message.
      runner.followUp(id, "Riprova");
      const again = runner.start(id, "Riprova");
      await until(() => started.length === 1);
      end();
      expect((await again).status).toBe("done");
    });

  it("stops at once when the listing at the run's end is slow", async () => {
    const { runner, id, started, closed, end } = setup();
    open();
    const run = runner.start(id);
    await until(() => started.length === 1);
    hold(join(folder, "slow"));
    end();
    await until(() => disk.waiting === 1);
    runner.stop(id);
    expect((await run).status).toBe("done");
    expect(disk.waiting).toBe(1);
    expect(closed).toEqual(["tok"]);
  });
});
