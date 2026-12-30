/** @vitest-environment node */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { AgentProvider, EngineEvent, Task } from "../shared/model";
import { newResearch, type PlanNow, type Research, type ResearchPlan } from "../shared/research";
import type { Engine, RunContext } from "./engine/engine";
import { FakeEngine, PROPOSAL_SCRIPT } from "./engine/fake";
import { TaskRunner } from "./engine/runner";
import { planInput, ResearchDesk, shownUse } from "./research";
import { Store } from "./store/store";
import { UserError } from "./userError";

// Quick, whose report gets no review of its own, so each run after the start is one of the test's.
const PLAN: ResearchPlan = { questions: ["Prices"], web: true, files: false, depth: "quick", format: "word" };
const until = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

/** A desk with an engine whose runs are the test's. The fake one gives the models of both AIs. */
function setup(run: (ctx: RunContext) => AsyncIterable<EngineEvent>, store = new Store(":memory:")) {
  const contexts: RunContext[] = [];
  const engine = new FakeEngine(PROPOSAL_SCRIPT, 0) as Engine;
  engine.run = (ctx) => {
    contexts.push(ctx);
    return run(ctx);
  };
  const runner = new TaskRunner(store, engine, () => {});
  const state = { now: new Date(), online: true };
  const log = vi.fn();
  const use = vi.fn(async (_provider: AgentProvider): Promise<PlanNow | null> => ({ percent: 20 }));
  const desk = new ResearchDesk({ store, runner, use, online: () => state.online, log, now: () => state.now });
  const get = (id: string) => store.getTask(id) as Task;
  const settled = (id: string) => vi.waitFor(() => expect(runner.isRunning(id)).toBe(false));
  /** A task whose plan is on its card. */
  const planned = async (brief = "Vans") => {
    const task = runner.create({ projectId: null, brief, workdir: "/tmp/p", research: true });
    await runner.start(task.id);
    return task.id;
  };
  return { store, runner, desk, contexts, state, log, use, get, settled, planned };
}

const SOURCE: EngineEvent = {
  type: "research",
  change: { kind: "source", source: { url: "https://example.org/a", title: "Prices", quote: "46,200 euros" } },
};
const answered = (question: number): EngineEvent => ({
  type: "research",
  change: { kind: "question", question, status: "done", text: "Dearer" },
});
const REPORT: EngineEvent = { type: "file", change: { path: "/tmp/p/Report.docx", kind: "add", role: "made" } };

/**
 * Proposes a plan, then finds one source and ends as `ends` says, once for each run after the start. One that ends well
 * answers the questions and writes the report.
 */
const script = (...ends: EngineEvent[]) =>
  async function* ({ task }: RunContext): AsyncIterable<EngineEvent> {
    if (task.research?.phase === "plan") {
      yield { type: "research", change: { kind: "plan", plan: PLAN } };
      return yield { type: "done" };
    }
    yield SOURCE;
    const end = ends.shift();
    if (end) return yield end;
    for (const i of task.research?.found.keys() ?? []) yield answered(i + 1);
    yield REPORT;
    yield { type: "done" };
  };
const limit = (time?: string): EngineEvent => ({ type: "failed", error: "Limit", hold: { why: "limit", until: time } });

it("waits with the plan, takes the user's changes and starts only when they say so", async () => {
  const { desk, contexts, get, settled, planned } = setup(script());
  const id = await planned();
  expect(get(id)).toMatchObject({ status: "needs-you", research: { phase: "plan", plan: PLAN } });
  expect(desk.savePlan(id, { ...PLAN, depth: "normal" }).research?.plan?.depth).toBe("normal");
  expect(contexts).toHaveLength(1);
  await desk.start(id, { ...PLAN, questions: ["Prices", "Range"], format: "pdf" });
  await settled(id);
  expect(contexts).toHaveLength(2);
  expect(contexts[1]?.task.research).toMatchObject({
    phase: "running",
    plan: { questions: ["Prices", "Range"], format: "pdf" },
    usedAtStart: { percent: 20 },
  });
  expect(get(id)).toMatchObject({ status: "done", research: { phase: "ended", sources: [{ n: 1 }] } });
  // Neither the plan nor the start can come back.
  expect(() => desk.savePlan(id, PLAN)).toThrow(UserError);
  await expect(desk.start(id, PLAN)).rejects.toThrow(UserError);
  expect(contexts).toHaveLength(2);
});

