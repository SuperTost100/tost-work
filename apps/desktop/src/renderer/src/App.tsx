import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Attachments, attachments, type BoxResearch } from "@/components/Composer";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { GuideContext } from "@/components/GuideHelp";
import { focusTaskBox } from "@/components/MarkdownEditor";
import { ModelPicker, ProjectAi } from "@/components/ModelPicker";
import { MoveDialog } from "@/components/MoveDialog";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { ProjectInstructionsDialog } from "@/components/ProjectInstructionsDialog";
import { ProjectSkillsDialog, projectSkills } from "@/components/ProjectSkillsDialog";
import { ReportDialog } from "@/components/ReportDialog";
import { ResearchCites } from "@/components/Research";
import { AppResetDialog, ProjectResetDialog } from "@/components/ResetDialog";
import { SavedToast } from "@/components/SavedToast";
import { SearchDialog } from "@/components/SearchDialog";
import { ShortcutsDialog } from "@/components/ShortcutsDialog";
import { fromTask, MakeSkillDialog, MakeSkillRow } from "@/components/SkillFromTask";
import { choosable, hasOwnSkill, SkillPicker } from "@/components/SkillPicker";
import { useClaudeGate } from "@/components/Unconfined";
import { WelcomeCard } from "@/components/WelcomeCard";
import { type BoxAction, type BoxOffers, projectFolder, type SkillOffers } from "@/lib/boxList";
import { menuAction, researchAction } from "@/lib/boxMenus";
import { stageOf } from "@/lib/changelog";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { isSlash } from "@/lib/shortcut";
import { useAsk, useConfirm } from "@/lib/useConfirm";
import { useGuide } from "@/lib/useGuide";
import { NEW_SKILL, useSkillEdits } from "@/lib/useSkillEdits";
import { LanguageContext, useT } from "@/lib/useT";
import { useUpdates } from "@/lib/useUpdates";
import { About, type AboutPage } from "@/screens/About";
import { Board } from "@/screens/Board";
import { Guide } from "@/screens/Guide";
import { Home } from "@/screens/Home";
import { Jobs } from "@/screens/Jobs";
import { Profile } from "@/screens/Profile";
import { Project } from "@/screens/Project";
import { Projects } from "@/screens/Projects";
import { type SettingsGroup, Settings as SettingsScreen } from "@/screens/Settings";
import { Skills } from "@/screens/Skills";
import { Soon } from "@/screens/Soon";
import { Task } from "@/screens/Task";
import { RECENT, type ReadyUpdate, type Section, Sidebar, SidebarRail } from "@/shell/Sidebar";
import { useData } from "@/state/useData";
import type { MenuAction, ProjectMenuAction, TaskMenuAction, TostWorkApi } from "../../shared/api";
import { type GuideEntry, type GuidePlace, guideEntry } from "../../shared/guide";
import { NEWS, suggestionShown } from "../../shared/guideAi";
import {
  type AgentProvider,
  ATTACH_MAX,
  DEFAULT_SETTINGS,
  type ProjectOverview,
  type Project as ProjectT,
  type Settings,
  type Skill,
  sectionOn,
  type Task as TaskT,
} from "../../shared/model";
import type { ModelPick } from "../../shared/modelChoice";
import { skillFrom } from "../../shared/skillFromTask";

/** The page of Settings each of the guide's buttons opens. */
const SETTINGS_PLACES = {
  "settings-level": "level",
  "settings-accounts": "accounts",
  "settings-look": "look",
  "settings-notify": "notify",
  "settings-tasks": "tasks",
  "settings-updates": "updates",
} as const satisfies Record<Extract<GuidePlace, `settings-${string}`>, SettingsGroup>;

/** The main process accepts up to 20 attachments per task. */

/** Where typing happens: Cmd+B belongs to the text there, not to the sidebar. */
// Only an editor that makes text bold keeps Cmd+B; in a plain field, such as the task box, it toggles the sidebar.
const BOLDS = '[contenteditable]:not([contenteditable="false"])';

type Route =
  | { name: "home" }
  | { name: "projects" }
  | { name: "project"; id: string }
  /** `at` opens it at one of its messages, by its place. */
  | { name: "task"; id: string; at?: number }
  | { name: "profile" }
  /**
   * `visit` opens the group again when Settings is already open, as the menu's "Check for updates" does. `ai` opens AI
   * accounts at that AI's Update button, as an old program's message asks.
   */
  | { name: "settings"; group?: SettingsGroup; visit?: number; ai?: AgentProvider }
  | { name: "about"; page: AboutPage }
  /** The guide, on the article `useGuide` has open. `back` is the screen a link opened it from. */
  | { name: "guide"; back?: Route }
  | { name: "soon"; section: "skills" | "jobs" | "board" };

interface AppProps {
  userName?: string;
  api?: TostWorkApi;
  /** The saved settings. Without them the app uses the defaults with this user's name. */
  settings?: Settings;
  onSettings?: (settings: Settings) => void;
}

/** The app, with the card that asks before anything that can't be undone mounted once above it. */
export function App(props: AppProps) {
  return (
    <ConfirmProvider>
      <MainQuestions api={props.api ?? window.tostWork} />
      <AppScreens {...props} />
    </ConfirmProvider>
  );
}

/** Questions from the main process, such as quitting while tasks work, asked in the same card as the window's own. */
function MainQuestions({ api }: { api?: TostWorkApi }) {
  const ask = useAsk();
  useEffect(
    () =>
      api?.onQuestion(({ id, ...question }) => {
        void ask(question).then((answer) => api.answerQuestion(id, answer));
      }),
    [api, ask],
  );
  return null;
}

