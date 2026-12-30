import {
  Fragment,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApprovalCard } from "@/components/Approval";
import { type Attachments, attachments, Composer } from "@/components/Composer";
import { CallDetail, DebugStrip, useDebugLog } from "@/components/DebugDetails";
import { FileLine, fileName } from "@/components/FileLine";
import { GuideHelp } from "@/components/GuideHelp";
import { FromGuide, SuggestionLine } from "@/components/GuideLines";
import { TaskModel } from "@/components/ModelPicker";
import { MoveMenu } from "@/components/MoveMenu";
import { Preview } from "@/components/Preview";
import { ProjectPicker } from "@/components/ProjectPicker";
import {
  ResearchCard,
  ResearchChecks,
  ResearchMark,
  ResearchNext,
  ResearchPlanCard,
  ResearchRunView,
  ResearchSources,
  ResearchStartRow,
  researchCard,
  usePlanDraft,
} from "@/components/Research";
import { ResultReportDialog, ResultReportRow } from "@/components/ResultReportDialog";
import { TaskSandboxNotice } from "@/components/SandboxNotice";
import { choosable, SkillPicker } from "@/components/SkillPicker";
import {
  ContextFull,
  ContinuesFrom,
  ConversationRow,
  Summarising,
  SummaryHint,
  withSummaries,
} from "@/components/Summaries";
import { TaskTag } from "@/components/TaskTag";
import { FolderNote, folderFate, WholeFolder } from "@/components/WholeFolder";
import { type BoxOffers, projectFolder, type SkillOffers } from "@/lib/boxList";
import { menuAction, researchAction } from "@/lib/boxMenus";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { keyed } from "@/lib/keys";
import { withShortcut } from "@/lib/shortcut";
import { LanguageContext, useT } from "@/lib/useT";
import { dropAll, dropSent, useUnsent } from "@/lib/useUnsent";
import { editableTitle, RenameField } from "@/shell/Sidebar";
import type { NewTaskInput, SaveResult, TostWorkApi } from "../../../shared/api";
import type { DebugView } from "../../../shared/debug";
import { guideTitle, NEWS } from "../../../shared/guideAi";
import type { MessageKey } from "../../../shared/i18n";
import { pointedIn, textBefore } from "../../../shared/mention";
import {
  type Activity,
  type ActivityKind,
  type AgentProvider,
  AI_NAME,
  type Answer,
  type AnsweredQuestion,
  answersText,
  BRIEF_MAX,
  busyStatus,
  type Decision,
  type FileChange,
  hasResult,
  type Level,
  type Project,
  type Question,
  questionItems,
  type Review,
  type ReviewItem,
  type Skill,
  type Suggestion,
  type Takeover,
  type Task as TaskT,
  toReview,
} from "../../../shared/model";
import type { ModelPick } from "../../../shared/modelChoice";
import { mayResearch, planOpen, researchOpen } from "../../../shared/research";
import { skillFrom } from "../../../shared/skillFromTask";
import type { SummaryOutcome } from "../../../shared/summaries";
import {
  AgentMessage,
  CopyButton,
  messagePlain,
  SentAt,
  TypedMessage,
  userMessageHtml,
} from "../components/AgentMessage";
import { WorkingDots } from "../components/TaskTag";

/**
 * A file the task made or changed. For a file it replaced, the line under the name says a copy is kept, and the row's
 * button puts it back, or undoes that. For a file of the user's that changed in a way Tost Work couldn't see coming
 * (`unkept`), the line says there's no earlier version.
 */
export function MadeFile({
  task,
  path,
  unkept,
  onRestore,
  onOpen,
  onSelect,
}: {
  task: TaskT;
  path: string;
  unkept?: boolean;
  onRestore: (path: string) => Promise<unknown>;
  onOpen?: () => void;
  onSelect?: () => void;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  // The whole folder was put back (#31), and this file with it: until that's undone, the row only says so.
  const fate = folderFate(task, path);
  if (fate === "trash") return <FileLine path={path} sub={t("folder.file.trash")} />;
  if (fate === "back") return <FileLine path={path} onOpen={onOpen} onSelect={onSelect} sub={t("folder.file.back")} />;
  const copies = (task.kept ?? []).filter((k) => k.path === path);
  const deleted = task.files.some((f) => f.path === path && f.kind === "delete");
  const latest = copies.at(-1);
  if (!latest) {
    const sub = deleted ? t("folder.file.deleted") : unkept ? t("kept.none") : undefined;
    return <FileLine path={path} onOpen={onOpen} onSelect={onSelect} sub={sub} />;
  }
  // The copy was removed to free space (#32): nothing to put back, and the file itself is untouched.
  if (latest.removed)
    return (
      <FileLine
        path={path}
        onOpen={onOpen}
        onSelect={onSelect}
        sub={t(deleted ? "folder.file.deleted" : "kept.removed")}
      />
    );
  if (latest.back) return <FileLine path={path} onOpen={onOpen} onSelect={onSelect} sub={t("folder.file.back")} />;
  // Each restore swaps the file with its last kept copy, so an odd number of restores since the agent's last
  // overwrite means the older version is in place.
  const sinceOverwrite = copies.length - 1 - copies.map((k) => k.reason).lastIndexOf("overwrite");
  const restored = sinceOverwrite % 2 === 1;
  const busy = restoring || task.status === "running" || task.status === "needs-you";
  return (
    <FileLine
      path={path}
      onOpen={onOpen}
      onSelect={onSelect}
      sub={
        // An error is a sentence, so it wraps instead of being cut.
        <span className="kept" role={error ? "alert" : undefined}>
          {error ?? (
            <span className="truncate">
              {t(restored ? "kept.restored" : deleted ? "folder.file.deleted" : "kept.note")}
            </span>
          )}
        </span>
      }
      action={
        <button
          type="button"
          className="tbtn"
          disabled={busy}
          onClick={() => {
            setError(null);
            setRestoring(true);
            onRestore(path)
              .catch((err: unknown) => setError(errorText(err)))
              .finally(() => setRestoring(false));
          }}
        >
          {restored ? t("kept.undo") : t("kept.restore")}
        </button>
      }
    />
  );
}

/**
 * The skill the task's next run follows: the one chosen, while it's on in the task's project. One switched off there
 * since, or gone, goes back to the AI's choice at the next run, so the "Skill" row shows that already.
 */
const skillNow = (task: TaskT, skills: Skill[]): string | null =>
  task.skill && choosable(skills, task.projectId).some((s) => s.id === task.skill) ? task.skill : null;

/**
 * The skills a task followed, by title: the ones the user chose first, marked as theirs, then the ones the AI read by
 * itself. Nothing when there are none, unless a skill can be made from the task.
 */
function SkillsFollowed({
  task,
  titles,
  makeRow,
}: {
  task: TaskT;
  titles: Map<string, string>;
  /** The row that makes a skill from the task (#165), after them. */
  makeRow?: React.ReactNode;
}) {
  const t = useT();
  const chosen = task.skillsChosen ?? [];
  const names = [...chosen, ...(task.skillsUsed ?? []).filter((name) => !chosen.includes(name))];
  if (names.length === 0 && !makeRow) return null;
  const title = (name: string) => titles.get(name) ?? name.replace(/^@/, "");
  return (
    <>
      <h3>{t(names.length ? "task.skills" : "task.skill")}</h3>
      {names.map((name) =>
        chosen.includes(name) ? (
          <div className="setrow" key={name}>
            <Icon name="magic-2" />
            <span className="grow">
              <span className="k">{title(name)}</span>
              <span className="v">{t("task.skillChosen")}</span>
            </span>
          </div>
        ) : (
          <div className="setrow" key={name}>
            <Icon name="magic-2" />
            <span className="grow truncate">{title(name)}</span>
          </div>
        ),
      )}
      {makeRow}
    </>
  );
}

/** The quick edit's side panel: the files it changed, and Save a copy, which asks for a folder every time. */
function WhatChanged({
  api,
  task,
  made,
  live,
  onSaveCopy,
  onError,
  onRestore,
  skillTitles,
  makeSkillRow,
  conversation,
  sources,
}: {
  api: TostWorkApi;
  task: TaskT;
  made: FileChange[];
  live: boolean;
  onSaveCopy: () => Promise<SaveResult | null>;
  onError: (err: unknown) => void;
  onRestore: (path: string) => Promise<unknown>;
  /** Titles of the skills the task read, by name. */
  skillTitles: Map<string, string>;
  makeSkillRow?: React.ReactNode;
  /** Expert's row on how full the conversation is. */
  conversation?: React.ReactNode;
  /** The sources of its deep research (#124). */
  sources?: React.ReactNode;
}) {
  const t = useT();
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const edited = made.filter((f) => f.kind === "update");
  const added = made.filter((f) => f.kind === "add");
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await onSaveCopy();
      if (result?.saved.length) setSaved(result);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  };
  const group = (title: string, files: FileChange[]) =>
    files.length > 0 && (
      <>
        <h3>{title}</h3>
        {files.map((f) => (
          <MadeFile
            key={f.path}
            task={task}
            path={f.path}
            unkept={task.unkept?.includes(f.path)}
            onRestore={onRestore}
            onOpen={() => void api.files.open(task.id, f.path).catch(onError)}
          />
        ))}
      </>
    );
  return (
    <aside className="wc">
      <div className="head">
        <b className="grow">{t("quick.changed")}</b>
      </div>
      <div className="body">
        {made.length === 0 && (
          <p className="empty" style={{ marginTop: 14 }}>
            {t("task.noFiles")}
          </p>
        )}
        {group(t("quick.edited"), edited)}
        {group(t("quick.new"), added)}
        {sources}
        <SkillsFollowed task={task} titles={skillTitles} makeRow={makeSkillRow} />
        {conversation}
      </div>
      <div className="foot2">
        <span className="t3 note" role="status" title={saved?.folder}>
          {/* A quick edit started without a file has no original to keep, so it doesn't promise one. */}
          {error ??
            (saved ? t("quick.saved", { folder: saved.folder }) : task.attachments.length > 0 && t("quick.original"))}
        </span>
        <button
          type="button"
          className="btn dark"
          disabled={live || saving || made.length === 0}
          onClick={() => void save()}
        >
          <Icon name="download-2" />
          {t("quick.save")}
        </button>
      </div>
    </aside>
  );
}

