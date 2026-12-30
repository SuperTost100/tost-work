/** The data Tost Work keeps about projects and tasks. Shared by the main process and the interface. */

import type { Choice, ModelPick, RunsOn } from "./modelChoice";
import type { Research, ResearchChange, ResearchHold } from "./research";
import type { SandboxReadiness } from "./sandbox";
import type { JobSchedule } from "./schedule";
import type { ContextSize, Summary } from "./summaries";

export interface Project {
  id: string;
  name: string;
  description: string;
  /** Absolute path of the folder the AI works in. */
  folder: string;
  /** Text every task in this project reads first. */
  instructions: string;
  /**
   * What new tasks in this project start on. Missing follows the rest of the app: the last pick, as Settings keeps it.
   * Projects from before 0.2 don't have it.
   */
  modelPick?: ModelPick;
  createdAt: string;
}

export type TaskStatus = "draft" | "running" | "needs-you" | "done" | "failed" | "stopped";

export interface Step {
  text: string;
  status: "pending" | "in_progress" | "done";
}

export interface FileChange {
  path: string;
  kind: "add" | "update" | "delete";
  /** Files the task read count as "used", the rest as "made by this task". */
  role: "made" | "used";
}

/** One round of questions. The first is `text`, `options` and `many`, so tasks saved before rounds still read; the rest are in `more`. */
export interface Question {
  id: string;
  text: string;
  options: string[];
  many?: boolean;
  more?: QuestionItem[];
}

export interface QuestionItem {
  text: string;
  options: string[];
  /** True when the user may tick several of the options. Questions saved before it take one answer. */
  many?: boolean;
}

/** The most questions the agent may ask in one round. It can ask another round after reading the answers. */
export const MAX_QUESTIONS = 16;
/** The most options a question that takes several answers may have. One that takes a single answer has up to 4. */
export const MAX_MANY_OPTIONS = 8;

/** Every question in the round, in order. */
export const questionItems = (q: Question): QuestionItem[] => [
  { text: q.text, options: q.options, ...(q.many ? { many: true } : {}) },
  ...(q.more ?? []),
];

/** The answer to a question that takes several: the options the user ticked, and their own words. */
export interface Picks {
  picked: string[];
  own: string;
}

/** The answer to one question: an option or the user's own words, or for a question that takes several, `Picks`. */
export type Answer = string | Picks;

export interface AnsweredQuestion {
  question: string;
  /** The answer, or for a question that takes several, the user's own words, which may be empty. */
  answer: string;
  /** For a question that takes several answers: the options the user ticked. */
  picked?: string[];
}

/**
 * The answer as the question takes it, or null when it doesn't fit. A question that takes several answers keeps only
 * its own options, once each and in its order, and reads a plain string as one of them, or else as the user's words.
 * An empty answer fits, as it does on a single question, for files sent with no words.
 */
export function answerFor(item: QuestionItem, answer: Answer): Answer | null {
  if (!item.many) return typeof answer === "string" ? answer : null;
  if (typeof answer === "string")
    return item.options.includes(answer) ? { picked: [answer], own: "" } : { picked: [], own: answer.trim() };
  const picked = item.options.filter((o, i) => answer.picked.includes(o) && item.options.indexOf(o) === i);
  return { picked, own: answer.own.trim() };
}

/** One answer as the agent reads it. Ticked options go one to a line, so an option with a comma stays whole. */
export function answerText(answer: Answer): string {
  if (typeof answer === "string") return answer;
  const { picked, own } = answer;
  if (!picked.length) return own ? `None of the options. In my own words: ${own}` : "None of the options.";
  const lines = picked.map((p) => `- ${p}`).join("\n");
  return own ? `${lines}\nAlso, in my own words: ${own}` : lines;
}

/** The answers to a round as one message: just the answer for one question, each question and its answer for several. */
export function answersText(q: Question, answers: Answer[]): string {
  const items = questionItems(q);
  const one = (i: number) => answerText(answers[i] ?? "");
  if (items.length === 1) return one(0);
  return items
    .map((item, i) => (item.many ? `${item.text} (more than one allowed)\n${one(i)}` : `${item.text}\n→ ${one(i)}`))
    .join("\n\n");
}

/** Each question of the round with its answer, as the task screen keeps them. */
export const answeredOf = (q: Question, answers: Answer[]): AnsweredQuestion[] =>
  questionItems(q).map((item, i) => {
    const a = answers[i] ?? "";
    return typeof a === "string"
      ? { question: item.text, answer: a }
      : { question: item.text, answer: a.own, picked: a.picked };
  });

export interface Approval {
  id: string;
  /** What the agent wants to do, for example overwrite or delete a file. */
  action: "overwrite" | "delete";
  paths: string[];
  /** Paths already handled when an earlier try failed part way, so a retry does only the rest. */
  done?: string[];
  /** When the card showed. Set as the task takes it; missing on cards from before. */
  at?: string;
}

/**
 * The user's answer to an approval. "refuse" keeps the file: for an overwrite the agent saves its version under a new
 * name. "discard", only for an overwrite, keeps the file and drops the agent's version altogether.
 */
