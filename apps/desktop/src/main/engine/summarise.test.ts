/** @vitest-environment node */
import type { FunnelEvent, RunRequest } from "cli-funnel";
import { describe, expect, it, vi } from "vitest";
import type { EngineEvent, Message, Task } from "../../shared/model";
import { UserError } from "../userError";
import { AgentEngine, type AgentFunnel } from "./agent";
import { RECORD_MAX, shortenedPrompt } from "./handover";
import { withFiles } from "./runner";

const said = (text: string, over: Partial<Message> = {}): Message => ({ from: "user", text, at: "", ...over });
const answer = (text: string): Message => ({ from: "agent", text, at: "" });

const task = (over: Partial<Task> = {}): Task =>
  ({
    id: "t1",
    projectId: "p1",
    title: "Contracts",
    brief: "Check the contracts",
    attachments: [],
    workdir: "/w",
    provider: "claude",
    model: "claude-opus-5-6",
    effort: "high",
    status: "running",
    steps: [],
    files: [],
    messages: [said("Check the contracts")],
    question: null,
    approval: null,
    review: null,
    error: null,
    createdAt: "",
    updatedAt: "",
    ...over,
  }) as Task;

/** An engine on a stand-in for cli-funnel, which gives these events and then ends, or fails with `error`. */
function setup(events: FunnelEvent[], error?: Error, online = true) {
  const inputs: RunRequest[] = [];
  const funnel = {
    models: async () => [{ id: "claude-opus-5-6", efforts: [{ id: "high" }], defaultEffort: "high" }],
    stream: (input: RunRequest) => {
      inputs.push(input);
      const result = error
        ? Promise.reject(error)
        : Promise.resolve({ text: "Done.", toolCalls: [], deniedActions: [], finishReason: "stop" });
      result.catch(() => {});
      return {
        result,
        async *[Symbol.asyncIterator]() {
          yield* events;
        },
      };
    },
  } as unknown as AgentFunnel;
  const codexHook = vi.fn(async () => {});
  const claudeFolder = vi.fn(async () => {});
  const engine = new AgentEngine(funnel, () => "en", { codexHook, claudeFolder, online: () => online });
  engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
  const run = async (t: Task, followUp: string | null = null) => {
    const seen: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({ task: t, project: null, workdir: "/w", followUp, signal })) seen.push(e);
    return seen;
  };
  const summarise = async (t: Task, signal = new AbortController().signal) => {
    const told: EngineEvent[] = [];
    const outcome = await engine.summarise(t, signal, (e) => told.push(e));
    return { outcome, told };
  };
  return { inputs, run, summarise, codexHook, claudeFolder };
}

const coded = (code: string, message = code) => Object.assign(new Error(message), { code });
const done: FunnelEvent = {
  type: "compaction",
  status: "done",
  trigger: "auto",
  tokensBefore: 180_000,
  tokensAfter: 9_000,
};
const session: FunnelEvent = { type: "session", sessionId: "s1" };
const started: FunnelEvent = { type: "compaction", status: "started", trigger: "auto" };
const of = (events: EngineEvent[], type: EngineEvent["type"]) => events.filter((e) => e.type === type);

