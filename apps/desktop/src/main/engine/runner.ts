import { randomUUID } from "node:crypto";
import { lstat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { briefPlain } from "../../shared/briefText";
import { type Language, type MessageKey, trashName } from "../../shared/i18n";
import { eachMention, mentionText, placeMentions, slashed, wholePath } from "../../shared/mention";
import type {
  AgentProvider,
  Approval,
  Decision,
  EngineEvent,
  FileChange,
  FolderCopy,
  FolderFailure,
  FolderPlan,
  KeptCopy,
  Project,
  Task,
} from "../../shared/model";
import {
  type Answer,
  ATTACH_MAX,
  answeredOf,
  answerFor,
  answersText,
  BRIEF_MAX,
  busyStatus,
  lastInstruction,
  questionItems,
  toReview,
} from "../../shared/model";
import {
  aiOf,
  type Choice,
  choiceOf,
  DEFAULT_PICK,
  type ModelChoices,
  type ModelPick,
  movedTo,
  nameFromId,
  PRESET_MODELS,
  pickExactly,
  type RunsOn,
  runsOn,
  sameRun,
} from "../../shared/modelChoice";
import { applyEvent, resume, unreviewed } from "../../shared/reduce";
import {
  goingOn,
  mayResearch,
  newResearch,
  type Research,
  researchLeft,
  researchOpen,
  sentBack,
  unheard,
} from "../../shared/research";
import { placeSkills } from "../../shared/skillChip";
import { canSummarise, type SummaryOutcome } from "../../shared/summaries";
import { type Carried, inside } from "../files";
import type { Guard } from "../guard";
import type { Copied } from "../moveQuickEdit";
import type { Store } from "../store/store";
import { CliTooOld, Offline, SandboxNotReady, StartsHeld, UserError, userMessage } from "../userError";
import { noteText } from "./activity";
import type { Engine } from "./engine";
import { continuation, shortenedPrompt } from "./handover";
import { folderThere, sameAsCopies, takesLong, untilStop } from "./listing";
import { leftNote } from "./researchText";
import { byCommand, byRival, overlap, type Snapshots, Watch, type Work } from "./snapshots";

/**
 * Throws when a project task's folder isn't there any more, or isn't a folder, which happens when it was moved or
 * renamed or its drive was disconnected. The app never makes it again: the agent would work in an empty folder, away
 * from the user's files. When the user has since chosen another folder for the project, the task keeps its own, so it
 * says to start a new task there. A folder that doesn't answer fails the task too (see folderThere). A quick task's
 * folder is the app's own, made before its first run, so it isn't checked here.
 */
async function taskFolderThere(workdir: string, project: Project | null, signal: AbortSignal): Promise<true> {
  if (await folderThere(workdir, signal)) return true;
  if (project && project.folder !== workdir && (await folderThere(project.folder, signal)))
    throw new UserError("error.folderMoved", { folder: workdir });
  throw new UserError("error.folderGone", { folder: workdir });
}

export interface NewTask {
  projectId: string | null;
  brief: string;
  workdir: string;
  attachments?: string[];
  provider?: AgentProvider;
  auth?: "account" | "key";
  model?: string;
  effort?: string;
  choice?: Choice;
  /** The skills the user chose for it, by folder name. */
  skills?: string[];
  /** The user asked for a deep research (#124). */
  research?: boolean;
  /** For a run of a job: the job, and the title its tasks carry. */
  jobId?: string;
  title?: string;
}

/** The first line of the brief, cut at a word, as the task's title until the agent names it. */
export function titleFrom(brief: string, max = 60): string {
  const line = brief.trim().split("\n")[0] ?? "";
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${space > 20 ? cut.slice(0, space) : cut}…`;
}

const REFUSE: Guard = {
  keep: () => Promise.reject(new Error("No guard is set up to keep copies")),
  trash: () => Promise.reject(new Error("No guard is set up to move files to the Trash")),
  restore: () => Promise.reject(new Error("No guard is set up to restore copies")),
  drop: async () => {},
  missing: async () => false,
};

/** What the agent hears when the user decides on an approval after its turn ended. */
export function decisionNote(approval: Approval, decision: Decision, platform = process.platform): string {
  const files = approval.paths.join(", ");
  if (approval.action === "delete")
    return decision === "allow"
      ? `The user allowed deleting ${files}, and Tost Work moved them to the ${trashName(platform)}. Don't delete them again. Carry on.`
      : `The user wants to keep ${files}. Leave them as they are and carry on.`;
  return OVERWRITE_NOTE[decision](files);
}

/** What the agent hears about an overwrite, whether its run is still waiting or the note comes as the next message. */
export const OVERWRITE_NOTE: Record<Decision, (files: string) => string> = {
  allow: (files) =>
    `The user allowed replacing ${files}. Tost Work kept a copy of the current version, so go ahead and replace it.`,
  refuse: (files) => `The user wants to keep ${files} as it is. Save your version under a new name.`,
  discard: (files) =>
    `The user wants to keep ${files} as it is and doesn't want your version saved, under this name or another. Don't save it. Carry on with the rest of the work.`,
};

/** Starts tasks on an engine, keeps each task's state in the store and reports every change. */
/** What the agent hears when a task resumes after Tost Work closed during its turn. */
/** The task's files with a message's added, each once. */
const joined = (had: string[], more: string[]) => [...new Set([...had, ...more])];
/** The skills chosen so far with a message's. The last one named wins, so one named again moves to the end. */
const chosenAlso = (had: string[], more: string[]) => [...had.filter((id) => !more.includes(id)), ...more];

/** The user's message to the agent, with the files they attached to it. Files sent alone come with a note saying so. */
export function withFiles(text: string, files: string[]): string {
  if (!files.length) return text;
  const list = files.map((p) => `- ${p}`).join("\n");
  return text ? `${text}\n\nFiles I attached to this message:\n${list}` : `${FILES_ONLY}\n${list}`;
}

/** What the agent reads when the user sends files without writing anything, as a chat app allows. */
export const FILES_ONLY =
  "I sent these files without writing a message. If the conversation already makes clear what to do with them, do it. If not, look at them and ask me what I'd like done:";

/**
 * A task's title: the first line of its brief, without the brief's bold, italic and list marks, or the first file's
 * name when the user sent only files.
 */
export const taskTitle = (brief: string, files: string[]): string =>
  titleFrom(briefPlain(brief)) || titleFrom(basename(files[0] ?? ""));

/**
 * The prompt of a run that never started, as its message left it: the user's last instruction when it was a follow-up,
 * and null, which runs the brief, when it was the task's first run. Only for a task saved before `sandboxRun` was:
 * it can't tell an answer or a decision from the brief.
 */
function lastMessageToRun(task: Task): string | null {
  const last = task.messages.at(-1);
  return last?.from === "user" && last.followUp ? withFiles(last.text, last.attachments ?? []) : null;
}

export const RESUME_PROMPT =
  "Tost Work closed while you were working on this task, so your last turn was cut short. Check what you had already done in the folder, then carry on where you left off.";

/** The same for an AI that takes the task over at that point: the record it gets with it is in handover.ts. */
export const RESUME_HANDED =
  "Note from Tost Work: it closed before the user's last request in the record was finished. Check in the folder what was already done, then finish that request.";

/**
 * What the agent hears with the user's next message after they put the folder back. It names no "you", because the
 * agent that hears it may have just taken the task over from the one that did the work.
 */
export const FOLDER_RESTORED_NOTE = (left: string[] = [], platform = process.platform) =>
  `Since the last answer the user had Tost Work put the task's folder back as it was before their previous message. What the task changed or deleted after that message is as it was before, and what it made is in the ${trashName(platform)}.${left.length ? ` These stayed as they were before the restore: ${left.slice(0, 50).join(", ")}${left.length > 50 ? `, and ${left.length - 50} more` : ""}.` : ""} Look at the folder again before relying on any of those files, and don't redo that work unless the user asks.`;

/** The task's files once its last message's changes are undone: as they were listed before that message. */
function rolledBack(task: Task, folder: FolderCopy): FileChange[] {
  const { back = [], trashed = [] } = folder.restored ?? {};
  const undone = (path: string) => back.includes(path) || trashed.some((t) => t === path || inside(t, path));
  return task.files.flatMap((f) => (undone(f.path) ? folder.files.filter((was) => was.path === f.path) : [f]));
}

/** A line in the app's debug log. */
export type AppLog = (level: "info" | "warn" | "error", message: string, detail?: unknown) => void;

/** A copy kept when the user allowed replacing a file, until a run's end shows whether the file changed. */
interface Unconfirmed {
  kept: KeptCopy;
  /** How the file was listed before the copy, if it was. */
  listed: FileChange | undefined;
  /** True when the run that asked had ended: the next run makes the change. */
  next: boolean;
}

export class TaskRunner {
  private running = new Map<string, AbortController>();
  /** Copies kept on an allowed overwrite, by task, whose file the agent may not have changed yet. */
  private unconfirmed = new Map<string, Unconfirmed[]>();
  /** Resolves when a task's run has ended and saved its last state. */
  private ended = new Map<string, Promise<void>>();
  /** Projects being removed, which take no new task. */
  private removing = new Set<string>();
  /**
   * A reply that came while the run that asked was still ending its turn. It starts the next run, on the change of
   * model that was waiting when the user sent it.
   */
  private queued = new Map<string, { prompt: string; change: RunsOn | null; back?: true }>();
  /** The latest change of model asked for on each task, while the AIs' models are read for it. */
  private choosing = new Map<string, { mark: symbol; change: Promise<RunsOn | null> }>();
  /** Tasks whose decision is being carried out, so a double click can't trash or copy twice. */
  private deciding = new Set<string>();
  /** Tasks with a restore under way, so a double click can't record two copies from one snapshot. */
  private restoring = new Set<string>();
  /** The tasks whose next one, which carries on from them, is being made: pressed twice, it's made once. */
  private continuing = new Map<string, Promise<Task>>();
  /** Quick edits being moved into a project, so a double click can't move one twice, and nothing starts meanwhile. */
  private moving = new Set<string>();
  /** The answer each run is writing, so far: a window opened meanwhile picks it up from here. */
  private drafts = new Map<string, string>();
  /** Tasks saved for later that are being started, so a double click can't start one twice. */
  private starting = new Set<string>();
  /** Starts on their way: reading their AI's defaults or copying their files, with their task not made or saved yet. */
  private preparing = new Set<Promise<unknown>>();
  /** What is known of who changed each folder, for the runs now and those that overlapped them, the latest last. */
  private watches: { taskId: string; watch: Watch }[] = [];
  /** The folders being put back, by task: a run in the same folder waits for them. */
  private restoringFolders = new Map<string, { folder: string; done: Promise<void> }>();
  /** What a run or a restore that was cut short left to work out, by task. */
  private settling = new Map<string, Promise<boolean>>();

  constructor(
    private store: Store,
    private engine: Engine,
    private onChange: (task: Task) => void,
    private now: () => string = () => new Date().toISOString(),
    private guard: Guard = REFUSE,
    private onText: (taskId: string, text: string, restart?: boolean) => void = () => {},
    /** The app's debug log: each task's start, answers, decisions and end, which it writes only while debug is on. */
    private log: AppLog = () => {},
    /** The language a task's saved failure is said in. */
    private language: () => Language = () => "en",
    /** Throws a UserError when the task mustn't run now, such as Claude on Windows before the user's OK. */
    private mayRun: (task: Task) => void = () => {},
    /**
     * Why no task may start now, or null when they may: while the app restarts for an update, or while a reset clears
     * the data. It holds new tasks, runs and jobs alike (see prepareStart).
     */
    private held: () => MessageKey | null = () => null,
    /** The copies of the folders before each message. Null where there are none, as in most tests. */
    private snapshots: Snapshots | null = null,
  ) {}

  private refuseHeld(): void {
    const why = this.held();
    if (why) throw new StartsHeld(why);
  }

  /**
   * Prepares a start, such as reading its AI's defaults and copying its files, then makes or saves its task with
   * `make`. It's refused while starts are held, and again if they're held by the time the preparation is done, so no
   * task is written after a reset began. A reset waits for the ones on their way with `startsSettled`.
   */
  async prepareStart<T>(prepare: () => Promise<T>, make: (prepared: T) => Task): Promise<Task> {
    this.refuseHeld();
    const work = prepare().then((prepared) => {
      this.refuseHeld();
      return make(prepared);
    });
    this.preparing.add(work);
    try {
      return await work;
    } finally {
      this.preparing.delete(work);
    }
  }

  /** Resolves once every start on its way has made its task or given up. Call it once starts are held. */
  async startsSettled(): Promise<void> {
    await Promise.allSettled([...this.preparing]);
  }

  /** What the running task's agent has written of its answer so far, or "" between answers. */
  draft(taskId: string): string {
    return this.drafts.get(taskId) ?? "";
  }

  defaults(
    pick?: ModelPick,
  ): Promise<{ provider: AgentProvider; auth?: "account" | "key"; model: string; effort: string }> {
    return this.engine.defaults(pick);
  }

  choices(): Promise<ModelChoices> {
    return this.engine.choices();
  }

  create(input: NewTask, from: Pick<Task, "continues"> & Partial<Pick<Task, "files">> = {}): Task {
    // A start that was on its way while the project was being removed doesn't get to add a task to it.
    if (input.projectId && this.removing.has(input.projectId)) throw new UserError("error.noProject");
    const at = this.now();
    const task: Task = {
      id: randomUUID(),
      projectId: input.projectId,
      title: input.title ?? taskTitle(input.brief, input.attachments ?? []),
      brief: input.brief,
      attachments: input.attachments ?? [],
      workdir: input.workdir,
      provider: input.provider ?? "codex",
      ...(input.auth === "key" ? { auth: "key" as const } : {}),
      ...(input.jobId ? { jobId: input.jobId } : {}),
      // A task saved for later gets its model when it starts (startSaved). Until then it names the middle choice's.
      model: input.model ?? PRESET_MODELS[DEFAULT_PICK.preset].codex.model,
      effort: input.effort ?? PRESET_MODELS[DEFAULT_PICK.preset].codex.effort,
      ...(input.choice ? { choice: input.choice } : {}),
      ...(input.skills?.length ? { skills: input.skills } : {}),
      ...(input.research ? { research: newResearch() } : {}),
      status: "draft",
      steps: [],
      files: [],
      messages: [
        {
          from: "user",
          text: input.brief,
          at,
          ...(input.attachments?.length ? { attachments: input.attachments } : {}),
          ...(input.research ? { research: true } : {}),
        },
      ],
      question: null,
      approval: null,
      review: null,
      error: null,
      createdAt: at,
      updatedAt: at,
      ...from,
    };
    this.save(task);
    return task;
  }

  /**
   * Runs the task to the end. Resolves with the final task; questions pause it until `answer` is called.
   * Pass the user's message as `followUp` to continue a task that already finished. The run takes the change of model
   * waiting on the task, or `change` when given: null leaves it waiting, for a run the user's message didn't start.
   */
  async start(
    taskId: string,
    followUp: string | null = null,
    change: RunsOn | null | undefined = this.mustGet(taskId).next,
  ): Promise<Task> {
    let task = this.mustGet(taskId);
    if (change) {
      const { next, ...now } = movedTo(task, change);
      // A change made after the message was sent waits for the one after it.
      task = next && !sameRun(next, change) ? { ...now, next } : now;
    }
    const workdir = task.workdir;
    if (this.running.has(taskId)) throw new UserError("error.alreadyRunning");
    if (this.moving.has(taskId)) throw new UserError("error.moving");
    const project: Project | null = task.projectId ? (this.store.getProject(task.projectId) ?? null) : null;
    const controller = new AbortController();
    this.running.set(taskId, controller);
    // Copies kept after the last run ended wait for the run that uses their permission. The engine reads the
    // permissions it carries before its first event, so a run that fails or stops before any event leaves them for
    // the next run, and their copies wait with them instead of being dropped at this run's end.
    const carried = (this.unconfirmed.get(taskId) ?? []).filter((u) => u.next);
    let release = () => {};
    this.ended.set(taskId, new Promise<void>((resolve) => (release = resolve)));
    const watch = new Watch(workdir);
    // Whether what the run changed in the folder is worked out.
    let settled = true;
    // Whether the AI got the message.
    let reached = false;
    try {
      this.refuseHeld();
      this.mayRun(task);
      // An interrupted task stays resumable until its run really starts: a resume that fails at once, for example
      // offline, leaves Resume on the task to try again.
      // A sandbox that couldn't start last time may have been fixed since: this run checks again. So may a sign-in.
      const {
        sandboxNotReady: _fixed,
        sandboxRun: _replayed,
        signIn: _signedIn,
        updateCli: _updated,
        contextFull: _shorter,
        ...rest
      } = task;
      // A task is done only when its last run finished the work, not when it asked something, put up a card, was
      // stopped or failed. The files that run made are the user's from now on, so changing them asks.
      const released = task.status === "done" ? { own: [], ownSeen: {}, pdfs: undefined } : {};
      task = this.save({ ...rest, ...released, status: "running", error: null, updatedAt: this.now() });
      this.log("info", `Task ${taskId} started ${followUp === null ? "its first run" : "a run that follows up"}`, {
        provider: task.provider,
        model: task.model,
        effort: task.effort,
        workdir,
      });
      // Before the engine, so before anything that reads the folder (the step check, Claude Code's settings, the
      // sandbox, the file list), each of which would fail on a missing one with a sentence about something else.
      // Stop doesn't wait for a folder that doesn't answer: the run ends as stopped, and the engine never starts.
      const checked =
        task.projectId === null ||
        (await untilStop(taskFolderThere(workdir, project, controller.signal), controller.signal));
      // Before the engine, so before anything the agent changes. Null when Stop came first.
      const copied = checked ? await this.copyFolder(taskId, watch, controller.signal) : null;
      // The run never started, so a task stopped by quitting keeps its mark and Resume stays on it.
      if (!copied) task = this.save(applyEvent(this.mustGet(taskId), { type: "stopped" }, this.now()));
      else {
        task = this.mustGet(taskId);
        settled = !task.folder?.dir;
        // In front, because an AI that takes the task over finds the user's message at the end (handover.ts).
        if (task.folderBackUntold && followUp !== null)
          followUp = `${FOLDER_RESTORED_NOTE(task.folderBackUntold)}\n\n${followUp}`;
      }
      const byAnother = (path: string, since: number, was?: number) =>
        byRival(watch.work, this.rivals(taskId, watch.work), path, since, was);
      const byOwnCommand = () => byCommand(watch.work, this.rivals(taskId, watch.work));
      const events = copied
        ? this.engine.run({
            task,
            project,
            workdir,
            followUp,
            signal: controller.signal,
            byAnother,
            byCommand: byOwnCommand,
          })
        : [];
      for await (const sent of events) {
        if (sent.type === "session" || sent.type === "done") reached = true;
        for (const u of carried.splice(0)) u.next = false;
        // From here the AI has the message, and the note in front of it. A run that fails before that tells no one.
        if ((sent.type === "session" || sent.type === "done") && this.mustGet(taskId).folderBackUntold) {
          const { folderBackUntold: _told, ...rest } = this.mustGet(taskId);
          this.save(rest);
        }
        if (this.watched(taskId, watch, sent)) continue;
        // The run's files are settled by now, and the task still shows as running while they're checked.
        if (sent.type === "done" || sent.type === "failed" || sent.type === "stopped")
          await this.unlistUnchanged(taskId, controller.signal);
        // A stopped task shows as stopped at once, and its folder is looked at after.
        if (sent.type === "done" || sent.type === "failed")
          settled = await this.settleFolder(taskId, watch, controller.signal);
        // A research that ended its turn halfway goes on by itself. What it said then isn't the answer.
        // After Stop nothing goes on.
        const { aborted } = controller.signal;
        if ((sent.type === "message" || sent.type === "done") && !aborted) this.finishResearch(taskId);
        // A reply already waits for the next run, so this run's end isn't the task's: it stays running.
        if (sent.type === "done" && this.queued.has(taskId)) continue;
        // The user answered or decided while the agent was still writing its last words. Those words were written
        // before the reply, as a card is put up: shown as the answer, they would come after the user's decision and
        // read as the reply to it. They go into the activity as a note, and the next run's answer follows.
        const note = sent.type === "message" && this.queued.has(taskId) ? noteText(sent.text) : null;
        // Stop came while the end was being worked out: a research with work left is stopped, not finished.
        const cut = sent.type === "done" && aborted && researchLeft(this.mustGet(taskId)) !== null;
        const event: EngineEvent = note
          ? { type: "activity", kind: "note", target: note }
          : cut
            ? { type: "stopped" }
            : sent;
        // Words as they're written go straight to the window: saving the task for each would be a write per word.
        if (event.type === "text") {
          this.drafts.set(taskId, this.draft(taskId) + event.text);
          // The window missing a word can't fail the task: the whole answer still comes as a message.
          try {
            this.onText(taskId, event.text);
          } catch (err) {
            console.error(`Task ${taskId}: couldn't pass on the answer as it's written`, err);
          }
          continue;
        }
        if (event.type === "message") this.drafts.delete(taskId);
        // The words so far were a note between steps: the window starts the next words afresh, as the draft does.
        if (event.type === "activity" && event.kind === "note") {
          this.drafts.delete(taskId);
          try {
            this.onText(taskId, "", true);
          } catch (err) {
            console.error(`Task ${taskId}: couldn't pass on the note`, err);
          }
        }
        // Read the stored task each time, so an answer saved meanwhile isn't overwritten.
        task = this.save(applyEvent({ ...this.mustGet(taskId), interrupted: undefined }, event, this.now()));
      }
      await this.unlistUnchanged(taskId, controller.signal);
      // The stored task, not the last snapshot: a rename may have landed while the engine finished.
      const latest = this.mustGet(taskId);
      task =
        latest.status === "running" && !this.queued.has(taskId)
          ? this.save(applyEvent({ ...latest, interrupted: undefined }, { type: "done" }, this.now()))
          : latest;
    } catch (err) {
      await this.unlistUnchanged(taskId, controller.signal);
      const message = userMessage(err, this.language());
      // What the sandbox lacks goes on the task with the sentence, for the window's notice, and so does what the run
      // was started with, which Resume replays once it's fixed.
      const notReady = err instanceof SandboxNotReady ? err.readiness : undefined;
      const replay = notReady ? { sandboxRun: { followUp } } : {};
      const updateCli = err instanceof CliTooOld ? { updateCli: err.provider } : {};
      // A mark from an earlier failure goes: only this one's error says whether the Update button is the way out.
      const { updateCli: _earlier, ...current } = this.mustGet(taskId);
      task = current.interrupted
        ? this.save({
            ...current,
            status: "stopped",
            error: message,
            ...(notReady ? { sandboxNotReady: notReady } : {}),
            ...updateCli,
            ...replay,
            updatedAt: this.now(),
          })
        : this.save({
            ...applyEvent(
              current,
              {
                type: "failed",
                error: message,
                ...(notReady ? { sandboxNotReady: notReady } : {}),
                ...updateCli,
                ...(err instanceof Offline ? { hold: { why: "offline" as const } } : {}),
              },
              this.now(),
            ),
            ...replay,
          });
    } finally {
      if (!settled) await this.settleFolder(taskId, watch);
      watch.end();
      this.forgetWatches(taskId);
      this.running.delete(taskId);
      this.drafts.delete(taskId);
      this.ended.delete(taskId);
      release();
    }
    // A review or a last try the AI never heard of, as when the connection was gone, is still to be done.
    if (!reached && (task.status === "failed" || task.status === "stopped") && task.research?.phase === "running") {
      // As it is by now: its folder was looked at since, and the user may have renamed it.
      const latest = this.mustGet(taskId);
      if (latest.research) task = this.save({ ...latest, research: unheard(latest.research) });
    }
    this.log(
      task.status === "failed" ? "error" : "info",
      `Task ${taskId} run ended: ${task.status}`,
      task.error ? { error: task.error } : undefined,
    );
    const next = this.queued.get(taskId);
    this.queued.delete(taskId);
    if (next && task.status !== "stopped" && task.status !== "failed") this.launch(taskId, next.prompt, next.change);
    return task;
  }

  /** Starts the task without waiting for it. A failure the task couldn't record itself is logged, so it can't crash the app. */
  launch(taskId: string, followUp: string | null = null, change?: RunsOn | null): void {
    this.start(taskId, followUp, change).catch((err: unknown) => {
      console.error(`Task ${taskId} failed and its state couldn't be saved`, err);
      this.log("error", `Task ${taskId} failed and its state couldn't be saved`, err);
    });
  }

  /**
   * Starts a task the user saved for later, the way a new task starts: on what `pick` says (the middle choice when it
   * doesn't), with the engine's models as they are now, not as they were when it was saved. `prepare` readies the folder and gives the files the agent works on, such as a
   * quick edit's copies, which are made only now so a task never started leaves nothing behind. `check` looks at the
   * skills its text asks for, which may have been switched off or removed while it waited.
   */
  async startSaved(
    taskId: string,
    prepare: (task: Task) => Promise<string[]>,
    pick?: ModelPick,
    check: (task: Task) => Promise<{ text: string; skills: string[] }> = async ({ brief }) =>
      placeSkills(brief, null, null),
  ): Promise<Task> {
    const saved = this.mustGet(taskId);
    if (saved.status !== "draft") throw new UserError("error.alreadyStarted");
    if (this.starting.has(taskId)) throw new UserError("error.alreadyStarting");
    this.starting.add(taskId);
    try {
      return await this.prepareStart(
        async () => {
          // Before any copying, as for a new task: if the engine can't start, no folder or copies are left behind.
          const defaults = await this.defaults(pick);
          return { ...defaults, sent: await check(saved), attachments: await prepare(saved) };
        },
        ({ provider, auth, model, effort, sent, attachments }) => {
          // Read again: the task may have been renamed, or its project removed, while the files were copied.
          const task = this.mustGet(taskId);
          if (task.projectId && this.removing.has(task.projectId)) throw new UserError("error.noProject");
          const at = this.now();
          const { auth: _auth, ...rest } = task;
          // Its files may be copies now, and a chip in the brief names the file the agent works on.
          const moved = task.attachments.map((path, i): [string, string] => [path, attachments[i] ?? path]);
          const brief = placeMentions(sent.text, task.workdir, moved);
          const skills = joined(task.skills ?? [], sent.skills);
          this.save({
            ...rest,
            brief,
            ...(skills.length ? { skills } : {}),
            provider,
            ...(auth === "key" ? { auth: "key" as const } : {}),
            model,
            effort,
            choice: choiceOf(pick, { provider, auth, model }),
            attachments,
            // The brief is sent now, so that's when the message was written to the agent.
            messages: task.messages.map((m, i) => (i === 0 ? { ...m, text: brief, at } : m)),
            updatedAt: at,
          });
          this.launch(taskId);
          return this.mustGet(taskId);
        },
      );
    } finally {
      this.starting.delete(taskId);
    }
  }

  /**
   * Changes a task saved for later: its brief, project, folder and files, before anything has run. The title follows
   * the brief, as it does when a task is made, unless the user gave the task a name of their own. `skills` are those to
   * follow that the brief doesn't name: none after the user's own edit, whose box shows every one as a chip.
   */
  updateDraft(
    taskId: string,
    input: Pick<NewTask, "brief" | "projectId" | "workdir" | "skills" | "research"> & { attachments: string[] },
  ): Task {
    const task = this.mustGet(taskId);
    if (task.status !== "draft") throw new UserError("error.alreadyStarted");
    // A start under way is copying the files it read before this edit, and would run the old brief.
    if (this.starting.has(taskId)) throw new UserError("error.alreadyStarting");
    const brief = input.brief.trim();
    if (!brief && !input.attachments.length) throw new UserError("error.briefNeeded");
    if (input.projectId && this.removing.has(input.projectId)) throw new UserError("error.noProject");
    // A task keeps no mark of a rename, so a title other than the one its old brief gives counts as the user's.
    const title =
      task.title === taskTitle(task.brief, task.attachments) ? taskTitle(brief, input.attachments) : task.title;
    const at = this.now();
    const [first, ...rest] = task.messages;
    const { attachments: _old, research: _was, ...message } = first ?? { from: "user" as const, text: "", at };
    const { skills: _skills, research: _research, ...kept } = task;
    return this.save({
      ...kept,
      ...(input.skills?.length ? { skills: input.skills } : {}),
      ...(input.research ? { research: newResearch() } : {}),
      title,
      brief,
      projectId: input.projectId,
      workdir: input.workdir,
      attachments: input.attachments,
      messages: [
        {
          ...message,
          text: brief,
          ...(input.attachments.length ? { attachments: input.attachments } : {}),
          ...(input.research ? { research: true } : {}),
        },
        ...rest,
      ],
      updatedAt: at,
    });
  }

  /**
   * Moves a project's tasks saved for later to the folder the user chose again for it, along with the files attached
   * from inside the old folder and those the brief points to there, which moved with it. They haven't run, so nothing
   * else ties them to the old place. A task that ran keeps its folder, and one that is starting right now is left alone.
   */
  moveDrafts(projectId: string, from: string, to: string): void {
    for (const task of this.store.listProjectTasks(projectId)) {
      if (task.status !== "draft" || this.starting.has(task.id)) continue;
      const attachments = task.attachments.map((path) => (inside(from, path) ? join(to, relative(from, path)) : path));
      // From the old folder's chips to the same places in the new one.
      const brief = eachMention(placeMentions(task.brief, from), (path) => mentionText(wholePath(path, slashed(to))));
      const { skills, research } = task;
      this.updateDraft(task.id, { brief, projectId, workdir: to, attachments, skills, research: !!research });
    }
  }

  /** Marks a finished task's work as looked at, so it's no longer "to check". Its place in Recent stays where it was. */
  markReviewed(taskId: string): Task {
    const task = this.mustGet(taskId);
    if (task.status !== "done") throw new UserError("error.onlyDoneChecked");
    return task.reviewedAt ? task : this.save({ ...task, reviewedAt: this.now() });
  }

  /** Puts a finished task back among the ones to check. Its place in Recent stays where it was. */
  markUnreviewed(taskId: string): Task {
    const task = this.mustGet(taskId);
    if (task.status !== "done") throw new UserError("error.onlyDoneToCheck");
    if (!task.reviewedAt) return task;
    const { reviewedAt: _reviewed, ...rest } = task;
    return this.save(rest);
  }

  /**
   * Takes one answer per question in the round, and keeps each with its question for the task screen. Files attached
   * to the answers join the task's, so the agent may read them. `change` is the change of model the answer runs with.
   */
  answer(taskId: string, given: Answer[], files: string[] = [], change?: RunsOn | null): Task {
    const task = this.mustGet(taskId);
    if (!task.question) throw new UserError("error.noQuestion");
    const items = questionItems(task.question);
    if (given.length !== items.length) throw new Error("Send one answer per question");
    const answers = items.map((item, i) => answerFor(item, given[i] ?? "")).filter((a): a is Answer => a !== null);
    if (answers.length !== items.length) throw new Error("Send an answer that fits each question");
    const answer = answersText(task.question, answers);
    if (answer.length > BRIEF_MAX) throw new UserError("error.answersTooLong");
    const at = this.now();
    const answered = answeredOf(task.question, answers);
    const next = this.save({
      ...resume(task, at),
      attachments: joined(task.attachments, files),
      messages: [
        ...task.messages,
        { from: "user", text: answer, at, answers: answered, ...(files.length ? { attachments: files } : {}) },
      ],
    });
    this.log("info", `Task ${taskId} answered ${items.length === 1 ? "its question" : `${items.length} questions`}`, {
      files: files.length,
    });
    if (!this.engine.answer(taskId, task.question.id, withFiles(answer, files)))
      this.continueWith(
        taskId,
        withFiles(
          task.question.more?.length
            ? `My answers to your questions, each under its question:\n\n${answer}`
            : task.question.many
              ? `My answer to your question "${task.question.text}", where I could choose more than one:\n${answer}`
              : `My answer to your question "${task.question.text}": ${answer}`,
          files,
        ),
        change === undefined ? (next.next ?? null) : change,
      );
    return next;
  }

  /**
   * Sends the user's reply to an agent that ended its turn to wait for it, now or once the turn has ended. `change` is
   * the change of model the reply brings with it, or null for none.
   */
  private continueWith(taskId: string, prompt: string, change: RunsOn | null): void {
    if (this.running.has(taskId)) this.queued.set(taskId, { prompt, change });
    else this.launch(taskId, prompt, change);
  }

  /** Has a deep research whose turn is ending with work left do another run, unless a reply already starts one. */
  private finishResearch(taskId: string): void {
    if (this.queued.has(taskId)) return;
    const task = this.mustGet(taskId);
    const left = researchLeft(task);
    if (!left || !task.research) return;
    const { research } = task;
    this.save({ ...task, research: sentBack(research, left) });
    this.log("info", `Task ${taskId}: its research goes on, for its ${left}`);
    this.queued.set(taskId, { prompt: leftNote(left, research), change: null, back: true });
  }

  /**
   * Carries on with a task that stopped when Tost Work closed. With a conversation to go back to, the agent is told why
   * it stopped; without one, the brief runs again from the start. A run the sandbox check stopped never reached its AI,
   * so it runs again with exactly what it was started with. A change of model waiting on the task counts from here, so
   * a task its AI can't carry on with can go on with the other one.
   */
  resume(taskId: string, change: RunsOn | null = this.mustGet(taskId).next ?? null): Task {
    const task = this.mustGet(taskId);
    if (this.running.has(taskId)) throw new UserError("error.anyStillWorking");
    if (!task.interrupted && !task.sandboxNotReady) throw new UserError("error.onlyInterrupted");
    // A run started now could write to a file the restore is about to put back.
    if (this.restoring.has(taskId)) throw new UserError("error.waitRestore");
    if (this.moving.has(taskId)) throw new UserError("error.moving");
    const { sessionId, handover } = change ? movedTo(task, change) : task;
    const cutShort = sessionId ? RESUME_PROMPT : handover ? RESUME_HANDED : null;
    const prompt = task.sandboxRun
      ? task.sandboxRun.followUp === RESUME_PROMPT
        ? cutShort
        : task.sandboxRun.followUp
      : task.interrupted
        ? cutShort
        : lastMessageToRun(task);
    this.launch(taskId, prompt, change);
    return task;
  }

  /**
   * Has the task's AI summarise the conversation now (#168). The task keeps its status and its place in Recent, since
   * nothing is done for it, and counts as working meanwhile, so nothing else starts on it and Stop ends it.
   */
  async summarise(taskId: string): Promise<SummaryOutcome> {
    return (await this.shorten(taskId)).outcome;
  }

  /** `stopped` says whether Stop came, which can be as the summary ended. */
  private async shorten(taskId: string): Promise<{ outcome: SummaryOutcome; stopped: boolean }> {
    this.refuseHeld();
    const task = this.mustGet(taskId);
    if (this.running.has(taskId)) throw new UserError("error.anyStillWorking");
    if (this.restoring.has(taskId)) throw new UserError("error.waitRestore");
    if (this.moving.has(taskId)) throw new UserError("error.moving");
    if (!this.engine.summarise || !canSummarise(task)) throw new UserError("error.cantSummarise");
    this.mayRun(task);
    const controller = new AbortController();
    let release = () => {};
    this.running.set(taskId, controller);
    this.ended.set(taskId, new Promise<void>((resolve) => (release = resolve)));
    try {
      this.save({ ...task, summarising: true });
      const outcome = await this.engine.summarise(task, controller.signal, (event) => {
        // The stored task: a rename may have landed meanwhile.
        const now = this.mustGet(taskId);
        this.save({ ...applyEvent(now, event, this.now()), updatedAt: now.updatedAt });
      });
      this.log("info", `Task ${taskId}: the user asked for a summary of its conversation: ${outcome}`);
      return { outcome, stopped: controller.signal.aborted };
    } finally {
      this.running.delete(taskId);
      this.ended.delete(taskId);
      const { summarising: _over, ...rest } = this.mustGet(taskId);
      this.save(rest);
      release();
    }
  }

  /**
   * Tries again a task whose conversation got too long: it's summarised once more, then the AI goes on in it. A change
   * of model waits for the user's next message, because another AI couldn't open the conversation just shortened.
   */
  async retryShorter(taskId: string): Promise<SummaryOutcome> {
    if (!this.mustGet(taskId).contextFull) throw new UserError("error.cantSummarise");
    const { outcome, stopped } = await this.shorten(taskId);
    // The AI would stop at the same point again.
    if (outcome === "nothing") throw new UserError("error.summaryFull");
    if (outcome !== "done") return outcome;
    const task = this.mustGet(taskId);
    if (stopped) {
      // The conversation is short now, so there's nothing left to try again: the user's next message goes on.
      const { contextFull: _shorter, ...rest } = task;
      this.save(applyEvent({ ...rest, error: null }, { type: "stopped" }, this.now()));
      return "stopped";
    }
    this.launch(taskId, shortenedPrompt(task), null);
    return outcome;
  }

  /**
   * Makes the task that carries on from this one, whose conversation got too long, saved for later: the same request,
   * for the user to change before it starts, and the files and the record of the conversation, which its first prompt
   * carries. This one stays as it is. One made before and not started yet comes back instead of a second. `carry`
   * copies a quick edit's files into the new task's folder.
   */
  continueInNew(taskId: string, carry: (task: Task) => Promise<Carried>): Promise<Task> {
    const making = this.continuing.get(taskId) ?? this.makeNext(taskId, carry);
    this.continuing.set(taskId, making);
    return making.finally(() => this.continuing.delete(taskId));
  }

  private async makeNext(taskId: string, carry: (task: Task) => Promise<Carried>): Promise<Task> {
    const still = () => {
      if (this.running.has(taskId)) throw new UserError("error.anyStillWorking");
      if (this.restoring.has(taskId)) throw new UserError("error.waitRestore");
      if (this.moving.has(taskId)) throw new UserError("error.moving");
      return this.mustGet(taskId);
    };
    const before = still();
    if (before.status === "draft") throw new UserError("error.startFirst");
    const waiting = this.store.listAllTasks().find((t) => t.status === "draft" && t.continues?.task === taskId);
    if (waiting) return waiting;
    const carried = before.projectId ? null : await carry(before);
    try {
      const task = still();
      // Moved into a project while its files were copied.
      if (task.projectId !== before.projectId) throw new UserError("error.moving");
      return this.saveNext(task, carried);
    } catch (err) {
      await carried?.undo();
      throw err;
    }
  }

  private saveNext(old: Task, carried: Carried | null): Task {
    const workdir = carried?.workdir ?? this.projectNow(old.projectId ?? "").folder;
    // Each chip names its file by the whole path first, so it still leads there from the new folder.
    const placed = (text: string) =>
      placeMentions(
        eachMention(text, (path) => mentionText(wholePath(path, slashed(old.workdir)))),
        workdir,
        carried?.moved,
      );
    const task = {
      ...old,
      messages: old.messages.map((m) => (m.from === "user" ? { ...m, text: placed(m.text) } : m)),
    };
    const continues = continuation(task, carried?.moved ?? null);
    const next = this.create(
      {
        projectId: old.projectId,
        brief: placed(old.brief),
        workdir,
        // A quick edit's are its copies, what it made first. The rest of them are in the folder, and named in the record.
        attachments: (carried?.moved.map(([, to]) => to) ?? old.attachments).slice(0, ATTACH_MAX),
        skills: old.skills,
        research: researchOpen(old),
      },
      {
        continues,
        ...(carried ? {} : { files: continues.made.map((path) => ({ path, kind: "update", role: "used" })) }),
      },
    );
    this.closeSummaryHint(old.id);
    return next;
  }

  /** The user closed the suggestion to go on in a new task, which comes once per task. */
  closeSummaryHint(taskId: string): Task {
    return this.save({ ...this.mustGet(taskId), summaryHintClosed: true });
  }

  /** The task, when a run can start on it now: it isn't working, waiting for an answer or having its files handled. */
  private mayRunAgain(taskId: string): Task {
    const task = this.mustGet(taskId);
    if (this.running.has(taskId)) throw new UserError("error.anyStillWorking");
    // A run started now could write to a file the restore is about to put back.
    if (this.restoring.has(taskId)) throw new UserError("error.waitRestore");
    if (this.moving.has(taskId)) throw new UserError("error.moving");
    if (task.question || task.approval) throw new UserError("error.waitingAnswer");
    if (task.status === "draft") throw new UserError("error.startFirst");
    return task;
  }

  /**
   * Runs a deep research (#124) with a message of Tost Work's own, once `change` has put its state right. Nothing is
   * saved when the task can't run now, or when `change` throws.
   */
  runResearch(
    taskId: string,
    prompt: string,
    change: (research: Research) => Research,
    to: RunsOn | null = this.mustGet(taskId).next ?? null,
  ): Task {
    const task = this.mayRunAgain(taskId);
    if (!task.research) throw new UserError("error.noResearch");
    const at = this.now();
    // The plan waited for the user, or the research for its limit: neither was work.
    const waited = [...(task.waited ?? []), { from: task.updatedAt, to: at }];
    this.save({ ...task, research: change(task.research), waited, updatedAt: at });
    this.launch(taskId, prompt, to);
    return this.mustGet(taskId);
  }

  /** Changes a deep research that isn't being worked on, such as its plan. Its place in Recent stays where it was. */
  saveResearch(taskId: string, change: (task: Task & { research: Research }) => Task): Task {
    const task = this.mustGet(taskId);
    if (!task.research) throw new UserError("error.noResearch");
    if (this.running.has(taskId)) throw new UserError("error.anyStillWorking");
    return this.save(change({ ...task, research: task.research }));
  }

  /**
   * Adds the user's next instruction to a task that isn't working, with any files attached to it. Call `launch` with
   * `withFiles(text, files)` to run it. `asResearch` starts a deep research with it. `skills` are the ones the message
   * asks for, which apply from here on beside those chosen before.
   */
  followUp(taskId: string, text: string, files: string[] = [], asResearch = false, skills: string[] = []): Task {
    const task = this.mayRunAgain(taskId);
    const starts = asResearch && mayResearch(task);
    // What the user writes goes ahead of what held a research up.
    const research = starts ? newResearch() : task.research && goingOn(task.research);
    const at = this.now();
    // The line that says the folder was put back stays in the conversation, above this message.
    const { restored } = task.folder ?? {};
    const left = restored?.failed?.map((f) => f.path);
    const folderBack = restored && task.folder ? { to: task.folder.at, ...(left ? { left } : {}) } : null;
    return this.save({
      // The old review checked the old brief, so it goes until the agent writes a new one. The new run's work hasn't
      // been looked at yet either.
      ...unreviewed(task),
      ...(research ? { research } : {}),
      ...(skills.length ? { skills: chosenAlso(task.skills ?? [], skills) } : {}),
      review: null,
      error: null,
      attachments: joined(task.attachments, files),
      messages: [
        ...task.messages,
        {
          from: "user",
          text,
          at,
          followUp: true,
          ...(files.length ? { attachments: files } : {}),
          ...(folderBack ? { folderBack } : {}),
          ...(starts ? { research: true } : {}),
        },
      ],
      updatedAt: at,
    });
  }

  /**
   * Carries out the user's decision on an overwrite or delete, then tells the engine. Allowed overwrites keep a copy
   * first and allowed deletions go to the Trash, both done here so they don't depend on the agent.
   */
  async decide(taskId: string, decision: Decision): Promise<Task> {
    const task = this.mustGet(taskId);
    const approval = task.approval;
    if (!approval) throw new UserError("error.noDecision");
    if (this.deciding.has(taskId)) throw new UserError("error.deciding");
    if (this.restoring.has(taskId)) throw new UserError("error.waitRestore");
    this.checkFolderFree(task);
    // A delete has no new name to save under, so dropping the change is the same as keeping the files.
    const choice: Decision = approval.action === "delete" && decision === "discard" ? "refuse" : decision;
    const allow = choice === "allow";
    this.deciding.add(taskId);
    try {
      const kept: KeptCopy[] = [];
      const trashed: string[] = [];
      // What the user allowed is the agent's change, so putting the folder back undoes it.
      const working = this.watchOf(taskId);
      const deleted = working ?? new Watch(task.workdir);
      // Files in the Trash are gone from the task too, whatever the engine reports next, and even after a Stop. A file
      // with a kept copy is listed as changed straight away, so its earlier version can be restored even when the
      // agent never reports the file, or reports it as new.
      const record = (t: Task) => {
        let next = t;
        for (const path of trashed)
          next = applyEvent(next, { type: "file", change: { path, kind: "delete", role: "made" } }, this.now());
        next = { ...next, kept: [...(next.kept ?? []), ...kept] };
        for (const { path } of kept)
          next = applyEvent(next, { type: "file", change: { path, kind: "update", role: "made" } }, this.now());
        return next;
      };
      if (allow) {
        try {
          for (const path of approval.paths) {
            if (approval.done?.includes(path)) continue;
            try {
              if (approval.action === "delete") {
                await this.guard.trash(task, path);
                deleted.name(path);
                trashed.push(path);
              } else {
                kept.push(await this.guard.keep(task, path, "overwrite"));
                working?.name(path);
              }
            } catch (err) {
              // A file that isn't there has nothing to delete or keep a copy of: the decision still holds for it. One
              // the task made is recorded as deleted, so the task stops listing a file that's gone.
              if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
              // A link whose target is gone is still an entry on disk, so it isn't skipped as missing.
              const entry = await lstat(path).catch((statErr: NodeJS.ErrnoException) => {
                if (statErr.code === "ENOENT") return null;
                throw statErr;
              });
              if (entry) throw err;
              if (approval.action === "delete" && task.files.some((f) => f.path === path)) trashed.push(path);
            }
          }
        } catch (err) {
          // What was done before the failure stays recorded: a file already in the Trash, a copy already kept.
          if (trashed.length || kept.length) {
            const latest = record(this.mustGet(taskId));
            const handled = [...(approval.done ?? []), ...trashed, ...kept.map((k) => k.path)];
            // A retry of the same approval skips what's done; a file already in the Trash can't be trashed again.
            const pending = latest.approval?.id === approval.id ? { ...approval, done: handled } : latest.approval;
            this.save({ ...latest, approval: pending, updatedAt: this.now() });
          }
          throw err;
        }
      }
      if (trashed.length && !this.running.has(taskId)) {
        // The run that asked is over, so what it changed is worked out by now, or is first.
        await this.settleLeft(taskId);
        deleted.end();
        this.watches.push({ taskId, watch: deleted });
        await this.settleFolder(taskId, deleted);
      }
      const listed = new Map(kept.map(({ path }) => [path, this.mustGet(taskId).files.find((f) => f.path === path)]));
      const current = record(this.mustGet(taskId));
      // Stop can land while the copies or the Trash are being done. Then the task stays as it is, with the copies
      // recorded, rather than going back to running with nothing running it.
      if (current.status !== "needs-you" || current.approval?.id !== approval.id)
        return allow ? this.save({ ...current, updatedAt: this.now() }) : current;
      const next = this.save(resume(current, this.now()));
      this.log("info", `Task ${taskId}: the user decided "${choice}" on the ${approval.action}`, {
        paths: approval.paths,
      });
      this.watchOf(taskId)?.carryOn();
      const live = this.engine.decide(taskId, approval.id, choice);
      if (kept.length) {
        const waiting = this.unconfirmed.get(taskId) ?? [];
        for (const copy of kept) waiting.push({ kept: copy, listed: listed.get(copy.path), next: !live });
        this.unconfirmed.set(taskId, waiting);
      }
      // A decision isn't a message, and only the AI that asked knows the change it's about: it carries on.
      if (!live) this.continueWith(taskId, decisionNote(approval, choice), null);
      return next;
    } finally {
      this.deciding.delete(taskId);
    }
  }

  /**
   * At a run's end, takes back the listing and the copy of each file the user let the run replace that still holds
   * what its copy holds, such as when the patch didn't apply: "Changed by this task" lists only files that changed.
   * The helper compares them (see sameAsCopies), so a drive that doesn't answer holds the run's end up for
   * FOLDER_ANSWER_MS at most, and Stop ends the comparison at once. A file that can't be compared stays listed, with
   * its copy: a link in its place, a file that can't be read, the time running out, or Stop, which also skips the
   * comparison after a stopped run.
   */
  private async unlistUnchanged(taskId: string, signal: AbortSignal): Promise<void> {
    const waiting = this.unconfirmed.get(taskId) ?? [];
    const later = waiting.filter((u) => u.next);
    if (later.length) this.unconfirmed.set(taskId, later);
    else this.unconfirmed.delete(taskId);
    const now = waiting.filter((u) => !u.next);
    if (!now.length || signal.aborted) return;
    try {
      const { workdir } = this.mustGet(taskId);
      const same = await sameAsCopies(
        workdir,
        now.map((u) => [u.kept.path, u.kept.copy]),
        signal,
      );
      const unchanged = now.filter((_, at) => same[at]);
      if (!unchanged.length) return;
      const task = this.mustGet(taskId);
      const copies = new Set(unchanged.map((u) => u.kept.copy));
      let files = task.files;
      for (const { kept, listed } of unchanged)
        files = listed
          ? files.map((f) => (f.path === kept.path ? listed : f))
          : files.filter((f) => f.path !== kept.path);
      this.save({ ...task, files, kept: (task.kept ?? []).filter((k) => !copies.has(k.copy)), updatedAt: this.now() });
      for (const { kept } of unchanged) await this.guard.drop(kept);
    } catch (err) {
      if (!signal.aborted) this.log("warn", `Task ${taskId}: couldn't check the files the user let it replace`, err);
    }
  }

  /** Throws while another task's folder restore is at work on the same files, which it has copied and checked by then. */
  private checkFolderFree(task: Task): void {
    if ([...this.restoringFolders.values()].some((r) => overlap(r.folder, task.workdir)))
      throw new UserError("error.folderBusy");
  }

  /** Puts back the newest kept copy of a file. The version it replaces is kept too, so restoring can be undone. */
  async restore(taskId: string, path: string): Promise<Task> {
    const task = this.mustGet(taskId);
    if (this.running.has(taskId)) throw new UserError("error.waitFinishRestore");
    if (this.restoring.has(taskId)) throw new UserError("error.restoring");
    this.checkFolderFree(task);
    // It would save the task again after its project's records are gone.
    if (task.projectId && this.removing.has(task.projectId)) throw new UserError("error.projectRemoving");
    // Stop can end the run while a decision still copies or trashes files; the restore waits for it.
    if (this.deciding.has(taskId)) throw new UserError("error.waitDecision");
    if (this.moving.has(taskId)) throw new UserError("error.moving");
    const latest = (task.kept ?? []).filter((k) => k.path === path).at(-1);
    if (!latest) throw new UserError("error.noKeptCopy");
    if (latest.removed) throw new UserError("error.versionRemoved");
    this.restoring.add(taskId);
    try {
      // A copy that went some other way, such as by hand: the row says so from now on, and nothing is replaced.
      if (await this.guard.missing(latest)) {
        const now = this.mustGet(taskId);
        const kept = now.kept?.map((k) => (k.copy === latest.copy ? { ...k, removed: true } : k));
        this.save({ ...now, kept });
        throw new UserError("error.versionRemoved");
      }
      // The version being replaced is kept so Undo can bring it back. A file removed since has nothing to keep.
      const current = await this.guard.keep(task, path, "restore").catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return null;
        throw err;
      });
      await this.guard.restore(task, latest);
      // Read the task again: it may have changed while the files were copied.
      const fresh = this.mustGet(taskId);
      if (current) return this.save({ ...fresh, kept: [...(fresh.kept ?? []), current], updatedAt: this.now() });
      // The file was gone, so it's simply back: there's nothing an Undo could bring back in its place.
      return this.save({
        ...fresh,
        kept: fresh.kept?.map((k) => (k.copy === latest.copy ? { ...k, back: true } : k)),
        files: fresh.files.map((f) => (f.path === path && f.kind === "delete" ? { ...f, kind: "update" } : f)),
        updatedAt: this.now(),
      });
    } finally {
      this.restoring.delete(taskId);
    }
  }

  /** The notes of the task's run, while it works. */
  private watchOf(taskId: string): Watch | undefined {
    return this.running.has(taskId) ? this.watches.findLast((w) => w.taskId === taskId)?.watch : undefined;
  }

  /** Notes what an event says about who changes the folder. Yes when it says nothing else. */
  private watched(taskId: string, watch: Watch, event: EngineEvent): boolean {
    if (event.type === "command") watch.command(event.on, event.at);
    else if (event.type === "approval") watch.pause();
    else if (event.type === "withdrawn") watch.carryOn();
    // A file a command named, which anyone working in the folder can have changed: with another task there, only the
    // time it changed tells whose it is.
    else if (event.type === "kept") {
      if (!this.rivals(taskId, watch.work).length) watch.name(event.copy.path);
    }
    // One found by comparing the folder at the end isn't named by the agent: anyone can have changed it.
    else if (event.type === "file" && !event.unkept && !event.found && event.change.role === "made") {
      watch.name(event.change.path);
      if (event.from) watch.name(event.from);
    } else return false;
    this.noteWork(taskId, watch);
    return event.type === "command";
  }

  /** The notes being written now, and the run whose notes have changed since. A new run may have begun by then. */
  private noting = new Map<string, Watch | null>();

  /** Writes a run's notes to disk, so they outlive a crash. One write at a time, and the last one has them all. */
  private noteWork(taskId: string, watch: Watch): void {
    const task = this.mustGet(taskId);
    if (!this.snapshots || !task.folder?.dir) return;
    if (this.noting.has(taskId)) {
      this.noting.set(taskId, watch);
      return;
    }
    this.noting.set(taskId, null);
    this.snapshots
      .note(task, watch.work)
      .catch((err: unknown) => this.log("warn", `Task ${taskId}: couldn't note what it changes`, err))
      .finally(() => {
        const again = this.noting.get(taskId);
        this.noting.delete(taskId);
        // Not for a run that has ended: the task may have a newer copy by now, for another run.
        if (again && again === this.watchOf(taskId)) this.noteWork(taskId, again);
      });
  }

  /** Drops the notes no run can need any more: those of runs that ended before every run still working began. */
  private forgetWatches(ending: string): void {
    const working = this.watches.filter((w) => w.watch.work.to === undefined && w.taskId !== ending);
    const oldest = Math.min(...working.map((w) => w.watch.work.from));
    this.watches = this.watches.filter(({ watch: { work } }) => work.to === undefined || work.to >= oldest);
  }

  /** The other tasks' runs in the same folder that were working during this one. */
  private rivals(taskId: string, work: Work): Work[] {
    return this.watches
      .filter((w) => w.taskId !== taskId && overlap(w.watch.work.folder, work.folder))
      .map((w) => w.watch.work)
      .filter((w) => w.to === undefined || w.to >= work.from);
  }

  /**
   * Copies the task's folder as it is before the agent touches it (#31). A run that carries on with the same message,
   * as after an answer, keeps going back to before that message. A folder that can't be copied doesn't stop the task:
   * it says why it can't be restored. No when Stop came first.
   */
  private async copyFolder(taskId: string, watch: Watch, signal: AbortSignal): Promise<boolean> {
    const { snapshots } = this;
    const { projectId, research, folder: copied } = this.mustGet(taskId);
    if (!snapshots || projectId === null) return true;
    // Only preparing a research's plan changes nothing, and the user waits for the card: the copy comes with the start.
    if (research?.phase === "plan" && !copied) return true;
    // What the last run or restore left unsettled comes first, and so does a restore in the same folder.
    const busy = [...this.restoringFolders.values()].filter((r) => overlap(r.folder, watch.work.folder));
    const before = Promise.all([this.settleLeft(taskId), ...busy.map((r) => r.done)]);
    const ready = await untilStop(before, signal);
    if (!ready) return false;
    let task = this.mustGet(taskId);
    const { folder } = task;
    // A new copy would replace the only one that can still finish what was cut short.
    if (folder?.doing && !ready[0]) throw new UserError("error.folderNotAnswering", { folder: task.workdir });
    if (folder?.restored) {
      const left = [...(folder.restored.failed ?? []).map((f) => f.path), ...(folder.restored.stays ?? [])];
      const untold = left.map((path) => (inside(task.workdir, path) ? relative(task.workdir, path) : path));
      task = this.save({ ...task, files: rolledBack(task, folder), folderBackUntold: untold });
    }
    const msg = lastInstruction(task.messages);
    const at = task.messages[msg]?.at ?? task.createdAt;
    const carry =
      !!folder?.dir &&
      folder.msg === msg &&
      !folder.removed &&
      !folder.restored &&
      !folder.doing &&
      folder.changed !== undefined &&
      !(await snapshots.missing(task));
    const files = carry ? folder.files : task.files;
    // From here on, so the other tasks in the folder know of this one, and what changes during the copy is looked at.
    this.watches.push({ taskId, watch });
    const others = this.store
      .listAllTasks()
      .filter((t) => t.id !== taskId && t.workdir === task.workdir)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .flatMap((t) => snapshots.place(t) ?? [])
      .slice(0, 2);
    try {
      const taking = snapshots.take(task, { carry, others, signal });
      if (await takesLong(taking))
        this.save(applyEvent(this.mustGet(taskId), { type: "activity", kind: "folder" }, this.now()));
      const copy = await taking;
      this.save({ ...this.mustGet(taskId), folder: { msg, at, ...copy, files } });
      return true;
    } catch (err) {
      if (!signal.aborted) throw err;
      // Nothing has run, so with an earlier message's copy gone there's still nothing to undo.
      if (!carry) {
        await snapshots.forget(task).catch((left: unknown) => this.log("warn", "An old copy of a folder stays", left));
        this.save({ ...this.mustGet(taskId), folder: { msg, at, files, changed: 0 } });
      }
      return false;
    }
  }

  /**
   * Works out what the run changed in the folder, once it ended, and gives each file of the user's it changed or
   * deleted in a way the app couldn't see coming an earlier version of its own. No when it couldn't, as when Stop came
   * or the folder doesn't answer: the task then can't be restored until `settleLeft` works it out.
   */
  private async settleFolder(taskId: string, watch: Watch | Work, signal?: AbortSignal, rivals?: Work[]) {
    const { snapshots } = this;
    const work = watch instanceof Watch ? watch.work : watch;
    try {
      for (let known = -1; known !== work.named.size; ) {
        const task = this.mustGet(taskId);
        if (!snapshots || !task.folder?.dir || task.folder.removed) return true;
        // A deletion the user allows meanwhile is noted while the folder is compared: then it's compared again.
        known = work.named.size;
        const { changed, recovered } = await snapshots.settle(task, work, rivals ?? this.rivals(taskId, work), signal);
        const latest = this.mustGet(taskId);
        if (!latest.folder) return true;
        const had = new Set(recovered.map((r) => r.path));
        const unkept = latest.unkept?.filter((path) => !had.has(path));
        const { unkept: _all, reviewedBefore, ...rest } = latest;
        this.save({
          ...rest,
          // What was reviewed before this run isn't all there is to look at any more.
          ...(reviewedBefore && !changed ? { reviewedBefore } : {}),
          ...(unkept?.length ? { unkept } : {}),
          folder: { ...latest.folder, changed },
          files: [
            ...latest.files.filter((f) => !had.has(f.path)),
            ...recovered.map(({ path, kind }) => ({ path, kind, role: "made" as const })),
          ],
          ...(recovered.length ? { kept: [...(latest.kept ?? []), ...recovered.map((r) => r.copy)] } : {}),
        });
      }
      return true;
    } catch (err) {
      if (!signal?.aborted) this.log("warn", `Task ${taskId}: couldn't tell what it changed in its folder`, err);
      return false;
    }
  }

  /**
   * Works out what a run or a restore that was cut short did, as when the app closed during it. Reads only. No when it
   * couldn't for now, as with a folder on a drive that isn't there.
   */
  private settleLeft(taskId: string): Promise<boolean> {
    const under = this.settling.get(taskId);
    if (under) return under;
    const work = this.settleNow(taskId).finally(() => this.settling.delete(taskId));
    this.settling.set(taskId, work);
    return work;
  }

  private async settleNow(taskId: string): Promise<boolean> {
    const { snapshots } = this;
    const task = this.mustGet(taskId);
    const { folder } = task;
    if (!snapshots || !folder?.dir || folder.removed) return true;
    try {
      if (await snapshots.missing(task)) {
        this.save({ ...task, folder: { ...folder, removed: true } });
        return true;
      }
      if (folder.changed === undefined) {
        const last = this.watches.findLast((w) => w.taskId === taskId)?.watch.work;
        const others = last
          ? undefined
          : this.store
              .listAllTasks()
              .filter((t) => t.id !== taskId && t.folder?.dir && !t.folder.removed && overlap(t.workdir, task.workdir));
        const noted = await Promise.all((others ?? []).map((t) => snapshots.noted(t)));
        await this.settleFolder(taskId, last ?? (await snapshots.noted(task)), undefined, others && noted);
      } else if (folder.doing) {
        const restored = await snapshots.recover(task);
        const { doing: _cut, restored: _before, ...rest } = this.mustGet(taskId).folder ?? folder;
        this.save({ ...this.mustGet(taskId), folder: { ...rest, ...(restored ? { restored } : {}) } });
      }
      return true;
    } catch (err) {
      this.log("warn", `Task ${taskId}: couldn't tell what was changed in its folder before Tost Work closed`, err);
      // Notes that a power cut left broken never get better, and mustn't hold the task up for good.
      return err instanceof SyntaxError;
    }
  }

  /** When the app starts: works out what the runs and restores it closed during did to their folders. */
  async settleFolders(): Promise<void> {
    for (const { id, folder } of this.store.listAllTasks())
      if (folder?.dir && !folder.removed && (folder.doing || folder.changed === undefined) && !this.running.has(id))
        await this.settleLeft(id);
  }

  /** The task, once its folder can be put back now. Throws the reason when it can't. */
  private async restorable(taskId: string): Promise<{ task: Task; snapshots: Snapshots }> {
    const check = () => {
      const task = this.mustGet(taskId);
      if (this.running.has(taskId) || this.queued.has(taskId) || busyStatus(task.status))
        throw new UserError("error.waitFinishRestore");
      if (this.restoring.has(taskId)) throw new UserError("error.restoring");
      // It would save the task again after its project's records are gone.
      if (task.projectId && this.removing.has(task.projectId)) throw new UserError("error.projectRemoving");
      if (this.deciding.has(taskId)) throw new UserError("error.waitDecision");
      if (task.folder?.removed) throw new UserError("error.folderRemoved");
      if (!this.snapshots || !task.folder?.dir || task.folder.msg !== lastInstruction(task.messages))
        throw new UserError("error.folderNoCopy");
      // Another task's agent reads and writes the same files, and would take what comes back for its own work.
      for (const id of new Set([...this.running.keys(), ...this.deciding, ...this.restoring])) {
        const other = this.store.getTask(id);
        if (other && overlap(other.workdir, task.workdir)) throw new UserError("error.folderBusy");
      }
      return { task, snapshots: this.snapshots };
    };
    check();
    await this.settleLeft(taskId);
    const ready = check();
    if (ready.task.folder?.doing || ready.task.folder?.changed === undefined)
      throw new UserError("error.folderNotAnswering", { folder: ready.task.workdir });
    return ready;
  }

  /** Whether another task in the same folder lists the file as changed, and worked since this one's message. */
  private elsewhere(task: Task): (path: string) => boolean {
    const others = this.store
      .listAllTasks()
      .filter((t) => t.id !== task.id && t.updatedAt > (task.folder?.at ?? "") && overlap(t.workdir, task.workdir));
    return (path) => others.some((t) => t.files.some((f) => f.path === path && f.role === "made"));
  }

  /** What putting the folder back would do now, for the card that asks first. */
  async folderPlan(taskId: string): Promise<FolderPlan> {
    const { task, snapshots } = await this.restorable(taskId);
    return snapshots.plan(task, this.elsewhere(task));
  }

  /** Puts the folder back as it was before the user's last message (#31). The task says what came back and what didn't. */
  restoreFolder(taskId: string): Promise<Task> {
    return this.changeFolder(taskId, "restore", async (task, snapshots) => ({
      restored: await snapshots.restore(task, this.elsewhere(task)),
    })).then(({ task }) => task);
  }

  /** Undoes the restore. `stayed` are the files it left alone, with why. */
  undoFolder(taskId: string): Promise<{ task: Task; stayed: { path: string; why: FolderFailure }[] }> {
    return this.changeFolder(taskId, "undo", (task, snapshots) => snapshots.undo(task));
  }

  private async changeFolder(
    taskId: string,
    doing: "restore" | "undo",
    work: (
      task: Task,
      snapshots: Snapshots,
    ) => Promise<{ restored?: FolderCopy["restored"]; stayed?: { path: string; why: FolderFailure }[] }>,
  ): Promise<{ task: Task; stayed: { path: string; why: FolderFailure }[] }> {
    const { task, snapshots } = await this.restorable(taskId);
    const { folder } = task;
    // A second restore only finishes one that left something behind.
    if (!folder || (doing === "undo" ? !folder.restored : folder.restored && !folder.restored.failed))
      throw new UserError("error.folderNoCopy");
    let release = () => {};
    this.restoring.add(taskId);
    this.restoringFolders.set(taskId, {
      folder: task.workdir,
      done: new Promise<void>((resolve) => (release = resolve)),
    });
    try {
      // Saved first, so a crash from here on is found when the app starts again.
      this.save({ ...task, folder: { ...folder, doing } });
      const { restored, stayed = [] } = await work(task, snapshots);
      const { doing: _done, restored: _before, ...rest } = this.mustGet(taskId).folder ?? folder;
      const saved = this.save({
        ...this.mustGet(taskId),
        folder: { ...rest, ...(restored ? { restored } : {}) },
        updatedAt: this.now(),
      });
      this.log("info", `Task ${taskId}: ${doing === "undo" ? "the restore was undone" : "the folder was restored"}`, {
        ...(restored ? { back: restored.back.length, trashed: restored.trashed.length, failed: restored.failed } : {}),
        ...(stayed.length ? { stayed } : {}),
      });
      return { task: saved, stayed };
    } catch (err) {
      // What it did before it failed is on disk: the task says so, now or when the folder answers again.
      await this.settleLeft(taskId);
      throw err;
    } finally {
      this.restoring.delete(taskId);
      this.restoringFolders.delete(taskId);
      release();
    }
  }

  /**
   * Whether the task's earlier versions must stay (#32): it's working, waiting for the user or still to check, or it
   * stopped only because Tost Work closed, and Resume carries on. So does a task about to change its files.
   */
  keepsVersions(task: Task): boolean {
    return (
      busyStatus(task.status) ||
      toReview(task) ||
      !!task.interrupted ||
      // A restore or an undo that was cut short needs its copy until it's known what it did.
      !!task.folder?.doing ||
      this.running.has(task.id) ||
      this.queued.has(task.id) ||
      this.deciding.has(task.id) ||
      this.restoring.has(task.id) ||
      this.moving.has(task.id) ||
      // The next run may still make a change the user allowed, and it won't ask or copy the file again.
      this.unconfirmed.get(task.id)?.some((u) => u.next) ||
      this.starting.has(task.id) ||
      (task.projectId !== null && this.removing.has(task.projectId))
    );
  }

  /**
   * Notes on the task that these copies, by file name, are about to be deleted, so its files stop offering Restore. No,
   * when the task must keep them after all. A task that was deleted has nothing to note.
   */
  versionsGoing(taskId: string, names: Set<string>): boolean {
    const task = this.store.getTask(taskId);
    if (!task) return true;
    if (this.keepsVersions(task)) return false;
    const files = task.kept?.some((k) => !k.removed && names.has(basename(k.copy)));
    const folder = task.folder?.dir && !task.folder.removed && names.has(task.folder.dir);
    if (files || folder)
      this.save({
        ...task,
        ...(files ? { kept: task.kept?.map((k) => (names.has(basename(k.copy)) ? { ...k, removed: true } : k)) } : {}),
        ...(folder && task.folder ? { folder: { ...task.folder, removed: true } } : {}),
      });
    return true;
  }

  /** Gives the task a name of the user's choosing. Its place in Recent stays where it was. */
  rename(taskId: string, title: string): Task {
    const name = title.trim();
    if (!name) throw new UserError("error.taskName");
    return this.save({ ...this.mustGet(taskId), title: name });
  }

  /**
   * Changes what a started task runs on from the user's next message. A run under way keeps its model. The three
   * choices stay on the AI the task is on now, and a model from the full list can be the other AI's. Choosing what the
   * task already runs on takes back a change still waiting. A pick that isn't on offer is refused, since another model
   * would be one the user didn't choose.
   */
  setModel(taskId: string, pick: ModelPick): Promise<Task> {
    // This change's own mark, to tell whether a later one has come since.
    const mark = Symbol();
    const choose = async (): Promise<{ task: Task; change: RunsOn | null }> => {
      if (this.mustGet(taskId).status === "draft") throw new UserError("error.startFirst");
      const choices = await this.choices();
      const { next: waiting, ...task } = this.mustGet(taskId);
      const picked = pickExactly(pick, aiOf(task), choices);
      if (!picked)
        throw "ai" in pick
          ? new UserError("error.modelGone", { model: nameFromId(pick.model) })
          : new UserError("error.aiNotConnected");
      // A reply on its way takes the change it was sent with, so the task won't be on what it is now when this counts.
      const change = this.queued.get(taskId)?.change || !sameRun(picked, runsOn(task)) ? picked : null;
      // Two quick clicks: the later one counts, even if it's worked out first. A message sent between the two still
      // goes on this one.
      if (this.choosing.get(taskId)?.mark !== mark) return { task: this.mustGet(taskId), change };
      if (change) return { task: this.save({ ...task, next: change }), change };
      // It runs on that already, so a change still waiting is taken back. A choice of the three also renames the row, on a
      // task whose model was picked from the full list.
      if (!waiting && ("ai" in pick || task.choice === picked.choice)) return { task: this.mustGet(taskId), change };
      return { task: this.save({ ...task, ...("preset" in pick ? { choice: picked.choice } : {}) }), change };
    };
    const chosen = choose();
    const now = { mark, change: chosen.then((c) => c.change) };
    this.choosing.set(taskId, now);
    const over = () => {
      if (this.choosing.get(taskId) === now) this.choosing.delete(taskId);
    };
    now.change.then(over, over);
    return chosen.then((c) => c.task);
  }

  /**
   * The change of model that a message sent now runs with, or null for none, once a choice still on its way is worked
   * out. A choice made while the message waits for that, or for its files, counts from the message after it.
   */
  async modelSettled(taskId: string): Promise<RunsOn | null> {
    const waiting = this.store.getTask(taskId)?.next ?? null;
    // Whoever asked for the change hears why it failed. The message goes on what the task has.
    return this.choosing.get(taskId)?.change.catch(() => waiting) ?? waiting;
  }

  /**
   * The quick edit, once it may move into the project: it has started, and it isn't working, waiting for the user or
   * having its files handled. Throws a UserError that says why when it may not.
   */
  movable(taskId: string, projectId: string): { task: Task; project: Project } {
    const task = this.mustGet(taskId);
    if (this.moving.has(taskId)) throw new UserError("error.moving");
    if (task.projectId !== null) throw new UserError("error.alreadyInProject");
    if (task.status === "draft") throw new UserError("error.startFirst");
    if (this.running.has(taskId) || this.queued.has(taskId) || task.status === "running" || task.status === "needs-you")
      throw new UserError("error.waitToMove");
    if (this.deciding.has(taskId)) throw new UserError("error.waitDecision");
    if (this.restoring.has(taskId)) throw new UserError("error.waitRestore");
    return { task, project: this.projectNow(projectId) };
  }

  private projectNow(projectId: string): Project {
    const project = this.store.getProject(projectId);
    if (!project || this.removing.has(projectId)) throw new UserError("error.noProject");
    return project;
  }

  /**
   * Moves a quick edit into a project (#156). `copy` puts its files in the project's folder and gives the task as it is
   * from then on. Saving that is the move: until then a failure takes the copies back and leaves the quick edit as it
   * was. Its place in Recent stays where it was.
   */
  async moveToProject(
    taskId: string,
    projectId: string,
    copy: (task: Task, project: Project) => Promise<Copied>,
  ): Promise<Task> {
    this.refuseHeld();
    const { task, project } = this.movable(taskId, projectId);
    this.moving.add(taskId);
    try {
      const copied = await copy(task, project);
      let moved: Task;
      try {
        this.refuseHeld();
        // The project may have been removed, or given another folder, while the files were copied.
        if (this.projectNow(projectId).folder !== project.folder) throw new UserError("error.moveProjectChanged");
        // The task as it is now: it may have been renamed meanwhile.
        moved = this.save(copied.apply(this.mustGet(taskId)));
      } catch (err) {
        await copied.undo();
        throw err;
      }
      // Copies kept for a change the next run makes wait for it under the file's new place.
      const waiting = this.unconfirmed.get(taskId);
      if (waiting)
        this.unconfirmed.set(
          taskId,
          waiting.map((u) => {
            const at = (path: string) => copied.now(path) ?? path;
            const listed = u.listed && { ...u.listed, path: at(u.listed.path) };
            return { ...u, kept: { ...u.kept, path: at(u.kept.path) }, listed };
          }),
        );
      this.log("info", `Task ${taskId} moved into project ${projectId}`, moved.moved);
      await copied.clean();
      return moved;
    } finally {
      this.moving.delete(taskId);
    }
  }

  /** Whether the task's files are on their way into a project. */
  isMoving(taskId: string): boolean {
    return this.moving.has(taskId);
  }

  /** Removes the task from Tost Work. The files it made or used stay where they are. */
  remove(taskId: string): void {
    this.mustGet(taskId);
    if (
      this.running.has(taskId) ||
      this.deciding.has(taskId) ||
      this.restoring.has(taskId) ||
      this.moving.has(taskId) ||
      this.starting.has(taskId)
    )
      throw new UserError("error.stopBeforeDelete");
    this.queued.delete(taskId);
    this.store.deleteTask(taskId);
  }

  stop(taskId: string): void {
    this.log("info", `Task ${taskId}: stop asked for`);
    const { back } = this.queued.get(taskId) ?? {};
    this.queued.delete(taskId);
    const sent = back && this.store.getTask(taskId);
    if (sent && sent.research) this.save({ ...sent, research: unheard(sent.research) });
    const run = this.running.get(taskId);
    if (run) {
      run.abort();
      return;
    }
    // A task waiting for the user may have no run left: its agent ended the turn to wait.
    const task = this.store.getTask(taskId);
    if (task?.status === "needs-you") this.save(applyEvent(task, { type: "stopped" }, this.now()));
  }

  /**
   * Stops every working or waiting task of a project and waits for their runs to end. A run still ending would save
   * its task again after the project's tasks are deleted.
   */
  async stopProject(projectId: string): Promise<void> {
    this.removing.add(projectId);
    try {
      await this.stopAll(() => this.store.listProjectTasks(projectId), "error.projectStillWorking");
    } catch (err) {
      // Removal called off: the project stays, and takes new tasks again.
      this.removing.delete(projectId);
      throw err;
    }
  }

  /** The project's records couldn't be removed after all: it stays, and takes new tasks again. */
  projectStays(projectId: string): void {
    this.removing.delete(projectId);
  }

  /**
   * Stops every working or waiting task, in every project and in none, and waits for their runs to end, before the
   * app's data is reset. The caller keeps new runs from starting meanwhile.
   */
  async stopEverything(): Promise<void> {
    await this.stopAll(() => this.store.listAllTasks(), "error.anyStillWorking");
  }

  private async stopAll(tasksNow: () => Task[], stillWorking: MessageKey): Promise<void> {
    // A task putting files back, acting on a decision or moving saves itself when done, whatever its status: it goes
    // first.
    if (tasksNow().some((t) => this.deciding.has(t.id) || this.restoring.has(t.id) || this.moving.has(t.id)))
      throw new UserError("error.savingFiles");
    const active = () => tasksNow().filter((t) => t.status === "needs-you" || this.running.has(t.id));
    // More than one round: a job can start a run in the gap while the first ones end.
    for (let round = 0; round < 5 && active().length > 0; round++) {
      const tasks = active();
      for (const task of tasks) {
        if (this.deciding.has(task.id) || this.restoring.has(task.id)) throw new UserError("error.savingFiles");
        this.stop(task.id);
      }
      await Promise.all(tasks.map((task) => this.ended.get(task.id)));
    }
    if (active().length > 0) throw new UserError(stillWorking);
  }

  /** How many tasks are working right now, so quitting can ask first. */
  workingCount(): number {
    return this.running.size;
  }

  /**
   * What a restart would meet: runs still working, which it cuts off, and tasks waiting for the user's answer with no
   * run left, which wait on after it. A task waiting on a card while its run is still on counts as working.
   */
  busyCounts(): { working: number; waiting: number } {
    const waiting = this.store
      .listActiveTasks()
      .filter((t) => t.status === "needs-you" && !this.running.has(t.id)).length;
    return { working: this.running.size, waiting };
  }

  isRunning(taskId: string): boolean {
    return this.running.has(taskId);
  }

  /** The AIs whose program a working task is using, each once. Tasks from before Claude ran on Codex. */
  providersInUse(): AgentProvider[] {
    const used = new Set<AgentProvider>();
    for (const id of this.running.keys()) used.add(this.store.getTask(id)?.provider ?? "codex");
    return [...used];
  }

  private mustGet(id: string): Task {
    const task = this.store.getTask(id);
    if (!task) throw new Error(`No task with id ${id}`);
    return task;
  }

  private save(task: Task): Task {
    this.store.saveTask(task);
    try {
      this.onChange(task);
    } catch {
      // A failed notification must not fail the task: the task is saved, and the window reloads it from the store.
    }
    return task;
  }
}
