import { randomUUID } from "node:crypto";
import { isAbsolute, normalize, sep } from "node:path";
import { type Language, translate } from "../shared/i18n";
import type { AgentProvider, Job, JobDraft, JobLast, Project, Task } from "../shared/model";
import { choiceOf, type ModelPick } from "../shared/modelChoice";
import { JOB_REPEATS, type JobSchedule, lastRun, nextRun, validTime } from "../shared/schedule";
import type { NewTask } from "./engine/runner";
import { StartsHeld, UserError, userMessage } from "./userError";
import { text } from "./validate";

/** A run found this long after its time still counts as on time: timers drift, and waking up takes a moment. */
export const ON_TIME_FOR = 5 * 60_000;

/** What to do about a job's latest run time. */
export type Decision = { run: Date } | { skip: Date; why: "once" | "missed" | "waiting" } | null;

/**
 * Whether a job runs now. Only its latest run time counts, so after a week off a daily job runs once, not seven
 * times. A time already dealt with is left alone.
 */
export function decide(job: Job, now: Date, busy: boolean): Decision {
  if (!job.on) return null;
  const due = lastRun(job.schedule, now);
  if (!due) return null;
  if (due <= new Date(job.handled ?? job.createdAt)) return null;
  if (job.skip && new Date(job.skip).getTime() === due.getTime()) return { skip: due, why: "once" };
  if (now.getTime() - due.getTime() > ON_TIME_FOR && job.missed === "skip") return { skip: due, why: "missed" };
  // A run before still needs an answer, or is still working: this one waits for the next time.
  if (busy) return { skip: due, why: "waiting" };
  return { run: due };
}

/** A job as the interface sends it, checked field by field, because IPC is a trust boundary. */
export function jobDraft(v: unknown): JobDraft {
  if (typeof v !== "object" || v === null) throw new Error("A job must be an object");
  const input = v as Record<string, unknown>;
  const title = text(input.title, "title", 120).trim();
  const brief = text(input.brief, "brief", 20_000).trim();
  if (!title || !brief) throw new UserError("error.jobNeeds");
  if (input.missed !== "run" && input.missed !== "skip") throw new Error("missed must be run or skip");
  // A subfolder of the project, never a path out of it.
  const output = text(input.output ?? "", "output", 300).trim();
  const norm = normalize(output);
  const climbs = norm === ".." || norm.startsWith(`..${sep}`) || norm.startsWith("../");
  if (output && (isAbsolute(output) || /^[A-Za-z]:/.test(output) || climbs)) throw new UserError("error.jobFolder");
  return {
    projectId: text(input.projectId, "projectId", 100),
    title,
    brief,
    schedule: schedule(input.schedule),
    missed: input.missed,
    output,
  };
}

function schedule(v: unknown): JobSchedule {
  if (typeof v !== "object" || v === null) throw new Error("A job needs a schedule");
  const s = v as Record<string, unknown>;
  if (!JOB_REPEATS.includes(s.repeat as JobSchedule["repeat"])) throw new Error("Unknown repeat");
  if (typeof s.time !== "string" || !validTime(s.time)) throw new Error("The time must be HH:MM");
  const out: JobSchedule = { repeat: s.repeat as JobSchedule["repeat"], time: s.time };
  if (out.repeat === "weekly") {
    const days = s.days;
    if (!Array.isArray(days) || !days.length || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6))
      throw new UserError("error.jobWeekly");
    out.days = [...new Set(days as number[])].sort();
  }
  if (out.repeat === "monthly") {
    if (!Number.isInteger(s.day) || (s.day as number) < 1 || (s.day as number) > 31)
      throw new UserError("error.jobMonthly");
    out.day = s.day as number;
  }
  return out;
}

