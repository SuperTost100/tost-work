import { useCallback, useEffect, useRef, useState } from "react";
import type { TostWorkApi } from "../../../shared/api";
import { AI_NAME, type Skill, type SkillDraft, trimSteps } from "../../../shared/model";
import type { ModelPick } from "../../../shared/modelChoice";
import type { SkillPartial } from "../../../shared/skillAi";
import { errorText } from "./errorText";

/** The id the new skill goes by until it's saved. A folder's name can't start with @, so it can't be a real one. */
export const NEW_SKILL = "@new";

/** How a new skill gets its text: the user describes it to the AI, or writes the fields. */
export type SkillWay = "ai" | "hand";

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
}

export const draftOf = (s: Skill): SkillDraft => ({ title: s.title, description: s.description, steps: s.steps });
export const sameDraft = (a: SkillDraft, b: SkillDraft) =>
  a.title.trim() === b.title.trim() &&
  a.description.trim() === b.description.trim() &&
  trimSteps(a.steps) === trimSteps(b.steps);

const editOf = (skill: Skill): SkillEdit => ({
  draft: draftOf(skill),
  describe: "",
  way: "ai",
  note: null,
  redo: false,
  error: null,
  before: null,
  filled: 0,
});

interface Edits {
  /** The new skill, whose files are paths until Save copies them. One at a time. */
  fresh: Skill | null;
  /** The skill open in Skills, so coming back to it opens the same one. */
  openId: string | null;
  byId: Record<string, SkillEdit>;
}

type Writing = { runId: string; id: string; ai: string; fields: SkillPartial };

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
        setWriting((w) => (w?.runId === runId ? { ...w, ai: progress.ai || w.ai, fields: progress.fields } : w)),
      ),
    [api],
  );

  // What a closed window left, before anything is kept over it.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let alive = true;
    void api?.skills.unsaved().then((kept) => {
      if (!alive) return;
      if (kept) {
        const left = JSON.parse(kept) as Edits;
        // Anything already typed in this window is newer.
        const { fresh, openId, byId } = now.current;
        set({ fresh: fresh ?? left.fresh, openId: openId ?? left.openId, byId: { ...left.byId, ...byId } });
      }
      setRestored(true);
    });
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
    const { [id]: _gone, ...byId } = now.current.byId;
    set(id === NEW_SKILL ? { byId, fresh: null } : { byId });
    if (id === NEW_SKILL) setAlready(false);
  };
  /** Whether there's something to lose in it: changed fields, a description for the AI, files, the AI at work or a save. */
  const kept = (skill: Skill): boolean => {
    const edit = now.current.byId[skill.id];
    return (
      writingNow.current?.id === skill.id ||
      saving === skill.id ||
      (skill.id === NEW_SKILL && skill.files.length > 0) ||
      (edit !== undefined && (edit.describe.trim() !== "" || !sameDraft(edit.draft, draftOf(skill))))
    );
  };

  return {
    fresh: state.fresh,
    openId: state.openId,
    openNow: () => now.current.openId,
    open: useCallback((openId: string | null) => set({ openId }), [set]),
    of,
    change,
    drop,
    kept,
    /**
     * Starts a new skill and opens it. There's one at a time: while the one before holds something, that one opens
     * instead, and `already` says so on the page.
     */
    start: (more: { only?: string[]; way?: SkillWay; describe?: string } = {}): Skill => {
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
      const edit = { ...editOf(made), way: more.way ?? "ai", describe: more.describe ?? "" };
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
          byId: newer ? { ...rest, [saved.id]: edit } : rest,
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
    /**
     * Has the AI write a skill from its description. The text fills the fields and nothing is saved until Save. A name
     * the user typed before stays theirs. One skill at a time.
     */
    write: (skill: Skill, pick: ModelPick | undefined) => {
      const words = (now.current.byId[skill.id] ?? editOf(skill)).describe.trim();
      if (!api || !words || writingNow.current) return;
      const runId = crypto.randomUUID();
      writingNow.current = { runId, id: skill.id };
      setWriting({ runId, id: skill.id, ai: "", fields: {} });
      change(skill, () => ({ error: null }));
      /** Ends this run, unless it was stopped or its skill is gone: then what it brings has nowhere to go. */
      const ended = () => {
        if (writingNow.current?.runId !== runId) return false;
        writingNow.current = null;
        setWriting(null);
        return true;
      };
      api.skills.write(runId, words, pick).then(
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
            };
          });
        },
        (err: unknown) => {
          if (ended()) change(skill, () => ({ error: errorText(err) }));
        },
      );
    },
  };
}

export type SkillEdits = ReturnType<typeof useSkillEdits>;
