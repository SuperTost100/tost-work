import type { LogLine } from "./debug";
import type { CliUpdateResult, InstallResult } from "./install";
import type {
  AgentProvider,
  Answer,
  CourseKey,
  Decision,
  FolderPlan,
  FolderUndone,
  Job,
  JobDraft,
  Project,
  ProjectOverview,
  ResultKind,
  Settings,
  Skill,
  SkillDraft,
  SkillPlace,
  SkillVersion,
  Task,
} from "./model";
import type { ModelChoices, ModelPick } from "./modelChoice";
import type { PlanUse, ResearchAction, ResearchPlan } from "./research";
import type { SandboxReadiness } from "./sandbox";
import type { SkillByAi, Trial, TrialInput, WritingProgress } from "./skillAi";
import type { SkillFromTask, SkillUpdate, SkillUpdateInput } from "./skillFromTask";
import type { SummaryOutcome } from "./summaries";

export interface NewProjectInput {
  name: string;
  description?: string;
  folder: string;
}

export interface ProjectPatch {
  name?: string;
  description?: string;
  instructions?: string;
  /** Only while the project's folder is gone: the folder the user chose instead. */
  folder?: string;
  /** What the project's new tasks start on; null makes them follow the rest of the app again. */
  modelPick?: ModelPick | null;
}

export interface NewTaskInput {
  projectId: string | null;
  brief: string;
  attachments?: string[];
  /** What the task runs on. Missing means the project's AI, or else the last pick, as Settings remembers it. */
  pick?: ModelPick;
  /** The skill the user chose for it, by folder name. Missing leaves the choice to the AI. */
  skill?: string;
  /** Starts it as a deep research (#124). */
  research?: boolean;
}

/** The files of a project's or a task's folder that "@" in the task box lists. */
export interface FolderFiles {
  /** The folder, as a whole path. */
  folder: string;
  /** The files' paths from the folder, with "/" between the parts, the last changed first. */
  files: string[];
  /** The folder holds more than the list does. */
  cut: boolean;
}
/** Whose folder to list: only a project or a task the app knows, never a path. */
export type FolderOf = { project: string } | { task: string };

export interface FileContent {
  name: string;
  /** Lower-case extension without the dot, for example "docx". */
  ext: string;
  bytes: Uint8Array;
}

export interface SaveResult {
  folder: string;
  /** Paths written. Fewer than the task's files when the user cancelled at a name clash. */
  saved: string[];
}

/** An agent CLI and the subscription signed in to it: Codex for ChatGPT, Claude Code for Claude. */
export interface AgentAccount {
  installed: boolean;
  version?: string;
  loggedIn: boolean;
  /**
   * Set when the CLI still has a stored login but a run found that it no longer works (expired or revoked). `loggedIn`
   * is then false, until a new sign-in or a run that works.
   */
  needsSignIn?: true;
  account?: string;
  plan?: string;
}

/** Progress of a sign-in, pushed to the interface while it runs. */
export type SignInEvent =
  | { type: "link"; url: string }
  | { type: "code"; message: string }
  | { type: "done"; account: AgentAccount }
  | { type: "error"; message: string };

/** What a menu bar item asks the window to do. */
/** What the Task menu acts on: whether a task is open, and whether it's working and can be stopped. */
export interface MenuState {
  task: boolean;
  running: boolean;
}

export type MenuAction =
  | "new-task"
  | "new-project"
  | "quick-edit"
  | "settings"
  | "about"
  | "send"
  | "stop"
  | "rename"
  | "reveal"
  | "toggle-sidebar"
  | "report"
  /** Opens the card with the keyboard shortcuts. */
  | "shortcuts"
  /** Opens the guide, where the user left it. */
  | "guide"
  /** Opens Settings on the Updates row and checks for a new version. */
  | "updates";

/**
 * How "Report this result" reaches the AI's maker, from what cli-funnel says about the AI: the AI sends the report
 * itself, the user's mail app opens with an email already written, the maker's form opens in the browser, or the
 * maker has no place for reports.
 */
export interface ResultReportCard {
  how: "send" | "email" | "form" | "none";
  /** The company that makes the AI, such as OpenAI. */
  maker: string;
  /** The AI by the name the app uses for it, such as ChatGPT. */
  ai: string;
  /** The model's id, as the task keeps it. */
  model: string;
}

/**
 * What the user filled in on the card. `attach` sends the task's conversation too, where the AI can send it. `ai` and
 * `how` are the card's own: a report goes only where the card said, even if another AI took the task over meanwhile.
 */
