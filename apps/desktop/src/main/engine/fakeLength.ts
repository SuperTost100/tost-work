import type { EngineEvent, Task } from "../../shared/model";
import type { SummaryOutcome } from "../../shared/summaries";

/**
 * Long conversations in the fake engine, so they can be tried without a real AI: each "[summary]" in the request
 * summarises the conversation once during the run, "[full]" ends it because the conversation is too long, and
 * "[short]" makes it too short to summarise when the user asks.
 */

const WINDOW = 400_000;

/** How long the conversation is after a turn, growing with the messages. */
const counted = (task: Task): EngineEvent => ({
  type: "context",
  used: 56_000 + 9_000 * task.messages.length,
  window: WINDOW,
  model: task.model,
});

function shortened(task: Task, trigger: "auto" | "manual"): EngineEvent[] {
  const provider = task.provider ?? "codex";
  const before = trigger === "auto" ? 372_000 : (task.context?.used ?? 65_000);
  const summary = { trigger, provider, before, words: "all" as const };
  // As the real ones do: Codex estimates the whole conversation, and Claude Code counts the messages alone.
  return provider === "codex"
    ? [
        { type: "context", used: 41_000, window: WINDOW, model: task.model },
        { type: "summary", summary: { ...summary, after: 41_000 } },
      ]
    : [{ type: "summary", summary: { ...summary, after: 9_000 } }];
}

/** What the run says about the length as step `step` of `steps` starts. */
export function fakeLength(task: Task, asked: string, step: number): EngineEvent[] {
  const times = asked.split("[summary]").length - 1;
  if (step === 0) return [counted(task)];
  // The first step has nothing to summarise yet.
  return step <= times
    ? [{ type: "context", used: 372_000, window: WINDOW, model: task.model }, ...shortened(task, "auto")]
    : [];
}

/** The run's end when the request asks for a conversation too long to go on, unless it was summarised since. */
export function fakeFull(task: Task, asked: string): EngineEvent | null {
  if (!asked.includes("[full]") || task.summaries?.at(-1)?.msg === task.messages.length) return null;
  return { type: "failed", error: FULL, contextFull: { said: FULL } };
}

const FULL = "Your input exceeds the context window of this model. Please adjust your input and try again.";

export async function fakeSummary(
  task: Task,
  signal: AbortSignal,
  tell: (event: EngineEvent) => void,
  wait: Promise<unknown>,
): Promise<SummaryOutcome> {
  await wait;
  if (signal.aborted) return "stopped";
  if (task.brief.includes("[short]")) return "nothing";
  for (const event of shortened(task, "manual")) tell(event);
  return "done";
}