it("starts with what the user changed while the start was still getting ready", async () => {
  const { desk, contexts, settled, planned } = setup(script());
  const id = await planned();
  const starting = desk.start(id, PLAN);
  desk.savePlan(id, { ...PLAN, web: false, files: true });
  expect((await starting).status).toBe("running");
  await settled(id);
  expect(contexts[1]?.task.research?.plan).toMatchObject({ web: false, files: true });
});

it("starts once when the button is pressed twice", async () => {
  const { desk, contexts, settled, planned } = setup(script());
  const id = await planned();
  const both = await Promise.allSettled([desk.start(id, PLAN), desk.start(id, PLAN)]);
  expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  await settled(id);
  expect(contexts).toHaveLength(2);
});

it("changes the plan when the user writes in the box, without starting", async () => {
  const { runner, contexts, get, planned } = setup(script());
  const id = await planned();
  runner.followUp(id, "Add insurance");
  await runner.start(id, "Add insurance");
  expect(contexts[1]).toMatchObject({ followUp: "Add insurance", task: { research: { phase: "plan" } } });
  expect(get(id)).toMatchObject({ status: "needs-you", research: { phase: "plan" } });
});

it("keeps what it found at the limit, and starts again by itself at the reset only if asked", async () => {
  const { desk, contexts, state, get, settled, planned } = setup(script(limit(until(30))));
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  expect(get(id)).toMatchObject({ status: "failed", research: { hold: { why: "limit" }, sources: [{ n: 1 }] } });
  state.now = new Date(Date.now() + 31 * 60_000);
  desk.tick();
  expect(contexts).toHaveLength(2);
  await desk.act(id, "auto");
  state.now = new Date();
  desk.tick();
  expect(contexts).toHaveLength(2);
  state.now = new Date(Date.now() + 31 * 60_000);
  desk.tick();
  await settled(id);
  expect(contexts).toHaveLength(3);
  expect(contexts[2]?.task.research?.sources).toHaveLength(1);
  expect(get(id)).toMatchObject({ status: "done", research: { phase: "ended" } });
});

it("goes on by itself when the AI ends its turn halfway, and keeps its early goodbye out of the answers", async () => {
  const early: EngineEvent[][] = [
    [SOURCE, { type: "message", text: "I couldn't open the pages." }],
    [answered(1), { type: "message", text: "Done, the report comes next." }],
    [REPORT, { type: "message", text: "The report is there." }],
  ];
  const { desk, contexts, get, settled, planned } = setup(async function* (ctx) {
    if (ctx.task.research?.phase === "plan") return yield* script()(ctx);
    yield* early.shift() ?? [];
    yield { type: "done" };
  });
  const id = await planned();
  await desk.start(id, PLAN);
  await vi.waitFor(() => expect(get(id).status).toBe("done"));
  await settled(id);
  expect(contexts.slice(2).map((c) => c.followUp)).toEqual([
    expect.stringContaining("no answer yet: 1."),
    expect.stringContaining("The report isn't there"),
  ]);
  expect(
    get(id)
      .messages.filter((m) => m.from === "agent")
      .map((m) => m.text),
  ).toEqual(["The report is there."]);
  expect(get(id).research).toMatchObject({ phase: "ended" });
  expect(get(id).research?.retries).toBeUndefined();
});

it("has a deeper report reviewed in a run of its own, once, and shows only the answer that comes after", async () => {
  const says = ["A first version.", "Change two of them."];
  const { desk, contexts, get, settled, planned } = setup(async function* (ctx) {
    if (ctx.task.research?.phase === "plan") return yield* script()(ctx);
    yield* [SOURCE, answered(1), REPORT, { type: "message" as const, text: says.shift() ?? "" }];
    yield { type: "done" };
  });
  const id = await planned();
  await desk.start(id, { ...PLAN, depth: "normal" });
  await vi.waitFor(() => expect(get(id).status).toBe("done"));
  await settled(id);
  expect(contexts.slice(2).map((c) => c.followUp)).toEqual([expect.stringContaining("The report is written")]);
  expect(get(id).messages.at(-1)?.text).toBe("Change two of them.");
  expect(get(id).messages.filter((m) => m.from === "agent")).toHaveLength(1);
  expect(get(id).research).toMatchObject({ phase: "ended" });
  expect(get(id).research?.reviewed).toBeUndefined();
});