export type Decision = "allow" | "refuse" | "discard";
export const DECISIONS: readonly Decision[] = ["allow", "refuse", "discard"];

/** What the user can say is wrong with an AI's result, in "Report this result". */
export type ResultKind = "offensive" | "dangerous" | "sexual" | "other";
export const RESULT_KINDS: readonly ResultKind[] = ["offensive", "dangerous", "sexual", "other"];
/** The longest note a result report takes. */
export const REPORT_NOTE_MAX = 2000;
/**
 * True once the AI's conversation for the task has started. From then on its words are on screen, also while it is
 * still writing, and they stay reportable after a stop or a failure, which clear a question it asked. A task that
 * moved to another AI still shows the first one's words until the new one starts.
 */
export const hasResult = (task: Pick<Task, "sessionId" | "handover">): boolean =>
  Boolean(task.sessionId ?? task.handover?.sessionId);

/** A file's modification time and size, as `stat` reports them. */
export interface FileStamp {
  mtimeMs: number;
  size: number;
}

/** A PDF Tost Work made of an Office file, and how it looked when it was made. */
export interface MadePdf {
  path: string;
  stamp: FileStamp | null;
}

/** A copy Tost Work kept before a file was replaced, so the user can put it back. */
export interface KeptCopy {
  /** The file in the task's folder. */
  path: string;
  /** Where the copy is kept, in the app's own data folder. */
  copy: string;
  at: string;
  /** "overwrite" when the agent replaced the file, "restore" when the user put an older copy back. */
  reason: "overwrite" | "restore";
  /** The file itself was gone when this copy was put back, so there's no other version to swap it with. */
  back?: boolean;
  /** The copy was removed to free space, so there's nothing to restore. The record stays: the file was the user's. */
  removed?: boolean;
}

/**
 * The copy of the task's folder from before the user's last message (#31), and what became of it. The copy itself is
 * `<kept>/<task id>/<dir>/`, an earlier version like the others.
 */
export interface FolderCopy {
  /** The message it goes back to, by its place in `messages`. A later message makes it out of date. */
  msg: number;
  /** When that message was sent. */
  at: string;
  /** The name of the copy's folder. Missing when there's no copy. */
  dir?: string;
  /** Why there's no copy: the folder is too large, the disk too full, or it couldn't be read. */
  off?: "large" | "room" | "failed";
  /** How large the folder was, for "large". Missing when it held too many files to count. */
  size?: number;
  /** The copy was removed to free space, by the limits or by the user. */
  removed?: boolean;
  /** How many files and folders the AI changed since that message. Missing until its run ends. */
  changed?: number;
  /** The task's files as they were listed before the message, for when its changes are undone. */
  files: FileChange[];
  /** A restore or its undo is under way. One that is still there when the app starts was cut short. */
  doing?: "restore" | "undo";
  /** Set once the user put the folder back. */
  restored?: FolderRestored;
}

/** Why a file didn't come back, or didn't go. */
export type FolderFailure = "changed" | "locked" | "inside" | "trash" | "cut" | "error";

export interface FolderRestored {
  at: string;
  /** Files as they were before the message again, by full path. */
  back: string[];
  /** Files and folders the AI had made, now in the Trash. */
  trashed: string[];
  /** What the restore couldn't do. Missing when it did everything. */
  failed?: { path: string; why: FolderFailure }[];
  /** Files the restore left as they were on purpose, as its card said: the user's own work, or another task's. */
  stays?: string[];
}

/** The task after the restore was undone, and the files the undo left as they are. */
export interface FolderUndone {
  task: Task;
  stayed: { path: string; why: FolderFailure }[];
}

/** What restoring the folder would do, as its card lists it. */
export interface FolderPlan {
  /** When the message it goes back to was sent. */
  at: string;
  back: { path: string; by: "changed" | "deleted" }[];
  trash: string[];
  stays: FolderStay[];
}

/**
 * A file that stays as it is, and why: the user changed or removed it after the AI, another task changed it or may
 * have, it isn't clear who did, there's no copy of it, or others' files are in the folder that took its place.
 */
export interface FolderStay {
  path: string;
  why: "you" | "gone" | "other" | "maybe" | "unclear" | "nocopy" | "inside";
  /** When it was changed, for "you" and "other". */
  at?: string;
}

/** The last message that started new work: what the folder goes back to. Answers and decisions carry on with it. */
export const lastInstruction = (messages: Message[]): number =>
  Math.max(
    0,
    messages.findLastIndex((m) => m.followUp),
  );

export interface ReviewItem {
  text: string;
  detail?: string;
}

export interface Review {
  asked: ReviewItem[];
  decided: ReviewItem[];
  checkYourself: ReviewItem[];
}

