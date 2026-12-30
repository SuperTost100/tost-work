import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { release } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import {
  app,
  type BrowserWindow,
  clipboard,
  dialog,
  Menu,
  type MenuItemConstructorOptions,
  type OpenDialogOptions,
  shell,
  type WebContents,
} from "electron";
import {
  IPC,
  type NewProjectInput,
  type ProjectMenuAction,
  type QuestionAnswer,
  type SaveResult,
  type SkillMenuAction,
  type WindowQuestion,
} from "../shared/api";
import { LICENSES_DIR, LICENSES_FILE } from "../shared/credits";
import { guideText, languageFrom, type MessageKey, translate } from "../shared/i18n";
import { placeMentions } from "../shared/mention";
import {
  type AgentProvider,
  BRIEF_MAX,
  DECISIONS,
  DESCRIPTION_MAX,
  type Decision,
  livePlaces,
  MAX_QUESTIONS,
  mergeSettings,
  type Project,
  type Settings,
  type SkillDraft,
  sectionOn,
  skillOn,
} from "../shared/model";
import { choiceOf, type RunsOn } from "../shared/modelChoice";
import { removalText } from "../shared/projectText";
import type { ResearchAction } from "../shared/research";
import { DESCRIBE_MAX, SKILL_FILES_MAX, TRIAL_ASK_MAX, TRIAL_FILES_MAX, type WritingProgress } from "../shared/skillAi";
import { placeSkills } from "../shared/skillChip";
import { KEEP_MAX, skillFrom } from "../shared/skillFromTask";
import { type MenuItem, taskMenuItems } from "../shared/taskMenu";
import type { Accounts } from "./accounts";
import { appIpc } from "./appPage";
import type { CliUpdates } from "./cliUpdate";
import type { DebugLogs } from "./debugLog";
import { filesIn, folderThere } from "./engine/listing";
import { type TaskRunner, withFiles } from "./engine/runner";
import type { EventLog } from "./eventLog";
import { buildInfo, logsZip, logsZipName, within } from "./exportLogs";
import {
  type Conflict,
  carryFiles,
  copyInto,
  describe,
  filesGiven,
  inside,
  readablePath,
  removeCopies,
  runsWhenOpened,
  savablePaths,
  saveCopies,
  takeDropped,
} from "./files";
import type { Installer } from "./installer";
import { type Jobs, jobDraft } from "./jobs";
import type { KeyStore } from "./keys";
import { chipsSinceMove, type QuickEditMoves } from "./moveQuickEdit";
import type { ResultReports } from "./reportResult";
import { planInput, type ResearchDesk } from "./research";
import { dataFolders, type Reset } from "./reset";
import { checkSandbox, type SandboxSystem } from "./sandbox";
import type { GuideText, SkillFolder } from "./skills";
import type { SkillWriter } from "./skillWriter";
import type { Store } from "./store/store";
import type { Trials } from "./trials";
import { UserError, userMessage } from "./userError";
import {
  absolutePath,
  answerInput,
  droppedInput,
  movedFolder,
  oneLine,
  paths,
  pickInput,
  placedTask,
  projectPickInput,
  settingsPatch,
  text,
} from "./validate";
import type { Versions } from "./versions";

/** The most text one field of a skill can have, for a skill that wasn't written in the editor. */
const SKILL_TEXT_MAX = 1_000_000;
/** The most messages a draft's lines can come from. */
const SOURCES_MAX = 1000;

/** How much of the events log a problem report carries, so the bug form's link stays under GitHub's limit. */
const EVENTS_IN_REPORT = 3000;

/** Validates everything that comes from the interface, because IPC is a trust boundary. */
/**
 * The AIs whose programs are in use now: by a task, a skill's trial or a skill being written. An AI's Update waits while
 * it's in use, and none of those starts on an AI while its program is being updated.
 */
export function aisInUse(
  runner: Pick<TaskRunner, "providersInUse">,
  trials: Pick<Trials, "inUse">,
  writer: Pick<SkillWriter, "inUse">,
): AgentProvider[] {
  return [...new Set([...runner.providersInUse(), ...trials.inUse(), ...writer.inUse()])].sort();
}

