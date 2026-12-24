import { useCallback, useEffect, useRef, useState } from "react";
import type { TostWorkApi } from "../../../shared/api";
import type { DraftMark } from "../../../shared/draftMarks";
import { AI_NAME, type Skill, type SkillDraft, sameDraft } from "../../../shared/model";
import type { ModelPick } from "../../../shared/modelChoice";
import type { SkillByAi, SkillPartial } from "../../../shared/skillAi";
import { type SkillFromTask, type SkillSource, type SkillUpdate, withMarkers } from "../../../shared/skillFromTask";
import { errorText } from "./errorText";

/** The id the new skill goes by until it's saved. A folder's name can't start with @, so it can't be a real one. */
export const NEW_SKILL = "@new";

/** How a new skill gets its text: the user describes it to the AI, or writes the fields. */
export type SkillWay = "ai" | "hand";

/** The task a skill's text comes from (#165), with what the user may still need of it when it's gone. */
export interface FromTask {
  taskId: string;
  title: string;
  projectId: string | null;
  /** How many messages the user sent, and questions they answered. */
  messages: number;
  answers: number;
  /** What the user wants the skill to keep, or "". */
  keep: string;
  /** The messages the marked lines come from. */
  sources: SkillSource[];
  /** The task's files a trial starts with. */
  files: string[];
  leftOut: string[];
  stillIn: string[];
  /** The skill the user already has for the same work, until they choose to keep this one as new. */
  similar: string | null;
  /** Set on a saved skill with changes proposed from the task. */
  update?: {
    /** The skill as it was on the disk when they were made. */
    base: SkillDraft;
    /** The lines it had that say something else. */
    against: string[];
    /** The draft they come from, which comes back when they're discarded. */
    draft: { fresh: Skill; edit: SkillEdit };
  };
}

/** What the user has changed in a skill and not saved, with what the AI did for it (#161). */
export interface SkillEdit {
  draft: SkillDraft;
  /** The description in the AI's box. */
  describe: string;
  way: SkillWay;
  /** The note over the draft the AI wrote. */
  note: { ai: string; decided: string[]; title: string } | null;
  /** Whether Rewrite brought the box back over that draft. */
  redo: boolean;
  /** Why the last run failed. */
  error: string | null;
  /** The fields before the AI filled them, which discarding its text puts back. */
  before: SkillDraft | null;
  /** Counts the times the AI filled or emptied the fields, so "What to do" starts again from the new text. */
  filled: number;
  from: FromTask | null;
  /** The lines that come from the user's messages, and on an updated skill, every new line. */
  marks: DraftMark[];
}

export const draftOf = (s: Skill): SkillDraft => ({ title: s.title, description: s.description, steps: s.steps });

const editOf = (skill: Skill): SkillEdit => ({
  draft: draftOf(skill),
  describe: "",
  way: "ai",
  note: null,
  redo: false,
  error: null,
  before: null,
  filled: 0,
  from: null,
  marks: [],
});

interface Edits {
  /** The new skill, whose files are paths until Save copies them. One at a time. */
  fresh: Skill | null;
  /** The skill open in Skills, so coming back to it opens the same one. */
  openId: string | null;
  byId: Record<string, SkillEdit>;
}

interface Writing {
  runId: string;
  id: string;
  ai: string;
  fields: SkillPartial;
  /** The AI is taking out what belonged to the task alone. */
  cleaning?: true;
  /** The title of the skill the draft's rules are being added to. The draft stays on screen meanwhile. */
  into?: string;
}

/**
 * The skills being edited. It lives above Skills, so what the user typed stays while they open another skill or another
 * section, and the AI goes on writing meanwhile. It also survives a closed window: the main process keeps it until the
 * app quits. Nothing is on the disk until Save.
 */