export interface Message {
  from: "user" | "agent";
  text: string;
  at: string;
  /** For the answers to a round of questions: each question with its answer, shown as one line that opens. */
  answers?: AnsweredQuestion[];
  /** True for an instruction sent after the task finished, which starts a new run with its own steps. */
  followUp?: boolean;
  /** Files the user attached to this message, after the first. The first message's are the task's `attachments`. */
  attachments?: string[];
  /**
   * The user put the folder back before sending this message (#31): to the time `to`, but for the files in `left`. The
   * conversation says so in a line above it.
   */
  folderBack?: { to: string; left?: string[] };
  /** The message asked for a deep research (#124). */
  research?: boolean;
  /**
   * What the AI read of the app's guide in the run that gave this answer (#222): the articles by id, and "@news" for
   * What's new. It comes from the files the AI opened, never from what it says. Missing when it read none.
   */
  guide?: string[];
}

/** A section of Tost Work the AI suggested once the work was done (#222), in its own words. */
export interface Suggestion {
  section: "jobs" | "skills";
  /** A few words on why it fits, as a question: "Do you do this every month?" */
  ask: string;
  /** What the section would do for this work. */
  how: string;
}

/** What the agent did, in kinds the task screen words: "Reading note.txt", "Searching the web: …". */
export type ActivityKind =
  | "read"
  | "write"
  | "edit"
  | "folder"
  | "search-files"
  | "web"
  | "page"
  | "command"
  /** Reading back a command's output that Claude Code saved to a file because it was long. */
  | "output"
  | "work"
  | "skill"
  /** Reading the app's guide: an article by id, or "@news". Without a target, the list of articles or a search in it. */
  | "guide"
  | "pdf"
  /** A part of the work handed to a subagent, by what it was asked to do. */
  | "helper"
  /** Waiting for the subagents to finish. */
  | "helper-wait"
  /** A few words the agent wrote to the user between its steps, such as "the table is nearly done". */
  | "note";

export interface Activity {
  kind: ActivityKind;
  /** The file, search or site, when there is one. */
  target?: string;
  at: string;
  /**
   * How many messages the task had when it happened, so the line shows where it happened, between those messages and
   * the next. Missing on tasks from before, whose lines all show at the end.
   */
  msg?: number;
  /**
   * The tool calls behind the line, by cli-funnel's id, so the debug view can find each one in the task's log. One line
   * can stand for several calls, such as three edits to one file. Missing on lines from before, and on notes.
   */
  ids?: string[];
}

/** The most tool call ids one activity line keeps. */
export const MAX_LINE_IDS = 50;

/** The most activity lines a task keeps; older ones drop off. */
export const MAX_ACTIVITY = 300;

/** An AI that took a started task over from another one. */
export interface Takeover {
  provider: AgentProvider;
  auth?: "key";
  /** How many messages the task had, so the line shows between those and the next. */
  msg: number;
}

