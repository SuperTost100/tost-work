import { type ReactNode, useContext, useState } from "react";
import { WorkingDots } from "@/components/TaskTag";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import type { Language } from "../../../shared/i18n";
import type { Level, Task } from "../../../shared/model";
import {
  canSummarise,
  fullness,
  percent,
  type Summary,
  type SummaryOutcome,
  splitAtSummaries,
  suggestsNewTask,
} from "../../../shared/summaries";

/** "1st", "2nd", "3rd"; "1ª" in Italian, where what's counted is feminine: "volta". */
function ordinal(lang: Language, n: number): string {
  if (lang === "it") return `${n}ª`;
  const end = { one: "st", two: "nd", few: "rd" }[new Intl.PluralRules("en", { type: "ordinal" }).select(n) as string];
  return `${n}${end ?? "th"}`;
}

const IN_WORDS: Record<Language, Record<number, string>> = {
  en: { 2: "second", 3: "third" },
  it: { 2: "seconda", 3: "terza" },
};

/** "14%", or in Italian "al 14%", which takes an apostrophe before the numbers that start with a vowel: "all'80%". */
const at = (lang: Language, n: number): string => {
  if (lang === "en") return `${n}%`;
  return n === 1 || n === 8 || n === 11 || (n >= 80 && n < 90) ? `all'${n}%` : `al ${n}%`;
};

const count = (lang: Language, n: number): string => n.toLocaleString(lang, { useGrouping: "always" });

/** One thing that stayed as it was, or that went into the summary. */
function Kept({ stays = false, title, sub }: { stays?: boolean; title: string; sub: string }) {
  return (
    <li className={stays ? "kp keep" : "kp"}>
      <Icon name={stays ? "check" : "list-check"} />
      <span>
        <b>{title}</b>
        <span className="sub">{sub}</span>
      </span>
    </li>
  );
}