export const ACTIVITY_ICON: Record<ActivityKind, string> = {
  read: "eye-2",
  write: "file-new",
  edit: "pencil",
  folder: "folder-open",
  "search-files": "search",
  web: "world-2",
  page: "web",
  command: "terminal-box",
  output: "terminal-box",
  work: "file",
  skill: "magic-2",
  guide: "book-2",
  pdf: "file",
  helper: "group",
  "helper-wait": "time",
  note: "chat-3",
};
/** Kinds whose line names a file, search or site, and has a plainer line when it doesn't. */
const HAS_TARGET = new Set<ActivityKind>(["read", "write", "edit", "web", "page", "work", "skill", "guide", "helper"]);

/** One line of activity in the user's language: "Leggo note.txt". */
export function useActivityText() {
  const t = useT();
  const lang = useContext(LanguageContext);
  const words = (a: Activity) =>
    HAS_TARGET.has(a.kind) && !a.target
      ? t(`activity.${a.kind}.any` as MessageKey)
      : // A built-in guide is recorded as @word; the line says word.
        t(`activity.${a.kind}` as MessageKey, { target: (a.target ?? "").replace(/^@/, "") });
  // An article is recorded by its id, and its line says its title.
  return (a: Activity) =>
    a.kind !== "guide"
      ? words(a)
      : a.target === NEWS
        ? t("activity.guide.news")
        : words({ ...a, target: a.target && guideTitle(a.target, lang) });
}

/**
 * The activity split by where it happened: the lines for message `i` came after the message before it, so they show
 * just above it, and the tail came after the last message. Lines from before positions were kept are `older`: they
 * show at the end too, but never as live, since they may be an earlier run's.
 */
export function activityByMessage(
  activity: Activity[],
  messages: number,
): { before: Activity[][]; tail: Activity[]; older: Activity[] } {
  const before: Activity[][] = Array.from({ length: messages }, () => []);
  const tail: Activity[] = [];
  const older: Activity[] = [];
  for (const a of activity) {
    if (a.msg === undefined) older.push(a);
    else if (a.msg >= messages) tail.push(a);
    // The brief is message 0, so nothing can come before it.
    else before[Math.max(1, a.msg)]?.push(a);
  }
  return { before, tail, older };
}

/**
 * What the agent has written of its next answer so far, while it runs. It starts from what the main process has
 * gathered, so a task opened mid-answer shows the start too, and ends when the answer arrives as a message.
 */
function useDraft(api: TostWorkApi, taskId: string, messages: number, running: boolean): string {
  const [draft, setDraft] = useState("");
  useEffect(() => {
    let alive = true;
    // Through the same channel as the words, so the words after a note can't arrive before the clearing.
    const off = api.tasks.onText((id, text, restart) => id === taskId && setDraft((d) => (restart ? text : d + text)));
    void api.tasks.draft(taskId).then((d) => alive && setDraft(d));
    return () => {
      alive = false;
      off();
    };
  }, [api, taskId]);
  // A new message, or the run ending, clears it.
  const [ended, setEnded] = useState({ messages, running });
  if (ended.messages !== messages || ended.running !== running) {
    setEnded({ messages, running });
    setDraft("");
  }
  return running ? draft : "";
}

/** Lines of activity shown while the agent works; the rest are counted above them. */
const LIVE_LINES = 5;

/**
 * What the agent is doing, a line per action, so the user can see it's at work. While it runs the latest lines show;
 * afterwards they fold into one line, like an answered round, that opens onto all of them.
 */
function ActivityLog({
  activity,
  live,
  folded = false,
  waiting,
  debug = null,
  thinking = "",
}: {
  activity: Activity[];
  live: boolean;
  /** Stays folded while the agent works, too: a deep research (#124) shows what it's doing on its questions. */
  folded?: boolean;
  /** What the agent waits for from the user, as the last line: it's what it's doing now. */
  waiting?: "question" | "approval";
  /** The task's debug log, while debug is on: each line with calls in it opens onto them. */
  debug?: DebugView | null;
  /** What the model thought after its last tool call, shown in grey after the last line. */
  thinking?: string;
}) {
  const t = useT();
  const say = useActivityText();
  // Unless the user chose, it's open while the agent works and folded once it's done.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? (live && !folded);
  // The lines whose technical detail is open, by key.
  const [details, setDetails] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (key: string) =>
    setDetails((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const lines = live ? activity.slice(-LIVE_LINES) : activity;
  const earlier = activity.length - lines.length;
  return (
    <div className="answered activity">
      <button type="button" aria-expanded={open} onClick={() => setChosen(!open)}>
        <Icon name="history" />
        {live ? t("activity.live") : t("activity.done", { n: String(activity.length) })}
        <Icon name="down" className="chev" />
      </button>
      {open && (
        <ol aria-live={live ? "polite" : undefined}>
          {earlier > 0 && <li className="t3">{t("activity.earlier", { n: String(earlier) })}</li>}
          {keyed(lines, (a) => `${a.kind} ${a.target ?? ""} ${a.at}`).map(([key, a]) => {
            const text =
              a.kind === "note" ? (
                <span className="note" title={a.target}>
                  {a.target}
                </span>
              ) : (
                <span className="truncate">{say(a)}</span>
              );
            const calls = debug ? (a.ids ?? []).flatMap((id) => debug.calls.get(id) ?? []) : [];
            if (!debug || calls.length === 0)
              return (
                <li key={key}>
                  <Icon name={ACTIVITY_ICON[a.kind]} />
                  {text}
                </li>
              );
            const shown = details.has(key);
            return (
              <li key={key} className="dbg-line">
                <button type="button" aria-expanded={shown} onClick={() => toggle(key)}>
                  <Icon name={ACTIVITY_ICON[a.kind]} />
                  {text}
                  <Icon name="down" className="chev" />
                </button>
                {shown && calls.map((call) => <CallDetail key={call.id} call={call} view={debug} />)}
              </li>
            );
          })}
          {thinking && (
            <li className="dbg-think">
              <Icon name="chat-3" />
              <span>{thinking}</span>
            </li>
          )}
          {/* Screen readers hear this from the announcement above the composer, so once is enough. */}
          {waiting && (
            <li aria-hidden="true">
              <Icon name={waiting === "question" ? "question" : "shield"} />
              <span className="truncate">{t(waiting === "question" ? "activity.asking" : "activity.approval")}</span>
            </li>
          )}
        </ol>
      )}
    </div>
  );
}

/**
 * Shows that the agent is still at work, above the composer, where it stays in view however far the user scrolled.
 * What it's doing is in the log above, so it isn't repeated here.
 */
function Working() {
  const t = useT();
  return (
    <div className="working" role="status">
      <WorkingDots />
      <span className="truncate">{t("task.working")}</span>
    </div>
  );
}

function Checks({ title, items, icon }: { title: string; items: ReviewItem[]; icon: string }) {
  if (!items.length) return null;
  return (
    <>
      <div className="grp-k">{title}</div>
      {keyed(items, (item) => item.text).map(([key, item]) => (
        <div className="chk" key={key}>
          <Icon name={icon} className={icon === "check" ? "ok" : undefined} />
          <span>
            {item.text}
            {item.detail && <span className="sub">{item.detail}</span>}
          </span>
          <span />
        </div>
      ))}
    </>
  );
}

/** The work against the brief: what was asked, what the AI decided and what to check. `children`: the button beside it. */
export function BriefCheck({ review, children }: { review: Review; children?: ReactNode }) {
  const t = useT();
  return (
    <>
      <div className="check-h">
        <b>{t("task.review")}</b>
        <span className="grow" />
        {children}
      </div>
      <Checks title={t("task.asked")} items={review.asked} icon="check" />
      <Checks title={t("task.decided")} items={review.decided} icon="question" />
      <Checks title={t("task.checkYourself")} items={review.checkYourself} icon="eye-2" />
    </>
  );
}

/**
 * A round of questions, one at a time: an option or the user's own words answers it and moves on, and the last answer
 * sends the whole round as one message. A single question sends at once, as before rounds. A question that takes
 * several answers has boxes to tick instead of numbers, and waits for the send button.
 */
function QuestionCard({
  round,
  question,
  draft,
  onDraft,
  onSend,
  attach,
}: {
  /** Where the round's progress is kept while the task is closed: the question it's on and the answers so far. */
  round: string;
  question: Question;
  draft: string;
  onDraft: (text: string) => void;
  onSend: (answers: Answer[]) => void;
  /** Files sent with the round's answers. */
  attach: Attachments;
}) {
  const t = useT();
  const items = questionItems(question);
  // Kept with the task, so the text in the box stays with the question it was written for when the task opens again.
  const [answers, setAnswers] = useUnsent<Answer[]>(`${round}:answers`, []);
  // What's in the box for each question, so stepping back and forth never loses text not sent yet.
  const [drafts, setDrafts] = useUnsent<string[]>(`${round}:drafts`, []);
  // The boxes ticked on each question that takes several answers, kept as they're ticked, before anything is sent.
  const [ticks, setTicks] = useUnsent<string[][]>(`${round}:ticks`, []);
  const [at, setAt] = useUnsent(`${round}:at`, 0);
  const [tooLong, setTooLong] = useState(false);
  // The box that Tab reaches in the list of answers to tick: the last one the keyboard was on. The arrows move it.
  const [tabStop, setTabStop] = useState(0);
  // After Next or Back the old question's buttons are gone, so keyboard focus moves to the new question: its block
  // is keyed by the question, so it mounts again and takes focus. An open question is answered in the box, so the
  // box takes it instead. The callback is stable, so typing (which renders the card again) doesn't pull focus out.
  const moved = useRef(false);
  const takeFocus = useCallback((el: HTMLDivElement | null) => {
    if (!el || !moved.current) return;
    const box = el.closest(".composer")?.querySelector("textarea");
    (el.dataset.open !== undefined && box ? box : el).focus();
  }, []);
  const item = items[at] ?? items[0];
  if (!item) return null;
  const ticked = item.many ? item.options.filter((o) => ticks[at]?.includes(o)) : [];
  const last = at === items.length - 1;
  const go = (to: number, given: Answer[], picked = false) => {
    const kept = [...drafts];
    // An option picked replaces what was typed for that question.
    kept[at] = picked ? "" : draft;
    moved.current = true;
    setDrafts(kept);
    setAt(to);
    setTabStop(0);
    // An answer in the user's own words goes back in the box; a picked option shows as picked instead.
    const before = given[to] ?? "";
    const typed = typeof before === "string" ? (items[to]?.options.includes(before) ? "" : before) : before.own;
    onDraft(kept[to] ?? typed);
  };
  // What the boxes and the text say now, on a question that takes several answers.
  const picks = (): Answer => ({ picked: ticked, own: draft.trim() });
  // Stepping away with new words in the box, or boxes ticked, makes them that question's answer, as the send button
  // would, so a changed answer is never left behind in the box while the old one goes. On a question that takes
  // several, taking every tick off an answer given before is a change too, so the old ticks aren't sent.
  const step = (to: number) => {
    const typed = draft.trim();
    const now = item.many
      ? ticked.length || typed || answers[at] !== undefined
        ? picks()
        : undefined
      : typed || undefined;
    if (now === undefined || now === answers[at]) return go(to, answers);
    const next = [...answers];
    next[at] = now;
    setAnswers(next);
    go(to, next);
  };
  const answer = (given: Answer, picked = false) => {
    const next = [...answers];
    next[at] = given;
    setAnswers(next);
    if (!last) return go(at + 1, next, picked);
    const message = answersText(question, next);
    // Each box has the message limit, but a round's answers go together, so the whole has to fit too.
    setTooLong(message.length > BRIEF_MAX);
    if (message.length > BRIEF_MAX) return;
    // A picked option replaces what was typed, so a retry after a failed send can't bring the old text back.
    if (picked) onDraft("");
    onSend(next);
  };
  const submit = () => answer(item.many ? picks() : draft.trim());
  const tick = (option: string, on: boolean) => {
    const next = [...ticks];
    next[at] = on ? [...(ticks[at] ?? []), option] : (ticks[at] ?? []).filter((o) => o !== option);
    setTicks(next);
  };
  // ↑ and ↓ move between the boxes, Space ticks (the box's own key), and Enter sends, as the button would.
  const onTickKey = (e: React.KeyboardEvent<HTMLInputElement>, i: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const to = Math.max(0, Math.min(item.options.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)));
      e.currentTarget.closest("fieldset")?.querySelectorAll("input")[to]?.focus();
    } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (ticked.length || draft.trim() || attach.files.length) submit();
    }
  };
  return (
    <Composer
      className="asking"
      plain
      value={draft}
      onChange={onDraft}
      onSubmit={submit}
      // An open question has no options: the box is the only way to answer, so it says so and has room for more.
      label={t(item.many ? "composer.addOwn" : item.options.length ? "composer.answer" : "composer.openAnswer")}
      sendLabel={t(last ? "composer.start" : "task.nextQuestion")}
      minHeight={item.options.length ? 44 : 88}
      attach={attach}
      filled={ticked.length > 0}
      beforeSend={
        item.many && (
          // Shown by the stylesheet only while the keyboard is on one of the boxes.
          <span className="keys" aria-hidden="true">
            <kbd>{t("task.keySpace")}</kbd>
            <span>{t("task.keyTicks")}</span>
            <span className="ksep">·</span>
            <kbd>↑</kbd>
            <kbd>↓</kbd>
            <span>{t("task.keyMove")}</span>
            <span className="ksep">·</span>
            <kbd>{t("task.keyEnter")}</kbd>
            <span>{t(last ? "task.keySends" : "task.keyNext")}</span>
          </span>
        )
      }
    >
      <div className="q" key={at} ref={takeFocus} tabIndex={-1} data-open={item.options.length ? undefined : ""}>
        {items.length > 1 && (
          <span className="qnav">
            <span className="grow">{t("task.questionOf", { n: String(at + 1), total: String(items.length) })}</span>
            <button
              type="button"
              className="iconbtn"
              aria-label={t("task.questionBack")}
              title={t("task.questionBack")}
              disabled={at === 0}
              onClick={() => step(at - 1)}
            >
              <Icon name="left" />
            </button>
            {/* Forward only over questions already answered: an open one is answered with the box or an option. */}
            <button
              type="button"
              className="iconbtn"
              aria-label={t("task.questionForward")}
              title={t("task.questionForward")}
              disabled={last || answers[at] === undefined}
              onClick={() => step(at + 1)}
            >
              <Icon name="right" />
            </button>
          </span>
        )}
        {item.text}
        {item.many && <span className="d">{t("task.many")}</span>}
        {tooLong && (
          <span className="d err" role="alert">
            {t("task.roundTooLong", { max: BRIEF_MAX.toLocaleString() })}
          </span>
        )}
      </div>
      {item.many ? (
        <fieldset className="ticks" aria-label={item.text} key={`many-${at}`}>
          {item.options.map((option, i) => (
            <label className="o many" key={option}>
              <input
                type="checkbox"
                className="tick"
                checked={ticked.includes(option)}
                tabIndex={i === tabStop ? 0 : -1}
                onFocus={() => setTabStop(i)}
                onChange={(e) => tick(option, e.target.checked)}
                onKeyDown={(e) => onTickKey(e, i)}
              />
              {option}
            </label>
          ))}
        </fieldset>
      ) : (
        item.options.map((option, i) => (
          <button
            type="button"
            key={option}
            className={answers[at] === option ? "o on" : "o"}
            aria-pressed={items.length > 1 ? answers[at] === option : undefined}
            onClick={() => answer(option, true)}
          >
            <span className="n">{i + 1}</span>
            {option}
          </button>
        ))
      )}
    </Composer>
  );
}

