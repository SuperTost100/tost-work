import type {
  AgentAccount,
  JobChange,
  MenuAction,
  MenuState,
  NewProjectInput,
  NewTaskInput,
  PanelTarget,
  ProjectMenuAction,
  QuestionAnswer,
  ResultReportInput,
  SignInEvent,
  SkillMenuAction,
  TaskMenuAction,
  TostWorkApi,
  UpdateState,
  WindowQuestion,
} from "../../../shared/api";
import { briefPlain } from "../../../shared/briefText";
import type { LogLine } from "../../../shared/debug";
import { guideText, translate } from "../../../shared/i18n";
import type { CliUpdateResult } from "../../../shared/install";
import {
  type AgentProvider,
  type Answer,
  answeredOf,
  answerFor,
  answersText,
  BRIEF_MAX,
  busyStatus,
  type CourseKey,
  DEFAULT_SETTINGS,
  type EngineEvent,
  type FolderCopy,
  type Job,
  keyVendor,
  lastMade,
  livePlaces,
  mergeSettings,
  type Project,
  type ProjectOverview,
  questionItems,
  type Settings,
  type Skill,
  type SkillDraft,
  type SkillPlace,
  type SkillVersion,
  sameDraft,
  sectionOn,
  type Task,
  toReview,
} from "../../../shared/model";
import {
  aiOf,
  choiceOf,
  limitChoices,
  type ModelPick,
  movedTo,
  pickExactly,
  pickOn,
  runsOn,
  SAMPLE_CHOICES,
  sameRun,
} from "../../../shared/modelChoice";
import { removalText } from "../../../shared/projectText";
import { applyEvent, resume, unreviewed } from "../../../shared/reduce";
import { autoResearch, goingOn, newResearch, type ResearchAction, startedResearch } from "../../../shared/research";
import { nextRun } from "../../../shared/schedule";
import { SEARCH_LIMIT, searchWords, taskMatches } from "../../../shared/search";
import type { SkillByAi, Trial, TrialInput, WritingProgress } from "../../../shared/skillAi";
import { placeSkills, skillText } from "../../../shared/skillChip";
import { type SkillFromTask, type SkillUpdate, type SkillUpdateInput, skillFrom } from "../../../shared/skillFromTask";
import { taskMenuItems } from "../../../shared/taskMenu";

/** The built-in guide the memory API lists, as Tost Work lists its Word, Excel, PowerPoint and PDF guides. */
const WORD_GUIDE: Skill = {
  id: "@word",
  name: "word",
  title: "Word documents",
  description: "Make or edit a Word document.",
  steps: "Make it with officecli.",
  files: [],
  folder: "/Applications/Tost Work.app/Contents/Resources/skills/word",
  updatedAt: "",
  builtIn: true,
};

/**
 * An in-memory `window.tostWork` for tests: tasks run a short script synchronously, stop at one question,
 * and finish when it's answered.
 */
export type MemoryApi = TostWorkApi & {
  emit(id: string, e: EngineEvent): void;
  /** What the next task or skill menu returns, as if the user had picked it. */
  pickInMenu(action: SkillMenuAction | TaskMenuAction | null): void;
  /** Project folders that aren't there, as when the user renamed one on disk. */
  missingFolders: Set<string>;
  /** The names already in a project's folder, by the folder's path. */
  inFolder: Map<string, string[]>;
  /** The files "@" lists in every project's and task's folder, as paths from it. */
  folderFiles: string[];
  /** What the next project menu returns, as if the user had picked it. */
  pickInProjectMenu(action: ProjectMenuAction | null): void;
  /** Picks an item in the menu bar, as the user would. */
  pressMenu(action: MenuAction): void;
  /** As a click on a notification does. */
  openFromOutside(taskId: string): void;
  /** Asks a question as the main process does, in the window's card, and resolves with the button pressed. */
  askFromMain(question: Omit<WindowQuestion, "id">): Promise<QuestionAnswer>;
  /** What the window last told the menu bar about the open task. */
  menuStateNow(): MenuState;
  /** Changes settings from outside the window, as the View menu does. */
  changeSettings(patch: Partial<Settings>): void;
  /** What the panel's buttons asked for, in order, and the height it last asked for. */
  panelCalls: { open: (PanelTarget | undefined)[]; quit: number; height: number };
  /** Adds a line to the task's debug log, as the engine does while debug is on. */
  log(taskId: string, line: LogLine): void;
  /** How many times the window asked to open the file with the licences. */
  licensesOpened: number;
  /** Sets an AI's account as the main process would report it, such as its program's version. */
  setAccount(provider: AgentProvider, patch: Partial<AgentAccount>): void;
  /**
   * How the next updates go, as the program's updater would answer. By default it's already the latest version. An ok
   * result with `to` leaves the program on that version.
   */
  updateWith(answer: (provider: AgentProvider) => Promise<CliUpdateResult>): void;
  /** The AIs whose program a task is using, as the main process tells the window. */
  setInUse(providers: AgentProvider[]): void;
  /** The AIs the Update button asked to update, in order. */
  cliUpdates: AgentProvider[];
  /** What "Report this result" asked the main process to do, in order. */
  reports: { taskId: string; input: ResultReportInput }[];
  /**
   * The skills the window asked the AI to write, in order, each still waiting for the test to finish it: `progress`
   * tells the window as the main process does, `done` gives the draft (null as when stopped) and `fail` an error.
   */
  /** The skills being written from a task, or updated from its draft (#165), as `writes`. */
  taskWrites: {
    runId: string;
    taskId: string;
    /** What the user wants to keep, for a new skill. */
    keep?: string;
    /** What an update was asked with. */
    input?: SkillUpdateInput;
    stopped: boolean;
    progress(p: WritingProgress): void;
    done(result: SkillFromTask | SkillUpdate | null): void;
    fail(message: string): void;
  }[];
  writes: {
    runId: string;
    description: string;
    pick?: ModelPick;
    stopped: boolean;
    progress(p: WritingProgress): void;
    done(draft: SkillByAi | null): void;
    fail(message: string): void;
  }[];
  /**
   * The trials the window started, in order. `update` changes one as the main process does, and tells the window.
   * `stopped` and `discarded` say what the window asked for, `opened` the files it opened.
   */
  trialRuns: {
    input: TrialInput;
    trial: Trial;
    stopped: boolean;
    discarded: boolean;
    opened: string[];
    saved: number;
    update(patch: Partial<Trial>): void;
  }[];
  /** Makes the trials started from now on wait to answer until the function it gives is called. */
  holdTrialStarts(): () => void;
  /** Moves the updater to this state, as the main process does, and tells the window. */
  setUpdate(state: UpdateState): void;
  /** How many times the window asked for a check and for the restart. */
  updateCalls: { checks: number; restarts: number };
  /** The resets the window asked for, in order: "app", or a project's id. */
  resets: string[];
  /** The folders and files a reset says it couldn't remove: none, unless a test sets some. */
  resetLeftOver: string[];
  /** What the cards of a deep research asked for, in order. */
  researchActs: ResearchAction[];
  /** Whether a reset says it couldn't compact the database: no, unless a test says so. */
  resetCompactFailed: boolean;
  /** What the debug log buttons and menu items asked for, in order. */
  debugCalls: {
    revealed: string[];
    copied: string[];
    appLog: number;
    exported: number;
    screens: Record<string, string>[];
  };
};