export function registerIpc(
  store: Store,
  runner: TaskRunner,
  accounts: Record<AgentProvider, Accounts>,
  keys: KeyStore,
  installer: Installer,
  /** The Update button of each AI. */
  updates: CliUpdates,
  window: () => BrowserWindow | null,
  /** Applies saved settings to the window and the menu bar. */
  settingsSaved: (settings: Settings) => void,
  skills: SkillFolder,
  jobs: Jobs,
  debug: DebugLogs,
  /** Asks in the window's own card, showing the window first. */
  ask: (question: Omit<WindowQuestion, "id">) => Promise<QuestionAnswer>,
  /** The events log of a test build, which a problem report carries. */
  events: EventLog,
  /** The computer as the CLIs see it, for the sandbox check. */
  sandboxSystem: SandboxSystem,
  /** "Report this result", which checks what the window sends it. */
  reports: ResultReports,
  /** Resets the app or one project (#150). */
  reset: Reset,
  /** Writes skills from the user's descriptions (#161). */
  writer: SkillWriter,
  trials: Trials,
  /** Moves quick edits into projects (#156). */
  moves: QuickEditMoves,
  /** The earlier versions of files (#32). */
  versions: Versions,
  /** Deep researches (#124). */
  research: ResearchDesk,
): void {
  // Every channel answers only the app's own page (see appIpc). A handler that fails goes to the app's debug log too,
  // and on to the window as before.
  const ipc = appIpc((level, message, detail) => debug.app(level, message, detail));
  const handle = (channel: string, listener: Parameters<typeof ipc.handle>[1]) =>
    ipc.handle(channel, async (e, ...args) => {
      try {
        return await listener(e, ...args);
      } catch (err) {
        debug.app("error", `${channel} failed`, err);
        // The window gets the sentence in the app's language; the log above keeps the English one.
        if (err instanceof UserError) throw new Error(userMessage(err, language()));
        throw err;
      }
    });
  const account = (provider: unknown): Accounts => {
    if (provider !== "codex" && provider !== "claude") throw new Error("provider must be codex or claude");
    return accounts[provider];
  };
  // Native dialogs speak the interface's language: the saved choice, or the system's.
  const language = () => store.getSettings().language ?? languageFrom(app.getLocale());
  const t = (key: MessageKey, vars?: Record<string, string>) => translate(language(), key, vars);
  // The built-in guides show their titles in that language too.
  const guideInLanguage: GuideText = (name) => guideText(language(), name);
  const openDialog = (options: OpenDialogOptions) => {
    const win = window();
    return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options);
  };

  // The app's own folders of task files, which a reset clears too. Read when a handler needs one, once the app is ready.
  const folders = () => dataFolders(app.getPath("userData"));

  handle(IPC.settingsGet, () => store.getSettings());
  handle(IPC.settingsUpdate, (_e, patch: unknown) => {
    const settings = mergeSettings(store.getSettings(), settingsPatch(patch));
    const before = store.getSettings();
    store.saveSettings(settings);
    settingsSaved(settings);
    // After settingsSaved, which turns the log on or off, so the change that switches debug on is the first one logged.
    debug.settingsChanged(before, settings);
    return settings;
  });

  handle(IPC.accountStatus, (_e, provider: unknown) => account(provider).status());
  // The sign-in runs on after this returns; its progress and any failure go out as sign-in events.
  handle(IPC.accountSignIn, (_e, provider: unknown) => {
    void account(provider).signIn();
  });
  handle(IPC.accountSendCode, (_e, provider: unknown, code: unknown) =>
    account(provider).sendCode(text(code, "code", 200).trim()),
  );
  handle(IPC.accountCancel, (_e, provider: unknown) => account(provider).cancel());
  handle(IPC.accountSignOut, (_e, provider: unknown) => account(provider).signOut());
  handle(IPC.accountInstall, (_e, provider: unknown) => {
    account(provider);
    return installer.install(provider as AgentProvider);
  });
  handle(IPC.accountUpdate, (_e, provider: unknown) => {
    account(provider);
    return updates.update(provider as AgentProvider);
  });
  handle(IPC.accountInUse, () => aisInUse(runner, trials, writer));
  handle(IPC.sandboxCheck, (_e, provider: unknown) => {
    if (provider !== null && provider !== "codex" && provider !== "claude")
      throw new Error("provider must be codex, claude or null");
    return checkSandbox(provider, sandboxSystem);
  });
  handle(IPC.keyInfo, () => keys.info());
  handle(IPC.keySave, (_e, key: unknown) => keys.save(text(key, "key", 400).trim()));
  handle(IPC.keyRemove, () => keys.remove());

  handle(IPC.projectsList, () => store.listProjects());

  handle(IPC.projectsCreate, (_e, input: NewProjectInput) => {
    const name = text(input?.name, "name", 200).trim();
    const folder = absolutePath(input?.folder, "folder");
    if (!name) throw new UserError("error.projectName");
    const project: Project = {
      id: randomUUID(),
      name,
      description: oneLine(text(input?.description ?? "", "description", DESCRIPTION_MAX)),
      folder,
      instructions: "",
      createdAt: new Date().toISOString(),
    };
    store.saveProject(project);
    return project;
  });

  handle(IPC.projectsPickFolder, async (_e, defaultPath?: unknown) => {
    const result = await openDialog({
      properties: ["openDirectory", "createDirectory"],
      defaultPath: defaultPath == null ? undefined : text(defaultPath, "defaultPath", 1000),
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  });

  handle(IPC.tasksList, () => store.listTasks());
  handle(IPC.tasksListActive, () => store.listActiveTasks());
  handle(IPC.tasksListForProject, (_e, projectId: unknown) =>
    store.listProjectTasks(text(projectId, "projectId", 100)),
  );
  handle(IPC.tasksListAll, () => store.listAllTasks());
  handle(IPC.tasksSearch, (_e, query: unknown) => store.searchTasks(text(query, "query", 200)));
  handle(IPC.projectsOverviews, () => store.projectOverviews());
  handle(IPC.tasksGet, async (_e, id: unknown) => {
    const taskId = text(id, "id", 100);
    // The notice before a run on Claude on Windows asks what the task runs on next.
    await runner.modelSettled(taskId);
    return store.getTask(taskId) ?? null;
  });
  handle(IPC.tasksDraft, (_e, id: unknown) => runner.draft(text(id, "id", 100)));

  // A new task's brief, project and folder. A task without a project works in a temporary folder of its own, as a
  // quick edit does.
  const newTask = (input: unknown) =>
    placedTask(
      input,
      (id) => store.getProject(id),
      () => join(folders().quick, randomUUID()),
    );
  // The files the agent works on. A quick edit's agent edits copies, so the user's originals stay as they are until
  // they save a copy.
  const workFiles = async (projectId: string | null, workdir: string, given: string[]) => {
    if (projectId) return given;
    await mkdir(workdir, { recursive: true });
    // A task that carries on from another quick edit has its copies in the folder already.
    const copies = await copyInto(
      given.filter((path) => !inside(workdir, path)),
      workdir,
    );
    return given.map((path) => (inside(workdir, path) ? path : (copies.shift() as string)));
  };
  // Where each file given went, for the chips that name it: a quick edit's is a copy in its folder.
  const wentTo = (given: string[], files: string[]) =>
    given.map((path, i): [string, string] => [path, files[i] ?? path]);
  // What a new task starts on when the window names nothing: its project's AI, or else the last pick.
  const pickIn = (projectId: string | null) =>
    (projectId ? store.getProject(projectId)?.modelPick : undefined) ?? store.getSettings().modelPick;
  // The user's skills as they are now, for the chips of a message that's about to go. Null when they can't be read.
  const skillsNow = () =>
    skills.list().then(
      (list) => livePlaces(list, new Set(store.listProjects().map((p) => p.id))),
      () => null,
    );
  handle(IPC.tasksStart, async (_e, input: unknown) => {
    const { brief, projectId, attachments: given, workdir, research } = newTask(input);
    const sent = placeSkills(brief, await skillsNow(), projectId);
    const pick = pickInput(input) ?? pickIn(projectId);
    const task = await runner.prepareStart(
      async () => {
        // Before any copying: if the engine can't start a task, no folder or copies are left behind.
        const defaults = await runner.defaults(pick);
        return { ...defaults, attachments: await workFiles(projectId, workdir, given) };
      },
      ({ provider, auth, model, effort, attachments }) => {
        const choice = choiceOf(pick, { provider, auth, model });
        const placed = placeMentions(sent.text, workdir, wentTo(given, attachments));
        return runner.create({
          projectId,
          brief: placed,
          workdir,
          attachments,
          provider,
          auth,
          model,
          effort,
          choice,
          skills: sent.skills,
          research,
        });
      },
    );
    runner.launch(task.id);
    return task;
  });
  // Saved without starting: no engine, and for a quick edit no folder or copies yet. They're made when it starts.
  handle(IPC.tasksSaveForLater, (_e, input: unknown) => runner.create(newTask(input)));
  handle(IPC.tasksStartSaved, (_e, id: unknown, pick: unknown) =>
    runner.startSaved(
      text(id, "id", 100),
      (task) => workFiles(task.projectId, task.workdir, task.attachments),
      pickInput({ pick }) ?? pickIn(store.getTask(text(id, "id", 100))?.projectId ?? null),
      async (task) => placeSkills(task.brief, await skillsNow(), task.projectId),
    ),
  );
  handle(IPC.modelsChoices, () => runner.choices());
  // An edit to a task saved for later is placed as a new one is, so a change of project moves it to that folder. A
  // quick edit's files are still copied only when it starts.
  handle(IPC.tasksUpdateDraft, (_e, id: unknown, input: unknown) =>
    runner.updateDraft(text(id, "id", 100), newTask(input)),
  );
  handle(IPC.tasksMarkReviewed, (_e, id: unknown) => runner.markReviewed(text(id, "id", 100)));
  handle(IPC.tasksMarkUnreviewed, (_e, id: unknown) => runner.markUnreviewed(text(id, "id", 100)));

  // Files attached after the first message: a quick edit works on copies, as it does with the first ones. If the task
  // then refuses the message, for example because it's working, the copies go again.
  const withAttached = async <T>(
    taskId: string,
    given: unknown,
    use: (files: string[], change: RunsOn | null, given: string[]) => T,
    settled = runner.modelSettled(taskId),
  ): Promise<T> => {
    const files = paths(given, "attachments");
    const change = await settled;
    const task = store.getTask(taskId);
    if (!task) throw new UserError("error.noTask");
    // Its folder is on its way out: a file copied there now would be lost with it.
    if (runner.isMoving(taskId)) throw new UserError("error.moving");
    let copies = task.projectId === null && files.length ? await copyInto(files, task.workdir) : null;
    // Moved into a project while the files were copied: a project's task works on the user's own files.
    if (copies && store.getTask(taskId)?.projectId) {
      await removeCopies(copies);
      copies = null;
    }
    try {
      return use(copies ?? files, change, files);
    } catch (err) {
      if (copies) await removeCopies(copies);
      throw err;
    }
  };
  handle(IPC.tasksAnswer, (_e, id: unknown, answers: unknown, files?: unknown) => {
    if (!Array.isArray(answers) || answers.length > MAX_QUESTIONS) throw new Error("Send one answer per question");
    const taskId = text(id, "id", 100);
    const given = answers.map(answerInput);
    return withAttached(taskId, files, (attached, change) => runner.answer(taskId, given, attached, change));
  });
  handle(IPC.tasksStop, (_e, id: unknown) => runner.stop(text(id, "id", 100)));
  handle(IPC.tasksResume, async (_e, id: unknown) => {
    const taskId = text(id, "id", 100);
    return runner.resume(taskId, await runner.modelSettled(taskId));
  });
  handle(IPC.tasksSummarise, (_e, id: unknown) => runner.summarise(text(id, "id", 100)));
  handle(IPC.tasksRetryShorter, (_e, id: unknown) => runner.retryShorter(text(id, "id", 100)));
  handle(IPC.tasksContinueInNew, (_e, id: unknown) =>
    runner.continueInNew(text(id, "id", 100), (task) => carryFiles(task, join(folders().quick, randomUUID()))),
  );
  handle(IPC.tasksCloseSummaryHint, (_e, id: unknown) => runner.closeSummaryHint(text(id, "id", 100)));
  handle(IPC.tasksDecide, (_e, id: unknown, decision: unknown) => {
    if (!DECISIONS.includes(decision as Decision)) throw new Error(`decision must be one of ${DECISIONS.join(", ")}`);
    return runner.decide(text(id, "id", 100), decision as Decision);
  });
  handle(IPC.tasksFollowUp, async (_e, id: unknown, message: unknown, files?: unknown, asResearch?: unknown) => {
    const taskId = text(id, "id", 100);
    const body = text(message, "message", BRIEF_MAX).trim();
    if (!body && !paths(files, "attachments").length) throw new UserError("error.changeFirst");
    // Asked before the skills are read: a model chosen meanwhile counts from the next message.
    const settled = runner.modelSettled(taskId);
    const listed = await skillsNow();
    const send = (attached: string[], change: RunsOn | null, given: string[]) => {
      // The folder as it is now: the task may have moved into a project while its files were copied.
      const now = store.getTask(taskId);
      const sent = placeSkills(now ? chipsSinceMove(now, body) : body, listed, now?.projectId ?? null);
      const placed = placeMentions(sent.text, now?.workdir ?? "", wentTo(given, attached));
      const task = runner.followUp(taskId, placed, attached, asResearch === true, sent.skills);
      runner.launch(taskId, withFiles(placed, attached), change);
      return task;
    };
    return withAttached(taskId, files, send, settled);
  });

  handle(IPC.researchSavePlan, (_e, id: unknown, plan: unknown) =>
    research.savePlan(text(id, "id", 100), planInput(plan)),
  );
  handle(IPC.researchStart, (_e, id: unknown, plan: unknown) => research.start(text(id, "id", 100), planInput(plan)));
  handle(IPC.researchAct, (_e, id: unknown, action: unknown) =>
    research.act(text(id, "id", 100), action as ResearchAction),
  );
  handle(IPC.researchUse, (_e, id: unknown) => research.use(text(id, "id", 100)));

  handle(IPC.tasksSaveCopy, async (_e, id: unknown): Promise<SaveResult | null> => {
    const task = store.getTask(text(id, "id", 100));
    if (!task) throw new UserError("error.noTask");
    if (runner.isRunning(task.id)) throw new UserError("error.waitToSave");
    if (runner.isMoving(task.id)) throw new UserError("error.moving");
    const sources = await savablePaths(task);
    if (sources.length === 0) throw new UserError("error.noFilesYet");
    return saveCopiesOf(sources);
  });

  /**
   * Asks for a folder and copies the files there, as Save a copy does for a task and for a skill's trial. `check` throws
   * for a folder the files can't be saved in.
   */
  const saveCopiesOf = async (
    sources: string[],
    check: (folder: string) => Promise<void> = async () => {},
  ): Promise<SaveResult | null> => {
    // It opens where the user last saved a copy, even after a restart, as the file picker does.
    const picked = await openDialog({
      title: t("save.pick"),
      buttonLabel: t("save.here"),
      properties: ["openDirectory", "createDirectory"],
      defaultPath: store.value("saveFolder") ?? undefined,
    });
    const folder = picked.canceled ? undefined : picked.filePaths[0];
    if (!folder) return null;
    await check(folder);
    store.saveValue("saveFolder", folder);
    const clash = async (name: string): Promise<Conflict> => {
      const answer = await ask({
        message: t("save.exists", { name }),
        detail: t("save.existsDetail"),
        yes: t("save.replace"),
        danger: true,
        alt: t("save.keepBoth"),
      });
      return answer === "alt" ? "keep-both" : answer === "yes" ? "replace" : "cancel";
    };
    const { saved } = await saveCopies(sources, folder, clash, (path) => shell.trashItem(path));
    return { folder, saved };
  };

  const taskOf = (id: unknown) => {
    const task = store.getTask(text(id, "id", 100));
    if (!task) throw new UserError("error.noTask");
    return task;
  };
  // A native menu, as Finder's and Mail's are. It only says what was picked; the window carries it out.
  const popup = <A>(items: MenuItem<A>[]) =>
    new Promise<A | null>((resolve) => {
      let picked = false;
      const template = (list: MenuItem<A>[]): MenuItemConstructorOptions[] =>
        list.map((item) => {
          if (item === "separator") return { type: "separator" };
          // Electron takes "&" in a label for the mark of its shortcut letter, and a project's name can have one.
          const label = item.label.replaceAll("&", "&&");
          if ("submenu" in item) return { label, enabled: item.enabled, submenu: template(item.submenu) };
          const click = () => {
            picked = true;
            resolve(item.action);
          };
          return { label, enabled: item.enabled, click };
        });
      const menu = Menu.buildFromTemplate(template(items));
      // The menu closes before its click arrives on some systems, so a close with no pick waits a moment.
      const closed = () => setTimeout(() => picked || resolve(null), 100);
      const win = window();
      menu.popup(win ? { window: win, callback: closed } : { callback: closed });
    });
  const skillMenu = () =>
    popup<SkillMenuAction>([
      { label: t("menu.rename"), action: "rename" },
      { label: t("menu.reveal"), action: "reveal" },
      { label: t("menu.exportZip"), action: "export" },
      "separator",
      { label: t("menu.delete"), action: "delete" },
    ]);
  handle(IPC.tasksMenu, (_e, id: unknown) => {
    const task = taskOf(id);
    const log = store.getSettings().debug && debug.hasTask(task.id);
    const skill = sectionOn(store.getSettings(), "skills") ? skillFrom(task) : "none";
    return popup(taskMenuItems(task, !runner.isRunning(task.id), t, log, store.listProjects(), skill));
  });
  handle(IPC.tasksRename, (_e, id: unknown, title: unknown) =>
    runner.rename(text(id, "id", 100), text(title, "title", 200)),
  );
  handle(IPC.tasksSetModel, (_e, id: unknown, pick: unknown) => {
    const chosen = pickInput({ pick });
    if (!chosen) throw new Error("pick must be one of the three choices or a model");
    return runner.setModel(text(id, "id", 100), chosen);
  });
  handle(IPC.tasksReportCard, (_e, id: unknown) => reports.card(id));
  handle(IPC.tasksReportResult, (_e, id: unknown, input: unknown) => reports.report(id, input));
  handle(IPC.tasksMovePlan, (_e, id: unknown, projectId: unknown) => {
    const { task, project } = runner.movable(text(id, "id", 100), text(projectId, "projectId", 100));
    return moves.plan(task, project);
  });
  handle(IPC.tasksMove, (_e, id: unknown, projectId: unknown) =>
    runner.moveToProject(text(id, "id", 100), text(projectId, "projectId", 100), (task, project) =>
      moves.copy(task, project),
    ),
  );
  handle(IPC.tasksReveal, async (_e, id: unknown) => {
    const error = await shell.openPath(taskOf(id).workdir);
    if (error) throw new Error(error);
  });
  // The window asks the user before it calls remove.
  handle(IPC.tasksRemove, async (_e, id: unknown) => {
    const taskId = taskOf(id).id;
    runner.remove(taskId);
    // Its log goes with it, whether debug is on or not. The task is gone either way, so a log that stays is reported.
    await debug.removeTask(taskId).catch((err: unknown) => console.error(`Couldn't delete the log of ${taskId}`, err));
  });

  const projectOf = (id: unknown) => {
    const project = store.getProject(text(id, "id", 100));
    if (!project) throw new UserError("error.noProject");
    return project;
  };
  handle(IPC.projectsMenu, (_e, id: unknown) => {
    projectOf(id);
    return popup<ProjectMenuAction>([
      { label: t("menu.rename"), action: "rename" },
      { label: t("menu.editDescription"), action: "describe" },
      { label: t("menu.editInstructions"), action: "instructions" },
      { label: t("menu.reveal"), action: "reveal" },
      "separator",
      { label: t("menu.resetProject"), action: "reset" },
      { label: t("menu.removeProject"), action: "remove" },
    ]);
  });
  // The window asks the user, with the project's name typed in, before it calls these.
  handle(IPC.resetProject, (_e, id: unknown) => reset.project(projectOf(id).id));
  handle(IPC.resetApp, () => reset.app());
  handle(IPC.projectsUpdate, async (_e, id: unknown, patch: unknown) => {
    if (typeof patch !== "object" || patch === null || Array.isArray(patch)) throw new Error("patch must be an object");
    const input = patch as Record<string, unknown>;
    // A new folder only for a project whose folder is gone (see movedFolder). The project is read again after the
    // check, so a rename saved meanwhile stays.
    const folder = Object.hasOwn(input, "folder") ? await movedFolder(projectOf(id), input.folder) : undefined;
    const project = projectOf(id);
    const next = { ...project };
    for (const key of Object.keys(input)) {
      if (key === "name") {
        next.name = text(input.name, "name", 200).trim();
        if (!next.name) throw new UserError("error.projectName");
      } else if (key === "description")
        next.description = oneLine(text(input.description, "description", DESCRIPTION_MAX));
      else if (key === "instructions") next.instructions = text(input.instructions, "instructions");
      else if (key === "folder" && folder !== undefined) next.folder = folder;
      else if (key === "modelPick") {
        const pick = projectPickInput(input.modelPick);
        if (pick) next.modelPick = pick;
        else delete next.modelPick;
      } else throw new Error(`Unknown project field: ${key}`);
    }
    store.saveProject(next);
    if (Object.hasOwn(input, "modelPick")) debug.app("info", "Project AI changed", next.modelPick ?? "app");
    // Tasks saved for later haven't run, so they go where the project is now. The ones that ran keep their folder.
    if (next.folder !== project.folder) runner.moveDrafts(project.id, project.folder, next.folder);
    return next;
  });
  // For the project's page, which offers to choose the folder again while it's gone. By id, so the window can't ask
  // about any other path.
  handle(IPC.projectsFolderThere, (_e, id: unknown) => folderThere(projectOf(id).folder));
  handle(IPC.projectsReveal, async (_e, id: unknown) => {
    const error = await shell.openPath(projectOf(id).folder);
    if (error) throw new Error(error);
  });
  handle(IPC.projectsRemovalText, (_e, id: unknown) => {
    const project = projectOf(id);
    const lang = store.getSettings().language ?? languageFrom(app.getLocale());
    return removalText(lang, project.name, store.projectUsage(project.id));
  });
  // The window asks the user, with the text above, before it calls remove.
  handle(IPC.projectsRemove, async (_e, id: unknown) => {
    const project = projectOf(id);
    // Working tasks end first: a run still ending would save its task back after the project is gone. Only the
    // app's records go. The folder is never touched.
    await runner.stopProject(project.id);
    const taskIds = store.listProjectTasks(project.id).map((task) => task.id);
    try {
      jobs.removeProject(project.id);
    } catch (err) {
      runner.projectStays(project.id);
      throw err;
    }
    // The tasks' logs go with the tasks.
    for (const taskId of taskIds)
      await debug
        .removeTask(taskId)
        .catch((err: unknown) => console.error(`Couldn't delete the log of ${taskId}`, err));
  });

  // The debug logs. They are read only from this computer's own window, and copying puts them on its clipboard.
  handle(IPC.debugTaskLog, (_e, id: unknown) => debug.readTask(taskOf(id).id));
  handle(IPC.debugRevealTaskLog, (_e, id: unknown) => {
    const taskId = taskOf(id).id;
    if (!debug.hasTask(taskId)) throw new UserError("error.noLog");
    shell.showItemInFolder(debug.taskFile(taskId));
  });
  handle(IPC.debugCopyTaskLog, async (_e, id: unknown) => {
    const log = await debug.taskText(taskOf(id).id);
    if (log === null) throw new UserError("error.noLog");
    clipboard.writeText(log);
  });
  // The notices file the build writes, next to the app's other resources (documents.ts finds bin the same way).
  handle(IPC.licensesOpen, async () => {
    const file = app.isPackaged
      ? join(process.resourcesPath, LICENSES_FILE)
      : join(app.getAppPath(), LICENSES_DIR, LICENSES_FILE);
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  });
  // The newest events that fit in a report's link: GitHub refuses links much longer than 8,000 characters.
  handle(IPC.debugEvents, () => events.tail(EVENTS_IN_REPORT));
  handle(IPC.debugRevealAppLog, async () => shell.showItemInFolder(await debug.touchApp()));
  handle(IPC.debugExportLogs, async () => {
    const settings = store.getSettings();
    // The same checks Settings runs when it opens, with a limit so a stuck CLI can't hold the export.
    const [codex, claude] = await Promise.all([
      within(5000, accounts.codex.status()),
      within(5000, accounts.claude.status()),
    ]);
    const win = window();
    const [width, height] = win && !win.isDestroyed() ? win.getSize() : [];
    const info = buildInfo({
      version: __APP_VERSION__,
      build: __APP_BUILD__,
      os: { platform: process.platform, release: release(), arch: process.arch },
      electron: process.versions.electron ?? "",
      chrome: process.versions.chrome ?? "",
      window: width && height ? { width, height } : null,
      systemLanguage: app.getLocale(),
      settings,
      projects: store.listProjects(),
      accounts: { codex, claude },
      key: keys.info(),
      at: new Date().toISOString(),
    });
    // Built before the dialog, so a log that can't be read fails before the user picks a place.
    const { files, leftOut } = await debug.snapshot();
    const data = await logsZip(files, { ...info, taskLogsLeftOut: leftOut });
    await saveZip(t("settings.exportLogs"), logsZipName(__APP_VERSION__, new Date()), data);
  });
  // A screen the window opened, for the app log while debug is on. Only a name and ids, never a title or a file.
  ipc.on(IPC.debugScreen, (_e, route: unknown) => {
    if (typeof route !== "object" || route === null) return;
    const detail: Record<string, string> = {};
    for (const [key, value] of Object.entries(route))
      if (["name", "id", "section", "page"].includes(key) && typeof value === "string" && value.length <= 100)
        detail[key] = value;
    debug.app("info", "Screen opened", detail);
  });

  // Skills. Ids are folder names, which SkillFolder checks; the text fields have the format's limits.
  const skillId = (id: unknown) => text(id, "id", 200);
  /** The projects a skill is kept in: at least one, each still there. */
  const projectsOf = (ids: unknown) => {
    if (!Array.isArray(ids) || ids.length === 0) throw new Error("A skill is kept in at least one project");
    return ids.map((id) => projectOf(id).id);
  };
  /** A skill's fields within the editor's limits. `base` is the saved skill, whose own longer text may stay. */
  const draft = (value: unknown, base?: SkillDraft | null) => {
    const d = (value ?? {}) as Record<string, unknown>;
    const title = text(d.title, "title", 200).trim();
    if (!title) throw new UserError("error.skillName");
    const long = Math.max(1024, base?.description.length ?? 0);
    // A long skill still has room for the new lines.
    const steps = Math.max(BRIEF_MAX, base ? base.steps.length + BRIEF_MAX : 0);
    return { title, description: text(d.description, "description", long), steps: text(d.steps, "steps", steps) };
  };
  handle(IPC.jobsList, () => jobs.list());
  handle(IPC.jobsCreate, (_e, draft: unknown) => jobs.create(jobDraft(draft)));
  handle(IPC.jobsUpdate, (_e, id: unknown, draft: unknown) => jobs.update(text(id, "id", 100), jobDraft(draft)));
  handle(IPC.jobsSetOn, (_e, id: unknown, on: unknown) => {
    if (typeof on !== "boolean") throw new Error("on must be true or false");
    return jobs.setOn(text(id, "id", 100), on);
  });
  handle(IPC.jobsSkipOnce, (_e, id: unknown) => jobs.skipOnce(text(id, "id", 100)));
  handle(IPC.jobsRemove, (_e, id: unknown) => jobs.remove(text(id, "id", 100)));
  handle(IPC.jobsRunNow, (_e, id: unknown) => jobs.runNow(text(id, "id", 100)));

  handle(IPC.skillsList, async () =>
    livePlaces(
      [...(await skills.list()), ...(await skills.builtIns(guideInLanguage))],
      new Set(store.listProjects().map((p) => p.id)),
    ),
  );
  handle(IPC.skillsCreate, (_e, title: unknown, more: unknown) => {
    const { only, files, task, ...rest } = (more ?? {}) as Record<string, unknown>;
    const { title: name, description, steps } = draft({ description: "", steps: "", ...rest, title });
    return skills.create(name, description, steps, {
      only: only == null ? [] : projectsOf(only),
      files: paths(files, "files", SKILL_FILES_MAX),
      ...(task == null ? {} : { task: text(task, "task", 100) }),
    });
  });
  // What the user hasn't saved in Skills, kept while the app runs so closing the window doesn't lose it. It's the window's
  // own text, never read here, and quitting drops it.
  const UNSAVED_MAX = 10_000_000;
  let unsaved: string | null = null;
  handle(IPC.skillsUnsaved, () => unsaved);
  handle(IPC.skillsKeepUnsaved, (_e, value: unknown) => {
    unsaved = value == null ? null : text(value, "value", UNSAVED_MAX);
  });
  handle(IPC.skillsSetOn, (_e, id: unknown, projectId: unknown, on: unknown) => {
    if (typeof on !== "boolean") throw new Error("on must be true or false");
    const projects = new Set(store.listProjects().map((p) => p.id));
    return skills.setOn(skillId(id), projectOf(projectId).id, on, projects);
  });
  handle(IPC.skillsKeepIn, (_e, id: unknown, projectIds: unknown) =>
    skills.keepIn(skillId(id), projectIds == null ? null : projectsOf(projectIds)),
  );
  /** A skill's text as it is, which may be longer than the editor takes when the skill was made elsewhere. */
  const asItIs = (value: unknown): SkillDraft => {
    const d = (value ?? {}) as Record<string, unknown>;
    const field = (name: "title" | "description" | "steps") => text(d[name], name, SKILL_TEXT_MAX);
    return { title: field("title"), description: field("description"), steps: field("steps") };
  };
  handle(IPC.skillsSave, (_e, id: unknown, value: unknown, note: unknown, update: unknown) => {
    const from = update as { task?: unknown; base?: unknown } | null | undefined;
    const base = from == null ? null : asItIs(from.base);
    return skills.save(
      skillId(id),
      // The AI's changes to a skill made elsewhere can be saved as long as they leave its longer text as it was.
      draft(value, base),
      note == null ? "" : text(note, "note", 200),
      from == null || !base ? undefined : { task: text(from.task, "task", 100), base },
    );
  });
  handle(IPC.skillsDuplicate, (_e, id: unknown) =>
    skills.duplicate(skillId(id), (title) => t("skills.copyOf", { title }), guideInLanguage),
  );
  handle(IPC.skillsImport, async (_e, dropped: unknown) => {
    if (dropped != null) {
      const path = text(dropped, "path", 4096);
      if (!isAbsolute(path)) throw new UserError("error.dropSkill");
      return skills.import(path);
    }
    // Windows and Linux can't pick a folder or a file in one dialog, so a menu asks which first, on every system alike.
    const from = await new Promise<"folder" | "zip" | null>((resolve) => {
      let picked = false;
      const pick = (kind: "folder" | "zip") => () => {
        picked = true;
        resolve(kind);
      };
      const menu = Menu.buildFromTemplate([
        { label: t("skills.importFolder"), click: pick("folder") },
        { label: t("skills.importZip"), click: pick("zip") },
      ]);
      const closed = () => setTimeout(() => picked || resolve(null), 100);
      const win = window();
      menu.popup(win ? { window: win, callback: closed } : { callback: closed });
    });
    if (!from) return null;
    const result = await openDialog(
      from === "folder"
        ? { title: t("skills.importFolder"), properties: ["openDirectory"] }
        : { title: t("skills.importZip"), properties: ["openFile"], filters: [{ name: "Zip", extensions: ["zip"] }] },
    );
    const picked = result.canceled ? undefined : result.filePaths[0];
    return picked ? skills.import(picked) : null;
  });
  handle(IPC.skillsHistory, (_e, id: unknown) => skills.history(skillId(id)));
  handle(IPC.skillsRestore, (_e, id: unknown, n: unknown) => {
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1) throw new UserError("error.versionGone");
    return skills.restore(skillId(id), n);
  });
  handle(IPC.skillsAddFiles, async (_e, id: unknown) => {
    const result = await openDialog({ title: t("skills.addFiles"), properties: ["openFile", "multiSelections"] });
    const skill = skillId(id);
    return skills.addFiles(skill, result.canceled ? [] : result.filePaths);
  });
  handle(IPC.skillsReveal, async (_e, id: unknown) => {
    const error = await shell.openPath(await skills.folderOf(skillId(id)));
    if (error) throw new Error(error);
  });
  handle(IPC.skillsRemove, (_e, id: unknown) => skills.remove(skillId(id)));
  // Asks where to save, writes the zip beside it first and moves it over, and shows it in its folder.
  const saveZip = async (title: string, name: string, data: Buffer) => {
    const options = { title, defaultPath: join(app.getPath("downloads"), name) };
    const win = window();
    const { canceled, filePath } = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (canceled || !filePath) return;
    // Written beside it first and then moved over it, so a write that fails leaves a zip that was there untouched.
    const part = `${filePath}.${randomUUID()}.part`;
    try {
      // Owner-only, as the logs themselves are: the zip can hold what the user's tasks worked on.
      await writeFile(part, data, { mode: 0o600 });
      await rename(part, filePath);
    } catch (err) {
      await rm(part, { force: true });
      throw err;
    }
    shell.showItemInFolder(filePath);
  };
  handle(IPC.skillsExport, async (_e, id: unknown) => {
    // Built before the dialog, so a skill that is gone or too big fails before the user picks a place.
    const { name, data } = await skills.zip(skillId(id));
    await saveZip(t("menu.exportZip"), `${name}.zip`, data);
  });
  handle(IPC.skillsMenu, (_e, id: unknown) => {
    skillId(id);
    return skillMenu();
  });
  const progressTo = (sender: WebContents, id: string) => (progress: WritingProgress) => {
    if (!sender.isDestroyed()) sender.send(IPC.skillsWriting, id, progress);
  };
  // A skill written by the AI goes to the window that asked, field by field, and is never saved here.
  handle(IPC.skillsWrite, (e, runId: unknown, description: unknown, pick: unknown) => {
    const id = text(runId, "runId", 100);
    const words = text(description, "description", DESCRIBE_MAX).trim();
    if (!words) throw new UserError("error.describeFirst");
    return writer.write(id, words, pickInput({ pick }), progressTo(e.sender, id), e.sender);
  });
  // A skill from a finished task (#165). The AI gets a copy of what the store has: the task isn't touched, and a delete
  // meanwhile takes nothing from the writing.
  handle(IPC.skillsWriteFromTask, async (e, runId: unknown, taskId: unknown, keep: unknown) => {
    const id = text(runId, "runId", 100);
    const words = text(keep, "keep", KEEP_MAX).trim();
    const task = store.getTask(text(taskId, "taskId", 100));
    if (!task) throw new UserError("error.taskGoneForSkill");
    if (skillFrom(task) !== "ready") throw new UserError("error.taskNotReady");
    const written = await writer.fromTask(
      id,
      {
        task,
        keep: words,
        // The ones on in the task's project: an update to a skill no such task reads would do nothing.
        skills: async () =>
          livePlaces(await skills.list(), new Set(store.listProjects().map((p) => p.id))).filter((s) =>
            skillOn(s, task.projectId),
          ),
      },
      progressTo(e.sender, id),
      e.sender,
    );
    return written && { ...written, files: (await filesGiven(task)).slice(0, TRIAL_FILES_MAX) };
  });
  handle(IPC.skillsWriteUpdate, (e, runId: unknown, input: unknown) => {
    const id = text(runId, "runId", 100);
    const i = (input ?? {}) as Record<string, unknown>;
    const ids = (Array.isArray(i.ids) ? i.ids : []).slice(0, SOURCES_MAX).map((m) => text(m, "id", 20));
    const skill = asItIs(i.skill);
    const from = asItIs(i.draft);
    // The task may be gone: the draft has all the AI needs.
    const task = store.getTask(text(i.taskId, "taskId", 100)) ?? null;
    return writer.update(id, { task, skill, draft: from, ids }, progressTo(e.sender, id), e.sender);
  });
  handle(IPC.skillsStopWriting, (_e, runId: unknown) => writer.stop(text(runId, "runId", 100)));
  // A trial of a skill's draft (#162) runs on copies in a folder of its own, and is never saved as a task.
  handle(IPC.trialsStart, (_e, input: unknown) => {
    const i = (input ?? {}) as Record<string, unknown>;
    const pick = pickInput(i);
    return trials.start({
      skillId: i.skillId == null ? null : skillId(i.skillId),
      skillFiles: paths(i.skillFiles, "skillFiles", SKILL_FILES_MAX),
      draft: draft(i.draft),
      files: paths(i.files, "files", TRIAL_FILES_MAX),
      ask: text(i.ask, "ask", TRIAL_ASK_MAX),
      ...(pick ? { pick } : {}),
    });
  });
  handle(IPC.trialsStop, (_e, id: unknown) => trials.stop(text(id, "id", 100)));
  handle(IPC.trialsDiscard, (_e, id: unknown) => trials.discard(text(id, "id", 100)));
  handle(IPC.trialsOpen, async (_e, id: unknown, path: unknown) => {
    const file = await trials.file(text(id, "id", 100), absolutePath(path, "path"));
    if (await runsWhenOpened(file)) return shell.showItemInFolder(file);
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  });
  handle(
    IPC.trialsSaveCopy,
    async (_e, id: unknown): Promise<SaveResult | null> =>
      saveCopiesOf(await trials.made(text(id, "id", 100)), (folder) => trials.checkSaveFolder(folder)),
  );

  // The picker opens where the user last picked files from, even after a restart.
  handle(IPC.filesPick, async () => {
    const result = await openDialog({
      title: t("attach.pick"),
      properties: ["openFile", "multiSelections"],
      defaultPath: store.value("attachFolder") ?? undefined,
    });
    const first = result.filePaths[0];
    if (result.canceled || !first) return [];
    store.saveValue("attachFolder", dirname(first));
    return result.filePaths;
  });
  // Pasted files without a place on disk, such as a screenshot, are kept with the app's data, so a task that comes
  // back to them later still finds them.
  // shortcut: they stay until the user removes the app's data; clean them up with their tasks if they pile up.
  handle(IPC.filesTake, (_e, items: unknown) => takeDropped(droppedInput(items), join(folders().pasted, randomUUID())));

  // Only the folder of a project or a task in the store: the window never names a path.
  handle(IPC.filesInFolder, async (_e, of: unknown) => {
    const { project, task } = (typeof of === "object" && of !== null ? of : {}) as {
      project?: unknown;
      task?: unknown;
    };
    const folder = task === undefined ? projectOf(project).folder : taskOf(task).workdir;
    return { folder, ...(await filesIn(folder)) };
  });

  const fileOf = async (taskId: unknown, path: unknown, limitSize = true) => {
    const task = store.getTask(text(taskId, "taskId", 100));
    if (!task) throw new UserError("error.noTask");
    return readablePath(task, absolutePath(path, "path"), limitSize);
  };
  // A file the task listed may be missing for a moment while the agent rewrites it, or for good if the user moved
  // it. That's null, which the preview explains, rather than an error.
  handle(IPC.filesRead, async (_e, taskId: unknown, path: unknown) => {
    try {
      const real = await fileOf(taskId, path);
      return { ...describe(real), bytes: new Uint8Array(await readFile(real)) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  });
  // A file that would run when opened, such as a script the AI wrote, is shown in its folder instead.
  handle(IPC.filesOpen, async (_e, taskId: unknown, path: unknown) => {
    const file = await fileOf(taskId, path, false);
    if (await runsWhenOpened(file)) return shell.showItemInFolder(file);
    const error = await shell.openPath(file);
    if (error) throw new Error(error);
  });
  handle(IPC.filesReveal, async (_e, taskId: unknown, path: unknown) =>
    shell.showItemInFolder(await fileOf(taskId, path, false)),
  );
  handle(IPC.filesRestore, (_e, taskId: unknown, path: unknown) =>
    runner.restore(text(taskId, "taskId", 100), absolutePath(path, "path")),
  );
  handle(IPC.filesFolderPlan, (_e, taskId: unknown) => runner.folderPlan(text(taskId, "taskId", 100)));
  handle(IPC.filesRestoreFolder, (_e, taskId: unknown) => runner.restoreFolder(text(taskId, "taskId", 100)));
  handle(IPC.filesUndoFolder, (_e, taskId: unknown) => runner.undoFolder(text(taskId, "taskId", 100)));
  handle(IPC.filesVersions, () => versions.space());
  handle(IPC.filesFreeVersions, () => versions.free());
}