describe("a run whose conversation gets long", () => {
  it("says how long it is, and each time it was summarised", async () => {
    const context: FunnelEvent = { type: "context", usedTokens: 180_000, windowTokens: 200_000 };
    const seen = await setup([session, context, started, done, started, done]).run(task());
    expect(of(seen, "context")).toEqual([
      { type: "context", used: 180_000, window: 200_000, model: "claude-opus-5-6" },
    ]);
    expect(of(seen, "summary")).toHaveLength(2);
    expect(of(seen, "summary")[0]).toEqual({
      type: "summary",
      summary: { trigger: "auto", provider: "claude", before: 180_000, after: 9_000, words: "all" },
    });
  });

  it("says nothing of a summary that failed or was cut short", async () => {
    const failed: FunnelEvent = { type: "compaction", status: "failed", trigger: "auto", reason: "too_few_groups" };
    const seen = await setup([session, started, failed, started]).run(task());
    expect(of(seen, "summary")).toEqual([]);
    expect(seen.at(-1)).toEqual({ type: "done" });
  });

  it("says in the user's language that it's too long, and keeps the program's own words apart", async () => {
    const raw = "Prompt is too long";
    const seen = await setup([session], coded("context-full", raw)).run(task());
    expect(seen.at(-1)).toEqual({
      type: "failed",
      error: "The conversation became too long and could not be summarised, so the AI stopped.",
      contextFull: { said: raw },
    });
    const after = await setup([session, done], coded("context-full", raw)).run(task());
    expect(after.at(-1)).toMatchObject({
      error: "The conversation became too long even after summarising, so the AI stopped.",
    });
  });

  it("promises only the latest messages when they're too long to keep whole", async () => {
    const long = (n: number) => [said("Check"), said("x".repeat(n), { followUp: true })];
    const words = async (over: Partial<Task>) =>
      of(await setup([session, done]).run(task(over), "Go on"), "summary").map(
        (e) => e.type === "summary" && e.summary.words,
      );
    expect(await words({ messages: long(RECORD_MAX) })).toEqual(["some"]);
    expect(await words({ messages: long(40_000) })).toEqual(["all"]);
    // Codex keeps up to 20,000 tokens of them.
    expect(await words({ provider: "codex", messages: long(40_000) })).toEqual(["some"]);
    expect(await words({ provider: "codex", messages: long(10_000) })).toEqual(["all"]);
  });
});

describe("the user's own words after Claude's summary", () => {
  const messages = [
    said("Check the contracts"),
    answer("Which year?"),
    said("Only 2027, never 2026", { followUp: true }),
    answer("Done, 96 deadlines."),
    said("Add the notice periods", { followUp: true }),
  ];
  const due = task({ sessionId: "s1", wordsDue: true, messages });

  it("go in front of the next message, whole, without the answers and without the new message twice", async () => {
    const { run, inputs } = setup([session]);
    const seen = await run(due, "Add the notice periods");
    const prompt = String(inputs[0]?.prompt);
    expect(prompt).toContain("[User]\nCheck the contracts\n\n[User]\nOnly 2027, never 2026\n[end of said before");
    expect(prompt).not.toContain("96 deadlines");
    expect(prompt.match(/Add the notice periods/g)).toHaveLength(1);
    expect(prompt.endsWith("Add the notice periods")).toBe(true);
    expect(of(seen, "wordsTold")).toHaveLength(1);
    // Nothing of it reaches the conversation the user reads.
    expect(JSON.stringify(seen)).not.toContain("never 2026");
  });

  it("aren't repeated when they aren't due", async () => {
    const { run, inputs } = setup([session]);
    const seen = await run(task({ sessionId: "s1", messages }), "Add the notice periods");
    expect(String(inputs[0]?.prompt)).not.toContain("never 2026");
    expect(of(seen, "wordsTold")).toEqual([]);
  });

  it("stay due when another summary came before the conversation went on", async () => {
    const seen = await setup([started, done, session]).run(due, "Add the notice periods");
    expect(of(seen, "summary")).toHaveLength(1);
    expect(of(seen, "wordsTold")).toEqual([]);
  });

  it("stay due when the conversation never opened", async () => {
    expect(of(await setup([], coded("cli-failed")).run(due, "Add"), "wordsTold")).toEqual([]);
  });

  it("come once when the last message is sent again after a conversation that got too long", async () => {
    const { run, inputs } = setup([session]);
    const last = said("Read this", { followUp: true, attachments: ["/w/a.pdf"] });
    const full = task({ sessionId: "s1", wordsDue: true, messages: [...messages, last] });
    await run(full, shortenedPrompt(full));
    const prompt = String(inputs[0]?.prompt);
    expect(prompt.match(/Read this/g)).toHaveLength(1);
    expect(prompt).toContain(withFiles("Read this", ["/w/a.pdf"]));
    expect(prompt).toContain("Only 2027, never 2026");
  });

  it("come once also when that message names a skill", async () => {
    const { run, inputs } = setup([session]);
    const last = said("Read [Brand voice](<skill:brand>) again", { followUp: true });
    const full = task({ sessionId: "s1", wordsDue: true, messages: [...messages, last] });
    await run(full, shortenedPrompt(full));
    expect(String(inputs[0]?.prompt).match(/Read .*Brand voice/g)).toHaveLength(1);
  });
});