export interface Task {
  id: string;
  /** null for a quick edit, which has no project. */
  projectId: string | null;
  title: string;
  brief: string;
  attachments: string[];
  /** The folder the agent works in: the project folder, or a temporary folder for a task without a project. */
  workdir: string;
  /** The agent the task runs on. Missing on tasks from before Claude, which all ran on Codex. */
  provider?: AgentProvider;
  /** "key" when the task runs on the course key rather than the subscription signed in to the agent. */
  auth?: "account" | "key";
  model: string;
  effort: string;
  /** What the user chose it to run on: one of the three choices, or a model from the full list. Missing on tasks from
   * before 0.0.21. */
  choice?: Choice;
  /**
   * What the user changed a started task to run on, until the run their next message starts takes it. Missing while
   * nothing is waiting.
   */
  next?: RunsOn;
  /**
   * What the task ran on before it moved to the AI it's on now, until that one's conversation starts. Its first prompt
   * then carries the messages so far (handover.ts), because it can't open the other's conversation. It counts only
   * while there's no `sessionId`.
   */
  handover?: Pick<Task, "auth" | "model" | "sessionId"> & { provider: AgentProvider };
  /** Where another AI took the task over, for the line in the conversation. Missing when none did. */
  takeovers?: Takeover[];
  status: TaskStatus;
  steps: Step[];
  files: FileChange[];
  messages: Message[];
  question: Question | null;
  approval: Approval | null;
  /**
   * The stretches the task waited on an approval card, from when it showed to when it came off, so "Worked for" leaves
   * them out. A question's wait shows in the messages already. Missing when there are none.
   */
  waited?: { from: string; to: string }[];
  review: Review | null;
  /** Missing on tasks saved before copies were kept. */
  kept?: KeptCopy[];
  /**
   * The files Tost Work saw this task make, which weren't in its folder before. The agent may change them without
   * asking, and they stay listed as made. A run that finishes the work (the task is done) gives them to the user: the
   * next run starts with none. Missing on tasks saved before it was kept: their files ask first.
   */
  own?: string[];
  /**
   * What each file in `own` looked like when the last run ended. The next run compares the file with it: a file that
   * differs was saved by the user in between, and is no longer the task's own. Missing on tasks saved before it was
   * kept.
   */
  ownSeen?: Record<string, FileStamp>;
  /**
   * The PDF Tost Work last made for the task of each Office file, by the Office file's path. The next one takes its
   * place while it looks as it was made, also after the work is finished: then a copy is kept as its earlier version.
   * Missing when there are none.
   */
  pdfs?: Record<string, MadePdf>;
  /**
   * Files of the user's the task changed or deleted in a way Tost Work couldn't see coming, so it kept no earlier
   * version of them. Missing when there are none.
   */
  unkept?: string[];
  /**
   * The folder as it was before the user's last message. Missing on a task without a project, and on one that hasn't
   * run since folders are copied.
   */
  folder?: FolderCopy;
  /**
   * The user put the folder back and no AI has heard of it yet, as when the next run fails for lack of a connection:
   * the files the restore left alone, inside the folder.
   */
  folderBackUntold?: string[];
  /** Stopped because Tost Work closed while the task was working, not by the user. Resume carries on. */
  interrupted?: boolean;
  /** The skills the agent read, by folder name, in any run. Built-in guides count too. */
  skillsUsed?: string[];
  /**
   * The skills the user chose in the task's messages, by folder name, in the order they were chosen. Every run follows
   * them, and the AI chooses any other by itself. A task saved for later has here only those its text doesn't name yet,
   * such as one it takes from the task it carries on from.
   */
  skills?: string[];
  /**
   * Every skill the user chose that a run was given, by folder name, so the task can say which were their choice. A
   * choice the run couldn't follow, such as a skill switched off in the project since, isn't one.
   */
  skillsChosen?: string[];
  /**
   * The chosen skills the conversation was told to follow, by folder name, with when each had last changed. The next run
   * compares them, so a conversation that goes on is told only of a new choice or an edited skill.
   */
  skillsTold?: ToldSkill[];
  /**
   * The hash of the project's own instructions the conversation was last told, its folder's CLAUDE.md and AGENTS.md
   * included, or "" when there were none. The next run compares it, so a conversation that goes on is told when they
   * change. Missing on tasks from before.
   */
  projectTold?: string;
  /** What the agent did, a line per tool call, across every run. Missing on tasks from before. */
  activity?: Activity[];
  /**
   * The latest run was told to ask fewer questions. The next one compares it with the switch in Settings, so a
   * conversation that goes on is told when it changed. Missing when it wasn't, and on tasks from before.
   */
  fewerQuestions?: boolean;
  /**
   * The conversation was told where the app's guide is. A conversation that began before Tost Work had one (#222) is
   * told with its next message. Missing until then.
   */
  guideTold?: boolean;
  /** The section the AI suggested, at most one for the whole task. Whether it shows is up to `suggestionShown`. */
  suggestion?: Suggestion;
  /** A deep research (#124): its plan, what it found and its sources. Missing on every other task. */
  research?: Research;
  /** Where the AI's program shortened the conversation to a summary (#168), the latest last. Missing when it never did. */
  summaries?: Summary[];
  /** How full the conversation is. Missing until the AI's program has said, and on tasks from before. */
  context?: ContextSize;
  /** The AI is summarising the conversation because the user asked. Only while it does: its status stays as it was. */
  summarising?: boolean;
  /**
   * The user's messages went into a summary of Claude's, and the next message has to repeat them. Missing when it
   * doesn't.
   */
  wordsDue?: boolean;
  /**
   * Set when the last run stopped because the conversation is too long and couldn't be shortened: what the AI's program
   * said, for the Expert level. `error` has the plain sentence. A new run clears it.
   */
  contextFull?: { said: string };
  /** The user closed the suggestion to go on in a new task, or did as it says. */
  summaryHintClosed?: boolean;
  /**
   * The task this one carries on from, whose conversation got too long: its id and title, a record of what was said
   * there and the files it had made, which the first prompt carries (handover.ts).
   */
  continues?: { task: string; title: string; record: string; made: string[] };
  /** Set on a run of a job. */
  jobId?: string;
  /** The agent's conversation, so a follow-up continues it. Set by the real engine. */
  sessionId?: string;
  /**
   * When the user marked the finished work as reviewed. Until then a done task is "to review". A follow-up clears it,
   * because the next run brings new work to look at.
   */
  reviewedAt?: string;
  /**
   * When the work before the user's last message had been marked as reviewed. A question about the app changes none of
   * that work, so its answer marks the task as reviewed again. Missing when there was still something to review, and once
   * the AI changes a file.
   */
  reviewedBefore?: string;
  error: string | null;
  /**
   * Set when the last run couldn't start because its AI's sandbox can't on this Linux system: what's missing, so the
   * window can show how to fix it. `error` has the plain sentence. A new run clears it.
   */
  sandboxNotReady?: SandboxReadiness;
  /**
   * What the run the sandbox stopped was started with (`followUp` null for the brief), so Resume replays exactly that:
   * an answer, a decision or a follow-up. Set and cleared with `sandboxNotReady`; missing on tasks saved before.
   */
  sandboxRun?: { followUp: string | null };
  /**
   * Set when the last run failed because the sign-in of this AI no longer works, so the window offers the way to
   * Settings. `error` has the plain sentence. A new run clears it.
   */
  signIn?: AgentProvider;
  /**
   * Set when the last run failed because this AI's program is too old for the task, so the window offers the way to its
   * Update button in Settings. `error` has the plain sentence. A new run clears it.
   */
  updateCli?: AgentProvider;
  /**
   * Set for good on a quick edit the user moved into a project (#156): the temporary folder it worked in, and what
   * moved out of it, with where each thing is now. The AI hears about it with the next message, and `told` says it did.
   * `sessionId` is the conversation that began in that folder.
   */
  moved?: { from: string; files: { from: string; to: string }[]; told?: boolean; sessionId?: string };
  /** Set only while a move into a project copies its files, so a crash half way can be taken back (moveQuickEdit.ts). */
  moving?: Moving;
  createdAt: string;
  updatedAt: string;
}