it("still has the report reviewed when the connection was gone as the review began", async () => {
  let runs = 0;
  const { desk, contexts, state, get, settled, planned } = setup(async function* (ctx) {
    if (ctx.task.research?.phase === "plan") return yield* script()(ctx);
    runs += 1;
    if (runs === 2) return yield { type: "failed", error: "Offline", hold: { why: "offline" } };
    yield { type: "session", sessionId: "s1" };
    yield* [SOURCE, answered(1), REPORT];
    yield { type: "done" };
  });
  const id = await planned();
  await desk.start(id, { ...PLAN, depth: "normal" });
  await vi.waitFor(() => expect(get(id).status).toBe("failed"));
  await settled(id);
  state.now = new Date(Date.now() + 5 * 60_000);
  desk.tick();
  await vi.waitFor(() => expect(get(id).status).toBe("done"));
  await settled(id);
  expect(contexts).toHaveLength(4);
  expect(contexts[3]?.followUp).toContain("The report is written");
});

it("still has the report reviewed when Stop came before the review began", async () => {
  let runs = 0;
  const { desk, runner, contexts, get, settled, planned } = setup(async function* (ctx) {
    if (ctx.task.research?.phase === "plan") return yield* script()(ctx);
    runs += 1;
    yield* [SOURCE, answered(1), REPORT, { type: "message" as const, text: "A first version." }];
    if (runs === 1) runner.stop(ctx.task.id);
    yield { type: "done" };
  });
  const id = await planned();
  await desk.start(id, { ...PLAN, depth: "normal" });
  await settled(id);
  expect(get(id)).toMatchObject({ status: "stopped", research: { phase: "running" } });
  expect(get(id).research?.reviewed).toBeUndefined();
  await desk.act(id, "goOn");
  await vi.waitFor(() => expect(get(id).status).toBe("done"));
  expect(contexts.at(-1)?.followUp).toContain("The report is written");
});

it("doesn't go on after Stop, even when it comes as a run ends", async () => {
  const { desk, runner, contexts, get, settled, planned } = setup(async function* (ctx) {
    if (ctx.task.research?.phase === "plan") return yield* script()(ctx);
    yield SOURCE;
    runner.stop(ctx.task.id);
    yield { type: "done" };
  });
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  expect(contexts).toHaveLength(2);
  expect(get(id)).toMatchObject({ status: "stopped", research: { phase: "running" } });
});

it("tries three times more when nothing was found, then ends", async () => {
  const { desk, contexts, get, planned } = setup(async function* (ctx) {
    if (ctx.task.research?.phase === "plan") yield* script()(ctx);
    else yield { type: "done" };
  });
  const id = await planned();
  await desk.start(id, PLAN);
  await vi.waitFor(() => expect(get(id).status).toBe("done"));
  expect(contexts).toHaveLength(5);
  expect(contexts[4]?.followUp).toContain("no source yet");
  expect(get(id).research).toMatchObject({ phase: "ended", sources: [] });
});

it("lets the user's own words end a research", async () => {
  const { desk, runner, contexts, get, settled, planned } = setup(async function* (ctx) {
    if (ctx.task.research?.phase === "plan") yield* script()(ctx);
    else yield contexts.length === 2 ? { type: "stopped" } : { type: "done" };
  });
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  runner.followUp(id, "Forget it, only tell me the price");
  await runner.start(id, "Forget it, only tell me the price");
  expect(contexts).toHaveLength(3);
  expect(get(id)).toMatchObject({ status: "done", research: { phase: "ended" } });
});

it("doesn't count the time the plan waited as work", async () => {
  const { desk, get, settled, planned } = setup(script());
  const id = await planned();
  const from = get(id).updatedAt;
  await desk.start(id, PLAN);
  expect(get(id).waited).toEqual([{ from, to: expect.any(String) }]);
  await settled(id);
});

it("goes on with the other AI, from what was found", async () => {
  const { desk, contexts, settled, planned } = setup(script(limit(until(30))));
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  await desk.act(id, "otherAi");
  await settled(id);
  expect(contexts[2]?.task).toMatchObject({ provider: "claude", research: { phase: "running", sources: [{ n: 1 }] } });
  expect(contexts[2]?.task.research?.hold).toBeUndefined();
});

