import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createFunnel } from "cli-funnel";
import {
  app,
  BrowserWindow,
  Menu,
  Notification,
  nativeImage,
  nativeTheme,
  net,
  powerMonitor,
  safeStorage,
  screen,
  shell,
  Tray,
} from "electron";
import {
  IPC,
  type MenuAction,
  type MenuState,
  OTHER_PROFILE,
  type QuestionAnswer,
  type WindowQuestion,
} from "../shared/api";
import { maySuggest, SUGGESTED_SECTIONS } from "../shared/guideAi";
import { languageFrom, type MessageKey, translate } from "../shared/i18n";
import { CLI_NAME } from "../shared/install";
import { type AgentProvider, livePlaces, type Settings } from "../shared/model";
import { needsUnconfinedOk, sandboxFor } from "../shared/sandbox";
import { Accounts } from "./accounts";
import { giveAgentsOwnHomes } from "./agentHomes";
import { menuTemplate, nextTextSize, textMenuTemplate } from "./appMenu";
import { appIpc, appPageUrl, keepOnAppPage } from "./appPage";
import { checkClaudeFolder, leavesFolderOut } from "./claudeFolder";
import { CliUpdates } from "./cliUpdate";
import { type CodexHook, codexHookCheck } from "./codexHook";
import { DebugLogs } from "./debugLog";
import { documentTools } from "./documents";
import { AgentEngine } from "./engine/agent";
import type { AnswersOnce, Engine } from "./engine/engine";
import { FakeEngine, fakeFeedback } from "./engine/fake";
import { fakeUse } from "./engine/fakeResearch";
import { type AppLog, TaskRunner } from "./engine/runner";
import { Snapshots } from "./engine/snapshots";
import { EventLog } from "./eventLog";
import { fileGuard } from "./guard";
import { writeGuide } from "./guide";
import { findInstalledCodex, Installer } from "./installer";
import { aisInUse, registerIpc } from "./ipc";
import { Jobs, startJobRun } from "./jobs";
import { KeyStore } from "./keys";
import { AT_LOGIN, managesLoginItem, setOpenAtLogin } from "./loginItem";
import { applyLook } from "./look";
import { ToolServer } from "./mcp/server";
import { QuickEditMoves } from "./moveQuickEdit";
import { confirmsNotifications, Notifier } from "./notify";
import { pickAi, usableAis } from "./pickAi";
import { WindowQuestions } from "./questions";
import { ResultReports } from "./reportResult";
import { ResearchDesk } from "./research";
import { dataFolders, Reset } from "./reset";
import { checkSandbox, systemFor } from "./sandbox";
import { SkillPlaces } from "./skillPlaces";
import { SkillFolder } from "./skills";
import { SkillVersions } from "./skillVersions";
import { SkillWriter } from "./skillWriter";
import { setStartupTask } from "./startupTask";
import { Store } from "./store/store";
import { onSecondLaunch, opensWindow, panelBounds, type SecondLaunch, staysInMenuBar, trayMenu } from "./tray";
import { Trials } from "./trials";
import {
  aptSourceIn,
  GITHUB,
  loadEngine,
  packageTypeIn,
  restartQuestion,
  testFeed,
  Updater,
  unavailableReason,
} from "./updater";
import { UserError } from "./userError";
import { Versions } from "./versions";
import { buttonsPosition } from "./windowButtons";

const isMac = process.platform === "darwin";

// One copy of Tost Work at a time, since two would write to the same database. A second launch quits here, before
// anything opens the database, and tells the running copy, which brings its window forward unless the login started
// the second one. Electron ties the lock to the data folder, so a test run with its own --user-data-dir still starts
// next to an installed copy.
const launch: SecondLaunch = { atLogin: process.argv.includes(AT_LOGIN) };
// Only the default profile manages starting at login. The windows of any other profile hear so and hide the switch.
const ownsLoginItem = managesLoginItem(app.getPath("userData"), app.getPath("appData"), app.getName());
const windowArgs = ownsLoginItem ? [] : [OTHER_PROFILE];
const firstCopy = app.requestSingleInstanceLock(launch);
if (!firstCopy) app.exit(0);
// Set once the app is ready. A second launch before then is remembered, and the window shows once the app can show it.
let showForSecondLaunch: (() => void) | null = null;
let secondLaunchWaiting = false;
app.on(
  "second-instance",
  onSecondLaunch(() => {
    if (showForSecondLaunch) showForSecondLaunch();
    else secondLaunchWaiting = true;
  }),
);

let mainWindow: BrowserWindow | null = null;
// The menu-bar panel, once the icon has been clicked. Hidden rather than closed between clicks.
let panel: BrowserWindow | null = null;

/** Sends to the main window and the menu-bar panel, whichever exist, so both keep their lists current. */
function toWindows(channel: string, ...args: unknown[]): void {
  for (const win of [mainWindow, panel]) if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}