export function useSkillEdits(api: TostWorkApi | undefined, untitled: string) {
  const [state, setState] = useState<Edits>({ fresh: null, openId: null, byId: {} });
  // The state as it is now, for work that ends after the user moved on.
  const now = useRef(state);
  const set = useCallback((next: Partial<Edits>) => {
    now.current = { ...now.current, ...next };
    setState(now.current);
  }, []);

  const [writing, setWriting] = useState<Writing | null>(null);
  const writingNow = useRef<{ runId: string; id: string } | null>(null);
  const stop = useCallback(() => {
    const run = writingNow.current;
    writingNow.current = null;
    setWriting(null);
    if (run) void api?.skills.stopWriting(run.runId);
  }, [api]);
  useEffect(() => stop, [stop]);
  useEffect(
    () =>
      api?.skills.onWriting((runId, progress) =>
        setWriting((w) => (w?.runId === runId ? { ...w, ...progress, ai: progress.ai || w.ai } : w)),
      ),
    [api],
  );

  // What a closed window left, before anything is kept over it.
  const [restored, setRestored] = useState(false);
  // Skills waits for it before it opens a skill, and opens one all the same when it can't be read.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const asked = api?.skills.unsaved().then((kept) => {
      if (!alive) return;
      if (kept) {
        const left = JSON.parse(kept) as Edits;
        // Anything already typed in this window is newer.
        const { fresh, openId, byId } = now.current;
        set({ fresh: fresh ?? left.fresh, openId: openId ?? left.openId, byId: { ...left.byId, ...byId } });
      }
      setRestored(true);
    });
    void asked?.finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, [api, set]);
  useEffect(() => {
    if (restored) void api?.skills.keepUnsaved(Object.keys(state.byId).length ? JSON.stringify(state) : null);
  }, [api, restored, state]);

  const [already, setAlready] = useState(false);
  /** The skill a save is on its way for. It lives here, so leaving Skills and coming back can't save it twice. */
  const [saving, setSaving] = useState<string | null>(null);
  const of = (skill: Skill): SkillEdit => state.byId[skill.id] ?? editOf(skill);
  const change = (skill: Skill, patch: (edit: SkillEdit) => Partial<SkillEdit>) => {
    const edit = now.current.byId[skill.id] ?? editOf(skill);
    set({ byId: { ...now.current.byId, [skill.id]: { ...edit, ...patch(edit) } } });
  };
  /** Forgets what wasn't saved in a skill, and with the new skill's id, the new skill itself. */
  const drop = (id: string) => {
    if (writingNow.current?.id === id) stop();
    const { [id]: gone, ...byId } = now.current.byId;
    // Changes from a task that go give back the draft they came from, unless another new skill took its place.
    const draft = gone?.from?.update?.draft;
    if (draft && !now.current.fresh) set({ byId: { ...byId, [NEW_SKILL]: draft.edit }, fresh: draft.fresh });
    else set(id === NEW_SKILL ? { byId, fresh: null } : { byId });
    if (id === NEW_SKILL) setAlready(false);
  };
  /** Whether there's something to lose in it: changed fields, a description for the AI, files, the AI at work or a save. */
  const kept = (skill: Skill): boolean => {
    const edit = now.current.byId[skill.id];
    return (
      writingNow.current?.id === skill.id ||
      saving === skill.id ||
      (skill.id === NEW_SKILL && skill.files.length > 0) ||
      (edit !== undefined &&
        (edit.from !== null || edit.describe.trim() !== "" || !sameDraft(edit.draft, draftOf(skill))))
    );
  };

  /** Starts a run of the AI for a skill. `ended` ends it, unless it was stopped or its skill is gone: then what it brings has nowhere to go. */
  const begin = (skill: Skill, into?: string) => {
    const runId = crypto.randomUUID();
    writingNow.current = { runId, id: skill.id };
    setWriting({ runId, id: skill.id, ai: "", fields: {}, ...(into === undefined ? {} : { into }) });
    change(skill, () => ({ error: null }));
    const ended = () => {
      if (writingNow.current?.runId !== runId) return false;
      writingNow.current = null;
      setWriting(null);
      return true;
    };
    return { runId, ended };
  };

  return {
    fresh: state.fresh,
    openId: state.openId,
    /** Whether what a closed window left is back. */
    ready,
    openNow: () => now.current.openId,
    /** The similar skill the new one could go into, as it is now, also for work that began before the last change. */
    similarNow: () => now.current.byId[NEW_SKILL]?.from?.similar ?? null,
    open: useCallback((openId: string | null) => set({ openId }), [set]),
    of,
    change,
    drop,
    kept,
    /**
     * Starts a new skill and opens it. There's one at a time: while the one before holds something, that one opens
     * instead, and `already` says so on the page.
     */
    start: (more: { only?: string[]; way?: SkillWay; describe?: string; from?: FromTask } = {}): Skill => {
      const before = now.current.fresh;
      if (before && kept(before)) {
        setAlready(true);
        set({ openId: NEW_SKILL });
        return before;
      }
      const made: Skill = {
        id: NEW_SKILL,
        name: "",
        title: untitled,
        description: "",
        steps: "",
        files: [],
        folder: "",
        updatedAt: "",
        ...(more.only ? { only: more.only } : {}),
      };
      const edit = { ...editOf(made), way: more.way ?? "ai", describe: more.describe ?? "", from: more.from ?? null };
      set({ fresh: made, openId: NEW_SKILL, byId: { ...now.current.byId, [NEW_SKILL]: edit } });
      return made;
    },
    /** The new skill's files and projects, which wait for Save too. */
    setFresh: (patch: Pick<Partial<Skill>, "files" | "only">) => {
      if (now.current.fresh) set({ fresh: { ...now.current.fresh, ...patch } });
    },
    saving,
    /**
     * Saves a skill, one at a time, and moves to it what goes on in this place: what the user typed while it was being
     * saved stays, as a change that isn't saved. Resolves with the saved skill.
     */
    save: async (skill: Skill, draft: SkillDraft, run: () => Promise<Skill>): Promise<Skill> => {
      setSaving(skill.id);
      try {
        const saved = await run();
        const { [skill.id]: edit, ...rest } = now.current.byId;
        const newer = edit && !sameDraft(edit.draft, draft);
        if (writingNow.current?.id === skill.id) stop();
        set({
          // What's typed since is the user's own: the marks and the note were about the text that's saved.
          byId: newer ? { ...rest, [saved.id]: edit.from ? { ...editOf(saved), draft: edit.draft } : edit } : rest,
          ...(skill.id === NEW_SKILL ? { fresh: null } : {}),
          ...(now.current.openId === skill.id ? { openId: saved.id } : {}),
        });
        if (skill.id === NEW_SKILL) setAlready(false);
        return saved;
      } finally {
        setSaving(null);
      }
    },
    already,
    clearAlready: useCallback(() => setAlready(false), []),
    writing,
    stop,
    /** Whether a new skill holds something, or the AI is writing: one from a task would have to wait. */
    busyWith: (): "draft" | "writing" | null => {
      const { fresh } = now.current;
      return fresh && kept(fresh) ? "draft" : writingNow.current ? "writing" : null;
    },
    /**
     * Has the AI write a skill from its description, or from the task it's made from. The text fills the fields and nothing is saved until Save. A name
     * the user typed before stays theirs. One skill at a time.
     */
    write: (skill: Skill, pick: ModelPick | undefined) => {
      const { describe, from } = now.current.byId[skill.id] ?? editOf(skill);
      const words = describe.trim();
      if (!api || !(from || words) || writingNow.current) return;
      const { runId, ended } = begin(skill);
      const run: Promise<SkillByAi | SkillFromTask | null> = from
        ? api.skills.writeFromTask(runId, from.taskId, from.keep.trim())
        : api.skills.write(runId, words, pick);
      run.then(
        (result) => {
          if (!ended() || !result) return;
          change(skill, (edit) => {
            const own = edit.draft.title.trim() !== skill.title.trim() && edit.draft.title !== edit.note?.title;
            return {
              draft: {
                title: own ? edit.draft.title : result.title,
                description: result.description,
                steps: result.steps,
              },
              before: edit.note ? edit.before : edit.draft,
              note: { ai: AI_NAME[result.provider], decided: result.decided, title: result.title },
              redo: false,
              filled: edit.filled + 1,
              ...(edit.from && "marks" in result
                ? {
                    marks: result.marks,
                    from: {
                      ...edit.from,
                      sources: result.sources,
                      files: result.files,
                      leftOut: result.leftOut,
                      stillIn: result.stillIn,
                      similar: result.similar,
                    },
                  }
                : {}),
            };
          });
        },
        (err: unknown) => {
          if (ended()) change(skill, () => ({ error: errorText(err) }));
        },
      );
    },
    /**
     * Has the AI add the new rules of a task's draft to a skill the user has (#165), `into`, as it's on screen. The draft
     * waits as it is until they're there, so a failure or Stop changes nothing. Then that skill opens with its new lines
     * marked, and the draft waits in case the user discards them. `words` are what the page says when there's nothing to
     * do: the skill has all the rules, it has other proposed changes, or it changed meanwhile.
     */
    update: async (
      into: Skill,
      words: { nothing: string; pending: string; movedOn: string },
    ): Promise<"done" | "failed"> => {
      const { fresh } = now.current;
      const edit = now.current.byId[NEW_SKILL];
      if (!api || !fresh || !edit?.from || writingNow.current) return "failed";
      const target = now.current.byId[into.id] ?? editOf(into);
      if (target.from) {
        change(fresh, () => ({ error: words.pending }));
        return "failed";
      }
      const { taskId, sources } = edit.from;
      const { runId, ended } = begin(fresh, into.title);
      let result: SkillUpdate | null;
      try {
        result = await api.skills.writeUpdate(runId, {
          taskId,
          skill: target.draft,
          draft: { ...edit.draft, steps: withMarkers(edit.draft.steps, edit.marks) },
          ids: sources.map((s) => s.id),
        });
      } catch (err) {
        if (ended()) change(fresh, () => ({ error: errorText(err) }));
        return "failed";
      }
      if (!ended() || !result) return "failed";
      const as = now.current.byId[into.id] ?? editOf(into);
      if (!sameDraft(as.draft, target.draft) || result.marks.length === 0) {
        const error = result.marks.length === 0 ? words.nothing : words.movedOn;
        change(fresh, () => ({ error }));
        return "failed";
      }
      const { [NEW_SKILL]: _draft, ...byId } = now.current.byId;
      set({
        fresh: null,
        // The user may be reading another skill by now, and stays there.
        ...(now.current.openId === NEW_SKILL ? { openId: into.id } : {}),
        byId: {
          ...byId,
          [into.id]: {
            ...as,
            draft: { ...as.draft, steps: result.steps },
            before: as.draft,
            note: { ai: AI_NAME[result.provider], decided: [], title: as.draft.title },
            redo: false,
            error: null,
            filled: as.filled + 1,
            marks: result.marks,
            from: {
              ...edit.from,
              similar: null,
              update: {
                base: draftOf(into),
                against: result.against,
                draft: { fresh, edit: { ...edit, error: null } },
              },
            },
          },
        },
      });
      return "done";
    },
    /** Takes back the changes proposed from a task, leaving what the user had typed before them, and opens the draft. */
    discardUpdate: (skill: Skill) => {
      const before = now.current.byId[skill.id]?.before;
      const hadFresh = now.current.fresh !== null;
      drop(skill.id);
      if (before && !sameDraft(before, draftOf(skill))) change(skill, () => ({ draft: before, filled: 1 }));
      if (!hadFresh && now.current.fresh) set({ openId: NEW_SKILL });
    },
  };
}

export type SkillEdits = ReturnType<typeof useSkillEdits>;