export interface ResultReportInput extends Pick<ResultReportCard, "ai" | "how"> {
  kind: ResultKind;
  note: string;
  attach: boolean;
}

/**
 * What happened: the report went, the mail app opened, or the maker's form opened. For the email the card also gets
 * the address the link went to and the email's text (subject, a blank line, body), so the user can write it from
 * another mail app: the window never builds either.
 */
export type ResultReportOutcome =
  | { outcome: "sent" }
  /** `opened` is false when the computer couldn't open a mail app: the address and the text are all the user has. */
  | { outcome: "email"; address: string; text: string; opened: boolean }
  | { outcome: "form" };

/** What the confirmation says before a project is removed: the question, and what goes with it. */
export interface RemovalText {
  message: string;
  detail: string;
}

/** What the preload exposes to the interface as `window.tostWork`. */
export type JobChange = Job | { id: string; removed: true };

/**
 * What a reset did. `leftOver` lists the folders and files it couldn't remove, which the window names so they can go by
 * hand. `compactFailed` is true when the database couldn't be compacted afterwards, so deleted text may stay in its file
 * until the next reset, which tries again.
 */
export interface AppResetDone {
  /** The settings of a new install. */
  settings: Settings;
  leftOver: string[];
  compactFailed: boolean;
}

export interface ProjectResetDone {
  /** Every task the reset removed, so the window drops each, including ones its lists hadn't loaded. */
  taskIds: string[];
  leftOver: string[];
  compactFailed: boolean;
}

/**
 * Where the app's own updater stands. `unavailable` is a build that doesn't update itself: the Microsoft Store's, which
 * the Store updates, a development run, or a Linux copy that isn't an AppImage.
 */
export type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  /** `at` is when the check found nothing newer, as an ISO time. */
  | { status: "upToDate"; at: string }
  | { status: "downloading"; version: string; percent: number }
  | { status: "ready"; version: string }
  | { status: "failed"; reason: UpdateFailure }
  | { status: "unavailable"; reason: "store" | "notPackaged" | "notAppImage" | "apt" };

/**
 * Why a check, a download or the restart didn't work: no internet, GitHub couldn't be reached or answered with an error,
 * the release lacks the update files, the download didn't match its checksum or broke off, or the new version couldn't
 * be installed.
 */
export type UpdateFailure = "offline" | "network" | "rateLimited" | "missingFiles" | "download" | "install";

/** What the main process adds to a window's arguments when its profile isn't the default one (managesLoginItem). */
export const OTHER_PROFILE = "--tost-work-other-profile";

/** Some earlier versions of files: the bytes they take, how many they are, and of how many tasks. */
export interface VersionsCount {
  size: number;
  versions: number;
  tasks: number;
}

/** Every earlier version, split into the ones that can go and the ones of tasks still open, which stay. */
export interface VersionsSpace extends VersionsCount {
  free: VersionsCount;
  open: VersionsCount;
}

/** What removing them did: the bytes freed, how many copies couldn't be deleted, and the space after. */
export interface VersionsFreed {
  freed: number;
  failed: number;
  space: VersionsSpace;
}