it("waits for the connection, goes on by itself, and stops trying after a while", async () => {
  const offline: EngineEvent = { type: "failed", error: "Offline", hold: { why: "offline" } };
  // Nothing new is found on the way, so each try counts.
  const { desk, contexts, state, get, settled, planned } = setup(async function* ({ task }) {
    if (task.research?.phase === "plan") yield* script()({ task } as RunContext);
    else yield offline;
  });
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  state.online = false;
  state.now = new Date(Date.now() + 5 * 60_000);
  desk.tick();
  expect(contexts).toHaveLength(2);
  state.online = true;
  for (let i = 0; i < 8; i++) {
    desk.tick();
    await settled(id);
  }
  expect(contexts).toHaveLength(7);
  expect(get(id).research?.hold).toMatchObject({ why: "offline" });
  expect(get(id).research?.hold?.auto).toBeUndefined();
  // The user's own try starts the count again.
  await desk.act(id, "goOn");
  await settled(id);
  expect(get(id).research?.hold?.auto).toBe(true);
});

it("survives a restart: a plan still waits, and a reset that passed meanwhile starts it again", async () => {
  const dir = await mkdtemp(join(tmpdir(), "tw-desk-"));
  try {
    const file = join(dir, "db.sqlite");
    const first = setup(script(limit(until(30))), new Store(file));
    const waiting = await first.planned("Waiting");
    const held = await first.planned("Held");
    await first.desk.start(held, PLAN);
    await first.settled(held);
    await first.desk.act(held, "auto");
    first.store.close();

    const second = setup(script(), new Store(file));
    second.store.stopInterrupted(new Date().toISOString());
    expect(second.get(waiting)).toMatchObject({ status: "needs-you", research: { phase: "plan", plan: PLAN } });
    second.state.now = new Date(Date.now() + 24 * 60 * 60_000);
    second.desk.tick();
    await second.settled(held);
    expect(second.contexts.map((c) => c.task.id)).toEqual([held]);
    expect(second.get(held)).toMatchObject({ status: "done", research: { phase: "ended", sources: [{ n: 1 }] } });
    second.store.close();
  } finally {
    await rm(dir, { recursive: true });
  }
});

it("writes the report from what's there after a stop, and searches no more", async () => {
  const { desk, contexts, get, settled, planned } = setup(script({ type: "stopped" }));
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  expect(get(id)).toMatchObject({ status: "stopped", research: { phase: "running", sources: [{ n: 1 }] } });
  await desk.act(id, "writeNow");
  await settled(id);
  expect(contexts[2]?.task.research).toMatchObject({ wrapUp: true, phase: "running" });
  expect(get(id).research).toMatchObject({ phase: "ended" });
  expect(get(id).research?.wrapUp).toBeUndefined();
});

it("still searches no more when a report from what's there is tried again", async () => {
  const offline: EngineEvent = { type: "failed", error: "Offline", hold: { why: "offline" } };
  const { desk, contexts, state, settled, planned } = setup(script({ type: "stopped" }, offline, offline));
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  await desk.act(id, "writeNow");
  await settled(id);
  state.now = new Date(Date.now() + 5 * 60_000);
  desk.tick();
  await settled(id);
  await desk.act(id, "goOn");
  await settled(id);
  expect(contexts).toHaveLength(5);
  for (const { task, followUp } of contexts.slice(2)) {
    expect(task.research?.wrapUp).toBe(true);
    expect(followUp).toContain("with what's there");
  }
});

it("gives up a plan without a trace of it in the next message, and keeps what a started one found", async () => {
  const { desk, runner, contexts, get, settled, planned } = setup(script({ type: "stopped" }));
  const plan = await planned();
  await expect(desk.act(plan, "goOn")).rejects.toThrow(UserError);
  expect(await desk.act(plan, "cancel")).toMatchObject({ status: "stopped", research: { phase: "cancelled" } });
  // The task goes on as any other, and may ask for a new research.
  expect(runner.followUp(plan, "Only the prices").research?.phase).toBe("cancelled");
  expect(runner.followUp(plan, "Again", [], true)).toMatchObject({ research: { phase: "plan", sources: [] } });

  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  expect(await desk.act(id, "cancel")).toMatchObject({ research: { phase: "ended", sources: [{ n: 1 }] } });
  expect(contexts).toHaveLength(3);
  expect(get(id).messages.at(-1)?.from).toBe("user");
});

it("can look only in the files, or more widely, when it found nothing", async () => {
  const { desk, contexts, settled, planned } = setup(script());
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  await desk.act(id, "filesOnly");
  await settled(id);
  expect(contexts[2]?.task.research?.plan).toMatchObject({ web: false, files: true });
  await desk.act(id, "widen");
  await settled(id);
  expect(contexts[3]?.followUp).toContain("more widely");
});