/** A skill as a conversation was told of it: its folder's name, and when it had last changed. */
export type ToldSkill = Pick<Skill, "id" | "updatedAt">;

/** What a move into a project has made or is about to make in the project's folder, each path a whole one. */
export interface Moving {
  folder: string;
  files: { from: string; to: string }[];
  /** The folders it makes, each after the one it's in. */
  folders: string[];
}

/** What an engine reports while it works. The task screen is built from these. */
export type EngineEvent =
  | { type: "session"; sessionId: string }
  | { type: "plan"; steps: Step[] }
  /** Whether this run was told to ask fewer questions. */
  | { type: "fewerQuestions"; on: boolean }
  /** This run's conversation knows where the app's guide is. */
  | { type: "guideTold" }
  /** The run is ending, and the AI named a section that fits its work. */
  | { type: "suggestion"; suggestion: Suggestion }
  /** Every chosen skill this run's conversation has been told to follow. */
  | { type: "skillsTold"; skills: ToldSkill[] }
  /** The hash of the project's own instructions this run's conversation was told. */
  | { type: "projectTold"; hash: string }
  /** The run follows a skill the user chose for the task: it's there and on in the task's project. */
  | { type: "chosen"; skill: string }
  /**
   * A skill the user chose is off in the task's project now, or gone, so the run can't follow it and it's no longer among
   * the chosen ones. The skills the task followed keep it.
   */
  | { type: "skillOff"; skill: string }
  /** `id` is the tool call's, for the debug view. */
  | { type: "activity"; kind: ActivityKind; target?: string; id?: string }
  | { type: "message"; text: string }
  /** Words of the agent's answer as it writes them, shown live and never saved: the whole answer comes as a message. */
  | { type: "text"; text: string }
  /**
   * A command of the agent's started (`on`) or ended, at this time in milliseconds. Never saved: it tells which
   * changes in the folder can be the agent's, since a command can change files it doesn't name.
   */
  | { type: "command"; on: boolean; at: number }
  /**
   * `unkept` marks a file of the user's that changed or went during the run in a way Tost Work couldn't see coming, so
   * no earlier version was kept. It's listed as changed or deleted, never as made. `from` is where a file the agent
   * moved was before. `found` marks a new file the app found in the folder when the run ended early. It's listed, and
   * nothing more: the agent didn't name it, so it says nothing about whose the file is.
   */
  | { type: "file"; change: FileChange; unkept?: boolean; from?: string; found?: boolean }
  /**
   * A copy Tost Work kept of a user's file before a command that named it, now that the command changed or removed the
   * file: it becomes the file's earlier version, as an allowed card's copy does.
   */
  | { type: "kept"; copy: KeptCopy; kind: "update" | "delete" }
  /** Every file Tost Work knows the task made, with how each looked, as a run starts and ends: they replace the task's `own`. */
  | { type: "own"; paths: string[]; seen: Record<string, FileStamp> }
  | { type: "pdf"; source: string; pdf: MadePdf }
  | { type: "question"; question: Question }
  /** The agent stopped waiting for this question or approval, so it comes off the task. */
  | { type: "withdrawn"; id: string }
  | { type: "approval"; approval: Approval }
  | { type: "review"; review: Review }
  /** The conversation's length after an answer of the model's, in tokens, and what the model can hold when it's known. */
  | { type: "context"; used: number; window?: number; model: string }
  /** The AI's program shortened the conversation to a summary. One that failed, and changed nothing, isn't reported. */
  | { type: "summary"; summary: Omit<Summary, "at" | "msg" | "window"> }
  /** The conversation was given the user's messages again, after a summary. */
  | { type: "wordsTold" }
  /** Something the AI said or did in a deep research (#124). */
  | { type: "research"; change: ResearchChange }
  | { type: "done" }
  | {
      type: "failed";
      error: string;
      sandboxNotReady?: SandboxReadiness;
      signIn?: AgentProvider;
      updateCli?: AgentProvider;
      contextFull?: { said: string };
      /** The run can go on later: when the plan's limit resets, or once the connection is back. */
      hold?: Pick<ResearchHold, "why" | "until">;
    }
  | { type: "stopped" };

/** A finished task the user hasn't marked as reviewed yet. */
export const toReview = (task: Pick<Task, "status" | "reviewedAt">): boolean =>
  task.status === "done" && !task.reviewedAt;

export type Level = "beginner" | "intermediate" | "advanced" | "expert";

export type LoginOpens = "menuBar" | "window";
export const LOGIN_OPENS: LoginOpens[] = ["menuBar", "window"];

