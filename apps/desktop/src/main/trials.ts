import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { cp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Language, MessageKey } from "../shared/i18n";
import { type AgentProvider, type Level, type Skill, type Task, trimSteps } from "../shared/model";
import { choiceOf } from "../shared/modelChoice";
import { applyEvent } from "../shared/reduce";
import { type Trial, type TrialInput, trialPick } from "../shared/skillAi";
import type { Engine } from "./engine/engine";
import { copyInto, inside } from "./files";
import { formatSkill } from "./skills";
import { StartsHeld, UserError, userMessage } from "./userError";

export interface TrialsDeps {
  engine: Engine;
  /** The folder trials work in, one folder each: emptied when the app starts and quits. */
  root: string;
  language: () => Language;
  level: () => Level;
  /** The skill as saved, for the files it brings, such as a template. Null when it's gone. */
  skill: (id: string) => Promise<Skill | null>;
  /** Throws when a run can't start on this AI now: no sandbox on Windows was accepted, or its program is updating. */
  mayRun: (provider: AgentProvider) => void;
  /** Why nothing may start now, as for tasks: an update's restart or a reset. */
  held: () => MessageKey | null;
  /** The window hears each change. */
  changed: (trial: Trial) => void;
  now?: () => string;
}

interface Run {
  trial: Trial;
  folder: string;
  /** The folder the AI works in, which holds the copies of the user's files. */
  workdir: string;
  controller: AbortController;
  ended: Promise<void>;
}

/**
 * Trials of a skill's draft (#162). Each runs the skill as it is on screen on copies of the user's files, in a folder of
 * its own, like a task, but it's never saved as one: it isn't listed, it asks the user nothing and puts up no card, and
 * it goes, folder and all, when the window discards it, tries again or the app quits.
 */
export class Trials {
  private runs = new Map<string, Run>();
  private now: () => string;

  constructor(private deps: TrialsDeps) {
    this.now = deps.now ?? (() => new Date().toISOString());
  }

  /** Starts a trial and returns it as it starts. Its changes reach the window through `changed`. */
  async start(input: TrialInput): Promise<Trial> {
    const why = this.deps.held();
    if (why) throw new StartsHeld(why);
    const pick = trialPick(this.deps.level(), input.pick);
    const { provider, auth, model, effort } = await this.deps.engine.defaults(pick);
    this.deps.mayRun(provider);
    const saved = await this.deps.skill(input.skillId);
    const id = randomUUID();
    const folder = join(this.deps.root, id);
    const workdir = join(folder, "files");
    const skillDir = join(folder, "skill", input.skillId);
    let copies: string[];
    try {
      await mkdir(workdir, { recursive: true });
      await mkdir(skillDir, { recursive: true });
      // The skill as on screen, unsaved changes included, with the files the saved one brings.
      for (const name of saved?.files ?? [])
        await cp(join(saved?.folder ?? "", name), join(skillDir, name), { recursive: true });
      const body = `# ${input.draft.title.trim()}\n\n${trimSteps(input.draft.steps)}`;
      await writeFile(join(skillDir, "SKILL.md"), formatSkill(input.skillId, input.draft.description, body));
      copies = await copyInto(input.files, workdir);
    } catch (err) {
      await rm(folder, { recursive: true, force: true });
      throw err;
    }
    const at = this.now();
    const task: Task = {
      id,
      projectId: null,
      title: input.draft.title.trim(),
      brief: input.ask.trim(),
      attachments: copies,
      workdir,
      provider,
      ...(auth ? { auth } : {}),
      model,
      effort,
      choice: choiceOf(pick, { provider, model, ...(auth ? { auth } : {}) }),
      status: "running",
      steps: [],
      files: [],
      messages: [{ from: "user", text: input.ask.trim(), at }],
      question: null,
      approval: null,
      review: null,
      // The copies are the trial's own, so the AI changes them without a card.
      own: copies,
      error: null,
      createdAt: at,
      updatedAt: at,
    };
    const controller = new AbortController();
    const trial: Trial = {
      id,
      skillId: input.skillId,
      status: "running",
      provider,
      model,
      effort,
      ask: task.brief,
      files: input.files.map((path) => basename(path)),
      activity: [],
      answer: "",
      decided: [],
      made: [],
      error: null,
      startedAt: at,
    };
    let done = () => {};
    const run: Run = { trial, folder, workdir, controller, ended: new Promise((r) => (done = r)) };
    this.runs.set(id, run);
    const skill = { id: input.skillId, title: task.title, description: input.draft.description, folder: skillDir };
    void this.follow(run, task, skill).finally(done);
    return trial;
  }

