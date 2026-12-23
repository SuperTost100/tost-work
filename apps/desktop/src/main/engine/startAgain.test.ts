/** @vitest-environment node */
import type { Funnel, FunnelEvent } from "cli-funnel";
import { describe, expect, it } from "vitest";
import { startAgain } from "./startAgain";

type RunStream = ReturnType<Funnel["stream"]>;

const EXITED = "Codex app-server exited early. Error: failed to initialize sqlite state runtime";

/** Runs that give these events and then answer, or fail with a message, as cli-funnel's do. */
function runs(...scripts: { events?: readonly FunnelEvent[]; fails?: string }[]) {
  let opened = 0;
  const open = (): RunStream => {
    const { events = [], fails } = scripts[opened++] ?? {};
    const result = fails ? Promise.reject(new Error(fails)) : Promise.resolve({ text: "ok" });
    result.catch(() => {});
    return {
      result,
      async *[Symbol.asyncIterator]() {
        yield* events;
        if (fails) throw new Error(fails);
      },
    } as unknown as RunStream;
  };
  return { open, opened: () => opened };
}

const read = async (stream: RunStream) => {
  const seen: string[] = [];
  for await (const e of stream) seen.push(e.type);
  return { seen, text: (await stream.result).text };
};
const session = { type: "session", sessionId: "s1" } as FunnelEvent;

describe("startAgain", () => {
  it("starts the AI once more when its program ended before the conversation began", async () => {
    const { open, opened } = runs({ fails: EXITED }, { events: [session] });
    expect(await read(startAgain(open, undefined, 0))).toEqual({ seen: ["session"], text: "ok" });
    expect(opened()).toBe(2);
  });

  it("gives the reason when the second start fails too", async () => {
    const { open, opened } = runs({ fails: EXITED }, { fails: EXITED });
    await expect(read(startAgain(open, undefined, 0))).rejects.toThrow("exited early");
    expect(opened()).toBe(2);
  });

  it("doesn't start it again when the user presses Stop in the pause", async () => {
    const { open, opened } = runs({ fails: EXITED }, { events: [session] });
    const stop = new AbortController();
    const reading = read(startAgain(open, stop.signal, 60_000));
    setTimeout(() => stop.abort(), 10);
    await expect(reading).rejects.toThrow("exited early");
    expect(opened()).toBe(1);
  });

  it("never repeats a run that had begun, failed for another reason or was stopped", async () => {
    const stopped = AbortSignal.abort();
    for (const [script, signal] of [
      [{ events: [session], fails: EXITED }, undefined],
      [{ fails: "You've hit your usage limit" }, undefined],
      [{ fails: EXITED }, stopped],
    ] as const) {
      const { open, opened } = runs(script);
      await expect(read(startAgain(open, signal, 0))).rejects.toThrow();
      expect(opened()).toBe(1);
    }
  });
});
