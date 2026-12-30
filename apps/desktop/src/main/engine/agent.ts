import { createHash, randomUUID } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { ApprovalDecision, ApprovalRequest, Funnel, RunRequest } from "cli-funnel";
import { SUGGESTED, type SuggestedSection, suggestionWords } from "../../shared/guideAi";
import { type MessageKey, translate, trashName } from "../../shared/i18n";
import type {
  AgentProvider,
  AiId,
  Decision,
  EngineEvent,
  FileStamp,
  Job,
  KeptCopy,
  KeyVendor,
  MadePdf,
  QuestionItem,
  Review,
  Skill,
  Suggestion,
  Task,
} from "../../shared/model";
import { AI_NAME, KEY_PROVIDER, type Level, PROVIDER_OF, skillOn } from "../../shared/model";
import {
  type AiModels,
  DEFAULT_PICK,
  EFFORTS,
  effortsFor,
  limitModels,
  type ModelChoices,
  type ModelOption,
  type ModelPick,
  nearestEffort,
  pickOn,
} from "../../shared/modelChoice";
import { effortFor, type ResearchHold } from "../../shared/research";
import { type SandboxReadiness, sandboxFor } from "../../shared/sandbox";
import { skillsNamed } from "../../shared/skillChip";
import type { SummaryOutcome } from "../../shared/summaries";
import { CLAUDE_FOLDER_MIN_VERSION, checkClaudeFolder } from "../claudeFolder";
import { HOOK_TOKEN_ENV, HOOK_URL_ENV } from "../codexHook";
import type { TaskLog } from "../debugLog";
import { freeName, inside } from "../files";
import type { GuideForAi } from "../guide";
import type { ResearchCall } from "../mcp/research";
import type { HookAnswer, SectionToSuggest, ToolHandler } from "../mcp/server";
import { CliTooOld, Offline, SandboxNotReady, UserError } from "../userError";
import { type ActivityLine, activitiesOf, noteText } from "./activity";
import { gateRequest, hookCall, opensShell, pathsFor } from "./codexGate";
import {
  commandFolders,
  commandWrites,
  FileNames,
  heredocs,
  MAX_DEPTH,
  namesOf,
  onlyReads,
  parse,
  payloadOf,
  RUNS_NEXT,
  SHELLS,
  scriptsNamed,
  UNWRAPS,
  type Word,
  type WriteTarget,
  writtenPaths,
} from "./commands";
import type { AnswersOnce, Engine, OnceAnswer, OnceRequest, RunContext } from "./engine";
import { continuedPrompt, handoverPrompt, ownWords } from "./handover";
import {
  chosenSkillsNote,
  droppedSkillsNote,
  fewerQuestionsNote,
  folderInstructions,
  GUIDES,
  guideNote,
  instructionsFor,
  movedNote,
  projectNote,
  projectPart,
  skillsOrderNote,
} from "./instructions";
import { type Listed, listFolder, namedByUser, pathKey, sameStamp, stampOf, takesLong, untilStop } from "./listing";
import { PageCheck, type PageFetch } from "./pageCheck";
import { CLAUDE_HELPER_TOOLS, CLAUDE_WEB_TOOLS, PLAN_FIRST, ResearchRun, writesInCode } from "./research";
import { isLeftNote, researchPart } from "./researchText";
import { type AppLog, OVERWRITE_NOTE, withFiles } from "./runner";
import { startAgain } from "./startAgain";
import { ConversationLength, contextFull, summarise } from "./summarise";

/**
 * What ask_user and request_approval tell the agent. They return at once: Codex hands a tool that runs longer than
 * about 30 seconds back to the model, which then guesses or gives up. So the agent ends its turn, and the user's
 * answer or decision starts the next one.
 */
/** The sentences a failure is said with, by what failed: a task's say to send it again. */
const TASK_WORDS = {
  offline: "task.offline",
  signIn: "task.signInExpired",
  notSignedIn: "task.notSignedIn",
  limit: "task.limitReached",
  limitUntil: "task.limitUntil",
  credits: "task.needsCredits",
} as const satisfies Record<string, MessageKey>;
type FailureWords = Record<keyof typeof TASK_WORDS, MessageKey>;
/** A one-off answer's, such as a skill being written, say to try again. */
const ONCE_WORDS: FailureWords = {
  offline: "once.offline",
  signIn: "once.signInExpired",
  notSignedIn: "once.notSignedIn",
  limit: "once.limitReached",
  limitUntil: "once.limitUntil",
  credits: "once.needsCredits",
};

/** What Codex and Claude Code pass on from their subagents: the text for the activity, the calls for the debug view. */
const SUBAGENTS = { forwardSubagentText: true, forwardSubagentTools: true };

/**
 * Claude Code's built-in tools that a Tost Work task never uses. Their descriptions went with every request: about
 * 28,000 of a new task's 41,000 tokens, most of it the claude.ai Artifact tools (#194). Off, a task starts at about
 * 12,000. The ones a task needs stay on: files, commands, the web, subagents, and TaskCreate and TaskUpdate, which
 * cli-funnel turns into the task's steps. Tost Work asks the user through its own tools, not AskUserQuestion. A name
 * an older Claude Code doesn't have is ignored.
 */
export const UNUSED_CLAUDE_TOOLS = [
  "Artifact",
  "ArtifactComments",
  "ArtifactData",
  "AskUserQuestion",
  "CronCreate",
  "CronDelete",
  "CronList",
  "DesignSync",
  "EnterPlanMode",
  "ExitPlanMode",
  "EnterWorktree",
  "ExitWorktree",
  "ListAgents",
  "Monitor",
  "NotebookEdit",
  "PushNotification",
  "RemoteTrigger",
  "ReportFindings",
  "ScheduleWakeup",
  "SendMessage",
  "Skill",
  "TaskStop",
  "ToolSearch",
  "Workflow",
];

/** A sandbox with nothing missing, for an engine that isn't told how to check. */
const READY: SandboxReadiness = { ready: true, missing: [], distro: null, appArmorRestrictsUserns: null };

const END_TURN =
  "It's in front of the user now. End your turn here: don't do anything else and don't repeat it. Their reply arrives as your next message.";

/** What ask_user tells the agent in a skill's trial, where nobody answers. */
const TRIAL_NO_QUESTIONS =
  "This is a trial of a skill and nobody will answer. Choose each of these yourself, as the skill suggests or else as the user most likely wants, and carry on with the work. List what you chose in submit_review.";

/** What the agent hears when it does anything but send its list, in the run that only asks a finished trial for it. */
const LIST_ONLY = "The work of this trial is over and its files stay as they are. Only call submit_review, then end.";

/** What request_approval tells the agent in a skill's trial, where every file in the folder is a copy. */
const trialNoApproval = (paths: string[]) =>
  `No approval is needed for ${paths.join(", ")}: in a trial every file in the folder is a copy. Go ahead without asking.`;

/** What the agent hears after a trial's deletion: the paths that went, and those refused, which are still there. */
const trialDeleted = ({ deleted, refused }: { deleted: string[]; refused: string[] }) =>
  [
    deleted.length &&
      `Tost Work deleted ${deleted.join(", ")}: in a trial every file in the folder is a copy. Carry on without asking, and don't delete them again.`,
    refused.length &&
      `Tost Work didn't delete ${refused.join(", ")}: the path goes through a link, or a folder on the way changed meanwhile. Name each file by its own path inside the trial's folder, with no link on the way.`,
  ]
    .filter(Boolean)
    .join(" ");

/**
 * How the agent deletes files, for the messages that refuse a command doing it. In a trial request_approval deletes
 * them at once with nobody asked, so the agent carries on; in a task the user decides and the files go to the Trash.
 * A trial that heard only about the Trash and a decision gave up on the deletion, as GPT-6.1 Terra did.
 */
const deleteWith = (trial: boolean) =>
  trial
    ? "request_approval with action delete: in a trial Tost Work deletes them at once, without asking anyone, so carry on with the work after it."
    : `request_approval with action delete, and Tost Work moves them to the ${trashName(process.platform)}.`;

/** Whether a path has a ".." in it. */
const climbs = (path: string) => path.split(/[\\/]/).includes("..");

/**
 * A path the agent gave, a relative one taken from the task's folder. A ".." in it stays: past a link it leads where the
 * file system says, so tidying it away could name another file.
 */
const fromFolder = (workdir: string, path: string) => {
  if (isAbsolute(path)) return path;
  return climbs(path) ? `${workdir}${sep}${path}` : join(workdir, path);
};

/** What request_approval tells the agent: the card asks, so the agent's last words don't need to. */
const APPROVAL_END = `${END_TURN} The card already asks for their decision, so don't write that you need their approval.`;

/** What request_approval says about files the agent may change without asking. */
const noApprovalNeeded = (paths: string[]) =>
  `No approval is needed for ${paths.join(", ")}: this task made ${paths.length === 1 ? "it" : "them"}, or the user already let you replace ${paths.length === 1 ? "it" : "them"} in this turn. Go ahead without asking. Ask only before replacing a file that was in the folder before the task began.`;

/**
 * The most files a task keeps as its own. Past that, the rest ask before they're changed in a later run.
 * shortcut: a task that unpacks thousands of files asks again for most of them; raise it if a real task does that.
 */
const OWN_MAX = 2_000;

/** The most files a run that ended early lists without the AI having named them. The rest are only in the folder. */
const UNNAMED_MAX = 50;

/** How long a stopped run may look for the files its commands made. Stop has to answer, and a network folder can hang. */
const STOPPED_LISTING_MS = 3_000;

/**
 * The biggest file Tost Work copies on its own before a command that names it. Documents, sheets, decks and PDFs are
 * almost always smaller, and 50 MB copies in a fraction of a second on an SSD. A bigger file, such as a video or an
 * archive, would hold the command up for seconds and fill the disk with a copy that is usually dropped, so the
 * overwrite card asks about it instead.
 */
export const COPY_MAX = 50 * 1024 * 1024;
/** The biggest script file in the task's folder whose text is read for the files it names. */
const SCRIPT_MAX = 256 * 1024;
/** The most scripts one command may run that the policy reads first. */
const SCRIPTS_MAX = 20;

/**
 * What a run asks the AI. A task with no conversation yet was stopped, or failed, before its AI read anything, so the
 * user's earlier messages go along with the next one. On their own, the words "go on" would reach an AI that doesn't
 * know the task. An AI that takes the task over from another one gets that one's conversation as a record, and so does
 * one that starts a task carrying on from another.
 */
function promptOf(task: Task, followUp: string | null): string {
  if (task.handover && !task.sessionId) return handoverPrompt(task, followUp);
  const asked = askedOf(task, followUp);
  return task.continues && !task.sessionId ? continuedPrompt(task.continues, asked) : asked;
}

function askedOf(task: Task, followUp: string | null): string {
  // Files sent without a message come with a note that says so, in place of an empty prompt.
  const brief = task.brief || withFiles("", task.attachments);
  if (followUp === null) return brief;
  if (task.sessionId) return followUp;
  // The first message is the brief, and the last is usually the follow-up itself.
  const later = task.messages.slice(1).filter((m) => m.from === "user");
  const sent = later.map((m) => withFiles(m.text, m.attachments ?? []));
  if (sent.at(-1) === followUp) sent.pop();
  return [brief, ...sent, followUp].join("\n\n");
}

/** A skill or guide the AI read or was told to follow, which is switched off in the task's project now. */
interface SkillOff {
  id: string;
  /** How the note names it: 'the skill "Title"' or "the pdf guide". */
  name: string;
  file: string;
  /** The user chose it for the task. */
  chosen: boolean;
}

/**
 * The skills the task read or was given that are switched off in its project now, the ones the user chose first. A
 * user's skill counts only when the skills could be read (`listed`), and a guide only when where the guides are on
 * could (`guidesOff`), so the AI is never told something the app couldn't check. A skill that's gone isn't named:
 * there's nothing left to read, and its switch can't be told.
 */
export function skillsOff(
  task: Task,
  listed: Skill[] | null,
  guidesOff: string[],
  guides: string | undefined,
): SkillOff[] {
  const chosen = task.skillsChosen ?? [];
  return [...new Set([...chosen, ...(task.skillsUsed ?? [])])].flatMap((id): SkillOff[] => {
    if (id.startsWith("@")) {
      const kind = id.slice(1);
      return guides && guidesOff.includes(kind)
        ? [{ id, name: `the ${kind} guide`, file: join(guides, kind, "SKILL.md"), chosen: false }]
        : [];
    }
    const skill = listed?.find((s) => !s.builtIn && s.id === id);
    return skill && !skillOn(skill, task.projectId)
      ? [{ id, name: `the skill "${skill.title}"`, file: join(skill.folder, "SKILL.md"), chosen: chosen.includes(id) }]
      : [];
  });
}

/** What a follow-up adds when skills the conversation read are off now, in English like the app's other notes. */
export function skillsOffNote(off: SkillOff[]): string {
  return [
    "Note from Tost Work: since you read them, the user switched off these skills in this project. Don't follow them from this message on, and don't read them again:",
    ...off.map((s) => `- ${s.name} (${s.file})${s.chosen ? ", which the user had chosen for this task" : ""}`),
  ].join("\n");
}

/** The files a task owns, and how each looked when its last run ended. */
interface Owned {
  paths: string[];
  seen: Record<string, FileStamp>;
}

const sameOwned = (a: Owned, b: Owned) =>
  a.paths.length === b.paths.length &&
  a.paths.every((path) => b.paths.includes(path) && sameStamp(a.seen[path], b.seen[path]));

/**
 * The files from an earlier run that are still the task's own: the ones that are still there and look as they did when
 * that run ended. A file whose modification time or size differs was saved by the user since, and is theirs from then
 * on, so changing it asks and keeps a copy like any file that was there before. Comparing with what the app saw, and
 * not with a clock, keeps a wrong clock from hiding a save, and catches a save that leaves the size as it was. A file
 * a cloud folder (OneDrive, Dropbox, iCloud) syncs can get a new modification time without the user touching it: it
 * asks again, which is the safe side. `saved` lists the files the user saved since, which are still there, so the AI
 * can be told they're the user's again.
 * shortcut: a file saved by a build before `ownSeen` existed has nothing to compare with, so it stays the task's own,
 * even if it's gone, until this run's end records it; drop this once no saved task lacks `ownSeen`.
 */
async function stillOwn(
  paths: string[],
  seen: Record<string, FileStamp> | undefined,
): Promise<Owned & { saved: string[] }> {
  const own: Owned & { saved: string[] } = { paths: [], seen: {}, saved: [] };
  for (const path of paths) {
    const before = seen?.[path];
    if (!before) {
      own.paths.push(path);
      continue;
    }
    const now = await stampOf(path);
    // Gone, or saved by the user since: not the task's own.
    if (now && !sameStamp(before, now)) own.saved.push(path);
    if (!now || !sameStamp(before, now)) continue;
    own.paths.push(path);
    own.seen[path] = before;
  }
  return own;
}

/** How many files from finished requests the AI is told about by name. */
const FINISHED_NAMED = 50;

/**
 * The files the task listed as made that are no longer its own, because the run that made them finished its request
 * (the runner releases them as the next run starts), and that are still there. The AI is told they're the user's now.
 * Files with a kept copy, and those the user saved since, which the AI hears about apart, are left out.
 * shortcut: only the newest FINISHED_NAMED are named; rule 2 still covers the rest, and the policy asks about them all.
 */
async function finishedFiles(task: Task, own: Set<string>, kept: Set<string>, saved: string[]): Promise<string[]> {
  const paths = task.files
    .filter((f) => f.kind === "add" && !own.has(f.path) && !kept.has(f.path) && !saved.includes(f.path))
    .map((f) => f.path)
    .slice(-FINISHED_NAMED);
  const there: string[] = [];
  for (const path of paths) if (await stampOf(path)) there.push(path);
  return there;
}