  private async follow(
    run: Run,
    start: Task,
    skill: { id: string; title: string; description: string; folder: string },
  ) {
    let task = start;
    const show = (next: Task) => {
      task = next;
      run.trial = this.view(run, task, skill);
      // A trial discarded while it ran tells the window nothing more.
      if (this.runs.get(run.trial.id) === run) this.deps.changed(run.trial);
    };
    try {
      const events = this.deps.engine.run({
        task,
        project: null,
        workdir: run.workdir,
        followUp: null,
        signal: run.controller.signal,
        trial: { skill },
      });
      for await (const event of events) {
        // Live words aren't shown: the answer comes whole at the end.
        if (event.type === "text") continue;
        show(applyEvent(task, event, this.now()));
      }
      // A run that ended with nothing left to do but still running, as when the AI asked anyway, is over.
      if (task.status === "running" || task.status === "needs-you") show({ ...task, status: "done" });
    } catch (err) {
      show(applyEvent(task, { type: "failed", error: userMessage(err, this.deps.language()) }, this.now()));
    }
  }

  /** The trial as the window shows it, from the task the engine's events built. */
  private view(run: Run, task: Task, skill: { id: string; title: string }): Trial {
    const status =
      task.status === "done" || task.status === "failed" || task.status === "stopped" ? task.status : "running";
    const ended = status !== "running";
    const made = task.files.filter((f) => f.kind !== "delete" && inside(run.workdir, f.path)).map((f) => f.path);
    return {
      ...run.trial,
      status,
      // The line for the skill names it by its title, as the user knows it, not by its folder.
      activity: (task.activity ?? []).map((a) =>
        a.kind === "skill" && a.target === skill.id ? { ...a, target: skill.title } : a,
      ),
      answer: task.messages.filter((m) => m.from === "agent").at(-1)?.text ?? "",
      decided: task.review?.decided ?? [],
      made: [...new Set(made)],
      error: task.error,
      ...(task.signIn ? { signIn: task.signIn } : {}),
      ...(ended ? { endedAt: run.trial.endedAt ?? this.now() } : {}),
    };
  }

  stop(id: string): void {
    this.runs.get(id)?.controller.abort();
  }

  /** Stops a trial if it runs, and removes it with its folder. */
  async discard(id: string): Promise<void> {
    const run = this.runs.get(id);
    if (!run) return;
    this.runs.delete(id);
    run.controller.abort();
    await run.ended;
    await rm(run.folder, { recursive: true, force: true });
  }

  /** A file the trial made, checked against the ones it lists, for Open. */
  async file(id: string, path: string): Promise<string> {
    const run = this.runs.get(id);
    if (!run?.trial.made.includes(path) || !inside(run.workdir, path)) throw new UserError("error.trialFile");
    if (!(await stat(path).catch(() => null))?.isFile()) throw new UserError("error.notFile");
    return path;
  }

  /** The files a finished trial made, for Save a copy. */
  async made(id: string): Promise<string[]> {
    const run = this.runs.get(id);
    if (!run) throw new UserError("error.trialGone");
    if (run.trial.status === "running") throw new UserError("error.trialRunning");
    const there: string[] = [];
    for (const path of run.trial.made) if ((await stat(path).catch(() => null))?.isFile()) there.push(path);
    if (!there.length) throw new UserError("error.trialNoFiles");
    return there;
  }

  /** The AIs running a trial now, so an AI's program isn't updated under one. */
  inUse(): AgentProvider[] {
    return [...this.runs.values()].filter((r) => r.trial.status === "running").map((r) => r.trial.provider);
  }

  /** Stops every trial and removes every trial's folder, as the app quits, and as it starts for what a crash left. */
  clearAll(): void {
    for (const run of this.runs.values()) run.controller.abort();
    this.runs.clear();
    rmSync(this.deps.root, { recursive: true, force: true });
  }
}
