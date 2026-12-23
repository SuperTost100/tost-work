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
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { ModelPicker } from "@/components/ModelPicker";
import { DraftNote, MakeBox, Skeleton } from "@/components/SkillAi";
import { askFor, SkillTrial } from "@/components/SkillTrial";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { useConfirm } from "@/lib/useConfirm";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import {
  AI_NAME,
  DEFAULT_SETTINGS,
  LEVELS,
  type Project,
  type Settings,
  SKILL_VIEWS,
  type Skill,
  type SkillDraft,
  type SkillPlace,
  type SkillVersion,
  type SkillView,
  type Task,
  trimSteps,
} from "../../../shared/model";
import type { ModelPick } from "../../../shared/modelChoice";
import { atLeast, type SkillPartial, type Trial } from "../../../shared/skillAi";

const draftOf = (s: Skill): SkillDraft => ({ title: s.title, description: s.description, steps: s.steps });
const same = (a: SkillDraft, b: SkillDraft) =>
  a.title.trim() === b.title.trim() &&
  a.description.trim() === b.description.trim() &&
  trimSteps(a.steps) === trimSteps(b.steps);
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
}: {
  api: TostWorkApi;
  tasks?: Task[];
  projects?: Project[];
  /** The level, for the Markdown view and, from Intermediate, keeping a skill in some projects only. */
  settings?: Pick<Settings, "level" | "skillView">;
  onSettings?: (settings: Settings) => void;
  /** The skill to open first, such as one just made from a project's skills card. */
  openFirst?: string | null;
  /** Called once that skill is open, so a later visit opens on the user's first skill again. */
  onOpenedFirst?: () => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const lang = useContext(LanguageContext);
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [draft, setDraft] = useState<SkillDraft | null>(null);
  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const mine = (skills ?? []).filter((s) => !s.builtIn);
  const everywhere = mine.filter((s) => !s.only);
  const guides = (skills ?? []).filter((s) => s.builtIn);
  // The projects that have skills of their own, in the order the projects are listed.
  const ownGroups = projects
    .map((p) => ({ project: p, skills: mine.filter((s) => s.only?.length === 1 && s.only[0] === p.id) }))
    .filter((g) => g.skills.length > 0);
  const inSome = mine.filter((s) => (s.only?.length ?? 0) > 1);
  const open = skills?.find((s) => s.id === openId) ?? null;
  const dirty = open !== null && !open.builtIn && draft !== null && !same(draft, draftOf(open));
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

  // A skill written by the AI (#161): the description in the box, the run while the AI writes, the note over its draft,
  // whether Rewrite brought the box back, and why the last run failed. All of it belongs to the open skill.
  const [describe, setDescribe] = useState("");
  const [writing, setWriting] = useState<{ runId: string; ai: string; fields: SkillPartial } | null>(null);
  const [note, setNote] = useState<{ ai: string; decided: string[]; title: string } | null>(null);
  const [redo, setRedo] = useState(false);
  const [makeError, setMakeError] = useState<string | null>(null);
  // From Advanced the box offers the AI to write with, starting on Thorough as below it.
  const [writePick, setWritePick] = useState<ModelPick>({ preset: "thorough" });
  // Counts the times the AI filled or emptied the fields, so "What to do" starts again from the new text.
  const [filled, setFilled] = useState(0);
  const writingNow = useRef<string | null>(null);
  const stopWriting = useCallback(() => {
    const runId = writingNow.current;
    writingNow.current = null;
    setWriting(null);
    if (runId) void api.skills.stopWriting(runId);
  }, [api]);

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

  // `keepDescription` when the skill opens for the description in the box, as one made from the page's invitation.
  const show = useCallback(
    (skill: Skill | null, keepDescription = false) => {
      stopWriting();
      // Another skill ends the trial; the same one, saved or restored, keeps it.
      if ((skill?.id ?? null) !== trialFor.current) closeTrial();
      if (!keepDescription) setDescribe("");
      setNote(null);
      setRedo(false);
      setMakeError(null);
      setOpenId(skill?.id ?? null);
      setDraft(skill ? draftOf(skill) : null);
    },
    [stopWriting, closeTrial],
  );
  // The fields arrive one by one while the AI writes; leaving Skills stops it, as nothing would take its draft.
  useEffect(
    () =>
      api.skills.onWriting((runId, progress) =>
        setWriting((w) => (w?.runId === runId ? { ...w, ai: progress.ai || w.ai, fields: progress.fields } : w)),
      ),
    [api],
  );
  useEffect(() => stopWriting, [stopWriting]);

  // Each list asked for takes the next number, so one that comes back after a newer one is dropped.
  const listing = useRef(0);
  // Read when the first list arrives: the skill asked for then, which the effect below doesn't wait on.
  const first = useRef({ id: openFirst, done: onOpenedFirst });
  first.current = { id: openFirst, done: onOpenedFirst };
  useEffect(() => {
    let alive = true;
    const mine = ++listing.current;
    api.skills.list().then(
      (list) => {
        if (!alive || mine !== listing.current) return;
        setSkills(list);
        // The skill asked for, else the user's own first; with none yet, the page invites them to make one.
        const asked = first.current.id ? list.find((s) => s.id === first.current.id) : undefined;
        show(asked ?? list.find((s) => !s.builtIn) ?? null);
        if (first.current.id) first.current.done?.();
      },
      (err: unknown) => alive && setError(errorText(err)),
    );
    return () => {
      alive = false;
    };
  }, [api, show]);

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

  // Unsaved changes ask first, so switching skills can't lose them without a word.
  const leave = async () =>
    !dirty ||
    (await confirm({
      message: t("skills.discard"),
      detail: t("skills.discardDetail"),
      yes: t("skills.discardYes"),
      danger: true,
    }));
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

  const create = () =>
    void run(async () => {
      if (!(await leave())) return;
      const skill = await api.skills.create(t("skills.untitled"));
      // Skills was left while it was being made: nothing will show it.
      if (!mounted.current) return dropBlank(skill);
      adopt(skill);
      put(skill, null);
      show(skill);
    });
  const save = () => {
    if (!open || !draft?.title.trim()) return;
    setSaving(true);
    void run(async () => {
      const saved = await api.skills.save(open.id, draft);
      if (blank.current?.id === open.id) blank.current = null;
      put(saved);
      // A new name moves the skill to a new folder: its trial goes with it.
      if (trialFor.current === open.id) trialFor.current = saved.id;
      show(saved);
    }).finally(() => setSaving(false));
  };
  // The take-back on its way, if any, and the skill it's for.
  const takingBack = useRef<{ id: string; done: Promise<void> } | null>(null);
  /**
   * The skill the invitation made, taken back when its attempt ends with no draft: nothing is kept until Save. Only while
   * it's still as it was made, so a file added to it meanwhile keeps it.
   */
  const takeBack = (made: Skill): Promise<void> => {
    // A failure shows here, so the promise never rejects: a write asked for meanwhile waits for it, then writes into
    // this skill if it stayed, or into a new one.
    const done = removeBlank(made).catch((err: unknown) => setError(errorText(err)));
    const going = { id: made.id, done };
    takingBack.current = going;
    return done.finally(() => {
      if (takingBack.current === going) takingBack.current = null;
    });
  };
  const removeBlank = async (made: Skill) => {
    // The AI was asked again on it in the meantime: that attempt decides.
    if (writingNow.current && current.current.openId === made.id) return;
    // The main process checks it's still as it was made, after any save or file addition already on its way.
    if (!(await api.skills.removeIfBlank(made.id, made.title))) return;
    if (blank.current?.id === made.id) blank.current = null;
    const wasOpen = current.current.openId === made.id;
    current.current = {
      skills: (current.current.skills ?? []).filter((s) => s.id !== made.id),
      openId: wasOpen ? null : current.current.openId,
    };
    setSkills((list) => (list ?? []).filter((s) => s.id !== made.id));
    // Back to the invitation, with the description and the reason it failed still there.
    if (wasOpen) {
      setOpenId(null);
      setDraft(null);
    }
  };
  /**
   * The skill "New skill" or the invitation made, until it's saved. Its folder exists from the start, so one the user
   * leaves as it was made is taken back, as the invitation's is when the AI writes nothing: empty skills don't pile up.
   */
  const blank = useRef<Skill | null>(null);
  const mounted = useRef(true);
  const dropBlank = (made: Skill) => {
    // Out of the list at once, so it can't be opened again while it goes, and back in if it turns out not to be empty.
    setSkills((list) => list?.filter((s) => s.id !== made.id) ?? list);
    api.skills.removeIfBlank(made.id, made.title).then(
      async (gone) => {
        if (gone) return;
        const back = (await api.skills.list()).find((s) => s.id === made.id);
        if (back && mounted.current) put(back, null);
      },
      (err: unknown) => mounted.current && setError(errorText(err)),
    );
  };
  const adopt = (made: Skill) => {
    const before = blank.current;
    blank.current = made;
    if (before && before.id !== made.id) dropBlank(before);
  };
  // Another skill opened: the one made before goes if it's still empty.
  useEffect(() => {
    const made = blank.current;
    if (made && openId !== made.id) {
      blank.current = null;
      dropBlank(made);
    }
  });
  // Leaving Skills does the same.
  const dropOnLeave = useRef(dropBlank);
  dropOnLeave.current = dropBlank;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const made = blank.current;
      blank.current = null;
      if (made) dropOnLeave.current(made);
    };
  }, []);
  /**
   * Has the AI write the open skill from the description, or with none open, as on the page's invitation, makes a new
   * skill to write into first. The draft fills the editor and nothing is saved until Save. A name the user typed
   * before stays theirs.
   */
  const write = () => {
    const words = describe.trim();
    if (!words || writingNow.current) return;
    const runId = crypto.randomUUID();
    writingNow.current = runId;
    setMakeError(null);
    setWriting({ runId, ai: "", fields: {} });
    void (async () => {
      let made: Skill | null = null;
      let drafted = false;
      try {
        let target = open;
        const going = takingBack.current;
        if (target && going?.id === target.id) {
          // The skill a failed write made is being taken back: once that's done, it's the one to write into only if it
          // stayed.
          await going.done;
          if (writingNow.current !== runId) return;
          const stayed = current.current.openId === going.id;
          target = stayed ? (current.current.skills?.find((s) => s.id === going.id) ?? target) : null;
        }
        if (!target) {
          made = target = await api.skills.create(t("skills.untitled"));
          adopt(made);
          // Stopped, or Skills was left, while the skill was being made: the AI isn't asked.
          if (writingNow.current !== runId) return;
          put(target, null);
          show(target, true);
          writingNow.current = runId;
          setWriting({ runId, ai: "", fields: {} });
        }
        const pick = atLeast(settings.level, "advanced") ? writePick : undefined;
        const result = await api.skills.write(runId, words, pick);
        // The user moved to another skill, or stopped it: this draft has nowhere to go.
        if (writingNow.current !== runId) return;
        writingNow.current = null;
        setWriting(null);
        if (!result) return;
        drafted = true;
        const saved = target;
        setDraft((d) => {
          const now = d ?? draftOf(saved);
          const own = now.title.trim() !== saved.title.trim() && now.title !== note?.title;
          return { title: own ? now.title : result.title, description: result.description, steps: result.steps };
        });
        setFilled((n) => n + 1);
        setNote({ ai: AI_NAME[result.provider], decided: result.decided, title: result.title });
        setRedo(false);
      } catch (err) {
        if (writingNow.current !== runId) return;
        writingNow.current = null;
        setWriting(null);
        setMakeError(errorText(err));
      } finally {
        if (made && !drafted) await takeBack(made);
      }
    })();
  };
  // Discard the draft: the fields as they were saved, empty, and the description still in the box.
  const discardDraft = () => {
    if (open) setDraft(draftOf(open));
    setFilled((n) => n + 1);
    setNote(null);
    setRedo(false);
  };
  // The trial runs the skill as it is on screen, unsaved changes included, and replaces the one before. The AI counts
  // from Advanced only, as the main process checks again.
  const trialAskNow = trialAsk ?? t(askFor(trialFiles.length));
  const startTrial = () => {
    // While the AI writes the skill, the draft on screen isn't the one it's writing.
    if (!open || !draft || trialStarting || writingNow.current) return;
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
        skillId: open.id,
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
      show(copy);
    }).finally(() => {
      copying.current = false;
      setDuplicating(false);
    });
  };
  const importSkill = (dropped: File[] = []) =>
    void run(async () => {
      if (!(await leave())) return;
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
      if (last) show(last);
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
      if (!(await leave())) return;
      const sure = await confirm({
        message: t("skills.restoreConfirm", { n: String(n) }),
        detail: t("skills.restoreDetail"),
        yes: t("skills.restore"),
        danger: true,
      });
      if (!sure) return;
      const back = await api.skills.restore(open.id, n);
      put(back);
      show(back);
    });
  };
  const addFiles = () =>
    open &&
    void run(async () => {
      const saved = await api.skills.addFiles(open.id);
      put(saved);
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
          return show(list.find((s) => !s.builtIn) ?? null);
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
  }, [api, lang, show]);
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
      const rest = (current.current.skills ?? []).filter((s) => s.id !== skill.id);
      // The user may have opened the skill while it was going: then the editor moves to another one.
      const moved = current.current.openId === skill.id;
      // To one of the user's own: a built-in guide isn't where they were working.
      const next = moved ? (rest.find((s) => !s.builtIn) ?? null) : null;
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
      } else if (await leave()) {
        renameNext.current = true;
        show(skill);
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
        onClick={() => void (async () => s.id !== openId && (await leave()) && show(s))()}
        onContextMenu={s.builtIn ? undefined : contextMenu(s)}
      >
        <Clipped className="truncate grow" text={s.title} />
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

  // The box where the user describes a skill to the AI, and what goes with it, at the page's invitation or at the top of
  // an empty skill. From Advanced it offers the AI to write with, and the full list of models at Expert.
  const makeBox = (invite: boolean) => (
    <MakeBox
      text={describe}
      onText={(text) => {
        setDescribe(text);
        setMakeError(null);
      }}
      writing={writing && { ai: writing.ai, fields: writing.fields }}
      onWrite={write}
      onStop={stopWriting}
      error={makeError}
      picker={
        atLeast(settings.level, "advanced") && (
          <ModelPicker
            api={api}
            pick={writePick}
            level={settings.level}
            full={settings.level === "expert"}
            ariaLabel={t("make.ai")}
            onChange={setWritePick}
          />
        )
      }
      invite={invite}
      onByHand={create}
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
      {makeBox(true)}
    </div>
  );
  // The box shows at the top of a skill with nothing in "When to use it" and "What to do" yet, while the AI writes, and
  // again after Rewrite; the note shows over the draft the AI wrote.
  const empty = draft !== null && !draft.description.trim() && !trimSteps(draft.steps);
  const boxed = open !== null && !open.builtIn && (writing !== null || redo || (empty && note === null));
  const noted = open !== null && note !== null && writing === null && !redo;
  // While the AI writes, the fields show what arrived and are read-only, so its draft can't overwrite a change.
  const arrived = writing?.fields;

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
        {mine.length > 0 && (
          <button type="button" className="btn" style={{ height: 30 }} onClick={create}>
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
      {skills?.length === 0 ? (
        <div className="scroll">{invite}</div>
      ) : (
        <div className={trialOpen && open ? "skills trying" : "skills"}>
          <nav className="slist" aria-label={t("nav.skills")}>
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
                  readOnly={open.builtIn || writing !== null}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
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
                    disabled={writing !== null}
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
                    disabled={!dirty || saving || !draft.title.trim() || writing !== null}
                    onClick={save}
                  >
                    {t("skills.save")}
                  </button>
                )}
              </div>
              <p className="t3" style={{ marginTop: 4 }}>
                {open.builtIn
                  ? t("skills.builtInNote")
                  : [version > 0 && t("skills.version", { n: String(version) }), usedText(used(open)), where(open).line]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
              {boxed && makeBox(false)}
              {noted && (
                <DraftNote
                  ai={note.ai}
                  decided={note.decided}
                  onRewrite={() => setRedo(true)}
                  onDiscard={discardDraft}
                />
              )}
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
                  readOnly={open.builtIn || writing !== null}
                  placeholder={t("skills.whenHint")}
                  value={arrived?.description ?? draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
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
                  readOnly={open.builtIn || writing !== null}
                  placeholder={t("skills.stepsHint")}
                  value={arrived?.steps ?? draft.steps}
                  onChange={(e) => setDraft({ ...draft, steps: e.target.value })}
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
                    key={`${open.id}-${filled}`}
                    id="skill-steps"
                    label={t("skills.steps")}
                    readOnly={open.builtIn || writing !== null}
                    placeholder={t("skills.stepsHint")}
                    value={arrived?.steps ?? draft.steps}
                    onChange={(steps) => setDraft((d) => (d ? { ...d, steps } : d))}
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
                        {name}
                      </span>
                    ))}
                    <button type="button" className="tbtn" onClick={addFiles}>
                      <Icon name="add" />
                      {t("skills.addFile")}
                    </button>
                  </div>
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
                stale={trialRan !== null && !(same(trialRan.draft, draft) && sameFiles(trialRan.files, open.files))}
                ranOn={trialRan?.on ?? ""}
                error={trialError}
                starting={trialStarting || writing !== null}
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
                    <Menu.Trigger className="btn">{t("skills.pickProjects")}</Menu.Trigger>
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
              {open && !open.builtIn && (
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
      )}
    </main>
  );
}