/** Wheel events closer together than this are one gesture, which keeps scrolling what it started on. */
const GESTURE_GAP_MS = 250;
/** A step this large comes from a mouse wheel's notch, which glides; a trackpad's small steps are smooth already. */
const NOTCH = 50;

/**
 * Lets a mouse wheel scroll a row that only scrolls sideways, such as the file tabs: a trackpad scrolls it already.
 * A gesture belongs to what it started on, as in macOS: a page scroll that passes over the row keeps scrolling the
 * page, and a gesture that starts on the row, while it has room that way, moves only the row, to its end.
 */
export const wheelSideways = (el: HTMLElement | null) => {
  if (!el) return;
  const doc = el.ownerDocument;
  let last = Number.NEGATIVE_INFINITY;
  let ours = false;
  let target = 0;
  const max = () => el.scrollWidth - el.clientWidth;
  const upright = (e: WheelEvent) => Math.abs(e.deltaY) > Math.abs(e.deltaX);
  // Seen first, on the way down to what's under the pointer, so every gesture is noticed wherever it starts.
  const watch = (e: WheelEvent) => {
    const fresh = e.timeStamp - last > GESTURE_GAP_MS;
    last = e.timeStamp;
    if (!fresh) return;
    const room = e.deltaY > 0 ? el.scrollLeft < max() - 1 : el.scrollLeft > 0;
    ours = e.target instanceof Node && el.contains(e.target) && upright(e) && max() > 0 && room;
    target = el.scrollLeft;
  };
  const turn = (e: WheelEvent) => {
    if (!ours || !upright(e)) return;
    e.preventDefault();
    const step =
      e.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? e.deltaY * 16
        : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? e.deltaY * el.clientWidth
          : e.deltaY;
    if (Math.abs(step) < NOTCH) {
      el.scrollLeft += step;
      target = el.scrollLeft;
      return;
    }
    target = Math.min(max(), Math.max(0, target + step));
    const to = target;
    // Started inside the wheel event, Chromium makes the smooth scroll jump at once; on the next frame it glides.
    requestAnimationFrame(() => el.scrollTo({ left: to, behavior: "smooth" }));
  };
  doc.addEventListener("wheel", watch, { capture: true, passive: true });
  el.addEventListener("wheel", turn, { passive: false });
  return () => {
    doc.removeEventListener("wheel", watch, { capture: true });
    el.removeEventListener("wheel", turn);
  };
};

/** How many files the side panel lists before the rest fold under "Show all". */
export const SHORT_LIST = 5;

/**
 * A list that shows its first few items and a button for the rest, so a task that made many files doesn't push
 * everything else in the panel out of sight. One item more than the limit is shown rather than folded alone.
 */
function ShortList<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const folds = items.length > SHORT_LIST + 1;
  return (
    <>
      {(folds && !open ? items.slice(0, SHORT_LIST) : items).map(render)}
      {folds && (
        <button type="button" className="tbtn more-files" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="down" />
          {open ? t("task.showLess") : t("task.allFiles", { count: String(items.length) })}
        </button>
      )}
    </>
  );
}

/** The side panel's heading: whether the task made its files, changed files that were there, or both. */
export function madeHeading(made: { kind: FileChange["kind"] }[]): MessageKey {
  const added = made.some((f) => f.kind === "add");
  const changed = made.some((f) => f.kind !== "add");
  return added && changed ? "task.madeChanged" : changed ? "task.changed" : "task.made";
}

/** The files attached to one of the user's messages, under its text. */
function AttachedFiles({ paths = [] }: { paths?: string[] }) {
  if (paths.length === 0) return null;
  return (
    <div className="outs" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>
      {paths.map((path) => (
        <span className="out" key={path}>
          <Icon name="file" />
          {fileName(path)}
        </span>
      ))}
    </div>
  );
}

/** The files the brief came with, for tasks made before the first message kept its own: the task's, less those
 * attached to later messages. */
const firstFiles = (task: TaskT) => {
  const later = new Set(task.messages.flatMap((m) => m.attachments ?? []));
  return task.attachments.filter((p) => !later.has(p));
};

/** A turn: the user's message at `start` that begins it, and the messages up to `to`, where the next one begins. */
interface Turn {
  start: number;
  to: number;
  latest: boolean;
}

/** The task's turns: the brief's, then one per instruction sent after a turn ended. */
export function turnsOf(messages: { followUp?: boolean }[]): Turn[] {
  const starts = [0, ...messages.flatMap((m, i) => (i > 0 && m.followUp ? [i] : []))];
  return starts.map((start, k) => ({ start, to: starts[k + 1] ?? messages.length, latest: k === starts.length - 1 }));
}

