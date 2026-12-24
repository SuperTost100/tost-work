import { Menu } from "@base-ui/react/menu";
import {
  type DragEvent,
  type MouseEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Clipped } from "@/components/Clipped";
import { fileName } from "@/components/FileLine";
import { GuideHelp } from "@/components/GuideHelp";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { ModelPicker } from "@/components/ModelPicker";
import { DraftNote, MakeBox, Skeleton } from "@/components/SkillAi";
import { FromTaskNote, SimilarSkill, SourceCard, TaskBox } from "@/components/SkillFromTask";
import { askFor, SkillTrial } from "@/components/SkillTrial";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { useConfirm } from "@/lib/useConfirm";
import { draftOf, NEW_SKILL, type SkillEdits, type SkillWay } from "@/lib/useSkillEdits";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import { keysOf, moveMarks } from "../../../shared/draftMarks";
import {
  DEFAULT_SETTINGS,
  LEVELS,
  livePlaces,
  type Project,
  type Settings,
  SKILL_VIEWS,
  type Skill,
  type SkillDraft,
  type SkillPlace,
  type SkillVersion,
  type SkillView,
  sameDraft,
  type Task,
  trimSteps,
} from "../../../shared/model";
import type { ModelPick } from "../../../shared/modelChoice";
import { atLeast, SKILL_FILES_MAX, TRIAL_FILES_MAX, type Trial } from "../../../shared/skillAi";
import { holds, markedLines, type SkillSource } from "../../../shared/skillFromTask";

const sameFiles = (a: string[], b: string[]) => a.length === b.length && a.every((name) => b.includes(name));
const byTitle = (a: Skill, b: Skill) => a.title.localeCompare(b.title);

/** The box beside a project in the menu, ticked while the skill is kept there. */
const Tick = () => (
  <span className="mtick" aria-hidden="true">
    <Menu.CheckboxItemIndicator className="mtick-on">
      <Icon name="check" />
    </Menu.CheckboxItemIndicator>
  </span>
);

/** The name a task records when it reads a skill: its id, the folder's name, or @ and the folder's for a guide. */
export const usedName = (s: Skill) => s.id;

/**
 * Skills, as in the mockup: the list, the open skill's editor and a side column. A skill is a SKILL.md folder in
 * Documents/Tost Work/Skills; "When to use it" is its description, which the agent reads to pick it. The guides Tost
 * Work comes with are listed under them, read-only, and Duplicate makes an editable copy. The skills of one project
 * have a group of their own, under the project's name, and the ones of several projects share another.
 */
