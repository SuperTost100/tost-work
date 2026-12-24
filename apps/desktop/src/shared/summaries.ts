/**
 * Long conversations (#168): Codex and Claude Code shorten a conversation to a summary when it gets close to what
 * their model can hold. The task keeps where each summary happened, and how full its conversation is.
 */

import type { AgentProvider, EngineEvent, Task } from "./model";

/** A summary the AI wrote in place of the conversation up to there. */
export interface Summary {
  at: string;
  /** How many messages the task had, so the line shows between those and the next, as an activity line does. */
  msg: number;
  /** "auto" when the AI's program decided, "manual" when the user pressed Summarise. */
  trigger: "auto" | "manual";
  provider: AgentProvider;
  /** How long the conversation was, in tokens, instructions and tools included. */
  before?: number;
  /** How long it is after: Codex's is its own estimate of the whole, and Claude Code's counts the messages alone. */
  after?: number;
  /** What the model can hold, when it was known by then. */
  window?: number;
  /**
   * Whether the user's own messages all stay word for word. "some" when together they're too long for that: then only
   * the latest ones do, and the line promises no more.
   */
  words: "all" | "some";
}

/** How long the conversation is and how much its model can hold, in tokens. */
export interface ContextSize {
  /** Missing after a summary until the AI's next answer, when nobody has counted the shorter conversation. */
  used?: number;
  /** Missing until the AI's program names it. */
  window?: number;
  /** The model that was counted for: another one can hold more or less. */
  model: string;
}

/** How a summary the user asked for ended. "nothing": the conversation is still too short for one. */
export type SummaryOutcome = "done" | "nothing" | "stopped";

/** After this many summaries, a new task is worth suggesting. */
export const MANY_SUMMARIES = 3;

/** The AIs whose program shortens a conversation when asked: cli-funnel's `capabilities.compact`, which a test compares. */
const SUMMARISES: Record<AgentProvider, boolean> = { codex: true, claude: true };

/** Whether the user can have the conversation summarised now: it exists, and the AI isn't working or waiting for them. */
export const canSummarise = (
  task: Pick<Task, "sessionId" | "provider" | "status" | "question" | "approval" | "summarising">,
): boolean =>
  !!task.sessionId &&
  SUMMARISES[task.provider ?? "codex"] &&
  !["draft", "running", "needs-you"].includes(task.status) &&
  !task.question &&
  !task.approval &&
  !task.summarising;

/** How full the conversation is, as a whole percentage, or null while it isn't known. */
export function fullness(task: Pick<Task, "context" | "contextFull" | "model">): number | null {
  if (task.contextFull) return 100;
  const { used, window, model } = task.context ?? {};
  return used && window && model === task.model ? percent(used, window) : null;
}

export const percent = (used: number, window: number): number =>
  Math.min(100, Math.max(1, Math.round((used / window) * 100)));

/** The suggestion of a new task, once per task: from the third summary, while the AI isn't working, until it's closed. */
export const suggestsNewTask = (task: Task): boolean =>
  (task.summaries?.length ?? 0) >= MANY_SUMMARIES &&
  !task.summaryHintClosed &&
  !task.contextFull &&
  !["running", "needs-you"].includes(task.status);

/** The task after its AI counted the conversation. */
export function withContext(task: Task, { used, window, model }: Extract<EngineEvent, { type: "context" }>): Task {
  // Claude Code names the window only at the end of a turn, so the one it gave before holds until then.
  const known = window ?? (task.context?.model === model ? task.context.window : undefined);
  return { ...task, context: { used, model, ...(known ? { window: known } : {}) } };
}

/**
 * `at`, or the instant after `than` when it isn't later: a step and a summary can come in the same millisecond, and
 * their times are what tells which came first.
 */
export const laterThan = (at: string, than: string | undefined): string =>
  !than || at > than ? at : new Date(Date.parse(than) + 1).toISOString();

/** The task after its AI shortened the conversation. */
export function withSummary(
  task: Task,
  summary: Extract<EngineEvent, { type: "summary" }>["summary"],
  at: string,
): Task {
  const window = task.context?.model === task.model ? task.context.window : undefined;
  const summaries = [
    ...(task.summaries ?? []),
    {
      ...summary,
      at: laterThan(at, task.activity?.at(-1)?.at),
      msg: task.messages.length,
      ...(window ? { window } : {}),
    },
  ];
  if (summary.provider !== "claude") return { ...task, summaries };
  // Claude Code folds the user's messages into the summary, and doesn't say how long the whole conversation is now.
  const { context: _before, ...rest } = task;
  return { ...rest, summaries, wordsDue: true, ...(window ? { context: { window, model: task.model } } : {}) };
}

/** Whether something came after a summary of the conversation, or before it. Both times are ISO, so they sort as text. */
const isAfter = (at: string, summary: Summary): boolean => at > summary.at;

/** Whether a summary came between an activity line and now, so the same step again gets a line of its own under it. */
export const summarisedSince = (task: Task, at: string): boolean => (task.summaries ?? []).some((s) => !isAfter(at, s));

/**
 * The activity lines that show together, split where the conversation was summarised in between. `summary` is the one
 * that comes before the lines, and the first part has none. `nth` counts the task's summaries from 1.
 */
export function splitAtSummaries<A extends { at: string }>(
  lines: A[],
  all: Summary[],
  from: number,
  to: number,
): { summary?: Summary; nth: number; lines: A[] }[] {
  const here = all.flatMap((summary, i) => (summary.msg >= from && summary.msg <= to ? [{ summary, nth: i + 1 }] : []));
  const parts: { summary?: Summary; nth: number; lines: A[] }[] = [
    { nth: 0, lines: [] },
    ...here.map((s) => ({ ...s, lines: [] })),
  ];
  for (const line of lines) parts.findLast(({ summary }) => !summary || isAfter(line.at, summary))?.lines.push(line);
  return parts;
}
