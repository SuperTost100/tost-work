/** @vitest-environment node */
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import type { Skill, Task } from "../shared/model";
import { SAMPLE_CHOICES } from "../shared/modelChoice";
import type { WritingProgress } from "../shared/skillAi";
import type { OnceAnswer, OnceRequest } from "./engine/engine";
import { SkillWriter, taskPick, writerPrompt, writerSystem } from "./skillWriter";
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

const at = "2026-12-20T14:30:00Z";
const TASK = {
  title: "Proposta per Ferraris Trasporti",
  provider: "claude",
  messages: [
    { from: "user", text: "Prepara la proposta per Ferraris Trasporti.", at },
    { from: "agent", text: "Fatto: proposta-ferraris.docx.", at },
    { from: "user", text: "Metti tre opzioni.", at },
  ],
  attachments: ["/u/appunti-chiamata-ferraris.docx"],
  files: [],
  review: null,
  skillsUsed: ["proposte-commerciali"],
} as unknown as Task;
const SALES = {
  id: "proposte-commerciali",
  title: "Proposte commerciali",
  description: "Quando l'utente chiede una proposta.",
  steps: "- Scrivi un solo prezzo.\n- Senza IVA.",
} as Skill;
const answer = (steps: string, over = {}) =>
  JSON.stringify({
    name: "Proposte",
    when: "Quando l'utente chiede una proposta.",
    steps,
    similar: "s1",
    leftOut: [{ what: "il nome del cliente", values: ["Ferraris Trasporti"] }],
    decided: ["la validità"],
    ...over,
  });

