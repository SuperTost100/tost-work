/** @vitest-environment node */
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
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
    confined: () => true,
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

  it("asks once for the list of what it decided when the AI ended without it, and keeps the answer", async () => {
    const prompts: (string | null)[] = [];
    const reviews: boolean[] = [];
    const runs = (giveIt: boolean) => {
      const engine = new FakeEngine(undefined, 0);
      engine.run = async function* ({ followUp }) {
        prompts.push(followUp);
        yield { type: "session", sessionId: "s1" };
        if (followUp === null) yield { type: "message", text: "The menu" };
        else {
          yield { type: "message", text: "Done" };
          const review = { asked: [], decided: [{ text: "Tomato soup" }], checkYourself: [] };
          if (giveIt) yield { type: "review", review };
          else throw new Error("offline");
        }
        yield { type: "done" };
      };
      return trials({ engine });
    };
    for (const giveIt of [true, false]) {
      const { all, ended } = runs(giveIt);
      const { id } = await all.start({ skillId: null, draft: DRAFT, files: [], ask: "Try it." });
      const last = await ended(id);
      expect(last).toMatchObject({ status: "done", answer: "The menu", error: null });
      reviews.push(last.decided.length === 1);
      await all.discard(id);
    }
    expect(reviews).toEqual([true, false]);
    // Asked once each time, never again.
    expect(prompts).toEqual([
      null,
      expect.stringMatching(/submit_review/),
      null,
      expect.stringMatching(/submit_review/),
    ]);
  });

  it("keeps the answer and the files when it's stopped while the list is asked for, which can change nothing", async () => {
    const engine = new FakeEngine(undefined, 0);
    const listOnly: unknown[] = [];
    let asked = () => {};
    const asking = new Promise<void>((r) => (asked = r));
    engine.run = async function* ({ followUp, trial, workdir, signal }) {
      listOnly.push(trial?.listOnly);
      yield { type: "session", sessionId: "s1" };
      if (followUp === null) {
        yield { type: "file", change: { path: join(workdir, "menu.txt"), kind: "add", role: "made" } };
        yield { type: "message", text: "The menu" };
        yield { type: "done" };
        return;
      }
      asked();
      await new Promise((r) => signal.addEventListener("abort", r, { once: true }));
      yield { type: "stopped" };
    };
    const { all, ended } = trials({ engine });
    const { id } = await all.start({ skillId: null, draft: DRAFT, files: [], ask: "Try it." });
    await asking;
    all.stop(id);
    const last = await ended(id);
    expect(last).toMatchObject({ status: "done", answer: "The menu", decided: [] });
    expect(last.made).toHaveLength(1);
    expect(listOnly).toEqual([undefined, true]);
  });

  it("runs a new skill that isn't saved, with its files copied from where they were picked", async () => {
    const template = join(dir, "template.docx");
    await writeFile(template, "the template");
    const runs: RunContext[] = [];
    const engine = new FakeEngine(undefined, 0);
    const run = engine.run.bind(engine);
    engine.run = (ctx) => {
      runs.push(ctx);
      return run(ctx);
    };
    const { all, ended } = trials({
      engine,
      skill: async () => {
        throw new Error("a new skill isn't in the folder");
      },
    });
    // Named like the skill's text: it gets another name, as when the skill is saved.
    const alike = join(dir, "SKILL.md");
    await writeFile(alike, "Not the skill");
    const started = await all.start({
      skillId: null,
      skillFiles: [template, alike],
      draft: DRAFT,
      files: [],
      ask: "Try it.",
    });
    const folder = runs[0]?.trial?.skill.folder ?? "";
    expect((await readdir(folder)).filter((name) => /\.docx$|^SKILL\.md$/.test(name)).sort()).toEqual([
      "SKILL.md",
      "template.docx",
    ]);
    expect(await readdir(folder)).toHaveLength(3);
    expect(await readFile(join(folder, "SKILL.md"), "utf8")).not.toContain("Not the skill");
    expect((await ended(started.id)).status).toBe("done");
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

describe("a skill's trial, as the app quits", () => {
  it("leaves the folders of trials still ending for the next start, which deletes them", async () => {
    const engine = new FakeEngine(undefined, 0);
    let release = () => {};
    const released = new Promise<void>((r) => (release = r));
    engine.run = async function* (ctx) {
      // A run that takes a while to end once stopped, as a CLI does.
      await new Promise<void>((r) => ctx.signal.addEventListener("abort", () => r(), { once: true }));
      await released;
      yield { type: "stopped" };
    };
    const { all } = trials({ engine });
    await all.start({ skillId: "proposals", draft: DRAFT, files: [], ask: "Try it." });
    expect(all.clearAll()).toEqual([]);
    expect(existsSync(join(dir, "trials"))).toBe(true);
    release();
    // The next start, with nothing of a trial running.
    expect(trials().all.clearAll()).toEqual([]);
    expect(existsSync(join(dir, "trials"))).toBe(false);
  });
});

describe("a skill's trial, at its edges", () => {
  const input = { skillId: "proposals", draft: DRAFT, files: [], ask: "Try it." };

  it("refuses to open or save a file the trial linked to from outside its folder", async () => {
    const elsewhere = join(dir, "private.txt");
    await writeFile(elsewhere, "the user's own file");
    const engine = new FakeEngine(undefined, 0);
    engine.run = async function* (ctx) {
      const link = join(ctx.workdir, "result.txt");
      await symlink(elsewhere, link);
      yield { type: "file", change: { path: link, kind: "add", role: "made" } };
      yield { type: "done" };
    };
    const { all, ended } = trials({ engine });
    const started = await all.start(input);
    const [link] = (await ended(started.id)).made;
    if (!link) throw new Error("the trial listed no file");
    await expect(all.file(started.id, link)).rejects.toMatchObject({ key: "error.fileOutside" });
    await expect(all.made(started.id)).rejects.toMatchObject({ key: "error.fileOutside" });
  });

  it("opens and saves a file the trial made by its real path", async () => {
    const engine = new FakeEngine(undefined, 0);
    engine.run = async function* (ctx) {
      await writeFile(join(ctx.workdir, "real.txt"), "made");
      const link = join(ctx.workdir, "link.txt");
      await symlink(join(ctx.workdir, "real.txt"), link);
      yield { type: "file", change: { path: link, kind: "add", role: "made" } };
      yield { type: "done" };
    };
    const { all, ended } = trials({ engine });
    const started = await all.start(input);
    const [link] = (await ended(started.id)).made;
    if (!link) throw new Error("the trial listed no file");
    const real = join(dir, "trials", started.id, "files", "real.txt");
    expect(await all.file(started.id, link)).toBe(real);
    expect(await all.made(started.id)).toEqual([real]);
  });

  it("refuses an AI without its sandbox, saying what to do at each level", async () => {
    let ran = false;
    const engine = new FakeEngine(undefined, 0);
    engine.run = async function* () {
      ran = true;
      yield { type: "done" };
    };
    const below = trials({ engine, confined: () => false });
    await expect(below.all.start(input)).rejects.toMatchObject({ key: "error.trialUnconfined" });
    const expert = trials({ engine, confined: () => false, level: () => "expert" });
    await expect(expert.all.start(input)).rejects.toMatchObject({ key: "error.trialUnconfinedPick" });
    expect(ran).toBe(false);
    expect(below.all.inUse()).toEqual([]);
  });

  it("checks for a reset and for an update again once the files are copied, and leaves nothing when one comes", async () => {
    let ran = false;
    const engine = new FakeEngine(undefined, 0);
    engine.run = async function* () {
      ran = true;
      yield { type: "done" };
    };
    let resetting = false;
    const held = trials({
      engine,
      held: () => (resetting ? "error.resetting" : null),
      skill: async () => {
        resetting = true;
        return savedSkill();
      },
    });
    await expect(held.all.start(input)).rejects.toBeInstanceOf(StartsHeld);
    let updating = false;
    const updated = trials({
      engine,
      mayRun: () => {
        if (updating) throw new UserError("error.cliUpdating", { cli: "Codex" });
      },
      skill: async () => {
        updating = true;
        return savedSkill();
      },
    });
    await expect(updated.all.start(input)).rejects.toMatchObject({ key: "error.cliUpdating" });
    expect(ran).toBe(false);
    expect(await readdir(join(dir, "trials"))).toEqual([]);
    expect(updated.all.inUse()).toEqual([]);
  });

  it("counts its AI in use from before it starts until its run has ended, after a discard too", async () => {
    const engine = new FakeEngine(undefined, 0);
    const { provider } = await engine.defaults({ preset: "balanced" });
    let release = () => {};
    const released = new Promise<void>((r) => (release = r));
    engine.run = async function* (ctx) {
      // A run that takes a while to end once stopped, as a CLI does.
      await new Promise<void>((r) => ctx.signal.addEventListener("abort", () => r(), { once: true }));
      await released;
      yield { type: "stopped" };
    };
    let looked = () => {};
    const lookedUp = new Promise<void>((r) => (looked = r));
    let found = () => {};
    // What the account rows hear each time the use changes.
    const heard: string[][] = [];
    const { all } = trials({
      engine,
      skill: async () => {
        looked();
        await new Promise<void>((r) => (found = r));
        return savedSkill();
      },
      inUseChanged: () => heard.push(all.inUse()),
    });
    const starting = all.start(input);
    await lookedUp;
    // Still getting ready, and already in use.
    expect(all.inUse()).toEqual([provider]);
    expect(heard).toEqual([[provider]]);
    found();
    const started = await starting;
    const discarding = all.discard(started.id);
    await new Promise((r) => setTimeout(r, 10));
    expect(all.inUse()).toEqual([provider]);
    release();
    await discarding;
    expect(all.inUse()).toEqual([]);
    expect(heard).toEqual([[provider], []]);
  });

  it("tells when its AI stops being in use after a start that fails", async () => {
    const heard: string[][] = [];
    const { all } = trials({
      skill: async () => {
        throw new Error("the skill's folder is gone");
      },
      inUseChanged: () => heard.push(all.inUse()),
    });
    await expect(all.start(input)).rejects.toThrow("the skill's folder is gone");
    expect(heard.map((providers) => providers.length)).toEqual([1, 0]);
  });

  it("keeps the trials' folder to the user's own account", async () => {
    const { all } = trials();
    await all.start(input);
    if (process.platform !== "win32") expect((await stat(join(dir, "trials"))).mode & 0o777).toBe(0o700);
  });

  it("refuses to save a copy into the trials' folder", async () => {
    const { all, ended } = trials();
    const started = await all.start(input);
    await ended(started.id);
    const workdir = join(dir, "trials", started.id, "files");
    await expect(all.checkSaveFolder(workdir)).rejects.toMatchObject({ key: "error.trialSaveInside" });
    await expect(all.checkSaveFolder(join(dir, "trials"))).rejects.toMatchObject({ key: "error.trialSaveInside" });
    await expect(all.checkSaveFolder(dir)).resolves.toBeUndefined();
  });

  it("removes a trial's debug log with the trial, and every trial's log when the app starts or quits", async () => {
    const removed: string[] = [];
    let cleared = 0;
    const logs = {
      removeTask: async (id: string) => removed.push(id),
      removeTrials: async () => {
        cleared++;
        return [];
      },
    };
    const { all, ended } = trials({ logs });
    const started = await all.start(input);
    expect(started.id.startsWith("trial-")).toBe(true);
    await ended(started.id);
    await all.discard(started.id);
    expect(removed).toEqual([started.id]);
    all.clearAll();
    expect(cleared).toBe(1);
  });

  it("stops every trial for a reset of the app, and waits for each to end before removing its folder and logs", async () => {
    let cleared = 0;
    const { all } = trials({
      engine: new FakeEngine(undefined, 50),
      logs: {
        removeTask: async () => {},
        removeTrials: async () => {
          cleared++;
          return [];
        },
      },
    });
    const started = await all.start(input);
    expect(all.inUse()).toEqual([started.provider]);
    await all.reset();
    // Its run has ended: the AI is no longer in use.
    expect(all.inUse()).toEqual([]);
    expect(existsSync(join(dir, "trials"))).toBe(false);
    expect(cleared).toBe(1);
  });

  // As root a folder's mode stops nothing, so these can't be made to fail.
  const asRoot = process.platform === "win32" || process.getuid?.() === 0;

  it.skipIf(asRoot)("removes a folder a trial made read-only, when the app starts and in a reset", async () => {
    for (const clear of ["clearAll", "reset"] as const) {
      const { all } = trials();
      const locked = join(dir, "trials", "trial-old", "files", "locked");
      await mkdir(locked, { recursive: true });
      await writeFile(join(locked, "a.txt"), "made");
      await chmod(locked, 0o500);
      expect(clear === "clearAll" ? all.clearAll() : await all.reset()).toEqual([]);
      expect(existsSync(join(dir, "trials"))).toBe(false);
    }
  });

  it.skipIf(asRoot)(
    "logs and gives what it can't remove, and doesn't throw, when the app starts and in a reset",
    async () => {
      const parent = join(dir, "locked");
      const root = join(parent, "trials");
      for (const clear of ["clearAll", "reset"] as const) {
        await mkdir(join(root, "trial-old", "files"), { recursive: true });
        await writeFile(join(root, "trial-old", "files", "a.txt"), "made");
        // The trials' folder itself can't go from a folder the app can't write to.
        await chmod(parent, 0o500);
        const logged: unknown[] = [];
        const { all } = trials({ root, log: (level, message, detail) => logged.push({ level, message, detail }) });
        try {
          const left = clear === "clearAll" ? all.clearAll() : await all.reset();
          expect(left).toEqual([root]);
          expect(logged).toEqual([
            { level: "error", message: "Couldn't delete the trials' folder", detail: { left: [root] } },
          ]);
          // What could go went.
          expect(existsSync(join(root, "trial-old"))).toBe(false);
        } finally {
          await chmod(parent, 0o700);
        }
      }
    },
  );

  it("waits, in a reset, for a start that is still on its way, which then doesn't run", async () => {
    let resetting = false;
    let found = () => {};
    let looked = () => {};
    const lookedUp = new Promise<void>((r) => (looked = r));
    const { all } = trials({
      held: () => (resetting ? "error.resetting" : null),
      skill: async () => {
        looked();
        await new Promise<void>((r) => (found = r));
        return savedSkill();
      },
    });
    const starting = all.start(input);
    const refused = expect(starting).rejects.toBeInstanceOf(StartsHeld);
    await lookedUp;
    // The reset holds new starts for as long as it runs, as Reset does.
    resetting = true;
    const reset = all.reset().then(() => {
      resetting = false;
    });
    await new Promise((r) => setTimeout(r, 20));
    found();
    await reset;
    await refused;
    expect(all.inUse()).toEqual([]);
    expect(existsSync(join(dir, "trials"))).toBe(false);
  });

  it("waits, in a reset, for a discarded trial whose run hasn't ended yet", async () => {
    const engine = new FakeEngine(undefined, 0);
    let release = () => {};
    const released = new Promise<void>((r) => (release = r));
    engine.run = async function* (ctx) {
      await new Promise<void>((r) => ctx.signal.addEventListener("abort", () => r(), { once: true }));
      await released;
      yield { type: "stopped" };
    };
    const { all } = trials({ engine });
    const started = await all.start(input);
    const discarded = all.discard(started.id);
    let over = false;
    const reset = all.reset().then(() => {
      over = true;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(over).toBe(false);
    release();
    await reset;
    await discarded;
    expect(all.inUse()).toEqual([]);
    expect(existsSync(join(dir, "trials"))).toBe(false);
  });

  it("takes a free name in the fake engine when a file the trial makes is already there, without asking", async () => {
    const samples = join(dir, "samples");
    await mkdir(samples);
    await writeFile(join(samples, "Proposta.docx"), "sample");
    const given = join(dir, "Proposta.docx");
    await writeFile(given, "the user's");
    const { all, ended, seen } = trials({ engine: new FakeEngine(undefined, 0, samples) });
    const started = await all.start({ ...input, files: [given] });
    const done = await ended(started.id);
    expect(done.status).toBe("done");
    expect(done.made.map((path) => path.split(/[\\/]/).at(-1))).toEqual(["Proposta (2).docx"]);
    expect(seen.some((t) => t.status !== "running" && t.status !== "done")).toBe(false);
  });
});
