import { createFunnel } from "cli-funnel";
import { describe, expect, it } from "vitest";
import type { AgentProvider, EngineEvent, Task } from "./model";
import { applyEvent } from "./reduce";
import { canSummarise, fullness, type Summary, splitAtSummaries, suggestsNewTask } from "./summaries";

const task = (over: Partial<Task> = {}): Task =>
  ({
    id: "t1",
    provider: "codex",
    model: "gpt-6-sol",
    status: "done",
    sessionId: "s1",
    messages: [{ from: "user", text: "Check the contracts", at: "2026-12-23T09:00:00Z" }],
    question: null,
    approval: null,
    ...over,
  }) as Task;

const summary = (over: Partial<Summary> = {}): Summary => ({
  at: "2026-12-23T10:00:00Z",
  msg: 1,
  trigger: "auto",
  provider: "codex",
  words: "all",
  ...over,
});

const summarised = (provider: AgentProvider): EngineEvent => ({
  type: "summary",
  summary: { trigger: "auto", provider, words: "all", before: 372_000, after: 41_000 },
});

describe("which AIs can summarise", () => {
  it("matches what cli-funnel says of each", () => {
    const { providers } = createFunnel();
    for (const provider of ["codex", "claude"] as const)
      expect(canSummarise(task({ provider })), provider).toBe(!!providers[provider].capabilities.compact);
  });

  it("only offers it while the AI isn't working or waiting, once it has a conversation", () => {
    expect(canSummarise(task())).toBe(true);
    expect(canSummarise(task({ status: "failed" }))).toBe(true);
    expect(canSummarise(task({ sessionId: undefined }))).toBe(false);
    expect(canSummarise(task({ summarising: true }))).toBe(false);
    for (const status of ["draft", "running", "needs-you"] as const) expect(canSummarise(task({ status }))).toBe(false);
  });
});

describe("what a task keeps of its conversation's length", () => {
  it("keeps the window Claude named, until it names it again", () => {
    let t = applyEvent(task(), { type: "context", used: 50_000, window: 200_000, model: "gpt-6-sol" }, "t");
    expect(fullness(t)).toBe(25);
    t = applyEvent(t, { type: "context", used: 100_000, model: "gpt-6-sol" }, "t");
    expect(fullness(t)).toBe(50);
  });

  it("doesn't say how full it is for a model it wasn't counted for", () => {
    const t = task({ context: { used: 50_000, window: 200_000, model: "another" } });
    expect(fullness(t)).toBeNull();
    // Nor does the window of one model pass to the next.
    expect(applyEvent(t, { type: "context", used: 9, model: "gpt-6-sol" }, "t").context).toEqual({
      used: 9,
      model: "gpt-6-sol",
    });
  });

  it("keeps where Codex summarised, with Codex's own estimate of what's left", () => {
    let t = applyEvent(task(), { type: "context", used: 41_000, window: 400_000, model: "gpt-6-sol" }, "t");
    t = applyEvent(t, summarised("codex"), "2026-12-23T10:00:00Z");
    expect(t.summaries).toEqual([summary({ before: 372_000, after: 41_000, window: 400_000 })]);
    expect(fullness(t)).toBe(10);
    // Codex keeps the user's messages by itself.
    expect(t.wordsDue).toBeUndefined();
  });

  it("forgets how full it was after Claude's summary, and owes it the user's words", () => {
    const before = task({ provider: "claude", context: { used: 180_000, window: 200_000, model: "gpt-6-sol" } });
    const t = applyEvent(before, summarised("claude"), "t");
    expect(fullness(t)).toBeNull();
    expect(t.context?.window).toBe(200_000);
    expect(t.wordsDue).toBe(true);
    expect(applyEvent(t, { type: "wordsTold" }, "t").wordsDue).toBeUndefined();
  });

  it("is full once a run ended because the conversation is too long", () => {
    const t = applyEvent(task(), { type: "failed", error: "Too long", contextFull: { said: "raw" } }, "t");
    expect(t).toMatchObject({ status: "failed", contextFull: { said: "raw" } });
    expect(fullness(t)).toBe(100);
  });

  it("gives the same step a line of its own on each side of a summary", () => {
    const read: EngineEvent = { type: "activity", kind: "read", target: "a.pdf" };
    let t = applyEvent(task(), read, "2026-12-23T09:59:00Z");
    t = applyEvent(t, summarised("codex"), "2026-12-23T10:00:00Z");
    t = applyEvent(t, read, "2026-12-23T10:01:00Z");
    expect(t.activity).toHaveLength(2);
    expect(applyEvent(t, read, "2026-12-23T10:02:00Z").activity).toHaveLength(2);
  });
});

describe("a summary in the same instant as a step", () => {
  const at = "2026-12-23T10:00:00.000Z";
  const read: EngineEvent = { type: "activity", kind: "read", target: "a.pdf" };
  it("keeps the order they came in", () => {
    let t = applyEvent(task(), read, at);
    t = applyEvent(t, summarised("codex"), at);
    t = applyEvent(t, read, at);
    // The step again, still in that instant, joins its line under the summary.
    t = applyEvent(t, read, at);
    expect(t.activity).toHaveLength(2);
    const msg = t.messages.length;
    const parts = splitAtSummaries(t.activity ?? [], t.summaries ?? [], msg, msg);
    expect(parts.map((p) => p.lines.length)).toEqual([1, 1]);
  });
});

describe("the suggestion of a new task", () => {
  const three = { summaries: [summary(), summary(), summary()] };
  it("comes after the third summary, once the AI has stopped, until the user closes it", () => {
    expect(suggestsNewTask(task({ summaries: three.summaries.slice(1) }))).toBe(false);
    expect(suggestsNewTask(task(three))).toBe(true);
    expect(suggestsNewTask(task({ ...three, status: "running" }))).toBe(false);
    expect(suggestsNewTask(task({ ...three, summaryHintClosed: true }))).toBe(false);
    // The failure already offers the same button.
    expect(suggestsNewTask(task({ ...three, status: "failed", contextFull: { said: "" } }))).toBe(false);
  });
});

describe("where the summaries show", () => {
  const line = (minute: number) => ({ at: `2026-12-23T10:0${minute}:00Z` });
  it("splits the activity where each one happened", () => {
    const all = [
      summary({ msg: 0 }),
      summary({ at: "2026-12-23T10:02:00Z" }),
      summary({ at: "2026-12-23T10:04:00Z" }),
      summary({ msg: 2, at: "2026-12-23T10:09:00Z" }),
    ];
    const parts = splitAtSummaries([line(1), line(3), line(5)], all, 1, 1);
    expect(parts.map((p) => [p.nth, p.lines.map((l) => l.at)])).toEqual([
      [0, [line(1).at]],
      [2, [line(3).at]],
      [3, [line(5).at]],
    ]);
  });

  it("shows one that came before anything the AI did", () => {
    expect(splitAtSummaries([], [summary()], 1, 1).map((p) => p.nth)).toEqual([0, 1]);
  });
});
