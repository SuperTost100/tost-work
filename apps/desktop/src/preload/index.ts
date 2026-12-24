/// <reference lib="dom" />
import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { JobChange, MenuAction, SignInEvent, UpdateState, WindowQuestion } from "../shared/api";
import { IPC, OTHER_PROFILE, type TostWorkApi } from "../shared/api";
import { type AgentProvider, ATTACH_MAX, PASTED_MAX_BYTES, type Settings, type Task } from "../shared/model";
import { claudeUnconfined } from "../shared/sandbox";
import type { Trial, WritingProgress } from "../shared/skillAi";

// In full screen macOS hides the traffic lights, so the page drops the space it keeps for them.
ipcRenderer.on(IPC.fullScreen, (_: unknown, on: boolean) => {
  document.documentElement.toggleAttribute("data-full-screen", on === true);
});

// The main process counts a question as delivered once it's sent or taken, so each one goes to the newest listener
// when it arrives, whichever subscription asked for it (React mounts twice in development), and waits here for the
// next listener when there's none.
const questionListeners: ((question: WindowQuestion) => void)[] = [];
const unclaimed: WindowQuestion[] = [];
let questionsHeard = false;
function deliverQuestion(question: WindowQuestion): void {
  const listener = questionListeners.at(-1);
  if (listener) listener(question);
  else unclaimed.push(question);
}

