/** @vitest-environment node */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { Task } from "../../shared/model";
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
    const next = runner.continueInNew(id, () => "/unused");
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
    expect(runner.continueInNew(id, () => "/unused").id).toBe(next.id);
    expect(store.listAllTasks()).toHaveLength(2);
  });

  it("gives a quick edit's new task the files as the old one left them, in a folder of its own", async () => {
    const { runner, id } = await setup("Fix it", {
      projectId: null,
      workdir: "/tmp/q1",
      attachments: ["/tmp/q1/a.docx"],
    });
    const next = runner.continueInNew(id, () => "/tmp/q2");
    expect(next.workdir).toBe("/tmp/q2");
    expect(next.attachments).toContain("/tmp/q1/a.docx");
    // Copied under the same names, so the record names them without the folder they were in.
    expect(JSON.stringify(next.continues)).not.toContain("/tmp/q1");
  });

  it("asks for a deep research again when the old one hadn't finished, and not after its report", async () => {
    const { runner, store, id, get } = await setup("Check");
    const at = "2026-12-23T09:00:00Z";
    const research = { phase: "running" as const, found: [], sources: [], opened: [], startedAt: at };
    store.saveTask({ ...get(), research });
    const next = runner.continueInNew(id, () => "/unused");
    expect(next.research).toEqual({ phase: "plan", found: [], sources: [], opened: [] });
    runner.remove(next.id);
    store.saveTask({ ...get(), research: { ...research, phase: "ended" } });
    expect(runner.continueInNew(id, () => "/unused").research).toBeUndefined();
  });

  it("waits for the task to stop working", async () => {
    const { runner, id } = await setup("Check");
    const summary = runner.summarise(id);
    expect(() => runner.continueInNew(id, () => "/unused")).toThrow(UserError);
    await summary;
  });
});