/** How the board shows its tasks: one list, or a column per status. */
export type BoardView = "list" | "columns";
export const BOARD_VIEWS: BoardView[] = ["list", "columns"];
/** What the board's list groups its tasks by. */
export type BoardGroup = "status" | "project";
export const BOARD_GROUPS: BoardGroup[] = ["status", "project"];
/** How a skill's "What to do" is edited: formatted, as in Word, or as the plain Markdown of the file. */
export type SkillView = "formatted" | "markdown";
export const SKILL_VIEWS: SkillView[] = ["formatted", "markdown"];

/** The choices for how long earlier versions of files are kept, in days, and for how many GB they may take. */
export const VERSIONS_DAYS = [30, 90, 365, null] as const;
export const VERSIONS_GB = [1, 5, 20, null] as const;

/** The user's choices, kept on this computer. */
export interface Settings {
  /** Shown in the greeting and on the avatar. Empty until setup asks for it. */
  name: string;
  /** What the user does, in their words, from the profile. The agent reads it with every task. */
  work: string;
  /** Anything else the agent should know about them, from the profile. */
  notes: string;
  level: Level;
  /** null follows the system language. */
  language: "en" | "it" | null;
  /** Sections the user turned on or off by hand. A section missing here follows the level. */
  sections: Partial<Record<SectionKey, boolean>>;
  textSize: TextSize;
  theme: Theme;
  /** The account new tasks run on. null picks the first one signed in. */
  defaultAi: AiId | null;
  /** What the last new task was started on, which the next one offers again. */
  modelPick: ModelPick;
  /** All notifications on or off: the one question setup asks. */
  notifications: boolean;
  /** How each kind of notification shows, while `notifications` is on. */
  notify: Record<NotifyKind, NotifyLevel>;
  /** Tost Work starts when the user logs in to the computer, so jobs run on time. */
  openAtLogin: boolean;
  /** What a start at login shows: only the menu-bar icon, or the window too. */
  loginOpens: LoginOpens;
  /** Closing the window leaves Tost Work running in the menu bar (or the tray). */
  stayInMenuBar: boolean;
  /** The sidebar is hidden, so the main area has the whole window. */
  sidebarHidden: boolean;
  /** The board's view and grouping, as the user last chose them. */
  boardView: BoardView;
  boardGroup: BoardGroup;
  /** The view of a skill's text the user last chose, for every skill. Beginner always has the formatted one. */
  skillView: SkillView;
  /**
   * Technical details on each task and a full log of every run, on this computer only. The switch shows at the Expert
   * level, but once on it stays on at any level.
   */
  debug: boolean;
  setupDone: boolean;
  /**
   * The AI asks only when a wrong guess would cost the user work, money or data. It decides the rest and lists each
   * choice in its review. Read at each run, so it counts from the next message of every task.
   */
  fewerQuestions: boolean;
  /** Once the work is done, the AI may name a section that fits it, in one line (#222). */
  suggestions: boolean;
  /** The sections whose line the user closed: they're never suggested again. */
  suggestionsClosed: Suggestion["section"][];
  /** How long earlier versions of files are kept, in days. Null keeps them always. */
  versionsDays: (typeof VERSIONS_DAYS)[number];
  /** How much space they may take all together, in GB. Null sets no limit. */
  versionsGb: (typeof VERSIONS_GB)[number];
  /**
   * The user pressed Continue on the notice that Claude on Windows isn't limited to the task's folder. Until then no
   * task runs on Claude there: the window shows the notice first, and a job's run is refused.
   */
  unconfinedAcknowledged: boolean;
  /** The pre-release version whose welcome card the user closed, so the card comes back with the next update. */
  welcomed: string | null;
}

/** A release's stage, from its version: "0.0.28-dev", "0.1.0-alpha", "0.6.0-beta", then "1.0.0" for stable. */
export type Stage = "dev" | "alpha" | "beta" | "stable";
export const STAGES: Stage[] = ["dev", "alpha", "beta", "stable"];

/** What a notification is about: a task or job that needs the user, failed, or finished. */
export type NotifyKind = "needsYou" | "failed" | "done";
export const NOTIFY_KINDS: NotifyKind[] = ["needsYou", "failed", "done"];
/** "quiet" shows without a sound. */
export type NotifyLevel = "off" | "quiet" | "normal";
export const NOTIFY_LEVELS: NotifyLevel[] = ["off", "quiet", "normal"];

/** The subscriptions, each signed in through its agent CLI. */
export type Subscription = "chatgpt" | "claude";
export const SUBSCRIPTIONS: Subscription[] = ["chatgpt", "claude"];
/** The ways to connect an AI: a subscription, or the API key from a course. */
export type AiId = Subscription | "key";
export const AIS: AiId[] = ["chatgpt", "claude", "key"];
/** The agent CLI each subscription runs through. */
export type AgentProvider = "codex" | "claude";
export const PROVIDER_OF: Record<Subscription, AgentProvider> = { chatgpt: "codex", claude: "claude" };