const api: TostWorkApi = {
  platform: process.platform as TostWorkApi["platform"],
  loginItem: !process.argv.includes(OTHER_PROFILE),
  claudeUnconfined: claudeUnconfined(process.platform),
  versions: { app: __APP_VERSION__, electron: process.versions.electron ?? "" },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch),
    onChange: (listener) => {
      const handler = (_: unknown, settings: Settings) => listener(settings);
      ipcRenderer.on(IPC.settingsChanged, handler);
      return () => ipcRenderer.removeListener(IPC.settingsChanged, handler);
    },
  },
  onMenu: (listener) => {
    // An action the panel asked for while this window was still loading waits in the main process, as a task does.
    let listening = true;
    const handler = (_: unknown, action: MenuAction) => listener(action);
    ipcRenderer.on(IPC.menuAction, handler);
    void ipcRenderer.invoke(IPC.takePendingMenu).then((action: unknown) => {
      if (typeof action === "string" && listening) listener(action as MenuAction);
    });
    return () => {
      listening = false;
      ipcRenderer.removeListener(IPC.menuAction, handler);
    };
  },
  onQuestion: (listener) => {
    questionListeners.push(listener);
    if (!questionsHeard) {
      questionsHeard = true;
      ipcRenderer.on(IPC.question, (_: unknown, question: WindowQuestion) => deliverQuestion(question));
    }
    for (const question of unclaimed.splice(0)) listener(question);
    // Questions asked while the page was still loading wait in the main process until it asks for them.
    void ipcRenderer.invoke(IPC.takeQuestions).then((waiting: unknown) => {
      if (Array.isArray(waiting)) for (const question of waiting) deliverQuestion(question as WindowQuestion);
    });
    return () => {
      questionListeners.splice(questionListeners.indexOf(listener), 1);
    };
  },
  answerQuestion: (id, answer) => ipcRenderer.send(IPC.answerQuestion, id, answer),
  panel: {
    open: (target) => ipcRenderer.send(IPC.panelOpen, target),
    quit: () => ipcRenderer.send(IPC.panelQuit),
    fit: (height) => ipcRenderer.send(IPC.panelFit, height),
  },
  menuState: (state) => ipcRenderer.send(IPC.menuState, state),
  onOpenTask: (listener) => {
    // A click that came while the window was still loading waits in the main process. It's older than any click
    // that arrives here, so a newer one wins, and nothing is delivered after unsubscribing.
    let newer = false;
    let listening = true;
    const handler = (_: unknown, taskId: unknown) => {
      if (typeof taskId !== "string") return;
      newer = true;
      listener(taskId);
    };
    ipcRenderer.on(IPC.openTask, handler);
    void ipcRenderer.invoke(IPC.takePendingTask).then((taskId: unknown) => {
      if (typeof taskId === "string" && !newer && listening) listener(taskId);
    });
    return () => {
      listening = false;
      ipcRenderer.removeListener(IPC.openTask, handler);
    };
  },
  sandbox: {
    check: (provider) => ipcRenderer.invoke(IPC.sandboxCheck, provider ?? null),
  },
  account: {
    status: (provider) => ipcRenderer.invoke(IPC.accountStatus, provider),
    signIn: (provider) => ipcRenderer.invoke(IPC.accountSignIn, provider),
    sendCode: (provider, code) => ipcRenderer.invoke(IPC.accountSendCode, provider, code),
    cancel: (provider) => ipcRenderer.invoke(IPC.accountCancel, provider),
    signOut: (provider) => ipcRenderer.invoke(IPC.accountSignOut, provider),
    install: (provider) => ipcRenderer.invoke(IPC.accountInstall, provider),
    update: (provider) => ipcRenderer.invoke(IPC.accountUpdate, provider),
    inUse: () => ipcRenderer.invoke(IPC.accountInUse),
    onInUse: (listener) => {
      const handler = (_: unknown, providers: AgentProvider[]) => listener(providers);
      ipcRenderer.on(IPC.accountInUseChanged, handler);
      return () => ipcRenderer.removeListener(IPC.accountInUseChanged, handler);
    },
    onSignIn: (listener) => {
      const handler = (_: unknown, provider: AgentProvider, event: SignInEvent) => listener(provider, event);
      ipcRenderer.on(IPC.accountSignInEvent, handler);
      return () => ipcRenderer.removeListener(IPC.accountSignInEvent, handler);
    },
  },
  models: {
    choices: () => ipcRenderer.invoke(IPC.modelsChoices),
  },
  key: {
    info: () => ipcRenderer.invoke(IPC.keyInfo),
    save: (key) => ipcRenderer.invoke(IPC.keySave, key),
    remove: () => ipcRenderer.invoke(IPC.keyRemove),
  },
  projects: {
    list: () => ipcRenderer.invoke(IPC.projectsList),
    create: (input) => ipcRenderer.invoke(IPC.projectsCreate, input),
    overviews: () => ipcRenderer.invoke(IPC.projectsOverviews),
    pickFolder: (defaultPath) => ipcRenderer.invoke(IPC.projectsPickFolder, defaultPath),
    menu: (id) => ipcRenderer.invoke(IPC.projectsMenu, id),
    update: (id, patch) => ipcRenderer.invoke(IPC.projectsUpdate, id, patch),
    folderThere: (id) => ipcRenderer.invoke(IPC.projectsFolderThere, id),
    reveal: (id) => ipcRenderer.invoke(IPC.projectsReveal, id),
    removalText: (id) => ipcRenderer.invoke(IPC.projectsRemovalText, id),
    remove: (id) => ipcRenderer.invoke(IPC.projectsRemove, id),
  },
  tasks: {
    list: () => ipcRenderer.invoke(IPC.tasksList),
    listActive: () => ipcRenderer.invoke(IPC.tasksListActive),
    listForProject: (projectId) => ipcRenderer.invoke(IPC.tasksListForProject, projectId),
    listAll: () => ipcRenderer.invoke(IPC.tasksListAll),
    search: (query) => ipcRenderer.invoke(IPC.tasksSearch, query),
    get: (id) => ipcRenderer.invoke(IPC.tasksGet, id),
    start: (input) => ipcRenderer.invoke(IPC.tasksStart, input),
    saveForLater: (input) => ipcRenderer.invoke(IPC.tasksSaveForLater, input),
    startSaved: (id, pick) => ipcRenderer.invoke(IPC.tasksStartSaved, id, pick),
    updateDraft: (id, input) => ipcRenderer.invoke(IPC.tasksUpdateDraft, id, input),
    markReviewed: (id) => ipcRenderer.invoke(IPC.tasksMarkReviewed, id),
    markUnreviewed: (id) => ipcRenderer.invoke(IPC.tasksMarkUnreviewed, id),
    answer: (id, answers, attachments) => ipcRenderer.invoke(IPC.tasksAnswer, id, answers, attachments),
    stop: (id) => ipcRenderer.invoke(IPC.tasksStop, id),
    resume: (id) => ipcRenderer.invoke(IPC.tasksResume, id),
    summarise: (id) => ipcRenderer.invoke(IPC.tasksSummarise, id),
    retryShorter: (id) => ipcRenderer.invoke(IPC.tasksRetryShorter, id),
    continueInNew: (id) => ipcRenderer.invoke(IPC.tasksContinueInNew, id),
    closeSummaryHint: (id) => ipcRenderer.invoke(IPC.tasksCloseSummaryHint, id),
    decide: (id, decision) => ipcRenderer.invoke(IPC.tasksDecide, id, decision),
    followUp: (id, text, attachments, research) =>
      ipcRenderer.invoke(IPC.tasksFollowUp, id, text, attachments, research),
    saveCopy: (id) => ipcRenderer.invoke(IPC.tasksSaveCopy, id),
    menu: (id) => ipcRenderer.invoke(IPC.tasksMenu, id),
    rename: (id, title) => ipcRenderer.invoke(IPC.tasksRename, id, title),
    setModel: (id, pick) => ipcRenderer.invoke(IPC.tasksSetModel, id, pick),
    setSkill: (id, skill) => ipcRenderer.invoke(IPC.tasksSetSkill, id, skill),
    movePlan: (id, projectId) => ipcRenderer.invoke(IPC.tasksMovePlan, id, projectId),
    move: (id, projectId) => ipcRenderer.invoke(IPC.tasksMove, id, projectId),
    reveal: (id) => ipcRenderer.invoke(IPC.tasksReveal, id),
    remove: (id) => ipcRenderer.invoke(IPC.tasksRemove, id),
    reportCard: (id) => ipcRenderer.invoke(IPC.tasksReportCard, id),
    reportResult: (id, input) => ipcRenderer.invoke(IPC.tasksReportResult, id, input),
    onChange: (listener) => {
      const handler = (_: unknown, task: Task) => listener(task);
      ipcRenderer.on(IPC.taskChanged, handler);
      return () => ipcRenderer.removeListener(IPC.taskChanged, handler);
    },
    draft: (id) => ipcRenderer.invoke(IPC.tasksDraft, id),
    onText: (listener) => {
      const handler = (_: unknown, taskId: string, text: string, restart?: boolean) =>
        listener(taskId, text, restart === true);
      ipcRenderer.on(IPC.taskText, handler);
      return () => ipcRenderer.removeListener(IPC.taskText, handler);
    },
  },
  research: {
    savePlan: (id, plan) => ipcRenderer.invoke(IPC.researchSavePlan, id, plan),
    start: (id, plan) => ipcRenderer.invoke(IPC.researchStart, id, plan),
    act: (id, action) => ipcRenderer.invoke(IPC.researchAct, id, action),
    use: (id) => ipcRenderer.invoke(IPC.researchUse, id),
  },
  files: {
    pick: () => ipcRenderer.invoke(IPC.filesPick),
    // Only the preload can tell where a dropped file is on disk. A pasted screenshot has no place, so its bytes go,
    // up to the limit for all pastes together. Past it only the size goes, for the main process to refuse, and the
    // bytes are never read.
    take: async (files) => {
      const items = [];
      let left = PASTED_MAX_BYTES;
      for (const file of files.slice(0, ATTACH_MAX)) {
        const path = webUtils.getPathForFile(file);
        if (path) items.push({ path });
        else if (file.size > left) items.push({ name: file.name, size: file.size });
        else {
          left -= file.size;
          items.push({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
        }
      }
      return ipcRenderer.invoke(IPC.filesTake, items);
    },
    inFolder: (of) => ipcRenderer.invoke(IPC.filesInFolder, of),
    read: (taskId, path) => ipcRenderer.invoke(IPC.filesRead, taskId, path),
    open: (taskId, path) => ipcRenderer.invoke(IPC.filesOpen, taskId, path),
    reveal: (taskId, path) => ipcRenderer.invoke(IPC.filesReveal, taskId, path),
    restore: (taskId, path) => ipcRenderer.invoke(IPC.filesRestore, taskId, path),
    folderPlan: (taskId) => ipcRenderer.invoke(IPC.filesFolderPlan, taskId),
    restoreFolder: (taskId) => ipcRenderer.invoke(IPC.filesRestoreFolder, taskId),
    undoFolder: (taskId) => ipcRenderer.invoke(IPC.filesUndoFolder, taskId),
    versions: () => ipcRenderer.invoke(IPC.filesVersions),
    freeVersions: () => ipcRenderer.invoke(IPC.filesFreeVersions),
  },
  openLicenses: () => ipcRenderer.invoke(IPC.licensesOpen),
  reset: {
    app: () => ipcRenderer.invoke(IPC.resetApp),
    project: (id) => ipcRenderer.invoke(IPC.resetProject, id),
  },
  updates: {
    state: () => ipcRenderer.invoke(IPC.updatesState),
    check: () => ipcRenderer.invoke(IPC.updatesCheck),
    restart: () => ipcRenderer.invoke(IPC.updatesRestart),
    onChange: (listener) => {
      const handler = (_: unknown, state: UpdateState) => listener(state);
      ipcRenderer.on(IPC.updatesChanged, handler);
      return () => ipcRenderer.removeListener(IPC.updatesChanged, handler);
    },
  },
  debug: {
    taskLog: (id) => ipcRenderer.invoke(IPC.debugTaskLog, id),
    revealTaskLog: (id) => ipcRenderer.invoke(IPC.debugRevealTaskLog, id),
    copyTaskLog: (id) => ipcRenderer.invoke(IPC.debugCopyTaskLog, id),
    revealAppLog: () => ipcRenderer.invoke(IPC.debugRevealAppLog),
    exportLogs: () => ipcRenderer.invoke(IPC.debugExportLogs),
    screen: (route) => ipcRenderer.send(IPC.debugScreen, route),
    events: () => ipcRenderer.invoke(IPC.debugEvents),
  },
  jobs: {
    list: () => ipcRenderer.invoke(IPC.jobsList),
    create: (draft) => ipcRenderer.invoke(IPC.jobsCreate, draft),
    update: (id, draft) => ipcRenderer.invoke(IPC.jobsUpdate, id, draft),
    setOn: (id, on) => ipcRenderer.invoke(IPC.jobsSetOn, id, on),
    skipOnce: (id) => ipcRenderer.invoke(IPC.jobsSkipOnce, id),
    remove: (id) => ipcRenderer.invoke(IPC.jobsRemove, id),
    runNow: (id) => ipcRenderer.invoke(IPC.jobsRunNow, id),
    onChange: (listener) => {
      const handler = (_: unknown, change: JobChange) => listener(change);
      ipcRenderer.on(IPC.jobChanged, handler);
      return () => ipcRenderer.removeListener(IPC.jobChanged, handler);
    },
  },
  skills: {
    list: () => ipcRenderer.invoke(IPC.skillsList),
    create: (title, more) => ipcRenderer.invoke(IPC.skillsCreate, title, more),
    unsaved: () => ipcRenderer.invoke(IPC.skillsUnsaved),
    keepUnsaved: (value) => ipcRenderer.invoke(IPC.skillsKeepUnsaved, value),
    setOn: (id, projectId, on) => ipcRenderer.invoke(IPC.skillsSetOn, id, projectId, on),
    keepIn: (id, projectIds) => ipcRenderer.invoke(IPC.skillsKeepIn, id, projectIds),
    save: (id, draft, note, update) => ipcRenderer.invoke(IPC.skillsSave, id, draft, note, update),
    duplicate: (id) => ipcRenderer.invoke(IPC.skillsDuplicate, id),
    // Only the preload can tell where a dropped file is on disk.
    import: (dropped) => ipcRenderer.invoke(IPC.skillsImport, dropped ? webUtils.getPathForFile(dropped) : undefined),
    history: (id) => ipcRenderer.invoke(IPC.skillsHistory, id),
    restore: (id, n) => ipcRenderer.invoke(IPC.skillsRestore, id, n),
    addFiles: (id) => ipcRenderer.invoke(IPC.skillsAddFiles, id),
    reveal: (id) => ipcRenderer.invoke(IPC.skillsReveal, id),
    remove: (id) => ipcRenderer.invoke(IPC.skillsRemove, id),
    exportZip: (id) => ipcRenderer.invoke(IPC.skillsExport, id),
    menu: (id) => ipcRenderer.invoke(IPC.skillsMenu, id),
    write: (runId, description, pick) => ipcRenderer.invoke(IPC.skillsWrite, runId, description, pick),
    writeFromTask: (runId, taskId, keep) => ipcRenderer.invoke(IPC.skillsWriteFromTask, runId, taskId, keep),
    writeUpdate: (runId, input) => ipcRenderer.invoke(IPC.skillsWriteUpdate, runId, input),
    stopWriting: (runId) => ipcRenderer.invoke(IPC.skillsStopWriting, runId),
    onWriting: (listener) => {
      const handler = (_: unknown, runId: string, progress: WritingProgress) => listener(runId, progress);
      ipcRenderer.on(IPC.skillsWriting, handler);
      return () => ipcRenderer.removeListener(IPC.skillsWriting, handler);
    },
  },
  trials: {
    start: (input) => ipcRenderer.invoke(IPC.trialsStart, input),
    stop: (id) => ipcRenderer.invoke(IPC.trialsStop, id),
    discard: (id) => ipcRenderer.invoke(IPC.trialsDiscard, id),
    open: (id, path) => ipcRenderer.invoke(IPC.trialsOpen, id, path),
    saveCopy: (id) => ipcRenderer.invoke(IPC.trialsSaveCopy, id),
    onChange: (listener) => {
      const handler = (_: unknown, trial: Trial) => listener(trial);
      ipcRenderer.on(IPC.trialChanged, handler);
      return () => ipcRenderer.removeListener(IPC.trialChanged, handler);
    },
  },
};

contextBridge.exposeInMainWorld("tostWork", api);
