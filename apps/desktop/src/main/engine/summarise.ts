import type { Funnel, FunnelEvent, RunRequest } from "cli-funnel";
import type { AgentProvider, EngineEvent, Task } from "../../shared/model";
import type { SummaryOutcome } from "../../shared/summaries";
import type { TaskLog } from "../debugLog";
import { UserError } from "../userError";
import { ownWordsFit, RECORD_MAX } from "./handover";
import { startAgain } from "./startAgain";

/**
 * How much of what it was sent Codex keeps next to its summary, in characters: the newest messages, up to 20,000
 * tokens. Tost Work's notes go with the user's messages and count too, so this leaves them more than half of it.
 */
const CODEX_KEEPS = 30_000;

/**
 * Whether the user's messages all stay word for word through a summary. Codex keeps the newest ones by itself. After
 * one of Claude Code's, Tost Work repeats them (`ownWords`).
 */
function wordsKept(task: Task): "all" | "some" {
  if (task.provider === "claude") return ownWordsFit(task) ? "all" : "some";
  const said = task.messages.filter((m) => m.from === "user").reduce((sum, m) => sum + m.text.length, 0);
  // What another conversation left went in one message with the user's, and is as long as all Codex keeps.
  const record = task.takeovers || task.continues || task.moved ? RECORD_MAX : 0;
  return said + record <= CODEX_KEEPS ? "all" : "some";
}

/** What a run says about the length of its conversation, for the task. */
export class ConversationLength {
  /** Whether the conversation was shortened during the run. */
  summarised = false;

  constructor(private task: Task) {}

  /**
   * The event for the task, if there's one. A summary that starts and never ends, as when Stop comes, changed nothing,
   * and neither did one that failed: Claude Code tries one, finds nothing worth cutting and goes on.
   */
  heard(event: FunnelEvent): EngineEvent[] {
    if (event.type === "context") {
      const { usedTokens: used, windowTokens: window } = event;
      return [{ type: "context", used, model: this.task.model, ...(window ? { window } : {}) }];
    }
    if (event.type !== "compaction" || event.status !== "done") return [];
    this.summarised = true;
    const { trigger, tokensBefore: before, tokensAfter: after } = event;
    return [
      {
        type: "summary",
        summary: {
          trigger,
          provider: this.task.provider ?? "codex",
          words: wordsKept(this.task),
          ...(before ? { before } : {}),
          ...(after ? { after } : {}),
        },
      },
    ];
  }
}

/** What the AI's program said, when a run ended because its conversation is too long and can't be shortened. */
export function contextFull(err: unknown): { said: string } | null {
  if ((err as { code?: unknown } | null)?.code !== "context-full") return null;
  return { said: err instanceof Error ? err.message : String(err) };
}

/** Claude Code's words, with no error of its own, when a conversation is still too short for a summary. */
const NOTHING = /\b(no|not enough) messages to compact\b/i;
/** Its reason when it tried, and the messages it has to keep are all there are. */
const NOTHING_REASON = "too_few_groups";

/** What `summarise` needs of the engine. */
export interface SummariseWith {
  funnel: Pick<Funnel, "stream">;
  provider: AgentProvider;
  effort: string;
  apiKey?: string;
  /** The AI's program can leave out what the folder carries for it. */
  ignore: boolean;
  log: TaskLog;
  /**
   * Why it failed, in the user's words, when it's a reason with words of its own: no connection, a limit, a sign-in.
   * `limits` and `resetAt` are what the AI's program reported of the plan's limits meanwhile.
   */
  known: (err: unknown, limits: Set<string>, resetAt: string | undefined) => Promise<string | null>;
}

/**
 * Has the AI summarise the task's conversation now, because the user asked. It runs at access "none": it writes the
 * summary, and can't run a command or touch a file. `tell` gets what changes on the task.
 */
export async function summarise(
  task: Task,
  signal: AbortSignal,
  tell: (event: EngineEvent) => void,
  { funnel, provider, effort, apiKey, ignore, log, known }: SummariseWith,
): Promise<SummaryOutcome> {
  const { sessionId, workdir: cwd, model } = task;
  log.write({ type: "run", provider, model, effort, access: "none", cwd, sessionId, compact: true });
  const request: RunRequest = {
    selection: { provider, model, effort, cwd, access: "none" },
    sessionId,
    compact: true,
    signal,
    ...(apiKey ? { apiKey } : {}),
    ...(ignore ? { folderConfig: "ignore" as const } : {}),
  };
  const talk = new ConversationLength(task);
  let reason: string | undefined;
  const limits = new Set<string>();
  let resetAt: string | undefined;
  try {
    const stream = startAgain(() => funnel.stream(request), signal);
    for await (const event of stream) {
      log.write(event);
      if (event.type === "compaction" && event.status === "failed") reason = event.reason;
      if (event.type === "limit") {
        limits.add(event.detail.trim());
        if (event.resetAt) resetAt = event.resetAt;
        else if (event.retryAfterMs !== undefined) resetAt = new Date(Date.now() + event.retryAfterMs).toISOString();
      }
      for (const heard of talk.heard(event)) tell(heard);
    }
    await stream.result;
  } catch (err) {
    log.write({ type: "run.failed", message: err instanceof Error ? err.message : String(err) });
    // Whatever came after the summary, the conversation is shorter.
    if (talk.summarised) return "done";
    if (signal.aborted) return "stopped";
    if (contextFull(err)) throw new UserError("error.summaryFull");
    if (reason === NOTHING_REASON || (err instanceof Error && NOTHING.test(err.message))) return "nothing";
    const said = await known(err, limits, resetAt);
    if (said !== null) throw new Error(said);
    throw new UserError("error.summaryFailed");
  }
  return talk.summarised ? "done" : signal.aborted ? "stopped" : "nothing";
}