export function Skills({
  api,
  tasks = [],
  projects = [],
  settings = DEFAULT_SETTINGS,
  onSettings,
  openFirst = null,
  onOpenedFirst,
  onOpenTask,
  edits,
}: {
  api: TostWorkApi;
  /** What's typed and not saved, kept above this page (useSkillEdits). */
  edits: SkillEdits;
  tasks?: Task[];
  projects?: Project[];
  /** The level, for the Markdown view and, from Intermediate, keeping a skill in some projects only. */
  settings?: Pick<Settings, "level" | "skillView">;
  onSettings?: (settings: Settings) => void;
  /** The skill to open first, such as one just made from a project's skills card. */
  openFirst?: string | null;
  /** Called once that skill is open, so a later visit opens where the user left off. */
  onOpenedFirst?: () => void;
  /** Opens the task a draft comes from (#165), at one of its messages or at its end. */
  onOpenTask?: (id: string, at?: number) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const lang = useContext(LanguageContext);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { openId } = edits;
  // A project removed meanwhile no longer counts for the new skill, as for the saved ones.
  const [fresh = null] = edits.fresh ? livePlaces([edits.fresh], new Set(projects.map((p) => p.id))) : [];
  const mine = (skills ?? []).filter((s) => !s.builtIn);
  const everywhere = mine.filter((s) => !s.only);
  const guides = (skills ?? []).filter((s) => s.builtIn);
  // The projects that have skills of their own, in the order the projects are listed.
  const ownGroups = projects
    .map((p) => ({ project: p, skills: mine.filter((s) => s.only?.length === 1 && s.only[0] === p.id) }))
    .filter((g) => g.skills.length > 0);
  const inSome = mine.filter((s) => (s.only?.length ?? 0) > 1);
  const isNew = openId === NEW_SKILL && fresh !== null;
  const open = isNew ? fresh : (skills?.find((s) => s.id === openId) ?? null);
  const edit = open && edits.of(open);
  const draft = edit?.draft ?? null;
  const setDraft = (patch: Partial<SkillDraft>) =>
    open && edits.change(open, (e) => ({ draft: { ...e.draft, ...patch } }));
  // The marks follow their lines as the text changes, in the formatted view and in the Markdown alike.
  const setSteps = (steps: string) =>
    open &&
    edits.change(open, (e) => ({
      draft: { ...e.draft, steps },
      marks: e.marks.length ? moveMarks(keysOf(e.draft.steps), keysOf(steps), e.marks) : e.marks,
    }));
  const changed = (s: Skill) => !s.builtIn && !sameDraft(edits.of(s).draft, draftOf(s));
  const dirty = open !== null && (changed(open) || (isNew && open.files.length > 0));
  // "What to do" formatted or as its Markdown, the same draft either way. Beginner has the formatted view only. The
  // choice changes at once and is saved behind it, so the next skill opens in it too.
  const switchable = settings.level !== "beginner";
  const [chosenView, setChosenView] = useState<SkillView>(settings.skillView);
  const view = switchable ? chosenView : "formatted";
  const pickView = (next: SkillView) => {
    if (next === view) return;
    setChosenView(next);
    void api.settings.update({ skillView: next }).then(onSettings, (err: unknown) => setError(errorText(err)));
  };
  // How many lines the formatted view shows grey, as the open skill's editor counts them.
  const [raw, setRaw] = useState({ id: "", lines: 0 });
  const rawLines = raw.id === openId ? raw.lines : 0;

  // From Advanced the box offers the AI to write with, starting on Thorough as below it.
  const [writePick, setWritePick] = useState<ModelPick>({ preset: "thorough" });
  // The description typed on the page's invitation, before there's a skill to hold it.
  const [invited, setInvited] = useState("");

  // A trial of the open skill's draft (#162), in the side column: whether it's open and for which skill, the files, the
  // request and the AI it starts with, the trial started last, and what it ran with, to tell when the skill changed
  // since. The request follows the number of files until the user changes it (null).
  const [trialOpen, setTrialOpen] = useState(false);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [trialFiles, setTrialFiles] = useState<string[]>([]);
  const [trialAsk, setTrialAsk] = useState<string | null>(null);
  const [trialPick, setTrialPick] = useState<ModelPick>({ preset: "balanced" });
  const [trialError, setTrialError] = useState<string | null>(null);
  const [trialStarting, setTrialStarting] = useState(false);
  const [trialRan, setTrialRan] = useState<{ draft: SkillDraft; files: string[]; on: string } | null>(null);
  const trialFor = useRef<string | null>(null);
  const trialId = useRef<string | null>(null);
  // Counts the times the trial was closed, so a start that answers after its trial closed is dropped.
  const trialSession = useRef(0);
  // The last state of each trial, kept as it comes, since the first ones can arrive before `start` answers.
  const trialSeen = useRef(new Map<string, Trial>());
  const closeTrial = useCallback(() => {
    const id = trialId.current;
    // A start still on its way belongs to the session that closes: Start is free again at once.
    trialSession.current++;
    setTrialStarting(false);
    trialId.current = null;
    trialFor.current = null;
    trialSeen.current.clear();
    if (id) void api.trials.discard(id);
    setTrialOpen(false);
    setTrial(null);
    setTrialFiles([]);
    setTrialAsk(null);
    setTrialError(null);
    setTrialRan(null);
  }, [api]);
  useEffect(
    () =>
      api.trials.onChange((changed) => {
        trialSeen.current.set(changed.id, changed);
        if (changed.id === trialId.current) setTrial(changed);
      }),
    [api],
  );
  // Leaving Skills ends the trial: its result goes, as it does when the user leaves the skill.
  useEffect(() => closeTrial, [closeTrial]);

  // The new skill can open from outside this page, as from a task's menu: another skill's trial ends then too.
  useEffect(() => {
    if (openId === NEW_SKILL && trialFor.current !== null && trialFor.current !== NEW_SKILL) closeTrial();
  }, [openId, closeTrial]);

  // The task the open draft comes from, once it's known to be gone. The recent ones are here; an older one is asked for.
  const fromId = edit?.from?.taskId;
  const listed = tasks.some((x) => x.id === fromId);
  const [goneTask, setGoneTask] = useState<string | null>(null);
  useEffect(() => {
    if (!fromId || listed) return setGoneTask(null);
    let alive = true;
    api.tasks.get(fromId).then(
      (task) => alive && setGoneTask(task ? null : fromId),
      () => alive && setGoneTask(fromId),
    );
    return () => {
      alive = false;
    };
  }, [api, fromId, listed]);
  const openTaskOf = fromId && goneTask !== fromId && onOpenTask ? (at?: number) => onOpenTask(fromId, at) : undefined;
  /** The message a marked line comes from, while its card is open. */
  const [source, setSource] = useState<{ source: SkillSource; mark: HTMLElement } | null>(null);

  const { open: openSkill, clearAlready } = edits;
  const show = useCallback(
    (skill: Skill | null) => {
      // Another skill ends the trial; the same one, saved or restored, keeps it.
      if ((skill?.id ?? null) !== trialFor.current) closeTrial();
      clearAlready();
      openSkill(skill?.id ?? null);
    },
    [closeTrial, clearAlready, openSkill],
  );
  // What the user typed in the skill they leave stays, and one they didn't touch is forgotten: a new skill left empty
  // goes, and a saved one shows what's on the disk next time.
  const go = (skill: Skill | null) => {
    if (open && open.id !== skill?.id && !edits.kept(open)) edits.drop(open.id);
    show(skill);
  };

  // Each list asked for takes the next number, so one that comes back after a newer one is dropped.
  const listing = useRef(0);
  // Read when the first list arrives: the skill asked for then, which the effect below doesn't wait on.
  const first = useRef({ id: openFirst, done: onOpenedFirst, edits });
  first.current = { id: openFirst, done: onOpenedFirst, edits };
  /** Opens a skill once the first list is there. */
  const settle = useCallback(
    (list: Skill[]) => {
      const { id, done, edits } = first.current;
      // A new skill left empty goes, unless it's the one asked for.
      let made = edits.fresh;
      if (made && id !== NEW_SKILL && !edits.kept(made)) {
        edits.drop(NEW_SKILL);
        made = null;
      }
      // The skill asked for, else the one that was open, else the user's own first, saved or new; with none yet, the page
      // invites them to make one.
      const find = (wanted: string | null) => (wanted === NEW_SKILL ? made : list.find((s) => s.id === wanted));
      const next = find(id) ?? find(edits.openNow()) ?? list.find((s) => !s.builtIn) ?? made;
      // The new skill already on screen keeps the line that says there's one already.
      if (next?.id !== NEW_SKILL || edits.openNow() !== NEW_SKILL) show(next);
      if (id) done?.();
    },
    [show],
  );
  /** Reads the list and opens a skill from it. Returns what drops the answer when it's no longer wanted. */
  const load = useCallback(() => {
    let alive = true;
    const mine = ++listing.current;
    api.skills.list().then(
      (list) => {
        if (!alive || mine !== listing.current) return;
        setSkills(list);
        settle(list);
      },
      (err: unknown) => alive && setError(errorText(err)),
    );
    return () => {
      alive = false;
    };
  }, [api, settle]);
  const { ready } = edits;
  useEffect(() => (ready ? load() : undefined), [ready, load]);
  // A save that ended after Skills was left and opened again: the open skill isn't in the list read before it.
  const missing = !!skills && !!openId && openId !== NEW_SKILL && !skills.some((s) => s.id === openId);
  useEffect(() => (missing ? load() : undefined), [missing, load]);

  // The versions of the open skill, again after each save or restore.
  const version = open?.version ?? 0;
  useEffect(() => {
    let alive = true;
    if (!openId || openId.startsWith("@") || version === 0) {
      setVersions([]);
      return;
    }
    api.skills.history(openId).then(
      (list) => alive && setVersions(list),
      () => alive && setVersions([]),
    );
    return () => {
      alive = false;
    };
  }, [api, openId, version]);

  // Unsaved changes ask first, so an earlier version can't take their place without a word.
  const mayLose = () =>
    confirm({
      message: t("skills.discard"),
      detail: t("skills.discardDetail"),
      yes: t("skills.discardYes"),
      danger: true,
    });
  const put = (skill: Skill, replacing = openId) => {
    setSkills((list) => {
      const rest = (list ?? []).filter((s) => s.id !== replacing && s.id !== skill.id);
      return [...rest.filter((s) => !s.builtIn), skill].sort(byTitle).concat(rest.filter((s) => s.builtIn));
    });
  };
  const run = async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorText(err));
    }
  };

  // The new skill, or the one that's already there while it holds something.
  const create = (way: SkillWay = "ai", describe = "") => {
    if (open && open.id !== NEW_SKILL && !edits.kept(open)) edits.drop(open.id);
    if (trialFor.current !== NEW_SKILL) closeTrial();
    setInvited("");
    return edits.start({ way, describe });
  };
  const save = () => {
    if (!open || !draft?.title.trim() || edits.saving) return;
    const { id, files, only } = open;
    const from = edits.of(open).from;
    void run(async () => {
      const saved = await edits.save(open, draft, () =>
        id === NEW_SKILL
          ? api.skills.create(draft.title, {
              description: draft.description,
              steps: draft.steps,
              files,
              ...(only ? { only } : {}),
              ...(from ? { task: from.taskId } : {}),
            })
          : from?.update
            ? api.skills.save(id, draft, undefined, { task: from.taskId, base: from.update.base })
            : api.skills.save(id, draft),
      );
      put(saved, id);
      // A new name moves the skill to a new folder: its trial goes with it, and the files it ran with are the copies now.
      if (trialFor.current === id) {
        trialFor.current = saved.id;
        setTrialRan((ran) => ran && (sameFiles(ran.files, files) ? { ...ran, files: saved.files } : ran));
      }
    });
  };
  const deleteNew = () =>
    void run(async () => {
      const sure = await confirm({
        message: t("skills.newDelete"),
        detail: t("skills.newDeleteDetail"),
        yes: t("delete.yes"),
        danger: true,
      });
      if (!sure) return;
      edits.drop(NEW_SKILL);
      if (edits.openNow() === NEW_SKILL) show(mine[0] ?? null);
    });
  const pickOf = () => (atLeast(settings.level, "advanced") ? writePick : undefined);
  // The fields as they were before the AI filled them, and the description still in the box.
  const discardDraft = () =>
    open &&
    edits.change(open, (e) => ({
      draft: e.before ?? draftOf(open),
      before: null,
      note: null,
      redo: false,
      filled: e.filled + 1,
      marks: [],
      from: e.from && { ...e.from, similar: null },
    }));
  // The draft's new rules go into the similar skill the user has (#165), as it's on the disk now with what they typed in
  // it. Discarding them puts that skill back, read again in case it changed meanwhile, and the draft with it.
  const updateSimilar = (id: string) =>
    void run(async () => {
      const list = await api.skills.list();
      setSkills(list);
      const into = list.find((s) => s.id === id);
      if (!into) throw new Error(t("error.skillGone"));
      // Meanwhile the user may have kept the draft as a new skill, or deleted it.
      if (edits.similarNow() !== id) return;
      const done = await edits.update(into, {
        nothing: t("fromTask.nothingNew", { name: into.title }),
        pending: t("fromTask.pending"),
        movedOn: t("fromTask.movedOn"),
      });
      if (done === "done" && trialFor.current === NEW_SKILL) closeTrial();
    });
  const discardUpdate = () => {
    if (!open) return;
    edits.discardUpdate(open);
    load();
  };
  // The trial runs the skill as it is on screen, unsaved changes included, and replaces the one before. The AI counts
  // from Advanced only, as the main process checks again.
  const trialAskNow = trialAsk ?? t(askFor(trialFiles.length));
  const startTrial = () => {
    // While the AI writes the skill, the draft on screen isn't the one it's writing.
    if (!open || !draft || trialStarting || edits.writing?.id === open.id) return;
    const session = trialSession.current;
    const ran = {
      draft,
      files: open.files,
      on: dirty || version === 0 ? t("trial.unsaved") : t("trial.version", { n: String(version) }),
    };
    const before = trialId.current;
    trialId.current = null;
    if (before) void api.trials.discard(before);
    setTrial(null);
    setTrialError(null);
    setTrialStarting(true);
    api.trials
      .start({
        // A new skill has no folder yet, so its files come by path.
        ...(isNew ? { skillId: null, skillFiles: open.files } : { skillId: open.id }),
        draft,
        files: trialFiles,
        ask: trialAskNow.trim(),
        ...(atLeast(settings.level, "advanced") ? { pick: trialPick } : {}),
      })
      .then(
        (started) => {
          // The user left the skill or closed the trial meanwhile: nothing will show this one. A new name for the skill
          // keeps it.
          if (trialSession.current !== session) return void api.trials.discard(started.id);
          trialId.current = started.id;
          setTrial(trialSeen.current.get(started.id) ?? started);
          setTrialRan(ran);
        },
        (err: unknown) => trialSession.current === session && setTrialError(errorText(err)),
      )
      // Only for its own session: a closed one's start that ends late leaves a newer one's start alone.
      .finally(() => trialSession.current === session && setTrialStarting(false));
  };
  const toggleTrial = () => {
    if (trialOpen) return closeTrial();
    trialFor.current = openId;
    // A draft from a task starts with the files that task was given.
    setTrialFiles((edit?.from?.files ?? []).slice(0, TRIAL_FILES_MAX));
    setTrialOpen(true);
  };
  // One copy per click: a second click while the first is on its way does nothing.
  const [duplicating, setDuplicating] = useState(false);
  const copying = useRef(false);
  const duplicate = (guide: Skill) => {
    if (copying.current) return;
    copying.current = true;
    setDuplicating(true);
    void run(async () => {
      const copy = await api.skills.duplicate(guide.id);
      put(copy, null);
      go(copy);
    }).finally(() => {
      copying.current = false;
      setDuplicating(false);
    });
  };
  const importSkill = (dropped: File[] = []) =>
    void run(async () => {
      // One at a time, as the folder takes them one at a time; the last one in opens. One that can't come in doesn't
      // stop the others: the error names it.
      let last: Skill | null = null;
      const failed: string[] = [];
      for (const file of dropped.length ? dropped : [undefined]) {
        try {
          const skill = await api.skills.import(file);
          if (!skill) continue;
          put(skill, null);
          last = skill;
        } catch (err) {
          if (!file) throw err;
          failed.push(`${file.name}: ${errorText(err)}`);
        }
      }
      if (last) go(last);
      if (failed.length) setError(failed.join(" · "));
    });
  // Files dragged from the Finder can be dropped anywhere on the page to import them.
  const [dropping, setDropping] = useState(false);
  const carriesFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const dropZone = {
    onDragOver: (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      setDropping(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
    },
    onDrop: (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      setDropping(false);
      importSkill([...e.dataTransfer.files]);
    },
  };
  const restore = (n: number) => {
    if (!open) return;
    void run(async () => {
      if (dirty && !(await mayLose())) return;
      const sure = await confirm({
        message: t("skills.restoreConfirm", { n: String(n) }),
        detail: t("skills.restoreDetail"),
        yes: t("skills.restore"),
        danger: true,
      });
      if (!sure) return;
      const back = await api.skills.restore(open.id, n);
      put(back);
      edits.drop(open.id);
      show(back);
    });
  };
  const addFiles = () =>
    open &&
    void run(async () => {
      if (isNew) {
        const picked = await api.files.pick();
        edits.setFresh({ files: [...new Set([...open.files, ...picked])].slice(0, SKILL_FILES_MAX) });
      } else put(await api.skills.addFiles(open.id));
    });
  // The list and the open skill as they are now, for work that finishes after the user moved on.
  const current = useRef({ skills, openId });
  // Updated once a render is on screen, so a render React drops can't leave its state here.
  useLayoutEffect(() => {
    current.current = { skills, openId };
  });
  // The guides come in the app's language, so a language changed in Settings lists them again. The user's own skills and
  // whatever is typed in the open one stay as they are; an open guide is read-only, so showing it again loses nothing.
  const listedIn = useRef(lang);
  useEffect(() => {
    if (listedIn.current === lang) return;
    listedIn.current = lang;
    let alive = true;
    const mine = ++listing.current;
    api.skills.list().then(
      (list) => {
        if (!alive || mine !== listing.current) return;
        // The first list never came, as this one overtook it: this one is the first.
        if (!current.current.skills) {
          setSkills(list);
          return settle(list);
        }
        const guides = list.filter((s) => s.builtIn);
        setSkills((before) => before && [...before.filter((s) => !s.builtIn), ...guides]);
        const open = guides.find((s) => s.id === current.current.openId);
        if (open) show(open);
      },
      (err: unknown) => alive && setError(errorText(err)),
    );
    return () => {
      alive = false;
    };
  }, [api, lang, show, settle]);
  const remove = (skill: Skill) => {
    void run(async () => {
      const sure = await confirm({
        message: t("skills.removeConfirm", { title: skill.title }),
        detail: t("skills.removeDetail"),
        yes: t("delete.yes"),
        danger: true,
      });
      if (!sure) return;
      await api.skills.remove(skill.id);
      edits.drop(skill.id);
      const rest = (current.current.skills ?? []).filter((s) => s.id !== skill.id);
      // The user may have opened the skill while it was going: then the editor moves to another one.
      const moved = current.current.openId === skill.id;
      // To one of the user's own: a built-in guide isn't where they were working.
      const next = moved ? (rest.find((s) => !s.builtIn) ?? fresh) : null;
      // Set now, not after the render, so another delete finishing in the same moment sees this one.
      current.current = { skills: rest, openId: moved ? (next?.id ?? null) : current.current.openId };
      setSkills((list) => (list ?? []).filter((s) => s.id !== skill.id));
      if (moved) show(next);
    });
  };

  // Rename puts the cursor in the name, which saves with the rest of the skill.
  const nameField = useRef<HTMLInputElement>(null);
  const renameNext = useRef(false);
  const focusName = useCallback((el: HTMLInputElement | null) => {
    nameField.current = el;
    if (el && renameNext.current) {
      renameNext.current = false;
      el.focus();
      el.select();
    }
  }, []);
  // The … button and a right-click open the same menu as a task's in the sidebar.
  const menu = async (skill: Skill) => {
    const action = await api.skills.menu(skill.id);
    if (action === "reveal") void run(() => api.skills.reveal(skill.id));
    else if (action === "export") void run(() => api.skills.exportZip(skill.id));
    else if (action === "delete") remove(skill);
    else if (action === "rename") {
      if (skill.id === openId) {
        nameField.current?.focus();
        nameField.current?.select();
      } else {
        renameNext.current = true;
        go(skill);
      }
    }
  };
  const contextMenu = (skill: Skill) => (e: MouseEvent) => {
    e.preventDefault();
    void menu(skill);
  };

  const used = (s: Skill) => tasks.filter((task) => task.skillsUsed?.includes(usedName(s))).length;
  const usedText = (n: number) =>
    n === 0 ? null : n === 1 ? t("skills.usedOnce") : t("skills.used", { n: String(n) });

  // Where a skill is on: a short line under its name, and the sentence in the side column.
  const nameOf = (id: string) => projects.find((p) => p.id === id)?.name ?? "";
  const where = (skill: Skill): { line: string; body: string } => {
    const listed = (ids: string[]) =>
      new Intl.ListFormat(lang, { type: "conjunction" }).format(
        projects.filter((p) => ids.includes(p.id)).map((p) => p.name),
      );
    if (skill.only && skill.only.length > 1) {
      const names = listed(skill.only);
      const off = skill.only.filter((id) => skill.off?.includes(id));
      const body = t("skills.whereOnlySome", { names });
      return {
        line: t("skills.onlyInProjects", { names }),
        body: off.length ? `${body} ${t("skills.whereOnlySomeOff", { names: listed(off) })}` : body,
      };
    }
    const [one] = skill.only ?? [];
    if (one) {
      const name = nameOf(one);
      return skill.off?.includes(one)
        ? { line: t("skills.onlyInProjectOff", { name }), body: t("skills.whereOnlyOff", { name }) }
        : { line: t("skills.onlyInProject", { name }), body: t("skills.whereOnly", { name }) };
    }
    const offIn = projects.filter((p) => skill.off?.includes(p.id));
    if (offIn.length === 0) return { line: t("skills.everywhere"), body: t("skills.whereOnBody") };
    const on = projects.length - offIn.length;
    const line =
      on === 1
        ? t("skills.oneProject", { n: String(projects.length) })
        : t("skills.someProjects", { on: String(on), n: String(projects.length) });
    if (on === 0) return { line, body: t("skills.whereNowhere") };
    return { line, body: t("skills.whereExcept", { names: listed(offIn.map((p) => p.id)) }) };
  };
  const canPickProjects = LEVELS.indexOf(settings.level) >= LEVELS.indexOf("intermediate") && projects.length > 0;
  // A new place, on the skill in the list, without touching what's typed in the editor.
  const placed = (id: string, place: SkillPlace) =>
    setSkills((list) =>
      (list ?? []).map((s) => {
        if (s.id !== id) return s;
        const { only: _only, off: _off, ...rest } = s;
        return { ...rest, ...place };
      }),
    );
  // Shown at once, so a second project ticked right after the first adds to it. The main process saves in the order
  // asked, a new title included. Once no save is left on its way the skill shows its place as last saved, so a failed
  // one leaves no trace.
  const keeping = useRef(new Map<string, { left: number; saved: SkillPlace }>());
  const keepIn = (skill: Skill, projectIds: string[] | null) => {
    if (skill.id === NEW_SKILL) return edits.setFresh({ only: projectIds ?? undefined });
    const going = keeping.current.get(skill.id) ?? { left: 0, saved: { only: skill.only, off: skill.off } };
    keeping.current.set(skill.id, going);
    going.left++;
    // As it will be saved: a project it already belonged to keeps its switch.
    const off = skill.off?.filter((id) => skill.only?.includes(id) && projectIds?.includes(id));
    placed(skill.id, projectIds ? { only: projectIds, ...(off?.length ? { off } : {}) } : {});
    void run(async () => {
      going.saved = await api.skills.keepIn(skill.id, projectIds);
    }).then(() => {
      if (--going.left > 0) return;
      keeping.current.delete(skill.id);
      placed(skill.id, going.saved);
    });
  };
  const date = (at: string) => new Date(at).toLocaleDateString(lang, { day: "numeric", month: "short" });

  const row = (s: Skill) => (
    <div key={s.id} className={s.id === openId ? "sitem on" : "sitem"}>
      <button
        type="button"
        className="open"
        aria-current={s.id === openId ? "true" : undefined}
        onClick={() => s.id !== openId && go(s)}
        onContextMenu={s.builtIn ? undefined : contextMenu(s)}
      >
        <Clipped className="truncate grow" text={s.title} />
        {changed(s) && (
          <span className="unsaved" role="img" aria-label={t("skills.unsaved")} title={t("skills.unsaved")} />
        )}
        {/* The editor says the version in words, so the list's tag is for the eye only. */}
        {!s.builtIn && (s.version ?? 0) > 0 && (
          <span className="v" aria-hidden="true">
            v{s.version}
          </span>
        )}
      </button>
      {!s.builtIn && (
        <button
          type="button"
          className="more"
          aria-label={t("recent.more", { name: s.title })}
          title={t("recent.more", { name: s.title })}
          onClick={() => void menu(s)}
          onContextMenu={contextMenu(s)}
        >
          <Icon name="more-1" />
        </button>
      )}
    </div>
  );

  const newRow = fresh && (
    <div className={isNew ? "sitem on" : "sitem"}>
      <button
        type="button"
        className="open"
        aria-current={isNew ? "true" : undefined}
        onClick={() => !isNew && go(fresh)}
      >
        <Clipped className="truncate grow" text={edits.of(fresh).draft.title.trim() || t("skills.untitled")} />
        <span className="v stays">{t("skills.draft")}</span>
      </button>
    </div>
  );

  // The box where the user describes a skill to the AI, and what goes with it, at the page's invitation or in a skill
  // with no text yet. From Advanced it offers the AI to write with, and the full list of models at Expert.
  const { writing } = edits;
  const here = writing !== null && writing.id === openId ? writing : null;
  // While the draft's rules go into another skill, the draft stays on screen as it is, read-only.
  const updating = here?.into !== undefined;
  const elsewhere =
    writing && !here ? (writing.id === NEW_SKILL ? fresh : skills?.find((s) => s.id === writing.id)) : null;
  const picker = atLeast(settings.level, "advanced") && (
    <ModelPicker
      api={api}
      pick={writePick}
      level={settings.level}
      full={settings.level === "expert"}
      ariaLabel={t("make.ai")}
      onChange={setWritePick}
    />
  );

  const invite = (
    <div className="col" style={{ paddingTop: 96 }}>
      <div className="hello">
        <h1>{t("skills.emptyTitle")}</h1>
      </div>
      <p className="t2" style={{ fontSize: 15 }}>
        {t("skills.emptyBody")}
      </p>
      <GuideHelp on="skills" />
      <MakeBox
        text={invited}
        onText={setInvited}
        writing={null}
        onWrite={() => edits.write(create("ai", invited), pickOf())}
        onStop={edits.stop}
        error={null}
        picker={picker}
        onByHand={() => create("hand")}
      />
    </div>
  );
  // A skill saved with no text, as well as a new one, starts from the choice of who writes it. It goes by what's saved, so
  // nothing on the page moves while the user types.
  const noted = edit !== null && edit.note !== null && (here === null || updating) && !edit.redo;
  const choosing =
    open !== null &&
    edit !== null &&
    !open.builtIn &&
    here === null &&
    edit.from === null &&
    edit.note === null &&
    !open.description.trim() &&
    !trimSteps(open.steps);
  const boxed =
    (here !== null && !updating) ||
    edit?.redo === true ||
    (choosing && edit.way === "ai") ||
    (edit !== null && edit.from !== null && edit.note === null);
  const from = edit?.from ?? null;
  const similar = noted && isNew && from?.similar ? skills?.find((s) => s.id === from.similar) : undefined;
  const typed = draft !== null && (draft.description.trim() !== "" || trimSteps(draft.steps) !== "");
  // With the AI chosen the fields wait for its text, unless there's already something in them.
  const fields = !(choosing && edit.way === "ai") || typed || (open?.files.length ?? 0) > 0;
  // While the AI writes, the fields show what arrived and are read-only, so its draft can't overwrite a change.
  const arrived = updating ? undefined : here?.fields;

  return (
    <main className={dropping ? "main dropping" : "main"} {...dropZone}>
      {dropping && (
        <div className="dropzone" aria-hidden="true">
          <Icon name="upload-2" />
          {t("skills.drop")}
        </div>
      )}
      <div className="top">
        <span className="crumb">
          <b>{t("nav.skills")}</b>
        </span>
        <span className="grow" />
        {/* With no skills of their own yet, the page's own button makes the first one. */}
        {edits.ready && (mine.length > 0 || fresh) && (
          <button type="button" className="btn" style={{ height: 30 }} onClick={() => create()}>
            <Icon name="add" />
            {t("skills.new")}
          </button>
        )}
      </div>
      {error && (
        <p className="fld-error" role="alert" style={{ margin: "10px 24px 0" }}>
          {error}
        </p>
      )}
      {skills?.length === 0 && !fresh ? (
        <div className="scroll">{invite}</div>
      ) : (
        // Until what a closed window left is back, a new skill started here would take its place.
        ready && (
          <div className={trialOpen && open ? "skills trying" : "skills"}>
            <nav className="slist" aria-label={t("nav.skills")}>
              {newRow}
              {everywhere.map(row)}
              {ownGroups.map((g) => (
                <section key={g.project.id} aria-label={t("skills.onlyIn", { name: g.project.name })}>
                  <h4 className="sgroup">{t("skills.onlyIn", { name: g.project.name })}</h4>
                  {g.skills.map(row)}
                </section>
              ))}
              {inSome.length > 0 && (
                <section aria-label={t("skills.onlyInSome")}>
                  <h4 className="sgroup">{t("skills.onlyInSome")}</h4>
                  {inSome.map(row)}
                </section>
              )}
              {guides.length > 0 && (
                <>
                  <h4 className="sgroup">{t("skills.builtIn")}</h4>
                  {guides.map(row)}
                </>
              )}
              <div className="sep" />
              <button type="button" className="sitem action" onClick={() => importSkill()}>
                <Icon name="upload-2" />
                {t("skills.import")}
              </button>
            </nav>
            {open && draft ? (
              <div className={open.builtIn ? "editor" : "editor own"}>
                <div className="row">
                  <input
                    // A new field for each skill, so Rename from the menu can focus it as it appears.
                    key={open.id}
                    ref={focusName}
                    className={arrived && arrived.title === undefined ? "title-input grow pending" : "title-input grow"}
                    aria-label={t("skills.name")}
                    value={arrived?.title ?? draft.title}
                    title={arrived?.title ?? draft.title}
                    maxLength={200}
                    readOnly={open.builtIn || here !== null}
                    onChange={(e) => setDraft({ title: e.target.value })}
                  />
                  {open.builtIn ? (
                    <button type="button" className="btn dark" disabled={duplicating} onClick={() => duplicate(open)}>
                      <Icon name="copy-2" />
                      {t("skills.duplicate")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      aria-pressed={trialOpen}
                      disabled={here !== null}
                      onClick={toggleTrial}
                    >
                      <Icon name="play" />
                      {t("trial.try")}
                    </button>
                  )}
                  {!open.builtIn && (
                    <button
                      type="button"
                      className="btn dark"
                      disabled={!dirty || edits.saving !== null || !draft.title.trim() || here !== null}
                      onClick={save}
                    >
                      {t("skills.save")}
                    </button>
                  )}
                </div>
                <p className="t3" style={{ marginTop: 4 }}>
                  {open.builtIn
                    ? t("skills.builtInNote")
                    : [
                        isNew && t("skills.draft"),
                        version > 0 && t("skills.version", { n: String(version) }),
                        usedText(used(open)),
                        where(open).line,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                </p>
                {isNew && edits.already && (
                  <p className="already" role="status">
                    {t("skills.already")}
                  </p>
                )}
                {choosing && (
                  <div className="seg way" role="radiogroup" aria-label={t("make.way")}>
                    {(["ai", "hand"] as const).map((way) => (
                      <label key={way}>
                        <input
                          type="radio"
                          className="sr"
                          name="skill-way"
                          checked={edit.way === way}
                          onChange={() => edits.change(open, () => ({ way }))}
                        />
                        <span className={edit.way === way ? "on" : undefined}>
                          {t(way === "ai" ? "make.byAi" : "make.byHand")}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
                {boxed && open && from && (
                  <TaskBox
                    from={from}
                    project={projects.find((p) => p.id === from.projectId)?.name ?? null}
                    writing={here}
                    held={elsewhere !== null}
                    error={edit?.error ?? null}
                    onKeep={(keep) => edits.change(open, (e) => ({ from: e.from && { ...e.from, keep } }))}
                    onWrite={() => edits.write(open, undefined)}
                    onStop={edits.stop}
                  />
                )}
                {boxed && edit && !from && (
                  <MakeBox
                    text={edit.describe}
                    onText={(describe) => edits.change(open, () => ({ describe, error: null }))}
                    writing={here}
                    onWrite={() => edits.write(open, pickOf())}
                    onStop={edits.stop}
                    error={edit.error}
                    picker={picker}
                    hint={
                      elsewhere
                        ? t("make.elsewhere", { title: edits.of(elsewhere).draft.title })
                        : t(typed ? "make.hintReplace" : "make.hint")
                    }
                    held={elsewhere !== null}
                  />
                )}
                {similar && edit && (
                  <SimilarSkill
                    name={similar.title}
                    writing={updating ? here : null}
                    held={elsewhere !== null}
                    error={edit.error}
                    onUpdate={() => updateSimilar(similar.id)}
                    onKeepNew={() =>
                      edits.change(open, (e) => ({ error: null, from: e.from && { ...e.from, similar: null } }))
                    }
                    onStop={edits.stop}
                  />
                )}
                {noted && edit?.note && from && (
                  <FromTaskNote
                    ai={edit.note.ai}
                    from={from}
                    decided={edit.note.decided}
                    // The Markdown view has no marks to click.
                    marked={markedLines(view === "markdown" ? [] : keysOf(draft.steps), edit.marks, from.sources)}
                    stillIn={from.stillIn.filter(
                      (words) =>
                        holds(`${draft.title}\n${draft.description}\n${draft.steps}`, words) &&
                        // Words an updated skill had already aren't that job's.
                        !(from.update && holds(Object.values(from.update.base).join("\n"), words)),
                    )}
                    version={version}
                    latest={versions[0]?.n ?? version}
                    busy={here !== null || edits.saving === open.id}
                    onOpenTask={openTaskOf && (() => openTaskOf())}
                    onRewrite={() => edits.change(open, () => ({ redo: true, error: null }))}
                    onDiscard={from.update ? discardUpdate : discardDraft}
                  />
                )}
                {noted && edit?.note && !from && (
                  <DraftNote
                    ai={edit.note.ai}
                    decided={edit.note.decided}
                    onRewrite={() => edits.change(open, () => ({ redo: true }))}
                    onDiscard={discardDraft}
                  />
                )}
                {fields && (
                  <>
                    <label className="doc-h" htmlFor="skill-when">
                      {t("skills.when")}
                    </label>
                    {arrived && arrived.description === undefined ? (
                      <Skeleton of="when" />
                    ) : (
                      <textarea
                        id="skill-when"
                        className="editable area"
                        rows={2}
                        maxLength={1024}
                        readOnly={open.builtIn || here !== null}
                        placeholder={t("skills.whenHint")}
                        value={arrived?.description ?? draft.description}
                        onChange={(e) => setDraft({ description: e.target.value })}
                      />
                    )}
                    <div className="doc-h steps-h">
                      <span aria-hidden="true">{t("skills.steps")}</span>
                      {switchable && (
                        <div className="seg" role="radiogroup" aria-label={t("skills.view")}>
                          {SKILL_VIEWS.map((v) => (
                            <label key={v}>
                              <input
                                type="radio"
                                className="sr"
                                name="skill-view"
                                checked={view === v}
                                onChange={() => pickView(v)}
                              />
                              <span className={view === v ? "on" : undefined}>
                                {t(v === "formatted" ? "skills.formatted" : "skills.markdown")}
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                    {arrived && arrived.steps === undefined ? (
                      <Skeleton of="steps" />
                    ) : view === "markdown" ? (
                      <textarea
                        id="skill-steps"
                        className="md-plain"
                        aria-label={t("skills.stepsMarkdown")}
                        spellCheck={false}
                        translate="no"
                        readOnly={open.builtIn || here !== null}
                        placeholder={t("skills.stepsHint")}
                        value={arrived?.steps ?? draft.steps}
                        onChange={(e) => setSteps(e.target.value)}
                      />
                    ) : (
                      <>
                        {rawLines > 0 && (
                          <p className="md-note">
                            <Icon name="information" className="md-note-icon" />
                            <span>
                              {switchable
                                ? rawLines === 1
                                  ? t("skills.rawOne")
                                  : t("skills.raw", { n: String(rawLines) })
                                : rawLines === 1
                                  ? t("skills.rawOneBeginner")
                                  : t("skills.rawBeginner", { n: String(rawLines) })}
                              {switchable && (
                                <>
                                  {" "}
                                  <button type="button" className="md-note-open" onClick={() => pickView("markdown")}>
                                    {t("skills.rawOpen")}
                                  </button>
                                </>
                              )}
                            </span>
                          </p>
                        )}
                        {/* A new editor per skill, so undo never reaches into another skill's text. Switching to the
                      Markdown and back starts it again from the draft, which it doesn't change until it's edited. */}
                        <MarkdownEditor
                          key={`${open.id}-${edit?.filled ?? 0}`}
                          id="skill-steps"
                          label={t("skills.steps")}
                          readOnly={open.builtIn || here !== null}
                          placeholder={t("skills.stepsHint")}
                          value={arrived?.steps ?? draft.steps}
                          onChange={setSteps}
                          marks={arrived ? undefined : edit?.marks}
                          markLabel={t("fromTask.source")}
                          onMark={(id, mark) => {
                            const found = from?.sources.find((s) => s.id === id);
                            if (found) setSource((now) => (now?.mark === mark ? null : { source: found, mark }));
                          }}
                          onRawLines={(lines) => setRaw({ id: open.id, lines })}
                          keepRaw
                        />
                      </>
                    )}
                    {!open.builtIn && (
                      <>
                        <div className="doc-h">{t("skills.files")}</div>
                        <div className="outs" style={{ marginTop: 0, flexWrap: "wrap" }}>
                          {open.files.map((name) => (
                            <span className="out" key={name}>
                              <Icon name="file" />
                              {/* A new skill's files are still where they were picked. */}
                              {isNew ? fileName(name) : name}
                              {isNew && (
                                <button
                                  type="button"
                                  aria-label={t("skills.removeFile", { name: fileName(name) })}
                                  title={t("skills.removeFile", { name: fileName(name) })}
                                  disabled={edits.saving === open.id}
                                  onClick={() => edits.setFresh({ files: open.files.filter((f) => f !== name) })}
                                >
                                  <Icon name="close" />
                                </button>
                              )}
                            </span>
                          ))}
                          {!(isNew && open.files.length >= SKILL_FILES_MAX) && (
                            <button
                              type="button"
                              className="tbtn"
                              disabled={edits.saving === open.id}
                              onClick={addFiles}
                            >
                              <Icon name="add" />
                              {t("skills.addFile")}
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div className="editor">{mine.length === 0 ? invite : <p className="t3">{t("skills.pickOne")}</p>}</div>
            )}
            {trialOpen && open && draft ? (
              <aside className="smeta trial" aria-label={t("trial.title")}>
                <SkillTrial
                  api={api}
                  trial={trial}
                  files={trialFiles}
                  taskFiles={from?.files}
                  onFiles={setTrialFiles}
                  ask={trialAskNow}
                  onAsk={setTrialAsk}
                  picker={
                    atLeast(settings.level, "advanced") && (
                      <ModelPicker
                        api={api}
                        pick={trialPick}
                        level={settings.level}
                        full={settings.level === "expert"}
                        ariaLabel={t("trial.ai")}
                        onChange={setTrialPick}
                      />
                    )
                  }
                  stale={
                    trialRan !== null && !(sameDraft(trialRan.draft, draft) && sameFiles(trialRan.files, open.files))
                  }
                  ranOn={trialRan?.on ?? ""}
                  error={trialError}
                  starting={trialStarting || here !== null}
                  onStart={startTrial}
                  onStop={() => trialId.current && void api.trials.stop(trialId.current)}
                  onClose={closeTrial}
                />
              </aside>
            ) : (
              <aside className="smeta">
                <h3>{t("skills.whereOn")}</h3>
                <p>{open ? where(open).body : t("skills.whereOnBody")}</p>
                {open && !open.builtIn && (canPickProjects || open.only) && (
                  <div className="where-acts">
                    <Menu.Root>
                      <Menu.Trigger className="btn" disabled={edits.saving === open.id}>
                        {t("skills.pickProjects")}
                      </Menu.Trigger>
                      <Menu.Portal>
                        <Menu.Positioner sideOffset={6} align="start">
                          {/* It stays open, so several projects can be ticked in one go. */}
                          <Menu.Popup className="menu pick-menu">
                            <Menu.CheckboxItem
                              className="menu-item"
                              checked={!open.only}
                              // Unticked by ticking a project: on nowhere isn't a choice here.
                              disabled={!open.only}
                              onCheckedChange={() => keepIn(open, null)}
                            >
                              <Tick />
                              <span className="name">{t("skills.allProjects")}</span>
                            </Menu.CheckboxItem>
                            {/* Below Intermediate a skill kept in some projects can only go back to every one. */}
                            {canPickProjects && <div className="menu-sep" />}
                            {(canPickProjects ? projects : []).map((p) => {
                              const on = open.only?.includes(p.id) ?? false;
                              const rest = (open.only ?? []).filter((id) => id !== p.id);
                              return (
                                <Menu.CheckboxItem
                                  key={p.id}
                                  className="menu-item"
                                  checked={on}
                                  // The last one stays: "Every project" is the way back.
                                  disabled={on && rest.length === 0}
                                  onCheckedChange={() => keepIn(open, on ? rest : [...rest, p.id])}
                                >
                                  <Tick />
                                  <span className="name">{p.name}</span>
                                </Menu.CheckboxItem>
                              );
                            })}
                          </Menu.Popup>
                        </Menu.Positioner>
                      </Menu.Portal>
                    </Menu.Root>
                  </div>
                )}
                {open && !open.builtIn && versions.length > 0 && (
                  <>
                    <h3>{t("skills.versions")}</h3>
                    <div className="vers">
                      {versions.map((v) => (
                        <div key={v.n} className={v.n === version ? "current" : undefined}>
                          <span className="grow truncate">
                            v{v.n}
                            {v.restoredFrom
                              ? ` · ${t("skills.restoredFrom", { n: String(v.restoredFrom) })}`
                              : v.note
                                ? ` · ${v.note}`
                                : ""}
                          </span>
                          {v.n === version ? (
                            <span className="now">
                              <Icon name="check" />
                              {t("skills.current")}
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="tbtn"
                              aria-label={`${t("skills.restore")} v${v.n}`}
                              title={date(v.at)}
                              onClick={() => restore(v.n)}
                            >
                              {t("skills.restore")}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
                {isNew && (
                  <>
                    <h3>{t("skills.draft")}</h3>
                    <p>{t("skills.draftBody")}</p>
                    <button
                      type="button"
                      className="btn"
                      style={{ marginTop: 10 }}
                      disabled={edits.saving !== null}
                      onClick={deleteNew}
                    >
                      {t("skills.newDeleteButton")}
                    </button>
                  </>
                )}
                {open && !open.builtIn && !isNew && (
                  <>
                    <h3>{t("skills.folder")}</h3>
                    <p className="truncate" title={open.folder}>
                      {open.id}
                    </p>
                    {/* Rename and Delete are in the skill's … menu, as for a task. */}
                    <button
                      type="button"
                      className="btn"
                      style={{ marginTop: 10 }}
                      onClick={() => void run(() => api.skills.reveal(open.id))}
                    >
                      <Icon name="folder-open" />
                      {t("preview.reveal")}
                    </button>
                  </>
                )}
              </aside>
            )}
          </div>
        )
      )}
      <SourceCard
        shown={source}
        onClose={() => setSource(null)}
        onOpenTask={
          openTaskOf &&
          ((at) => {
            setSource(null);
            openTaskOf(at);
          })
        }
      />
    </main>
  );
}
