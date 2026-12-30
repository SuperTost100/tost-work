import type { RateLimits } from "cli-funnel";
import type { AgentProvider, Task } from "../shared/model";
import { aiOf, resolvePreset } from "../shared/modelChoice";
import { applyEvent } from "../shared/reduce";
import {
  autoResearch,
  comparable,
  dueAgain,
  endedResearch,
  goingOn,
  type PlanNow,
  planFrom,
  RESEARCH_ACTIONS,
  type Research,
  type ResearchAction,
  type ResearchPlan,
  researchLeft,
  sentBack,
  startedResearch,
  takesOf,
} from "../shared/research";
import { GO_ON_NOTE, leftNote, START_NOTE, WIDEN_NOTE, WRAP_UP_NOTE } from "./engine/researchText";
import type { TaskRunner } from "./engine/runner";
import type { Store } from "./store/store";
import { UserError } from "./userError";

/** How long a reading of the plan's use is good for. Each one starts the AI's program, so the card doesn't ask often. */
const USE_FRESH = 60_000;
/** How long the start waits for it. The research goes ahead without. */
const USE_WAIT = 4_000;

/** How long after its end a research's use can still be told from what came after. */
const MEASURE_WITHIN = 5 * 60_000;

/** Whether only the review of its report is left, which the AI never heard of: the connection was gone when it was due. */
const reviewDue = (task: Task): boolean => researchLeft(task) === "review";

/** Whether a task runs on the AI's sign-in, and so on its plan. */
const onPlan = (task: Task, provider: AgentProvider): boolean =>
  task.auth !== "key" && (task.provider ?? "codex") === provider;

/** The use to show: the five hours' window with the week's beside it, or the week's on a plan that has no other. */
export function shownUse({ plan, primary, secondary }: RateLimits): PlanNow | null {
  // The second is the week's, also when its length isn't given.
  const window = primary ?? (secondary && { ...secondary, windowMinutes: secondary.windowMinutes ?? 7 * 24 * 60 });
  if (!window) return null;
  const week = primary && secondary ? { percent: secondary.usedPercent, resetsAt: secondary.resetsAt } : null;
  return {
    percent: window.usedPercent,
    resetsAt: window.resetsAt,
    minutes: window.windowMinutes,
    ...(plan ? { plan } : {}),
    ...(week ? { week } : {}),
  };
}

/** A plan as the window sends it, checked again here because IPC is a trust boundary. */
export function planInput(value: unknown): ResearchPlan {
  const given = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const flag = (v: unknown) => v === true;
  const plan = planFrom({
    questions: given.questions as string[],
    web: flag(given.web),
    files: flag(given.files),
    fileNames: given.fileNames as string[] | undefined,
    depth: given.depth as ResearchPlan["depth"],
    format: given.format as ResearchPlan["format"],
  });
  if (!plan) throw new UserError("error.researchPlan");
  return plan;
}

/** Whether what a limit or the connection held up was only the report, which the user asked for without more searching. */
const reportOnly = (research: Research | undefined): boolean => !!research?.hold && !!research.wrapUp;

/** What the user does with a deep research (#124), and the ones that start again by themselves. */
export class ResearchDesk {
  private uses = new Map<AgentProvider, { at: number; use: Promise<PlanNow | null> }>();

  constructor(
    private deps: {
      store: Pick<Store, "getTask" | "listAllTasks" | "listHeldResearch" | "listEndedResearch" | "listWorking">;
      runner: Pick<
        TaskRunner,
        "runResearch" | "saveResearch" | "isRunning" | "choices" | "setModel" | "modelSettled" | "stop"
      >;
      /** How much of the plan's short window is used now, read from the AI's program. */
      use: (provider: AgentProvider) => Promise<PlanNow | null>;
      online: () => boolean;
      log: (message: string, detail?: unknown) => void;
      now?: () => Date;
    },
  ) {}

  private now = (): Date => this.deps.now?.() ?? new Date();

