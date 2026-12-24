/** @vitest-environment node */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { mentionsIn, mentionText } from "../../shared/mention";
import type { Task } from "../../shared/model";
import { carryFiles } from "../files";
import { Store } from "../store/store";
import { UserError } from "../userError";
import { FakeEngine, type FakeScript } from "./fake";
import { TaskRunner } from "./runner";

const script: FakeScript = {
  steps: ["Read", "Write", "Check"],
  files: [{ path: "scadenze.xlsx", kind: "add", afterStep: 1 }],
  activity: [[{ kind: "read", target: "a.pdf" }], [{ kind: "write", target: "scadenze.xlsx" }], [{ kind: "read" }]],
  summary: "Done.",
};

/** The project's folder, which a task needs to be there. */
const ALPI = mkdtempSync(join(tmpdir(), "tw-long-"));
afterAll(() => rmSync(ALPI, { recursive: true, force: true }));

async function setup(brief: string, over: Partial<Parameters<TaskRunner["create"]>[0]> = {}) {
  const store = new Store(":memory:");
  let tick = 0;
  const now = () => new Date(Date.UTC(2026, 11, 23, 9, 0, tick++)).toISOString();
  const engine = new FakeEngine(script, 0);
  const runner = new TaskRunner(store, engine, () => {}, now);
  const at = now();
  store.saveProject({ id: "p1", name: "Alpi", folder: ALPI, createdAt: at, updatedAt: at } as never);
  const task = runner.create({ projectId: "p1", brief, workdir: ALPI, ...over });
  const get = (id = task.id) => store.getTask(id) as Task;
  await runner.start(task.id);
  return { store, engine, runner, id: task.id, get, now };
}

/** For a task in a project, whose new task works in the same folder. */
const noFiles = async (): Promise<never> => {
  throw new Error("a project's files stay where they are");
};

const idle = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 2));
  if (!check()) throw new Error("timed out");
};

describe("a summary during a run", () => {
  it("is kept with the task, as many as there were, and is there after a restart", async () => {
    const { store, get } = await setup("Check [summary][summary]");
    expect(get()).toMatchObject({
      status: "done",
      summaries: [{ trigger: "auto", before: 372_000, after: 41_000 }, {}],
    });
    store.stopInterrupted("2026-12-24T00:00:00Z");
    expect(get().summaries).toHaveLength(2);
  });
});

describe("summarising because the user asked", () => {
  it("leaves the task's status and its place in Recent as they were", async () => {
    const { runner, id, get } = await setup("Check");
    const before = get();
    const outcome = runner.summarise(id);
    expect(get()).toMatchObject({ summarising: true, status: "done" });
    expect(runner.isRunning(id)).toBe(true);
    expect(() => runner.followUp(id, "Go on")).toThrow(UserError);
    await expect(runner.summarise(id)).rejects.toThrow(UserError);
    expect(await outcome).toBe("done");
    expect(get()).toMatchObject({ status: "done", updatedAt: before.updatedAt, summaries: [{ trigger: "manual" }] });
    expect(get().summarising).toBeUndefined();
    expect(runner.isRunning(id)).toBe(false);
  });

  it("keeps nothing when Stop ends it, or when there's nothing to shorten", async () => {
    const { runner, id, get } = await setup("Check [short]");
    expect(await runner.summarise(id)).toBe("nothing");
    const stopped = runner.summarise(id);
    runner.stop(id);
    expect(await stopped).toBe("stopped");
    expect(get()).toMatchObject({ status: "done" });
    expect(get().summaries).toBeUndefined();
    expect(get().summarising).toBeUndefined();
  });

  it("waits for a restore of the task's files", async () => {
    const { runner, store, id, get } = await setup("Check [full]");
    const path = join(ALPI, "a.docx");
    const kept = [{ path, copy: "/kept/a", at: "2026-12-23T09:00:00Z", reason: "overwrite" as const }];
    store.saveTask({ ...get(), kept });
    const restored = runner.restore(id, path).catch(() => {});
    const [retried, next] = await Promise.allSettled([runner.retryShorter(id), runner.continueInNew(id, noFiles)]);
    const refused = { status: "rejected", reason: new UserError("error.waitRestore") };
    expect([retried, next]).toEqual([refused, refused]);
    await restored;
  });

  it("frees the task when it fails", async () => {
    const { runner, engine, id, get } = await setup("Check");
    engine.summarise = async () => {
      throw new UserError("error.summaryFailed");
    };
    await expect(runner.summarise(id)).rejects.toEqual(new UserError("error.summaryFailed"));
    expect(get().summarising).toBeUndefined();
    expect(runner.isRunning(id)).toBe(false);
  });

  it("is forgotten when the app closed halfway, with the task as it was", async () => {
    const { store, get } = await setup("Check");
    const before = get();
    store.saveTask({ ...before, summarising: true });
    expect(store.stopInterrupted("2026-12-24T00:00:00Z")).toBe(0);
    expect(get()).toEqual(before);
  });
});