/** Where the AI summarised the conversation (#168): one quiet line, that opens onto what stayed and what was shortened. */
export function SummaryLine({
  summary,
  nth,
  task,
  level,
}: {
  summary: Summary;
  /** Which of the task's summaries it is, from 1. */
  nth: number;
  task: Task;
  level: Level;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const [open, setOpen] = useState(false);
  const { trigger, provider, words, before, after, window } = summary;
  const expert = level === "expert";
  const n = (tokens: number) => count(lang, tokens);
  // Claude Code counts only the messages afterwards, so its two numbers don't go side by side as if they compared.
  const whole = provider === "codex";
  const label =
    trigger === "manual"
      ? t("summary.manual")
      : nth === 1
        ? t("summary.auto")
        : t("summary.nth", { nth: IN_WORDS[lang][nth] ?? ordinal(lang, nth) });
  return (
    <div className="answered ctx">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="list-check" />
        <span>{label}</span>
        {expert && before && (
          <span className="n">
            {whole && after
              ? t("summary.fromAbout", { before: n(before), after: n(after) })
              : t("summary.from", { before: n(before) })}
          </span>
        )}
        <Icon name="down" className="chev" />
      </button>
      {open && (
        <div className="ctx-body">
          <p>{t(trigger === "manual" ? "summary.whyAsked" : "summary.why")}</p>
          <h4>{t("summary.stays")}</h4>
          <ul>
            {words === "all" ? (
              <Kept stays title={t("summary.words")} sub={t(`summary.words.${provider}`)} />
            ) : (
              <Kept stays title={t("summary.wordsSome")} sub={t("summary.wordsSome.sub")} />
            )}
            <Kept stays title={t("summary.instructions")} sub={t("summary.instructions.sub")} />
            {task.files.some((f) => f.role === "made") && (
              <Kept stays title={t("summary.files")} sub={t("summary.files.sub")} />
            )}
            {(task.skillsUsed?.length || task.skillsChosen?.length) && (
              <Kept stays title={t("summary.skills")} sub={t("summary.skills.sub")} />
            )}
          </ul>
          <h4>{t("summary.shortened")}</h4>
          <ul>
            <Kept title={t("summary.read")} sub={t("summary.read.sub")} />
            <Kept title={t("summary.notes")} sub={t("summary.notes.sub")} />
          </ul>
          <p className="last">{t("summary.forgot")}</p>
          {expert && (
            <div className="nums">
              {before && <span className="tag">{t("summary.before", { n: n(before) })}</span>}
              {after && (
                <span className="tag">
                  {t(whole ? "summary.afterAbout" : "summary.afterMessages", { n: n(after) })}
                </span>
              )}
              <span className="tag">
                {trigger === "manual"
                  ? t("summary.asked")
                  : before && window
                    ? t("summary.byItselfAt", { at: at(lang, percent(before, window)) })
                    : t("summary.byItself")}
              </span>
              <span className="tag">{t("summary.time", { nth: ordinal(lang, nth) })}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The activity lines that show together, split by the summaries that came between them: each one's line where it
 * happened. `show` draws a stretch of lines, and gets `last` for the one after every summary.
 */
export function withSummaries<A extends { at: string }>(
  { task, level }: { task: Task; level: Level },
  lines: A[],
  /** Where the lines are: between which messages, counted as `Summary.msg` counts them. */
  from: number,
  to: number,
  show: (lines: A[], last: boolean, key: string) => ReactNode,
): ReactNode[] {
  const parts = splitAtSummaries(lines, task.summaries ?? [], from, to);
  return parts.flatMap(({ summary, nth, lines: some }, i) => [
    summary && <SummaryLine key={`summary-${nth}`} summary={summary} nth={nth} task={task} level={level} />,
    show(some, i === parts.length - 1, `lines-${from}-${nth}`),
  ]);
}

/** Once per task, after its third summary: a new task would do better for new work. */
export function SummaryHint({ task, onNewTask, onClose }: { task: Task; onNewTask: () => void; onClose: () => void }) {
  const t = useT();
  if (!suggestsNewTask(task)) return null;
  const times = task.summaries?.length ?? 0;
  return (
    <div className="hint" role="note">
      <Icon name="list-check" />
      <span className="grow">
        <b>{t("summary.many", { times: times === 3 ? t("summary.three") : String(times) })}</b> {t("summary.manyWhy")}
        <span className="hint-act">
          <button
            type="button"
            className="btn"
            title={t("summary.newTaskHint")}
            disabled={task.summarising}
            onClick={onNewTask}
          >
            {t("summary.newTask")}
          </button>
        </span>
      </span>
      <button
        type="button"
        className="iconbtn"
        title={t("summary.closeHint")}
        aria-label={t("summary.closeHintName")}
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** A task that stopped because its conversation can't get any shorter: what happened, and the two ways to go on. */
export function ContextFull({
  task,
  level,
  onNewTask,
  onRetry,
}: {
  task: Task;
  level: Level;
  onNewTask: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  return (
    <div className="agent">
      <p className="failure">
        {t(task.summaries?.length ? "task.full" : "task.fullFirst")}
        <span className="why">{t("task.fullWhy")}</span>
        {level === "expert" && task.contextFull?.said && <code>{task.contextFull.said}</code>}
      </p>
      <div className="fail-acts">
        <button
          type="button"
          className="btn dark"
          title={t("summary.newTaskHint")}
          disabled={task.summarising}
          onClick={onNewTask}
        >
          {t("summary.newTask")}
        </button>
        <button
          type="button"
          className="btn"
          title={t("summary.retryHint")}
          disabled={task.summarising}
          onClick={onRetry}
        >
          {t("summary.retry")}
        </button>
      </div>
    </div>
  );
}

/** Expert's row in the task's settings: how full the conversation is, how often it was summarised, and Summarise. */
export function ConversationRow({
  task,
  onSummarise,
}: {
  task: Task;
  /** Resolves with how it ended, or null when it failed and the app has said why. */
  onSummarise: () => Promise<SummaryOutcome | null>;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  // After which message the AI found nothing to shorten: with one more, it may.
  const [nothingAt, setNothingAt] = useState<number | null>(null);
  if (!task.sessionId) return null;
  const full = fullness(task);
  const times = task.summaries?.length ?? 0;
  const state = [
    full === null ? times === 0 && t("summary.notCounted") : t("summary.full", { at: at(lang, full) }),
    times > 0 && (times === 1 ? t("summary.once") : t("summary.times", { n: String(times) })),
  ]
    .filter((part) => part !== false)
    .join(" · ");
  const text = (
    <>
      <Icon name="list-check" />
      <span className="grow">
        <span className="k">{t("summary.row")}</span>
        <span className="v">{state.charAt(0).toUpperCase() + state.slice(1)}</span>
        <span className="v" role="status">
          {nothingAt === task.messages.length && !task.summarising && t("summary.nothing")}
        </span>
      </span>
    </>
  );
  if (!canSummarise(task)) return <div className="setrow model-row conversation-row">{text}</div>;
  return (
    <button
      type="button"
      className="setrow press model-row conversation-row"
      onClick={() => {
        setNothingAt(null);
        void onSummarise().then((outcome) => outcome === "nothing" && setNothingAt(task.messages.length));
      }}
    >
      {text}
      <span className="act">{t("summary.now")}</span>
    </button>
  );
}

/** Above the box while the AI summarises because the user asked. */
export function Summarising() {
  const t = useT();
  return (
    <div className="working" role="status">
      <WorkingDots />
      <span className="truncate">{t("summary.doing")}</span>
    </div>
  );
}

/** In a task saved for later that carries on from another one: which one, and what comes along. */
export function ContinuesFrom({ task }: { task: Task }) {
  const t = useT();
  return task.continues ? (
    <p className="t2 draft-note">{t("summary.continues", { title: task.continues.title })}</p>
  ) : null;
}
