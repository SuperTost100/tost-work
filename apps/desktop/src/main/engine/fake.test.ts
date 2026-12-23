/** @vitest-environment node */
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { EngineEvent, Skill, Task } from "../../shared/model";
import { withMarkers } from "../../shared/skillFromTask";
import { SkillWriter } from "../skillWriter";
import { FakeEngine, type FakeScript } from "./fake";

const script: FakeScript = {
  steps: ["Write"],
  files: [{ path: "Proposta.docx", kind: "add", afterStep: 0 }],
  review: { asked: [], decided: [], checkYourself: [] },
  summary: "Done.",
};

async function folders() {
  const samples = await mkdtemp(join(tmpdir(), "tw-fake-samples-"));
  const work = await mkdtemp(join(tmpdir(), "tw-fake-work-"));
  await writeFile(join(samples, "Proposta.docx"), "sample");
  return { samples, work };
}

/** Runs the fake to the end, refusing every approval it asks for. */
const run = async (engine: FakeEngine, work: string, controller = new AbortController()) => {
  const events: EngineEvent[] = [];
  const task = { id: "t", brief: "Write", messages: [], files: [], attachments: [] } as unknown as Task;
  for await (const e of engine.run({ task, project: null, workdir: work, followUp: null, signal: controller.signal })) {
    events.push(e);
    if (e.type === "approval") engine.decide(task.id, e.approval.id, "refuse");
  }
  return events;
};

describe("FakeEngine samples", () => {
  it("asks before replacing a file already in the folder, and keeps it when refused", async () => {
    const { samples, work } = await folders();
    await writeFile(join(work, "Proposta.docx"), "the user's own");
    const events = await run(new FakeEngine(script, 0, samples), work);
    expect(events.some((e) => e.type === "approval")).toBe(true);
    expect(await readFile(join(work, "Proposta.docx"), "utf8")).toBe("the user's own");
    expect(await readFile(join(work, "Proposta (2).docx"), "utf8")).toBe("sample");
    expect(events).toContainEqual({
      type: "file",
      change: { path: join(work, "Proposta (2).docx"), kind: "add", role: "made" },
    });
  });

  it("writes nothing once stopped during a step", async () => {
    const { samples, work } = await folders();
    const controller = new AbortController();
    const engine = new FakeEngine(script, 50, samples);
    const events: EngineEvent[] = [];
    const task = { id: "t", brief: "Write", messages: [], files: [], attachments: [] } as unknown as Task;
    for await (const e of engine.run({
      task,
      project: null,
      workdir: work,
      followUp: null,
      signal: controller.signal,
    })) {
      events.push(e);
      if (e.type === "plan") controller.abort();
    }
    expect(events.at(-1)).toEqual({ type: "stopped" });
    expect(await readdir(work)).toEqual([]);
  });

  it("doesn't hang when Stop lands just before it asks for an approval", async () => {
    const { samples, work } = await folders();
    await writeFile(join(work, "old.txt"), "x");
    const remove: FakeScript = { steps: ["Tidy"], files: [], remove: { path: "old.txt", afterStep: 0 }, summary: "" };
    const controller = new AbortController();
    const engine = new FakeEngine(remove, 50, samples);
    const events: EngineEvent[] = [];
    const task = { id: "t", brief: "Write", messages: [], files: [], attachments: [] } as unknown as Task;
    for await (const e of engine.run({
      task,
      project: null,
      workdir: work,
      followUp: null,
      signal: controller.signal,
    })) {
      events.push(e);
      if (e.type === "plan") controller.abort();
    }
    expect(events.at(-1)).toEqual({ type: "stopped" });
  });
});

describe("FakeEngine debug log", () => {
  it("writes a run line, a call per activity line with the same id, thinking and token use", async () => {
    const { work } = await folders();
    const lines: Record<string, unknown>[] = [];
    const logged: FakeScript = {
      steps: ["Read"],
      files: [],
      activity: [[{ kind: "read", target: "note.txt" }, { kind: "command" }]],
      summary: "Done.",
    };
    const engine = new FakeEngine(logged, 0, undefined, () => ({ write: (line) => lines.push(line) }));
    const events = await run(engine, work);
    const ids = events.flatMap((e) => (e.type === "activity" && e.id ? [e.id] : []));
    expect(ids).toHaveLength(2);
    expect(lines.map((l) => l.type)).toEqual([
      "run",
      "session",
      "reasoning.delta",
      "tool.start",
      "tool.end",
      "tool.start",
      "tool.end",
      "usage",
      "reasoning.delta",
    ]);
    expect(lines.filter((l) => l.type === "tool.start").map((l) => l.id)).toEqual(ids);
  });
});

describe("the fake engine's skill from a task", () => {
  it.each(["en", "it"] as const)(
    "answers as a real AI would, so the app can be tried with it (%s)",
    async (language) => {
      const engine = new FakeEngine(undefined, 0);
      const writer = new SkillWriter(
        engine,
        () => language,
        () => "expert",
      );
      const at = "2026-12-20T14:30:00Z";
      const task = {
        messages: [
          { from: "user", text: "Scrivi una proposta per Ferraris Trasporti", at },
          { from: "user", text: "round", at, answers: [{ question: "Chi paga?", answer: "Il cliente" }] },
          { from: "user", text: "Tre opzioni", at },
        ],
        attachments: ["/p/appunti.docx"],
        files: [],
        review: null,
      } as unknown as Task;
      const title = language === "it" ? "Proposte commerciali" : "Sales proposals";
      const steps =
        language === "it" ? "1. Leggi gli appunti.\n\n- Prezzi senza IVA." : "1. Read the notes.\n\n- No VAT.";
      const skill = { id: "proposals", title, description: "Proposte.", steps } as Skill;
      const made = await writer.fromTask("r1", { task, keep: "", skills: async () => [skill] }, () => {});
      expect(made).toMatchObject({ similar: "proposals", stillIn: [] });
      expect(made?.marks.map((m) => m.source)).toEqual(["m1", "m2"]);
      expect(made?.leftOut).toHaveLength(2);
      if (!made) return;
      const draft = { ...made, steps: withMarkers(made.steps, made.marks) };
      const update = await writer.update("r2", { task, skill, draft, ids: ["m1", "m2"] }, () => {});
      expect(update?.marks.map((m) => m.source)).toEqual(["m1", "m2"]);
      expect(update?.steps).toMatch(/^1\. .+\n2\. .+\n\n- .+\n- .+$/);
    },
  );
});
