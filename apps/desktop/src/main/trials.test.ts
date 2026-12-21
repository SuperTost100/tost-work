/** @vitest-environment node */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Skill } from "../shared/model";
import type { ModelPick } from "../shared/modelChoice";
import type { Trial } from "../shared/skillAi";
import type { RunContext } from "./engine/engine";
import { FakeEngine } from "./engine/fake";
import { Trials, type TrialsDeps } from "./trials";
import { StartsHeld, UserError } from "./userError";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tost-work-trials-test-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const DRAFT = { title: "Proposals", description: "When the user asks for a proposal.", steps: "1. Use the template." };

/** A saved skill with a template, as SkillFolder lists it. */
async function savedSkill(): Promise<Skill> {
  const folder = join(dir, "skills", "proposals");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "SKILL.md"), "---\nname: proposals\n---\n\n# Proposals\n\n1. Old steps.\n");
  await writeFile(join(folder, "template.docx"), "template");
  return {
    id: "proposals",
    name: "proposals",
    title: "Proposals",
    description: "",
    steps: "1. Old steps.",
    files: ["template.docx"],
    folder,
    updatedAt: "",
  };
}

function trials(over: Partial<TrialsDeps> = {}) {
  const seen: Trial[] = [];
  const all = new Trials({
    engine: new FakeEngine(undefined, 0),
    root: join(dir, "trials"),
    language: () => "en",
    level: () => "intermediate",
    skill: async () => savedSkill(),
    mayRun: () => {},
    held: () => null,
    changed: (trial) => seen.push(trial),
    ...over,
  });
  /** The trial once it has ended, as the window last heard of it. */
  const ended = async (id: string) => {
    for (let i = 0; i < 200; i++) {
      const last = seen.filter((t) => t.id === id).at(-1);
      if (last && last.status !== "running") return last;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error("The trial didn't end");
  };
  return { all, seen, ended };
}

describe("a skill's trial", () => {
  it("runs the skill as on screen on copies, and says what the AI did and decided", async () => {
    const original = join(dir, "notes.docx");
    await writeFile(original, "the user's notes");
    const runs: RunContext[] = [];
    const engine = new FakeEngine(undefined, 0);
    const run = engine.run.bind(engine);
    engine.run = (ctx) => {
      runs.push(ctx);
      return run(ctx);
    };
    const { all, ended } = trials({ engine });
    const started = await all.start({
      skillId: "proposals",
      draft: DRAFT,
      files: [original],
      ask: "Use this skill on this file.",
    });
    expect(started).toMatchObject({ status: "running", files: ["notes.docx"], ask: "Use this skill on this file." });

    const ctx = runs[0];
    if (!ctx?.trial) throw new Error("the trial didn't start a run");
    // Its own folder, with a copy of the file, which the AI may change without a card.
    expect(ctx.workdir.startsWith(join(dir, "trials"))).toBe(true);
    const copy = join(ctx.workdir, "notes.docx");
    expect(ctx.task.attachments).toEqual([copy]);
    expect(ctx.task.own).toEqual([copy]);
    expect(ctx.task.projectId).toBeNull();
    // The skill as on screen, unsaved steps included, with the template the saved one brings.
    const skillFile = await readFile(join(ctx.trial.skill.folder, "SKILL.md"), "utf8");
    expect(skillFile).toContain("1. Use the template.");
    expect(skillFile).toContain('description: "When the user asks for a proposal."');
    expect(existsSync(join(ctx.trial.skill.folder, "template.docx"))).toBe(true);

    const done = await ended(started.id);
    expect(done.status).toBe("done");
    expect(done.answer).toContain("I wrote the proposal");
    expect(done.decided).toEqual([{ text: "The offer is valid for 30 days, because the notes don't say" }]);
    expect(done.made).toEqual([join(ctx.workdir, "Proposta.docx")]);
    expect(done.endedAt).toBeTruthy();
    // The user's file is as it was.
    expect(await readFile(original, "utf8")).toBe("the user's notes");

    // Discarding it removes the folder and everything in it.
    await all.discard(started.id);
    expect(existsSync(ctx.workdir)).toBe(false);
  });

  it("names the skill by its title in the activity, not by its folder", async () => {
    const engine = new FakeEngine(undefined, 0);
    engine.run = async function* () {
      yield { type: "activity", kind: "skill", target: "proposals" };
      yield { type: "done" };
    };
    const { all, ended } = trials({ engine });
    const started = await all.start({ skillId: "proposals", draft: DRAFT, files: [], ask: "Try it." });
    expect((await ended(started.id)).activity.map((a) => a.target)).toEqual(["Proposals"]);
  });

  it("runs on Balanced below Advanced whatever the window asks, and on the user's pick from Advanced", async () => {
    const picks: (ModelPick | undefined)[] = [];
    const engine = new FakeEngine(undefined, 0);
    const defaults = engine.defaults.bind(engine);
    engine.defaults = (pick) => {
      picks.push(pick);
      return defaults(pick);
    };
    let level: "intermediate" | "advanced" = "intermediate";
    const { all } = trials({ engine, level: () => level });
    const input = { skillId: "proposals", draft: DRAFT, files: [], ask: "Try it.", pick: { preset: "fast" } as const };
    await all.start(input);
    level = "advanced";
    await all.start(input);
    expect(picks).toEqual([{ preset: "balanced" }, { preset: "fast" }]);
  });

  it("fails with the reason in the user's words, and starts nothing while starts are held", async () => {
    const { all, ended } = trials();
    const started = await all.start({ skillId: "proposals", draft: DRAFT, files: [], ask: "Try it [fail]" });
    expect(await ended(started.id)).toMatchObject({
      status: "failed",
      error: "The fake engine fails when the request asks it to.",
    });

    const held = trials({ held: () => "error.updateRestarting" });
    await expect(held.all.start({ skillId: "proposals", draft: DRAFT, files: [], ask: "x" })).rejects.toBeInstanceOf(
      StartsHeld,
    );
  });

  it("opens and saves only the files the trial made, once it has ended", async () => {
    const engine = new FakeEngine(undefined, 0);
    let release = () => {};
    const run = engine.run.bind(engine);
    engine.run = async function* (ctx) {
      await new Promise<void>((r) => (release = r));
      await writeFile(join(ctx.workdir, "Proposta.docx"), "made");
      yield* run(ctx);
    };
    const { all, ended } = trials({ engine });
    const started = await all.start({ skillId: "proposals", draft: DRAFT, files: [], ask: "Try it." });
    expect(all.inUse()).toEqual([started.provider]);
    await expect(all.made(started.id)).rejects.toMatchObject({ key: "error.trialRunning" });
    release();
    const done = await ended(started.id);
    const [made] = done.made;
    if (!made) throw new Error("the trial made no file");
    expect(await all.file(started.id, made)).toBe(made);
    expect(await all.made(started.id)).toEqual([made]);
    await expect(all.file(started.id, join(dir, "elsewhere.docx"))).rejects.toBeInstanceOf(UserError);
    expect(all.inUse()).toEqual([]);
  });

  it("is stopped by Stop, and leaves no folder behind when the app quits", async () => {
    const { all, ended } = trials({ engine: new FakeEngine(undefined, 50) });
    const started = await all.start({ skillId: "proposals", draft: DRAFT, files: [], ask: "Try it." });
    all.stop(started.id);
    expect((await ended(started.id)).status).toBe("stopped");
    all.clearAll();
    expect(existsSync(join(dir, "trials"))).toBe(false);
  });
});