// Whether closing the window leaves Tost Work running in the menu bar. Set once the settings are loaded.
let staysOpen = () => false;
// What happens once the main window is closed. The menu-bar panel is a window too, hidden but never closed, so
// Electron's "all windows closed" never comes once it exists: the main window's own close decides.
let mainClosed = () => {};

const PRELOAD = () => join(import.meta.dirname, "../preload/index.cjs");

// The app's debug log, once the settings say whether debug is on. Nothing is written before that.
let appLog: AppLog = () => {};
const log: AppLog = (level, message, detail) => appLog(level, message, detail);

// Every window, the PDF print window included, stays on its page: links go to the user's browser, never inside the
// app. Set before any window exists, so none is left out.
app.on("web-contents-created", (_e, contents) => keepOnAppPage(contents, log));
// The window's channels answer only the app's own page, as the ones in ipc.ts do.
const ipc = appIpc(log);

/** Errors and warnings from a window's console, and a window that crashed, go to the app's debug log. */
function logWindow(win: BrowserWindow, name: string): void {
  win.webContents.on("console-message", (details) => {
    if (details.level !== "error" && details.level !== "warning") return;
    appLog(details.level === "error" ? "error" : "warn", `${name} console: ${details.message}`, {
      source: details.sourceId,
      line: details.lineNumber,
    });
  });
  win.webContents.on("render-process-gone", (_e, details) => appLog("error", `${name} stopped working`, details));
}

/** Loads the interface in a window; the menu-bar panel is the same page, told apart by its hash. */
function loadPage(win: BrowserWindow, hash?: string): void {
  void win.loadURL(appPageUrl(hash));
}

/** The panel the menu-bar icon opens: no frame, over other windows, gone as soon as the user clicks elsewhere. */
function createPanel(width: number, height: number): BrowserWindow {
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // A Mac gives it the frosted look of other menu-bar panels; elsewhere it's the app's own background.
    ...(isMac
      ? { transparent: true, vibrancy: "popover" as const, visualEffectState: "active" as const }
      : { backgroundColor: nativeTheme.shouldUseDarkColors ? "#22201D" : "#FAF8F4" }),
    webPreferences: {
      preload: PRELOAD(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: windowArgs,
    },
  });
  // Without skipping it, this turns the whole app into a menu-bar app and back, which hides it for a moment: the first
  // click on the icon, with the window open, left the app without its menu and deaf to clicks until the Dock icon
  // was clicked. shortcut: with the window open, the panel may not show over another app in full screen; switch to
  // `type: "panel"` if that turns out to matter.
  if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  logWindow(win, "Menu-bar panel");
  loadPage(win, "panel");
  return win;
}

function createWindow(store: Store): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: "Tost Work",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#22201D" : "#FAF8F4",
    // On Mac the traffic lights sit inside the sidebar, as in the mockup, centred on the rail when it's collapsed.
    // shortcut: Windows and Linux keep the system frame, switch to titleBarOverlay when we style those builds.
    ...(isMac
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: buttonsPosition(process.getSystemVersion()) }
      : {}),
    webPreferences: {
      preload: PRELOAD(),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      additionalArguments: windowArgs,
    },
  });

  win.once("ready-to-show", () => win.show());
  // A load resets the zoom, so the text size goes back on after each one.
  win.webContents.on("did-finish-load", () => {
    applyLook(win, store.getSettings());
    win.webContents.send(IPC.fullScreen, win.isFullScreen());
  });
  win.on("enter-full-screen", () => win.webContents.send(IPC.fullScreen, true));
  win.on("leave-full-screen", () => win.webContents.send(IPC.fullScreen, false));
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
    mainClosed();
  });

  // Right-click in a text field: Cut, Copy, Paste. Electron shows no menu of its own.
  win.webContents.on("context-menu", (_e, params) => {
    const lang = store.getSettings().language ?? languageFrom(app.getLocale());
    const items = textMenuTemplate(params, (key) => translate(lang, key));
    // Where it was asked for, so one opened from the keyboard comes up at the field rather than at the pointer.
    if (items.length)
      Menu.buildFromTemplate(items).popup({ window: win, x: params.x, y: params.y, sourceType: params.menuSourceType });
  });

  logWindow(win, "Window");
  loadPage(win);
  return win;
}

