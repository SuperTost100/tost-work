import { setTimeout as wait } from "node:timers/promises";
import type { Funnel, FunnelEvent } from "cli-funnel";

type RunStream = ReturnType<Funnel["stream"]>;

/**
 * Codex's program ended before it took the message. It was seen once when a task started in the second another one
 * ended: the new program couldn't open the database the two share.
 */
const NEVER_STARTED = /app-server exited early/i;

/**
 * A run of the AI, started once more when its program ended before the conversation began: until then it has read and
 * written nothing, so nothing is done twice. `result` belongs to the run that was read last, so ask for it after the
 * events.
 */
export function startAgain(open: () => RunStream, signal: AbortSignal | undefined, pause = 1000): RunStream {
  let run = open();
  return {
    get result() {
      return run.result;
    },
    async *[Symbol.asyncIterator](): AsyncGenerator<FunnelEvent> {
      let begun = false;
      try {
        for await (const event of run) {
          if (event.type === "session") begun = true;
          yield event;
        }
        await run.result;
        return;
      } catch (err) {
        if (begun || signal?.aborted || !NEVER_STARTED.test(err instanceof Error ? err.message : String(err)))
          throw err;
        // Stop ends the wait too. Given a signal that's already aborted, cli-funnel would still start the program.
        await wait(pause, undefined, { signal }).catch(() => {});
        if (signal?.aborted) throw err;
      }
      run = open();
      yield* run;
    },
  };
}