describe("a conversation too long to go on", () => {
  it("doesn't go on when Stop comes as the summary ends, and keeps the summary", async () => {
    const { runner, engine, id, get } = await setup("Check [full]");
    const summarise = engine.summarise.bind(engine);
    engine.summarise = async (task, signal, tell) => {
      const outcome = await summarise(task, signal, tell);
      runner.stop(id);
      return outcome;
    };
    expect(await runner.retryShorter(id)).toBe("stopped");
    expect(runner.isRunning(id)).toBe(false);
    // The conversation is short now, so there's nothing to try again: the user's next message goes on.
    expect(get()).toMatchObject({ status: "stopped", error: null, summaries: [{ trigger: "manual" }] });
    expect(get().contextFull).toBeUndefined();
  });

  it("goes on in the conversation it shortened, and leaves a change of model for the next message", async () => {
    const { runner, store, engine, id, get } = await setup("Check [full]");
    const summarise = engine.summarise.bind(engine);
    engine.summarise = (task, signal, tell) => {
      // Chosen while the AI summarises.
      const next = { provider: "claude" as const, model: "claude-sonnet-5-6", effort: "medium" };
      store.saveTask({ ...get(), next } as Task);
      return summarise(task, signal, tell);
    };
    await runner.retryShorter(id);
    await idle(() => get().status === "done");
    expect(get()).toMatchObject({ provider: "codex", next: { provider: "claude" } });
  });

  it("tries again in the same task once it's summarised", async () => {
    const { runner, id, get } = await setup("Check [full]");
    expect(get()).toMatchObject({ status: "failed", contextFull: { said: expect.stringContaining("context window") } });
    expect(await runner.retryShorter(id)).toBe("done");
    await idle(() => get().status === "done");
    expect(get().contextFull).toBeUndefined();
    expect(get().error).toBeNull();
    // Nothing was said in the user's name.
    expect(get().messages.filter((m) => m.from === "user")).toHaveLength(1);
    await expect(runner.retryShorter(id)).rejects.toThrow(UserError);
  });

  it("doesn't go on when the summary was stopped", async () => {
    const { runner, id, get } = await setup("Check [full]");
    const retried = runner.retryShorter(id);
    runner.stop(id);
    expect(await retried).toBe("stopped");
    expect(get()).toMatchObject({ status: "failed", contextFull: {} });
  });

  it("doesn't start the AI again when there was nothing to shorten, and says so", async () => {
    const { runner, id, get } = await setup("Check [full][short]");
    await expect(runner.retryShorter(id)).rejects.toEqual(new UserError("error.summaryFull"));
    expect(runner.isRunning(id)).toBe(false);
    expect(get()).toMatchObject({ status: "failed", contextFull: {} });
  });
});