/** The turn's last answer: its last message, when the agent wrote it. -1 when the turn ended on the user's side. */
export function turnAnswer(messages: { from: string; answers?: unknown }[], start: number, to: number): number {
  const last = to - 1;
  const m = messages[last];
  return last > start && m?.from === "agent" && !m.answers ? last : -1;
}

/**
 * How long the agent worked on a turn, from its first message to its last answer, without the time it waited for
 * the user: each wait for answers runs from the agent's last sign of work to the answers, and `waited` gives the
 * stretches it waited on an approval card.
 */
export function workedMs(
  messages: { from: string; at: string; answers?: unknown }[],
  activity: { at: string }[][],
  start: number,
  last: number,
  waited: { from: string; to: string }[] = [],
): number {
  const stretches: [number, number][] = [];
  let from = Date.parse(messages[start]?.at ?? "");
  let seen = from;
  for (let i = start + 1; i <= last; i++) {
    for (const a of activity[i] ?? []) seen = Math.max(seen, Date.parse(a.at));
    const m = messages[i];
    if (!m) continue;
    if (m.from === "agent") {
      seen = Math.max(seen, Date.parse(m.at));
      continue;
    }
    // The user answered: the work up to the agent's last sign counts, and the next stretch starts with the answers.
    stretches.push([from, seen]);
    from = Date.parse(m.at);
    seen = from;
  }
  stretches.push([from, seen]);
  const cards = waited.map((w): [number, number] => [Date.parse(w.from), Date.parse(w.to)]);
  // Each stretch less the parts of it a card waited, counted once where cards overlap.
  let total = 0;
  for (const [a, b] of stretches) {
    if (!(b > a)) continue;
    let waits = 0;
    let reached = a;
    for (const [c, d] of cards.filter(([c, d]) => d > a && c < b).sort((x, y) => x[0] - y[0])) {
      const end = Math.min(d, b);
      waits += Math.max(0, end - Math.max(c, reached));
      reached = Math.max(reached, end);
    }
    total += b - a - waits;
  }
  return Number.isFinite(total) ? total : 0;
}

/** "45 s", "2 min 35 s" or "1 h 5 min", the same in both languages. */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** Where another AI took the task over: a line across the conversation that says who answers from there. */
function TookOver({ by }: { by: Takeover }) {
  const t = useT();
  const name = AI_NAME[by.provider];
  return (
    <p className="turn-note">
      <span>{t("task.tookOver", { ai: by.auth ? `${name} (${t("ai.key.short").toLowerCase()})` : name })}</span>
    </p>
  );
}

/** A turn that has ended, folded: one grey line, like an answered round, that opens onto how the agent got there. */
function WorkedLine({
  ms,
  startOpen = false,
  children,
}: {
  ms: number;
  /** The message the task is opened at is in it. */
  startOpen?: boolean;
  children: React.ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="answered worked">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="time" />
        {ms >= 1000 ? t("task.workedFor", { time: duration(ms) }) : t("task.worked")}
        <Icon name="down" className="chev" />
      </button>
      {open && <div className="worked-body">{children}</div>}
    </div>
  );
}

/**
 * A round of questions the user answered: one grey line between the agent's messages, like the steps, that opens to
 * show each question with its answer.
 */
