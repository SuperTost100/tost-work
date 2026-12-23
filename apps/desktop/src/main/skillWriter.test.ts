/** @vitest-environment node */
import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { OnceAnswer, OnceRequest } from "./engine/engine";
import { SkillWriter, writerPrompt, writerSystem } from "./skillWriter";
import { UserError } from "./userError";

const JSON_ANSWER = JSON.stringify({
  name: "Payment reminders",
  when: "An invoice is past due.",
  steps: "1. Read the invoice.",
  decided: ["a polite tone."],
});

/** An engine that answers with these pieces of text, and records what it was asked. */
function engineSaying(pieces: string[], over: Partial<OnceAnswer> = {}) {
  const asked: OnceRequest[] = [];
  const engine = {
    answerOnce: async (request: OnceRequest): Promise<OnceAnswer | null> => {
      asked.push(request);
      request.onStart?.("claude");
      for (const piece of pieces) request.onText?.(piece);
      if (request.signal.aborted) return null;
      return { text: pieces.join(""), provider: "claude", model: "claude-opus-5-5", effort: "high", ...over };
    },
  };
  return { engine, asked };
}

describe("the skill writer", () => {
  it("writes in the app's language, unless the description is in another", () => {
    expect(writerSystem("it")).toContain("Italian");
    expect(writerSystem("it")).not.toContain("{{language}}");
    // The note for whoever edits the file isn't sent.
    expect(writerSystem("en").startsWith("<!--")).toBe(false);
    expect(writerPrompt("  reminders \n")).toBe(
      "Write the skill from this description:\n\n<description>\nreminders\n</description>\n\nEvery field is in the language of the description.",
    );
  });

  it("sends progress when a field arrives, and returns the draft", async () => {
    const half = JSON_ANSWER.indexOf('"steps"');
    const { engine, asked } = engineSaying([
      JSON_ANSWER.slice(0, 10),
      JSON_ANSWER.slice(10, half),
      JSON_ANSWER.slice(half),
    ]);
    const writer = new SkillWriter(
      engine,
      () => "en",
      () => "intermediate",
    );
    const progress: unknown[] = [];
    const draft = await writer.write("w1", "reminders", undefined, (p) => progress.push(p));
    expect(draft).toEqual({
      title: "Payment reminders",
      description: "An invoice is past due.",
      steps: "1. Read the invoice.",
      decided: ["a polite tone"],
      provider: "claude",
    });
    expect(progress).toEqual([
      { ai: "Claude", fields: {} },
      { ai: "Claude", fields: { title: "Payment reminders", description: "An invoice is past due." } },
      {
        ai: "Claude",
        fields: { title: "Payment reminders", description: "An invoice is past due.", steps: "1. Read the invoice." },
      },
    ]);
    // Below Advanced it runs on Thorough whatever the window asked.
    expect(asked[0]?.pick).toEqual({ preset: "thorough" });
  });

  it("reads an answer in a code fence, and says so when the answer isn't a skill", async () => {
    const fenced = new SkillWriter(
      engineSaying(["```json\n", JSON_ANSWER, "\n```"]).engine,
      () => "en",
      () => "beginner",
    );
    expect((await fenced.write("w1", "x", undefined, () => {}))?.title).toBe("Payment reminders");

    const prose = new SkillWriter(
      engineSaying(["Sure! Here is your skill."]).engine,
      () => "en",
      () => "beginner",
    );
    const failed = prose.write("w1", "x", undefined, () => {});
    await expect(failed).rejects.toBeInstanceOf(UserError);
    await expect(failed).rejects.toMatchObject({ key: "error.skillNotWritten" });
  });

  it("stops a run, and a second write from the same window stops the first", async () => {
    let release: () => void = () => {};
    const signals: AbortSignal[] = [];
    const engine = {
      answerOnce: async (request: OnceRequest): Promise<OnceAnswer | null> => {
        signals.push(request.signal);
        await new Promise<void>((r) => (release = r));
        return request.signal.aborted ? null : { text: JSON_ANSWER, provider: "codex", model: "m", effort: "high" };
      },
    };
    const writer = new SkillWriter(
      engine,
      () => "en",
      () => "advanced",
    );
    const first = writer.write("w1", "x", { preset: "balanced" }, () => {});
    const firstRelease = release;
    const second = writer.write("w1", "x", undefined, () => {});
    expect(signals[0]?.aborted).toBe(true);
    firstRelease();
    expect(await first).toBeNull();
    writer.stop("w1");
    release();
    expect(await second).toBeNull();
  });

  it("stops when the window that asked closes, and stops listening to it when done", async () => {
    const engine = {
      answerOnce: (request: OnceRequest) =>
        new Promise<OnceAnswer | null>((resolve) => request.signal.addEventListener("abort", () => resolve(null))),
    };
    const writer = new SkillWriter(
      engine,
      () => "en",
      () => "advanced",
    );
    const page = new EventEmitter();
    const writing = writer.write("w1", "x", undefined, () => {}, page);
    page.emit("destroyed");
    expect(await writing).toBeNull();

    // A write that ends on its own leaves nothing behind on the window.
    const { engine: answering } = engineSaying([JSON_ANSWER]);
    const done = new SkillWriter(
      answering,
      () => "en",
      () => "advanced",
    );
    await done.write("w2", "x", undefined, () => {}, page);
    expect(page.listenerCount("destroyed")).toBe(0);
  });

  it("counts its AI in use while it writes, and tells when that changes", async () => {
    let release = () => {};
    const engine = {
      answerOnce: async (request: OnceRequest): Promise<OnceAnswer | null> => {
        request.onStart?.("claude");
        await new Promise<void>((r) => (release = r));
        return { text: JSON_ANSWER, provider: "claude", model: "m", effort: "high" };
      },
    };
    const heard: string[][] = [];
    const writer: SkillWriter = new SkillWriter(
      engine,
      () => "en",
      () => "advanced",
      { mayRun: () => {}, changed: () => heard.push(writer.inUse()) },
    );
    const writing = writer.write("w1", "x", undefined, () => {});
    await new Promise((r) => setTimeout(r, 0));
    expect(writer.inUse()).toEqual(["claude"]);
    release();
    await writing;
    expect(writer.inUse()).toEqual([]);
    expect(heard).toEqual([["claude"], []]);
  });

  it("doesn't start while its AI's program is being updated", async () => {
    const { engine } = engineSaying([JSON_ANSWER]);
    const heard: string[][] = [];
    const writer: SkillWriter = new SkillWriter(
      engine,
      () => "en",
      () => "advanced",
      {
        mayRun: () => {
          throw new UserError("error.cliUpdating", { cli: "Claude Code" });
        },
        changed: () => heard.push(writer.inUse()),
      },
    );
    await expect(writer.write("w1", "x", undefined, () => {})).rejects.toMatchObject({ key: "error.cliUpdating" });
    expect(writer.inUse()).toEqual([]);
    expect(heard).toEqual([]);
  });

  it("returns null, not the error, for a write stopped while it was getting ready", async () => {
    const engine = {
      // Picking the AI fails after the Stop, as a model list that can't be read does.
      answerOnce: (request: OnceRequest) =>
        new Promise<OnceAnswer | null>((_, reject) =>
          request.signal.addEventListener("abort", () => reject(new Error("no models"))),
        ),
    };
    const writer = new SkillWriter(
      engine,
      () => "en",
      () => "advanced",
    );
    const writing = writer.write("w1", "x", undefined, () => {});
    writer.stop("w1");
    expect(await writing).toBeNull();

    // A failure without a Stop still reaches the window.
    const failing = new SkillWriter(
      { answerOnce: async () => Promise.reject(new Error("no models")) },
      () => "en",
      () => "advanced",
    );
    await expect(failing.write("w2", "x", undefined, () => {})).rejects.toThrow("no models");
  });
});