export interface TostWorkApi {
  platform: "darwin" | "win32" | "linux";
  /**
   * Whether this profile manages starting at login. Only the default one does, because the login entry is one per user
   * account, so Settings shows the switch only there.
   */
  loginItem: boolean;
  /** Whether Claude runs its commands without a sandbox here (Windows), so setup can warn before it's chosen. */
  claudeUnconfined: boolean;
  versions: { app: string; electron: string };
  settings: {
    get(): Promise<Settings>;
    /** Saves the fields given and returns all settings. */
    update(patch: Partial<Settings>): Promise<Settings>;
    /** Settings changed from outside the window, such as the text size from the View menu. */
    onChange(listener: (settings: Settings) => void): () => void;
  };
  /** The menu bar's items, which the window carries out. */
  onMenu(listener: (action: MenuAction) => void): () => void;
  /** A click on a notification, or in the menu bar's icon, asks the window to show this task. */
  onOpenTask(listener: (taskId: string) => void): () => void;
  /** A question from the main process for the app's own card, such as quitting while tasks work. */
  onQuestion(listener: (question: WindowQuestion) => void): () => void;
  answerQuestion(id: number, answer: QuestionAnswer): void;
  /** The menu-bar panel's buttons. */
  panel: {
    /** Opens the main window, on a task or on a new task or Settings when asked, and closes the panel. */
    open(target?: PanelTarget): void;
    quit(): void;
    /** Makes the panel as tall as its content. */
    fit(height: number): void;
  };
  /** Tells the menu bar whether a task is open and working, so its Task items turn on and off with it. */
  menuState(state: MenuState): void;
  /** Opens the file with the licences of everything the app ships, in the app that opens text files. */
  openLicenses(): Promise<void>;
  /**
   * The app's updater, which checks GitHub's releases at start and every few hours and downloads a new version in the
   * background. It installs only when `restart` is called.
   */
  updates: {
    state(): Promise<UpdateState>;
    /** Checks now, unless a check or a download is already running or an update is ready. Resolves with the state. */
    check(): Promise<UpdateState>;
    /**
     * Quits and installs the downloaded update, then opens the new version. With tasks still working it asks first, as
     * quitting does, and does nothing if the user cancels.
     */
    restart(): Promise<void>;
    onChange(listener: (state: UpdateState) => void): () => void;
  };
  /**
   * Resetting the app or one project (#150), after stopping the tasks still working. Neither touches a project's folder
   * or its files, the Skills folder, or the AIs' sign-ins. The window asks the user first.
   */
  reset: {
    /**
     * Clears the settings, setup, projects, tasks with their history and copies, jobs and logs, and resolves with the
     * settings of a new install, which start setup again.
     */
    app(): Promise<AppResetDone>;
    /** Clears the project's tasks with their history and copies. The project, its folder and its jobs stay. */
    project(id: string): Promise<ProjectResetDone>;
  };
  /** The subscriptions, one per agent CLI. */
  account: {
    status(provider: AgentProvider): Promise<AgentAccount>;
    /** Opens the sign-in page through the CLI. Progress arrives through `onSignIn`. */
    signIn(provider: AgentProvider): Promise<void>;
    sendCode(provider: AgentProvider, code: string): Promise<void>;
    cancel(provider: AgentProvider): Promise<void>;
    /** Signs out in the CLI and resolves with the new state. */
    signOut(provider: AgentProvider): Promise<AgentAccount>;
    /** Installs the CLI with the vendor's official installer. Resolves when it's done, never rejects. */
    install(provider: AgentProvider): Promise<InstallResult>;
    /**
     * Runs the program's own updater (`claude update`, `codex update`) and resolves with how it went, never rejecting
     * for a failed update. Refused while a task is using the program.
     */
    update(provider: AgentProvider): Promise<CliUpdateResult>;
    /** The AIs whose program a task is using right now, so their Update button waits. */
    inUse(): Promise<AgentProvider[]>;
    onInUse(listener: (providers: AgentProvider[]) => void): () => void;
    onSignIn(listener: (provider: AgentProvider, event: SignInEvent) => void): () => void;
  };
  /** The Linux sandbox the AIs run commands in. */
  sandbox: {
    /**
     * Whether it can start for `provider`, or for both AIs when it's left out, and what's missing. Checked afresh on
     * every call, so "check again" sees a fix made in a terminal. Always ready on Mac and Windows.
     */
    check(provider?: AgentProvider): Promise<SandboxReadiness>;
  };
  /** The AIs and models a new task can run on, for the picker under the task box. */
  models: {
    choices(): Promise<ModelChoices>;
  };
  /** The course API key. The interface never reads it back, only whose it is and how it ends. */
  key: {
    info(): Promise<CourseKey | null>;
    /** Encrypts and saves the key. Rejects what isn't an OpenAI or Anthropic key. */
    save(key: string): Promise<CourseKey>;
    remove(): Promise<void>;
  };
  projects: {
    list(): Promise<Project[]>;
    create(input: NewProjectInput): Promise<Project>;
    /** How many tasks each project has, by project id. */
    /** Each project's task numbers and newest file, by project id. */
    overviews(): Promise<Record<string, ProjectOverview>>;
    /** Opens the system folder picker, in `defaultPath` when given. Resolves to null when the user cancels. */
    pickFolder(defaultPath?: string): Promise<string | null>;
    /** Shows the project's menu where the pointer is, and resolves with what the user picked, or null. */
    menu(id: string): Promise<ProjectMenuAction | null>;
    /**
     * Saves the fields given: the name, the description, the instructions the AI reads in every task, or, only while
     * the project's folder is gone, the folder the user chose instead.
     */
    update(id: string, patch: ProjectPatch): Promise<Project>;
    /** Whether the project's folder is there and is a folder. It isn't once it was moved or renamed. */
    folderThere(id: string): Promise<boolean>;
    /** Opens the project's folder. */
    reveal(id: string): Promise<void>;
    /** What to say before removing the project: the question, and what goes with it and what stays. */
    removalText(id: string): Promise<RemovalText>;
    /**
     * Removes the project with its tasks and jobs from the app, after stopping the ones working. The folder and its
     * files stay. The window asks the user first.
     */
    remove(id: string): Promise<void>;
  };
  tasks: {
    /** The 50 most recently updated tasks. */
    list(): Promise<Task[]>;
    /** Every task working or waiting for the user, however old: the recent list stops at 50. */
    listActive(): Promise<Task[]>;
    /** Every task of one project. */
    listForProject(projectId: string): Promise<Task[]>;
    /** Every task of every project, newest first, for the board. */
    listAll(): Promise<Task[]>;
    /** Tasks whose title or brief holds every word of the query, newest first, at most 20. */
    search(query: string): Promise<Task[]>;
    get(id: string): Promise<Task | null>;
    /** Creates the task and starts it right away. */
    start(input: NewTaskInput): Promise<Task>;
    /** Creates the task without starting it: it waits in the board's Drafts until `startSaved`. */
    saveForLater(input: NewTaskInput): Promise<Task>;
    /** Starts a task saved for later, as `start` starts a new one. `pick` is what it runs on, as for `start`. */
    startSaved(id: string, pick?: ModelPick): Promise<Task>;
    /**
     * Changes a task saved for later before it starts: its brief, project and files. The files are copied only when it
     * starts, as for a new one.
     */
    updateDraft(id: string, input: NewTaskInput): Promise<Task>;
    /** Marks a finished task as checked, so it's no longer "to check". */
    markReviewed(id: string): Promise<Task>;
    /** Puts a finished task back among the ones to check. */
    markUnreviewed(id: string): Promise<Task>;
    /** One answer per question in the round, in order, with any files the user attached to them. */
    answer(id: string, answers: Answer[], attachments?: string[]): Promise<Task>;
    /** The user's decision on the overwrite or delete the task asked for. */
    decide(id: string, decision: Decision): Promise<Task>;
    /**
     * Sends another instruction to a task that finished or stopped, and runs it again. `research` starts a deep
     * research with it, in a task that has none.
     */
    followUp(id: string, text: string, attachments?: string[], research?: boolean): Promise<Task>;
    /** Asks for a folder, every time, and copies the files the task made into it. Null when the user cancels. */
    saveCopy(id: string): Promise<SaveResult | null>;
    stop(id: string): Promise<void>;
    /**
     * Carries on with a task that stopped when Tost Work closed, in the same conversation. Also runs again a task
     * that failed because its AI's sandbox couldn't start (`sandboxNotReady`), with the message that didn't run.
     */
    resume(id: string): Promise<Task>;
    /** Has the AI summarise the conversation now (#168). Resolves with how it ended, once it has. */
    summarise(id: string): Promise<SummaryOutcome>;
    /** For a task whose conversation got too long: summarises it once more, then the AI goes on. */
    retryShorter(id: string): Promise<SummaryOutcome>;
    /** Makes the task that carries on from this one, saved for later, for the user to look at and start. */
    continueInNew(id: string): Promise<Task>;
    /** Closes the suggestion to go on in a new task, for good on this task. */
    closeSummaryHint(id: string): Promise<Task>;
    /** Shows the task's menu where the pointer is, and resolves with what the user picked, or null. */
    menu(id: string): Promise<TaskMenuAction | null>;
    rename(id: string, title: string): Promise<Task>;
    /** Chooses the skill the task follows, by folder name, or null to let the AI choose. It counts from the next run. */
    setSkill(id: string, skill: string | null): Promise<Task>;
    /**
     * Changes what a started task runs on, from the user's next message (`Task.next`). The three choices stay on the AI
     * the task is on, and a model from the full list can move it to the other one.
     */
    setModel(id: string, pick: ModelPick): Promise<Task>;
    /** What moving a quick edit into the project would do, for the card that asks first. Changes nothing. */
    movePlan(id: string, projectId: string): Promise<MovePlan>;
    /**
     * Moves a quick edit into the project, for good: its files go into the project's folder, under a new name where one
     * is taken, and it becomes a task of the project. All or nothing.
     */
    move(id: string, projectId: string): Promise<Task>;
    /** Opens the folder the task works in. */
    reveal(id: string): Promise<void>;
    /** Removes the task. The files stay. The window asks the user first. */
    remove(id: string): Promise<void>;
    /** How the task's results can be reported to the AI's maker. Starts nothing. */
    reportCard(id: string): Promise<ResultReportCard>;
    /**
     * Reports a result of the task to the AI's maker as the card says: sends it, or opens the mail app or the maker's
     * form. A send that fails may still have arrived, so it's never tried again by itself.
     */
    reportResult(id: string, input: ResultReportInput): Promise<ResultReportOutcome>;
    /** Called with the full task every time it changes. Returns a function that stops listening. */
    onChange(listener: (task: Task) => void): () => void;
    /** What the agent has written of its answer so far, while it writes it. */
    draft(id: string): Promise<string>;
    /**
     * Called with each piece of an answer as the agent writes it, and with `restart` when the words so far became a
     * note in the activity, so the next piece starts a new draft. Returns a function that stops listening.
     */
    onText(listener: (taskId: string, text: string, restart?: boolean) => void): () => void;
  };
  /** A task's deep research (#124), from the "/" list. */
  research: {
    /** Keeps the plan as the user left it on the card. */
    savePlan(id: string, plan: ResearchPlan): Promise<Task>;
    /** Starts the research on this plan. Nothing is searched before. */
    start(id: string, plan: ResearchPlan): Promise<Task>;
    /** What a button of the research's cards does. */
    act(id: string, action: ResearchAction): Promise<Task>;
    /** How much of the AI's plan is used now. Null on the course key, and when it can't be read. */
    use(id: string): Promise<PlanUse | null>;
  };
  files: {
    /** Opens the system file picker. Resolves to the chosen paths, empty when the user cancels. */
    pick(): Promise<string[]>;
    /**
     * The paths to attach for files dropped or pasted into a message. A pasted file with no place on disk, such as a
     * screenshot, is saved first. Fails on a folder.
     */
    take(files: File[]): Promise<string[]>;
    /** The files in the folder, for "@" in the task box. Reads the folder each time, and can take a few seconds. */
    inFolder(of: FolderOf): Promise<FolderFiles>;
    /** Reads a file the task made, used or was given, for a preview. Null when the file isn't there. */
    read(taskId: string, path: string): Promise<FileContent | null>;
    /** Opens the file in its usual app, for example Word: one of the task's, or one a message of the user's points to. */
    open(taskId: string, path: string): Promise<void>;
    /** Shows the file in Finder or Explorer. */
    reveal(taskId: string, path: string): Promise<void>;
    /** Puts back the copy kept before the file was replaced. Restoring again undoes it. */
    restore(taskId: string, path: string): Promise<Task>;
    /** What putting the task's folder back as it was before the last message would do (#31). Changes nothing. */
    folderPlan(taskId: string): Promise<FolderPlan>;
    /** Puts the folder back. The task says what came back and what didn't. */
    restoreFolder(taskId: string): Promise<Task>;
    /** Undoes that. `stayed` are the files it left alone, such as one the user changed since. */
    undoFolder(taskId: string): Promise<FolderUndone>;
    /** The space the earlier versions of every task take, and how much of it `freeVersions` frees (#32). */
    versions(): Promise<VersionsSpace>;
    /** Removes every earlier version that can go: all but those of tasks still open. */
    freeVersions(): Promise<VersionsFreed>;
  };
  /** The debug logs, kept on this computer only while Settings' debug switch is on. */
  debug: {
    /** The task's log, a line per event, with long output cut. Null when the task has no log. */
    taskLog(id: string): Promise<LogLine[] | null>;
    /** Shows the task's log file in Finder or Explorer. */
    revealTaskLog(id: string): Promise<void>;
    /** Copies the task's whole log to the clipboard. */
    copyTaskLog(id: string): Promise<void>;
    /** Shows the app's own log file in Finder or Explorer. */
    revealAppLog(): Promise<void>;
    /** Asks where to save, then writes a zip with the app log, the task logs and info.json. Nothing if the user cancels. */
    exportLogs(): Promise<void>;
    /** The newest lines of a test build's events log, for a problem report: no text the user wrote, no file names. */
    events(): Promise<string>;
    /** Tells the app log which screen opened, while debug is on: its name and ids, never a title or a file. */
    screen(route: Record<string, string>): void;
  };
  /** Work that runs by itself on a schedule, a new task each time. */
  jobs: {
    list(): Promise<Job[]>;
    create(draft: JobDraft): Promise<Job>;
    update(id: string, draft: JobDraft): Promise<Job>;
    setOn(id: string, on: boolean): Promise<Job>;
    /** Leaves out the next run, or puts it back. */
    skipOnce(id: string): Promise<Job>;
    remove(id: string): Promise<void>;
    /** Runs it now, as Try it does, and gives the task it started. */
    runNow(id: string): Promise<string>;
    /** A job changed or went, including when one of its runs started. */
    onChange(listener: (change: JobChange) => void): () => void;
  };
  /** The user's skills, SKILL.md folders in Documents/Tost Work/Skills. */
  skills: {
    /** The user's skills, then the guides Tost Work comes with (`builtIn`), each with where it's on. */
    list(): Promise<Skill[]>;
    /** Makes a skill with this title and, if given, its text, the projects it's kept in and files to copy into it. */
    create(title: string, more?: NewSkill): Promise<Skill>;
    /** What the user hasn't saved in Skills, as the window last kept it, or null. It lasts until the app quits. */
    unsaved(): Promise<string | null>;
    keepUnsaved(value: string | null): Promise<void>;
    /**
     * Switches one of the user's skills, or a built-in guide, on or off in a project. Resolves with where it's on now.
     */
    setOn(id: string, projectId: string, on: boolean): Promise<SkillPlace>;
    /** Keeps one of the user's skills in these projects only, or with null makes it a skill of every project again. */
    keepIn(id: string, projectIds: string[] | null): Promise<SkillPlace>;
    /**
     * Saves the editor's fields. A new title renames the skill's folder too. `update` comes with changes the AI proposed
     * from a task (#165), and refuses to save them when the skill isn't as it was then.
     */
    save(id: string, draft: SkillDraft, note?: string, update?: { task: string; base: SkillDraft }): Promise<Skill>;
    /** Copies a built-in guide among the user's skills, to change. */
    duplicate(id: string): Promise<Skill>;
    /**
     * Brings in a SKILL.md folder or a .zip of one: the one dropped on Skills, or with none, one the user picks. Null
     * when the user cancels.
     */
    import(dropped?: File): Promise<Skill | null>;
    /** The versions Tost Work kept, newest first. */
    history(id: string): Promise<SkillVersion[]>;
    /** Puts an earlier version back. */
    restore(id: string, n: number): Promise<Skill>;
    /** Asks for files, such as a template, and copies them into the skill. */
    addFiles(id: string): Promise<Skill>;
    /** Shows the skill's folder in Finder or Explorer. */
    reveal(id: string): Promise<void>;
    /** Moves the skill's folder to the Trash. */
    remove(id: string): Promise<void>;
    /** Asks where to save the skill as a .zip, writes it and shows it in Finder. Does nothing if the user cancels. */
    exportZip(id: string): Promise<void>;
    /** Shows the native skill menu, the same as a task's plus Export, and resolves with the pick. */
    menu(id: string): Promise<SkillMenuAction | null>;
    /**
     * Has the AI write a skill from the user's description (#161), under `runId`, which names it to `stopWriting` and
     * to `onWriting`. Nothing is saved: the draft is for the editor. `pick` counts from Advanced only (writingPick).
     * Null when stopped.
     */
    write(runId: string, description: string, pick?: ModelPick): Promise<SkillByAi | null>;
    /**
     * Has the AI write a skill from a copy of a finished task's conversation (#165), as `write` does. `keep` is what the
     * user wants it to keep, or "" to leave that to the AI. The task doesn't change.
     */
    writeFromTask(runId: string, taskId: string, keep: string): Promise<SkillFromTask | null>;
    /** Has the AI add a draft's new rules to a skill, for the editor. Nothing is saved. */
    writeUpdate(runId: string, input: SkillUpdateInput): Promise<SkillUpdate | null>;
    stopWriting(runId: string): Promise<void>;
    /** Called as a skill is written: once the AI is known, and again as each field arrives whole. */
    onWriting(listener: (runId: string, progress: WritingProgress) => void): () => void;
  };
  /**
   * Trials of a skill's draft (#162): the skill as on screen runs on copies of the files, in a folder of its own, and
   * nothing is saved as a task. A trial stays until it's discarded, which the window does as the user tries again or
   * leaves the skill, and goes when the app quits.
   */
  trials: {
    /** Starts a trial; `pick` counts from Advanced only (trialPick). Its changes come through `onChange`. */
    start(input: TrialInput): Promise<Trial>;
    stop(id: string): Promise<void>;
    /** Stops it if it runs, and removes it with its copies. */
    discard(id: string): Promise<void>;
    /** Opens a file the trial made in its usual app. */
    open(id: string, path: string): Promise<void>;
    /** Asks for a folder and copies the files the trial made there. Null when the user cancels. */
    saveCopy(id: string): Promise<SaveResult | null>;
    onChange(listener: (trial: Trial) => void): () => void;
  };
}