export function createMemoryApi(initial: Partial<Settings> = { name: "Giulia", setupDone: true }): MemoryApi {
  let projects: Project[] = [];
  // Ids never come back after a removal, as the app's random ones don't.
  let projectCount = 0;
  const jobs = new Map<string, Job>();
  // Ids never come back after a removal, as the app's random ones don't.
  let jobCount = 0;
  const jobListeners = new Set<(change: JobChange) => void>();
  const saveJob = (job: Job): Job => {
    jobs.set(job.id, job);
    for (const l of jobListeners) l(job);
    return job;
  };
  const mustJob = (id: string): Job => {
    const job = jobs.get(id);
    if (!job) throw new Error("That job isn't there any more");
    return job;
  };
  let skills: Skill[] = [];
  const skillId = (title: string) =>
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "skill";
  // Each kept version holds the editor's fields, as SKILL.md text would.
  const versions = new Map<string, (SkillVersion & { draft: SkillDraft })[]>();
  // As the app: fields that match a kept version make it current again rather than adding one.
  const keep = (skill: Skill, more: { note?: string } = {}): Skill => {
    const list = versions.get(skill.id) ?? [];
    const draft = { title: skill.title, description: skill.description, steps: skill.steps };
    const same = list.findLast((v) => JSON.stringify(v.draft) === JSON.stringify(draft));
    if (same) return { ...skill, version: same.n };
    const n = (list.at(-1)?.n ?? 0) + 1;
    const note = more.note?.trim();
    list.push({ n, at: now(), ...(note ? { note } : {}), draft });
    versions.set(skill.id, list);
    return { ...skill, version: n };
  };
  /** What every write a test drives has: its progress, its failure and whether it was stopped. */
  const writeOf = (runId: string, reject: (err: Error) => void) => ({
    stopped: false,
    progress: (p: WritingProgress) => {
      for (const l of writingListeners) l(runId, p);
    },
    fail: (message: string) => reject(new Error(message)),
  });
  // Where the Word guide is on, as the app keeps it for each guide.
  let guidePlace: SkillPlace = {};
  let unsaved: string | null = null;
  const placeOf = (id: string): SkillPlace => (id === WORD_GUIDE.id ? guidePlace : {});
  const withoutPlace = ({ only: _only, off: _off, ...rest }: Skill): Skill => rest;
  const mustSkill = (id: string) => {
    const s = skills.find((x) => x.id === id);
    if (!s) throw new Error("That skill isn't there any more");
    return s;
  };
  const tasks = new Map<string, Task>();
  const listeners = new Set<(t: Task) => void>();
  // A user who has seen this stage's welcome card, unless a test asks for one who hasn't.
  let settings: Settings = { ...DEFAULT_SETTINGS, welcomed: __APP_VERSION__, ...initial };
  // The guide as the real app lists it: with its title, description and steps in the settings' language.
  const wordGuide = (): Skill => ({ ...WORD_GUIDE, ...guideText(settings.language ?? "en", "word") });
  const accounts: Record<AgentProvider, AgentAccount> = {
    codex: { installed: true, version: "0.164.0", loggedIn: false },
    claude: { installed: true, version: "2.1.310", loggedIn: false },
  };
  let updateAnswer = async (provider: AgentProvider): Promise<CliUpdateResult> => ({
    ok: true,
    from: accounts[provider].version,
    to: accounts[provider].version,
  });
  const cliUpdates: AgentProvider[] = [];
  let inUse: AgentProvider[] = [];
  const inUseListeners = new Set<(providers: AgentProvider[]) => void>();
  let courseKey: CourseKey | null = null;
  let update: UpdateState = { status: "unavailable", reason: "notPackaged" };
  const updateListeners = new Set<(state: UpdateState) => void>();
  const settingsListeners = new Set<(s: Settings) => void>();
  const menuListeners = new Set<(a: MenuAction) => void>();
  const openListeners = new Set<(id: string) => void>();
  let pendingOpen: string | null = null;
  const questionListeners = new Set<(question: WindowQuestion) => void>();
  const questionAnswers = new Map<number, (answer: QuestionAnswer) => void>();
  let questionId = 0;
  const signInListeners = new Set<(provider: AgentProvider, e: SignInEvent) => void>();
  let n = 0;
  const now = () => new Date(Date.UTC(2026, 9, 26, 9, 0, n++)).toISOString();
  // Every kept copy takes 100 MB here, and the ones of tasks still open stay, as in the app.
  const stillOpen = (t: Task) => busyStatus(t.status) || toReview(t) || !!t.interrupted;
  const versionsNow = () => {
    const count = (list: Task[]) => {
      const left = list.map((t) => (t.kept ?? []).filter((k) => !k.removed).length).filter((n) => n > 0);
      const versions = left.reduce((sum, n) => sum + n, 0);
      return { size: versions * 100_000_000, versions, tasks: left.length };
    };
    const all = [...tasks.values()];
    return { ...count(all), free: count(all.filter((t) => !stillOpen(t))), open: count(all.filter(stillOpen)) };
  };
  const save = (t: Task) => {
    tasks.set(t.id, t);
    for (const l of listeners) l(t);
    return t;
  };
  const textListeners = new Set<(taskId: string, text: string, restart?: boolean) => void>();
  // As the runner does: words go to the window and add up to the draft, and the message ends it.
  const drafts = new Map<string, string>();
  const emit = (id: string, e: EngineEvent) => {
    const t = tasks.get(id);
    if (!t) return;
    if (e.type === "text") {
      drafts.set(id, (drafts.get(id) ?? "") + e.text);
      for (const l of textListeners) l(id, e.text);
      return;
    }
    if (e.type === "message" || e.type === "done" || e.type === "failed" || e.type === "stopped") drafts.delete(id);
    // As the runner does: the words so far became a note, so the next ones start a new draft.
    if (e.type === "activity" && e.kind === "note") {
      drafts.delete(id);
      for (const l of textListeners) l(id, "", true);
    }
    save(applyEvent(t, e, now()));
  };

  // What the next task menu returns, as if the user had picked it.
  let menuPick: SkillMenuAction | TaskMenuAction | null = null;
  let menuState: MenuState = { task: false, running: false };
  let projectMenuPick: ProjectMenuAction | null = null;

  // Ids never come back, even after a task is removed.
  let taskCount = 0;
  // The agent, model and level a task starts on, as the main process works them out from a pick.
  // As the main process: a task that names no pick starts on its project's AI, or else on the last pick.
  const pickIn = (projectId: string | null) =>
    (projectId ? projects.find((p) => p.id === projectId)?.modelPick : undefined) ?? settings.modelPick;
  const running = (pick: ModelPick) => {
    const picked = pickOn(pick, limitChoices(SAMPLE_CHOICES, settings.level));
    if (!picked) throw new Error("No models");
    return {
      provider: picked.provider,
      model: picked.model.id,
      effort: picked.effort,
      choice: choiceOf(pick, {
        provider: picked.provider,
        auth: picked.ai === "key" ? "key" : "account",
        model: picked.model.id,
      }),
    };
  };
  // As the runner's `movable`: a quick edit that has started, and isn't working or waiting for the user.
  const movable = (id: string, projectId: string) => {
    const task = tasks.get(id);
    const project = projects.find((p) => p.id === projectId);
    if (!task || !project) throw new Error("That task or project doesn't exist");
    if (task.projectId !== null) throw new Error("This task is already in a project");
    if (task.status === "draft" || busyStatus(task.status)) throw new Error("You can move this task when it stops");
    return { task, project };
  };
  // A task as the runner makes it, not started yet: saved for later until `run` starts it.
  const created = (input: NewTaskInput, skills: string[] = []): Task => {
    const at = now();
    return save({
      id: `t${++taskCount}`,
      projectId: input.projectId,
      title: briefPlain(input.brief).trim().split("\n")[0] || (input.attachments?.[0]?.split("/").pop() ?? ""),
      brief: input.brief,
      attachments: input.attachments ?? [],
      workdir: "/tmp/quick",
      ...running(input.pick ?? pickIn(input.projectId)),
      ...(skills.length ? { skills } : {}),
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
    });
  };
  // As the main process: a message's chips are of skills that are there and on in the project, or they turn into text.
  // A skill whose own project was removed is on everywhere, as the list shows it.
  const sent = (text: string, projectId: string | null) =>
    placeSkills(text, livePlaces(skills, new Set(projects.map((p) => p.id))), projectId);
  // As the engine: a run follows the chosen skills it can, and each one that's gone or off since is no longer chosen.
  const withSkillRun = (t: Task): Task =>
    (t.skills ?? []).reduce((task, id) => {
      const given = sent(skillText({ id, title: id }), t.projectId).skills.length > 0;
      return applyEvent(task, { type: given ? "chosen" : "skillOff", skill: id }, t.updatedAt);
    }, t);
  // A change of model waiting on the task counts from the message that starts a run, as in the runner. On another AI the
  // run starts a conversation of its own.
  const onNext = (t: Task): Task => {
    if (!t.next) return t;
    const { next, ...rest } = t;
    const moved = movedTo(rest, next);
    return moved.sessionId ? moved : applyEvent(moved, { type: "session", sessionId: `memory-${t.id}` }, t.updatedAt);
  };
  // The short script every task runs: two steps, then one question that `answer` finishes.
  const run = (id: string, at = now()): Task => {
    const t = tasks.get(id);
    if (!t) throw new Error("That task doesn't exist");
    save({
      ...withSkillRun(t),
      status: "running",
      steps: [
        { text: "Read the notes", status: "in_progress" },
        { text: "Write the proposal", status: "pending" },
      ],
      updatedAt: at,
    });
    // The AI's conversation starts, as in the real engine.
    emit(id, { type: "session", sessionId: `memory-${id}` });
    // What a deep research does (#124) is up to the test.
    if (t.research) return tasks.get(id) ?? t;
    emit(id, {
      type: "question",
      question: { id: "q1", text: "Who pays the insurance?", options: ["The client", "We do", "Leave it open"] },
    });
    return tasks.get(id) ?? t;
  };
  const panelCalls: MemoryApi["panelCalls"] = { open: [], quit: 0, height: 0 };
  // Each task's debug log, as the main process keeps it in its file.
  const logs = new Map<string, LogLine[]>();
  const debugCalls: MemoryApi["debugCalls"] = { revealed: [], copied: [], appLog: 0, exported: 0, screens: [] };
  const mustLog = (id: string) => {
    if (!tasks.has(id)) throw new Error("That task doesn't exist");
    const log = logs.get(id);
    if (!log) throw new Error("This task has no log yet");
    return log;
  };
  const writingListeners = new Set<(runId: string, progress: WritingProgress) => void>();
  const trialListeners = new Set<(trial: Trial) => void>();
  let trialStartsWait: Promise<void> | null = null;
  const trialRun = (id: string) => {
    const run = api.trialRuns.find((r) => r.trial.id === id);
    if (!run) throw new Error("This trial is over. Start it again to see its result.");
    return run;
  };
  const api: MemoryApi = {
    platform: "linux",
    loginItem: true,
    claudeUnconfined: false,
    sandbox: {
      check: async () => ({ ready: true, missing: [], distro: null, appArmorRestrictsUserns: null }),
    },
    pickInMenu: (action) => {
      menuPick = action;
    },
    pickInProjectMenu: (action) => {
      projectMenuPick = action;
    },
    missingFolders: new Set(),
    inFolder: new Map(),
    folderFiles: [],
    versions: { app: "0.0.1", electron: "test" },
    onMenu: (l) => {
      menuListeners.add(l);
      return () => menuListeners.delete(l);
    },
    menuState: (state) => {
      menuState = state;
    },
    menuStateNow: () => menuState,
    licensesOpened: 0,
    reports: [],
    writes: [],
    taskWrites: [],
    trialRuns: [],
    holdTrialStarts: () => {
      let release = () => {};
      trialStartsWait = new Promise<void>((r) => (release = r));
      return () => {
        trialStartsWait = null;
        release();
      };
    },
    cliUpdates,
    setAccount: (provider, patch) => {
      accounts[provider] = { ...accounts[provider], ...patch };
    },
    updateWith: (answer) => {
      updateAnswer = answer;
    },
    setInUse: (providers) => {
      inUse = providers;
      for (const l of inUseListeners) l(providers);
    },
    openLicenses: async () => {
      api.licensesOpened++;
    },
    // As in a development run, which doesn't update itself, until a test sets another state.
    updates: {
      state: async () => update,
      check: async () => {
        api.updateCalls.checks++;
        return update;
      },
      restart: async () => {
        api.updateCalls.restarts++;
      },
      onChange: (l) => {
        updateListeners.add(l);
        return () => updateListeners.delete(l);
      },
    },
    setUpdate: (state) => {
      update = state;
      for (const l of updateListeners) l(state);
    },
    updateCalls: { checks: 0, restarts: 0 },
    resets: [],
    resetLeftOver: [],
    researchActs: [],
    resetCompactFailed: false,
    // As the app: the data goes, and the settings are a new install's, so setup starts again.
    reset: {
      app: async () => {
        api.resets.push("app");
        projects = [];
        tasks.clear();
        logs.clear();
        for (const id of [...jobs.keys()]) {
          jobs.delete(id);
          for (const l of jobListeners) l({ id, removed: true });
        }
        settings = { ...DEFAULT_SETTINGS };
        return { settings, leftOver: api.resetLeftOver, compactFailed: api.resetCompactFailed };
      },
      project: async (id) => {
        if (!projects.some((p) => p.id === id)) throw new Error("That project doesn't exist");
        api.resets.push(id);
        const taskIds: string[] = [];
        for (const t of [...tasks.values()])
          if (t.projectId === id) {
            tasks.delete(t.id);
            logs.delete(t.id);
            taskIds.push(t.id);
          }
        return { taskIds, leftOver: api.resetLeftOver, compactFailed: api.resetCompactFailed };
      },
    },
    onOpenTask: (l) => {
      openListeners.add(l);
      // As the preload does: a click from before the window listened arrives a moment after it starts listening,
      // unless a newer click came first. It waits for whoever listens then, as the app may subscribe again meanwhile.
      if (pendingOpen !== null)
        void Promise.resolve().then(() => {
          const waiting = pendingOpen;
          if (waiting === null || openListeners.size === 0) return;
          pendingOpen = null;
          for (const listener of openListeners) listener(waiting);
        });
      return () => openListeners.delete(l);
    },
    openFromOutside: (id) => {
      // The main process keeps a click until the window listens, so one that comes while the app is still loading,
      // or before its effect has subscribed, isn't lost.
      pendingOpen = openListeners.size === 0 ? id : null;
      for (const l of openListeners) l(id);
    },
    onQuestion: (l) => {
      questionListeners.add(l);
      return () => questionListeners.delete(l);
    },
    answerQuestion: (id, answer) => {
      questionAnswers.get(id)?.(answer);
      questionAnswers.delete(id);
    },
    askFromMain: (question) =>
      new Promise((resolve) => {
        const id = ++questionId;
        questionAnswers.set(id, resolve);
        for (const l of questionListeners) l({ ...question, id });
      }),
    pressMenu: (action) => {
      for (const l of menuListeners) l(action);
    },
    changeSettings: (patch) => {
      settings = { ...settings, ...patch };
      for (const l of settingsListeners) l(settings);
    },
    panelCalls,
    debugCalls,
    log: (taskId, line) => {
      // As the main process: written only while debug is on.
      if (settings.debug) logs.set(taskId, [...(logs.get(taskId) ?? []), line]);
    },
    panel: {
      open: (target) => {
        panelCalls.open.push(target);
      },
      quit: () => {
        panelCalls.quit++;
      },
      fit: (height) => {
        panelCalls.height = height;
      },
    },
    emit,
    settings: {
      get: async () => settings,
      onChange: (l) => {
        settingsListeners.add(l);
        return () => settingsListeners.delete(l);
      },
      update: async (patch) => {
        // Merged as in the main process.
        settings = mergeSettings(settings, patch);
        return settings;
      },
    },
    models: { choices: async () => limitChoices(SAMPLE_CHOICES, settings.level) },
    account: {
      status: async (provider) => accounts[provider],
      signIn: async (provider) => {
        const account = { ...accounts[provider], loggedIn: true, account: "giulia@example.com" };
        accounts[provider] = account;
        for (const l of signInListeners) l(provider, { type: "done", account });
      },
      sendCode: async () => {},
      cancel: async () => {},
      install: async (provider) => {
        accounts[provider] = { ...accounts[provider], installed: true };
        return { ok: true };
      },
      signOut: async (provider) => {
        accounts[provider] = { ...accounts[provider], loggedIn: false, account: undefined };
        return accounts[provider];
      },
      update: async (provider) => {
        cliUpdates.push(provider);
        if (inUse.includes(provider)) return { ok: false, reason: "busy" };
        const result = await updateAnswer(provider);
        if (result.ok && result.to) accounts[provider] = { ...accounts[provider], version: result.to };
        return result;
      },
      inUse: async () => inUse,
      onInUse: (l) => {
        inUseListeners.add(l);
        return () => inUseListeners.delete(l);
      },
      onSignIn: (l) => {
        signInListeners.add(l);
        return () => signInListeners.delete(l);
      },
    },
    key: {
      info: async () => courseKey,
      save: async (key) => {
        const vendor = keyVendor(key);
        if (!vendor) throw new Error("This isn't an OpenAI or Anthropic API key");
        courseKey = { vendor, last4: key.slice(-4) };
        return courseKey;
      },
      remove: async () => {
        courseKey = null;
      },
    },
    projects: {
      list: async () => [...projects],
      create: async (input: NewProjectInput) => {
        const p: Project = {
          id: `p${++projectCount}`,
          name: input.name,
          description: input.description ?? "",
          folder: input.folder,
          instructions: "",
          createdAt: now(),
        };
        projects.push(p);
        return p;
      },
      overviews: async () => {
        const overviews: Record<string, ProjectOverview> = {};
        const newestFirst = [...tasks.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        for (const t of newestFirst) {
          if (!t.projectId) continue;
          const o = overviews[t.projectId] ?? { tasks: 0, working: 0, needsYou: 0, lastResult: null };
          overviews[t.projectId] = o;
          o.tasks++;
          if (t.status === "running") o.working++;
          if (t.status === "needs-you") o.needsYou++;
          o.lastResult ??= lastMade(t);
        }
        return overviews;
      },
      pickFolder: async () => "/Users/giulia/Documents/Proposals",
      menu: async () => projectMenuPick,
      update: async (id, patch) => {
        const project = projects.find((p) => p.id === id);
        if (!project) throw new Error("That project doesn't exist");
        // As the app: a new folder only while the project's own is gone, and only one that's there.
        if (patch.folder !== undefined && !api.missingFolders.has(project.folder))
          throw new Error(translate("en", "error.folderStillThere", { folder: project.folder }));
        if (patch.folder !== undefined && api.missingFolders.has(patch.folder))
          throw new Error(translate("en", "error.folderChosenGone", { folder: patch.folder }));
        const name = patch.name?.trim();
        if (patch.name !== undefined && !name) throw new Error("A project needs a name");
        const { modelPick, ...rest } = patch;
        // As the app: null takes the project's own AI away, so its tasks follow the rest of the app again.
        const { modelPick: _old, ...kept } = project;
        const next = {
          ...(modelPick === undefined ? project : kept),
          ...rest,
          ...(modelPick ? { modelPick } : {}),
          ...(name ? { name } : {}),
        };
        projects = projects.map((p) => (p.id === id ? next : p));
        return next;
      },
      folderThere: async (id) => {
        const project = projects.find((p) => p.id === id);
        if (!project) throw new Error("That project doesn't exist");
        return !api.missingFolders.has(project.folder);
      },
      reveal: async () => {},
      removalText: async (id) => {
        const project = projects.find((p) => p.id === id);
        if (!project) throw new Error("That project doesn't exist");
        // The same text as the app's, in the language the settings choose.
        return removalText(settings.language ?? "en", project.name, {
          tasks: [...tasks.values()].filter((t) => t.projectId === id).length,
          jobs: [...jobs.values()].filter((j) => j.projectId === id).length,
        });
      },
      remove: async (id) => {
        if (!projects.some((p) => p.id === id)) throw new Error("That project doesn't exist");
        projects = projects.filter((p) => p.id !== id);
        for (const t of [...tasks.values()])
          if (t.projectId === id) {
            tasks.delete(t.id);
            logs.delete(t.id);
          }
        for (const j of [...jobs.values()]) {
          if (j.projectId !== id) continue;
          jobs.delete(j.id);
          for (const l of jobListeners) l({ id: j.id, removed: true });
        }
      },
    },
    tasks: {
      list: async () => [...tasks.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      listActive: async () => [...tasks.values()].filter((t) => busyStatus(t.status)),
      listForProject: async (projectId) => [...tasks.values()].filter((t) => t.projectId === projectId),
      search: async (query) => {
        const words = searchWords(query);
        return [...tasks.values()]
          .filter((t) => taskMatches(t.title, t.brief, words))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .slice(0, SEARCH_LIMIT);
      },
      listAll: async () => [...tasks.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      get: async (id) => tasks.get(id) ?? null,
      start: async (input: NewTaskInput) => {
        const { text, skills: named } = sent(input.brief, input.projectId);
        const t = created({ ...input, brief: text }, named);
        return run(t.id, t.updatedAt);
      },
      saveForLater: async (input: NewTaskInput) => {
        // The same checks as the main process, so the screen tests meet the real rules.
        if (!input.brief.trim() && !input.attachments?.length) throw new Error("A task needs a brief");
        if (input.projectId && !projects.some((p) => p.id === input.projectId))
          throw new Error("That project doesn't exist");
        return created(input);
      },
      startSaved: async (id, pick) => {
        const saved = tasks.get(id);
        if (saved?.status !== "draft") throw new Error("This task has already started");
        const { text, skills: named } = sent(saved.brief, saved.projectId);
        save({
          ...saved,
          ...running(pick ?? pickIn(saved.projectId)),
          brief: text,
          messages: saved.messages.map((m, i) => (i === 0 ? { ...m, text } : m)),
          skills: [...new Set([...(saved.skills ?? []), ...named])],
        });
        return run(id);
      },
      updateDraft: async (id, input) => {
        // The same checks as the main process and the runner, so the screen tests meet the real rules.
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        if (t.status !== "draft") throw new Error("This task has already started");
        const brief = input.brief.trim();
        if (!brief && !input.attachments?.length) throw new Error("A task needs a brief");
        if (input.projectId && !projects.some((p) => p.id === input.projectId))
          throw new Error("That project doesn't exist");
        const title = (text: string) => briefPlain(text).trim().split("\n")[0] ?? "";
        const attachments = input.attachments ?? [];
        const { skills: _skills, research: _research, ...kept } = t;
        return save({
          ...kept,
          ...(input.research ? { research: newResearch() } : {}),
          title: t.title === title(t.brief) ? title(brief) : t.title,
          brief,
          projectId: input.projectId,
          // As in the main process: a project's task works in its folder, and one without keeps its own.
          workdir: projects.find((p) => p.id === input.projectId)?.folder ?? (t.projectId ? "/tmp/quick" : t.workdir),
          attachments,
          messages: [{ from: "user", text: brief, at: now(), ...(attachments.length ? { attachments } : {}) }],
          updatedAt: now(),
        });
      },
      markReviewed: async (id) => {
        const t = tasks.get(id);
        if (t?.status !== "done") throw new Error("Only a finished task can be marked as checked");
        return t.reviewedAt ? t : save({ ...t, reviewedAt: now() });
      },
      markUnreviewed: async (id) => {
        const t = tasks.get(id);
        if (t?.status !== "done") throw new Error("Only a finished task can be marked to check");
        const { reviewedAt: _reviewed, ...rest } = t;
        return t.reviewedAt ? save(rest) : t;
      },
      answer: async (id, answers, files = []) => {
        const t = tasks.get(id);
        if (!t?.question) throw new Error("This task isn't waiting for an answer");
        const items = questionItems(t.question);
        // The same checks as the runner, so the screen tests meet the real rules.
        if (answers.length !== items.length) throw new Error("Send one answer per question");
        const fit = items.map((item, i) => answerFor(item, answers[i] ?? "")).filter((a): a is Answer => a !== null);
        if (fit.length !== items.length) throw new Error("Send an answer that fits each question");
        const text = answersText(t.question, fit);
        if (text.length > BRIEF_MAX) throw new Error("These answers are too long to send together");
        const answered = answeredOf(t.question, fit);
        save(
          onNext({
            ...resume(withSkillRun(t), now()),
            attachments: [...new Set([...t.attachments, ...files])],
            messages: [
              ...t.messages,
              { from: "user", text, at: now(), answers: answered, ...(files.length ? { attachments: files } : {}) },
            ],
          }),
        );
        emit(id, { type: "file", change: { path: "/tmp/Proposta.docx", kind: "add", role: "made" } });
        emit(id, {
          type: "review",
          review: { asked: [{ text: "A proposal" }], decided: [{ text: "Travel not included" }], checkYourself: [] },
        });
        emit(id, { type: "done" });
        return tasks.get(id) ?? t;
      },
      decide: async (id, decision) => {
        const t = tasks.get(id);
        if (!t?.approval) throw new Error("This task isn't waiting for a decision");
        const path = t.approval.paths[0] ?? "";
        const allow = decision === "allow";
        const kept = allow ? [{ path, copy: `/kept/${id}`, at: now(), reason: "overwrite" as const }] : [];
        save({ ...resume(withSkillRun(t), now()), kept: [...(t.kept ?? []), ...kept] });
        // Turned down altogether, the task saves nothing in its place.
        if (decision !== "discard") emit(id, { type: "file", change: { path, kind: "update", role: "made" } });
        emit(id, { type: "done" });
        return tasks.get(id) ?? t;
      },
      followUp: async (id, text, files = [], research = false) => {
        const t = tasks.get(id);
        if (!t || t.status === "running" || t.status === "draft" || t.question)
          throw new Error("This task can't take a follow-up now");
        const { text: words, skills: named } = sent(text, t.projectId);
        const chosen = [...new Set([...(t.skills ?? []), ...named])];
        save(
          onNext({
            ...unreviewed(withSkillRun(chosen.length ? { ...t, skills: chosen } : t)),
            ...(research ? { research: newResearch() } : {}),
            status: "running",
            review: null,
            attachments: [...new Set([...t.attachments, ...files])],
            messages: [
              ...t.messages,
              {
                from: "user",
                text: words,
                at: now(),
                followUp: true,
                ...(files.length ? { attachments: files } : {}),
                ...(research ? { research } : {}),
              },
            ],
          }),
        );
        emit(id, { type: "plan", steps: [{ text: "Make the change", status: "in_progress" }] });
        emit(id, { type: "message", text: "Done, I made the change." });
        emit(id, { type: "done" });
        return tasks.get(id) ?? t;
      },
      saveCopy: async (id) => {
        const made = tasks.get(id)?.files.filter((f) => f.role === "made") ?? [];
        const folder = "/Users/giulia/Documents";
        return { folder, saved: made.map((f) => `${folder}/${f.path.split("/").pop()}`) };
      },
      stop: async (id) => emit(id, { type: "stopped" }),
      resume: async (id) => {
        const t = tasks.get(id);
        if (!t?.interrupted && !t?.sandboxNotReady)
          throw new Error("Only a task stopped by closing Tost Work can be resumed");
        const { sandboxNotReady: _fixed, ...rest } = t;
        return save(onNext({ ...rest, status: "running", error: null, interrupted: undefined }));
      },
      summarise: async (id) => {
        emit(id, { type: "summary", summary: { trigger: "manual", provider: "codex", words: "all" } });
        return "done";
      },
      retryShorter: async (id) => {
        emit(id, { type: "summary", summary: { trigger: "manual", provider: "codex", words: "all" } });
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        const { contextFull: _shorter, ...rest } = t;
        save({ ...rest, status: "running", error: null });
        return "done";
      },
      continueInNew: async (id) => {
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        save({ ...t, summaryHintClosed: true });
        const { sessionId: _own, summaries: _there, contextFull: _too, ...rest } = t;
        return save({
          ...rest,
          id: `${id}-next`,
          status: "draft",
          error: null,
          messages: t.messages.slice(0, 1),
          activity: [],
          steps: [],
          files: [],
          review: null,
          continues: { task: id, title: t.title, record: "", made: [] },
        });
      },
      closeSummaryHint: async (id) => {
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        return save({ ...t, summaryHintClosed: true });
      },
      // Only what the real menu offers the task as it is now: a pick it wouldn't show comes back as nothing.
      menu: async (id) => {
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        const offered = taskMenuItems(
          t,
          t.status !== "running",
          () => "",
          settings.debug && logs.has(id),
          projects,
          sectionOn(settings, "skills") ? skillFrom(t) : "none",
        );
        const actions = offered.flatMap((item) => {
          if (item === "separator" || item.enabled === false) return [];
          if (!("submenu" in item)) return [item.action];
          return item.submenu.flatMap((inner) => (inner !== "separator" && "action" in inner ? [inner.action] : []));
        });
        return actions.find((action) => action === menuPick) ?? null;
      },
      rename: async (id, title) => {
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        return save({ ...t, title: title.trim() });
      },
      setModel: async (id, pick) => {
        const found = tasks.get(id);
        if (!found) throw new Error("That task doesn't exist");
        const { next: _next, ...t } = found;
        const picked = pickExactly(pick, aiOf(t), limitChoices(SAMPLE_CHOICES, settings.level));
        if (!picked) throw new Error("That model isn't available any more");
        return save({ ...t, ...(sameRun(picked, runsOn(t)) ? {} : { next: picked }) });
      },
      movePlan: async (id, projectId) => {
        const { task, project } = movable(id, projectId);
        const name = (path: string) => path.split("/").pop() ?? "";
        const made = task.files.filter((f) => f.role === "made" && f.kind !== "delete").map((f) => name(f.path));
        const sent = task.attachments.map(name);
        const there = api.inFolder.get(project.folder) ?? [];
        return {
          files: [...new Set([...made, ...sent])].map((file) => ({
            name: file,
            as: there.includes(file) ? file.replace(/(\.[^.]*)?$/, " 2$1") : file,
            folder: false,
            by: !sent.includes(file)
              ? ("made" as const)
              : made.includes(file)
                ? ("edited" as const)
                : ("sent" as const),
          })),
          gone: [],
          originals: sent,
        };
      },
      move: async (id, projectId) => {
        const { task, project } = movable(id, projectId);
        const { files } = await api.tasks.movePlan(id, projectId);
        const at = (path: string) => {
          const file = files.find((f) => f.name === path.split("/").pop());
          return file ? `${project.folder}/${file.as}` : path;
        };
        return save({
          ...task,
          projectId,
          workdir: project.folder,
          attachments: task.attachments.map(at),
          files: task.files.map((f) => ({ ...f, path: at(f.path) })),
          moved: { from: task.workdir, files: [] },
        });
      },
      reveal: async () => {},
      remove: async (id) => {
        tasks.delete(id);
        logs.delete(id);
      },
      // ChatGPT's tasks send the report, Claude's write an email, as cli-funnel says for the real ones.
      reportCard: async (id) => {
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        return t.provider === "claude"
          ? { how: "email", maker: "Anthropic", ai: "Claude", model: t.model }
          : { how: "send", maker: "OpenAI", ai: "ChatGPT", model: t.model };
      },
      reportResult: async (id, input) => {
        const t = tasks.get(id);
        if (!t) throw new Error("That task doesn't exist");
        api.reports.push({ taskId: id, input });
        return t.provider === "claude"
          ? {
              outcome: "email",
              address: "usersafety@anthropic.com",
              text: `Report of a Claude result: ${input.kind}\n\nKind: ${input.kind}\n${input.note}`,
              opened: true,
            }
          : { outcome: "sent" };
      },
      onChange: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      draft: async (id) => drafts.get(id) ?? "",
      onText: (l) => {
        textListeners.add(l);
        return () => textListeners.delete(l);
      },
    },
    jobs: {
      list: async () => [...jobs.values()],
      create: async (draft) => {
        if (!projects.some((p) => p.id === draft.projectId)) throw new Error("That project doesn't exist");
        const at = now();
        return saveJob({
          id: `j${++jobCount}`,
          ...draft,
          on: true,
          skip: null,
          handled: at,
          last: null,
          createdAt: at,
          updatedAt: at,
        });
      },
      update: async (id, draft) => {
        const job = mustJob(id);
        const sameTimes = JSON.stringify(job.schedule) === JSON.stringify(draft.schedule);
        return saveJob({ ...job, ...draft, skip: sameTimes ? job.skip : null, updatedAt: now() });
      },
      setOn: async (id, on) => saveJob({ ...mustJob(id), on, updatedAt: now() }),
      skipOnce: async (id) => {
        const job = mustJob(id);
        const next = nextRun(job.schedule, new Date(now()))?.toISOString() ?? null;
        return saveJob({ ...job, skip: job.skip === next ? null : next, updatedAt: now() });
      },
      remove: async (id) => {
        jobs.delete(id);
        for (const l of jobListeners) l({ id, removed: true });
      },
      runNow: async (id) => {
        const job = mustJob(id);
        const task = await api.tasks.start({ projectId: job.projectId, brief: job.brief, attachments: [] });
        save({ ...(tasks.get(task.id) ?? task), title: job.title, jobId: job.id });
        // As the app: removed or changed while the run started, the job as it is now is kept, or stays gone.
        const fresh = jobs.get(id);
        if (fresh) saveJob({ ...fresh, last: { at: now(), taskId: task.id } });
        return task.id;
      },
      onChange: (l) => {
        jobListeners.add(l);
        return () => jobListeners.delete(l);
      },
    },
    skills: {
      // As the app: a place in a project that's gone no longer counts.
      list: async () =>
        livePlaces(
          [
            ...[...skills].sort((a, b) => a.title.localeCompare(b.title)),
            { ...wordGuide(), ...placeOf(WORD_GUIDE.id) },
          ],
          new Set(projects.map((p) => p.id)),
        ),
      setOn: async (id, projectId, on) => {
        if (id !== WORD_GUIDE.id) mustSkill(id);
        if (!projects.some((p) => p.id === projectId)) throw new Error("That project isn't there any more");
        const saved = id === WORD_GUIDE.id ? placeOf(id) : (({ only, off }) => ({ only, off }))(mustSkill(id));
        // As the app: a skill of a removed project is on everywhere, so any project can switch it off.
        const [place = {}] = livePlaces([saved], new Set(projects.map((p) => p.id)));
        if (place.only && !place.only.includes(projectId)) throw new Error("That isn't a skill");
        const rest = (place.off ?? []).filter((p) => p !== projectId);
        const off = on ? rest : [...rest, projectId];
        const next: SkillPlace = { ...(place.only ? { only: place.only } : {}), ...(off.length ? { off } : {}) };
        if (id === WORD_GUIDE.id) guidePlace = next;
        else skills = skills.map((s) => (s.id === id ? { ...withoutPlace(s), ...next } : s));
        return next;
      },
      keepIn: async (id, projectIds) => {
        const before = mustSkill(id);
        if (projectIds?.some((id) => !projects.some((p) => p.id === id)))
          throw new Error("That project isn't there any more");
        const off = (before.off ?? []).filter((p) => before.only?.includes(p) && projectIds?.includes(p));
        const next: SkillPlace = projectIds ? { only: projectIds, ...(off.length ? { off } : {}) } : {};
        skills = skills.map((s) => (s.id === id ? { ...withoutPlace(s), ...next } : s));
        return next;
      },
      unsaved: async () => unsaved,
      keepUnsaved: async (value) => {
        unsaved = value;
      },
      create: async (title, more = {}) => {
        let id = skillId(title);
        for (let n = 2; skills.some((s) => s.id === id); n++) id = `${skillId(title)}-${n}`;
        const skill: Skill = {
          id,
          name: id,
          title,
          description: more.description ?? "",
          steps: more.steps ?? "",
          files: (more.files ?? []).map((path) => path.split(/[\\/]/).at(-1) ?? path),
          folder: `/Users/giulia/Documents/Tost Work/Skills/${id}`,
          updatedAt: now(),
          ...(more.only?.length ? { only: more.only } : {}),
          ...(more.task ? { madeFrom: more.task } : {}),
        };
        // As the app: a blank skill isn't a version yet, so its first save is version 1.
        const made = skill.description || skill.steps ? keep(skill) : skill;
        skills = [...skills, made];
        return made;
      },
      save: async (id, draft, note, update) => {
        const current = mustSkill(id);
        // As the app: changes proposed from a task aren't saved over a skill that changed since.
        if (update && !sameDraft(current, update.base)) throw new Error("This skill changed");
        const next = {
          ...current,
          ...draft,
          id: skillId(draft.title),
          name: skillId(draft.title),
          updatedAt: now(),
          ...(update ? { updatedFrom: [...(current.updatedFrom ?? []), update.task] } : {}),
        };
        if (next.id !== id) {
          versions.set(next.id, versions.get(id) ?? []);
          versions.delete(id);
        }
        const kept = keep(next, { note });
        skills = skills.map((s) => (s.id === id ? kept : s));
        return kept;
      },
      addFiles: async (id) => {
        const current = mustSkill(id);
        const next = { ...current, files: [...current.files, "template.docx"].sort() };
        skills = skills.map((s) => (s.id === id ? next : s));
        return next;
      },
      reveal: async (id) => {
        if (id !== WORD_GUIDE.id) mustSkill(id);
      },
      remove: async (id) => {
        mustSkill(id);
        skills = skills.filter((s) => s.id !== id);
      },
      exportZip: async (id) => {
        mustSkill(id);
      },
      // Only what the skill menu offers.
      menu: async () =>
        menuPick === "rename" || menuPick === "reveal" || menuPick === "delete" || menuPick === "export"
          ? menuPick
          : null,
      duplicate: async (id) => {
        if (id !== WORD_GUIDE.id) throw new Error("That isn't one of Tost Work's guides");
        const { builtIn: _b, ...guide } = wordGuide();
        // Named and written in the app's language, as the real Duplicate does.
        const title = translate(settings.language ?? "en", "skills.copyOf", { title: guide.title });
        const copy = keep({ ...guide, id: skillId(title), name: skillId(title), title });
        skills = [...skills, copy];
        return copy;
      },
      import: async (dropped) => {
        const { builtIn: _b, ...guide } = WORD_GUIDE;
        const name = dropped ? dropped.name.replace(/\.zip$/i, "") : "meeting-notes";
        const title = dropped ? name : "Meeting notes";
        // A free folder name, as the real import picks one.
        let id = name;
        for (let n = 2; id === WORD_GUIDE.id || skills.some((s) => s.id === id); n++) id = `${name}-${n}`;
        const skill = keep({ ...guide, id, name: id, title });
        skills = [...skills, skill];
        return skill;
      },
      history: async (id) => [...(versions.get(mustSkill(id).id) ?? [])].reverse().map(({ draft: _d, ...v }) => v),
      write: (runId, description, pick) =>
        new Promise((resolve, reject) => {
          const write: MemoryApi["writes"][number] = {
            runId,
            description,
            ...(pick ? { pick } : {}),
            stopped: false,
            progress: (p) => {
              for (const l of writingListeners) l(runId, p);
            },
            done: resolve,
            fail: (message) => reject(new Error(message)),
          };
          api.writes.push(write);
        }),
      writeFromTask: (runId, taskId, keep) =>
        new Promise((resolve, reject) => {
          const done = (result: SkillFromTask | SkillUpdate | null) => resolve(result as SkillFromTask | null);
          api.taskWrites.push({ runId, taskId, keep, done, ...writeOf(runId, reject) });
        }),
      writeUpdate: (runId, input) =>
        new Promise((resolve, reject) => {
          const done = (result: SkillFromTask | SkillUpdate | null) => resolve(result as SkillUpdate | null);
          api.taskWrites.push({ runId, taskId: input.taskId, input, done, ...writeOf(runId, reject) });
        }),
      stopWriting: async (runId) => {
        const write = [...api.writes, ...api.taskWrites].find((w) => w.runId === runId && !w.stopped);
        if (!write) return;
        write.stopped = true;
        write.done(null);
      },
      onWriting: (l) => {
        writingListeners.add(l);
        return () => writingListeners.delete(l);
      },
      restore: async (id, n) => {
        const old = versions.get(id)?.find((v) => v.n === n);
        if (!old) throw new Error("That version isn't kept any more");
        const next = keep({ ...mustSkill(id), ...old.draft, updatedAt: now() });
        skills = skills.map((s) => (s.id === id ? next : s));
        return next;
      },
    },
    trials: {
      start: async (input) => {
        const trial: Trial = {
          id: `trial-${api.trialRuns.length + 1}`,
          skillId: input.skillId ?? skillId(input.draft.title),
          status: "running",
          provider: "codex",
          model: "gpt-6.1-terra",
          effort: "medium",
          ask: input.ask,
          files: input.files.map((path) => path.split(/[\\/]/).at(-1) ?? path),
          activity: [],
          answer: "",
          decided: [],
          made: [],
          error: null,
          startedAt: now(),
        };
        const run: MemoryApi["trialRuns"][number] = {
          input,
          trial,
          stopped: false,
          discarded: false,
          opened: [],
          saved: 0,
          update: (patch) => {
            run.trial = { ...run.trial, ...patch };
            for (const l of trialListeners) l(run.trial);
          },
        };
        api.trialRuns.push(run);
        await trialStartsWait;
        return trial;
      },
      stop: async (id) => {
        const run = trialRun(id);
        run.stopped = true;
        run.update({ status: "stopped", endedAt: now() });
      },
      discard: async (id) => {
        const run = api.trialRuns.find((r) => r.trial.id === id);
        if (run) run.discarded = true;
      },
      open: async (id, path) => {
        trialRun(id).opened.push(path);
      },
      saveCopy: async (id) => {
        const run = trialRun(id);
        run.saved++;
        return { folder: "/Users/giulia/Desktop", saved: run.trial.made };
      },
      onChange: (l) => {
        trialListeners.add(l);
        return () => trialListeners.delete(l);
      },
    },
    debug: {
      events: async () => "2026-11-07 20:00:00 started version=0.0.28-dev platform=darwin",
      taskLog: async (id) => {
        if (!tasks.has(id)) throw new Error("That task doesn't exist");
        return logs.get(id) ?? null;
      },
      revealTaskLog: async (id) => {
        mustLog(id);
        debugCalls.revealed.push(id);
      },
      copyTaskLog: async (id) => {
        mustLog(id);
        debugCalls.copied.push(id);
      },
      revealAppLog: async () => {
        debugCalls.appLog++;
      },
      exportLogs: async () => {
        debugCalls.exported++;
      },
      screen: (route) => {
        debugCalls.screens.push(route);
      },
    },
    // The rules are the main process's (research.ts), and these keep what the screen tests need of them.
    research: {
      savePlan: async (id, plan) => {
        const t = tasks.get(id);
        if (t?.research?.phase !== "plan") throw new Error("This research has already started");
        return save({ ...t, research: { ...t.research, plan } });
      },
      start: async (id, plan) => {
        const t = tasks.get(id);
        if (t?.research?.phase !== "plan") throw new Error("This research has already started");
        return save({ ...resume(t, now()), research: startedResearch(t.research, plan, now()) });
      },
      act: async (id, action) => {
        const t = tasks.get(id);
        if (!t?.research) throw new Error("This task has no deep research");
        api.researchActs.push(action);
        if (action === "cancel")
          return save({ ...t, status: "stopped", research: { ...goingOn(t.research), phase: "cancelled" } });
        if (action === "auto" || action === "notAuto")
          return save({ ...t, research: autoResearch(t.research, action === "auto") });
        return save({ ...resume(t, now()), research: goingOn(t.research, action === "writeNow") });
      },
      use: async () => ({ percent: 22, minutes: 300, resetsAt: "2026-10-26T18:40:00.000Z" }),
    },
    files: {
      pick: async () => ["/Users/giulia/Documents/letter-bank.docx"],
      take: async (files) => files.map((f) => `/Users/giulia/Downloads/${f.name}`),
      inFolder: async (of) => {
        const folder = "task" in of ? tasks.get(of.task)?.workdir : projects.find((p) => p.id === of.project)?.folder;
        if (!folder || api.missingFolders.has(folder)) throw new Error("That folder isn't there");
        return { folder, files: api.folderFiles, cut: false };
      },
      read: async (_taskId, path) => ({
        name: path.split("/").pop() ?? path,
        ext: "md",
        bytes: new TextEncoder().encode("# Proposta\n\nAlpi Logistica ci ha chiesto di ridurre i tempi."),
      }),
      open: async () => {},
      reveal: async () => {},
      restore: async (taskId, path) => {
        const t = tasks.get(taskId);
        if (!t) throw new Error("That task doesn't exist");
        return save({
          ...t,
          kept: [...(t.kept ?? []), { path, copy: `/kept/${taskId}-2`, at: now(), reason: "restore" }],
        });
      },
      // Every file the task made goes, every other comes back, and nothing fails.
      folderPlan: async (taskId) => {
        const t = tasks.get(taskId);
        if (!t?.folder?.dir) throw new Error("There's no copy of the folder from before your last message");
        const listed = t.files.filter((f) => f.role === "made");
        return {
          at: t.folder.at,
          back: listed
            .filter((f) => f.kind !== "add")
            .map((f) => ({ path: f.path, by: f.kind === "delete" ? ("deleted" as const) : ("changed" as const) })),
          trash: listed.filter((f) => f.kind === "add").map((f) => f.path),
          stays: [],
        };
      },
      restoreFolder: async (taskId) => {
        const { back, trash } = await api.files.folderPlan(taskId);
        const t = tasks.get(taskId) as Task;
        const restored = { at: now(), back: back.map((b) => b.path), trashed: trash };
        return save({ ...t, folder: { ...(t.folder as FolderCopy), restored } });
      },
      undoFolder: async (taskId) => {
        const t = tasks.get(taskId) as Task;
        const { restored: _undone, ...folder } = t.folder as FolderCopy;
        return { task: save({ ...t, folder }), stayed: [] };
      },
      versions: async () => versionsNow(),
      freeVersions: async () => {
        const { free } = versionsNow();
        for (const t of tasks.values())
          if (!stillOpen(t) && t.kept?.length) save({ ...t, kept: t.kept.map((k) => ({ ...k, removed: true })) });
        return { freed: free.size, failed: 0, space: versionsNow() };
      },
    },
  };
  return api;
}