/** Whose API key it is: OpenAI's runs through Codex, Anthropic's through Claude Code. */
export type KeyVendor = "openai" | "anthropic";
export const KEY_PROVIDER: Record<KeyVendor, AgentProvider> = { openai: "codex", anthropic: "claude" };
/** The company whose AI each agent runs, the other way round. */
export const VENDOR_OF: Record<AgentProvider, KeyVendor> = { codex: "openai", claude: "anthropic" };
/** The companies by name, as the app writes them. */
export const MAKER: Record<KeyVendor, string> = { openai: "OpenAI", anthropic: "Anthropic" };
/** Each agent's AI by the name people know it by: the app never says Codex or Claude Code to them. */
export const AI_NAME: Record<AgentProvider, string> = { codex: "ChatGPT", claude: "Claude" };
/** The saved course key as the interface sees it: never the key, only whose it is and how it ends. */
export interface CourseKey {
  vendor: KeyVendor;
  last4: string;
  /** Kept in memory only, until the app closes, because this computer has no secure storage. */
  untilClosed?: boolean;
}
/** Whose key this is, from how it starts, or null for something that isn't an API key. */
export const keyVendor = (key: string): KeyVendor | null => {
  if (!/^sk-[\w-]{16,}$/.test(key)) return null;
  return key.startsWith("sk-ant-") ? "anthropic" : "openai";
};

export const LEVELS: Level[] = ["beginner", "intermediate", "advanced", "expert"];
export type TextSize = "small" | "normal" | "large";
export const TEXT_SIZES: TextSize[] = ["small", "normal", "large"];
/** The window zoom for each text size. The styles use pixel sizes, so zoom is what scales them all. */
export const TEXT_ZOOM: Record<TextSize, number> = { small: 0.9, normal: 1, large: 1.15 };
export type Theme = "light" | "dark" | "system";
export const THEMES: Theme[] = ["light", "dark", "system"];

/** The sections a user can turn off, and the lowest level that shows each one. */
export const SECTION_LEVEL = {
  skills: "beginner",
  quickEdit: "beginner",
  jobs: "intermediate",
  board: "intermediate",
} as const satisfies Record<string, Level>;
export type SectionKey = keyof typeof SECTION_LEVEL;

/** Whether a section shows: the user's own choice if they made one, otherwise their level's. */
export const sectionOn = (settings: Pick<Settings, "level" | "sections">, key: SectionKey): boolean =>
  settings.sections[key] ?? LEVELS.indexOf(settings.level) >= LEVELS.indexOf(SECTION_LEVEL[key]);

/**
 * Settings with a change applied. A change names only the switches and notifications it touches, so two quick toggles
 * can't undo each other. A new level puts every section back to what it shows, and a switch set to its level's own
 * choice stops being the user's, so later levels move it again. A section whose suggestion was closed stays closed.
 */
export function mergeSettings(current: Settings, changes: Partial<Settings>): Settings {
  const level = changes.level ?? current.level;
  const kept = level === current.level ? current.sections : {};
  const sections: Settings["sections"] = {};
  for (const [key, on] of Object.entries({ ...kept, ...changes.sections }) as [SectionKey, boolean][])
    if (on !== sectionOn({ level, sections: {} }, key)) sections[key] = on;
  const suggestionsClosed = [...new Set([...current.suggestionsClosed, ...(changes.suggestionsClosed ?? [])])];
  return { ...current, ...changes, sections, suggestionsClosed, notify: { ...current.notify, ...changes.notify } };
}

export const DEFAULT_SETTINGS: Settings = {
  name: "",
  work: "",
  notes: "",
  level: "beginner",
  language: null,
  sections: {},
  textSize: "normal",
  theme: "system",
  defaultAi: null,
  modelPick: { preset: "balanced" },
  notifications: true,
  // Finished work shows in the app; only what needs the user, or went wrong, interrupts them.
  notify: { needsYou: "normal", failed: "normal", done: "off" },
  openAtLogin: false,
  loginOpens: "menuBar",
  stayInMenuBar: true,
  sidebarHidden: false,
  boardView: "list",
  boardGroup: "status",
  skillView: "formatted",
  debug: false,
  setupDone: false,
  fewerQuestions: false,
  suggestions: true,
  suggestionsClosed: [],
  versionsDays: 90,
  versionsGb: 5,
  unconfinedAcknowledged: false,
  welcomed: null,
};

/** The longest "what else to know" note the AI gets with every task. */
export const NOTES_MAX = 4000;

/** The longest message a task takes, about 25 pages: a longer text goes in as an attached file. */
/** The longest project description, as created and as edited. */
export const DESCRIPTION_MAX = 2000;

export const BRIEF_MAX = 100_000;
/** How many files one message can carry. */
export const ATTACH_MAX = 20;
/** The biggest pasted file a message takes, such as a screenshot, so a huge paste can't fill the disk. */
export const PASTED_MAX_BYTES = 50 * 1024 * 1024;