/** What moving a quick edit into a project would do (#156). */
export interface MovePlan {
  /**
   * The files and folders that go into the project's folder, by name, and the name each gets there, which differs when
   * its own is taken. `by` says how it came about: the AI made it, or changed the copy the user sent, or left it as is.
   */
  files: { name: string; as: string; folder: boolean; by: "made" | "edited" | "sent" }[];
  /** Files the task lists that aren't in its temporary folder any more, by name. */
  gone: string[];
  /** The files the user gave the task, by name. Theirs stay where they are. */
  originals: string[];
}

/**
 * What the task menu offers. Start, and the two for checking, show only when the task's state allows them. `move:` with
 * a project's id moves a quick edit into it, and "move-new" into a project to be made first.
 */
export type TaskMenuAction =
  | "rename"
  | "reveal"
  | "start"
  | "review"
  | "unreview"
  | "make-skill"
  | "move-new"
  | `move:${string}`
  | "delete"
  /** Shows the task's debug log in its folder, or copies its text, while debug is on. */
  | "log-open"
  | "log-copy";

/** What a new skill can start with, besides its title. */
export interface NewSkill {
  description?: string;
  steps?: string;
  /** The projects it's kept in. Missing for a skill of every project. */
  only?: string[];
  /** Files to copy into its folder, by path. */
  files?: string[];
  /** The task it's made from (#165). */
  task?: string;
}