it("reads the plan's use once a minute, and goes ahead without it", async () => {
  const { desk, use, state, log, planned } = setup(script());
  const id = await planned();
  await Promise.all([desk.use(id), desk.use(id)]);
  expect(use).toHaveBeenCalledTimes(1);
  state.now = new Date(Date.now() + 61_000);
  use.mockRejectedValueOnce(new Error("no answer"));
  expect(await desk.use(id)).toBeNull();
  expect(log).toHaveBeenCalled();
});

it("shows the five hours' window, or the week's on a plan without one", () => {
  const primary = { usedPercent: 22, windowMinutes: 300, resetsAt: until(60) };
  const secondary = { usedPercent: 24, windowMinutes: 10_080, resetsAt: until(6000) };
  expect(shownUse({ provider: "claude", primary, secondary })).toMatchObject({ percent: 22, minutes: 300 });
  expect(shownUse({ provider: "claude", secondary })).toMatchObject({ percent: 24, minutes: 10_080 });
  // Codex can leave the length out.
  expect(shownUse({ provider: "codex", secondary: { usedPercent: 24 } })).toMatchObject({ minutes: 10_080 });
  expect(shownUse({ provider: "claude" })).toBeNull();
});

it("checks a plan that comes from the window", () => {
  expect(planInput({ ...PLAN, web: "yes", files: true, depth: "endless", format: "exe", extra: 1 })).toEqual({
    ...PLAN,
    depth: "normal",
    web: false,
    files: true,
  });
  for (const bad of [
    null,
    "plan",
    { ...PLAN, questions: "Prices" },
    { ...PLAN, questions: [" "] },
    { ...PLAN, web: 0 },
  ])
    expect(() => planInput(bad)).toThrow(UserError);
});

/** A task as the store has it, put there without a run. It's on Codex unless it says otherwise. */
const saved = (store: Store, id: string, more: Partial<Task> = {}) =>
  store.saveTask({
    id,
    projectId: null,
    title: id,
    brief: id,
    attachments: [],
    workdir: "/tmp/p",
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
    createdAt: until(-12),
    updatedAt: until(-2),
    ...more,
  });
/** A research that ran from ten minutes ago until two minutes ago, on a plan at 20% when it started. */
const over = (store: Store, id: string, research: Partial<Research> = {}, more: Partial<Task> = {}) =>
  saved(store, id, {
    research: {
      ...newResearch(),
      phase: "ended",
      plan: PLAN,
      startedAt: until(-10),
      endedAt: until(-2),
      usedAtStart: { percent: 20, minutes: 300 },
      ...research,
    },
    ...more,
  });
const LATER: PlanNow = { percent: 29, plan: "team", minutes: 300 };
const NOTED = { percent: 9, plan: "team", minutes: 300 };

it("says what the plan is at, who else is on it and what the user's own researches took", async () => {
  const { store, desk, use } = setup(script());
  const week = { percent: 12, resetsAt: until(6000) };
  use.mockResolvedValue({ percent: 40, plan: "team", minutes: 300, week });
  saved(store, "asking", { status: "running" });
  saved(store, "one", { status: "running" });
  // From before Claude, with no AI named: it ran on Codex.
  saved(store, "two", { status: "running", provider: "codex", auth: "account" });
  saved(store, "claude", { status: "running", provider: "claude" });
  saved(store, "key", { status: "running", auth: "key" });
  saved(store, "idle");
  for (const [id, percent, more] of [
    ["mine", 6, {}],
    ["mine too", 11, {}],
    ["on claude", 80, { provider: "claude" }],
    ["on the key", 90, { auth: "key" }],
  ] as const)
    over(store, id, { took: { percent, plan: "team", minutes: 300 } }, more);
  expect(await desk.use("asking")).toEqual({
    percent: 40,
    plan: "team",
    minutes: 300,
    week,
    others: 2,
    takes: { quick: { low: 6, high: 11, own: true } },
  });
});

it("reads the plan of the AI the task is changing to, and none on the course key", async () => {
  const { store, desk, use } = setup(script());
  saved(store, "moving", { next: { provider: "claude", model: "m", effort: "medium", choice: "custom" } });
  saved(store, "working", { status: "running", provider: "claude" });
  expect(await desk.use("moving")).toEqual({ percent: 20, others: 1, takes: {} });
  expect(use).toHaveBeenCalledExactlyOnceWith("claude");
  saved(store, "key", { auth: "key" });
  saved(store, "to the key", {
    next: { provider: "codex", auth: "key", model: "m", effort: "medium", choice: "custom" },
  });
  expect(await desk.use("key")).toBeNull();
  expect(await desk.use("to the key")).toBeNull();
  expect(await desk.use("no such task")).toBeNull();
  expect(use).toHaveBeenCalledTimes(1);
});