describe("a skill from a task", () => {
  /** An engine that gives these answers in turn. */
  const answering = (answers: (string | Error)[]) => {
    const asked: OnceRequest[] = [];
    const engine = {
      answerOnce: async (request: OnceRequest): Promise<OnceAnswer | null> => {
        asked.push(request);
        request.onStart?.("claude");
        const text = answers[asked.length - 1] ?? "";
        if (text instanceof Error) throw text;
        request.onText?.(text);
        return { text, provider: "claude", model: "m", effort: "high" };
      },
    };
    const writer = new SkillWriter(
      engine,
      () => "it",
      () => "intermediate",
      undefined,
      async () => SAMPLE_CHOICES,
    );
    return { writer, asked };
  };

  it("comes with its marks, the messages behind them, what was left out and the similar skill", async () => {
    const { writer, asked } = answering([answer("- Proponi **tre opzioni**. [[m1]]\n- Senza IVA.")]);
    const progress: WritingProgress[] = [];
    const draft = await writer.fromTask("w", { task: TASK, keep: "", skills: async () => [SALES] }, (p) =>
      progress.push(p),
    );
    expect(draft).toEqual({
      provider: "claude",
      title: "Proposte",
      description: "Quando l'utente chiede una proposta.",
      steps: "- Proponi **tre opzioni**.\n- Senza IVA.",
      marks: [{ key: "proponitreopzioni", n: 0, source: "m1" }],
      sources: [{ id: "m1", message: 2, at, text: "Metti tre opzioni." }],
      decided: ["la validità"],
      leftOut: ["il nome del cliente"],
      stillIn: [],
      similar: "proposte-commerciali",
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.pick).toMatchObject({ ai: "claude" });
    expect(asked[0]?.system).toContain("Use Italian when you can't tell");
    expect(asked[0]?.system).not.toContain("<!--");
    expect(asked[0]?.prompt).toContain("[s1 · the task followed it]");
    // The window never sees the AI's ids.
    expect(JSON.stringify(progress)).not.toContain("[[");
  });

  it("asks once more when the client's name is still in it", async () => {
    const { writer, asked } = answering([
      answer("- Per Ferraris Trasporti proponi tre opzioni. [[m1]]"),
      answer("- Per il cliente proponi tre opzioni. [[m1]]", { leftOut: [], decided: [] }),
    ]);
    const progress: WritingProgress[] = [];
    const draft = await writer.fromTask("w", { task: TASK, keep: "", skills: async () => [] }, (p) => progress.push(p));
    expect(asked[1]?.prompt).toContain("> Ferraris Trasporti");
    expect(asked[1]?.prompt).toContain("tre opzioni. [[m1]]");
    expect(draft).toMatchObject({
      steps: "- Per il cliente proponi tre opzioni.",
      marks: [{ source: "m1" }],
      leftOut: ["il nome del cliente"],
      stillIn: [],
      decided: ["la validità"],
      // An id for a skill that wasn't in the list is no skill.
      similar: null,
    });
    expect(progress.at(-1)).toMatchObject({ cleaning: true, fields: { title: "Proposte" } });
  });

  it("keeps the draft and names the words when they can't be taken out", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { writer } = answering([answer("- Per Ferraris Trasporti, tre opzioni."), new Error("limit")]);
    const draft = await writer.fromTask("w", { task: TASK, keep: "", skills: async () => [] }, () => {});
    expect(draft).toMatchObject({ leftOut: [], stillIn: ["Ferraris Trasporti"] });
    expect(quiet).toHaveBeenCalledOnce();
    quiet.mockRestore();
  });

  it("ends as a stop when Stop makes the second request fail", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    let asked = 0;
    const writer = new SkillWriter(
      {
        answerOnce: async (request: OnceRequest): Promise<OnceAnswer | null> => {
          if (asked++) {
            writer.stop("w");
            throw new Error("no models");
          }
          request.onStart?.("claude");
          return { text: answer("- Per Ferraris Trasporti."), provider: "claude", model: "m", effort: "high" };
        },
      },
      () => "it",
      () => "intermediate",
    );
    expect(await writer.fromTask("w", { task: TASK, keep: "", skills: async () => [] }, () => {})).toBeNull();
    quiet.mockRestore();
  });

  it("puts what the user wants to keep first, and leaves in a name they asked for", async () => {
    const { writer, asked } = answering([answer("- Per Ferraris Trasporti, tre opzioni.")]);
    const keep = "Solo per Ferraris Trasporti";
    const draft = await writer.fromTask("w", { task: TASK, keep, skills: async () => [] }, () => {});
    expect(asked).toHaveLength(1);
    expect(asked[0]?.prompt).toContain(`What the user wants to keep, in their own words for you:\n> ${keep}`);
    expect(draft).toMatchObject({ leftOut: [], stillIn: [] });
  });

  it("adds the new lines to a skill, and names the ones they go against", async () => {
    const additions = [{ after: "L1", text: "Proponi **tre opzioni**.", message: "m1" }];
    const { writer, asked } = answering([JSON.stringify({ additions, against: ["L1", "L9"] })]);
    const update = await writer.update(
      "w",
      { skill: SALES, draft: { ...SALES, steps: "- Proponi tre opzioni. [[m1]]" }, ids: ["m1"], task: TASK },
      () => {},
    );
    expect(update).toEqual({
      provider: "claude",
      steps: "- Scrivi un solo prezzo.\n- Proponi **tre opzioni**.\n- Senza IVA.",
      marks: [{ key: "proponitreopzioni", n: 0, source: "m1" }],
      against: ["Scrivi un solo prezzo."],
    });
    expect(asked[0]?.prompt).toContain("> L1  | - Scrivi un solo prezzo.");
  });

  it("runs on the AI that did the task, and on the default one when that AI is gone", () => {
    expect(taskPick(TASK, SAMPLE_CHOICES)).toMatchObject({ ai: "claude" });
    expect(taskPick({ provider: "codex" }, SAMPLE_CHOICES)).toMatchObject({ ai: "chatgpt" });
    expect(taskPick({ provider: "codex", auth: "key" }, SAMPLE_CHOICES)).toEqual({ preset: "thorough" });
  });
});