  /** The use of the plan a task runs on, or null on the course key, which has no plan, and when it can't be read. */
  async use(taskId: string): Promise<PlanNow | null> {
    const { store } = this.deps;
    const task = store.getTask(taskId);
    // What it will run on, when the user changed it.
    const on = task?.next ?? task;
    if (!on || on.auth === "key") return null;
    const provider = on.provider ?? "codex";
    const now = await this.read(provider);
    if (!now) return null;
    const others = store.listWorking().filter((t) => t.id !== taskId && onPlan(t, provider)).length;
    const own = store.listEndedResearch(true).filter((t) => onPlan(t, provider));
    const takes = takesOf(
      now,
      provider,
      own.flatMap((t) => t.research ?? []),
    );
    return { ...now, ...(others ? { others } : {}), takes };
  }

  private read(provider: AgentProvider): Promise<PlanNow | null> {
    const now = this.now().getTime();
    const known = this.uses.get(provider);
    if (known && now - known.at < USE_FRESH) return known.use;
    const use = this.deps.use(provider).catch((err: unknown) => {
      this.deps.log("Couldn't read how much of the plan is used", err);
      return null;
    });
    this.uses.set(provider, { at: now, use });
    return use;
  }

  /** Keeps the plan as the user left it on the card, so it's there after a restart. */
  savePlan(taskId: string, plan: ResearchPlan): Task {
    return this.deps.runner.saveResearch(taskId, (task) => {
      if (task.research.phase !== "plan") throw new UserError("error.researchStarted");
      return { ...task, research: { ...task.research, plan } };
    });
  }