it("notes what a research took once it ends, and estimates the next one from it", async () => {
  const { desk, use, state, get, settled, planned } = setup(script());
  use.mockResolvedValueOnce({ ...LATER, percent: 20 });
  use.mockResolvedValue(LATER);
  const id = await planned();
  await desk.start(id, PLAN);
  await settled(id);
  // What other tasks used after the start's reading isn't the research's, so its time counts too.
  expect(get(id).research?.usedAtStart?.at).toBeDefined();
  // Within the minute a reading is good for, but that one is from before the end.
  state.now = new Date();
  desk.tick();
  await vi.waitFor(() => expect(get(id).research?.took).toEqual(NOTED));
  expect(use).toHaveBeenCalledTimes(2);
  const next = await planned("Trucks");
  expect((await desk.use(next))?.takes).toEqual({ quick: { low: 9, high: 9, own: true } });
});

it.each([
  ["is still working", { status: "running", createdAt: until(-5), updatedAt: until(-1) }],
  ["worked and finished meanwhile", { createdAt: until(-60), updatedAt: until(-5) }],
  ["started after its end, before the plan was read", { createdAt: until(-1), updatedAt: until(-1) }],
] as const)("notes nothing when another task on the same plan %s", async (_how, more) => {
  const { store, desk, use, get } = setup(script());
  use.mockResolvedValue(LATER);
  over(store, "research");
  saved(store, "beside", more);
  desk.tick();
  await vi.waitFor(() => expect(get("research").research?.took).toBeNull());
});

it("notes nothing when another task finished between the first reading and the start", async () => {
  const { store, desk, use, get } = setup(script());
  use.mockResolvedValue(LATER);
  over(store, "research", { usedAtStart: { percent: 20, minutes: 300, at: until(-14) } });
  saved(store, "beside", { createdAt: until(-60), updatedAt: until(-13) });
  desk.tick();
  await vi.waitFor(() => expect(get("research").research?.took).toBeNull());
});

it("counts as beside only a task that used the same plan while the research ran", async () => {
  const { store, desk, use, get } = setup(script());
  use.mockResolvedValue(LATER);
  over(store, "research");
  saved(store, "claude", { status: "running", provider: "claude" });
  saved(store, "key", { status: "running", auth: "key" });
  saved(store, "before", { createdAt: until(-60), updatedAt: until(-30) });
  saved(store, "draft", { status: "draft", createdAt: until(-5), updatedAt: until(-5) });
  desk.tick();
  await vi.waitFor(() => expect(get("research").research?.took).toEqual(NOTED));
});

it.each([
  ["the limit was reset in between", { ...LATER, percent: 5 }],
  ["the plan now shows another limit", { ...LATER, minutes: 10_080 }],
  ["the plan can't be read", null],
])("notes nothing when %s", async (_why, now) => {
  const { store, desk, use, get } = setup(script());
  use.mockResolvedValue(now);
  over(store, "research");
  desk.tick();
  await vi.waitFor(() => expect(get("research").research?.took).toBeNull());
  expect(use).toHaveBeenCalledOnce();
});

it("notes nothing, and says why in the log, when reading the plan fails", async () => {
  const { store, desk, use, log, get } = setup(script());
  use.mockRejectedValue(new Error("no answer"));
  over(store, "research");
  desk.tick();
  await vi.waitFor(() => expect(get("research").research?.took).toBeNull());
  expect(log).toHaveBeenCalledWith("Couldn't read how much of the plan is used", expect.any(Error));
});

it("doesn't read the plan for a research that ended too long ago, or whose start wasn't read", async () => {
  const { store, desk, use, get } = setup(script());
  use.mockResolvedValue(LATER);
  over(store, "old", { startedAt: until(-20), endedAt: until(-6) });
  over(store, "unread at start", { usedAtStart: undefined });
  desk.tick();
  await vi.waitFor(() => {
    expect(get("old").research?.took).toBeNull();
    expect(get("unread at start").research?.took).toBeNull();
  });
  expect(use).not.toHaveBeenCalled();
});