/**
 * Programs and PowerShell commands that delete: rm, unlink, shred and trash; cmd's del, erase, rd and rmdir; and
 * PowerShell's Remove-Item with its aliases rm, ri, del, erase, rd and rmdir.
 */
const DELETES = new Set(["rm", "rmdir", "del", "erase", "rd", "ri", "unlink", "shred", "trash", "remove-item"]);
/**
 * Deletions in code a command runs, such as a Python, Node or PowerShell script. They're looked for in the command's
 * unquoted text and in quoted code handed to an interpreter, never in quoted text a command only writes. PowerShell's
 * include .NET's [IO.File]::Delete(…) and (Get-Item x).Delete(…). A lowercase .delete( counts only before nothing or a
 * PowerShell variable, so JavaScript's map.delete(key) doesn't.
 */
const CODE_DELETES = [
  /os\.(remove|unlink|rmdir)\(|shutil\.rmtree\(|\.(unlink|unlinkSync|rm|rmSync|rmdir|rmdirSync)\(|::Delete\(|\.delete\(\s*[)$]/i,
  /\.Delete\(/,
];
/** An interpreter's flag for running the quoted text after it as code: python -c, node -e, perl -pe, php -r. */
const CODE_FLAG = /^(-[a-z]{0,2}[ce]|-p|-r|--eval|--print|--command|-command)$/i;

const codeDeletes = (text: string) => CODE_DELETES.some((pattern) => pattern.test(text));

/** Whether a program, given the words after it, runs a deletion: a nested shell's payload, find's -delete, git clean. */
function nestedDeletes(name: string, rest: string[], depth: number): boolean {
  const payload = payloadOf(name, rest);
  if (payload !== null) return deletes(payload, depth + 1);
  if (name === "find") return rest.some((t) => t.toLowerCase() === "-delete");
  if (name === "git") {
    for (let at = 0; at < rest.length; at++) {
      const t = rest[at] ?? "";
      if (/^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(t)) at++;
      else if (!t.startsWith("-")) return t === "clean";
    }
  }
  return false;
}

/**
 * Whether one command deletes. Any bare word that names a deleting program counts, whatever comes before it (options,
 * xargs, then), and so does a quoted one in a program's place: the first word after variable assignments, or any word
 * after sudo, env, xargs and the like. Only the first nested shell is unwrapped, since its payload holds the rest; a
 * shell's payload is the word after its -c, or a here-string it reads.
 */
function commandDeletes(words: Word[], depth: number): boolean {
  const first = words.findIndex((w) => !(w.bare && /^[A-Za-z_]\w*=/.test(w.text)));
  let runsNext = false;
  let unwrapped = false;
  for (const [n, word] of words.entries()) {
    const program = n === first || runsNext;
    if (!program && !word.bare) continue;
    const names = namesOf(word.text, program);
    if (names.some((name) => DELETES.has(name))) return true;
    if (!unwrapped) {
      const rest = words.slice(n + 1).map((w) => w.text);
      if (names.some((name) => nestedDeletes(name, rest, depth))) return true;
      if (names.some((name) => SHELLS.has(name)) && words.some((w) => w.fed && deletes(w.text, depth + 1))) return true;
      unwrapped = names.some((name) => UNWRAPS.has(name));
    }
    if (names.some((name) => RUNS_NEXT.has(name))) runsNext = true;
  }
  return false;
}

/** Whether a script deletes, reading `depth` nested shells deep. */
function deletes(script: string, depth: number): boolean {
  if (depth > MAX_DEPTH) return true;
  const { text, bodies } = heredocs(script);
  if (bodies.some(codeDeletes)) return true;
  const { commands, substitutions } = parse(text);
  // The code check reads the unquoted text and the quoted code after an interpreter's -c or -e, but not what echo
  // writes. A shell's payload is left out here too: it's read as a script of its own, with its own quoted text.
  let code = text;
  for (const words of commands) {
    const runner = words.findIndex((w) => namesOf(w.text, true).some((name) => UNWRAPS.has(name) || name === "echo"));
    for (const [n, word] of words.entries()) {
      const isCode = n > 0 && CODE_FLAG.test(words[n - 1]?.text ?? "") && (runner < 0 || runner > n);
      if (!isCode)
        for (const [start, end] of word.quotes) code = code.slice(0, start) + " ".repeat(end - start) + code.slice(end);
    }
  }
  if (codeDeletes(code)) return true;
  return substitutions.some((s) => deletes(s, depth + 1)) || commands.some((words) => commandDeletes(words, depth));
}

/**
 * Whether a command deletes files. Those are refused, so deletions go through the approval card and the Trash. The
 * command is read as its shell would split it, so a quoted word that only names something, such as an Italian
 * document saying "del corso", is not a `del` command.
 * A script that deletes in another way still deletes: the user gets those files back from the copy of the folder made
 * before each message (snapshots.ts).
 */
export function deletesFiles(command: string): boolean {
  return deletes(command, 0);
}

/** Scripts a shell runs: their commands are read as a command's are. */
const SHELL_SCRIPT = /\.(sh|bash|zsh|ps1|psm1|bat|cmd)$/i;

/**
 * Whether a script a command runs deletes files: a shell's script as a command, any other, such as Python or Node, by
 * the deletions in its code. `deletesFiles` refuses the same code in the command or a heredoc.
 */
export function scriptDeletes(name: string, text: string): boolean {
  return SHELL_SCRIPT.test(name) ? deletes(text, 1) : codeDeletes(text);
}

/** OfficeCLI and the document skills, which the agent uses for Word, Excel, PowerPoint and PDF files. */
export interface DocumentTools {
  /** The folder with the skills, one folder per kind of file, each with a SKILL.md. */
  skills: string;
  /** What the agent's commands need: OfficeCLI on the PATH, and its update check and background process off. */
  env: Record<string, string>;
  makePdf(source: string, target: string): Promise<void>;
}

/** The parts of cli-funnel the engine uses, so tests can stand in for Codex and Claude Code. */
export type AgentFunnel = Pick<Funnel, "stream" | "models">;

/** Where the engine keeps a copy of a user's file before a command that names it: the guard's folder of kept copies. */
export interface Copies {
  keep(task: Task, path: string, reason: KeptCopy["reason"]): Promise<KeptCopy>;
  /** Removes a copy that turned out not to be needed. */
  drop(copy: KeptCopy): Promise<void>;
}

/** A copy kept before a command that named a user's file, until the run shows whether the file changed. */
interface Provisional {
  copy: KeptCopy;
  /** When the copying began, in milliseconds. */
  at: number;
  /** How the file looked when it was copied. */
  stamp: FileStamp;
  /** The commands that named it and haven't ended yet, by call id. */
  running: Set<string>;
}

/** The tool server's session calls, so the engine can open one per run. */
export interface ToolSessions {
  /** `sections` are the ones the agent may suggest once the work is done. */
  open(taskId: string, sections?: SectionToSuggest[], research?: boolean): { url: string; token: string };
  close(token: string): void;
}

/** Events from three sources (the run, the tools, the callbacks) merged into one stream for the runner. */
class Channel<T> implements AsyncIterable<T> {
  private items: T[] = [];
  private wake: (() => void) | null = null;
  private closed = false;

  push(item: T): void {
    if (this.closed) return;
    this.items.push(item);
    this.wake?.();
  }

  close(): void {
    this.closed = true;
    this.wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<T> {
    while (true) {
      const item = this.items.shift();
      if (item !== undefined) {
        yield item;
        continue;
      }
      if (this.closed) return;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
      this.wake = null;
    }
  }
}

interface Live {
  channel: Channel<EngineEvent>;
  /** Aborted by Stop, and by the engine when Codex takes a step its hook didn't allow. */
  signal: AbortSignal;
  workdir: string;
  /**
   * Files the agent may change again without asking: the ones this task made, and the ones the user let it replace in
   * this run, whose copy is kept.
   */
  made: Set<string>;
  /** The PDF the task last made of each Office file, by the Office file's path. */
  pdfs: Map<string, MadePdf>;
  /**
   * Files the user let the task replace in this run, whose copy is kept, by `pathKey`, so another case of the name on a
   * Mac or Windows disk is the same file. Deleting one in a patch is refused.
   */
  replacing: Set<string>;
  /** Files Tost Work knows this task made, in this run or an earlier one. They're saved on the task when the run ends. */
  own: Set<string>;
  task: Task;
  /** The folder as it was when the run started, from `listFolder`. A file that isn't in it was made by this run. */
  before: Map<string, Listed> | null;
  /** When `before` was read, in milliseconds. */
  since: number;
  byAnother: RunContext["byAnother"];
  byCommand: RunContext["byCommand"];
  /** The user's files when the run started, by name: every file in `before` that wasn't the task's own. */
  theirs: FileNames | null;
  /** Copies kept before commands that named a user's file, by path, until the file changes or the run ends. */
  provisional: Map<string, Provisional>;
  /** The files the task owned when the run started. */
  startOwn: Set<string>;
  /** Files the user let the task delete in this run, which Tost Work moved to the Trash. */
  trashed: Set<string>;
  /** The work on `provisional`, one piece at a time, since commands can be checked and end side by side. */
  queue: Promise<void>;
  /** Approvals a step is waiting on, by id. */
  pending: Set<string>;
  /** The last card asked for: the next one goes up once it's decided. */
  cards: Promise<unknown>;
  /** Codex's steps that its hook allowed, by call id: each command and file change it starts must be one. */
  allowed: Set<string>;
  log: TaskLog;
  /** A skill's trial (#162): nothing goes to the user, and every file in the folder is a copy. */
  trial: boolean;
  /** The trial's work is over and the run only gives its list of decisions, so no command runs and no file changes. */
  listOnly: boolean;
  /** The sections the agent may suggest in this run (#222). */
  sections: SectionToSuggest[];
  /** The run opened the app's guide, or read a skill of the user's. */
  read: { guide: boolean; skill: boolean };
  /** The section the agent suggested with its review. It goes on the task only as the run ends. */
  suggestion: Suggestion | null;
  /** The deep research this run works on (#124), with what it may do. */
  research: ResearchRun | null;
}

/** The paths, kinds and new paths of a file change, from Codex's item or from the hook's patch. */
function changesOf(input: unknown): { path: string; kind: string; movedTo?: string }[] {
  const changes = (input as { changes?: { changes?: unknown } } | undefined)?.changes;
  const list = Array.isArray(changes) ? changes : (changes as { changes?: unknown } | undefined)?.changes;
  if (!Array.isArray(list)) return [];
  return list.flatMap((c: { path?: unknown; kind?: unknown; move_path?: unknown }) => {
    if (typeof c?.path !== "string") return [];
    const detail = typeof c.kind === "object" ? (c.kind as { type?: string; move_path?: unknown } | null) : null;
    const kind = typeof c.kind === "string" ? c.kind : detail?.type;
    const movedTo = typeof c.move_path === "string" ? c.move_path : detail?.move_path;
    return [{ path: c.path, kind: kind ?? "update", ...(typeof movedTo === "string" ? { movedTo } : {}) }];
  });
}

/** Whether a decision lets the step run. */
const allows = (decision: ApprovalDecision) =>
  (typeof decision === "string" ? decision : decision.decision) === "allow";

/** The two kinds of Codex step that change the computer, which its hook must have allowed before they start. */
const GATED = new Set(["command", "file_change"]);

/**
 * Claude Code's tools that run a command: Bash, and on Windows PowerShell. Without Git for Windows Claude Code offers
 * only PowerShell there; with it, both.
 */
const CLAUDE_COMMANDS = new Set(["Bash", "PowerShell"]);

/** Claude Code's tools that write one file, and the input field with its path. */
const CLAUDE_WRITES: Record<string, string> = {
  Write: "file_path",
  Edit: "file_path",
  MultiEdit: "file_path",
  NotebookEdit: "notebook_path",
};

/**
 * A path with its links resolved, for a file that may not exist yet: the nearest existing folder is resolved. Null when
 * a link on the way leads nowhere, because writing through it would create whatever it points to. Any error other than
 * a missing file is thrown.
 */
async function realTarget(path: string): Promise<string | null> {
  const rest: string[] = [];
  let dir = path;
  while (true) {
    try {
      return join(await realpath(dir), ...rest);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    // Missing, or a link to something missing: lstat tells them apart, as writablePath does in files.ts.
    const link = await lstat(dir).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
    if (link) return null;
    const parent = dirname(dir);
    if (parent === dir) return path;
    rest.unshift(basename(dir));
    dir = parent;
  }
}

/**
 * The path and, for a folder, every file and folder in it, without following links: what deleting the path removes.
 * Empty when nothing is there. A folder that can't be listed is named alone.
 */
export async function filesAt(path: string): Promise<string[]> {
  const info = await lstat(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (!info) return [];
  if (!info.isDirectory()) return [path];
  const names = await readdir(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "EACCES") return [];
    throw err;
  });
  const found = [path];
  for (const name of names) found.push(...(await filesAt(join(path, name))));
  return found;
}

/** Lets the user's account delete everything in a folder: each folder in it, not following links, becomes 0700. */
async function writable(path: string): Promise<void> {
  if (!(await lstat(path)).isDirectory()) return;
  await chmod(path, 0o700);
  for (const name of await readdir(path)) await writable(join(path, name));
}

/** Where `removeInside` keeps an entry that isn't the one it checked, and the app's log that names it. */
export interface PutAside {
  /** A folder outside the trials' folder, on the same disk, which no cleanup empties. */
  folder: string;
  log: AppLog;
}

/**
 * Deletes a file or folder inside `folder`, a trial's, and returns what went, named under `resolve(folder, path)`, or
 * an empty list when nothing was there. It deletes nothing, and returns null, when the path is outside the folder, is
 * the folder itself, has a ".." in it, or goes through a link on the way, even one that leads back inside.
 *
 * The AI's commands keep running meanwhile and can swap a folder on the way for a link to somewhere else, so the entry
 * isn't deleted where it is. What goes is listed first, from the path, and then one rename moves the entry into a new
 * folder of `aside.folder`, outside the trials' folder, where the AI can't write, and it's deleted there. The folders
 * on the way are checked again just before the rename, and the entry that arrives must be the one checked, by device
 * and inode. Otherwise something else came through a swapped folder: it isn't deleted, and it isn't moved back either,
 * since the path may now lead anywhere. It stays where it was moved, which no trial cleanup empties, with a note of
 * where it came from, and the app's log names it. An entry the user's account can't delete, even once its folders are
 * made writable, stays there too, and the log says so.
 *
 * shortcut: Node has no removal relative to an open folder (unlinkat), so a process of the trial that kept its working
 * folder inside the moved folder can still swap one of its subfolders for a link while rm or the chmod before a retry
 * walks it, and they then act through that link. The listing made before the rename can name files through a swapped
 * folder too, but only in the trial's list. Closing it needs a native fd-relative removal, or the removal run inside
 * the trial's sandbox; do that if trials ever run where nothing confines their commands.
 */
export async function removeInside(folder: string, path: string, aside: PutAside): Promise<string[] | null> {
  // Past a link, ".." leads elsewhere than the text says, and the text is what names the entry below.
  if (climbs(path)) return null;
  const real = await realpath(folder);
  const target = resolve(folder, path);
  // The path from the folder as given or, as on a Mac where /var is /private/var, from its real path.
  const rel = [resolve(folder), real]
    .map((from) => relative(from, target))
    .find((r) => r !== "" && r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r));
  if (!rel) return null;
  const names = rel.split(sep);
  const last = names.pop() as string;
  type Id = { dev: number; ino: number };
  const idOf = async (at: string): Promise<(Id & { folder: boolean }) | null> => {
    const info = await lstat(at).catch(() => null);
    return info && { dev: info.dev, ino: info.ino, folder: info.isDirectory() };
  };
  const same = (a: Id | null, b: Id) => a?.dev === b.dev && a.ino === b.ino;
  // Each folder on the way, the trial's own included, as it is now: a folder, not a link, and which one by inode.
  const way: { at: string; id: Id }[] = [];
  let parent = real;
  for (const name of [undefined, ...names]) {
    if (name !== undefined) parent = join(parent, name);
    const id = await idOf(parent);
    if (!id?.folder) return null;
    way.push({ at: parent, id });
  }
  const entry = join(parent, last);
  const checked = await idOf(entry);
  if (!checked) return [];
  const listed = await filesAt(entry);
  // The entry moves into a folder of `aside.folder`, outside the trials' folder, so what turns out not to be the
  // trial's own is already where no trial cleanup can delete it. Without that folder nothing is deleted.
  const bin = join(aside.folder, `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`);
  const made = await mkdir(bin, { recursive: true, mode: 0o700 }).then(
    () => true,
    (err: unknown) => {
      aside.log("error", "A trial's deletion couldn't make the folder it moves files through", {
        at: bin,
        message: err instanceof Error ? err.message : String(err),
      });
      return false;
    },
  );
  if (!made) return null;
  const moved = join(bin, "entry");
  const unchanged = async () => {
    for (const { at, id } of way) if (!same(await idOf(at), id)) return false;
    return true;
  };
  let arrived = false;
  try {
    // A folder on the way that became a link or another folder refuses the deletion, and an entry the AI deleted
    // itself meanwhile leaves nothing to do.
    if (!(await unchanged())) return null;
    arrived = await rename(entry, moved).then(
      () => true,
      (err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return false;
        throw err;
      },
    );
  } finally {
    if (!arrived) await rm(bin, { recursive: true, force: true });
  }
  if (!arrived) return [];
  if (!same(await idOf(moved), checked)) {
    await keepAside(bin, entry, aside);
    return null;
  }
  await rm(bin, { recursive: true, force: true })
    .catch(() => writable(moved).then(() => rm(bin, { recursive: true, force: true })))
    .catch((err: unknown) =>
      aside.log("warn", "A trial's deletion couldn't delete a trial's file, which stays where it was moved", {
        at: bin,
        message: err instanceof Error ? err.message : String(err),
      }),
    );
  return listed.map((file) => target + file.slice(entry.length));
}

/**
 * Notes where an entry that came into a trial's deletion from outside was found: it stays as "entry" in `bin`, which
 * is outside the trials' folder, next to from.txt.
 */
async function keepAside(bin: string, from: string, aside: PutAside): Promise<void> {
  // Where the swapped folder led, when it still leads somewhere: most likely where the entry belongs.
  const led = await realpath(dirname(from)).then(
    (dir) => (dir === dirname(from) ? null : join(dir, basename(from))),
    () => null,
  );
  await writeFile(
    join(bin, "from.txt"),
    `Tost Work moved "entry" here from ${from} while a skill's trial deleted a file there: a folder on the way had been swapped, so it wasn't the trial's file.\n${led ? `That folder led to ${dirname(led)}, so it most likely belongs at ${led}.\n` : ""}`,
  ).catch((err: unknown) =>
    aside.log("error", "A trial's deletion couldn't write where a file it put aside came from", {
      at: bin,
      message: err instanceof Error ? err.message : String(err),
    }),
  );
  aside.log("warn", "A trial's deletion found a file from outside its folder and put it aside", { from, at: bin });
}

/**
 * Whether a path, taken from the task's folder, lands outside it. Links are resolved first, because on a Mac a
 * temporary folder under /var is really under /private/var, and a link that leads nowhere counts as outside.
 */
export async function outside(workdir: string, path: string): Promise<boolean> {
  const folder = await realTarget(workdir);
  const target = await realTarget(fromFolder(workdir, path));
  return !folder || !target || !inside(folder, target);
}

const SETTINGS_REFUSED: ApprovalDecision = {
  decision: "deny",
  message:
    "Leave .claude and .codex folders and .mcp.json files as they are: they hold the AI's own settings, which Tost Work doesn't let a task change.",
};

/** Folders that hold an AI's own settings: Claude Code's and Codex's. */
const SETTINGS_FOLDERS = new Set([".claude", ".codex"]);

/**
 * Whether a path in the task's folder is one of the AI's own settings: anything in a .claude or .codex folder, or a
 * .mcp.json file. Runs with `folderConfig: "ignore"` leave them out, but a Claude Code too old for it reads them from
 * the folder in the next run, and some at once, and so does the user's own Claude Code or Codex outside Tost Work, so
 * a task could otherwise plant settings that skip Tost Work's checks (claudeFolder.ts). The path is read as given and
 * with its links resolved, and without regard to case, as Windows and macOS name files. Windows also drops the dots and
 * spaces a name ends in, so .mcp.json. is .mcp.json there.
 */
export async function agentSettings(workdir: string, path: string): Promise<boolean> {
  const target = resolve(workdir, path);
  const folder = await realTarget(workdir);
  const real = await realTarget(target);
  const names = [relative(resolve(workdir), target), folder && real ? relative(folder, real) : ""];
  return names.some((name) => {
    const parts = name
      .toLowerCase()
      .split(/[\\/]/)
      .map((part) => part.replace(/[. ]+$/, ""));
    return parts.some((part) => SETTINGS_FOLDERS.has(part)) || parts.at(-1) === ".mcp.json";
  });
}

/** Whether a file is there. */
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/**
 * A Claude Code approval request in the shape the policy takes, so one policy covers both CLIs: Bash and PowerShell
 * become a command, keeping a request to run outside the sandbox, and a tool that writes a file becomes a file change,
 * an add when the file isn't there yet.
 */
export async function asCodexRequest(request: ApprovalRequest, workdir: string): Promise<ApprovalRequest> {
  const input = (request.input ?? {}) as Record<string, unknown>;
  if (CLAUDE_COMMANDS.has(request.tool)) {
    const unsandboxed = input.dangerouslyDisableSandbox === true ? { dangerouslyDisableSandbox: true } : {};
    // PowerShell quotes differently from bash, so the command is read as PowerShell's.
    const shell = request.tool === "PowerShell" ? { shell: "powershell" } : {};
    return { ...request, tool: "command", input: { command: input.command, ...unsandboxed, ...shell } };
  }
  const field = CLAUDE_WRITES[request.tool];
  const target = field ? input[field] : undefined;
  if (typeof target !== "string") return request;
  const path = resolve(workdir, target);
  return {
    ...request,
    tool: "file_change",
    input: { changes: [{ path, kind: (await exists(path)) ? "update" : "add" }] },
  };
}

/**
 * Whether a CLI's error means it couldn't reach its service. Codex says "workspace routing discovery failed" or
 * "stream disconnected", Claude Code names the socket error.
 */
export function isNetworkError(message: string): boolean {
  return /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ENETUNREACH|EHOSTUNREACH|getaddrinfo|fetch failed|connection refused|network (error|is unreachable)|routing discovery failed|stream disconnected|error sending request/i.test(
    message,
  );
}

/**
 * The words Claude Code (2.1.339) and Codex (0.166.0) use when their saved sign-in no longer works: it expired, was
 * revoked or was refused. Claude Code starts with "Failed to authenticate:" followed by the reason, and says "Please run
 * /login" in its shorter form. Codex says its access token or session "could not be refreshed", or names the 401 the
 * server sent. A token another process is refreshing ("Failed to refresh OAuth token") passes by itself, so it isn't
 * here.
 */
const SIGN_IN_ERROR =
  /Failed to authenticate: |Failed to authenticate\. API Error: 401\b|OAuth token (has expired|revoked)|Please run \/login\b|Your (access token|authentication session) could not be refreshed|unexpected status 401\b/;

/**
 * Whether a run failed because its AI's sign-in no longer works, so the user has to sign in again. `code` is the one
 * cli-funnel puts on the error: Claude Code's API status, or "not-logged-in" when cli-funnel saw a CLI exit saying so.
 * Codex's own kind of error ("unauthorized") doesn't reach Tost Work, so for Codex only the words count.
 */
export function isSignInError(message: string, code?: string): boolean {
  return code === "401" || code === "not-logged-in" || SIGN_IN_ERROR.test(message);
}

/**
 * The words Codex (0.166.0) and Claude Code (2.1.339) use when the plan behind the sign-in has used up its limit. Codex
 * says "You’ve hit your usage limit", with a curly apostrophe, then how to get more and when to try again. Claude Code
 * says "You've hit your limit · resets 5pm", "Usage limit reached" or, in older versions, "Claude AI usage limit
 * reached|<time>". cli-funnel's `limit` event is the main sign; these words are for a run whose CLI gave none.
 */
const LIMIT_ERROR = /You[’']ve hit your (usage )?limit\b|\busage limit reached\b/i;

/** Whether a run failed because the plan behind the AI's sign-in reached its usage limit. */
export function isLimitError(message: string): boolean {
  return LIMIT_ERROR.test(message);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * When Codex says its usage limit resets, from its message: "or try again at 5:55 PM" for later today, "or try again at
 * Dec 22nd, 2026 9:05 AM" for another day. Codex writes it in the computer's time zone, which is the app's too.
 */
export function codexResetAt(message: string, now = new Date()): Date | undefined {
  const found = /try again at (?:([A-Z][a-z]{2}) (\d{1,2})(?:st|nd|rd|th)?, (\d{4}) )?(\d{1,2}):(\d{2}) ([AP]M)\b/.exec(
    message,
  );
  if (!found) return undefined;
  const [, month, day, year, hour, minute, half] = found;
  const h = Number(hour);
  const m = Number(minute);
  if (h < 1 || h > 12 || m > 59) return undefined;
  const hours = (h % 12) + (half === "PM" ? 12 : 0);
  if (!month) return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, m);
  const monthIndex = MONTHS.indexOf(month);
  if (monthIndex < 0) return undefined;
  return new Date(Number(year), monthIndex, Number(day), hours, m);
}

/**
 * What Claude Code says when the chosen model needs usage credits the plan doesn't have: "Fable 5.1 requires usage
 * credits. Switch to another model, or manage usage credits at …", or "Usage credits required for 1M context". Waiting
 * doesn't clear it, so it isn't a usage limit to wait out.
 */
const CREDITS_ERROR = /\brequires usage credits\b|\busage credits required\b/i;

/** Whether a run failed because its model needs usage credits on the plan. */
export function isCreditsError(message: string): boolean {
  return CREDITS_ERROR.test(message);
}

/** The minute `date` falls in, as the clock in `zone` shows it. */
function wallClock(zone: Intl.DateTimeFormat, date: Date) {
  const parts = zone.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month") - 1, day: part("day"), hour: part("hour"), minute: part("minute") };
}

/**
 * When Claude Code says its limit resets, from its message: "resets 5pm (Europe/Rome)" or "resets 5:30pm", the next time
 * the clock shows that hour, in the zone it names or else the computer's; or "Claude AI usage limit reached|<seconds>",
 * which older versions wrote.
 */
export function claudeResetAt(message: string, now = new Date()): Date | undefined {
  const unix = /usage limit reached\|(\d{9,})/i.exec(message);
  if (unix) return new Date(Number(unix[1]) * 1000);
  const found = /\bresets (\d{1,2})(?::(\d{2}))?\s?([ap]m)(?: \(([^)]+)\))?/i.exec(message);
  if (!found) return undefined;
  const [, hour, minute = "0", half, zoneName] = found;
  const h = Number(hour);
  const m = Number(minute);
  if (h < 1 || h > 12 || m > 59) return undefined;
  const hours = (h % 12) + (half?.toLowerCase() === "pm" ? 12 : 0);
  let zone: Intl.DateTimeFormat;
  try {
    zone = new Intl.DateTimeFormat("en-US", {
      ...(zoneName ? { timeZone: zoneName } : {}),
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
  } catch (err) {
    // A zone name the system doesn't know: the time can't be placed.
    if (err instanceof RangeError) return undefined;
    throw err;
  }
  // The zone's offset from UTC at `at`, a whole minute, in milliseconds.
  const offset = (at: number) => {
    const c = wallClock(zone, new Date(at));
    return Date.UTC(c.year, c.month, c.day, c.hour, c.minute) - at;
  };
  const today = wallClock(zone, now);
  // Claude Code rounds the time it shows, so one up to an hour ago is still today's, and one earlier is tomorrow's.
  for (const days of [0, 1]) {
    const wall = Date.UTC(today.year, today.month, today.day + days, hours, m);
    // Twice, so a change of summer time between the guess and the answer moves the answer too.
    const at = wall - offset(wall - offset(wall));
    if (at >= now.getTime() - 3_600_000) return new Date(at);
  }
  return undefined;
}

/**
 * Runs tasks through cli-funnel on Codex (the ChatGPT sign-in) or Claude Code (the Claude sign-in), and Tost Work's
 * tools carry questions, approvals, files and the review. Shell commands run in each CLI's own sandbox, so they can
 * write only inside the task's folder and temp folders.
 *
 * Every step goes through one policy first. Claude Code runs at `supervised` and asks through its approvals. Codex
 * runs at `full` with its sandbox on, which means no approvals, so every command it runs stays in the sandbox. Its
 * steps reach the policy through its PreToolUse hook instead (codexHook.ts and `gate`), and every command and file
 * change Codex starts must be one the hook allowed, or the task stops.
 */
export class AgentEngine implements Engine, AnswersOnce, ToolHandler {
  private live = new Map<string, Live>();
  private waiting = new Map<string, (reply: Decision | null) => void>();
  /** Every approval put on a task, by id, so a decision that comes after the run knows its files. */
  private approvals = new Map<string, { taskId: string; action: "overwrite" | "delete"; paths: string[] }>();
  /** Files the user allowed replacing after the run that asked had ended. The next run may change them. */
  private cleared = new Map<string, Set<string>>();
  private tools: ToolSessions | null = null;

  private documents: DocumentTools | null;
  private user: () => { name: string; work: string; notes: string };
  private ai: () => Promise<AiId>;
  private courseKey: () => { key: string; vendor: KeyVendor } | null;
  private online: () => boolean;
  private pages: PageFetch | null;
  private usable: () => Promise<AiId[]>;
  private skills: () => Promise<Skill[]>;
  private guidesOff: (projectId: string | null) => Promise<string[]>;
  private skillGone: (id: string) => Promise<boolean>;
  private job: (id: string) => Pick<Job, "title" | "output"> | undefined;
  private taskLog: (taskId: string, secrets: (string | undefined)[]) => TaskLog;
  private verbose: () => boolean;
  private level: () => Level;
  private fewerQuestions: () => boolean;
  private guide: () => Promise<GuideForAi | null>;
  private suggested: () => SuggestedSection[];
  private platform: string;
  private sandboxReady: (provider: AgentProvider) => Promise<SandboxReadiness>;
  private codexHook: (workdir: string) => Promise<void>;
  private claudeFolder: (workdir: string) => Promise<void>;
  private leavesFolderOut: (provider: AgentProvider) => Promise<boolean>;
  private copies: Copies | null;
  private signIn: (provider: AgentProvider, works: boolean) => void;
  private signedIn: (provider: AgentProvider) => Promise<boolean | null>;
  private trialAside: PutAside;

  constructor(
    private funnel: AgentFunnel,
    private language: () => "en" | "it",
    options: {
      documents?: DocumentTools | null;
      /** The user's profile: their name, which new Office files carry as author, what they do, and notes. */
      user?: () => { name: string; work: string; notes: string };
      /** The account new tasks run on. */
      ai?: () => Promise<AiId>;
      /** The course API key, read for each run so a removed key stops being used. */
      courseKey?: () => { key: string; vendor: KeyVendor } | null;
      /** Whether the computer has a network connection, so a task without one fails at once with a clear reason. */
      online?: () => boolean;
      /** Opens a page a deep research cites, to look for the passage in it. Without it no passage is looked for. */
      pages?: PageFetch;
      /** The AIs a task could run on right now: the ones signed in, and the course key when there is one. */
      usable?: () => Promise<AiId[]>;
      /** The user's skills, with where each is on, read for each run so a skill saved or switched off a moment ago counts. */
      skills?: () => Promise<Skill[]>;
      /**
       * The built-in guides switched off in a project, by folder name, read from where they're on and not from the
       * guides listed, so a switch holds even when the skills or guides can't be read.
       */
      guidesOff?: (projectId: string | null) => Promise<string[]>;
      /**
       * Whether a user's skill is known to be gone, its folder deleted or renamed. A skill missing from `skills` may
       * only have a SKILL.md that can't be read for now, so its choice stays unless this says it's gone.
       */
      skillGone?: (id: string) => Promise<boolean>;
      /** The job a task is a run of, so the agent knows nobody is watching and where the files go. */
      job?: (id: string) => Pick<Job, "title" | "output"> | undefined;
      /** Whether debug is on, so a run also sends what its CLI prints, for the log. */
      verbose?: () => boolean;
      /** The user's level, read for each use: below Expert, no model offers the "max" reasoning level. Expert when not given. */
      level?: () => Level;
      /** Whether "Ask fewer questions" is on, read at each run. Off when not given. */
      fewerQuestions?: () => boolean;
      /**
       * Writes the list of the app's guide's articles for the user as they are now (guide.ts), for each run. Without it,
       * or when it fails, the AI knows nothing of the guide and the task runs all the same.
       */
      guide?: () => Promise<GuideForAi | null>;
      /** The sections the AI may suggest once the work is done, by the settings as they are now. None when not given. */
      suggested?: () => SuggestedSection[];
      /** The task's debug log, which writes only while debug is on. `secrets` are masked in every line. */
      taskLog?: (taskId: string, secrets: (string | undefined)[]) => TaskLog;
      /** The system the CLIs run on, which decides whether Claude Code gets a sandbox. */
      platform?: string;
      /** Whether the sandbox can start for an AI, checked before each run. Ready when not given. */
      sandboxReady?: (provider: AgentProvider) => Promise<SandboxReadiness>;
      /**
       * Makes sure Codex will run Tost Work's hook before each step of a task in the folder, and throws a UserError
       * when it won't. Without it Codex tasks don't start.
       */
      codexHook?: (workdir: string) => Promise<void>;
      /**
       * Throws a UserError when the task's folder brings Claude Code settings that would change Tost Work's checks,
       * checked before each Claude run that can't leave them out (`leavesFolderOut`). checkClaudeFolder when not given.
       */
      claudeFolder?: (workdir: string) => Promise<void>;
      /**
       * Whether runs on an AI can pass `folderConfig: "ignore"`, decided before each run from cli-funnel's
       * capabilities and the installed CLI's version (leavesFolderOut in claudeFolder.ts). When it says no, the run
       * goes without the option and a Claude task keeps the folder check. No when not given.
       */
      leavesFolderOut?: (provider: AgentProvider) => Promise<boolean>;
      /**
       * Keeps a copy of a user's file before a command names it in a way the policy can't read, and drops the copy
       * when the file didn't change. Without it no such copy is kept, and only the card protects the user's files.
       */
      copies?: Copies | null;
      /**
       * Hears, for a run on an AI's sign-in, that the sign-in no longer works (`works` false) or that a run on it
       * finished (true), so Settings can show the AI as signed out until it works again.
       */
      signIn?: (provider: AgentProvider, works: boolean) => void;
      /**
       * Whether the AI's CLI has a stored login in this profile, null when it couldn't be asked. A sign-in error with no
       * login says the user isn't signed in yet, instead of saying the sign-in expired. Unknown when not given.
       */
      signedIn?: (provider: AgentProvider) => Promise<boolean | null>;
      /**
       * Where a trial's deletion keeps an entry that came from outside the trial's folder, and the app's log that names
       * it (removeInside). A folder in the system's temporary folder, and no log, when not given.
       */
      trialAside?: PutAside;
    } = {},
  ) {
    this.documents = options.documents ?? null;
    this.user = options.user ?? (() => ({ name: "", work: "", notes: "" }));
    this.ai = options.ai ?? (async () => "chatgpt");
    this.courseKey = options.courseKey ?? (() => null);
    this.online = options.online ?? (() => true);
    this.pages = options.pages ?? null;
    this.usable = options.usable ?? (async () => []);
    this.skills = options.skills ?? (async () => []);
    this.guidesOff = options.guidesOff ?? (async () => []);
    this.skillGone = options.skillGone ?? (async () => false);
    this.job = options.job ?? (() => undefined);
    this.verbose = options.verbose ?? (() => false);
    this.level = options.level ?? (() => "expert");
    this.fewerQuestions = options.fewerQuestions ?? (() => false);
    this.guide = options.guide ?? (async () => null);
    this.suggested = options.suggested ?? (() => []);
    this.taskLog = options.taskLog ?? (() => ({ write: () => {} }));
    this.platform = options.platform ?? process.platform;
    this.sandboxReady = options.sandboxReady ?? (async () => READY);
    this.codexHook =
      options.codexHook ??
      (async () => {
        throw new UserError("error.codexHookOff", { detail: "no check was given" });
      });
    this.claudeFolder = options.claudeFolder ?? ((workdir) => checkClaudeFolder(workdir));
    this.leavesFolderOut = options.leavesFolderOut ?? (async () => false);
    this.copies = options.copies ?? null;
    this.trialAside = options.trialAside ?? { folder: join(tmpdir(), "tost-work-trial-recovered"), log: () => {} };
    this.signIn = options.signIn ?? (() => {});
    this.signedIn = options.signedIn ?? (async () => null);
  }

  /** Why the task can't reach its AI, in the user's language. */
  private offline(provider: AgentProvider, words: FailureWords = TASK_WORDS): string {
    return translate(this.language(), words.offline, { ai: provider === "claude" ? "Claude" : "ChatGPT" });
  }

  /** That the AI's sign-in has expired, in the user's language. */
  private signInExpired(provider: AgentProvider, words: FailureWords = TASK_WORDS): string {
    return translate(this.language(), words.signIn, { ai: AI_NAME[provider] });
  }

  /**
   * That the AI's plan reached its usage limit, in the user's language, with when it frees up if that's still ahead:
   * the time alone for later today, the day and time for another day.
   */
  private limitReached(provider: AgentProvider, resetAt: Date | undefined, words: FailureWords = TASK_WORDS): string {
    const lang = this.language();
    const ai = AI_NAME[provider];
    const now = new Date();
    if (!resetAt || Number.isNaN(resetAt.getTime()) || resetAt <= now) return translate(lang, words.limit, { ai });
    const locale = lang === "it" ? "it-IT" : "en-GB";
    const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
      resetAt,
    );
    const today = resetAt.toDateString() === now.toDateString();
    const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(resetAt);
    const when = today ? translate(lang, "task.limitTime", { time }) : translate(lang, "task.limitDay", { day, time });
    return translate(lang, words.limitUntil, { ai, when });
  }

  /** The tool server takes this engine as its handler, so it's attached after both exist. */
  attachTools(tools: ToolSessions): void {
    this.tools = tools;
  }

  /** The agent an AI runs through, and whether it runs on the subscription or the course key. */
  private async target(ai: AiId): Promise<{ provider: AgentProvider; auth: "account" | "key" }> {
    if (ai !== "key") return { provider: PROVIDER_OF[ai], auth: "account" };
    const key = this.courseKey();
    if (!key) throw new UserError("error.courseKeyGone");
    return { provider: KEY_PROVIDER[key.vendor], auth: "key" };
  }

  private async modelsOf(provider: AgentProvider): Promise<ModelOption[]> {
    const listed = await this.funnel.models(provider);
    // cli-funnel adds the models it knows of after the ones the CLI lists. An organisation can switch a model off, and
    // then only the CLI's own list leaves it out.
    const live = listed.filter((m) => m.source === "cli");
    const models = live.length > 0 ? live : listed;
    // The one place a model's levels are read, so the picker and the run both follow the user's level.
    return limitModels(
      models.map((m) => ({
        id: m.id,
        name: m.name ?? m.id,
        efforts: m.efforts.map((e) => e.id),
        ...(m.defaultEffort ? { defaultEffort: m.defaultEffort } : {}),
      })),
      this.level(),
    );
  }

  /**
   * The level a run of the task uses. A task started at Expert keeps "max" in its record, so below Expert a later run
   * of it takes the nearest level its model still offers. A deep research on one of the three choices runs higher.
   */
  private async effortNow(provider: AgentProvider, task: Task): Promise<string> {
    const wanted = effortFor(provider, task);
    if (effortsFor(this.level(), [wanted]).length > 0) return wanted;
    // Without the model's list, the nearest of the usual levels stands in.
    const models = await this.modelsOf(provider).catch(() => []);
    const offered = models.find((m) => m.id === task.model)?.efforts ?? effortsFor(this.level(), EFFORTS);
    return nearestEffort(wanted, offered) ?? wanted;
  }

  /** What a new task runs on, from `pickOn`: a choice of the three on the default AI, or a model from the full list. */
  async defaults(
    pick: ModelPick = DEFAULT_PICK,
  ): Promise<{ provider: AgentProvider; auth: "account" | "key"; model: string; effort: string }> {
    const ai = await this.ai();
    const { provider } = await this.target(ai);
    const elsewhere = "ai" in pick && pick.ai !== ai;
    // A model picked on another AI doesn't need the default AI's list, unless it falls back to the middle choice, so
    // a failed read of that list doesn't stop it. Without the list, pickOn finds no fallback and says so.
    const defaultModels = elsewhere ? await this.modelsOf(provider).catch(() => null) : await this.modelsOf(provider);
    const lists: AiModels[] = defaultModels ? [{ ai, provider, models: defaultModels }] : [];
    if (elsewhere && (await this.usable()).includes(pick.ai)) {
      // A model on an AI that has gone (signed out, or a removed course key) is left out, and the middle choice stands
      // in.
      const target = await this.target(pick.ai).catch(() => null);
      // So is one whose list can't be read just now, as in choices().
      const models = target && (await this.modelsOf(target.provider).catch(() => null));
      if (target && models) lists.push({ ai: pick.ai, provider: target.provider, models });
    }
    const picked = pickOn(pick, { ai, provider, lists });
    if (!picked) throw new UserError("error.noModels", { ai: provider === "claude" ? "Claude Code" : "Codex" });
    return {
      provider: picked.provider,
      auth: picked.ai === "key" ? "key" : "account",
      model: picked.model.id,
      effort: picked.effort,
    };
  }

  /** The default AI, and the models of every AI a task could run on, for the picker under the task box. */
  async choices(): Promise<ModelChoices> {
    // Each check and read starts a CLI, which takes seconds on a slow machine, so they run together.
    const [ai, usable] = await Promise.all([this.ai(), this.usable()]);
    const { provider } = await this.target(ai);
    const ais = [ai, ...usable.filter((x) => x !== ai)];
    const read = await Promise.all(
      ais.map(async (id): Promise<AiModels | null> => {
        const target = await this.target(id).catch(() => null);
        if (!target) return null;
        // A list that can't be read leaves that AI out of the full list rather than failing the picker.
        const models = await this.modelsOf(target.provider).catch(() => null);
        return models && { ai: id, provider: target.provider, models };
      }),
    );
    return { ai, provider, lists: read.filter((l) => l !== null) };
  }

  async *run({
    task,
    project,
    workdir,
    followUp,
    signal: stopped,
    trial,
    byAnother,
    byCommand,
  }: RunContext): AsyncIterable<EngineEvent> {
    if (!this.tools) throw new Error("The tool server isn't attached");
    const provider = task.provider ?? "codex";
    const codex = provider === "codex";
    // Without a connection Codex retries for minutes before it gives up, so the task fails straight away instead.
    if (!this.online()) throw new Offline(this.offline(provider));
    // On Linux a sandbox that can't start would fail Claude Code with its own error, and leave Codex running with
    // every command failing. So the task fails here, saying what to install.
    const sandbox = sandboxFor(provider, this.platform);
    if (sandbox) {
      const readiness = await this.sandboxReady(provider);
      if (!readiness.ready) {
        this.taskLog(task.id, []).write({ type: "sandbox.not-ready", ...readiness });
        throw new SandboxNotReady(provider, readiness);
      }
    }
    // With `folderConfig: "ignore"` the CLI leaves out everything the folder carries for it: settings, hooks, permission
    // rules, MCP servers, skills and instruction files. A CLI too old for it runs as before the option existed.
    const ignore = await this.leavesFolderOut(provider);
    // Codex runs without approvals, so a task never starts unless its hook will check each step. The hook is in Tost
    // Work's own Codex home, which "ignore" leaves in place, and the check also makes sure Codex doesn't trust the
    // folder, which the option does too: both stay, so the check holds whatever the option does.
    if (codex) await this.codexHook(workdir);
    // A quick edit moved into a project goes on in a conversation that began in another folder, which an old Claude
    // Code doesn't find: 2.1.200 says "No conversation found", and the versions that take "ignore" do find it.
    else if (!ignore && task.sessionId && task.moved?.sessionId === task.sessionId)
      throw new CliTooOld("claude", "error.claudeMoved", { min: CLAUDE_FOLDER_MIN_VERSION });
    // Without the option, Claude Code reads a folder's own settings in every run, follow-ups included, and some of them
    // would let its steps skip the policy or run commands outside the sandbox.
    else if (!ignore) await this.claudeFolder(workdir);
    // Stop aborts the run, and so does the engine when Codex takes a step its hook never allowed.
    const abort = new AbortController();
    const onStop = () => abort.abort();
    if (stopped.aborted) abort.abort();
    else stopped.addEventListener("abort", onStop, { once: true });
    const signal = abort.signal;
    const channel = new Channel<EngineEvent>();
    // Files the task created, as Tost Work saw them made, never as the agent reports them: a file the agent calls new
    // may have been in the folder before. A file with a kept copy existed before the task (it was overwritten with
    // approval, or restored since), so changing it again always asks.
    const kept = new Set((task.kept ?? []).map((k) => k.path));
    const earlier = await stillOwn(
      (task.own ?? []).filter((path) => !kept.has(path)),
      task.ownSeen,
    );
    const own = new Set(earlier.paths);
    const finished = await finishedFiles(task, own, kept, earlier.saved);
    const made = new Set(own);
    const cleared = this.cleared.get(task.id) ?? new Set<string>();
    for (const path of cleared) made.add(path);
    const replacing = new Set([...cleared].map(pathKey));
    this.cleared.delete(task.id);
    const tools = this.tools;
    // One suggestion for the whole task, and none where nobody is there to read it, as in a trial or a job's run.
    const sections = trial || task.jobId || task.suggestion ? [] : this.sectionsFor(task);
    const research =
      !trial && task.research && task.research.phase !== "cancelled"
        ? new ResearchRun(
            task.research,
            workdir,
            (change) => channel.push({ type: "research", change }),
            this.pages && new PageCheck(this.pages, signal),
            this.language(),
            undefined,
            async (path) => {
              const live = this.live.get(task.id);
              if (!live || (await this.mayChange(live, path))) return !!live;
              return live.before ? false : null;
            },
          )
        : null;
    const session = tools.open(task.id, sections, !!research);
    const release = () => {
      stopped.removeEventListener("abort", onStop);
      tools.close(session.token);
      // Only this run's own entry: a run of the task that started meanwhile has its own.
      if (this.live.get(task.id)?.channel === channel) this.live.delete(task.id);
    };

    // A task started on the course key keeps running on it. Removed or replaced with another vendor's, it can't.
    const onAccount = task.auth !== "key";
    let apiKey: string | undefined;
    if (task.auth === "key") {
      const key = this.courseKey();
      if (!key || KEY_PROVIDER[key.vendor] !== provider) {
        release();
        throw new UserError("error.taskKeyGone");
      }
      apiKey = key.key;
    }

    // The log gets every event as cli-funnel sends it, after a line saying what the run was started with. The run's
    // tool server token and the course key are masked wherever they would appear.
    const log = this.taskLog(task.id, [session.token, apiKey]);
    const access = codex ? "full" : "supervised";
    const effort = await this.effortNow(provider, task);
    log.write({
      type: "run",
      provider,
      model: task.model,
      effort,
      access,
      sandbox,
      folderConfig: ignore ? "ignore" : "load",
      cwd: workdir,
      ...(task.sessionId ? { sessionId: task.sessionId } : {}),
      ...(task.handover && !task.sessionId ? { handoverFrom: task.handover.provider } : {}),
      followUp: followUp !== null,
    });
    // The folder as it is before the CLI starts, so no file the run makes is in it, with how each file looked, for the
    // check at the run's end. A cloud or network folder can take minutes to list, and the run starts that much later,
    // so past two seconds the task says what it's doing. A run that only prepares a research's plan may change nothing,
    // so it doesn't wait: the user is looking at the screen for the card.
    const since = Date.now();
    const listing = research?.planning ? null : listFolder(workdir, log, signal);
    if (listing && (await takesLong(listing))) yield { type: "activity", kind: "folder" };
    const before = await listing;
    const theirs =
      before &&
      new FileNames(
        [...before.values()].filter((l) => l.stamp && !own.has(l.path)).map((l) => l.path),
        pathsFor(workdir),
      );
    const live: Live = {
      channel,
      signal,
      workdir,
      task,
      made,
      pdfs: new Map(Object.entries(task.pdfs ?? {})),
      replacing,
      own,
      before,
      since,
      byAnother,
      byCommand,
      theirs,
      startOwn: new Set(own),
      provisional: new Map(),
      trashed: new Set(),
      queue: Promise.resolve(),
      pending: new Set(),
      cards: Promise.resolve(),
      allowed: new Set(),
      log,
      trial: !!trial,
      listOnly: !!trial?.listOnly,
      sections,
      read: { guide: false, skill: false },
      suggestion: null,
      research,
    };
    this.live.set(task.id, live);
    // What the task owns is saved on the task as it is: files the user saved since the last run are no longer in it.
    let recorded: Owned = { paths: task.own ?? [], seen: task.ownSeen ?? {} };
    const record = (owned: Owned) => {
      if (sameOwned(recorded, owned)) return;
      recorded = owned;
      channel.push({ type: "own", ...owned });
    };
    record(earlier);

    // A skills folder that can't be read leaves the task without skills rather than failing it. Only the skills on in
    // the task's project count; a guide switched off there is named, so the AI leaves it out. When where the guides are
    // on can't be read, every guide is named: one the user switched off must not be read.
    // A trial follows only the skill it tries, as it is on screen, and none of the user's others.
    const listed = trial ? null : await this.skills().catch(() => null);
    const skills = (listed ?? []).filter((s) => !s.builtIn && skillOn(s, task.projectId));
    const knownGuidesOff = await this.guidesOff(task.projectId).catch(() => null);
    const guidesOff = knownGuidesOff ?? [...GUIDES];
    // The skills the user chose for the task, which this run follows, in the order they were chosen. One that went since
    // (switched off in the project, removed or renamed) comes off the task below.
    const wanted = task.skills ?? [];
    const chosen = wanted.flatMap((id) => skills.find((s) => s.id === id) ?? []);
    const given = trial
      ? [{ ...trial.skill, chosen: true }]
      : [...chosen.map((s) => ({ ...s, chosen: true })), ...skills.filter((s) => !wanted.includes(s.id))];
    // A follow-up resumes the conversation, which still has the skills it read or was told to follow. The ones off in
    // the project now come with the message, so the AI stops following them. Without a conversation to resume, the run
    // starts afresh with only the skills on. shortcut: the note comes with every follow-up while the skill stays off;
    // keep which ones the AI was told about on the task if the repeats get in its way.
    const resumed = followUp !== null && !!task.sessionId;
    const off = resumed ? skillsOff(task, listed, knownGuidesOff ?? [], this.documents?.skills) : [];
    const fewerQuestions = !trial && this.fewerQuestions();
    // A trial is about its skill alone. For any other task the guide is there: a task nobody watches can still be asked
    // about the app later, in the same conversation.
    const guide = trial
      ? null
      : await this.guide().catch((err: unknown) => {
          log.write({ type: "guide.failed", error: err instanceof Error ? err.message : String(err) });
          return null;
        });
    // The chosen skills the run can't follow: off in the project, or gone. One left out of the list only because its
    // SKILL.md can't be read for now isn't known to be gone, so its choice stays.
    const lost: string[] = [];
    for (const id of listed ? wanted : [])
      if (
        !chosen.some((s) => s.id === id) &&
        (listed?.some((s) => !s.builtIn && s.id === id) || (await this.skillGone(id).catch(() => false)))
      )
        lost.push(id);
    // What the conversation was told of them, with when each was last changed, so an edit counts as new. A resumed one is
    // told of those it doesn't know as they are now, and of those it can leave. When the skills, or a chosen one alone,
    // can't be read, nothing is known to have changed.
    const toldBefore = resumed ? (task.skillsTold ?? []) : [];
    const toTell = chosen.filter((s) => !toldBefore.some((t) => t.id === s.id && t.updatedAt === s.updatedAt));
    const dropped = toldBefore.filter(({ id }) => !!listed && (!wanted.includes(id) || lost.includes(id)));
    const told = [
      ...toldBefore.filter((t) => !dropped.includes(t) && !toTell.some((s) => s.id === t.id)),
      ...toTell.map(({ id, updatedAt }) => ({ id, updatedAt })),
    ];
    // In the order the choices count in: a skill named again in a later message comes last.
    const place = (id: string) => wanted.indexOf(id);
    const ordered = told.toSorted((a, b) => place(a.id) - place(b.id));
    const reordered = ordered.some((s, i) => s !== told[i]);
    // One that can't be read for now can't be named in the new order, so it's told again, with its place, once it can.
    const skillsTold = reordered ? ordered.filter(({ id }) => chosen.some((s) => s.id === id)) : told;
    const newlyTold = JSON.stringify(skillsTold) !== JSON.stringify(task.skillsTold ?? []);
    const toDrop = dropped.map(({ id }) => id).filter((id) => !off.some((s) => s.id === id));
    // The CLAUDE.md and AGENTS.md of a project's folder, read again for each run so an edit shows in the next one.
    // Neither CLI loads them in a Tost Work task (agentHomes.ts and "ignore"), so they come with the instructions.
    const ofFolder = project && (await untilStop(folderInstructions(workdir, log), signal));
    const folderFiles = ofFolder?.files ?? [];
    // The same for the project's own instructions, by their hash. A task from before doesn't say what it was told, so its
    // next run only records it. When one of the folder's files can't be read, a conversation that goes on keeps what it
    // has, since the instructions aren't known to have changed.
    // shortcut: with a file that can never be read, it isn't told of other changes either; a new task gets them all.
    const ofProject = projectPart(project, folderFiles);
    const projectTold = ofProject && createHash("sha256").update(ofProject).digest("hex");
    const newProject = !!project && projectTold !== task.projectTold && (!resumed || !!ofFolder?.whole);
    const tellProject = newProject && resumed && task.projectTold !== undefined;
    // Given a signal that's already aborted, cli-funnel still starts the CLI before it ends it.
    if (signal.aborted) {
      release();
      // What the task owns was recorded above, and goes on the task first.
      channel.push({ type: "stopped" });
      channel.close();
      yield* channel;
      return;
    }
    // Only a choice the conversation gets goes on the task as the user's, once it's there (below), so the task never
    // lists one it couldn't follow. One the run can't follow, because it's off in the project or gone, comes off the task.
    // When the skills can't be read, the choices stay for a run that can read them.
    for (const skill of lost) channel.push({ type: "skillOff", skill });
    // Claude Code can leave a command or a subagent running in the background and end its turn, saying it will look
    // later. Nothing would wake it to look, and the task would show as finished, so here it waits for each one.
    // CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR starts each of Claude Code's commands in the task's folder. Its shell
    // would otherwise keep the folder a cd moved to, and the policy never sees a cd that Claude Code runs without
    // asking, so it couldn't tell where a relative path in the next command lands. The documentation limits the
    // setting to the main session. In one run of Claude Code 2.1.319 a subagent's shell went back to the task's folder
    // too, but nothing guarantees that: if a later version lets a subagent's shell keep a cd, its relative paths
    // resolve against the wrong folder and a replaced file goes unasked.
    // shortcut: no folder tracking for subagents, because the requests don't say which come from one.
    // Codex's hook finds Tost Work through the run's address and token, which the commands Codex runs don't get.
    const env = codex
      ? {
          ...this.documents?.env,
          [HOOK_URL_ENV]: new URL("/hook", session.url).toString(),
          [HOOK_TOKEN_ENV]: session.token,
        }
      : {
          ...this.documents?.env,
          CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
          CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: "1",
        };
    const system = instructionsFor(
      task,
      project,
      this.language(),
      this.documents && { skills: this.documents.skills, off: guidesOff },
      this.user(),
      given,
      task.jobId ? (this.job(task.jobId) ?? null) : null,
      this.platform,
      earlier.saved,
      finished,
      folderFiles,
      !!trial,
      fewerQuestions,
      guide?.index ?? null,
    );
    // Until the AI has taken in where its files went (applyEvent marks it), each message says so first.
    const { moved } = task;
    const movedNow =
      project && moved && !moved.told && task.sessionId ? [movedNote(moved, project, workdir, system)] : [];
    // The app sent the same conversation back to its research, whose method it had when it started.
    const hasMethod =
      resumed &&
      isLeftNote(followUp) &&
      !task.takeovers?.length &&
      !task.summaries?.some((s) => s.at > (task.research?.startedAt ?? ""));
    const words = resumed && task.wordsDue ? ownWords(task, followUp) : null;
    const prompt = [
      ...movedNow,
      ...(words ? [words] : []),
      // The words around a skill's chip make sense with the skill's name in its place.
      skillsNamed(promptOf(task, followUp)),
      ...(off.length ? [skillsOffNote(off)] : []),
      // A move's note has the whole instructions, the skills' included, and the note above names those switched off.
      ...(toDrop.length && !movedNow.length ? [droppedSkillsNote(toDrop)] : []),
      ...(resumed && toTell.length && !movedNow.length ? [chosenSkillsNote(toTell)] : []),
      ...(reordered && !movedNow.length ? [skillsOrderNote(chosen)] : []),
      ...(tellProject && !movedNow.length ? [projectNote(ofProject)] : []),
      ...(resumed && fewerQuestions !== !!task.fewerQuestions ? [fewerQuestionsNote(fewerQuestions)] : []),
      ...(resumed && guide && !task.guideTold && !movedNow.length ? [guideNote(guide.index)] : []),
      ...(research ? [researchPart(task.research, this.language(), hasMethod)] : []),
    ]
      .filter((part) => part !== null)
      .join("\n\n");
    const request: RunRequest = {
      selection: { provider, model: task.model, effort, cwd: workdir, access },
      prompt,
      system,
      env,
      ...(apiKey ? { apiKey } : {}),
      // Web search, without asking before each site. Codex searches OpenAI's copy of the web, and in a deep research
      // (#124) the pages as they are now: both run on OpenAI's servers, so nothing here opens a page. Claude Code has
      // its own search tool, which the policy allows. A research that may not search yet has no web tools at all,
      // because Codex's hook doesn't see every search and Claude Code opens some sites without asking. Both pass on
      // what their subagents write, for the activity, and the tool calls they make, for the debug view and the check
      // that each Codex step was allowed.
      providerOptions: codex
        ? { codex: { webSearch: !research ? "cached" : research.searches ? "live" : "disabled", ...SUBAGENTS } }
        : {
            claude: {
              ...SUBAGENTS,
              disallowedTools: [
                ...UNUSED_CLAUDE_TOOLS,
                ...(research && !research.searches ? CLAUDE_WEB_TOOLS : []),
                ...(research?.planning ? CLAUDE_HELPER_TOOLS : []),
              ],
            },
          },
      // While debug is on, every line the CLI prints, for the log. It costs nothing while off. A research on Codex
      // needs them too, to know which pages it opened (ResearchRun.saw); the log still writes them only while debug is on.
      verbose: this.verbose() || (codex && !!research?.searches),
      // Shell commands run in each CLI's sandbox, so they can't write outside the folder. Codex at full stays in it
      // with this, and with no approvals it never runs a command outside it. A sandbox that can't start fails the run
      // rather than letting it go unconfined, except for Claude Code on Windows, which has none: there it runs
      // without one, and setup warns the user (see claudeUnconfined).
      sandbox,
      sessionId: task.sessionId,
      signal,
      planTool: true,
      ...(ignore ? { folderConfig: "ignore" as const } : {}),
      mcpServers: {
        tost_work: {
          type: "http",
          url: session.url,
          headers: { Authorization: `Bearer ${session.token}` },
          autoApprove: true,
        },
      },
      // Claude Code's file tools are held to the folder here. Codex asks nothing at full: its hook calls `gate`.
      ...(codex
        ? {}
        : {
            onApproval: async (request: ApprovalRequest) =>
              this.policy(task.id, await asCodexRequest(request, workdir)),
          }),
    };
    const stream = startAgain(() => this.funnel.stream(request), signal);
    const length = new ConversationLength(task);

    // What the agent wrote since its last tool call. Words followed by a tool call were a note between steps, such as
    // "the table is nearly done", not the answer: they go into the activity, and only the last words are the answer.
    let said = "";
    // The words of each limit cli-funnel reported during the run, and the latest reset time any of them gave. A limit
    // can come before a retry that then fails for another reason, so it counts only when it's the run's last error.
    const limits = new Set<string>();
    let resetAt: string | undefined;
    // The commands running now, by their call's id.
    const commands = new Set<string>();
    let ranCommand = false;
    // Set when Codex started a step its hook never allowed: the hook isn't running, so the task stops.
    let unchecked: string | null = null;
    // However the run ends: the copies kept before commands are settled, the user's files that changed unseen are
    // listed, and the files the task owns go on the task, only when they changed. A run that ended early also lists
    // what its commands made, since the AI never got to say.
    const wrapUp = async (finished: boolean) => {
      // The CLI has ended, and a command that Stop cut short may never say it did. What changes from here isn't its work.
      for (const _ of commands) channel.push({ type: "command", on: false, at: Date.now() });
      commands.clear();
      await this.serial(live, () => this.settleAll(live));
      // Before the folder is listed: it can write to the report, which would then look like a save of the user's.
      await research?.checkAtEnd();
      const after = live.before && (await listFolder(live.workdir, live.log, live.signal));
      await this.unseen(live, after);
      record(await this.ownAtEnd(live, after));
      // Last, because it can take seconds: a file the user saves meanwhile must not be recorded as the task's own.
      if (!finished && ranCommand) await this.unnamed(live, after);
    };
    // What each call that's still open reads of the guide. Only a read that worked can be named under the answer.
    const opening = new Map<string, ActivityLine[]>();
    const pump = (async () => {
      try {
        for await (const event of stream) {
          log.write(event);
          research?.saw(event);
          if (codex && event.type === "tool.start" && GATED.has(event.name) && !live.allowed.has(event.id)) {
            if (!unchecked) {
              unchecked = event.id;
              log.write({ type: "hook.missing", id: event.id, name: event.name });
              abort.abort();
            }
            continue;
          }
          // A subagent's commands count too: any of them can change files it doesn't name.
          if (event.type === "tool.start" && (event.name === "command" || CLAUDE_COMMANDS.has(event.name))) {
            commands.add(event.id);
            ranCommand = true;
            channel.push({ type: "command", on: true, at: Date.now() });
          } else if (event.type === "tool.end" && commands.delete(event.id))
            channel.push({ type: "command", on: false, at: Date.now() });
          for (const heard of length.heard(event)) channel.push(heard);
          if (event.type === "session") {
            channel.push({ type: "session", sessionId: event.sessionId });
            // A summary before the conversation goes on may have taken the words in: then the next message repeats them.
            if (words && !length.summarised) channel.push({ type: "wordsTold" });
            // Once the conversation is there to have been told.
            for (const { id } of chosen) channel.push({ type: "chosen", skill: id });
            if (fewerQuestions !== !!task.fewerQuestions) channel.push({ type: "fewerQuestions", on: fewerQuestions });
            if (newlyTold) channel.push({ type: "skillsTold", skills: skillsTold });
            if (guide && !task.guideTold) channel.push({ type: "guideTold" });
            if (newProject) channel.push({ type: "projectTold", hash: projectTold });
          } else if (event.type === "text.delta") {
            said += event.text;
            channel.push({ type: "text", text: event.text });
          } else if (event.type === "plan") channel.push({ type: "plan", steps: event.steps });
          else if (event.type === "tool.start") {
            const lines = activitiesOf(event.name, event.input, this.documents?.skills, guide?.folders);
            const ofGuide = lines.filter((line) => line.kind === "guide");
            if (ofGuide.length) {
              opening.set(event.id, ofGuide);
              live.read.guide = true;
            }
            if (lines.some((line) => line.kind === "skill" && !line.target?.startsWith("@"))) live.read.skill = true;
            // A subagent's other calls show in the debug view under the line that hands it off, from the log.
            if (event.parentId) continue;
            const note = noteText(said);
            said = "";
            if (note) channel.push({ type: "activity", kind: "note", target: note });
            for (const line of lines)
              if (line.kind !== "guide") channel.push({ type: "activity", ...line, id: event.id });
          } else if (event.type === "subagent.text") {
            const note = noteText(event.text);
            if (note) channel.push({ type: "activity", kind: "note", target: note });
          } else if (event.type === "file.change" && event.status === "done") {
            const path = event.movedTo ?? event.path;
            if (event.kind === "delete") {
              made.delete(path);
              live.own.delete(path);
            } else made.add(path);
            const from = event.movedTo ? { from: event.path } : {};
            channel.push({ type: "file", change: { path, kind: event.kind, role: "made" }, ...from });
          } else if (event.type === "tool.end") {
            // A read that failed still says that the question was about the app, and names no article.
            const read = opening.get(event.id) ?? [];
            opening.delete(event.id);
            const lines = event.error === undefined ? read : read.slice(0, 1).map(({ kind }) => ({ kind }));
            for (const line of lines) channel.push({ type: "activity", ...line, id: event.id });
            await this.serial(live, () => this.settle(live, event.id));
          } else if (event.type === "limit") {
            limits.add(event.detail.trim());
            if (event.resetAt) resetAt = event.resetAt;
            else if (event.retryAfterMs !== undefined)
              resetAt = new Date(Date.now() + event.retryAfterMs).toISOString();
          }
        }
        const result = await stream.result;
        log.write({ type: "run.end", finishReason: result.finishReason, deniedActions: result.deniedActions });
        await wrapUp(!unchecked && result.finishReason !== "cancelled");
        if (unchecked) channel.push({ type: "failed", error: translate(this.language(), "error.codexUnchecked") });
        else if (result.finishReason === "cancelled") channel.push({ type: "stopped" });
        else {
          // The AI answered, so its sign-in works.
          if (onAccount) this.signIn(provider, true);
          if (result.text.trim()) channel.push({ type: "message", text: result.text.trim() });
          const suggestion = this.suggestionAtEnd(live);
          if (suggestion) channel.push({ type: "suggestion", suggestion });
          channel.push({ type: "done" });
        }
      } catch (err) {
        await wrapUp(false);
        if (unchecked) channel.push({ type: "failed", error: translate(this.language(), "error.codexUnchecked") });
        else if (signal.aborted) channel.push({ type: "stopped" });
        else {
          const message = err instanceof Error ? err.message : String(err);
          const code = (err as { code?: unknown } | null)?.code;
          log.write({ type: "run.failed", message, ...(code !== undefined ? { code } : {}) });
          const full = contextFull(err);
          const summarised = length.summarised || !!task.summaries;
          const failed = full
            ? { error: translate(this.language(), summarised ? "task.full" : "task.fullFirst"), contextFull: full }
            : await this.failure(err, provider, onAccount, limits, resetAt);
          // Stop can come while the AI's CLI is asked about its login.
          channel.push(signal.aborted ? { type: "stopped" } : { type: "failed", ...failed });
        }
      } finally {
        // A step still waiting on a card ends with the turn. Its card stays, and the decision starts the next run.
        for (const id of [...live.pending]) this.waiting.get(id)?.(null);
        // Stop takes the cards off the task, so no decision will come for them.
        if (signal.aborted)
          for (const [id, asked] of this.approvals) if (asked.taskId === task.id) this.approvals.delete(id);
        release();
        channel.close();
      }
    })();

    let drained = false;
    try {
      yield* channel;
      drained = true;
    } finally {
      // Whoever reads the run stopped before its end, such as a runner that couldn't save the task: the CLI stops too,
      // so it doesn't go on working in the folder with nobody to see its cards.
      if (!drained) abort.abort();
      await pump;
    }
  }

  /** Has the AI summarise the task's conversation now (summarise.ts). Throws the reason in the user's words. */
  async summarise(task: Task, signal: AbortSignal, tell: (event: EngineEvent) => void): Promise<SummaryOutcome> {
    const provider = task.provider ?? "codex";
    if (!this.online()) throw new Error(this.offline(provider, ONCE_WORDS));
    const onAccount = task.auth !== "key";
    const key = onAccount ? null : this.courseKey();
    if (!onAccount && (!key || KEY_PROVIDER[key.vendor] !== provider)) throw new UserError("error.taskKeyGone");
    const ignore = await this.leavesFolderOut(provider);
    // The same checks as a task's run, though this one can't run a command or write a file.
    if (provider === "codex") await this.codexHook(task.workdir);
    else if (!ignore) await this.claudeFolder(task.workdir);
    const effort = await this.effortNow(provider, task);
    // Stop can come during the checks, and cli-funnel starts the CLI even when it's given a signal already aborted.
    if (signal.aborted) return "stopped";
    return summarise(task, signal, tell, {
      funnel: this.funnel,
      provider,
      effort,
      ...(key ? { apiKey: key.key } : {}),
      ignore,
      log: this.taskLog(task.id, [key?.key]),
      known: async (err, limits, resetAt) => {
        const { error } = await this.failure(err, provider, onAccount, limits, resetAt, ONCE_WORDS);
        // Any other failure keeps the CLI's own words there, in English.
        return error === (err instanceof Error ? err.message : String(err)) ? null : error;
      },
    });
  }

  /**
   * Why a run failed, in the user's words. A sign-in that no longer works gets its own sentence and a way to Settings,
   * and Settings hears of it. On the course key the same words are about the key, so they stay as the CLI wrote them.
   * `limits` are the words of each limit cli-funnel reported during the run, and `resetAt` the latest reset time any
   * of them gave.
   */
  private async failure(
    err: unknown,
    provider: AgentProvider,
    onAccount: boolean,
    limits: Set<string>,
    resetAt: string | undefined,
    words: FailureWords = TASK_WORDS,
  ): Promise<{ error: string; signIn?: AgentProvider; hold?: Pick<ResearchHold, "why" | "until"> }> {
    const message = err instanceof Error ? err.message : String(err);
    const code = (err as { code?: unknown } | null)?.code;
    if (onAccount && isSignInError(message, typeof code === "string" ? code : undefined)) {
      // With no stored login there was nothing to expire: this profile never signed in to the AI, or signed out.
      if ((await this.signedIn(provider)) === false)
        return { error: translate(this.language(), words.notSignedIn, { ai: AI_NAME[provider] }), signIn: provider };
      this.signIn(provider, false);
      return { error: this.signInExpired(provider, words), signIn: provider };
    }
    if (isNetworkError(message)) return { error: this.offline(provider, words), hold: { why: "offline" } };
    // A model the plan has no usage credits for: waiting won't help, another model or credits will.
    if (onAccount && isCreditsError(message))
      return { error: translate(this.language(), words.credits, { ai: AI_NAME[provider] }) };
    // A plan at its usage limit gets its own sentence, with when it frees up, and none of the CLI's words. The error is
    // the limit when its words say so, when a limit event carried the same words, or when it is Claude Code's 429,
    // which cli-funnel reports as a limit. On the course key a limit is the key's, so the words stay as the CLI wrote
    // them.
    if (onAccount && (isLimitError(message) || limits.has(message.trim()) || (limits.size > 0 && code === "429"))) {
      const until = resetAt ? new Date(resetAt) : (codexResetAt(message) ?? claudeResetAt(message));
      // Where a deep research stops, and when it can go on (#124).
      const ahead = until && until > new Date() ? { until: until.toISOString() } : {};
      return { error: this.limitReached(provider, until, words), hold: { why: "limit", ...ahead } };
    }
    // Any other error keeps the CLI's words.
    return { error: message };
  }

  /**
   * A one-off answer from the AI a pick runs on, such as a skill written from the user's description: text in, text
   * out, with no tools, no commands and no files, in an empty folder of its own that goes afterwards. It isn't kept in
   * the AI's history, so it never shows in the user's ChatGPT or Claude. Resolves with null when `signal` stops it,
   * and throws the reason in the user's words when it fails.
   */
  async answerOnce({ pick, system, prompt, schema, signal, onStart, onText }: OnceRequest): Promise<OnceAnswer | null> {
    const { provider, auth, model, effort } = await this.defaults(pick);
    // A Stop while the AI was being picked resolves to null here, so a check below, such as the offline one, can't throw.
    if (signal.aborted) return null;
    onStart?.(provider);
    if (!this.online()) throw new Error(this.offline(provider, ONCE_WORDS));
    const onAccount = auth !== "key";
    let apiKey: string | undefined;
    if (!onAccount) {
      const key = this.courseKey();
      if (!key || KEY_PROVIDER[key.vendor] !== provider) throw new UserError("error.courseKeyGone");
      apiKey = key.key;
    }
    const ignore = await this.leavesFolderOut(provider);
    const cwd = await mkdtemp(join(tmpdir(), "tost-work-once-"));
    const limits = new Set<string>();
    let resetAt: string | undefined;
    try {
      // The same checks as a task's run, though nothing here can run a command or write a file.
      if (provider === "codex") await this.codexHook(cwd);
      else if (!ignore) await this.claudeFolder(cwd);
      const request: RunRequest = {
        selection: { provider, model, effort, cwd, access: "none" },
        prompt,
        system,
        ...(schema ? { responseSchema: schema } : {}),
        ...(apiKey ? { apiKey } : {}),
        ...(ignore ? { folderConfig: "ignore" as const } : {}),
        persist: false,
        signal,
      };
      const stream = startAgain(() => this.funnel.stream(request), signal);
      for await (const event of stream) {
        if (event.type === "text.delta") onText?.(event.text);
        else if (event.type === "limit") {
          limits.add(event.detail.trim());
          if (event.resetAt) resetAt = event.resetAt;
          else if (event.retryAfterMs !== undefined) resetAt = new Date(Date.now() + event.retryAfterMs).toISOString();
        }
      }
      const result = await stream.result;
      if (result.finishReason === "cancelled" || signal.aborted) return null;
      if (onAccount) this.signIn(provider, true);
      return {
        text: result.text,
        ...(result.structured !== undefined ? { structured: result.structured } : {}),
        provider,
        model,
        effort,
      };
    } catch (err) {
      if (signal.aborted) return null;
      if (err instanceof UserError) throw err;
      const failed = await this.failure(err, provider, onAccount, limits, resetAt, ONCE_WORDS);
      // Stop can come while the AI's CLI is asked about its login.
      if (signal.aborted) return null;
      throw new Error(failed.error);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  /** Questions never hold a run: the agent ended its turn, so the runner sends the answer as the next message. */
  answer(_taskId: string, _questionId: string, _answer: string): boolean {
    return false;
  }

  decide(taskId: string, approvalId: string, decision: Decision): boolean {
    const asked = this.approvals.get(approvalId);
    this.approvals.delete(approvalId);
    const waiter = this.waiting.get(approvalId);
    if (waiter) {
      waiter(decision);
      return true;
    }
    // The run that asked is over, and the next one makes the change: it may, without asking a second time.
    if (decision === "allow" && asked?.action === "overwrite") {
      const cleared = this.cleared.get(taskId) ?? new Set<string>();
      for (const path of asked.paths) cleared.add(path);
      this.cleared.set(taskId, cleared);
    }
    return false;
  }

  // Tost Work's tools, called by the agent through the MCP server.

  async ask(taskId: string, questions: QuestionItem[]): Promise<string> {
    const [first, ...more] = questions;
    if (!first) throw new Error("Ask at least one question");
    const live = this.mustLive(taskId);
    if (live.trial) return TRIAL_NO_QUESTIONS;
    const question = { id: randomUUID(), ...first, ...(more.length ? { more } : {}) };
    live.channel.push({ type: "question", question });
    return END_TURN;
  }

  /**
   * The agent's own request before it replaces or deletes files. A file this task made, or one the user already let it
   * replace in this run, needs no card: the agent hears so at once, and only the other files go on the card. A relative
   * path is taken from the task's folder, so the card names the file in full.
   */
  async approve(taskId: string, action: "overwrite" | "delete", paths: string[]): Promise<string> {
    const live = this.mustLive(taskId);
    if (live.listOnly) return LIST_ONLY;
    paths = paths.map((path) => fromFolder(live.workdir, path));
    if (live.trial) {
      const away: string[] = [];
      for (const path of paths) if (await outside(live.workdir, path)) away.push(path);
      if (away.length)
        return `${away.join(", ")} ${away.length === 1 ? "is" : "are"} outside the trial's folder. Work only inside it.`;
      return action === "delete" ? trialDeleted(await this.trialDelete(live, paths)) : trialNoApproval(paths);
    }
    const free: string[] = [];
    if (action === "overwrite") for (const path of paths) if (await this.mayChange(live, path)) free.push(path);
    const asked = paths.filter((path) => !free.includes(path));
    if (!asked.length) return noApprovalNeeded(free);
    const kept = live.research?.refusesChange();
    if (kept) return kept;
    const id = randomUUID();
    this.approvals.set(id, { taskId, action, paths: asked });
    live.channel.push({ type: "approval", approval: { id, action, paths: asked } });
    return free.length ? `${APPROVAL_END} ${noApprovalNeeded(free)}` : APPROVAL_END;
  }

  /**
   * Lists a file the agent made, changed or deleted. A file it says it made or changed that isn't there isn't listed:
   * the agent named the wrong path, as when it counted on a cd from an earlier command. It hears so, and where a file
   * of that name is at the top of the task's folder, but the choice of path stays with it. A relative path is taken
   * from the task's folder, and a file outside the folder isn't listed, since the task may change only what's inside.
   */
  async reportFile(
    taskId: string,
    report: { path: string; kind: "add" | "update" | "delete" },
  ): Promise<string | null> {
    const live = this.mustLive(taskId);
    const change = { ...report, path: fromFolder(live.workdir, report.path) };
    if (await outside(live.workdir, change.path))
      throw new Error(`${change.path} is outside the task's folder, so it isn't listed. Work only inside it.`);
    if (change.kind !== "delete" && !(await exists(change.path))) {
      const top = join(live.workdir, basename(change.path));
      const there = top !== change.path && (await exists(top));
      throw new Error(
        `There's no file at ${change.path}, so it isn't listed.${there ? ` There is one at ${top}.` : ""} A cd in one command doesn't carry over to the next. Check where the file is and report that path.`,
      );
    }
    live.channel.push({ type: "file", change: { ...change, role: "made" } });
    return change.kind === "delete" ? null : ((await live.research?.checkReport(change.path)) ?? null);
  }

  /** Something the agent says about its deep research (#124). */
  async research(taskId: string, call: ResearchCall): Promise<string> {
    const { research } = this.mustLive(taskId);
    return research ? research.call(call) : "This task isn't a deep research.";
  }

  /**
   * Makes a PDF next to an Office file in the task's folder, and adds it to the task. It takes the place of the one the
   * task made of the same file before, so a correction leaves no old one behind. Only one Tost Work saw the task make,
   * and that still looks as the task left it: a PDF of the user's, or of another Office file, stays, and the new one
   * gets a free name. One from work that's finished is the user's by then, so a copy is kept as its earlier version.
   */
  async makePdf(taskId: string, path: string): Promise<string> {
    const live = this.mustLive(taskId);
    if (live.listOnly) return LIST_ONLY;
    if (live.research?.planning) return PLAN_FIRST;
    if (!this.documents) throw new Error("This build of Tost Work can't make PDFs");
    const source = await realpath(fromFolder(live.workdir, path));
    if (!inside(await realpath(live.workdir), source)) throw new UserError("error.fileOutside");
    // The PDF of a report carries its sources too, whichever of the two the AI does first.
    const missing = await live.research?.beforePdf(source);
    if (missing) return missing;
    const folder = dirname(source);
    const name = `${basename(source, extname(source))}.pdf`;
    // The one the task made of the same file, in this run or, as when it goes over a report, in an earlier one.
    const { path: wanted, stamp } = live.pdfs.get(source) ?? { path: join(folder, name), stamp: null };
    const free = await freeName(folder, name);
    await this.documents.makePdf(source, free);
    // Without a copy, as when it's gone or in a research, which leaves the user's files alone, it isn't replaced.
    const theirs = !!stamp && !live.made.has(wanted);
    const copy =
      theirs && !live.research?.refusesChange()
        ? await this.copies?.keep(live.task, wanted, "overwrite").catch(() => undefined)
        : undefined;
    // One the user saved since stays, and one open in another program can't be replaced on Windows: the new one
    // then keeps its free name.
    const now = stamp ? await stampOf(wanted) : null;
    if (stamp && now && !sameStamp(stamp, now)) this.leaveToUser(live, wanted, now);
    const replaced =
      free !== wanted &&
      !!stamp &&
      !!now &&
      sameStamp(stamp, now) &&
      (!theirs || !!copy) &&
      !live.signal.aborted &&
      (await rename(free, wanted).then(
        () => true,
        () => false,
      ));
    const target = replaced ? wanted : free;
    for (const [other, { path }] of live.pdfs) if (path === target) live.pdfs.delete(other);
    const pdf: MadePdf = { path: target, stamp: await stampOf(target) };
    live.pdfs.set(source, pdf);
    live.channel.push({ type: "pdf", source, pdf });
    live.made.add(target);
    if (!replaced) live.own.add(target);
    // One copy is enough: this one, rather than the one a command that named the PDF left, which a command that ends
    // meanwhile must not list.
    await this.serial(live, async () => {
      const spare = replaced && copy ? live.provisional.get(target)?.copy : copy;
      if (spare) await this.drop(live, spare);
      if (replaced && copy) live.provisional.delete(target);
    });
    if (replaced && copy) live.channel.push({ type: "kept", copy, kind: "update" });
    else live.channel.push({ type: "file", change: { path: target, kind: replaced ? "update" : "add", role: "made" } });
    return `Made ${target}${replaced ? ", in place of the one you had made" : ""}. Tell the user where it is.`;
  }

  /** A file of the task's that the user changed is theirs from then on, as if it had been there when the run started. */
  private leaveToUser(live: Live, path: string, stamp: FileStamp): void {
    live.made.delete(path);
    live.own.delete(path);
    live.before?.set(pathKey(path), { path, stamp });
  }

  async review(taskId: string, review: Review): Promise<void> {
    this.mustLive(taskId).channel.push({ type: "review", review });
  }

  /** The sections a run may suggest, named as the user's screen names them. Skills isn't one for work that followed one. */
  private sectionsFor(task: Task): SectionToSuggest[] {
    const followed = !!task.skills?.length || (task.skillsUsed ?? []).some((id) => !id.startsWith("@"));
    return this.suggested()
      .filter((section) => section !== "skills" || !followed)
      .map((section) => ({ section, name: translate(this.language(), SUGGESTED[section].name) }));
  }

  /** Keeps the section the agent suggested until the run ends. Words that don't fit the line are left out. */
  suggest(taskId: string, given: { section: SuggestedSection; ask: string; how: string }): void {
    const live = this.mustLive(taskId);
    const section = live.sections.find((s) => s.section === given.section);
    const words = section && suggestionWords(given, section.name);
    live.log.write({ type: "suggestion", ...given, kept: !!words });
    if (words) live.suggestion = { section: given.section, ...words };
  }

  /**
   * The suggestion that goes on the task as its run ends, checked against the settings as they are by then. None after
   * an answer about the app, which already names the articles that fit, nor one for Skills after work that followed one.
   */
  private suggestionAtEnd({ suggestion, read }: Live): Suggestion | null {
    if (!suggestion || read.guide || (suggestion.section === "skills" && read.skill)) return null;
    return this.suggested().includes(suggestion.section) ? suggestion : null;
  }

  /**
   * One step Codex is about to take, from its PreToolUse hook, decided by the same policy as Claude Code's approvals.
   * A step the policy allows is recorded, so the run can tell it from a step the hook never saw.
   */
  async gate(taskId: string, body: unknown): Promise<HookAnswer> {
    const live = this.live.get(taskId);
    if (!live || live.signal.aborted) return { decision: "deny", reason: "This task isn't running any more." };
    const call = hookCall(body);
    if (!call) {
      live.log.write({ type: "hook", decision: "deny", reason: "unreadable" });
      return { decision: "deny", reason: "Tost Work couldn't read this step." };
    }
    const request = gateRequest(call);
    let decision: ApprovalDecision = "allow";
    if ("refuse" in request) decision = { decision: "deny", message: request.refuse };
    else
      for (const step of [request.command, request.change, request.other]) {
        if (!step) continue;
        decision = await this.policy(taskId, step);
        if (!allows(decision)) break;
      }
    // Stop can come while a card is open: then nothing more runs, even a step the user has just allowed.
    const allowed = allows(decision) && !live.signal.aborted && this.live.get(taskId) === live;
    const reason =
      typeof decision === "object" && decision.message ? decision.message : "Tost Work didn't allow this step.";
    live.log.write({ type: "hook", id: call.id, tool: call.tool, decision: allowed ? "allow" : "deny" });
    if (!allowed) return { decision: "deny", reason: live.signal.aborted ? "This task was stopped." : reason };
    live.allowed.add(call.id);
    if (!("refuse" in request) && request.other) live.research?.hooked(request.other);
    return { decision: "allow" };
  }

  /** The task's run, unless it ended or was stopped: after Stop nothing new goes on the task. */
  private mustLive(taskId: string): Live {
    const live = this.live.get(taskId);
    if (!live || live.signal.aborted) throw new UserError("error.notRunning");
    return live;
  }

  /**
   * What the agent may do without the user: new files, changes to files this task made, and commands that neither
   * delete nor replace a file that was already there. Changing such a file, with a tool or a command, or deleting one,
   * goes through the approval card, and Tost Work
   * keeps the copy or moves the file to the Trash before the agent hears back. Nothing is written outside the task's
   * folder, and commands stay in the sandbox.
   */
  private async policy(taskId: string, request: ApprovalRequest): Promise<ApprovalDecision> {
    const live = this.live.get(taskId);
    if (!live) return { decision: "deny", message: "This task isn't running any more." };
    if (request.tool.startsWith("mcp:")) return "allow";
    const refused = live.research?.refuses(request);
    if (refused) return { decision: "deny", message: refused };
    if (live.listOnly && (request.tool === "command" || request.tool === "file_change"))
      return { decision: "deny", message: LIST_ONLY };
    // Claude Code's own question tool can't reach the user from here, so questions go through ask_user.
    if (request.tool === "AskUserQuestion")
      return { decision: "deny", message: "Ask the user with the ask_user tool, then end your turn." };
    if (request.tool === "command") {
      const input = (request.input ?? {}) as {
        command?: unknown;
        cwd?: unknown;
        dangerouslyDisableSandbox?: unknown;
        shell?: unknown;
      };
      const command = String(input.command ?? "");
      // Claude Code asks this way to run a command outside its sandbox.
      if (input.dangerouslyDisableSandbox === true)
        return {
          decision: "deny",
          message: "Commands run only inside the sandbox. Run it again without dangerouslyDisableSandbox.",
        };
      const cwd = typeof input.cwd === "string" ? input.cwd : null;
      const powershell = input.shell === "powershell";
      // A command that only reads a script, such as cat clean.sh, doesn't run it.
      const scripts = onlyReads(command, cwd ?? live.workdir, powershell)
        ? []
        : await this.scriptsIn(live, command, cwd ?? live.workdir, powershell);
      if (!scripts)
        return {
          decision: "deny",
          message:
            "This command runs more scripts than Tost Work reads before a command runs. Run them in smaller groups.",
        };
      if (deletesFiles(command) || scripts.some((s) => scriptDeletes(s.name, s.text)))
        return {
          decision: "deny",
          message: `Don't delete files with commands. Call ${deleteWith(live.trial)}`,
        };
      // What's typed into a shell that's already running isn't checked, so commands can't open one to type into.
      if (opensShell(command))
        return {
          decision: "deny",
          message:
            "This command leaves a shell or an interpreter waiting for typed input, which Tost Work can't check. Run a script by its path (python3 convert.py, bash build.sh), or pass the code with -c (python3 -c '…', bash -c '…'), in this one call.",
        };
      return this.commandOverwrites(taskId, live, request.id, command, cwd, powershell, scripts);
    }
    if (request.tool !== "file_change") return "allow";

    const changes = changesOf(request.input);
    for (const c of changes)
      for (const target of [c.path, c.movedTo])
        if (target && (await outside(live.workdir, target)))
          return { decision: "deny", message: "Work only inside the task's folder." };
    for (const c of changes)
      for (const target of [c.path, c.movedTo])
        if (target && (await agentSettings(live.workdir, target))) return SETTINGS_REFUSED;
    const deletes = changes.filter((c) => c.kind === "delete").map((c) => c.path);
    const kept = deletes.length ? live.research?.refusesChange() : null;
    if (kept) return { decision: "deny", message: kept };
    // The user allowed replacing these, not deleting them: a model sometimes deletes a file to add it again in a later
    // patch, which would put a delete card after the overwrite card the user just answered.
    const replaced = deletes.filter((path) => live.replacing.has(pathKey(path)));
    if (replaced.length)
      return {
        decision: "deny",
        message: `The user allowed replacing ${replaced.join(", ")}, so leave it in place and write the whole new file with Add File in one patch, which replaces it.`,
      };
    // A file that's already there is overwritten by a change, by an add (a patch's Add File replaces it) and by a move
    // onto it, unless the task made it.
    const overwrites: string[] = [];
    for (const c of changes) {
      if (c.kind === "delete") continue;
      const targets = [c.kind === "add" && !(await exists(c.path)) ? null : c.path];
      if (c.movedTo && (await exists(c.movedTo))) targets.push(c.movedTo);
      for (const target of targets)
        if (target && !overwrites.includes(target) && !(await this.mayChange(live, target))) overwrites.push(target);
    }
    // In a trial the files are copies and nobody decides: they're deleted here, since no one moves them to the Trash.
    if (deletes.length && live.trial && !live.signal.aborted) {
      const done = await this.trialDelete(live, deletes);
      for (const path of done.deleted) live.trashed.add(path);
      return { decision: "deny", message: trialDeleted(done) };
    }
    if (deletes.length) {
      const decided = await this.askApproval(taskId, "delete", deletes);
      if (decided === "allow") for (const path of deletes) live.trashed.add(path);
      return {
        decision: "deny",
        message:
          decided !== "allow"
            ? "The user wants to keep these files. Leave them as they are."
            : `The user allowed it, and Tost Work moved the files to the ${trashName(process.platform)}. Don't delete them again.`,
      };
    }
    return this.overwrite(taskId, live, overwrites);
  }

  /**
   * A command that writes files goes through the same card as a file change when it would replace a file that was
   * already in the task's folder. It runs only once the user allows it, after the copy is kept. The files it writes
   * that weren't there yet count as made by the task. Files outside the folder are left to the sandbox. `cwd` is the
   * folder Codex's hook names; Claude Code's requests name none, and each of its commands starts in the task's folder
   * (see the run's env). Any other user's file the command names gets a copy before it runs (`copyNamed`), and one too
   * big to copy goes on the card too. `powershell` when the command is for PowerShell, as from Claude Code's PowerShell
   * tool; a command Codex runs in PowerShell names it, and the reader finds that on its own. `scripts` are the ones
   * the command runs (`scriptsIn`). A write to the AI's settings in the folder is refused, as for a file change, and
   * so is a move from the folder to outside it, which takes the files away from the user as a deletion would.
   */
  private async commandOverwrites(
    taskId: string,
    live: Live,
    id: string,
    command: string,
    cwd: string | null,
    powershell: boolean,
    scripts: { name: string; text: string }[],
  ): Promise<ApprovalDecision> {
    const from = cwd ?? live.workdir;
    const writes = commandWrites(command, from, undefined, powershell);
    // Where a moved file lands: in the target when it's a folder, such as the task's folder itself (mv sub/a.txt .),
    // or at the target, a file's path, otherwise.
    const lands = async (target: WriteTarget, from: WriteTarget) =>
      target.folder || (await stat(target.path).catch(() => null))?.isDirectory()
        ? join(target.path, basename(from.path))
        : target.path;
    // A move changes its source as much as its target, so moving the AI's settings away is refused as writing them is.
    for (const target of writes.targets)
      if (
        target.moves &&
        target.from &&
        !(await outside(live.workdir, target.from.path)) &&
        (await agentSettings(live.workdir, target.from.path))
      )
        return SETTINGS_REFUSED;
    for (const target of writes.targets)
      if (
        target.moves &&
        target.from &&
        !(await outside(live.workdir, target.from.path)) &&
        (await outside(live.workdir, await lands(target, target.from)))
      )
        return {
          decision: "deny",
          message: `Don't move files out of the task's folder. To remove them, call ${deleteWith(live.trial)}`,
        };
    const overwrites: string[] = [];
    const added: string[] = [];
    for (const path of await writtenPaths(writes.targets, from)) {
      if (await outside(live.workdir, path)) continue;
      if (await agentSettings(live.workdir, path)) return SETTINGS_REFUSED;
      const entry = await stat(path).catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
        throw err;
      });
      if (!entry) added.push(path);
      else if (entry.isFile() && !(await this.mayChange(live, path))) overwrites.push(path);
    }
    // A research leaves the user's files as they are, so code that says it writes one is refused, not only copied.
    if (live.research?.readOnly) {
      const code = [command, ...scripts.map((s) => s.text)].join("\n");
      for (const path of live.theirs?.named(code, live.workdir, from) ?? [])
        if (!overwrites.includes(path) && writesInCode(code, basename(path)) && !(await this.mayChange(live, path)))
          overwrites.push(path);
    }
    const named = await this.copyNamed(live, id, command, from, overwrites, powershell, scripts);
    const decision = await this.overwrite(taskId, live, [...overwrites, ...named.ask]);
    if (!allows(decision)) {
      await this.serial(live, () => this.dropUnused(live, id, named.copied));
      return decision;
    }
    for (const path of added) live.made.add(path);
    return decision;
  }

  /** Runs work on the run's copies after whatever work on them came first. */
  private serial<T>(live: Live, work: () => Promise<T>): Promise<T> {
    const done = live.queue.then(work);
    // The next piece waits for this one however it ends; this one's failure reaches its own caller.
    live.queue = done.then(
      () => undefined,
      () => undefined,
    );
    return done;
  }

  /**
   * Keeps a copy of each user's file a command names, before it runs, when the policy can't tell what the command does
   * with it: code for an interpreter, a script, a path in a variable. A file is named by its name, its path from the
   * folder or its full path, anywhere in the command or in a small script in the folder that the command names. A
   * command that only reads (cat, grep, Get-Content, `officecli view`) needs no copy, and neither do files the card
   * already covers (`skip`), files the task may change, or a file that has its copy in this run already: one copy per
   * file per run, however many commands name it. A file bigger than COPY_MAX, or one that can't be copied, goes on the
   * card instead (`ask`). `copied` are the copies made for this command.
   * shortcut: a name the command builds (`'Preventivo' + '.txt'`, a loop over the folder) isn't found here; the check
   * at the run's end lists such a change, without an earlier version.
   */
  private async copyNamed(
    live: Live,
    id: string,
    command: string,
    cwd: string,
    skip: string[],
    powershell: boolean,
    scripts: { text: string }[],
  ): Promise<{ ask: string[]; copied: string[] }> {
    const none = { ask: [], copied: [] };
    const { theirs } = live;
    if (!this.copies || !theirs || onlyReads(command, cwd, powershell)) return none;
    const text = [command, ...scripts.map((s) => s.text)].join("\n");
    const named = theirs.named(text, live.workdir, cwd).filter((path) => !skip.includes(path));
    if (!named.length) return none;
    const copies = this.copies;
    return this.serial(live, async () => {
      const ask: string[] = [];
      const copied: string[] = [];
      for (const path of named) {
        if (live.made.has(path)) continue;
        const kept = live.provisional.get(path);
        if (kept) {
          // A file that changed since its copy, by a step that didn't name it, keeps that copy as its earlier version.
          if (await this.settled(live, path, kept, false)) continue;
          if (live.provisional.has(path)) {
            kept.running.add(id);
            continue;
          }
          // Another task changed it: this command starts from what that one left, which gets a copy of its own.
        }
        const entry = await stat(path).catch((err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
          throw err;
        });
        if (!entry?.isFile()) continue;
        if (entry.size > COPY_MAX) {
          ask.push(path);
          continue;
        }
        try {
          const at = Date.now();
          const copy = await copies.keep(live.task, path, "overwrite");
          const stamp = { mtimeMs: entry.mtimeMs, size: entry.size };
          live.provisional.set(path, { copy, at, stamp, running: new Set([id]) });
          copied.push(path);
        } catch (err) {
          // Gone meanwhile: nothing to keep. Any other failure leaves the file to the card, where the user decides.
          if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
          live.log.write({ type: "copy.failed", path, message: err instanceof Error ? err.message : String(err) });
          ask.push(path);
        }
      }
      return { ask, copied };
    });
  }

  /**
   * The scripts a command names that are in the task's folder and small enough to read, by name and text. A relative
   * name is looked for in the folder the command starts in and in each one its cd commands go to, and every one found
   * is read, since the reader can't tell which of them the command runs.
   */
  private async scriptsIn(
    live: Live,
    command: string,
    cwd: string,
    powershell: boolean,
  ): Promise<{ name: string; text: string }[] | null> {
    const texts: { name: string; text: string }[] = [];
    // Each file's text by its device and inode, read as bigints because an NTFS inode can pass 2^53.
    const read = new Map<string, string | null>();
    const checked = new Set<string>();
    const paths = pathsFor(cwd);
    const folders = commandFolders(command, cwd, powershell);
    for (const name of scriptsNamed(command))
      for (const path of new Set(folders.map((folder) => paths.resolve(folder, name)))) {
        if (await outside(live.workdir, path)) continue;
        const entry = await stat(path, { bigint: true }).catch(() => null);
        if (!entry?.isFile() || entry.size > BigInt(SCRIPT_MAX)) continue;
        // One file reached through several folders, such as links to one folder, is read once, and checked once for
        // each name it's run by, since the name decides how it's read: tidy.py as Python, clean.sh as shell. Past
        // SCRIPTS_MAX files the command is refused rather than run with some of its scripts unread.
        const key = `${entry.dev}:${entry.ino}`;
        if (checked.has(`${key}/${name}`)) continue;
        checked.add(`${key}/${name}`);
        if (!read.has(key)) {
          if (read.size === SCRIPTS_MAX) return null;
          // A script that can't be read is left out: what it changes, the check at the run's end lists.
          read.set(key, await readFile(path, "utf8").catch(() => null));
        }
        const text = read.get(key);
        if (text != null) texts.push({ name, text });
      }
    return texts;
  }

  /** Drops the copies made for a command the user didn't let run, unless another command still counts on them. */
  private async dropUnused(live: Live, id: string, paths: string[]): Promise<void> {
    for (const path of paths) {
      const kept = live.provisional.get(path);
      if (!kept) continue;
      kept.running.delete(id);
      if (kept.running.size) continue;
      live.provisional.delete(path);
      await this.drop(live, kept.copy);
    }
  }

  private async drop(live: Live, copy: KeptCopy): Promise<void> {
    // A copy that can't be removed only takes space: the run goes on, and the log says so.
    await this.copies?.drop(copy).catch((err: unknown) => {
      live.log.write({
        type: "copy.drop-failed",
        copy: copy.copy,
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }

  /**
   * Whether a copied file changed since its copy was kept. One that changed or is gone keeps the copy as its earlier
   * version and is listed as changed or deleted by the task, exactly as after an allowed card, and the task may change
   * it again in this run without another copy. At the run's end (`ending`) the copy of a file that didn't change is
   * dropped; before that it stays, for the next command that names the file. The copy of a file that another task
   * changed goes too, since that task has the earlier version.
   */
  private async settled(live: Live, path: string, kept: Provisional, ending: boolean): Promise<boolean> {
    const now = await stampOf(path);
    if (now && sameStamp(now, kept.stamp)) {
      if (ending) {
        live.provisional.delete(path);
        await this.drop(live, kept.copy);
      }
      return false;
    }
    live.provisional.delete(path);
    if (await live.byAnother?.(path, kept.at)) {
      await this.drop(live, kept.copy);
      return false;
    }
    const gone = !(await lstat(path).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    }));
    // Like a file the user let the task replace: the copy covers it for the rest of the run, even once it's gone.
    live.made.add(path);
    live.channel.push({ type: "kept", copy: kept.copy, kind: gone ? "delete" : "update" });
    return true;
  }

  /** A command ended: each file it named, and no other running command still names, is compared with its copy. */
  private async settle(live: Live, id: string): Promise<void> {
    for (const [path, kept] of [...live.provisional])
      if (kept.running.delete(id) && !kept.running.size) await this.settleOne(live, path, kept, false);
  }

  /** At the run's end, every copy still held is compared with its file, whether or not its command's end came. */
  private async settleAll(live: Live): Promise<void> {
    for (const [path, kept] of [...live.provisional]) await this.settleOne(live, path, kept, true);
  }

  private async settleOne(live: Live, path: string, kept: Provisional, ending: boolean): Promise<void> {
    try {
      await this.settled(live, path, kept, ending);
    } catch (err) {
      // A file that can't be looked at doesn't fail the run: its copy stays in the kept folder, unlisted, and the log
      // says so.
      live.log.write({ type: "copy.settle-failed", path, message: err instanceof Error ? err.message : String(err) });
    }
  }

  /**
   * Lists the user's files that changed or went during the run with neither a card nor a copy: a script that walked
   * the folder, or code that built a file's name. There's no earlier version to give back, but the user sees what
   * changed. Needs both listings, so a run with too many files, or one that Stop ended, lists none. What another task
   * changed meanwhile is that task's.
   */
  private async unseen(live: Live, after: Map<string, Listed> | null): Promise<void> {
    if (!live.before || !after) return;
    for (const [key, was] of live.before) {
      const { path, stamp } = was;
      if (!stamp || live.startOwn.has(path) || live.made.has(path) || live.trashed.has(path)) continue;
      const now = after.get(key);
      if (now?.stamp && sameStamp(stamp, now.stamp)) continue;
      if (await live.byAnother?.(path, live.since, was.changedAt)) continue;
      live.channel.push({
        type: "file",
        change: { path, kind: now ? "update" : "delete", role: "made" },
        unkept: true,
      });
    }
  }

  /**
   * Lists the new files this run's commands made when it ended early, by Stop or a failure: the AI, which names such
   * files at the end, never got there. Only the ones the user would look for, the last changed first. They're listed
   * and nothing more: changing one later asks first, and restoring the folder decides by itself whose each file is.
   * A link isn't listed, since "Save a copy" refuses one that leads out of the folder. After Stop the folder is read
   * here, for at most STOPPED_LISTING_MS. A deep research's notes aren't the user's files.
   */
  private async unnamed(live: Live, after: Map<string, Listed> | null): Promise<void> {
    const { before, workdir, byCommand } = live;
    if (!before || !byCommand || live.research) return;
    const stopped = live.signal.aborted;
    const signal = stopped ? AbortSignal.timeout(STOPPED_LISTING_MS) : live.signal;
    const now = stopped ? await listFolder(workdir, live.log, signal) : after;
    if (!now) return;
    const byOne = byCommand();
    const news = [...now]
      .flatMap(([key, { path, stamp, changedAt }]) =>
        stamp && changedAt !== undefined && !before.has(key) && byOne(path, changedAt) ? [{ path, at: changedAt }] : [],
      )
      .filter(({ path }) => relative(workdir, path).split(sep).every(namedByUser))
      .sort((a, b) => b.at - a.at);
    for (const { path } of news.slice(0, UNNAMED_MAX))
      live.channel.push({ type: "file", change: { path, kind: "add", role: "made" }, found: true });
  }

  /**
   * Whether the agent may change a file without asking: one it may already change (`made`), or one that's there now
   * but wasn't when the run started, such as a file a script made, which no reader of commands can tell. Without a
   * listing, no file counts as new. Each file found this way is the task's own from then on, saved on the task when the
   * run ends.
   */
  private async mayChange(live: Live, path: string): Promise<boolean> {
    if (live.made.has(path)) return true;
    const { before } = live;
    if (!before || !(await exists(path))) return false;
    const real = await realTarget(path);
    if (!real) return false;
    if (before.has(pathKey(path)) || before.has(pathKey(real))) return false;
    live.made.add(path);
    live.own.add(path);
    return true;
  }

  /**
   * The files the task owns once the run ends: those it owned before, those found while it ran, and every other file
   * that's in the folder now and wasn't when the run started, less any that are gone or another task's.
   * Without both listings only the first two count. Each comes with how it looks now, which the next run compares with,
   * so a change the task made in this run isn't taken for the user's. Those it already owned are looked at first: whose
   * a new file is can take a while to tell, and a save of the user's meanwhile must not be taken for the task's. Stop
   * ends the wait for that.
   */
  private async ownAtEnd(live: Live, after: Map<string, Listed> | null): Promise<Owned> {
    const { before } = live;
    const own: Owned = { paths: [], seen: {} };
    const add = (path: string, stamp: FileStamp) => {
      own.paths.push(path);
      own.seen[path] = stamp;
    };
    for (const path of live.own) {
      if (own.paths.length >= OWN_MAX) return own;
      // A file that's gone, or that can't be read now, is left out: changing it later asks first.
      const stamp = await stampOf(path);
      if (stamp) add(path, stamp);
    }
    if (!before || !after) return own;
    for (const [key, { path, stamp }] of after) {
      if (own.paths.length >= OWN_MAX || live.signal.aborted) break;
      if (!stamp || before.has(key) || live.own.has(path)) continue;
      const another = live.byAnother ? await untilStop(live.byAnother(path, live.since), live.signal) : false;
      // As the listing saw it: one the user saved since looks different to the next run, which then asks.
      if (another === false) add(path, stamp);
    }
    return own;
  }

  /** Asks before files that were already there are replaced, unless there are none. */
  private async overwrite(taskId: string, live: Live, overwrites: string[]): Promise<ApprovalDecision> {
    if (!overwrites.length) return "allow";
    const kept = live.research?.refusesChange();
    if (kept) return { decision: "deny", message: kept };
    const decided = (await this.askApproval(taskId, "overwrite", overwrites)) ?? "refuse";
    if (decided !== "allow") return { decision: "deny", message: OVERWRITE_NOTE[decided](overwrites.join(", ")) };
    // A copy is kept now, so a second try at the same change in this run doesn't ask again: Codex refuses a patch that
    // deletes and adds one file, and the model then sends the same change as an update.
    for (const path of overwrites) {
      live.made.add(path);
      live.replacing.add(pathKey(path));
    }
    return "allow";
  }

  /**
   * Shows the card for a step that waits on the user, and waits for the decision or for the run to end. A task shows
   * one card at a time, so a step that asks while another card is up, as parallel steps can, waits for its decision.
   */
  private askApproval(taskId: string, action: "overwrite" | "delete", paths: string[]): Promise<Decision | null> {
    const live = this.live.get(taskId);
    // After Stop nothing new goes on the task: an abort that already happened never fires its listener.
    if (!live || live.signal.aborted) return Promise.resolve(null);
    // In a trial the files are copies and nobody decides: a change goes ahead. A deletion never asks here, since gate
    // deletes a trial's files itself.
    if (live.trial) return Promise.resolve("allow");
    const asked = live.cards.then(() => this.showCard(taskId, live, action, paths));
    live.cards = asked;
    return asked;
  }

  /**
   * Deletes a trial's copies, those inside its folder only, and gives the paths deleted and those refused (removeInside).
   * A path with nothing there counts as deleted. Each file that goes, a folder's included, comes off the trial's list,
   * so the trial never offers to open a file that's gone.
   */
  private async trialDelete(live: Live, paths: string[]): Promise<{ deleted: string[]; refused: string[] }> {
    const done = { deleted: [] as string[], refused: [] as string[] };
    for (const path of paths) {
      const gone = await removeInside(live.workdir, path, this.trialAside);
      (gone ? done.deleted : done.refused).push(path);
      for (const file of gone ?? [])
        live.channel.push({ type: "file", change: { path: file, kind: "delete", role: "made" } });
    }
    return done;
  }

  private showCard(
    taskId: string,
    live: Live,
    action: "overwrite" | "delete",
    paths: string[],
  ): Promise<Decision | null> {
    // The run ended while the card waited its turn, by Stop or with the turn: it never goes up.
    if (live.signal.aborted || this.live.get(taskId) !== live) return Promise.resolve(null);
    const id = randomUUID();
    this.approvals.set(id, { taskId, action, paths });
    return new Promise((resolve) => {
      const done = (reply: Decision | null) => {
        this.waiting.delete(id);
        live.pending.delete(id);
        live.signal.removeEventListener("abort", stop);
        resolve(reply);
      };
      const stop = () => done(null);
      this.waiting.set(id, done);
      live.pending.add(id);
      live.signal.addEventListener("abort", stop, { once: true });
      live.channel.push({ type: "approval", approval: { id, action, paths } });
    });
  }
}
