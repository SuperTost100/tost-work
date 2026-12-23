import { randomUUID } from "node:crypto";
import { chmodSync, lstatSync, readdirSync, rmdirSync, rmSync, unlinkSync } from "node:fs";
import { chmod, cp, mkdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { Language, MessageKey } from "../shared/i18n";
import { type AgentProvider, type Level, type Skill, type Task, trimSteps } from "../shared/model";
import { choiceOf } from "../shared/modelChoice";
import { applyEvent } from "../shared/reduce";
import { TRIAL_ID_PREFIX, type Trial, type TrialInput, trialPick } from "../shared/skillAi";
import type { Engine } from "./engine/engine";
import type { AppLog } from "./engine/runner";
import { copyInto, inside } from "./files";
import { formatSkill, skillName } from "./skills";
import { StartsHeld, UserError, userMessage } from "./userError";

export interface TrialsDeps {
  engine: Engine;
  /**
   * The folder trials work in, one folder each: emptied when the app starts and quits. It belongs to the app's profile,
   * so another profile's Tost Work never empties it, and only the user's own account can open it.
   */
  root: string;
  language: () => Language;
  level: () => Level;
  /** The skill as saved, for the files it brings, such as a template. Null when it's gone. */
  skill: (id: string) => Promise<Skill | null>;
  /**
   * Whether a run on this AI keeps its sandbox on this computer. A trial changes and deletes files without asking, so it
   * runs only inside the sandbox: Claude on Windows has none.
   */
  confined: (provider: AgentProvider) => boolean;
  /** Throws when a run can't start on this AI now: no sandbox on Windows was accepted, or its program is updating. */
  mayRun: (provider: AgentProvider) => void;
  /** Why nothing may start now, as for tasks: an update's restart or a reset. */
  held: () => MessageKey | null;
  /** The window hears each change. */
  changed: (trial: Trial) => void;
  /** Called each time an AI starts or stops being in use by a trial (see inUse), for the account rows' Update. */
  inUseChanged?: () => void;
  /**
   * The debug logs, where a trial's run writes as a task's does. A trial's log goes with the trial, and what a quit or a
   * crash left goes when the app starts.
   */
  logs?: { removeTask: (id: string) => Promise<unknown>; removeTrials: () => Promise<string[]> };
  /** The app's log, which names what of the trials' folder couldn't be deleted. */
  log?: AppLog;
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
 * What a trial that ended without its review is asked, once, in the same conversation. GPT-6 Luna left the review out in
 * 6 of 78 trials, whether or not the request ended with a reminder.
 */
const ASK_REVIEW =
  "Note from Tost Work: you ended without calling submit_review. Call it now for the work you just did, in the language of your answer, with what you decided on your own. Do nothing else: change no file, and write no more than one word.";

/**
 * Trials of a skill's draft (#162). Each runs the skill as it is on screen on copies of the user's files, in a folder of
 * its own, like a task, but it's never saved as one: it isn't listed, it asks the user nothing and puts up no card, and
 * it goes, folder and all, when the window discards it, tries again or the app quits.
 */
export class Trials {
  private runs = new Map<string, Run>();
  /**
   * The AI each trial uses, from before it starts until its run has ended, a discarded one's included, so an AI's
   * program is never updated under a trial.
   */
  private using = new Map<symbol, AgentProvider>();
  /** The starts on their way and the runs that haven't ended, a discarded one's included: what a reset waits for. */
  private starting = new Set<Promise<void>>();
  private ending = new Set<Promise<void>>();
  private now: () => string;

  constructor(private deps: TrialsDeps) {
    this.now = deps.now ?? (() => new Date().toISOString());
  }

  /** Starts a trial and returns it as it starts. Its changes reach the window through `changed`. */
  start(input: TrialInput): Promise<Trial> {
    const started = this.begin(input);
    const settled = started.then(
      () => {},
      () => {},
    );
    this.starting.add(settled);
    void settled.then(() => this.starting.delete(settled));
    return started;
  }

  private async begin(input: TrialInput): Promise<Trial> {
    const why = this.deps.held();
    if (why) throw new StartsHeld(why);
    const level = this.deps.level();
    const pick = trialPick(level, input.pick);
    const { provider, auth, model, effort } = await this.deps.engine.defaults(pick);
    // From Expert the user picks the AI in the trial; below, the trial runs on the AI new tasks use.
    if (!this.deps.confined(provider))
      throw new UserError(level === "expert" ? "error.trialUnconfinedPick" : "error.trialUnconfined");
    this.deps.mayRun(provider);
    // No await since the check above, so an update that starts from here on finds the AI in use.
    const use = Symbol("trial");
    this.using.set(use, provider);
    this.deps.inUseChanged?.();
    const id = `${TRIAL_ID_PREFIX}${randomUUID()}`;
    const folder = join(this.deps.root, id);
    const workdir = join(folder, "files");
    const skillId = input.skillId ?? skillName(input.draft.title);
    const skillDir = join(folder, "skill", skillId);
    let copies: string[];
    try {
      const saved = input.skillId === null ? null : await this.deps.skill(input.skillId);
      // Only the user's own account may open the trials' folder: it holds copies of their files.
      await mkdir(this.deps.root, { recursive: true, mode: 0o700 });
      await chmod(this.deps.root, 0o700);
      await mkdir(workdir, { recursive: true });
      await mkdir(skillDir, { recursive: true });
      // The skill as on screen, unsaved changes included, with the files the saved one brings.
      for (const name of saved?.files ?? [])
        await cp(join(saved?.folder ?? "", name), join(skillDir, name), { recursive: true });
      const body = `# ${input.draft.title.trim()}\n\n${trimSteps(input.draft.steps)}`;
      await writeFile(join(skillDir, "SKILL.md"), formatSkill(skillId, input.draft.description, body));
      // After the text, so a file of the user's named like it gets another name, as when the skill is saved.
      await copyInto(input.skillFiles ?? [], skillDir);
      copies = await copyInto(input.files, workdir);
      // A reset or an update's restart that began while the files were copied, or an update of this AI, stops it here.
      // From here to the run's start nothing waits, so none can begin in between.
      const why = this.deps.held();
      if (why) throw new StartsHeld(why);
      this.deps.mayRun(provider);
    } catch (err) {
      this.release(use);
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
      skillId,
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
    this.ending.add(run.ended);
    const { description, steps } = input.draft;
    const skill = { id: skillId, title: task.title, description, steps, folder: skillDir };
    void this.follow(run, task, skill).finally(() => {
      this.release(use);
      this.ending.delete(run.ended);
      done();
    });
    return trial;
  }

  private release(use: symbol): void {
    if (this.using.delete(use)) this.deps.inUseChanged?.();
  }

  private async follow(
    run: Run,
    start: Task,
    skill: { id: string; title: string; description: string; steps: string; folder: string },
  ) {
    let task = start;
    const show = (next: Task) => {
      task = next;
      run.trial = this.view(run, task, skill);
      // A trial discarded while it ran tells the window nothing more.
      if (this.runs.get(run.trial.id) === run) this.deps.changed(run.trial);
    };
    // With a follow-up, the work is over and the run gives only the list: the engine lets it change nothing.
    const events = (followUp: string | null) =>
      this.deps.engine.run({
        task,
        project: null,
        workdir: run.workdir,
        followUp,
        signal: run.controller.signal,
        trial: { skill, ...(followUp === null ? {} : { listOnly: true }) },
      });
    try {
      for await (const event of events(null)) {
        // Live words aren't shown: the answer comes whole at the end.
        if (event.type === "text") continue;
        // Ended without the list of what it decided: that's asked for below, once this run is over.
        if (event.type === "done" && !task.review && task.sessionId) continue;
        show(applyEvent(task, event, this.now()));
      }
      if (task.status === "running" && !task.review && task.sessionId && !run.controller.signal.aborted) {
        // The answer stays as it is: only the list comes from here. Without it, or with Stop pressed meanwhile, the
        // trial is still done.
        try {
          for await (const event of events(ASK_REVIEW))
            if (event.type === "review") show(applyEvent(task, event, this.now()));
        } catch (err) {
          console.error(`Trial ${task.id}: couldn't ask for its list of decisions`, err);
        }
        show({ ...task, status: "done" });
      }
      if (run.controller.signal.aborted && task.status === "running")
        show(applyEvent(task, { type: "stopped" }, this.now()));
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

  /** Stops a trial if it runs, and removes it with its folder and its debug log. */
  async discard(id: string): Promise<void> {
    const run = this.runs.get(id);
    if (!run) return;
    this.runs.delete(id);
    run.controller.abort();
    await run.ended;
    await rm(run.folder, { recursive: true, force: true });
    await this.deps.logs?.removeTask(id);
  }

  /**
   * A file the trial made, with its links resolved, for Open. It must be one the trial lists, and what it leads to must
   * be inside the trial's folder: a link the AI made to a file elsewhere is refused.
   */
  async file(id: string, path: string): Promise<string> {
    const run = this.runs.get(id);
    if (!run?.trial.made.includes(path) || !inside(run.workdir, path)) throw new UserError("error.trialFile");
    const real = await this.resolved(run, path);
    if (!real || !(await stat(real)).isFile()) throw new UserError("error.notFile");
    return real;
  }

  /** The files a finished trial made that are still there, with their links resolved, for Save a copy. */
  async made(id: string): Promise<string[]> {
    const run = this.runs.get(id);
    if (!run) throw new UserError("error.trialGone");
    if (run.trial.status === "running") throw new UserError("error.trialRunning");
    const there: string[] = [];
    for (const path of run.trial.made) {
      const real = await this.resolved(run, path);
      if (real && (await stat(real)).isFile()) there.push(real);
    }
    if (!there.length) throw new UserError("error.trialNoFiles");
    return [...new Set(there)];
  }

  /**
   * Throws when the folder the user picked for Save a copy is in the trials' folder, whose files go with their trial:
   * a copy saved there would be lost, and the one already there isn't saved anywhere.
   */
  async checkSaveFolder(folder: string): Promise<void> {
    const real = await realpath(folder);
    const root = await realpath(this.deps.root).catch(() => null);
    if (root && (real === root || inside(root, real))) throw new UserError("error.trialSaveInside");
  }

  /** The path with its links resolved, null when nothing is there. Throws when it leads out of the trial's folder. */
  private async resolved(run: Run, path: string): Promise<string | null> {
    const real = await realpath(path).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
    if (real === null) return null;
    if (!inside(await realpath(run.workdir), real)) throw new UserError("error.fileOutside");
    return real;
  }

  /** The AIs a trial uses now, from before it starts until its run has ended, so an AI's program isn't updated under one. */
  inUse(): AgentProvider[] {
    return [...new Set(this.using.values())];
  }

  /**
   * Stops every trial and removes every trial's folder and debug log, as the app quits, and as it starts for what a
   * quit or a crash left. It doesn't wait for the runs to end: a log line written after it goes at the next start. What
   * can't be deleted is logged and given back, and the app starts or quits all the same.
   */
  clearAll(): string[] {
    // A run that hasn't ended, a stopped or discarded one's included.
    const running = this.ending.size > 0;
    for (const run of this.runs.values()) run.controller.abort();
    this.runs.clear();
    // A trial's commands may still be ending, and could swap a folder for a link while the folders are walked: their
    // files wait for the next start, when nothing of a trial runs.
    if (running) {
      this.deps.log?.("info", "Trials were still running as the app quit: their folders go at the next start");
      return [];
    }
    const left = removeTree(this.deps.root);
    this.leftBehind(left);
    void this.deps.logs
      ?.removeTrials()
      .catch((err: unknown) => this.deps.log?.("error", "Couldn't delete the trials' logs", err));
    return left;
  }

  /**
   * As clearAll, for a reset of the app, which holds new starts while this runs. It waits first for the starts already
   * on their way, which the hold then refuses, and for every run to end, a discarded one's included, so nothing of a
   * trial is left after it. The folders and logs it couldn't delete are given back for the reset to list, as its own.
   */
  async reset(): Promise<string[]> {
    while (this.starting.size) await Promise.all(this.starting);
    for (const run of this.runs.values()) run.controller.abort();
    this.runs.clear();
    await Promise.all(this.ending);
    const left = await rm(this.deps.root, { recursive: true, force: true }).then(
      () => [],
      () => removeTree(this.deps.root),
    );
    this.leftBehind(left);
    const logsLeft = await (this.deps.logs?.removeTrials() ?? Promise.resolve([])).catch((err: unknown) => {
      this.deps.log?.("error", "Couldn't delete the trials' logs", err);
      return [] as string[];
    });
    return [...left, ...logsLeft];
  }

  private leftBehind(left: string[]): void {
    if (left.length) this.deps.log?.("error", "Couldn't delete the trials' folder", { left });
  }
}

/** Runs `work`, and says whether it went without an error. */
function tried(work: () => void): boolean {
  try {
    work();
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes a folder and everything in it as far as it can, and gives the paths it couldn't remove. A trial's commands
 * can leave a folder read-only, which rm can't empty even with `force`, so after a failed rm each folder is made the
 * user's to write again, and each entry goes on its own: one that can't go doesn't keep the others.
 */
function removeTree(path: string): string[] {
  if (tried(() => rmSync(path, { recursive: true, force: true }))) return [];
  return removeEach(path);
}

function removeEach(path: string): string[] {
  let info: ReturnType<typeof lstatSync>;
  try {
    info = lstatSync(path);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? [] : [path];
  }
  // lstat, so a link is removed as a link and never made writable at the other end.
  if (!info.isDirectory()) {
    if (tried(() => unlinkSync(path))) return [];
    // Windows doesn't delete a read-only file.
    return tried(() => chmodSync(path, 0o600)) && tried(() => unlinkSync(path)) ? [] : [path];
  }
  tried(() => chmodSync(path, 0o700));
  let names: string[];
  try {
    names = readdirSync(path);
  } catch {
    return [path];
  }
  const left = names.flatMap((name) => removeEach(join(path, name)));
  if (left.length) return left;
  return tried(() => rmdirSync(path)) ? [] : [path];
}