app.whenReady().then(async () => {
  // This copy is quitting because another one runs.
  if (!firstCopy) return;
  // Codex's Windows installer puts it where cli-funnel doesn't look, so it's pointed there before anything runs.
  findInstalledCodex();
  const store = new Store(join(app.getPath("userData"), "tost-work.db"));
  const keys = new KeyStore(join(app.getPath("userData"), "course-key.json"), {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (data) => safeStorage.decryptString(data),
  });
  // Where people can see, back up and copy their skills, as the course teaches.
  // The Word, Excel, PowerPoint and PDF guides show among them as built in; earlier versions stay in the app's data.
  const documents = documentTools();
  // The sandbox check looks for bubblewrap and socat on the PATH the CLIs get, which OfficeCLI's env sets.
  const sandboxSystem = systemFor(documents?.env.PATH);
  const skills = new SkillFolder(
    join(app.getPath("documents"), "Tost Work", "Skills"),
    (path) => shell.trashItem(path),
    {
      builtIns: documents?.skills,
      versions: new SkillVersions(join(app.getPath("userData"), "skill-versions")),
      places: new SkillPlaces(join(app.getPath("userData"), "skill-places.json")),
    },
  );
  // Debug logs are written only while the switch in Settings is on. The flag is kept here because every event of a
  // run asks for it. The course key is masked in every line, as anything shaped like a key is, and so is the name typed
  // in setup.
  let debugOn = store.getSettings().debug;
  const debugLogs = new DebugLogs(join(app.getPath("userData"), "logs"), () => debugOn, {
    secrets: () => [keys.get()?.key],
    name: () => store.getSettings().name,
  });
  appLog = (level, message, detail) => debugLogs.app(level, message, detail);
  // Test builds keep a log of events, with nothing the user wrote or named, for problem reports.
  const events = new EventLog(
    join(app.getPath("userData"), "logs", "events.log"),
    /-(dev|alpha|beta)$/.test(__APP_VERSION__),
  );
  void events
    .prune()
    .then(() => events.app("started", { version: __APP_VERSION__, build: __APP_BUILD__, platform: process.platform }));
  appLog("info", `Tost Work ${__APP_VERSION__} (build ${__APP_BUILD__}) started`, {
    platform: process.platform,
    electron: process.versions.electron,
    engine: process.env.TOST_WORK_ENGINE === "fake" ? "fake" : "agents",
  });
  // The monitor only watches, so an uncaught exception still behaves as Electron makes it. Electron warns about an
  // unhandled rejection and carries on; a listener replaces that warning, so the console still gets it.
  process.on("uncaughtExceptionMonitor", (err, origin) => {
    appLog("error", `Uncaught exception (${origin})`, err);
    events.error("uncaught", err);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled promise rejection", reason);
    appLog("error", "Unhandled promise rejection", reason);
    events.error("rejection", reason);
  });
  store.stopInterrupted(new Date().toISOString());
  // Before the window, so its background colour already follows the chosen theme.
  applyLook(null, store.getSettings());
  // Codex and Claude Code read only what Tost Work gives them, not the user's own setup. Codex's home also gets Tost
  // Work's check before each step, which is checked in turn before each Codex task.
  let codexHook: CodexHook | null = null;
  if (process.env.TOST_WORK_ENGINE !== "fake") codexHook = giveAgentsOwnHomes(join(app.getPath("userData"), "agents"));
  // The API providers are there only for "Report this result": a task on the course key reports on its API's channel.
  // No run goes through them, so they never read a key.
  const funnel = createFunnel({ apiKeys: {} });

  const language = () => store.getSettings().language ?? languageFrom(app.getLocale());

  // One sign-in per agent CLI, which also knows when a run found it no longer works. Their progress goes to the window
  // tagged with the CLI it belongs to.
  const accountsFor = (provider: AgentProvider) =>
    new Accounts(
      {
        detect: () => funnel.providers[provider].detect(),
        authStatus: () => funnel.authStatus(provider),
        login: () => funnel.login(provider),
        logout: () => funnel.logout(provider),
      },
      (event) => {
        if (mainWindow && !mainWindow.isDestroyed())
          mainWindow.webContents.send(IPC.accountSignInEvent, provider, event);
      },
      (url) => shell.openExternal(url),
    );
  const accounts = { codex: accountsFor("codex"), claude: accountsFor("claude") };

  // Tasks run on Codex or Claude Code. TOST_WORK_ENGINE=fake replays a script instead, for trying the interface without an account.
  let engine: Engine & AnswersOnce;
  let tools: ToolServer | null = null;
  const folders = dataFolders(app.getPath("userData"));
  const guard = fileGuard(folders.kept, (path) => shell.trashItem(path));
  if (process.env.TOST_WORK_ENGINE === "fake") {
    engine = new FakeEngine(
      undefined,
      undefined,
      join(app.getAppPath(), "resources", "fake"),
      (taskId) => debugLogs.forTask(taskId),
      () => store.getSettings().level,
      language,
    );
  } else {
    // A failed check is unknown (null), not signed out.
    const signedIn = (provider: AgentProvider) => accounts[provider].signedIn();
    const agent = new AgentEngine(funnel, language, {
      documents,
      user: () => {
        const { name, work, notes } = store.getSettings();
        return { name, work, notes };
      },
      ai: () => pickAi(store.getSettings().defaultAi, signedIn, keys.info() !== null),
      usable: () => usableAis(signedIn, keys.info() !== null),
      courseKey: () => keys.get(),
      online: () => net.isOnline(),
      sandboxReady: (provider) => checkSandbox(provider, sandboxSystem),
      codexHook: codexHookCheck(codexHook, () => funnel.providers.codex.detect()),
      leavesFolderOut: (provider) => leavesFolderOut(funnel.providers[provider]),
      // The version is the one cli-funnel just read for leavesFolderOut, and the message names it.
      claudeFolder: async (workdir) =>
        checkClaudeFolder(
          workdir,
          undefined,
          await funnel.providers.claude.detect().then(
            (found) => found.version,
            () => undefined,
          ),
        ),
      // The user's skills, with where each is on: the run keeps the ones on in its project.
      skills: async () => livePlaces(await skills.list(), new Set(store.listProjects().map((p) => p.id))),
      guidesOff: (projectId) => skills.guidesOff(projectId),
      skillGone: (id) => skills.gone(id),
      job: (id) => store.getJob(id),
      verbose: () => debugOn,
      level: () => store.getSettings().level,
      fewerQuestions: () => store.getSettings().fewerQuestions,
      guide: () =>
        writeGuide(
          app.isPackaged ? join(process.resourcesPath, "guide") : join(app.getAppPath(), "resources", "guide"),
          join(app.getPath("userData"), "guide"),
          {
            language: language(),
            platform: process.platform,
            version: __APP_VERSION__,
            settings: store.getSettings(),
          },
        ),
      suggested: () => {
        const settings = store.getSettings();
        return SUGGESTED_SECTIONS.filter((section) => maySuggest(settings, section));
      },
      taskLog: (taskId, secrets) => debugLogs.forTask(taskId, secrets),
      copies: guard,
      signIn: (provider, works) => (works ? accounts[provider].signInWorked() : accounts[provider].signInRefused()),
      signedIn,
      // Outside the trials' folder, which is emptied at every start, and on the same disk, since an entry is renamed there.
      trialAside: { folder: join(app.getPath("userData"), "trial-recovered"), log },
    });
    tools = new ToolServer(agent);
    await tools.start();
    agent.attachTools(tools);
    engine = agent;
  }

  // Brings the window back, making it again if it was closed; with a task, the window opens it, as a notification
  // click asks. A window that's still loading isn't listening yet, so the task waits here until the window asks.
  let pendingTask: string | null = null;
  ipc.handle(IPC.takePendingTask, () => {
    const id = pendingTask;
    pendingTask = null;
    return id;
  });
  const showWindow = (taskId?: string) => {
    if (isMac) void app.dock?.show();
    let win = mainWindow;
    if (!win || win.isDestroyed()) win = mainWindow = createWindow(store);
    if (taskId && win.webContents.isLoading()) pendingTask = taskId;
    else if (taskId) win.webContents.send(IPC.openTask, taskId);
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  const showTask = (taskId: string) => showWindow(taskId);
  // Questions for the window's own card. It shows the window first: quitting from the menu bar can find it hidden.
  const questions = new WindowQuestions();
  ipc.handle(IPC.takeQuestions, (e) => questions.take(e.sender));
  ipc.on(IPC.answerQuestion, (e, id: unknown, answer: unknown) => questions.answer(e.sender, id, answer));
  const askInWindow = (question: Omit<WindowQuestion, "id">): Promise<QuestionAnswer> => {
    showWindow();
    return mainWindow ? questions.ask(mainWindow.webContents, question) : Promise.resolve("no");
  };
  // An action for the window, such as New task from the panel. A window still loading asks for it once it listens.
  // A page that has loaded may still not be listening: only once it asks for the waiting action is it.
  let pendingMenu: MenuAction | null = null;
  const listening = new WeakSet<Electron.WebContents>();
  ipc.handle(IPC.takePendingMenu, (e) => {
    listening.add(e.sender);
    const action = pendingMenu;
    pendingMenu = null;
    return action;
  });
  const showWindowWith = (action: MenuAction) => {
    showWindow();
    const win = mainWindow;
    if (!win) return;
    if (listening.has(win.webContents)) win.webContents.send(IPC.menuAction, action);
    else pendingMenu = action;
  };
  // Held until clicked or closed: a notification that's collected forgets its click.
  const shown = new Set<Notification>();
  const notifier = new Notifier(
    () => store.getSettings(),
    () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()),
    (n) => {
      if (!Notification.isSupported()) return;
      const note = new Notification({
        title: n.title,
        body: translate(language(), `notify.${n.kind}`),
        silent: n.silent,
      });
      shown.add(note);
      note.on("click", () => {
        shown.delete(note);
        showTask(n.taskId);
      });
      note.on("close", () => shown.delete(note));
      note.show();
    },
  );
  notifier.know(store.listTasks(500));
  let notifyBefore = store.getSettings();
  const confirmNotifications = (settings: typeof notifyBefore) => {
    const confirm = confirmsNotifications(notifyBefore, settings);
    notifyBefore = settings;
    if (!confirm || !Notification.isSupported()) return;
    const lang = language();
    const note = new Notification({
      title: translate(lang, "notify.onTitle"),
      body: translate(lang, "notify.onBody"),
      silent: true,
    });
    shown.add(note);
    note.on("click", () => shown.delete(note));
    note.on("close", () => shown.delete(note));
    note.show();
  };
  // Starting at login, set again at each start so it follows the app if it moved. Only an installed app does it, since
  // a development run would register Electron itself, and only in the default profile (managesLoginItem).
  const loginDeps = {
    platform: process.platform,
    setLoginItemSettings: (s: { openAtLogin: boolean; args?: string[] }) => app.setLoginItemSettings(s),
    autostartDir: join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "autostart"),
    exec: process.env.APPIMAGE ?? process.execPath,
    startupTask: process.windowsStore ? setStartupTask : undefined,
  };
  let atLogin = store.getSettings().openAtLogin;
  // One change at a time, so turning it on then off quickly can't end with the entry written after its removal.
  let loginQueue: Promise<void> = Promise.resolve();
  const applyLogin = (on: boolean) => {
    if (!app.isPackaged || !ownsLoginItem) return;
    loginQueue = loginQueue
      .then(() => setOpenAtLogin(on, loginDeps))
      .catch((err: unknown) => {
        console.error("Couldn't change starting at login", err);
        appLog("error", "Couldn't change starting at login", err);
      });
  };
  // Off as well as on, so a removal that failed last time is tried again.
  applyLogin(atLogin);

  // Claude on Windows runs without a sandbox, and no run starts on it before the user has read the notice that says so
  // and pressed Continue. The window shows the notice before it starts a run; this refuses one that comes another way.
  const refuseUnconfined = (provider: AgentProvider) => {
    if (needsUnconfinedOk(provider, process.platform, store.getSettings().unconfinedAcknowledged))
      throw new UserError("error.unconfinedNotOk");
  };
  // The app's own updater (#149): GitHub's releases at start and every few hours, downloaded in the background and
  // installed only when the user restarts for it. Made before the tasks and jobs, which wait while it restarts; it
  // starts checking further down.
  const packageType = process.platform === "linux" && app.isPackaged ? packageTypeIn(process.resourcesPath) : null;
  const updater = new Updater({
    version: app.getVersion(),
    unavailable: unavailableReason({
      packaged: app.isPackaged,
      windowsStore: process.windowsStore === true,
      platform: process.platform,
      appImage: process.env.APPIMAGE,
      packageType,
      aptSource: packageType === "deb" && aptSourceIn(),
    }),
    load: () => loadEngine(process.platform),
    fetch: (url, init) => net.fetch(url, init),
    // Only a build made for testing the updater reads the variable; in any other the condition is false at build time.
    feed:
      __UPDATE_TEST_BUILD__ && process.env.TOST_WORK_UPDATE_FEED ? testFeed(process.env.TOST_WORK_UPDATE_FEED) : GITHUB,
    online: () => net.isOnline(),
    changed: (state) => toWindows(IPC.updatesChanged, state),
    // Tasks still working stop at the restart, so it asks first, as quitting does. Then the quit it starts goes ahead.
    // Waiting tasks don't stop, but Tost wants the chance to answer them first (#149).
    confirmRestart: async () => {
      const question = restartQuestion(language(), runner.busyCounts());
      if (question) {
        const answer = await askInWindow(question).catch((): QuestionAnswer => "no");
        if (answer !== "yes") return false;
      }
      quitting = true;
      return true;
    },
    restartFailed: () => {
      quitting = false;
    },
    events,
    log,
  });
  // The one gate for every start: a new task, a run, a reply and a job's run. Between the yes to an update's restart
  // and the quit, a run would be cut off without being asked about. While a reset clears the data, a run would save
  // its task back, or work for a project being reset.
  const startsHeld = (): MessageKey | null =>
    updater.restarting ? "error.updateRestarting" : reset.busy ? "error.resetting" : null;
  // Set once the Update buttons exist below; tasks changing before that have no window to tell.
  let inUseChanged = () => {};
  const runner = new TaskRunner(
    store,
    engine,
    (task) => {
      // On Mac the app outlives its window, so a task can change after the window is gone.
      toWindows(IPC.taskChanged, task);
      inUseChanged();
      events.task(task);
      notifier.changed(task);
      trayChanged();
    },
    undefined,
    guard,
    (taskId, text, restart) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.taskText, taskId, text, restart);
    },
    appLog,
    language,
    (task) => {
      refuseUnconfined(task.provider ?? "codex");
      // The AI's program is being replaced, and a run started now could find it half there.
      if (updates.updating(task.provider ?? "codex"))
        throw new UserError("error.cliUpdating", { cli: CLI_NAME[task.provider ?? "codex"] });
    },
    () => startsHeld(),
    new Snapshots({
      kept: folders.kept,
      data: realpathSync(app.getPath("userData")),
      trash: (path) => shell.trashItem(path),
      log: appLog,
    }),
  );
  // The Update button of each AI, which waits while a task is using that AI's program. The window hears which AIs are
  // in use each time a task changes, read once the run that changed it has settled, because a run counts as working
  // until just after it saves its last state.
  const updates = new CliUpdates(
    {
      update: (provider) => funnel.update(provider),
      detect: (provider) => funnel.providers[provider].detect(),
    },
    (provider) => aisInUse(runner, trials, writer).includes(provider),
    appLog,
  );
  let inUseSent = "";
  inUseChanged = () => {
    setImmediate(() => {
      const providers = aisInUse(runner, trials, writer);
      if (providers.join() === inUseSent) return;
      inUseSent = providers.join();
      toWindows(IPC.accountInUseChanged, providers);
    });
  };
  // Set once the tray exists below; jobs and tasks changing before that have nothing to update.
  let trayChanged = () => {};
  // Moves quick edits into projects (#156). What a crash left of a move cut short is taken back now, and doesn't hold
  // the window up: a project's folder can be on a drive that takes long to answer.
  const moves = new QuickEditMoves(store, folders.quick, appLog);
  void moves.recover();
  // Jobs start their runs as tasks, like the ones the user starts (see startJobRun).
  const jobs = new Jobs({
    store,
    language,
    busy: (jobId) => store.jobBusy(jobId),
    start: startJobRun({
      getProject: (id) => store.getProject(id),
      defaults: (pick) => runner.defaults(pick),
      prepareStart: (prepare, make) => runner.prepareStart(prepare, make),
      mayRun: refuseUnconfined,
      create: (input) => runner.create(input),
      launch: (id) => runner.launch(id),
      language,
    }),
    changed: (change) => {
      toWindows(IPC.jobChanged, change);
      trayChanged();
    },
  });
  // Resetting the app or one project (#150). While it runs, no task or job starts (see startsHeld).
  // Skills written by the AI run on the same engine as tasks, at the app's level, and are never saved as tasks.
  const writer = new SkillWriter(
    engine,
    language,
    () => store.getSettings().level,
    {
      mayRun: (provider) => {
        if (updates.updating(provider)) throw new UserError("error.cliUpdating", { cli: CLI_NAME[provider] });
      },
      changed: () => inUseChanged(),
    },
    () => engine.choices(),
  );
  // Trials of a skill's draft run on the same engine too, on copies in a folder of their own, and are never saved as
  // tasks. The folder is in the app's data, so it belongs to this profile alone. What a crash left of earlier ones goes
  // now.
  const trials = new Trials({
    engine,
    root: join(app.getPath("userData"), "trials"),
    language,
    level: () => store.getSettings().level,
    skill: (id) => skills.get(id),
    confined: (provider) => sandboxFor(provider, process.platform),
    mayRun: (provider) => {
      refuseUnconfined(provider);
      if (updates.updating(provider)) throw new UserError("error.cliUpdating", { cli: CLI_NAME[provider] });
    },
    held: () => startsHeld(),
    changed: (trial) => toWindows(IPC.trialChanged, trial),
    inUseChanged: () => inUseChanged(),
    logs: debugLogs,
    log,
  });
  trials.clearAll();
  const reset = new Reset({
    store,
    runner,
    trials,
    logs: debugLogs,
    folders,
    jobChanged: (change) => {
      toWindows(IPC.jobChanged, change);
      trayChanged();
    },
    // Declared further down, with the menu bar and the panel it updates; a reset can only come after.
    settingsSaved: (settings) => settingsSaved(settings),
    log,
  });
  // Every half minute, and on waking up, when a missed run is due straight away.
  // While the app restarts for an update, a job that's due waits: the new version runs it, or the next look does if
  // the install fails.
  // A reset clears jobs or a project's tasks: a job waits until it's over, and runs at the next look if it's still there.
  const lookAtJobs = () => {
    if (startsHeld()) return;
    void jobs.tick().catch((err: unknown) => {
      console.error("Jobs couldn't run", err);
      appLog("error", "Jobs couldn't run", err);
      events.error("jobs", err);
    });
    research.tick();
  };
  setInterval(lookAtJobs, 30_000);
  // Deep researches (#124). The fake engine has no plan to read, so it gets a sample of one.
  const research = new ResearchDesk({
    store,
    runner,
    use: async (provider) => {
      if (process.env.TOST_WORK_ENGINE === "fake") return fakeUse();
      const window = (await funnel.rateLimits(provider)).primary;
      return window ? { percent: window.usedPercent, resetsAt: window.resetsAt, minutes: window.windowMinutes } : null;
    },
    online: () => net.isOnline(),
    log: (message, detail) => appLog("warn", message, detail),
  });
  // The earlier versions past the limits in Settings (#32): once the start is over, then once a day. The hourly look
  // finds the day has passed on a computer that slept through it. A reset removes the whole folder, so it goes first.
  const versions = new Versions({ kept: folders.kept, store, runner, log });
  const cleanVersions = () => {
    if (startsHeld()) return;
    void versions.cleanUp().catch((err: unknown) => {
      appLog("error", "The earlier versions of files couldn't be cleaned up", err);
      events.error("versions", err);
    });
  };
  // What a run or a restore did to its folder before Tost Work closed during it (#31).
  void runner.settleFolders().catch((err: unknown) => {
    appLog("error", "The folders left by the last session couldn't be looked at", err);
    events.error("folders", err);
  });
  setTimeout(cleanVersions, 20_000);
  setInterval(cleanVersions, 60 * 60_000);
  powerMonitor.on("resume", lookAtJobs);
  powerMonitor.on("unlock-screen", lookAtJobs);
  lookAtJobs();

  // The menu-bar icon (the tray on Windows and Linux), there as long as Tost Work runs. A click opens the panel and a
  // right click the menu. Linux trays don't report clicks, so there the menu is all there is.
  staysOpen = () => staysInMenuBar(store.getSettings());
  const icon = nativeImage.createFromPath(
    join(app.getAppPath(), "resources", "tray", isMac ? "trayTemplate.png" : "tray.png"),
  );
  if (isMac) icon.setTemplateImage(true);
  const tray = new Tray(icon);
  tray.setToolTip("Tost Work");
  const PANEL_WIDTH = 340;
  let panelHeight = 420;
  // A click on the icon while the panel is open first takes the focus from it, which hides it: the click mustn't
  // then open it again.
  let panelHiddenAt = 0;
  const placePanel = () => {
    if (!panel || panel.isDestroyed()) return;
    const at = tray.getBounds();
    const area = screen.getDisplayNearestPoint({ x: at.x, y: at.y }).workArea;
    panel.setBounds(panelBounds(at, { width: PANEL_WIDTH, height: panelHeight }, area));
  };
  const hidePanel = () => {
    if (!panel || panel.isDestroyed() || !panel.isVisible()) return;
    panelHiddenAt = Date.now();
    panel.hide();
  };
  const togglePanel = () => {
    if (panel?.isVisible()) return hidePanel();
    if (Date.now() - panelHiddenAt < 250) return;
    if (!panel || panel.isDestroyed()) {
      const made = createPanel(PANEL_WIDTH, panelHeight);
      made.on("blur", hidePanel);
      made.on("closed", () => {
        if (panel === made) panel = null;
      });
      panel = made;
    }
    placePanel();
    // The theme may have changed since the panel was made; a Mac's panel is see-through and follows by itself.
    if (!isMac) panel.setBackgroundColor(nativeTheme.shouldUseDarkColors ? "#22201D" : "#FAF8F4");
    panel.show();
    panel.focus();
  };
  ipc.on(IPC.panelOpen, (_e, target: unknown) => {
    hidePanel();
    const t = typeof target === "object" && target !== null ? (target as Record<string, unknown>) : {};
    if (typeof t.taskId === "string" && t.taskId.length <= 100) showWindow(t.taskId);
    else if (t.action === "new-task" || t.action === "settings") showWindowWith(t.action);
    else showWindow();
  });
  ipc.on(IPC.panelQuit, () => app.quit());
  ipc.on(IPC.panelFit, (_e, height: unknown) => {
    if (typeof height !== "number" || !Number.isFinite(height)) return;
    panelHeight = Math.round(Math.min(Math.max(height, 120), 900));
    placePanel();
  });
  const menuNow = () => {
    const lang = language();
    return Menu.buildFromTemplate(
      trayMenu((key, vars) => translate(lang, key, vars), lang, jobs.list(), store.listActiveTasks(), new Date(), {
        open: () => showWindow(),
        openTask: (id) => showWindow(id),
        quit: () => app.quit(),
      }),
    );
  };
  if (process.platform === "linux") tray.on("click", () => showWindow());
  else {
    tray.on("click", togglePanel);
    tray.on("right-click", () => {
      hidePanel();
      tray.popUpContextMenu(menuNow());
    });
  }
  // Linux shows the menu it was given; the others build it when it's asked for, so it's always current.
  const updateTray = () => {
    if (process.platform === "linux") tray.setContextMenu(menuNow());
  };
  trayChanged = updateTray;
  updateTray();
  // The next job's time moves on by itself, so the menu is rebuilt every minute too.
  setInterval(updateTray, 60_000);

  // The menu bar speaks the interface's language and follows the settings, so it's rebuilt when they change.
  let taskState: MenuState = { task: false, running: false };
  const refreshMenu = () => {
    const settings = store.getSettings();
    const lang = language();
    const menu = menuTemplate({
      t: (key) => translate(lang, key),
      isMac,
      isWindows: process.platform === "win32",
      settings,
      task: taskState,
      dev: !app.isPackaged,
      send: (action) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(IPC.menuAction, action);
      },
      textSize: (step) => {
        const current = store.getSettings();
        const next = { ...current, textSize: nextTextSize(current.textSize, step) };
        store.saveSettings(next);
        debugLogs.settingsChanged(current, next);
        applyLook(mainWindow, next);
        toWindows(IPC.settingsChanged, next);
      },
      // About and Check for Updates open their page in the window, which comes forward first.
      show: (action) => showWindowWith(action),
      openSite: () => void shell.openExternal("https://tost.one"),
    });
    Menu.setApplicationMenu(Menu.buildFromTemplate(menu));
  };
  refreshMenu();
  // The window says when a task opens, closes or stops working; anything but two booleans is ignored.
  ipc.on(IPC.menuState, (_e, state: unknown) => {
    const s = state as Partial<MenuState> | null;
    if (typeof s?.task !== "boolean" || typeof s.running !== "boolean") return;
    if (s.task === taskState.task && s.running === taskState.running) return;
    taskState = { task: s.task, running: s.running };
    refreshMenu();
  });
  const fake = process.env.TOST_WORK_ENGINE === "fake";
  // Saved settings reach the window, the menu bar, the panel, the login item and the debug switch: from Settings, and
  // from a reset of the app, which goes back to the defaults.
  const settingsSaved = (settings: Settings) => {
    applyLook(mainWindow, settings);
    refreshMenu();
    trayChanged();
    confirmNotifications(settings);
    // The window that saved them has them; the panel hears, for its language and theme.
    if (panel && !panel.isDestroyed()) panel.webContents.send(IPC.settingsChanged, settings);
    if (settings.openAtLogin !== atLogin) {
      atLogin = settings.openAtLogin;
      applyLogin(atLogin);
    }
    if (settings.debug !== debugOn) {
      debugOn = settings.debug;
      // Written only once it's on: turning it off writes nothing more.
      appLog("info", "Debug turned on");
    }
  };
  registerIpc(
    store,
    runner,
    accounts,
    keys,
    new Installer(),
    updates,
    () => mainWindow,
    settingsSaved,
    skills,
    jobs,
    debugLogs,
    askInWindow,
    events,
    sandboxSystem,
    // The fake engine reports nowhere: its sends wait and succeed (or fail, see fakeFeedback), and links only go to the log.
    new ResultReports({
      feedback: fake ? fakeFeedback(funnel, process.env.TOST_WORK_FAKE_REPORT) : funnel,
      task: (id) => store.getTask(id),
      // What a run adds to its CLI's environment that a report needs too: the PATH the engine runs it on. The rest of
      // a run's environment (the step check's address, Claude Code's switches) is for the run only.
      env: () => documents?.env,
      open: fake
        ? async (url) => appLog("info", "Fake engine: a report link would open", { scheme: url.split(":")[0] })
        : (url) => shell.openExternal(url),
      log: (level, message, detail) => appLog(level, message, detail),
    }),
    reset,
    writer,
    trials,
    moves,
    versions,
    research,
  );
  // Quitting stops the tasks still working, so it asks first, in the window's card. They show as interrupted, with
  // Resume, next time. Quit again while the card is open only brings the window forward.
  let quitting = false;
  let askingToQuit = false;
  app.on("before-quit", (event) => {
    const working = runner.workingCount();
    if (!quitting && working > 0) {
      event.preventDefault();
      if (askingToQuit) {
        showWindow();
        return;
      }
      askingToQuit = true;
      const lang = language();
      void askInWindow({
        message:
          working === 1 ? translate(lang, "quit.title") : translate(lang, "quit.titleMany", { n: String(working) }),
        detail: translate(lang, working === 1 ? "quit.detail" : "quit.detailMany"),
        yes: translate(lang, "quit.quit"),
        danger: true,
      })
        // A question that can't be asked answers Cancel, so the next quit asks again.
        .catch((): QuestionAnswer => "no")
        .then((answer) => {
          askingToQuit = false;
          if (answer !== "yes") return;
          quitting = true;
          app.quit();
        });
      return;
    }
    quitting = true;
    writer.stopAll();
    trials.clearAll();
    accounts.codex.cancel();
    accounts.claude.cancel();
    void tools?.stop();
    funnel.close();
    store.close();
  });
  ipc.handle(IPC.updatesState, () => updater.state);
  ipc.handle(IPC.updatesCheck, () => updater.check());
  ipc.handle(IPC.updatesRestart, () => updater.restart());
  updater.start();
  // Started at login, Tost Work waits in the menu bar unless the user chose to have the window too. A Mac ignores the
  // login item's arguments, so it says itself whether this start came from the login.
  const startedAtLogin = process.argv.includes(AT_LOGIN) || (isMac && app.getLoginItemSettings().wasOpenedAtLogin);
  if (opensWindow(startedAtLogin, store.getSettings())) mainWindow = createWindow(store);
  else if (isMac) void app.dock?.hide();
  showForSecondLaunch = () => showWindow();
  if (secondLaunchWaiting) showWindow();
  // Closing the window leaves Tost Work in the menu bar (the tray elsewhere), and a Mac drops its Dock icon until the
  // window comes back. Without that, Windows and Linux quit, and a Mac keeps the app in the Dock, as Mac apps do.
  mainClosed = () => {
    // Quitting closes the window too, after the store has closed: nothing is left to decide.
    if (quitting) return;
    if (staysOpen()) {
      if (isMac) void app.dock?.hide();
    } else if (!isMac) app.quit();
  };
  app.on("activate", () => {
    // The Dock icon brings the window back. Through showWindow, so a Mac that hid the Dock icon shows it again.
    if (!mainWindow || mainWindow.isDestroyed()) showWindow();
  });
});

// Listening is what stops Electron quitting by itself when the last window closes: the main window's close decides
// (see mainClosed), since the hidden panel would keep this from ever coming once it exists.
app.on("window-all-closed", () => {});