describe("continuing in a new task", () => {
  it("saves one for later with the request, the files made and a record, and leaves the old one as it is", async () => {
    const { runner, store, id, get } = await setup("Check the contracts", { attachments: [join(ALPI, "a.pdf")] });
    const next = await runner.continueInNew(id, noFiles);
    expect(next).toMatchObject({
      status: "draft",
      projectId: "p1",
      workdir: ALPI,
      brief: "Check the contracts",
      attachments: [join(ALPI, "a.pdf")],
      files: [{ path: join(ALPI, "scadenze.xlsx"), role: "used" }],
      continues: { task: id, title: "Check the contracts", made: [join(ALPI, "scadenze.xlsx")] },
    });
    expect(next.continues?.record).toContain("[User]\nCheck the contracts");
    expect(next.continues?.record).toContain("[Answer]\nDone.");
    expect(next.sessionId).toBeUndefined();
    expect(get()).toMatchObject({ status: "done", summaryHintClosed: true });
    // Pressed again before it starts, the same one opens.
    expect((await runner.continueInNew(id, noFiles)).id).toBe(next.id);
    expect(store.listAllTasks()).toHaveLength(2);
  });

  describe("from a quick edit", () => {
    /** A quick edit with files in its folder, and how its new task takes them. */
    const quick = async (files: string[], brief = "Fix it", over: Partial<Task> = {}) => {
      const root = mkdtempSync(join(ALPI, "quick-"));
      const from = join(root, "q1");
      const to = join(root, "q2");
      mkdirSync(join(from, "reports"), { recursive: true });
      for (const name of files) writeFileSync(join(from, name), name);
      const { runner, store, id, get } = await setup(brief, {
        projectId: null,
        workdir: from,
        attachments: files.slice(0, 1).map((name) => join(from, name)),
      });
      const made = files
        .slice(1)
        .map((name) => ({ path: join(from, name), kind: "add" as const, role: "made" as const }));
      store.saveTask({ ...get(), files: made, ...over });
      return { root, from, to, runner, store, id, get, carry: (task: Task) => carryFiles(task, to) };
    };

    it("copies the files as they are now, and names each where it went", async () => {
      const { from, to, runner, id, carry } = await quick(
        ["a.docx", "reports/a.docx", "b.docx"],
        `Fix ${mentionText("./a.docx")}`,
      );
      rmSync(join(from, "b.docx"));
      const next = await runner.continueInNew(id, carry);
      expect(next.workdir).toBe(to);
      // What the task made comes first, one name each. The one that's gone isn't promised.
      expect(next.attachments).toEqual([join(to, "a.docx"), join(to, "a (2).docx")]);
      expect(readFileSync(join(to, "a.docx"), "utf8")).toBe("reports/a.docx");
      expect(next.continues?.made).toEqual([join(to, "a.docx")]);
      expect(mentionsIn(next.brief)).toEqual(["./a (2).docx"]);
      expect(mentionsIn(next.continues?.record ?? "")).toEqual(["./a (2).docx"]);
      expect(JSON.stringify(next)).not.toContain(from);
      // The old one can move or lose its files now.
      rmSync(from, { recursive: true });
      expect(readdirSync(to)).toHaveLength(2);
    });

    it("carries every file, also past the most a message can have", async () => {
      const names = Array.from({ length: 24 }, (_, i) => `f${i}.txt`);
      const { to, runner, id, carry } = await quick(names);
      const next = await runner.continueInNew(id, carry);
      expect(next.attachments).toHaveLength(20);
      expect(next.continues?.made).toHaveLength(23);
      expect(next.continues?.made.every((path) => existsSync(path))).toBe(true);
      expect(readdirSync(to)).toHaveLength(24);
    });

    it.skipIf(process.platform === "win32")("leaves out a file that leads outside its folder", async () => {
      const { root, from, runner, id, carry } = await quick(["a.docx", "b.docx"]);
      writeFileSync(join(root, "private.txt"), "secret");
      rmSync(join(from, "b.docx"));
      symlinkSync(join(root, "private.txt"), join(from, "b.docx"));
      const next = await runner.continueInNew(id, carry);
      expect(next.attachments).toHaveLength(1);
      expect(next.continues?.made).toEqual([]);
    });

    it("opens one task when pressed twice, and leaves no copies when it can't go on", async () => {
      const { to, runner, store, id, carry } = await quick(["a.docx"]);
      const [one, two] = await Promise.all([runner.continueInNew(id, carry), runner.continueInNew(id, carry)]);
      expect(two.id).toBe(one.id);
      expect(store.listAllTasks()).toHaveLength(2);
      runner.remove(one.id);
      rmSync(to, { recursive: true });
      // The task starts working while its files are copied.
      const late = runner.continueInNew(id, async (task) => {
        const carried = await carry(task);
        void runner.summarise(id);
        return carried;
      });
      await expect(late).rejects.toEqual(new UserError("error.anyStillWorking"));
      expect(existsSync(to)).toBe(false);
      expect(store.listAllTasks()).toHaveLength(1);
    });
  });

  it("asks for a deep research again when the old one hadn't finished, and not after its report", async () => {
    const { runner, store, id, get } = await setup("Check");
    const at = "2026-12-23T09:00:00Z";
    const research = { phase: "running" as const, found: [], sources: [], opened: [], startedAt: at };
    store.saveTask({ ...get(), research });
    const next = await runner.continueInNew(id, noFiles);
    expect(next.research).toEqual({ phase: "plan", found: [], sources: [], opened: [] });
    runner.remove(next.id);
    store.saveTask({ ...get(), research: { ...research, phase: "ended" } });
    expect((await runner.continueInNew(id, noFiles)).research).toBeUndefined();
  });

  it("waits for the task to stop working", async () => {
    const { runner, id } = await setup("Check");
    const summary = runner.summarise(id);
    await expect(runner.continueInNew(id, noFiles)).rejects.toThrow(UserError);
    await summary;
  });
});