/** What the skill menu offers: Rename, Show in folder and Delete, as a task's, and Export as .zip. */
export type SkillMenuAction = "rename" | "reveal" | "delete" | "export";

/** What the project menu offers. */
export type ProjectMenuAction = "rename" | "describe" | "instructions" | "reveal" | "reset" | "remove";

/** Where the panel's buttons take the main window. */
export type PanelTarget = { taskId: string } | { action: "new-task" | "settings" };

/**
 * A question the main process asks in the window's card instead of a system dialog: quitting while tasks work, or a
 * name that's already taken where a copy is saved.
 */
export interface WindowQuestion {
  id: number;
  message: string;
  detail?: string;
  /** The word on the button that goes ahead. */
  yes: string;
  /** The button is red when going ahead destroys or discards something. */
  danger?: boolean;
  /** A second way forward, such as "Keep both", shown as the main button. */
  alt?: string;
}

/** Which button was pressed: `yes`, the `alt` one, or Cancel (also Esc, a closed window, or another card open). */
export type QuestionAnswer = "yes" | "alt" | "no";
export const QUESTION_ANSWERS: readonly QuestionAnswer[] = ["yes", "alt", "no"];

/** IPC channel names, kept in one place so main and preload can't drift apart. */
export const IPC = {
  settingsGet: "settings:get",
  settingsUpdate: "settings:update",
  accountStatus: "account:status",
  accountSignIn: "account:sign-in",
  accountSendCode: "account:send-code",
  accountCancel: "account:cancel",
  accountSignOut: "account:sign-out",
  accountInstall: "account:install",
  accountUpdate: "account:update",
  accountInUse: "account:in-use",
  accountInUseChanged: "account:in-use-changed",
  sandboxCheck: "sandbox:check",
  settingsChanged: "settings:changed",
  menuAction: "menu:action",
  menuState: "menu:state",
  openTask: "window:open-task",
  takePendingTask: "window:take-pending-task",
  takePendingMenu: "window:take-pending-menu",
  question: "window:question",
  takeQuestions: "window:take-questions",
  answerQuestion: "window:answer-question",
  panelOpen: "panel:open",
  panelQuit: "panel:quit",
  panelFit: "panel:fit",
  fullScreen: "window:full-screen",
  jobsList: "jobs:list",
  jobsCreate: "jobs:create",
  jobsUpdate: "jobs:update",
  jobsSetOn: "jobs:set-on",
  jobsSkipOnce: "jobs:skip-once",
  jobsRemove: "jobs:remove",
  jobsRunNow: "jobs:run-now",
  jobChanged: "jobs:changed",
  skillsList: "skills:list",
  skillsCreate: "skills:create",
  skillsSetOn: "skills:set-on",
  skillsKeepIn: "skills:keep-in",
  skillsSave: "skills:save",
  skillsAddFiles: "skills:add-files",
  skillsReveal: "skills:reveal",
  skillsRemove: "skills:remove",
  skillsUnsaved: "skills:unsaved",
  skillsKeepUnsaved: "skills:keepUnsaved",
  skillsMenu: "skills:menu",
  skillsExport: "skills:export",
  skillsDuplicate: "skills:duplicate",
  skillsImport: "skills:import",
  skillsHistory: "skills:history",
  skillsRestore: "skills:restore",
  skillsWrite: "skills:write",
  skillsWriteFromTask: "skills:write-from-task",
  skillsWriteUpdate: "skills:write-update",
  skillsStopWriting: "skills:stop-writing",
  skillsWriting: "skills:writing",
  trialsStart: "trials:start",
  trialsStop: "trials:stop",
  trialsDiscard: "trials:discard",
  trialsOpen: "trials:open",
  trialsSaveCopy: "trials:save-copy",
  trialChanged: "trials:changed",
  modelsChoices: "models:choices",
  keyInfo: "key:info",
  keySave: "key:save",
  keyRemove: "key:remove",
  accountSignInEvent: "account:sign-in-event",
  projectsList: "projects:list",
  projectsCreate: "projects:create",
  projectsOverviews: "projects:overviews",
  projectsPickFolder: "projects:pick-folder",
  projectsMenu: "projects:menu",
  projectsUpdate: "projects:update",
  projectsFolderThere: "projects:folder-there",
  projectsReveal: "projects:reveal",
  projectsRemovalText: "projects:removal-text",
  projectsRemove: "projects:remove",
  tasksList: "tasks:list",
  tasksListActive: "tasks:list-active",
  tasksListForProject: "tasks:list-for-project",
  tasksListAll: "tasks:list-all",
  tasksSearch: "tasks:search",
  tasksGet: "tasks:get",
  tasksStart: "tasks:start",
  tasksSaveForLater: "tasks:save-for-later",
  tasksStartSaved: "tasks:start-saved",
  tasksUpdateDraft: "tasks:update-draft",
  tasksMarkReviewed: "tasks:mark-reviewed",
  tasksMarkUnreviewed: "tasks:mark-unreviewed",
  tasksAnswer: "tasks:answer",
  tasksStop: "tasks:stop",
  tasksResume: "tasks:resume",
  tasksSummarise: "tasks:summarise",
  tasksRetryShorter: "tasks:retry-shorter",
  tasksContinueInNew: "tasks:continue-in-new",
  tasksCloseSummaryHint: "tasks:close-summary-hint",
  tasksDecide: "tasks:decide",
  tasksFollowUp: "tasks:follow-up",
  researchSavePlan: "research:save-plan",
  researchStart: "research:start",
  researchAct: "research:act",
  researchUse: "research:use",
  tasksSaveCopy: "tasks:save-copy",
  tasksMenu: "tasks:menu",
  tasksRename: "tasks:rename",
  tasksSetSkill: "tasks:set-skill",
  tasksSetModel: "tasks:set-model",
  tasksMovePlan: "tasks:move-plan",
  tasksMove: "tasks:move",
  tasksReveal: "tasks:reveal",
  tasksRemove: "tasks:remove",
  tasksReportCard: "tasks:report-card",
  tasksReportResult: "tasks:report-result",
  taskChanged: "tasks:changed",
  taskText: "tasks:text",
  tasksDraft: "tasks:draft",
  filesPick: "files:pick",
  filesTake: "files:take",
  filesInFolder: "files:in-folder",
  filesRead: "files:read",
  filesOpen: "files:open",
  filesReveal: "files:reveal",
  filesRestore: "files:restore",
  filesFolderPlan: "files:folder-plan",
  filesRestoreFolder: "files:restore-folder",
  filesUndoFolder: "files:undo-folder",
  filesVersions: "files:versions",
  filesFreeVersions: "files:free-versions",
  debugTaskLog: "debug:task-log",
  debugRevealTaskLog: "debug:reveal-task-log",
  debugCopyTaskLog: "debug:copy-task-log",
  debugRevealAppLog: "debug:reveal-app-log",
  debugExportLogs: "debug:export-logs",
  debugScreen: "debug:screen",
  debugEvents: "debug:events",
  licensesOpen: "licenses:open",
  updatesState: "updates:state",
  updatesCheck: "updates:check",
  updatesRestart: "updates:restart",
  updatesChanged: "updates:changed",
  resetApp: "reset:app",
  resetProject: "reset:project",
} as const;