  /** The button on the card: from here the research may search. */
  async start(taskId: string, plan: ResearchPlan): Promise<Task> {
    this.savePlan(taskId, plan);
    const change = await this.deps.runner.modelSettled(taskId);
    const use = await Promise.race([
      this.use(taskId),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), USE_WAIT)),
    ]);
    // A reading can be from up to a minute ago, and what other tasks used since then isn't the research's.
    const on = this.deps.store.getTask(taskId);
    const readAt = this.uses.get((on?.next ?? on)?.provider ?? "codex")?.at ?? this.now().getTime();
    return this.deps.runner.runResearch(
      taskId,
      START_NOTE,
      (research) => {
        // Pressed twice, or given up while the use was being read.
        if (research.phase !== "plan") throw new UserError("error.researchStarted");
        // The plan as it is now: the user may have changed it on the card since.
        const started = startedResearch(research, research.plan ?? plan, this.now().toISOString());
        const { percent, resetsAt, minutes } = use ?? {};
        return {
          ...started,
          ...(percent === undefined
            ? {}
            : { usedAtStart: { percent, resetsAt, minutes, at: new Date(readAt).toISOString() } }),
        };
      },
      change,
    );
  }

  async act(taskId: string, action: ResearchAction): Promise<Task> {
    if (!RESEARCH_ACTIONS.includes(action)) throw new Error(`action must be one of ${RESEARCH_ACTIONS.join(", ")}`);
    const { runner } = this.deps;
    if (action === "cancel")
      return runner.saveResearch(taskId, (task) => {
        // Before the start there's nothing to keep. After it, what was found stays on the task.
        const left = goingOn(task.research);
        const given: Task = {
          ...task,
          research: left.startedAt ? endedResearch(left, this.now().toISOString()) : { ...left, phase: "cancelled" },
        };
        // A plan was waiting for the user, and now nothing is.
        return given.status === "needs-you" && !given.question && !given.approval
          ? applyEvent(given, { type: "stopped" }, this.now().toISOString())
          : given;
      });
    if (action === "auto" || action === "notAuto")
      return runner.saveResearch(taskId, (task) => ({
        ...task,
        research: autoResearch(task.research, action === "auto"),
      }));
    if (action === "otherAi") await this.toOtherAi(taskId);
    const change = await runner.modelSettled(taskId);
    const wrapUp = action === "writeNow" || reportOnly(this.deps.store.getTask(taskId)?.research);
    const task = this.deps.store.getTask(taskId);
    const review = !wrapUp && action !== "widen" && action !== "filesOnly" && !!task && reviewDue(task);
    const note = wrapUp ? WRAP_UP_NOTE : action === "widen" ? WIDEN_NOTE : GO_ON_NOTE;
    return runner.runResearch(
      taskId,
      review ? leftNote("review", task.research as Research) : note,
      (research) => this.again(review ? sentBack(research, "review") : research, action, wrapUp),
      change,
    );
  }

  /** The research as another run of it begins. */
  private again(research: Research, action: ResearchAction, wrapUp: boolean): Research {
    const { plan } = research;
    if (!plan || !research.startedAt) throw new UserError("error.researchNotStarted");
    const on = goingOn({ ...research, phase: "running" }, wrapUp);
    const { retries: _retries, ...fresh } = on;
    return action === "filesOnly" ? { ...fresh, plan: { ...plan, web: false, files: true } } : fresh;
  }

  /** Moves the task to the other AI the user is signed in to, at the choice it has here. */
  private async toOtherAi(taskId: string): Promise<void> {
    const task = this.deps.store.getTask(taskId);
    if (!task) throw new UserError("error.noTask");
    const { lists } = await this.deps.runner.choices();
    const other = lists.find((l) => l.ai !== "key" && l.provider !== (task.provider ?? "codex"));
    const preset = task.choice && task.choice !== "custom" ? task.choice : "balanced";
    const picked = other && resolvePreset(preset, other.provider, other.models);
    if (!other || !picked || other.ai === aiOf(task)) throw new UserError("error.aiNotConnected");
    await this.deps.runner.setModel(taskId, { ai: other.ai, model: picked.model.id, effort: picked.effort });
  }

  /**
   * Starts again the researches whose limit has reset or whose connection is back. Their state is on the task, so one
   * that came due while Tost Work was closed starts at the first look after it opens.
   */
  tick(): void {
    void this.measure();
    for (const task of this.deps.store.listHeldResearch()) {
      if (!dueAgain(task, this.now(), this.deps.online()) || this.deps.runner.isRunning(task.id)) continue;
      const wrapUp = reportOnly(task.research);
      try {
        const review = !wrapUp && reviewDue(task);
        const note = review ? leftNote("review", task.research as Research) : wrapUp ? WRAP_UP_NOTE : GO_ON_NOTE;
        this.deps.runner.runResearch(task.id, note, (research) => ({
          ...goingOn(review ? sentBack(research, "review") : research, wrapUp),
          retries: (research.retries ?? 0) + 1,
        }));
      } catch (err) {
        // Its files may be on the way back: the next look tries again.
        this.deps.log(`Task ${task.id}: its research couldn't start again`, err);
      }
    }
  }

  private measuring = false;

  /**
   * Notes on each research that just ended what it took of the plan, for the next one's estimate. The use is the whole
   * account's, so one that another task worked beside isn't counted, nor one whose limit was reset on the way.
   */
  private async measure(): Promise<void> {
    if (this.measuring) return;
    this.measuring = true;
    const { store, runner, log } = this.deps;
    try {
      const ended = store.listEndedResearch(false);
      for (const task of ended) {
        const { research } = task;
        if (!research || research.took !== undefined || runner.isRunning(task.id)) continue;
        const { usedAtStart: before, startedAt = "", endedAt = "" } = research;
        const provider = task.provider ?? "codex";
        const since = this.now().getTime() - Date.parse(endedAt);
        // A first reading can be from before its end.
        if (since < USE_FRESH && this.uses.has(provider)) this.uses.delete(provider);
        const now = before && since < MEASURE_WITHIN && onPlan(task, provider) ? await this.read(provider) : null;
        const beside = store
          .listAllTasks()
          .some(
            (t) =>
              t.id !== task.id &&
              t.status !== "draft" &&
              onPlan(t, provider) &&
              t.updatedAt > (before?.at ?? startedAt),
          );
        const took =
          now && before && !beside && !research.hold && comparable(now, before)
            ? { percent: now.percent - before.percent, plan: now.plan, minutes: now.minutes }
            : null;
        // Another run of it may have started while the use was being read.
        if (!runner.isRunning(task.id))
          runner.saveResearch(task.id, (t) => ({ ...t, research: { ...t.research, took } }));
      }
    } catch (err) {
      log("Couldn't note what a research took of the plan", err);
    } finally {
      this.measuring = false;
    }
  }
}