/** One of the user's skills: a SKILL.md folder in Documents/Tost Work/Skills. */
export interface Skill {
  /** The folder's name, which is also the skill's `name` for skills made here. */
  id: string;
  name: string;
  /** What people see: the SKILL.md's first heading. */
  title: string;
  /** When to use it: the frontmatter description, which the agent reads to pick a skill. */
  description: string;
  /** What to do: the SKILL.md's text after its heading. */
  steps: string;
  /** The other files in the folder, such as a template, by name. */
  files: string[];
  folder: string;
  updatedAt: string;
  /** One of the guides Tost Work comes with, such as Word's: read-only, and copied to change it. Its id starts with @. */
  builtIn?: boolean;
  /** The latest version Tost Work kept, 0 for a skill never saved here. */
  version?: number;
  /** The projects it belongs to, for a skill that exists only there: one or more. Missing for a skill of every project. */
  only?: string[];
  /** The projects it's switched off in. Missing or empty while it's on everywhere it can be. */
  off?: string[];
  /** The task it was made from (#165), by id. The task may be gone since. */
  madeFrom?: string;
  /** The tasks whose corrections were added to it. */
  updatedFrom?: string[];
}

/** Where a skill is on: the projects it belongs to, if it isn't of every project, and the ones it's switched off in. */
export type SkillPlace = Pick<Skill, "only" | "off">;

/**
 * Whether a task in this project reads the skill. A skill of some projects is on only there; any skill can be switched
 * off in a project. A task without a project reads the skills of every project, and every guide.
 */
export const skillOn = (skill: SkillPlace, projectId: string | null): boolean =>
  projectId === null ? !skill.only : (!skill.only || skill.only.includes(projectId)) && !skill.off?.includes(projectId);

/**
 * The skills as a window or a run sees them: a project no longer there is dropped from its place, so a skill whose
 * projects were all removed becomes a skill of every project again rather than one no task can read.
 */
export function livePlaces<T extends SkillPlace>(skills: T[], projectIds: Set<string>): T[] {
  return skills.map((skill) => {
    const { only, off, ...rest } = skill;
    const keptOnly = (only ?? []).filter((id) => projectIds.has(id));
    const keptOff = (off ?? []).filter((id) => projectIds.has(id));
    return {
      ...rest,
      ...(keptOnly.length ? { only: keptOnly } : {}),
      ...(keptOff.length ? { off: keptOff } : {}),
    } as T;
  });
}

/** A version of a skill Tost Work kept when it was saved. */
export interface SkillVersion {
  n: number;
  at: string;
  /** What changed, in the user's words. */
  note?: string;
  /** Set on versions kept by Restore before 0.0.7, which added a copy of the old version. */
  restoredFrom?: number;
}

/** What the editor saves. */
/**
 * A skill's steps without the blank lines around them. Only those go: four spaces at the start of the first line make
 * a code block in Markdown, so they stay.
 */
export const trimSteps = (steps: string): string => steps.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();

export interface SkillDraft {
  title: string;
  description: string;
  steps: string;
}

/** Whether two drafts would save the same SKILL.md. */
export const sameDraft = (a: SkillDraft, b: SkillDraft): boolean =>
  a.title.trim() === b.title.trim() &&
  a.description.trim() === b.description.trim() &&
  trimSteps(a.steps) === trimSteps(b.steps);

/** Work that runs by itself on a schedule, as a new task each time, in one project. */
export interface Job {
  id: string;
  projectId: string;
  /** What it does, in a few words: the name on its card and on each run's task. */
  title: string;
  /** What each run is asked to do. */
  brief: string;
  schedule: JobSchedule;
  /** A run missed while the computer was off or asleep: run once when it's back, or wait for the next one. */
  missed: "run" | "skip";
  /** The subfolder of the project where each run saves its files, or "" to let the agent choose. */
  output: string;
  on: boolean;
  /** The run Skip once leaves out, as an ISO time, until it has passed. */
  skip: string | null;
  /** The latest run time dealt with, run or not, so a run never happens twice. */
  handled: string | null;
  /** How the latest run time went: the task it started, or why none started. */
  last: JobLast | null;
  createdAt: string;
  updatedAt: string;
}

export type JobLast =
  | { at: string; taskId: string }
  /** Not run because the run before it was still waiting for the user, or still working. */
  | { at: string; skipped: "waiting" }
  /** Not run because the computer was off at the time and the job waits for the next one. */
  | { at: string; skipped: "missed" }
  /** Couldn't start, for example with no AI signed in. */
  | { at: string; error: string };

export type JobDraft = Pick<Job, "projectId" | "title" | "brief" | "schedule" | "missed" | "output">;

/** A job runs again only if the run before it is over: one that needs the user waits for them. */
export const busyStatus = (status: TaskStatus | undefined): boolean => status === "running" || status === "needs-you";

/** What a project's card says about its tasks: how many, which need the user or are working, and the last file made. */
export interface ProjectOverview {
  tasks: number;
  working: number;
  needsYou: number;
  /** The newest file a task made, by its name, and when that task last changed. */
  lastResult: { name: string; at: string } | null;
}

/** The newest file a task made and still has, or null. */
export function lastMade(task: Pick<Task, "files" | "updatedAt">): { name: string; at: string } | null {
  const file = task.files.findLast((f) => f.role === "made" && f.kind !== "delete");
  const name = file?.path.split(/[\\/]/).filter(Boolean).pop();
  return name ? { name, at: task.updatedAt } : null;
}