function AnswerLine({
  answers,
  files,
  at,
  opened = false,
}: {
  answers: AnsweredQuestion[];
  files?: string[];
  at?: string;
  /** The task is opened at this round. */
  opened?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(opened);
  return (
    <div className="answered" data-opened={opened || undefined}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="question" />
        {answers.length === 1 ? t("task.answeredOne") : t("task.answered", { n: String(answers.length) })}
        <Icon name="down" className="chev" />
      </button>
      {at && <SentAt at={at} />}
      {open && (
        <ol>
          {keyed(answers, (a) => a.question).map(([key, a]) => (
            <li key={key}>
              <span className="q">{a.question}</span>
              <span className="a">
                {/* A question that took several answers: the ones ticked, one to a line, then the user's words. */}
                {a.picked?.length ? (
                  <ul className="picks">
                    {a.picked.map((p) => (
                      <li className="pick" key={p}>
                        <Icon name="check" />
                        <span>{p}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {a.picked?.length && a.answer ? (
                  <span className="own">
                    <LongText text={a.answer} />
                  </span>
                ) : (
                  <LongText text={a.answer} />
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
      <AttachedFiles paths={files} />
    </div>
  );
}

/** Characters of a message shown before the rest folds away behind "Show all". */
const FOLD_AT = 1200;

/**
 * A message the user wrote in the task box, with its bold, italic and lists, folded when it's long, such as a pasted
 * email. The fold cuts the Markdown, so a bold cut in two shows its "**" until the message opens.
 */
function BoxText({
  text,
  folder,
  onOpenFile,
}: {
  text: string;
  /** The task's folder, which the files named from there are in. */
  folder: string;
  /** Opens a file the message points to in its usual app. */
  onOpenFile: (path: string) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const long = text.length > FOLD_AT;
  const shown = long && !open ? `${textBefore(text, FOLD_AT).trimEnd()}…` : text;
  const html = useMemo(() => userMessageHtml(shown, folder).trim(), [shown, folder]);
  // Read by the chips, so only a new text draws them again: that would take a selection or the focus away.
  const latest = useRef({ onOpenFile, t });
  latest.current = { onOpenFile, t };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.innerHTML = html;
    for (const chip of el.querySelectorAll<HTMLElement>("[data-tw-file]")) {
      const path = chip.dataset.twFile ?? "";
      const act = () => latest.current.onOpenFile(path);
      chip.className = "mention";
      chip.title = path;
      // Not a <button>, whose text can't be selected and copied with the rest of the message.
      chip.tabIndex = 0;
      chip.role = "button";
      chip.setAttribute("aria-label", latest.current.t("box.openFile", { path: chip.textContent ?? "" }));
      chip.addEventListener("click", () => {
        // The end of a selection dragged over the message isn't a click on the file.
        if (getSelection()?.isCollapsed !== false) act();
      });
      chip.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        if (!e.repeat) act();
      });
    }
  }, [html]);
  return (
    <>
      <div className="you-text" ref={ref} />
      {long && (
        <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? "task.showLess" : "task.showAll")}
        </button>
      )}
    </>
  );
}

/** The user's message, copied with its formatting where it's pasted, and without its Markdown marks as plain text. */
function BoxCopy({ text, folder, at }: { text: string; folder: string; at: string }) {
  const html = () => userMessageHtml(text, folder);
  return <CopyButton text={() => messagePlain(html())} html={html} at={at} />;
}

/** An answer the user wrote, folded when it's long. */
function LongText({ text }: { text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (text.length <= FOLD_AT) return <>{text}</>;
  return (
    <>
      {open ? text : `${text.slice(0, FOLD_AT).trimEnd()}…`}{" "}
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t(open ? "task.showLess" : "task.showAll")}
      </button>
    </>
  );
}

function Artifact({
  api,
  task,
  files,
  picked,
  onPick,
  onError,
}: {
  api: TostWorkApi;
  task: TaskT;
  files: FileChange[];
  /** The file the user chose, here or in the side panel; null follows the newest. */
  picked: string | null;
  onPick: (path: string) => void;
  onError: (err: unknown) => void;
}) {
  const t = useT();
  const setPicked = onPick;
  // Follow the newest file while the task writes, unless the user picked one.
  const current = files.find((f) => f.path === picked) ?? files[files.length - 1];
  if (!current) return null;
  const live = task.status === "running" || task.status === "needs-you";
  return (
    <div className="artifact">
      <div className="head">
        {files.length > 1 ? (
          <div className="ftabs" role="tablist" ref={wheelSideways}>
            {files.map((f) => (
              <button
                type="button"
                role="tab"
                aria-selected={f.path === current.path}
                key={f.path}
                className={f.path === current.path ? "on" : undefined}
                // The whole path, so two files with the same name in different folders can be told apart.
                title={f.path}
                onClick={() => setPicked(f.path)}
              >
                {fileName(f.path)}
              </button>
            ))}
          </div>
        ) : (
          <>
            {live && <span className="t3">{t("preview.live")}</span>}
            <b>{fileName(current.path)}</b>
          </>
        )}
        <span className="grow" />
        <button
          type="button"
          className="tbtn"
          title={t("preview.reveal")}
          onClick={() => void api.files.reveal(task.id, current.path).catch(onError)}
        >
          <Icon name="folder-open" />
          <span className="lbl">{t("preview.reveal")}</span>
        </button>
        <button
          type="button"
          className="tbtn"
          title={t("preview.open")}
          onClick={() => void api.files.open(task.id, current.path).catch(onError)}
        >
          <Icon name="external-link" />
          <span className="lbl">{t("preview.open")}</span>
        </button>
      </div>
      <div className="page pv">
        <Preview
          api={api}
          taskId={task.id}
          path={current.path}
          version={task.updatedAt}
          writing={task.status === "running"}
        />
      </div>
    </div>
  );
}

export function Task({
  api,
  task,
  project,
  folderBusy = false,
  debug = false,
  onAnswer,
  onFollowUp,
  onResearch,
  onSaveCopy,
  onDecide,
  onRestore,
  onStop,
  onResume,
  onStartSaved,
  onMarkReviewed,
  suggestion = null,
  onCloseSuggestion,
  onOpenProject,
  onOpenSettings,
  onSummarise,
  onRetryShorter,
  onNewTask,
  onCloseSummaryHint,
  onError,
  renaming = false,
  onRenamed,
  projects,
  allowNoProject,
  onNewProject,
  onMove,
  onMoveToNew,
  onSaveDraft,
  modelPicker,
  level,
  onModel,
  skills,
  onSkill,
  skillOffers,
  makeSkillRow,
  onMakeSkill,
  openAt,
}: {
  api: TostWorkApi;
  task: TaskT;
  project: Project | null;
  /** Another task is working in this one's folder, which then can't be put back. */
  folderBusy?: boolean;
  /** Settings' debug switch: the technical details strip, and activity lines that open onto their tool calls. */
  debug?: boolean;
  /** Resolves true once the answer is sent, false when it failed and the draft should stay. */
  onAnswer: (answers: Answer[], files: string[]) => Promise<boolean>;
  /** Resolves true once the instruction is sent, false when it failed and the box should keep it. */
  onFollowUp: (text: string, files: string[], research?: boolean) => Promise<boolean>;
  /** Runs something its deep research does (#124), and shows the app's alert when it's refused. */
  onResearch: (run: () => Promise<TaskT>) => Promise<unknown>;
  onSaveCopy: () => Promise<SaveResult | null>;
  onDecide: (decision: Decision) => Promise<unknown>;
  onRestore: (path: string) => Promise<unknown>;
  onStop: () => void;
  /** Carries on with a task that stopped when Tost Work closed, or runs again one whose sandbox couldn't start. */
  onResume: () => void;
  /** Starts a task the user saved for later. */
  /** Starts the saved task, in the project the draft is in now: the editor saves a change of project first. */
  onStartSaved: (projectId: string | null) => void;
  /** Marks the finished work as looked at, so it's no longer "to review". */
  onMarkReviewed: () => void;
  /** The section to suggest under the finished work (#222), or null for none. */
  suggestion?: Suggestion | null;
  /** The user closed the line: that section is never suggested again. */
  onCloseSuggestion?: () => void;
  onOpenProject: () => void;
  /**
   * Opens Settings at the AI accounts, for a task whose AI needs a new sign-in, or with `ai` at that AI's Update button,
   * for a task its program is too old for.
   */
  onOpenSettings: (ai?: AgentProvider) => void;
  /** Has the AI summarise the conversation (#168). Resolves with how it ended, or null when it failed. */
  onSummarise: () => Promise<SummaryOutcome | null>;
  /** Summarises a conversation that got too long once more, and goes on. */
  onRetryShorter: () => void;
  /** Opens the task that carries on from this one, for the user to start. */
  onNewTask: () => void;
  onCloseSummaryHint: () => void;
  /** Shows a failed action, such as a file that was moved before Open, in the app's alert. */
  onError: (err: unknown) => void;
  /** The menu bar's Rename, for a task Recent doesn't show: its title in the header becomes the field. */
  renaming?: boolean;
  /** The new title, or null when the user kept the old one; from the menu bar's Rename or a double-click. */
  onRenamed?: (title: string | null) => void;
  /** For a task saved for later, the projects its box can move it to, as on the home. */
  projects: Project[];
  allowNoProject: boolean;
  onNewProject: () => void;
  /** Asks to move a quick edit into one of the projects, or into one the user makes first (#156). */
  onMove: (project: Project) => void;
  onMoveToNew: () => void;
  /** Saves the edits to a task saved for later. Resolves true once saved, false when it failed. */
  onSaveDraft: (edit: NewTaskInput) => Promise<boolean>;
  /** For a task saved for later, the AI and model it starts on, for the project picked in its editor. */
  modelPicker?: (projectId: string | null) => React.ReactNode;
  /** The user's level: only Expert has the "Maximum" reasoning level. */
  level: Level;
  /** Changes what the task runs on from the user's next message. Resolves once it's saved, or was refused. */
  onModel: (pick: ModelPick) => Promise<unknown>;
  /**
   * Every skill, while the Skills section is on and the user has one of their own: the task's panel then has the
   * "Skill" row, and a task saved for later the skill button.
   */
  skills?: Skill[];
  /** Chooses the skill the task follows from its next run, or none (null). */
  onSkill?: (skill: string | null) => void;
  /** What "/" lists of the user's skills, for the project and the skill given. Missing where nothing offers them. */
  skillOffers?: SkillOffers;
  /** The row that makes a skill from the task (#165), while that can be offered. */
  makeSkillRow?: React.ReactNode;
  /** Makes a skill from the task, as that row does: "/" offers it too, once the task has stopped. */
  onMakeSkill?: () => void;
  /** The message to open the task at, by its place, instead of at its end. It counts as the screen opens. */
  openAt?: number;
}) {
  const t = useT();
  // What is typed and attached stays with the task when the user opens another one and comes back.
  const [answer, setAnswer] = useUnsent(`${task.id}:answer`, "");
  // Files for the answers and for the next instruction, each sent with its own message.
  const [answerFiles, setAnswerFiles] = useUnsent<string[]>(`${task.id}:answerFiles`, []);
  const [messageFiles, setMessageFiles] = useUnsent<string[]>(`${task.id}:messageFiles`, []);
  const attach = (files: string[], set: (update: (prev: string[]) => string[]) => void): Attachments =>
    attachments(api, files, set, onError);
  // One answer at a time: a second click before the first returns would be refused and shown as an error.
  const sending = useRef(false);
  const send = (answers: Answer[]) => {
    if (sending.current) return;
    sending.current = true;
    // Once the answer is in, the draft and files go, unless they changed while the answer was sending.
    const draft = answer;
    const files = answerFiles;
    void onAnswer(answers, files).then((sent) => {
      sending.current = false;
      if (!sent) return;
      // The screen may be closed by now, so what was sent is also dropped from what the task keeps.
      dropSent(`${task.id}:answer`, draft);
      dropSent(`${task.id}:answerFiles`, files);
      dropAll(`${task.id}:round:`);
      setAnswer((current) => (current === draft ? "" : current));
      setAnswerFiles((current) => (current === files ? [] : current));
    });
  };
  const [message, setMessage] = useUnsent(`${task.id}:message`, "");
  // The skill picked with "/" for the next message, by its folder name.
  const [skillPicked, setSkillPicked] = useUnsent(`${task.id}:skillPicked`, "");
  // The next message asks for a deep research (#124), picked with "/".
  const [asResearch, setAsResearch] = useUnsent(`${task.id}:research`, false);
  const planDraft = usePlanDraft(api, task, onError);
  // The "Report this result" card.
  const [reporting, setReporting] = useState(false);
  // A double-click on the title renames it here, wherever the menu bar's Rename would.
  const [retitling, setRetitling] = useState(false);
  // Whether the header cuts the title, checked as the pointer comes over it: then its tooltip gives it whole.
  const [titleCut, setTitleCut] = useState(false);
  const followSending = useRef(false);
  // A task without a project is a quick edit: it works on copies in a temporary folder until the user saves.
  const quick = task.projectId === null;
  const made = task.files.filter((f) => f.role === "made");
  // A file the task deleted stays listed in the side panel, but there's nothing left to preview.
  const gone = (f: FileChange) => {
    const fate = folderFate(task, f.path);
    return fate ? fate === "trash" : f.kind === "delete";
  };
  const previewed = made.filter((f) => !gone(f));
  const draft = useDraft(api, task.id, task.messages.length, task.status === "running");
  // How much of the draft shows, for the message it becomes: that one types on from there instead of starting over.
  const draftShown = useRef({ at: -1, n: 0 });
  // The newest answer, when it came while the task was open: it types out rather than appearing at once.
  const [seen, setSeen] = useState(task.messages.length);
  const [typing, setTyping] = useState<{ index: number; from: number } | null>(null);
  if (seen !== task.messages.length) {
    const index = task.messages.length - 1;
    const last = task.messages[index];
    setSeen(task.messages.length);
    setTyping(
      task.messages.length > seen && last?.from === "agent" && !last.answers
        ? { index, from: draftShown.current.at === index ? draftShown.current.n : 0 }
        : null,
    );
  }
  // Typing follows the text down the page while the user is at the bottom; scrolling up leaves them there.
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(openAt === undefined);
  // Set when a run ends with the user at the bottom: the page then holds the start of the last answer at its top.
  const settled = useRef(false);
  // Where the page last scrolled itself to. Its scroll event can come after the page has grown again, and must not
  // count as the user leaving the bottom.
  const autoTop = useRef(-1);
  const follow = useCallback(() => {
    const el = scroller.current;
    if (!el || !pinned.current || settled.current) return;
    el.scrollTop = el.scrollHeight;
    autoTop.current = el.scrollTop;
  }, []);
  const followDraft = useCallback(
    (n: number) => {
      draftShown.current = { at: task.messages.length, n };
      follow();
    },
    [task.messages.length, follow],
  );
  // What the task worked from: the files the user attached, then any other file it reports reading, unless it
  // changed them. Only the attached ones say so.
  const notMade = (path: string) => !made.some((f) => f.path === path);
  const used = [
    ...task.attachments.filter(notMade).map((path) => ({ path, attached: true })),
    ...task.files
      .filter((f) => f.role === "used" && !task.attachments.includes(f.path) && notMade(f.path))
      .map((f) => ({ path: f.path, attached: false })),
  ];
  const [picked, setPicked] = useState<string | null>(null);
  // The skills the task read or was given, by folder name, shown by their titles.
  // A Map, so a folder named like an object property ("constructor") isn't taken for a title.
  const [skillTitles, setSkillTitles] = useState(() => new Map<string, string>());
  const usedCount = (task.skillsUsed?.length ?? 0) + (task.skillsChosen?.length ?? 0);
  useEffect(() => {
    if (usedCount === 0) return;
    let alive = true;
    api.skills.list().then(
      (list) => alive && setSkillTitles(new Map(list.map((s) => [s.id, s.title]))),
      // Without the list, the folder names show instead.
      () => alive && setSkillTitles(new Map()),
    );
    return () => {
      alive = false;
    };
  }, [api, usedCount]);
  // The steps belong to the latest run, so after a follow-up they show under that instruction.
  const runStart = task.messages.findLastIndex((m) => m.followUp);
  // A follow-up hides the earlier turn's preview while it runs, but picking a file in the side panel shows it again,
  // for example to look at a file before allowing the follow-up to replace it.
  const [pickedInRun, setPickedInRun] = useState(-1);
  const showFile = (path: string) => {
    setPicked(path);
    setPickedInRun(runStart);
    // The page goes to the file, so it stops keeping to its end or to the message it was opened at.
    holdEnd.current = false;
    firstAt.current = undefined;
    const scroll = () =>
      document.querySelector(".artifact")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    // A hidden preview comes in with the next render, so it can only be scrolled to after that.
    if (document.querySelector(".artifact")) scroll();
    else requestAnimationFrame(scroll);
  };
  const current = task.steps.findIndex((s) => s.status === "in_progress");
  // The plan of a deep research waits for the user, but nothing is under way: they can write in the box as they like.
  const planning = planOpen(task);
  const live = (task.status === "running" || task.status === "needs-you") && !planning;
  // A deep research that stopped early ends in a card with the ways to go on.
  const stopCard = researchCard(task) !== null;
  // When a run ends, its file and review come in under its last answer, and the bottom of the page would show them
  // first. The answer is what to read first, so its start goes to the top of the page, unless the user scrolled away.
  // A run can end in the same update that brings its last messages, so either counts.
  const lastSeen = useRef({ live, messages: task.messages.length });
  const sentLast = task.messages.at(-1)?.from === "user";
  // Whether a finished task keeps to its end, and the message it was opened at: see the two effects below.
  const holdEnd = useRef(openAt === undefined && !live);
  const firstAt = useRef(openAt);
  // Before the browser paints, so the file never shows first and then jumps away.
  useLayoutEffect(() => {
    const more = task.messages.length > lastSeen.current.messages;
    const ended = !live && (lastSeen.current.live || more);
    lastSeen.current = { live, messages: task.messages.length };
    settled.current = !live && settled.current;
    const el = scroller.current;
    if (live) holdEnd.current = false;
    // What the user sends comes into view, wherever they were reading.
    if (live && more && el && sentLast) {
      firstAt.current = undefined;
      pinned.current = true;
      follow();
    }
    if (!ended || !el) return;
    // The card is what to read then, and it's at the end.
    if (stopCard) return follow();
    const last = [...el.querySelectorAll<HTMLElement>(".col > :is(.msg, .answered:not(.activity, .ctx))")].at(-1);
    // A run that ended without an answer has the user's own message or answers last.
    if (!last || last.matches(".mine, .answered")) return;
    const top = last.getBoundingClientRect().top;
    const box = el.getBoundingClientRect();
    // Only from the end of the page: a user reading further up stays where they are.
    if (!pinned.current && top > box.bottom) return;
    settled.current = true;
    el.scrollTop += top - box.top - 16;
  }, [live, task.messages.length, sentLast, stopCard, follow]);
  // A task opened after its run ended shows its end: the last answer, the file and the check. The preview loads after
  // the first paint and grows the page, so the page keeps to its end until the user scrolls up, clicks or types in it,
  // or a run starts. After a click, what grows is what the user opened, such as the folded turn, and stays in view.
  // Only the user's own acts let go: the page also gets shorter for a moment as the preview loads, and the scroll that
  // comes of it isn't the user's.
  const liveNow = useRef(live);
  liveNow.current = live;
  useLayoutEffect(() => {
    const el = scroller.current;
    const content = el?.firstElementChild;
    if (!el || !content || liveNow.current) return;
    const toEnd = () => {
      if (settled.current || liveNow.current || !holdEnd.current) return;
      el.scrollTop = el.scrollHeight;
      autoTop.current = el.scrollTop;
    };
    toEnd();
    const release = () => {
      holdEnd.current = false;
    };
    const wheel = (e: WheelEvent) => {
      if (e.deltaY < 0) release();
    };
    el.addEventListener("wheel", wheel, { passive: true });
    el.addEventListener("pointerdown", release);
    el.addEventListener("keydown", release);
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(toEnd);
    watch?.observe(content);
    return () => {
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("pointerdown", release);
      el.removeEventListener("keydown", release);
      watch?.disconnect();
    };
  }, []);
  // Opened at one message: it goes to the middle of the page, and back there each time the page grows, as when the
  // preview loads, until the user scrolls, clicks or types.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (firstAt.current === undefined || !el) return;
    const toMessage = () => {
      if (firstAt.current === undefined) return;
      el.querySelector("[data-opened]")?.scrollIntoView?.({ block: "center" });
      autoTop.current = el.scrollTop;
    };
    toMessage();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(toMessage);
    for (const part of el.children) watch?.observe(part);
    const release = () => watch?.disconnect();
    const acts = ["wheel", "pointerdown", "keydown"] as const;
    for (const act of acts) el.addEventListener(act, release, { passive: true });
    return () => {
      release();
      for (const act of acts) el.removeEventListener(act, release);
    };
  }, []);
  const { before, tail, older } = activityByMessage(task.activity ?? [], task.messages.length);
  const log = useDebugLog(api, task.id, debug, task.updatedAt);
  // The thinking after the last tool call goes under the newest line, wherever that line shows.
  const newest = task.activity?.at(-1);
  const thinkingAfter = (lines: Activity[]) => (log && newest && lines.at(-1) === newest ? log.finalReasoning : "");
  const chosenSkill = skills ? skillNow(task, skills) : null;
  // The files the user pointed to with "@" are ones it was given, as those attached.
  const pointed = pointedIn(task.messages, task.workdir);
  const offers: BoxOffers = {
    skills:
      onSkill &&
      skillOffers?.(task.projectId, chosenSkill, (skill) => {
        setSkillPicked(skill ?? "");
        onSkill(skill);
      }),
    first: mayResearch(task) && !asResearch && !live ? [researchAction(t, () => setAsResearch(true))] : [],
    actions: [
      ...(quick ? (live ? [] : [menuAction(t, "move")]) : [menuAction(t, "model", "box.modelChange")]),
      ...(onMakeSkill && skillFrom(task) === "ready"
        ? [{ id: "make-skill", icon: "magic-2", label: t("task.makeSkill"), run: onMakeSkill }]
        : []),
    ],
    // Its newest work first, then what it was given and what it read.
    own: [...new Set([...previewed.map((f) => f.path).reverse(), ...pointed, ...used.map((f) => f.path)])],
    folder: quick
      ? null
      : {
          name: project?.name ?? fileName(task.workdir),
          path: task.workdir,
          list: () => api.files.inFolder({ task: task.id }),
        },
    quick,
  };
  // The chip says which skill the next message goes with: one chosen since the last run, or picked again in the box.
  const nextSkill =
    chosenSkill !== null && (chosenSkill !== (task.skillRun ?? null) || chosenSkill === skillPicked)
      ? {
          title: skills?.find((s) => s.id === chosenSkill)?.title ?? chosenSkill,
          onRemove: () => {
            setSkillPicked("");
            onSkill?.(null);
          },
        }
      : null;
  const openPointed = (path: string) => void api.files.open(task.id, path).catch(onError);
  const waiting = task.question ? "question" : task.approval ? "approval" : undefined;
  // What the AI is reading now, on the question of the research it's working on.
  const say = useActivityText();
  const doing = task.activity?.findLast((a) => a.kind === "web" || a.kind === "page" || a.kind === "read");
  const reading = task.status === "running" && doing && doing === task.activity?.at(-1) ? say(doing) : undefined;
  const researching = task.research?.phase === "running";
  // The check is on finished work: while it runs or waits on the user, it isn't finished. An answer in the chat has
  // nothing to check against the brief: the check is for files it made.
  const checked = task.review && !live && made.length > 0 ? task.review : null;
  // Opening the task doesn't count as looking at it: the user says when they have.
  const reviewButton = toReview(task) && (
    <button type="button" className="btn dark" onClick={onMarkReviewed}>
      <Icon name="check" />
      {t("review.mark")}
    </button>
  );
  // What came before message `i`: the activity, and where the conversation was summarised.
  const doneBefore = (i: number) =>
    withSummaries({ task, level }, before[i] ?? [], i, i, (lines, _last, key) =>
      lines.length > 0 ? (
        <ActivityLog key={key} activity={lines} live={false} debug={log} thinking={thinkingAfter(lines)} />
      ) : null,
    );
  const summarisedBefore = (i: number) => task.summaries?.some((s) => s.msg === i) ?? false;
  const note = (i: number, withActivity = true) => {
    const m = task.messages[i];
    if (!m) return null;
    return (
      <Fragment key={i}>
        {withActivity && doneBefore(i)}
        {m.answers ? (
          <AnswerLine answers={m.answers} files={m.attachments} at={m.at} opened={i === openAt} />
        ) : m.from === "user" ? (
          <div className="msg mine" style={{ marginTop: 18 }} data-opened={i === openAt || undefined}>
            {/* Files sent without a message show alone, with nothing to copy. */}
            <div className="you">
              {m.text && <BoxText text={m.text} folder={task.workdir} onOpenFile={openPointed} />}
              <AttachedFiles paths={m.attachments} />
              {m.research && <ResearchMark />}
            </div>
            {m.text && <BoxCopy text={m.text} folder={task.workdir} at={m.at} />}
          </div>
        ) : typing?.index === i ? (
          <TypedMessage text={m.text} from={typing.from} onShown={follow} at={m.at} />
        ) : (
          <AgentMessage text={m.text} at={m.at} />
        )}
        {m.guide && <FromGuide ids={m.guide} />}
      </Fragment>
    );
  };
  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, k) => note(from + k));
  // The lines for the AIs that took over between the messages before `from` and before `to`.
  const tookOver = (from: number, to: number) =>
    (task.takeovers ?? [])
      .filter((by) => by.msg >= from && by.msg <= to)
      .map((by) => <TookOver key={`took-over-${by.msg}`} by={by} />);
  const end = task.messages.length;
  const stepsBlock = task.steps.length > 0 && (
    <div className="steps" key="steps">
      {live && current >= 0 && (
        <p className="t3" style={{ fontSize: 13, margin: 0 }}>
          {t("task.step", { n: String(current + 1), total: String(task.steps.length) })}
        </p>
      )}
      {keyed(task.steps, (s) => s.text).map(([key, s]) => (
        <div key={key} className={s.status === "in_progress" ? "now" : undefined}>
          <Icon name={s.status === "done" ? "check" : s.status === "in_progress" ? "pencil" : "time"} />
          {s.text}
        </div>
      ))}
    </div>
  );
  // Each turn, after the user's message that starts it. A turn that has ended folds what came before its last answer
  // (the activity, the notes between steps, the questions answered) into one line that opens. The steps belong to the
  // latest turn.
  const turn = ({ start, to, latest }: Turn) => {
    const last = turnAnswer(task.messages, start, to);
    const folded =
      last > 0 &&
      !(latest && live) &&
      (last > start + 1 || (before[last]?.length ?? 0) > 0 || summarisedBefore(last) || latest);
    // An AI can also take over halfway, when the message that brought it is an answer to the other one's question.
    if (!folded)
      return [
        ...tookOver(start + 1, start + 1),
        latest && stepsBlock,
        ...range(start + 1, to).flatMap((shown, k) => [shown, ...tookOver(start + k + 2, start + k + 2)]),
      ];
    return [
      ...tookOver(start + 1, start + 1),
      <WorkedLine
        key={`worked-${start}`}
        ms={workedMs(task.messages, before, start, last, task.waited)}
        startOpen={openAt !== undefined && openAt > start && openAt < last}
      >
        {latest && stepsBlock}
        {range(start + 1, last)}
        {doneBefore(last)}
      </WorkedLine>,
      // One that took over halfway comes after the question it didn't ask, and before its own answer.
      ...tookOver(start + 2, to),
      note(last, false),
    ];
  };

  const conversation = level === "expert" && <ConversationRow task={task} onSummarise={onSummarise} />;
  const attached = quick ? task.attachments[0] : undefined;
  const heading =
    renaming || retitling ? (
      <RenameField
        title={editableTitle(task.title)}
        label={t("menu.rename")}
        returnTo={`title:${task.id}`}
        onDone={(title) => {
          setRetitling(false);
          onRenamed?.(title);
        }}
      />
    ) : (
      // The task's heading. The hint is the only sign of the double-click; the keyboard renames from the menu bar.
      // It takes the focus back after a rename, so it can be focused, but it isn't a stop for Tab.
      <h1
        className="retitle"
        tabIndex={-1}
        data-rename-return={`title:${task.id}`}
        title={titleCut ? task.title : undefined}
        onPointerEnter={(e) => {
          const text = e.currentTarget.firstElementChild;
          setTitleCut(!!text && text.scrollWidth > text.clientWidth);
        }}
        onDoubleClick={() => onRenamed && setRetitling(true)}
      >
        <span className="truncate">{task.title}</span>
        {onRenamed && (
          <span className="tip" aria-hidden="true">
            {t("task.renameHint")}
          </span>
        )}
      </h1>
    );

  return (
    <main className="main">
      <div className="top">
        <span className="crumb">
          {quick && (
            <>
              <b>{t("quick.title")}</b>
              <span className="t3">·</span>
              {attached ? (
                // The rename field's Enter and Escape put the focus back here, as on the heading it stands for.
                <span className="t3 truncate" tabIndex={-1} data-rename-return={`title:${task.id}`}>
                  {fileName(attached)}
                  {t("quick.notInProject")}
                </span>
              ) : (
                <>
                  {heading}
                  <span className="t3 tail">{t("quick.notInProject")}</span>
                </>
              )}
            </>
          )}
          {project && (
            <>
              <button type="button" className="link crumb-project" title={project.name} onClick={onOpenProject}>
                {project.name}
              </button>
              <span className="t3">/</span>
            </>
          )}
          {/* A quick edit that shows its file's name has no title here to rename. */}
          {!quick && heading}
          {attached && renaming && heading}
        </span>
        <span className="grow" />
        {quick && task.status !== "draft" && (
          <MoveMenu projects={projects} disabled={busyStatus(task.status)} onMove={onMove} onNewProject={onMoveToNew} />
        )}
        {/* While it runs, the line above the composer and Recent already say so: a third sign would be noise. */}
        {task.status !== "running" && <TaskTag task={task} />}
        {(live || task.summarising) && (
          <button type="button" className="tbtn" title={withShortcut(t("task.stop"), ".")} onClick={onStop}>
            <Icon name="stop" />
            {t("task.stop")}
          </button>
        )}
      </div>
      {task.status === "draft" ? (
        <DraftEditor
          task={task}
          projects={projects}
          allowNoProject={allowNoProject}
          onNewProject={onNewProject}
          attach={attach}
          onSave={onSaveDraft}
          onStart={onStartSaved}
          modelPicker={modelPicker}
          skills={skills}
          offers={(projectId, chosen, onChoose) => ({
            skills: skillOffers?.(projectId, chosen, onChoose),
            actions: [menuAction(t, "project"), menuAction(t, "model")],
            folder: projectFolder(
              api,
              projects.find((p) => p.id === projectId),
            ),
          })}
        />
      ) : (
        <div className={quick ? "qe" : "task"}>
          <div className="mid">
            <div
              className="scroll"
              ref={scroller}
              onScroll={(e) => {
                const el = e.currentTarget;
                // The page's own jump, which counts once: the user coming back to the same place is the user.
                const own = el.scrollTop === autoTop.current;
                autoTop.current = -1;
                if (own || holdEnd.current) return;
                pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
              }}
            >
              <div className="col">
                {debug && <DebugStrip task={task} view={log} />}
                <div className="msg mine">
                  <div className="you">
                    {task.brief && <BoxText text={task.brief} folder={task.workdir} onOpenFile={openPointed} />}
                    <AttachedFiles paths={task.messages[0]?.attachments ?? firstFiles(task)} />
                    {task.messages[0]?.research && <ResearchMark />}
                  </div>
                  {task.brief && (
                    <BoxCopy text={task.brief} folder={task.workdir} at={task.messages[0]?.at ?? task.createdAt} />
                  )}
                </div>
                {turnsOf(task.messages).map((r) => (
                  <Fragment key={r.start}>
                    {task.messages[r.start]?.folderBack && (
                      <FolderNote task={task} {...(task.messages[r.start]?.folderBack ?? { to: "" })} />
                    )}
                    {r.start > 0 && note(r.start)}
                    {turn(r)}
                  </Fragment>
                ))}
                {older.length > 0 && (
                  <ActivityLog key="older" activity={older} live={false} debug={log} thinking={thinkingAfter(older)} />
                )}
                {withSummaries({ task, level }, tail, end, end, (lines, last, key) =>
                  lines.length > 0 || (last && waiting) ? (
                    <ActivityLog
                      key={key}
                      activity={lines}
                      live={live && last}
                      folded={researching}
                      waiting={last ? waiting : undefined}
                      debug={log}
                      thinking={thinkingAfter(lines)}
                    />
                  ) : null,
                )}
                {draft && <TypedMessage key={`draft-${end}`} text={draft} onShown={followDraft} />}
                {planDraft && <ResearchPlanCard api={api} task={task} project={project} draft={planDraft} />}
                <ResearchRunView api={api} task={task} reading={reading} />
                <ResearchCard
                  api={api}
                  task={task}
                  onAct={(action) => onResearch(() => api.research.act(task.id, action))}
                  onGrow={follow}
                />
                {/* A follow-up hides the earlier turn's preview until it ends, so the preview isn't left under the new
                    instruction as if this turn had made it. */}
                {previewed.length > 0 && !(live && runStart > 0 && pickedInRun !== runStart) && (
                  <Artifact
                    api={api}
                    task={task}
                    files={previewed}
                    picked={picked}
                    onPick={setPicked}
                    onError={onError}
                  />
                )}
                {task.folder?.restored && (
                  <FolderNote task={task} to={task.folder.at} left={task.folder.restored.failed?.map((f) => f.path)} />
                )}
                {task.status === "stopped" &&
                  (task.interrupted && task.sandboxNotReady ? (
                    // A resume that failed on the sandbox shows what to install, and runs it again once it's fixed.
                    <TaskSandboxNotice
                      api={api}
                      provider={task.provider ?? "codex"}
                      readiness={task.sandboxNotReady}
                      onReady={onResume}
                      onError={onError}
                    />
                  ) : task.interrupted ? (
                    <div className="agent row">
                      {/* Only the note is grey: Resume is a normal button. */}
                      <span className="grow t3">
                        {t("task.interrupted")}
                        {/* A resume that failed, for example offline, says why; Resume stays to try again. */}
                        {task.error && (
                          <>
                            <br />
                            {t("task.failed", { error: task.error })}
                          </>
                        )}
                      </span>
                      {/* A resume its AI's program is too old for: the Update button is in Settings. */}
                      {task.updateCli && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => task.updateCli && onOpenSettings(task.updateCli)}
                        >
                          {t("task.openAccounts")}
                        </button>
                      )}
                      <button type="button" className="btn" onClick={onResume}>
                        {t("task.resume")}
                      </button>
                    </div>
                  ) : (
                    !stopCard && <p className="agent t3">{t("task.stopped")}</p>
                  ))}
                {task.status === "failed" &&
                  !task.research?.hold &&
                  (task.sandboxNotReady ? (
                    // The sandbox couldn't start, so the notice says what to install instead of the plain sentence.
                    <TaskSandboxNotice
                      api={api}
                      provider={task.provider ?? "codex"}
                      readiness={task.sandboxNotReady}
                      onReady={onResume}
                      onError={onError}
                    />
                  ) : task.contextFull ? (
                    <ContextFull task={task} level={level} onNewTask={onNewTask} onRetry={onRetryShorter} />
                  ) : task.signIn ? (
                    // The AI's sign-in expired or was never made: the way to sign in is in Settings, one click away.
                    <div className="agent row">
                      <span className="grow">{t("task.failed", { error: task.error ?? "" })}</span>
                      <button type="button" className="btn" onClick={() => onOpenSettings()}>
                        {t("task.openSettings")}
                      </button>
                    </div>
                  ) : task.updateCli ? (
                    // The AI's program is too old: its Update button is in Settings, one click away.
                    <div className="agent">
                      <p className="failure">{t("task.failed", { error: task.error ?? "" })}</p>
                      <div className="fail-acts">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => task.updateCli && onOpenSettings(task.updateCli)}
                        >
                          {t("task.openAccounts")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="agent">
                      <p className="failure">{t("task.failed", { error: task.error ?? "" })}</p>
                      <GuideHelp on="taskFailed" />
                    </div>
                  ))}
                {checked ? (
                  <BriefCheck review={checked}>{reviewButton}</BriefCheck>
                ) : (
                  // Work with no check to read, such as an answer in the chat, is marked reviewed at its end.
                  reviewButton && <div className="agent row reviewed-row">{reviewButton}</div>
                )}
                {task.research && !live && (
                  <ResearchChecks research={task.research} follows={!!checked?.checkYourself.length} />
                )}
                <ResearchNext
                  task={task}
                  onPick={(request) => {
                    setMessage((typed) => (typed.trim() ? `${typed.trimEnd()}\n\n${request}` : request));
                    document.querySelector<HTMLElement>(".composer .md-editor.brief [contenteditable]")?.focus();
                  }}
                />
                <SummaryHint task={task} onNewTask={onNewTask} onClose={onCloseSummaryHint} />
                {suggestion && onCloseSuggestion && (
                  <SuggestionLine suggestion={suggestion} onClose={onCloseSuggestion} />
                )}
              </div>
              {/* In the scroller, held at its bottom: the page scrolls under the composer, and so does the scrollbar. */}
              <div className="foot">
                <div className="col">
                  {task.status === "running" && <Working />}
                  {task.summarising && <Summarising />}
                  {/* Always there, so a screen reader hears when a question or approval starts waiting, log open or
                    not. */}
                  <span className="sr-only" aria-live="polite">
                    {waiting && t(waiting === "question" ? "activity.asking" : "activity.approval")}
                  </span>
                  {task.question ? (
                    <QuestionCard
                      key={task.question.id}
                      round={`${task.id}:round:${task.question.id}`}
                      question={task.question}
                      draft={answer}
                      onDraft={setAnswer}
                      onSend={send}
                      attach={attach(answerFiles, setAnswerFiles)}
                    />
                  ) : task.approval ? (
                    <ApprovalCard approval={task.approval} t={t} onDecide={onDecide} />
                  ) : (
                    <>
                      {planDraft && (
                        <ResearchStartRow
                          draft={planDraft}
                          onStart={(plan) => onResearch(() => api.research.start(task.id, plan))}
                          onCancel={() => onResearch(() => api.research.act(task.id, "cancel"))}
                        />
                      )}
                      <Composer
                        value={message}
                        onChange={setMessage}
                        onSubmit={() => {
                          // One at a time: copying the files takes a moment, and a second Send would run it twice.
                          if (followSending.current) return;
                          followSending.current = true;
                          // Cleared once it's sent, unless the user changed them meanwhile, so a failed send keeps both.
                          const text = message;
                          const files = messageFiles;
                          // The AI changes the plan as it reads on the card, so what was typed there goes first.
                          const saved = planDraft ? planDraft.flush() : Promise.resolve(true);
                          const send = () =>
                            asResearch ? onFollowUp(text.trim(), files, true) : onFollowUp(text.trim(), files);
                          void saved
                            .then((ok) => ok && send())
                            .then((sent) => {
                              followSending.current = false;
                              if (!sent) return;
                              dropSent(`${task.id}:research`, asResearch);
                              setAsResearch(false);
                              dropSent(`${task.id}:message`, text);
                              dropSent(`${task.id}:messageFiles`, files);
                              dropSent(`${task.id}:skillPicked`, skillPicked);
                              setSkillPicked((current) => (current === skillPicked ? "" : current));
                              setMessage((current) => (current === text ? "" : current));
                              setMessageFiles((current) => (current === files ? [] : current));
                            });
                        }}
                        label={
                          live
                            ? t("composer.busy")
                            : planning
                              ? t("research.plan.change")
                              : quick
                                ? t("composer.another")
                                : t("composer.followup")
                        }
                        offers={offers}
                        hint={planning ? t("research.plan.change") : undefined}
                        skill={nextSkill}
                        research={
                          asResearch && mayResearch(task)
                            ? { onRemove: () => setAsResearch(false) }
                            : task.research?.phase === "plan" && !planning && !live
                              ? { onRemove: () => void onResearch(() => api.research.act(task.id, "cancel")) }
                              : mayResearch(task)
                                ? { onAdd: () => setAsResearch(true), disabled: live }
                                : null
                        }
                        sendLabel={t("composer.send")}
                        sendOff={live || task.summarising}
                        minHeight={44}
                        attach={attach(messageFiles, setMessageFiles)}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="side-col">
            {quick ? (
              <WhatChanged
                api={api}
                task={task}
                made={made}
                live={live}
                onSaveCopy={onSaveCopy}
                onRestore={onRestore}
                onError={onError}
                skillTitles={skillTitles}
                makeSkillRow={makeSkillRow}
                conversation={conversation}
                sources={task.research && <ResearchSources research={task.research} />}
              />
            ) : (
              <aside className="rp">
                <div className="body">
                  <h3>{t(madeHeading(made))}</h3>
                  {made.length === 0 && <p className="empty">{t("task.noFiles")}</p>}
                  <ShortList
                    items={made}
                    render={(f) => (
                      <MadeFile
                        key={f.path}
                        task={task}
                        path={f.path}
                        unkept={task.unkept?.includes(f.path)}
                        onRestore={onRestore}
                        onSelect={gone(f) ? undefined : () => showFile(f.path)}
                      />
                    )}
                  />
                  <WholeFolder api={api} task={task} busy={folderBusy} onError={onError} />
                  {task.research && <ResearchSources research={task.research} />}
                  {used.length > 0 && <h3>{t("task.used")}</h3>}
                  {used.map(({ path, attached }) => (
                    <FileLine key={path} path={path} sub={attached ? t("task.attachedFile") : undefined} />
                  ))}
                  <SkillsFollowed task={task} titles={skillTitles} makeRow={makeSkillRow} />
                  <h3>{t("task.settings")}</h3>
                  <TaskModel api={api} task={task} level={level} onChange={onModel} />
                  {skills && onSkill && (
                    <SkillPicker
                      row
                      skills={skills}
                      projectId={task.projectId}
                      value={skillNow(task, skills)}
                      onChange={onSkill}
                      pending={skillNow(task, skills) !== (task.skillRun ?? null)}
                    />
                  )}
                  {conversation}
                  <div className="setrow">
                    <Icon name="folder" />
                    <span className="grow">
                      <span className="k">{t("task.savesTo")}</span>
                      {/* The task's own folder: a task that ran keeps it when its project gets another one. */}
                      {project ? (
                        <span className="v path">
                          <span dir="ltr" title={task.workdir}>
                            {task.workdir}
                          </span>
                        </span>
                      ) : (
                        <span className="v">{t("task.tempFolder")}</span>
                      )}
                    </span>
                  </div>
                </div>
              </aside>
            )}
            {hasResult(task) && <ResultReportRow onOpen={() => setReporting(true)} />}
          </div>
          <ResultReportDialog api={api} task={task} open={reporting} onOpenChange={setReporting} />
        </div>
      )}
    </main>
  );
}

/**
 * A task saved for later, open to change before it starts: the task box the home has, with the brief, its files and
 * its project. Save changes keeps them for later; Start keeps them and starts the task.
 */
function DraftEditor({
  task,
  projects,
  allowNoProject,
  onNewProject,
  attach,
  onSave,
  onStart,
  modelPicker,
  skills,
  offers,
}: {
  task: TaskT;
  projects: Project[];
  allowNoProject: boolean;
  onNewProject: () => void;
  attach: (files: string[], set: (update: (prev: string[]) => string[]) => void) => Attachments;
  /** Resolves true once the edit is saved, false when it failed and the box should keep it. */
  onSave: (edit: NewTaskInput) => Promise<boolean>;
  onStart: (projectId: string | null) => void;
  /** The AI and model it starts on, to the right of the project picker, for the project picked there. */
  modelPicker?: (projectId: string | null) => React.ReactNode;
  /** Every skill, for the skill button beside the project picker; missing where the button doesn't show. */
  skills?: Skill[];
  /** What "/" and "@" list in the box, for the project picked there and its skill. */
  offers: (...of: Parameters<SkillOffers>) => BoxOffers;
}) {
  const t = useT();
  const [brief, setBrief] = useState(task.brief);
  const [files, setFiles] = useState(task.attachments);
  const [projectId, setProjectId] = useState(task.projectId);
  const [skill, setSkill] = useState(task.skill ?? null);
  const [research, setResearch] = useState(researchOpen(task));
  // A skill that isn't on in the project picked now goes back to the AI's choice.
  const given = skill !== null && skills && choosable(skills, projectId).some((s) => s.id === skill) ? skill : null;
  const changed =
    brief.trim() !== task.brief ||
    projectId !== task.projectId ||
    research !== researchOpen(task) ||
    (skills !== undefined && given !== (task.skill ?? null)) ||
    files.length !== task.attachments.length ||
    files.some((f, i) => f !== task.attachments[i]);
  // One save at a time: a second click before the first returns would save, or start, twice.
  const busy = useRef(false);
  const save = async (): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    try {
      // Without the button, the skill saved on the task stays as it is.
      const kept = skills ? given : (task.skill ?? null);
      return await onSave({
        brief: brief.trim(),
        projectId,
        attachments: files,
        ...(kept ? { skill: kept } : {}),
        ...(research ? { research } : {}),
      });
    } finally {
      busy.current = false;
    }
  };
  // The edits go first, so the task starts with the brief as it reads now.
  const start = async () => {
    if (busy.current || (changed && !(await save()))) return;
    onStart(projectId);
  };
  return (
    <div className="scroll">
      <div className="col draft-col">
        <p className="t2 draft-note">{t("task.notStarted")}</p>
        <ContinuesFrom task={task} />
        <Composer
          value={brief}
          onChange={setBrief}
          onSubmit={() => void start()}
          label={t("composer.placeholder")}
          offers={{
            ...offers(projectId, given, setSkill),
            first: research ? [] : [researchAction(t, () => setResearch(true))],
          }}
          research={research ? { onRemove: () => setResearch(false) } : { onAdd: () => setResearch(true) }}
          attach={attach(files, setFiles)}
          sendLabel={t("board.start")}
          onSaveLater={() => void save()}
          laterLabel={t("draft.save")}
          laterDisabled={!changed}
        />
        <div className="under">
          <ProjectPicker
            projects={projects}
            value={projectId}
            onChange={setProjectId}
            onNewProject={onNewProject}
            allowNone={allowNoProject}
          />
          {skills && <SkillPicker skills={skills} projectId={projectId} value={given} onChange={setSkill} />}
          {modelPicker?.(projectId)}
        </div>
      </div>
    </div>
  );
}