export interface JobsDeps {
  /** The store's jobs, and the status of a task by id. */
  store: {
    listJobs(): Job[];
    getJob(id: string): Job | undefined;
    saveJob(job: Job): void;
    deleteJob(id: string): void;
    getProject(id: string): unknown;
    /** Removes the project with its tasks and jobs, and gives the ids of the jobs. */
    removeProject(id: string): string[];
  };
  /** Whether a run of the job, any of them, still needs the user or is still working. */
  busy(jobId: string): boolean;
  /** Starts a run of the job as a new task, and gives its id. */
  start(job: Job, at: Date): Promise<string>;
  /** A job changed, so the window shows it. */
  changed(job: Job | { id: string; removed: true }): void;
  now?: () => Date;
  /** The language a failed run is said in. */
  language?: () => Language;
}

/** Jobs: making and changing them, and running each at its times. */
export class Jobs {
  private now: () => Date;
  private ticking: Promise<void> | null = null;

  constructor(private deps: JobsDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  list(): Job[] {
    return this.deps.store.listJobs();
  }

  create(draft: JobDraft): Job {
    if (!this.deps.store.getProject(draft.projectId)) throw new UserError("error.noProject");
    const at = this.now().toISOString();
    // Its first run is the next time after now: a time earlier today has already gone.
    const job: Job = {
      id: randomUUID(),
      ...draft,
      on: true,
      skip: null,
      handled: at,
      last: null,
      createdAt: at,
      updatedAt: at,
    };
    return this.save(job);
  }

  update(id: string, draft: JobDraft): Job {
    const job = this.must(id);
    if (!this.deps.store.getProject(draft.projectId)) throw new UserError("error.noProject");
    const at = this.now().toISOString();
    // New times count from now, so moving today's time earlier doesn't start a run straight away. A Skip once stays
    // while the times stay the same, as when Try it saves before it runs.
    const sameTimes = JSON.stringify(job.schedule) === JSON.stringify(draft.schedule);
    return this.save({
      ...job,
      ...draft,
      skip: sameTimes ? job.skip : null,
      handled: sameTimes ? job.handled : at,
      updatedAt: at,
    });
  }

  /** On or off. Turned back on, it waits for its next time rather than catching up on the ones it was off for. */
  setOn(id: string, on: boolean): Job {
    const job = this.must(id);
    const at = this.now().toISOString();
    // A skip whose time went by while it was off is dropped, so it can't look like it's still in force.
    const skip = job.skip && job.skip > at ? job.skip : null;
    return this.save({ ...job, on, skip, ...(on ? { handled: at } : {}), updatedAt: at });
  }

  /** Leaves out the next run, or puts it back if it was left out already. */
  skipOnce(id: string): Job {
    const job = this.must(id);
    const at = this.now();
    const next = nextRun(job.schedule, at);
    const skipping = job.skip && next && new Date(job.skip).getTime() === next.getTime();
    return this.save({ ...job, skip: skipping || !next ? null : next.toISOString(), updatedAt: at.toISOString() });
  }

  remove(id: string): void {
    this.deps.store.deleteJob(id);
    this.deps.changed({ id, removed: true });
  }

  /** Removes a project with its tasks and jobs, and tells the window which jobs went. */
  removeProject(projectId: string): void {
    for (const id of this.deps.store.removeProject(projectId)) this.deps.changed({ id, removed: true });
  }

  /** Runs the job now, outside its times, as Try it does. Its schedule carries on as before. */
  async runNow(id: string): Promise<string> {
    const job = this.must(id);
    const at = this.now();
    const taskId = await this.deps.start(job, at);
    const fresh = this.deps.store.getJob(id);
    if (fresh) this.save({ ...fresh, last: { at: at.toISOString(), taskId }, updatedAt: at.toISOString() });
    return taskId;
  }

  /** Looks at every job once. Calls that overlap share one look, so a run can't start twice. */
  tick(): Promise<void> {
    this.ticking ??= this.look().finally(() => {
      this.ticking = null;
    });
    return this.ticking;
  }

  private async look(): Promise<void> {
    const now = this.now();
    for (const listed of this.deps.store.listJobs()) {
      // Read again: an earlier job's start may have removed this one, with its project, and saving it would bring it
      // back.
      const job = this.deps.store.getJob(listed.id);
      if (!job) continue;
      const decision = decide(job, now, this.deps.busy(job.id));
      if (!decision) continue;
      const due = "run" in decision ? decision.run : decision.skip;
      const base: Job = {
        ...job,
        handled: due.toISOString(),
        // Skip once is used up when its time comes, run or not.
        skip: job.skip && new Date(job.skip) <= due ? null : job.skip,
        updatedAt: now.toISOString(),
      };
      if ("skip" in decision) {
        // Skipped once by the user, the last run shown stays the one before.
        const last: JobLast | null =
          decision.why === "once" ? job.last : { at: due.toISOString(), skipped: decision.why };
        this.save({ ...base, last });
        continue;
      }
      // Marked as dealt with before it starts, so a slow start can't be started again by the next look.
      this.save(base);
      let last: JobLast;
      try {
        last = { at: due.toISOString(), taskId: await this.deps.start(job, due) };
      } catch (err) {
        // Held back while the app restarts or a reset runs: the time isn't dealt with yet, and the next look runs it.
        if (err instanceof StartsHeld) {
          const fresh = this.deps.store.getJob(job.id);
          if (fresh) this.save({ ...fresh, handled: job.handled });
          continue;
        }
        last = { at: due.toISOString(), error: userMessage(err, this.deps.language?.() ?? "en") };
      }
      // Deleted while its run started: the task stays, the job doesn't come back.
      const fresh = this.deps.store.getJob(job.id);
      if (fresh) this.save({ ...fresh, last });
    }
  }

  private must(id: string): Job {
    const job = this.deps.store.getJob(id);
    if (!job) throw new UserError("error.jobGone");
    return job;
  }

  private save(job: Job): Job {
    this.deps.store.saveJob(job);
    this.deps.changed(job);
    return job;
  }
}

/** What a job's run needs to start as a task: the project, the AI it runs on, and the runner's create and launch. */
export interface JobRunDeps {
  getProject(id: string): Project | undefined;
  /** What a pick runs on now, as the runner works it out; no pick is the middle choice. */
  defaults(
    pick?: ModelPick,
  ): Promise<{ provider: AgentProvider; auth?: "account" | "key"; model: string; effort: string }>;
  /** Throws when the run mustn't start on this agent, such as an unconfined Claude before the user's OK. */
  mayRun(provider: AgentProvider): void;
  /** The runner's `prepareStart`, so a run waits for, and is refused by, what holds every start, such as a reset. */
  prepareStart<T>(prepare: () => Promise<T>, make: (prepared: T) => Task): Promise<Task>;
  create(input: NewTask): Task;
  launch(taskId: string): void;
  language(): Language;
}

/**
 * Starts a job's run as a task, like one the user starts. A job has no AI of its own: it runs on its project's AI, or
 * on the middle choice while the project follows the rest of the app.
 */
export const startJobRun =
  (deps: JobRunDeps) =>
  async (job: Job, at: Date): Promise<string> => {
    const project = deps.getProject(job.projectId);
    if (!project) throw new Error(translate(deps.language(), "jobs.projectGone"));
    const pick = project.modelPick;
    const task = await deps.prepareStart(
      () => deps.defaults(pick),
      ({ provider, auth, model, effort }) => {
        // Nobody may be watching a job, so it doesn't run on an unconfined Claude before the user has said yes to the
        // notice in the window: its run fails with the reason, and the next one runs once they have.
        deps.mayRun(provider);
        // The project may have been removed while the account was being read.
        if (!deps.getProject(job.projectId)) throw new Error(translate(deps.language(), "jobs.projectGone"));
        const day = new Intl.DateTimeFormat(deps.language(), { day: "numeric", month: "short" }).format(at);
        return deps.create({
          projectId: project.id,
          brief: job.brief,
          workdir: project.folder,
          provider,
          auth,
          model,
          effort,
          choice: choiceOf(pick, { provider, auth, model }),
          jobId: job.id,
          title: `${job.title} · ${day}`,
        });
      },
    );
    deps.launch(task.id);
    return task.id;
  };