describe("a summary the user asks for", () => {
  const idle = task({ status: "done", sessionId: "s1" });

  it("runs in the task's conversation without a prompt, at no access", async () => {
    const { summarise, inputs, claudeFolder } = setup([
      session,
      { ...started, trigger: "manual" },
      { ...done, trigger: "manual" },
    ]);
    const { outcome, told } = await summarise(idle);
    expect(outcome).toBe("done");
    expect(told).toMatchObject([{ type: "summary", summary: { trigger: "manual", before: 180_000 } }]);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toMatchObject({
      sessionId: "s1",
      compact: true,
      selection: { provider: "claude", access: "none", cwd: "/w" },
    });
    expect(inputs[0]?.prompt).toBeUndefined();
    expect(inputs[0]?.mcpServers).toBeUndefined();
    expect(claudeFolder).toHaveBeenCalledWith("/w");
  });

  it("checks Codex's hook first, as a run does", async () => {
    const { summarise, codexHook } = setup([done]);
    await summarise({ ...idle, provider: "codex" });
    expect(codexHook).toHaveBeenCalledWith("/w");
  });

  it("says there's nothing to shorten, whichever way Claude puts it", async () => {
    for (const said of ["Error: No messages to compact", "Not enough messages to compact."])
      expect((await setup([], coded("cli-failed", said)).summarise(idle)).outcome).toBe("nothing");
    const failed: FunnelEvent = { type: "compaction", status: "failed", trigger: "manual", reason: "too_few_groups" };
    expect((await setup([failed], coded("cli-failed", "x")).summarise(idle)).outcome).toBe("nothing");
  });

  it("gives every failure words of the app's, never the program's", async () => {
    const failure = (error: Error, online = true) =>
      setup([], error, online)
        .summarise(idle)
        .catch((err: unknown) => err);
    expect(await failure(coded("cli-failed", "Codex did not shorten the conversation."))).toEqual(
      new UserError("error.summaryFailed"),
    );
    expect(await failure(coded("context-full", "Prompt is too long"))).toEqual(new UserError("error.summaryFull"));
    expect(String(await failure(coded("cli-failed"), false))).toMatch(/internet/i);
  });

  it("says the plan is at its limit, and when it resets, from what the program reported", async () => {
    const limit: FunnelEvent = {
      type: "limit",
      kind: "quota",
      detail: "Five hours used up",
      resetAt: "2026-12-23T18:40:00.000Z",
    };
    const failed = setup([limit], coded("429", "Request rejected")).summarise(idle);
    await expect(failed).rejects.toThrow(/limit/i);
    await expect(failed).rejects.not.toEqual(new UserError("error.summaryFailed"));
  });

  it("stops when asked, and starts nothing when it was stopped before", async () => {
    const { summarise, inputs } = setup([done]);
    expect((await summarise(idle, AbortSignal.abort())).outcome).toBe("stopped");
    expect(inputs).toEqual([]);
  });
});

describe("a task that carries on from another one", () => {
  const continues = { task: "t0", title: "Contracts", record: "[User]\nOnly 2027", made: ["/w/list.xlsx"] };
  it("starts with that one's record and files, and only the first time", async () => {
    const { run, inputs } = setup([session]);
    await run(task({ continues }));
    await run(task({ continues, sessionId: "s1" }), "Go on");
    const [first, next] = inputs.map((i) => String(i.prompt));
    expect(first).toMatch(/\[record [0-9a-f-]{36}\]\n\[User\]\nOnly 2027\n\[end of record/);
    expect(first).toContain("- /w/list.xlsx");
    expect(first).toContain("What to act on now:\n\nCheck the contracts");
    expect(next).not.toContain("Only 2027");
  });
});