function AppScreens({ userName = "Giulia", api = window.tostWork, settings, onSettings }: AppProps) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const confirm = useConfirm();
  // Every run on Claude on Windows waits for the user's OK to the notice, the first time.
  const claudeGate = useClaudeGate(api);
  // Without settings (the tests' default) the user is set up and has seen this stage's welcome card.
  const current = settings ?? {
    ...DEFAULT_SETTINGS,
    name: userName,
    setupDone: true,
    welcomed: __APP_VERSION__,
  };
  const quickEdit = sectionOn(current, "quickEdit");
  const boardOn = sectionOn(current, "board");
  const {
    projects,
    tasks,
    addProject,
    updateProject,
    removeProject,
    loadProject,
    loadAll,
    loadTask,
    addTask,
    removeTask,
  } = useData(api);
  const [route, setRoute] = useState<Route>({ name: "home" });
  const guide = useGuide();
  const article = guide.spot.article;
  // While debug is on, the app log gets a line for each screen: its name and ids, never a title or a file.
  const debugOn = current.debug;
  useEffect(() => {
    if (!debugOn) return;
    // The visit count is no id: only names and ids go to the log.
    const { name, ...ids } =
      route.name === "settings"
        ? { name: route.name, ...(route.group ? { group: route.group } : {}) }
        : route.name === "task"
          ? { name: route.name, id: route.id }
          : route.name === "guide"
            ? { name: route.name, ...(article ? { id: article } : {}) }
            : route;
    api?.debug.screen({ name, ...ids });
  }, [route, article, debugOn, api]);
  // The project whose "Add job" opened Jobs, so the builder starts in it.
  const [jobFor, setJobFor] = useState<string | null>(null);
  const clearJobFor = useCallback(() => setJobFor(null), []);
  // The briefs live here so they survive a trip to another section.
  const [brief, setBrief] = useState("");
  const [projectBrief, setProjectBrief] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [projectFiles, setProjectFiles] = useState<string[]>([]);
  // undefined until the user picks: then Home offers the project used last. null is "No project", picked on purpose.
  const [projectId, setProjectIdState] = useState<string | null | undefined>(undefined);
  // The pick as it is now, for code that reads it after waiting: the value a callback captured may be stale by then.
  const projectIdNow = useRef(projectId);
  const setProjectId = useCallback((id: string | null | undefined) => {
    projectIdNow.current = id;
    setProjectIdState(id);
  }, []);
  // The menu bar's quick edit puts the box on "No project" for that one task. This is the pick from before, which comes
  // back once the quick edit starts or is saved for later. A pick made in the box meanwhile replaces it. `quick` counts
  // the quick edits, so only the one in the box when the user sent it puts the pick back: an earlier one that finishes
  // starting after a newer quick edit opened leaves the newer one on "No project".
  const beforeQuick = useRef<{ id: string | null | undefined; quick: number } | null>(null);
  const quickCount = useRef(0);
  const pickProject = (id: string | null) => {
    beforeQuick.current = null;
    if (id) setAsking(false);
    setProjectId(id);
  };
  /** The quick edit in the box now, for quickSent once what the user sent has started or been saved. */
  const quickNow = () => beforeQuick.current?.quick;
  const quickSent = (quick: number | undefined) => {
    if (!beforeQuick.current || beforeQuick.current.quick !== quick) return;
    setProjectId(beforeQuick.current.id);
    beforeQuick.current = null;
  };
  // The pick is read now, as a removal or another quick edit may have changed it while the file picker was open.
  const withoutProject = () => {
    beforeQuick.current = {
      id: beforeQuick.current ? beforeQuick.current.id : projectIdNow.current,
      quick: ++quickCount.current,
    };
    setProjectId(null);
  };
  // The skill the next new task follows, chosen under the task box; null while the AI chooses.
  const [newSkill, setNewSkill] = useState<string | null>(null);
  // The next new task is a deep research (#124), picked with "/".
  const [newResearch, setNewResearch] = useState(false);
  // Home's box holds a question from the guide, which has no project also with the quick edit off.
  const [asking, setAsking] = useState(false);
  // What waited in the box when the question took its place, and that question. `quick` is its number when it was a
  // quick edit, and `skill` and `research` what was picked for it.
  const asked = useRef<{
    question: string;
    brief: string;
    files: string[];
    skill: string | null;
    research: boolean;
    quick?: number;
  } | null>(null);
  /** Gives the box back to what waited there, on the project it was on. */
  const giveBack = useCallback(() => {
    const waited = asked.current;
    if (!waited) return;
    asked.current = null;
    setBrief(waited.brief);
    setFiles(waited.files);
    setNewSkill(waited.skill);
    setNewResearch(waited.research);
    setAsking(false);
    // The pick from before, or the one made in the box while the question was in it.
    const id = beforeQuick.current ? beforeQuick.current.id : projectIdNow.current;
    const { quick } = waited;
    beforeQuick.current = quick === undefined ? null : { id, quick };
    setProjectId(quick === undefined ? id : null);
  }, [setProjectId]);
  /**
   * What to do once what's in Home's box now has started or been saved: the box empties, or goes back to what waited
   * there. Until then the user may have left, which gave the box back already, or put a question in it.
   */
  const whenSent = () => {
    const quick = quickNow();
    const question = asked.current;
    return () => {
      if (question) {
        if (asked.current === question) giveBack();
      } else if (asked.current) {
        const waited = asked.current;
        asked.current = {
          question: waited.question,
          brief: "",
          files: [],
          skill: null,
          research: false,
          ...(waited.quick !== quick ? { quick: waited.quick } : {}),
        };
      } else {
        setBrief("");
        setFiles([]);
        quickSent(quick);
      }
    };
  };
  // A question left as it was, or emptied, gives the box back to what waited for it.
  useEffect(() => {
    if (route.name === "home" || !asked.current) return;
    if (brief.trim() && brief !== asked.current.question) return;
    giveBack();
  }, [route, brief, giveBack]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // Closed here at once; the setting that keeps it closed for this stage follows.
  const [welcomeClosed, setWelcomeClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const starting = useRef(false);
  // What the next new task runs on. Settings remembers it; it changes here at once and is saved behind it.
  const [pick, setPick] = useState<ModelPick>(current.modelPick);
  const remembered = JSON.stringify(current.modelPick);
  useEffect(() => setPick(JSON.parse(remembered) as ModelPick), [remembered]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renamingProject, setRenamingProject] = useState<string | null>(null);
  // The project whose description is being edited in place.
  const [describingProject, setDescribingProject] = useState<string | null>(null);
  // The project whose instructions are being edited in the dialog.
  const [instructionsFor, setInstructionsFor] = useState<string | null>(null);
  // The reset cards: the app's, from Settings, and a project's, from its menu.
  const [resetAppOpen, setResetAppOpen] = useState(false);
  const [resetFor, setResetFor] = useState<string | null>(null);
  // The app's updater. The notice's × hides it for that version until the next start.
  const update = useUpdates(api);
  const [laterFor, setLaterFor] = useState<string | null>(null);
  // useT gives a new function on each render; through a ref, report stays the same function and effects that use it
  // don't run again.
  const words = useRef(t);
  words.current = t;
  const report = useCallback((err: unknown) => setError(errorText(err, words.current)), []);
  // Only the latest save is applied: an earlier one answering late would bring back the pick it saved.
  const pickSave = useRef(0);
  const changePick = (next: ModelPick) => {
    setPick(next);
    const save = ++pickSave.current;
    void api?.settings.update({ modelPick: next }).then((saved) => {
      if (save === pickSave.current) onSettings?.(saved);
    }, report);
  };
  // The picker under the task box, for a task in `projectId`. In a project with its own AI it starts there, and a change
  // counts only for the next task: it's kept here, never saved, and the project's AI stays as it is (Tost, #146).
  // Elsewhere it starts from the last pick and a change is remembered, as before projects had an AI.
  const [once, setOnce] = useState<{ projectId: string; pick: ModelPick } | null>(null);
  const projectPick = (projectId: string | null) =>
    projectId ? projects.find((p) => p.id === projectId)?.modelPick : undefined;
  const pickFor = (projectId: string | null): ModelPick => {
    const own = projectPick(projectId);
    if (!own) return pick;
    return once && once.projectId === projectId ? once.pick : own;
  };
  const changePickFor = (projectId: string | null) => (next: ModelPick) => {
    if (projectId && projectPick(projectId)) setOnce({ projectId, pick: next });
    else changePick(next);
  };
  const pickerFor = (projectId: string | null) =>
    api && (
      <ModelPicker
        api={api}
        pick={pickFor(projectId)}
        level={current.level}
        onChange={changePickFor(projectId)}
        menu="model"
      />
    );
  const changeProjectPick = (id: string, modelPick: ModelPick | null) => {
    // The one-off pick was made against the AI the project had: a new AI is the next task's start again.
    setOnce((kept) => (kept?.projectId === id ? null : kept));
    if (api) void api.projects.update(id, { modelPick }).then(updateProject, report);
  };
  const [overviews, setOverviews] = useState<Record<string, ProjectOverview>>({});
  const isMac = api?.platform === "darwin";
  const renameProject = (id: string, name: string | null) => {
    setRenamingProject(null);
    if (name && api) void api.projects.update(id, { name }).then(updateProject, report);
  };
  const describeProject = (id: string, description: string | null) => {
    setDescribingProject(null);
    if (description !== null && api) void api.projects.update(id, { description }).then(updateProject, report);
  };
  // Set while a folder picker is open, so a double click opens only one.
  const picking = useRef(false);
  // Cancel in the picker changes nothing. Once the project has its new folder, its page shows it as there again, and
  // the focus goes to the task box, as the button it was on is gone.
  const chooseFolder = (id: string) => {
    if (!api || picking.current) return;
    picking.current = true;
    void (async () => {
      const folder = await api.projects.pickFolder().finally(() => {
        picking.current = false;
      });
      if (!folder) return;
      updateProject(await api.projects.update(id, { folder }));
      focusComposer();
    })().catch(report);
  };
  const dropProject = (id: string) => {
    // Its tasks and jobs go with it, so whatever of them is open, or picked, must not stay.
    const taskIds = tasks.filter((x) => x.projectId === id).map((x) => x.id);
    void (async () => {
      if (!api) return;
      const { message, detail } = await api.projects.removalText(id);
      if (!(await confirm({ message, detail, yes: t("project.removeYes"), danger: true }))) return;
      await api.projects.remove(id);
      removeProject(id, taskIds);
      setOverviews(({ [id]: _removed, ...rest }) => rest);
      if (projectIdNow.current === id) setProjectId(undefined);
      if (beforeQuick.current?.id === id) beforeQuick.current = { ...beforeQuick.current, id: undefined };
      setJobFor((job) => (job === id ? null : job));
      setRoute((r) =>
        (r.name === "project" && r.id === id) || (r.name === "task" && taskIds.includes(r.id)) ? { name: "home" } : r,
      );
    })().catch(report);
  };
  const deleteTask = async (id: string) => {
    const task = tasks.find((x) => x.id === id);
    if (!api || !task) return;
    try {
      const sure = await confirm({
        message: t("delete.confirm", { name: task.title }),
        detail: t("delete.detail"),
        yes: t("delete.yes"),
        danger: true,
      });
      if (!sure) return;
      await api.tasks.remove(id);
      removeTask(id);
      setRoute((r) => (r.name === "task" && r.id === id ? { name: "home" } : r));
    } catch (err) {
      report(err);
    }
  };
  const openProjectMenu = async (id: string) => {
    let action: ProjectMenuAction | null = null;
    try {
      action = (await api?.projects.menu(id)) ?? null;
    } catch (err) {
      report(err);
    }
    if (action === "rename") setRenamingProject(id);
    else if (action === "describe") setDescribingProject(id);
    else if (action === "instructions") setInstructionsFor(id);
    else if (action === "reveal") void api?.projects.reveal(id).catch(report);
    else if (action === "reset") setResetFor(id);
    else if (action === "remove") dropProject(id);
  };
  const restartForUpdate = () => void api?.updates.restart().catch(report);
  const readyUpdate: ReadyUpdate | null =
    update?.status === "ready" && update.version !== laterFor
      ? { version: update.version, onRestart: restartForUpdate, onDismiss: () => setLaterFor(update.version) }
      : null;
  // The project stays, empty: its tasks leave the lists, and a task of it that was open gives way to the project. The
  // reset names every task it removed, including ones beyond the recent tasks the lists have loaded.
  const projectWasReset = (id: string, taskIds: string[]) => {
    const gone = [...new Set([...taskIds, ...tasks.filter((x) => x.projectId === id).map((x) => x.id)])];
    for (const taskId of gone) removeTask(taskId);
    setResetFor(null);
    setRoute((r) => (r.name === "task" && gone.includes(r.id) ? { name: "project", id } : r));
  };
  // A one-off pick goes once a task started on it, unless the picker changed while the start was on its way.
  const spendOnce = (projectId: string | null) => {
    const used = once?.projectId === projectId ? once : null;
    return () => setOnce((kept) => (kept === used ? null : kept));
  };
  // Starting a saved task opens it, to watch it work, as starting a new one does. Its editor gives the project it's in
  // now, which it saved before starting; elsewhere the task's own project is the one.
  const startSaved = async (id: string, inProject?: string | null) => {
    if (!api) return;
    try {
      const projectId = inProject !== undefined ? inProject : (tasks.find((x) => x.id === id)?.projectId ?? null);
      const pick = pickFor(projectId);
      const spent = spendOnce(projectId);
      const task = await claudeGate({ pick }, () => api.tasks.startSaved(id, pick));
      if (!task) return;
      spent();
      addTask(task);
      setRoute({ name: "task", id: task.id });
    } catch (err) {
      report(err);
    }
  };
  // A quick edit on its way into a project (#156): the card that asks first, the task a new project is being made for,
  // and the project it went to, for the message at the bottom of the window.
  const [move, setMove] = useState<{ taskId: string; project: ProjectT } | null>(null);
  const [moveToNew, setMoveToNew] = useState<string | null>(null);
  const [movedTo, setMovedTo] = useState<{ taskId: string; project: ProjectT } | null>(null);
  const closeMoved = useCallback(() => setMovedTo(null), []);
  const askToMove = (taskId: string, projectId: string) => {
    const project = projects.find((p) => p.id === projectId);
    if (project) setMove({ taskId, project });
  };
  // The task menu, the same in Recent, on the Board and in a project's list. Rename is the one item carried out where the menu opened,
  // since the title there turns into the field.
  const taskMenu = async (id: string, rename: () => void) => {
    if (!api) return;
    let action: TaskMenuAction | null = null;
    try {
      action = await api.tasks.menu(id);
    } catch (err) {
      report(err);
    }
    if (action === "rename") rename();
    else if (action === "reveal") void api.tasks.reveal(id).catch(report);
    else if (action === "start") void startSaved(id);
    else if (action === "review") void api.tasks.markReviewed(id).then(addTask, report);
    else if (action === "unreview") void api.tasks.markUnreviewed(id).then(addTask, report);
    else if (action === "make-skill") makeSkillFrom(id);
    else if (action === "delete") void deleteTask(id);
    else if (action === "move-new") setMoveToNew(id);
    else if (action?.startsWith("move:")) askToMove(id, action.slice("move:".length));
    else if (action === "log-open") void api.debug.revealTaskLog(id).catch(report);
    else if (action === "log-copy") void api.debug.copyTaskLog(id).catch(report);
  };
  // The task just saved for later, which the message at the bottom of the window can open.
  const [savedId, setSavedId] = useState<string | null>(null);
  const closeSaved = useCallback(() => setSavedId(null), []);
  const savedForLater = (task: TaskT) => {
    addTask(task);
    setMovedTo(null);
    setSavedId(task.id);
  };

  // The user's skills and the guides, for the project's Skills row and card, and for the titles in the board's list.
  // Read again on every screen change, so what changed in Skills counts as soon as the user is elsewhere. With Skills
  // off they're only the board's titles, so they're read only while it's open.
  const skillsOn = sectionOn(current, "skills");
  const boardOpen = route.name === "soon" && route.section === "board";
  const skillsWanted = skillsOn || (boardOn && boardOpen);
  const [skills, setSkills] = useState<Skill[]>([]);
  // Counts the lists read and the switches saved: a list read before or while a switch was saved arrives without it,
  // so it's dropped.
  const skillsRead = useRef(0);
  const routeKey = JSON.stringify(route);
  useEffect(() => {
    if (!api || !skillsWanted || !routeKey) return;
    let alive = true;
    const read = ++skillsRead.current;
    const take = (list: Skill[]) => alive && read === skillsRead.current && setSkills(list);
    // For the board alone a failed read shows no error: an empty list makes its rows show the skills' folder names.
    api.skills.list().then(take, skillsOn ? report : () => take([]));
    return () => {
      alive = false;
    };
  }, [api, skillsOn, skillsWanted, routeKey, report]);
  // The project whose skills card is open, and the skill Skills opens on when it was reached from that card.
  const [skillsFor, setSkillsFor] = useState<string | null>(null);
  const [skillToOpen, setSkillToOpen] = useState<string | null>(null);
  const skillEdits = useSkillEdits(api, t("skills.untitled"));
  const clearSkillToOpen = useCallback(() => setSkillToOpen(null), []);
  const openSkill = (id: string) => {
    setSkillsFor(null);
    setSkillToOpen(id);
    setRoute({ name: "soon", section: "skills" });
  };
  // The task a skill is about to be made from (#165): the small box asks what to keep first. This is the one way in, for
  // the task's panel, its menu, and whatever else offers it.
  const [makeSkillOf, setMakeSkillOf] = useState<string | null>(null);
  const makeSkillFrom = (taskId: string) =>
    void loadTask(taskId).then((found) => (found ? setMakeSkillOf(taskId) : setError(t("task.gone"))), report);
  const makeSkillTask = tasks.find((x) => x.id === makeSkillOf) ?? null;
  const writeSkillFrom = (task: TaskT, keep: string) => {
    if (skillEdits.busyWith()) return;
    setMakeSkillOf(null);
    skillEdits.write(skillEdits.start({ from: fromTask(task, keep) }), undefined);
    openSkill(NEW_SKILL);
  };
  const skillsSummary = (projectId: string) => {
    const { mine, only, on } = projectSkills(skills, projectId);
    const yours =
      mine.length === 0
        ? t("project.skillsNone")
        : on === mine.length
          ? t("project.skillsAll")
          : t("project.skillsSome", { on: String(on), n: String(mine.length) });
    // A skill kept in other projects too isn't "only here".
    const here = only.filter((s) => s.only?.length === 1).length;
    return here ? `${yours} · ${t("project.skillsOnlyHere", { n: String(here) })}` : yours;
  };
  const boxResearch: BoxResearch = newResearch
    ? { onRemove: () => setNewResearch(false) }
    : { onAdd: () => setNewResearch(true) };
  // The button for the next task's skill shows once the user has a skill of their own, at every level the Skills section
  // is on at.
  const ownSkills = skillsOn && hasOwnSkill(skills) ? skills : undefined;
  // The choice counts in a project only where that skill is on: elsewhere the AI chooses.
  const skillIn = (projectId: string | null) =>
    newSkill && ownSkills && choosable(ownSkills, projectId).some((s) => s.id === newSkill) ? newSkill : null;
  const skillPickerFor = (projectId: string | null) =>
    ownSkills && (
      <SkillPicker skills={ownSkills} projectId={projectId} value={skillIn(projectId)} onChange={setNewSkill} />
    );

  // What "/" and "@" list in the task boxes (#228).
  const skillOffers: SkillOffers = (projectId, chosen, onChoose) =>
    skillsOn ? { all: skills, projectId, chosen, onChoose, onNew: () => openSkill(skillEdits.start().id) } : undefined;
  const newTaskOffers = (projectId: string | null, actions: BoxAction[]): BoxOffers => ({
    skills: skillOffers(projectId, skillIn(projectId), setNewSkill),
    first: newResearch ? [] : [researchAction(t, () => setNewResearch(true))],
    actions,
    folder: projectFolder(
      api,
      projects.find((p) => p.id === projectId),
    ),
  });

  const openProjectId = route.name === "project" ? route.id : null;
  useEffect(() => {
    if (openProjectId) loadProject(openProjectId).catch(report);
  }, [openProjectId, loadProject, report]);
  // Counted in the store, because the task list here holds only the recent ones. Asked again as tasks change, so a
  // card's tag follows its tasks while the page is open.
  useEffect(() => {
    if (route.name === "projects" && tasks) void api?.projects.overviews().then(setOverviews, report);
  }, [route.name, api, report, tasks]);
  // The board lists every task, past the recent ones the window keeps.
  useEffect(() => {
    if (boardOpen) loadAll().catch(report);
  }, [boardOpen, loadAll, report]);

  const section: Section | null = useMemo(() => {
    switch (route.name) {
      case "home":
        return "home";
      case "projects":
      case "project":
        return "projects";
      case "soon":
        return route.section;
      case "profile":
        return "profile";
      case "settings":
      case "about":
        return "settings";
      default:
        return null;
    }
  }, [route]);

  const navigate = (s: Section) => {
    if (s === "home") setRoute({ name: "home" });
    else if (s === "projects") setRoute({ name: "projects" });
    else if (s === "profile") setRoute({ name: "profile" });
    else if (s === "settings") setRoute({ name: "settings" });
    else setRoute({ name: "soon", section: s });
  };

  const start = async (text: string, inProject: string | null, attachments: string[], clear: () => void) => {
    // Enter and the send button can both fire before the first start returns.
    if (!api || (!text.trim() && !attachments.length) || starting.current) return;
    starting.current = true;
    setError(null);
    try {
      // Cancel on the notice leaves the message in the box.
      const pick = pickFor(inProject);
      const spent = spendOnce(inProject);
      const skill = skillIn(inProject);
      const picked = newSkill;
      const task = await claudeGate({ pick }, () =>
        api.tasks.start({
          projectId: inProject,
          brief: text.trim(),
          attachments,
          pick,
          ...(skill ? { skill } : {}),
          ...(newResearch ? { research: true } : {}),
        }),
      );
      if (!task) return;
      // The task may be a question from the guide, whose draft got its research back meanwhile.
      if (newResearch) setNewResearch(false);
      // A one-off pick was for this task only, and so is the skill, unless the user chose another meanwhile.
      spent();
      setNewSkill((now) => (now === picked ? null : now));
      clear();
      setRoute({ name: "task", id: task.id });
    } catch (err) {
      report(err);
    } finally {
      starting.current = false;
    }
  };
  // Saved without starting, to wait in the board's Drafts. The user stays where they are, with an empty box.
  const saveLater = async (text: string, inProject: string | null, attachments: string[], clear: () => void) => {
    if (!api || (!text.trim() && !attachments.length) || starting.current) return;
    starting.current = true;
    setError(null);
    try {
      const skill = skillIn(inProject);
      const picked = newSkill;
      savedForLater(
        await api.tasks.saveForLater({
          projectId: inProject,
          brief: text.trim(),
          attachments,
          ...(skill ? { skill } : {}),
          ...(newResearch ? { research: true } : {}),
        }),
      );
      if (newResearch) setNewResearch(false);
      setNewSkill((now) => (now === picked ? null : now));
      clear();
    } catch (err) {
      report(err);
    } finally {
      starting.current = false;
    }
  };

  const attach = (list: string[], set: (update: (prev: string[]) => string[]) => void): Attachments | undefined =>
    api && attachments(api, list, set, report);

  // A section turned off in Settings while it's open goes back to Home, so nothing of it stays usable.
  const shownSection = route.name === "soon" ? route.section : null;
  const sectionStillOn = shownSection === null || sectionOn(current, shownSection);
  useEffect(() => {
    if (!sectionStillOn) setRoute({ name: "home" });
  }, [sectionStillOn]);

  const sectionTitle: Record<"skills" | "jobs" | "board", string> = {
    skills: t("nav.skills"),
    jobs: t("nav.jobs"),
    board: t("nav.board"),
  };
  // Home starts on the project of the latest task (tasks come newest first), else the first project. With quick edit
  // turned off, "No project" isn't on offer, so the composer always works in a project.
  const lastUsed =
    tasks.find((x) => x.projectId && projects.some((p) => p.id === x.projectId))?.projectId ?? projects[0]?.id ?? null;
  const noProject = quickEdit || asking;
  const homeProjectId = projectId === undefined || (projectId === null && !noProject) ? lastUsed : projectId;

  // The menu bar's items. The handler is read through a ref, so the subscription doesn't change with every render.
  // On the next frame, once the page asked for is on screen: a task's own box, still there now, must not take it.
  const focusComposer = () => requestAnimationFrame(focusTaskBox);
  const openTask = route.name === "task" ? tasks.find((x) => x.id === route.id) : undefined;
  const sidebarHidden = current.sidebarHidden;
  // The value asked for last, so a second press before the first is saved undoes it rather than asking the same.
  const wantedHidden = useRef<boolean | null>(null);
  const toggleSidebar = () => {
    const hidden = !(wantedHidden.current ?? sidebarHidden);
    wantedHidden.current = hidden;
    // A press that fails is forgotten only while it's still the latest, so a newer one keeps its place.
    const settled = () => {
      if (wantedHidden.current === hidden) wantedHidden.current = null;
    };
    void api?.settings.update({ sidebarHidden: hidden }).then(
      (next) => {
        settled();
        onSettings?.(next);
      },
      (err: unknown) => {
        settled();
        report(err);
      },
    );
  };
  // ----- The guide (#127): ways in, ways out, and the questions it passes to the AI.
  const openArticle = (id: string, at?: string) => {
    if (id === NEWS) return setRoute({ name: "about", page: "news" });
    guide.open(id, at);
    setRoute((r) => (r.name === "guide" ? r : { name: "guide", back: r }));
  };
  /** The screen the guide was opened from, by name. Null when it's gone since, or its section was turned off. */
  const nameOf = (r: Route): string | null => {
    switch (r.name) {
      case "home":
        return t("nav.newTask");
      case "projects":
        return t("nav.projects");
      case "project":
        return projects.find((p) => p.id === r.id)?.name ?? null;
      case "task":
        return tasks.find((x) => x.id === r.id)?.title ?? null;
      case "soon":
        return sectionOn(current, r.section) ? sectionTitle[r.section] : null;
      case "settings":
        return t("nav.settings");
      case "about":
        return t("about.crumb");
      default:
        return null;
    }
  };
  const openFoundArticle = (id: string) => {
    guide.open(id);
    setRoute({ name: "guide" });
  };
  const cameFrom = route.name === "guide" ? route.back : undefined;
  const cameFromName = cameFrom && nameOf(cameFrom);
  // A place an article's button opened, and the way back to the article, which shows while that place is on screen.
  const [shown, setShown] = useState<{ place: Route; from: Route; entry: GuideEntry } | null>(null);
  const closeShown = useCallback(() => setShown(null), []);
  const openPlace = (place: GuidePlace) => {
    const to: Route =
      place === "home" || place === "projects"
        ? { name: place }
        : place === "skills" || place === "jobs" || place === "board"
          ? { name: "soon", section: place }
          : { name: "settings", group: SETTINGS_PLACES[place] };
    const entry = article ? guideEntry(article) : undefined;
    setShown(entry ? { place: to, from: route, entry } : null);
    setSavedId(null);
    setMovedTo(null);
    setRoute(to);
    if (place === "home") focusComposer();
  };
  // A question starts as a new task without a project. What was in the box waits, and comes back once the question is
  // sent, or when the user leaves without having changed it.
  const askAi = (typed: string) => {
    const question = typed || t("guide.ask.start");
    asked.current = asked.current
      ? { ...asked.current, question }
      : { question, brief, files, skill: newSkill, research: newResearch, quick: quickNow() };
    setNewSkill(null);
    setNewResearch(false);
    setAsking(true);
    setBrief(question);
    setFiles([]);
    withoutProject();
    setRoute({ name: "home" });
    focusComposer();
  };

  // Never over a dialog that waits for an answer. The search doesn't, so it gives way.
  const waits = () =>
    document.querySelector(':is([role="dialog"], [role="alertdialog"]):not(.search-dlg, .shortcuts)') !== null;
  const openShortcuts = () => {
    if (waits()) return;
    setSearchOpen(false);
    setShortcutsOpen(true);
  };
  const onMenu = (action: MenuAction) => {
    if (action === "shortcuts") return openShortcuts();
    if (shortcutsOpen) {
      // A shortcut tried from the card does its work with the card gone, but nothing the card covers is sent.
      if (action === "send") return;
      setShortcutsOpen(false);
    }
    if (action === "toggle-sidebar") toggleSidebar();
    else if (action === "new-task") {
      setRoute({ name: "home" });
      focusComposer();
    } else if (action === "new-project") setDialogOpen(true);
    else if (action === "settings") setRoute({ name: "settings" });
    else if (action === "guide") {
      if (waits()) return;
      setSearchOpen(false);
      setRoute((r) => (r.name === "guide" ? r : { name: "guide" }));
    } else if (action === "about") setRoute({ name: "about", page: "home" });
    else if (action === "updates") {
      setRoute((r) => ({
        name: "settings",
        group: "updates",
        visit: (r.name === "settings" ? (r.visit ?? 0) : 0) + 1,
      }));
      void api?.updates.check().catch(report);
    } else if (action === "report") setReportOpen(true);
    else if (action === "quick-edit") {
      if (!api || !quickEdit) return;
      void api.files.pick().then((picked) => {
        if (!picked.length) return;
        setFiles(picked.slice(0, ATTACH_MAX));
        withoutProject();
        setRoute({ name: "home" });
        focusComposer();
      }, report);
    } else if (action === "send") document.querySelector<HTMLButtonElement>(".composer .send:not(:disabled)")?.click();
    else if (!openTask || !api) return;
    else if (action === "stop") {
      if (openTask.status === "running" || openTask.status === "needs-you")
        void api.tasks.stop(openTask.id).catch(report);
    } else if (action === "rename") setRenaming(openTask.id);
    else if (action === "reveal") {
      // The newest file the task made or changed is selected in the folder; without one, the folder opens.
      const last = openTask.files.filter((f) => f.kind !== "delete" && f.role === "made").at(-1);
      void (last ? api.files.reveal(openTask.id, last.path) : api.tasks.reveal(openTask.id)).catch(report);
    }
  };
  // A pre-release greets the user on Home once per stage, after setup.
  const stage = stageOf(__APP_VERSION__);
  const welcoming =
    route.name === "home" &&
    current.setupDone &&
    stage !== "stable" &&
    current.welcomed !== __APP_VERSION__ &&
    !welcomeClosed;
  const closeWelcome = () => {
    setWelcomeClosed(true);
    if (api && stage !== "stable")
      void api.settings.update({ welcomed: __APP_VERSION__ }).then((next) => onSettings?.(next), report);
  };
  const openStatus = openTask?.status;
  useEffect(() => {
    api?.menuState({ task: openStatus !== undefined, running: openStatus === "running" || openStatus === "needs-you" });
  }, [api, openStatus]);
  const menuHandler = useRef(onMenu);
  menuHandler.current = onMenu;
  useEffect(() => api?.onMenu((action) => menuHandler.current(action)), [api]);
  // Cmd+B is no menu shortcut, because a menu would take the key from the Skills editor, where it makes text bold.
  // The window handles it, and leaves it to the editors where it makes text bold.
  const toggleHandler = useRef(toggleSidebar);
  toggleHandler.current = toggleSidebar;
  const shortcutsHandler = useRef(openShortcuts);
  shortcutsHandler.current = () => (shortcutsOpen ? setShortcutsOpen(false) : openShortcuts());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.defaultPrevented) return;
      if (isMac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) return;
      // Cmd+/ opens the keyboard shortcuts from anywhere, the editors included, and closes them again. It's the one
      // key taken with Shift too, as many keyboards have "/" there.
      if (isSlash(e)) {
        e.preventDefault();
        if (!e.repeat) shortcutsHandler.current();
        return;
      }
      const key = e.key.toLowerCase();
      if ((key !== "b" && key !== "k") || e.shiftKey) return;
      // Cmd+K opens the search from anywhere, the composer included, and closes it again.
      if (key === "k") {
        e.preventDefault();
        setShortcutsOpen(false);
        setSearchOpen((open) => !open);
        return;
      }
      if (e.target instanceof Element && e.target.closest(BOLDS)) return;
      e.preventDefault();
      setShortcutsOpen(false);
      toggleHandler.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMac]);
  // The task may be older than the recent list, so it's loaded before the route turns to it. Only the latest click
  // counts, and only while the user hasn't gone elsewhere meanwhile; a task that's gone says so and stays put.
  const routeNow = useRef(route);
  // After the route is shown, not during a render React may throw away.
  useLayoutEffect(() => {
    routeNow.current = route;
  }, [route]);
  const opening = useRef(0);
  const openLoaded = useCallback(
    (id: string, at?: number) => {
      const ticket = ++opening.current;
      const from = routeNow.current;
      loadTask(id).then(
        (found) => {
          if (ticket !== opening.current || routeNow.current !== from) return;
          if (found) setRoute({ name: "task", id, at });
          else setError(t("task.gone"));
        },
        (err: unknown) => ticket === opening.current && report(err),
      );
    },
    [loadTask, report, t],
  );
  useEffect(() => api?.onOpenTask(openLoaded), [api, openLoaded]);
  // A task the search found may be older than the recent list too. One that's in it opens at once, and a click
  // still loading is dropped.
  const openFound = (id: string) => {
    if (!tasks.some((x) => x.id === id)) return openLoaded(id);
    opening.current++;
    setRoute({ name: "task", id });
  };

  const instructionsProject = projects.find((p) => p.id === instructionsFor);
  const skillsProject = route.name === "project" ? projects.find((p) => p.id === skillsFor) : undefined;
  let screen: React.ReactNode;
  if (route.name === "home") {
    screen = (
      <Home
        userName={userName}
        brief={brief}
        onBriefChange={setBrief}
        projectId={homeProjectId}
        onProjectChange={pickProject}
        allowNoProject={noProject}
        projects={projects}
        tasks={tasks}
        onStart={() => {
          if (!noProject && homeProjectId === null) return setDialogOpen(true);
          void start(brief, homeProjectId, files, whenSent());
        }}
        onSaveLater={
          boardOn
            ? () => {
                if (!noProject && homeProjectId === null) return setDialogOpen(true);
                void saveLater(brief, homeProjectId, files, whenSent());
              }
            : undefined
        }
        attach={attach(files, setFiles)}
        onOpenTask={(id) => setRoute({ name: "task", id })}
        onStartSaved={startSaved}
        onNewProject={() => setDialogOpen(true)}
        modelPicker={pickerFor(homeProjectId)}
        skillPicker={skillPickerFor(homeProjectId)}
        offers={newTaskOffers(homeProjectId, [menuAction(t, "project"), menuAction(t, "model")])}
        research={boxResearch}
      />
    );
  } else if (route.name === "projects") {
    screen = (
      <Projects
        projects={projects}
        overviews={overviews}
        onOpen={(id) => setRoute({ name: "project", id })}
        onNew={() => setDialogOpen(true)}
        onMenu={(id) => void openProjectMenu(id)}
        renaming={renamingProject}
        onRenamed={renameProject}
        describing={describingProject}
        onDescribed={describeProject}
      />
    );
  } else if (route.name === "project") {
    const project = projects.find((p) => p.id === route.id);
    screen = project ? (
      <Project
        project={project}
        tasks={tasks}
        brief={projectBrief}
        onBriefChange={setProjectBrief}
        onStart={() =>
          void start(projectBrief, project.id, projectFiles, () => {
            setProjectBrief("");
            setProjectFiles([]);
          })
        }
        onSaveLater={
          boardOn
            ? () =>
                void saveLater(projectBrief, project.id, projectFiles, () => {
                  setProjectBrief("");
                  setProjectFiles([]);
                })
            : undefined
        }
        attach={attach(projectFiles, setProjectFiles)}
        onOpenTask={(id) => setRoute({ name: "task", id })}
        onTaskMenu={(id, rename) => void taskMenu(id, rename)}
        onRenameTask={(id, title) => void api?.tasks.rename(id, title).catch(report)}
        onAddJob={
          sectionOn(current, "jobs")
            ? () => {
                setJobFor(project.id);
                setRoute({ name: "soon", section: "jobs" });
              }
            : undefined
        }
        onBack={() => setRoute({ name: "projects" })}
        onMenu={() => void openProjectMenu(project.id)}
        renaming={renamingProject === project.id}
        onRenamed={(name) => renameProject(project.id, name)}
        describing={describingProject === project.id}
        onDescribed={(description) => describeProject(project.id, description)}
        onEditInstructions={() => setInstructionsFor(project.id)}
        projectAi={
          api && (
            <ProjectAi
              api={api}
              pick={project.modelPick}
              appPick={pick}
              level={current.level}
              onChange={(next) => changeProjectPick(project.id, next)}
            />
          )
        }
        modelPicker={pickerFor(project.id)}
        skillPicker={skillPickerFor(project.id)}
        offers={newTaskOffers(project.id, [menuAction(t, "model")])}
        research={boxResearch}
        folderThere={api ? () => api.projects.folderThere(project.id) : undefined}
        onChooseFolder={() => chooseFolder(project.id)}
        skillsSummary={skillsSummary(project.id)}
        onManageSkills={skillsOn && api ? () => setSkillsFor(project.id) : undefined}
      />
    ) : null;
  } else if (route.name === "task") {
    const task = tasks.find((x) => x.id === route.id);
    const project = task?.projectId ? (projects.find((p) => p.id === task.projectId) ?? null) : null;
    screen =
      task && api ? (
        <ResearchCites key={task.id} api={api} task={task} onError={report}>
          <Task
            api={api}
            task={task}
            project={project}
            folderBusy={tasks.some((t) => t.id !== task.id && t.workdir === task.workdir && t.status === "running")}
            debug={current.debug}
            onAnswer={(answers, files) =>
              claudeGate({ taskId: task.id }, () => api.tasks.answer(task.id, answers, files)).then(
                (sent) => sent !== null,
                (err: unknown) => {
                  report(err);
                  return false;
                },
              )
            }
            onFollowUp={(text, files, research) =>
              claudeGate({ taskId: task.id }, () =>
                api.tasks.followUp(task.id, text, files, ...(research ? [true] : [])),
              ).then(
                (sent) => sent !== null,
                (err: unknown) => {
                  report(err);
                  return false;
                },
              )
            }
            onResearch={(run) => claudeGate({ taskId: task.id }, run).then((next) => next && addTask(next), report)}
            onSaveCopy={() => api.tasks.saveCopy(task.id)}
            onDecide={(decision) =>
              claudeGate({ taskId: task.id, stays: true }, () => api.tasks.decide(task.id, decision))
            }
            onRestore={(path) => api.files.restore(task.id, path)}
            onStop={() => void api.tasks.stop(task.id).catch(report)}
            onResume={() => void claudeGate({ taskId: task.id }, () => api.tasks.resume(task.id)).catch(report)}
            onSummarise={() =>
              claudeGate({ taskId: task.id, stays: true }, () => api.tasks.summarise(task.id)).catch((err: unknown) => {
                report(err);
                return null;
              })
            }
            onRetryShorter={() =>
              void claudeGate({ taskId: task.id, stays: true }, () => api.tasks.retryShorter(task.id)).catch(report)
            }
            onNewTask={() =>
              void api.tasks.continueInNew(task.id).then((next) => {
                addTask(next);
                setRoute({ name: "task", id: next.id });
              }, report)
            }
            onCloseSummaryHint={() => {
              // The hint goes, and the button with the focus in it: the focus goes on to the task's box.
              focusComposer();
              void api.tasks.closeSummaryHint(task.id).then(addTask, report);
            }}
            onStartSaved={(projectId) => void startSaved(task.id, projectId)}
            modelPicker={pickerFor}
            level={current.level}
            onModel={(pick) => api.tasks.setModel(task.id, pick).then(addTask, report)}
            skills={ownSkills}
            makeSkillRow={
              skillsOn && skillFrom(task) !== "none" ? (
                <MakeSkillRow task={task} skills={skills} onMake={() => makeSkillFrom(task.id)} onOpen={openSkill} />
              ) : undefined
            }
            onMakeSkill={skillsOn ? () => makeSkillFrom(task.id) : undefined}
            openAt={route.at}
            onSkill={(skill) => void api.tasks.setSkill(task.id, skill).then(addTask, report)}
            skillOffers={skillOffers}
            projects={projects}
            allowNoProject={quickEdit}
            onNewProject={() => setDialogOpen(true)}
            onMove={(into) => setMove({ taskId: task.id, project: into })}
            onMoveToNew={() => setMoveToNew(task.id)}
            onSaveDraft={(edit) =>
              api.tasks.updateDraft(task.id, edit).then(
                (next) => {
                  addTask(next);
                  return true;
                },
                (err: unknown) => {
                  report(err);
                  return false;
                },
              )
            }
            onMarkReviewed={() => void api.tasks.markReviewed(task.id).then(addTask, report)}
            suggestion={suggestionShown(task, current)}
            onCloseSuggestion={() => {
              const section = task.suggestion?.section;
              if (!section) return;
              // The line goes, and the button with the focus in it: the focus goes on to the task's box.
              focusComposer();
              void api.settings.update({ suggestionsClosed: [section] }).then((next) => onSettings?.(next), report);
            }}
            onOpenProject={() => project && setRoute({ name: "project", id: project.id })}
            onOpenSettings={(ai) => setRoute({ name: "settings", group: "accounts", ...(ai ? { ai } : {}) })}
            onError={report}
            // Recent tasks are renamed in the sidebar; with the sidebar hidden, here.
            renaming={renaming === task.id && (sidebarHidden || !tasks.slice(0, RECENT).some((x) => x.id === task.id))}
            onRenamed={(title) => {
              setRenaming(null);
              if (title && title !== task.title) void api.tasks.rename(task.id, title).catch(report);
            }}
          />
        </ResearchCites>
      ) : null;
  } else if (route.name === "profile") {
    screen = <Profile api={api} settings={current} onSaved={(next) => onSettings?.(next)} />;
  } else if (route.name === "settings") {
    screen = api ? (
      <SettingsScreen
        key={route.visit}
        api={api}
        group={route.group}
        updateAi={route.ai}
        settings={current}
        onChange={(next) => onSettings?.(next)}
        onAbout={() => setRoute({ name: "about", page: "home" })}
        onNews={() => setRoute({ name: "about", page: "news" })}
        onGuide={() => setRoute({ name: "guide", back: route })}
        onShortcuts={openShortcuts}
        onReport={() => setReportOpen(true)}
        update={update}
        onRestart={restartForUpdate}
        onResetApp={() => setResetAppOpen(true)}
        onProjects={() => setRoute({ name: "projects" })}
      />
    ) : null;
  } else if (route.name === "guide") {
    screen = api ? (
      <Guide
        api={api}
        guide={guide}
        settings={current}
        onSettings={(next) => onSettings?.(next)}
        back={cameFrom && cameFromName ? { label: cameFromName, go: () => setRoute(cameFrom) } : undefined}
        onPlace={openPlace}
        onAsk={askAi}
        onShortcuts={openShortcuts}
        onNews={() => setRoute({ name: "about", page: "news" })}
        onError={report}
      />
    ) : null;
  } else if (route.name === "about") {
    screen = api ? (
      <About
        api={api}
        page={route.page}
        onPage={(page) => setRoute({ name: "about", page })}
        onSettings={() => setRoute({ name: "settings" })}
      />
    ) : null;
  } else if (route.section === "skills" && api) {
    screen = (
      <Skills
        api={api}
        tasks={tasks}
        projects={projects}
        settings={current}
        onSettings={(next) => onSettings?.(next)}
        edits={skillEdits}
        openFirst={skillToOpen}
        onOpenedFirst={clearSkillToOpen}
        onOpenTask={(id, at) => void openLoaded(id, at)}
      />
    );
  } else if (route.section === "jobs" && api && sectionStillOn) {
    screen = (
      <Jobs
        api={api}
        projects={projects}
        tasks={tasks}
        newFor={jobFor}
        onNewHandled={clearJobFor}
        onOpenTask={(id) => setRoute({ name: "task", id })}
        onError={report}
      />
    );
  } else if (route.section === "board" && api && sectionStillOn) {
    screen = (
      <Board
        api={api}
        tasks={tasks}
        projects={projects}
        settings={current}
        onSettings={(next) => onSettings?.(next)}
        allowNoProject={quickEdit}
        onOpenTask={(id) => setRoute({ name: "task", id })}
        onTaskChanged={addTask}
        onSavedForLater={savedForLater}
        onTaskMenu={(id, rename) => void taskMenu(id, rename)}
        onError={report}
        skills={skills}
      />
    );
  } else {
    screen = <Soon section={sectionTitle[route.section]} />;
  }

  // The sidebar, in place or, from the rail, over the page.
  const sidebar = (pinned: boolean) => (
    <Sidebar
      onCollapse={toggleSidebar}
      pinned={pinned}
      current={section}
      onNavigate={navigate}
      showSection={(key) => sectionOn(current, key)}
      userName={userName}
      isMac={isMac}
      tasks={tasks}
      openTaskId={route.name === "task" ? route.id : null}
      onOpenTask={(id) => setRoute({ name: "task", id })}
      onTaskMenu={(id, rename) => void taskMenu(id, rename)}
      onRenameTask={(id, title) => void api?.tasks.rename(id, title).catch(report)}
      // Over the page, a task is renamed in its header, as with the sidebar hidden: the sidebar may close meanwhile.
      renaming={pinned ? renaming : null}
      // So the task opens first, to be renamed in its header.
      onRenamingChange={(id) => {
        if (id && !pinned) setRoute({ name: "task", id });
        setRenaming(id);
      }}
      search={
        api && {
          api,
          projects,
          recent: tasks,
          onOpenTask: openFound,
          onOpenProject: (id) => setRoute({ name: "project", id }),
          onOpenArticle: openFoundArticle,
        }
      }
      update={readyUpdate}
    />
  );
  return (
    <div className={`app${sidebarHidden ? " side-hidden" : ""}${isMac ? " mac" : ""}`}>
      {sidebarHidden ? (
        <SidebarRail
          current={section}
          onNavigate={navigate}
          showSection={(key) => sectionOn(current, key)}
          userName={userName}
          isMac={isMac}
          onExpand={toggleSidebar}
          onSearch={() => setSearchOpen(true)}
          update={readyUpdate}
        >
          {sidebar(false)}
        </SidebarRail>
      ) : (
        sidebar(true)
      )}
      <GuideContext.Provider value={api ? openArticle : null}>
        {screen ?? <main className="main" />}
      </GuideContext.Provider>
      <div className="toasts">
        {error && (
          <div className="toast" role="alert">
            <span className="grow">{error}</span>
            <button type="button" className="iconbtn" aria-label={t("common.dismiss")} onClick={() => setError(null)}>
              <Icon name="close" />
            </button>
          </div>
        )}
        {/* Always there and empty until a task is saved, so screen readers announce the message when it comes. */}
        <div role="status">
          {savedId && (
            <SavedToast
              key={savedId}
              onOpen={() => {
                setSavedId(null);
                openFound(savedId);
              }}
              onClose={closeSaved}
            />
          )}
          {movedTo && (
            <SavedToast
              key={movedTo.taskId}
              text={t("move.done", { project: movedTo.project.name })}
              action={t("menu.reveal")}
              onOpen={() => {
                setMovedTo(null);
                void api?.tasks.reveal(movedTo.taskId).catch(report);
              }}
              onClose={closeMoved}
            />
          )}
          {shown && shown.place === route && (
            <SavedToast
              icon="book-2"
              stays
              text={t("guide.toast", { title: shown.entry.title[lang] })}
              action={t("guide.toast.back")}
              onOpen={() => {
                setShown(null);
                // Another article may have been opened since.
                if (article !== shown.entry.id) guide.open(shown.entry.id);
                setRoute(shown.from);
              }}
              onClose={closeShown}
            />
          )}
        </div>
      </div>
      {api && instructionsProject && (
        <ProjectInstructionsDialog
          key={instructionsProject.id}
          project={instructionsProject}
          onSave={async (instructions) =>
            updateProject(await api.projects.update(instructionsProject.id, { instructions }))
          }
          onClose={() => setInstructionsFor(null)}
        />
      )}
      {api && skillsProject && (
        <ProjectSkillsDialog
          key={skillsProject.id}
          project={skillsProject}
          skills={skills}
          level={current.level}
          onSetOn={async (skill, on) => {
            skillsRead.current++;
            const place = await api.skills.setOn(skill.id, skillsProject.id, on);
            // Again once it's saved: a list read while it was saving may not have it either.
            skillsRead.current++;
            setSkills((list) =>
              list.map((s) => {
                if (s.id !== skill.id) return s;
                const { only: _only, off: _off, ...rest } = s;
                return { ...rest, ...place };
              }),
            );
            return place;
          }}
          onNew={() => openSkill(skillEdits.start({ only: [skillsProject.id] }).id)}
          onEdit={(skill) => openSkill(skill.id)}
          onClose={() => setSkillsFor(null)}
        />
      )}
      <MakeSkillDialog
        task={makeSkillTask}
        held={makeSkillTask && skillEdits.busyWith()}
        onWrite={(keep) => makeSkillTask && writeSkillFrom(makeSkillTask, keep)}
        onOpenDraft={() => {
          setMakeSkillOf(null);
          skillEdits.open(NEW_SKILL);
          openSkill(NEW_SKILL);
        }}
        onClose={() => setMakeSkillOf(null)}
      />
      {api && (
        <SearchDialog
          api={api}
          open={searchOpen}
          onOpenChange={setSearchOpen}
          projects={projects}
          recent={tasks}
          onOpenTask={openFound}
          onOpenProject={(id) => setRoute({ name: "project", id })}
          onOpenArticle={openFoundArticle}
        />
      )}
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} isMac={isMac} />
      {api && <ReportDialog api={api} open={reportOpen} detailed={current.debug} onOpenChange={setReportOpen} />}
      {api && stage !== "stable" && (
        <WelcomeCard
          stage={stage}
          open={welcoming}
          onClose={closeWelcome}
          onReport={() => {
            closeWelcome();
            setReportOpen(true);
          }}
        />
      )}
      {api && (
        <AppResetDialog
          api={api}
          open={resetAppOpen}
          onClose={() => setResetAppOpen(false)}
          // The settings of a new install: Root shows setup again in place of the app.
          onDone={(fresh) => {
            setResetAppOpen(false);
            onSettings?.(fresh);
          }}
        />
      )}
      {api && (
        <ProjectResetDialog
          api={api}
          project={projects.find((p) => p.id === resetFor) ?? null}
          onClose={() => setResetFor(null)}
          onDone={(p, taskIds) => projectWasReset(p.id, taskIds)}
        />
      )}
      {api && (
        <NewProjectDialog
          api={api}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          onCreated={(p) => {
            addProject(p);
            pickProject(p.id);
          }}
        />
      )}
      {api && (
        <NewProjectDialog
          api={api}
          open={moveToNew !== null}
          onOpenChange={(open) => !open && setMoveToNew(null)}
          onCreated={(project) => {
            addProject(project);
            if (moveToNew) setMove({ taskId: moveToNew, project });
          }}
        />
      )}
      {api && (
        <MoveDialog
          api={api}
          move={move}
          onClose={() => setMove(null)}
          onMoved={(task, project) => {
            addTask(task);
            setMove(null);
            setSavedId(null);
            setMovedTo({ taskId: task.id, project });
          }}
        />
      )}
    </div>
  );
}
