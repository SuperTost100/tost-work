import { Popover } from "@base-ui/react/popover";
import {
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { fileName } from "@/components/FileLine";
import { Switch } from "@/components/Switch";
import { WorkingDots } from "@/components/TaskTag";
import { type Cites, CitesContext } from "@/lib/cites";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import { type MessageKey, translate } from "../../../shared/i18n";
import { hhmm, sentText, whenText } from "../../../shared/jobText";
import { type AgentProvider, AI_NAME, type Project, type Task } from "../../../shared/model";
import {
  answeredCount,
  comparable,
  DEPTHS,
  type Finding,
  goodSources,
  MAX_SOURCES,
  mayOpen,
  ofWeek,
  PLAN_QUESTIONS_MAX,
  type PlanNow,
  passagesOf,
  planFrom,
  planOpen,
  REPORT_FORMATS,
  type ReportFormat,
  type Research,
  type ResearchAction,
  type ResearchPlan,
  type Source,
  type SourceTrust,
  serves,
  siteOf,
  trustOf,
  type UseRange,
} from "../../../shared/research";

const FORMAT_NAME: Record<ReportFormat, string> = { word: "Word", pdf: "PDF" };
/** How long after the last key the plan is saved. */
const SAVE_AFTER = 400;
/** How often the plan's use is read: while the user looks at the card, since other tasks use it too, and in a run. */
const USE_ON_CARD = 60_000;
const USE_IN_RUN = 5 * 60_000;
/** Sources listed before the rest fold under a button. */
const SOURCES_FIRST = 8;

/** "Ricerca approfondita" on the message that asked for one. */
export function ResearchMark() {
  const t = useT();
  return (
    <span className="out dr-mark">
      <Icon name="world-2" />
      {t("research.name")}
    </span>
  );
}

/** "alle 18:40" today, "domani 09:00" on another day. */
function useWhen(): (at: string) => string {
  const t = useT();
  const lang = useContext(LanguageContext);
  return (at) => {
    const when = new Date(at);
    const now = new Date();
    return when.toDateString() === now.toDateString()
      ? t("research.at", { time: hhmm(when) })
      : whenText(lang, when, now);
  };
}

const connection = {
  subscribe: (changed: () => void) => {
    window.addEventListener("online", changed);
    window.addEventListener("offline", changed);
    return () => {
      window.removeEventListener("online", changed);
      window.removeEventListener("offline", changed);
    };
  },
  get: () => navigator.onLine,
};

/** How much of the AI's plan is used now, read once and then again `every` so many milliseconds, when given. */
function usePlanUse(api: TostWorkApi, task: Task, every: number | null): PlanNow | null {
  // Of which AI it is: after a change of AI, the last one's no longer shows.
  const [read, setRead] = useState<{ on: AgentProvider; use: PlanNow | null } | null>(null);
  const on = task.next?.provider ?? task.provider ?? "codex";
  useEffect(() => {
    let alive = true;
    // Without an answer the card says nothing about it: reading it is a help, not a condition.
    const ask = () =>
      void api.research.use(task.id).then(
        (use) => alive && setRead({ on, use }),
        () => alive && setRead(null),
      );
    ask();
    const again = every ? setInterval(ask, every) : undefined;
    return () => {
      alive = false;
      clearInterval(again);
    };
  }, [api, task.id, on, every]);
  return read?.on === on ? read.use : null;
}

/** The plan as the user is changing it. It's saved as they go, so it's there after a restart. */
export interface PlanDraft {
  plan: ResearchPlan;
  /** Null when it can't start as it is. */
  ready: ResearchPlan | null;
  change: (plan: ResearchPlan) => void;
  /** Saves what's not saved yet. Resolves false when it failed. */
  flush: () => Promise<boolean>;
}

export function usePlanDraft(api: TostWorkApi, task: Task, onError: (err: unknown) => void): PlanDraft | null {
  const saved = planOpen(task) ? task.research?.plan : undefined;
  const savedText = saved ? JSON.stringify(saved) : "";
  const [draft, setDraft] = useState({ from: savedText, plan: saved });
  // What this window saved, so its own changes coming back don't undo what was typed meanwhile.
  const sent = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const unsaved = useRef<ResearchPlan | null>(null);
  if (draft.from !== savedText)
    setDraft({ from: savedText, plan: draft.plan && sent.current.has(savedText) ? draft.plan : saved });
  const saving = useRef<Promise<boolean> | null>(null);
  const flush = async (): Promise<boolean> => {
    clearTimeout(timer.current);
    // The ones on their way end first: if one fails, its plan waits here again and nothing goes on without it.
    while (saving.current) if (!(await saving.current)) return false;
    const plan = unsaved.current;
    unsaved.current = null;
    if (!plan) return true;
    sent.current.add(JSON.stringify(plan));
    saving.current = api.research.savePlan(task.id, plan).then(
      () => true,
      (err: unknown) => {
        // The next save tries it again, unless something newer waits.
        unsaved.current ??= plan;
        onError(err);
        return false;
      },
    );
    const done = await saving.current;
    saving.current = null;
    return done;
  };
  const latest = useRef(flush);
  latest.current = flush;
  // A plan given up, started or changed by the AI takes with it what wasn't saved of the one before.
  useEffect(() => {
    if (sent.current.has(savedText)) return;
    clearTimeout(timer.current);
    unsaved.current = null;
  }, [savedText]);
  // Leaving the task saves what was typed last.
  useEffect(() => () => void latest.current(), []);
  if (!saved || !draft.plan) return null;
  return {
    plan: draft.plan,
    ready: planFrom(draft.plan),
    flush,
    change: (plan) => {
      setDraft((now) => ({ ...now, plan }));
      // Only a plan that could start is saved. One with no question yet stays on the card.
      unsaved.current = planFrom(plan);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void latest.current(), SAVE_AFTER);
    },
  };
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="dr-sec">
      <h4>{title}</h4>
      <div>{children}</div>
    </section>
  );
}

/** One of a few, as the board's filters are drawn. */
function Pick<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
}: {
  label: string;
  name: string;
  options: { id: T; text: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(({ id, text }) => (
        <label key={id}>
          <input type="radio" name={name} checked={value === id} onChange={() => onChange(id)} className="sr" />
          <span className={value === id ? "on" : undefined}>{text}</span>
        </label>
      ))}
    </div>
  );
}

function Warning({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <p className="dr-warn" role="status">
      <Icon name="alert" />
      <span>
        <b>{title}</b> {children}
      </span>
    </p>
  );
}

/** The share of the limit from which the card warns that it may run out, when nobody knows what a research takes. */
const TIGHT = 85;
/** "5-9%", or "5%" when that's all there is to go by. */
const part = ({ low, high }: UseRange): string => (low === high ? `${low}%` : `${low}–${high}%`);

/** The plan, before the research spends anything: the user changes it here, or writes what to change in the box. */
export function ResearchPlanCard({
  api,
  task,
  project,
  draft: { plan, change },
}: {
  api: TostWorkApi;
  task: Task;
  project: Project | null;
  draft: PlanDraft;
}) {
  const t = useT();
  const when = useWhen();
  const use = usePlanUse(api, task, USE_ON_CARD);
  const online = useSyncExternalStore(connection.subscribe, connection.get);
  const list = useRef<HTMLOListElement>(null);
  // The question to put the cursor in once it's drawn: a new one, or the one next to a question taken out.
  const focus = useRef<number | null>(null);
  const count = plan.questions.length;
  useEffect(() => {
    if (focus.current === null) return;
    list.current?.querySelectorAll("textarea")[focus.current]?.focus();
    focus.current = null;
  });
  // A question is its place in the list: its text changes at each key.
  const rows = plan.questions.map((question, i) => ({ question, i, id: `q${i}` }));
  const questions = (next: string[], at: number) => {
    focus.current = Math.max(0, Math.min(at, next.length - 1));
    change({ ...plan, questions: next });
  };
  const run = task.next ?? task;
  const provider: AgentProvider = run.provider ?? "codex";
  const ai = AI_NAME[provider];
  const range = use?.takes?.[plan.depth];
  const hours = String(Math.round((use?.minutes ?? 300) / 60));
  // What a research takes is known only for the short limit, so the week's counts by itself.
  const tight =
    !!use && (use.percent + (range?.high ?? 0) >= (range ? 100 : TIGHT) || (use.week?.percent ?? 0) >= TIGHT);
  const hasFiles = project !== null || task.attachments.length > 0;
  return (
    <article className="dr-plan" aria-label={t("research.plan")}>
      <header>
        <b>{t("research.plan")}</b>
        <span>{t("research.plan.sub")}</span>
      </header>
      {!online && <Warning title={t("research.warn.offline")}>{t("research.warn.offline.sub")}</Warning>}
      {!plan.web && !plan.files && <Warning title={t("research.warn.where")} />}
      {!plan.questions.some((q) => q.trim()) && <Warning title={t("research.warn.questions")} />}
      <Section title={t("research.what")}>
        <ol className="dr-qs" ref={list}>
          {rows.map(({ question, i, id }) => (
            <li key={id}>
              <textarea
                rows={1}
                value={question}
                maxLength={300}
                aria-label={t("research.question", { n: String(i + 1) })}
                placeholder={t("research.question.empty")}
                onChange={(e) =>
                  change({ ...plan, questions: plan.questions.map((q, j) => (j === i ? e.target.value : q)) })
                }
                onKeyDown={(e) => {
                  // A question is one line: Enter goes to the next one, or starts it.
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  e.preventDefault();
                  if (i < count - 1) list.current?.querySelectorAll("textarea")[i + 1]?.focus();
                  else if (question.trim() && count < PLAN_QUESTIONS_MAX) questions([...plan.questions, ""], count);
                }}
              />
              <button
                type="button"
                className="iconbtn"
                aria-label={t("research.question.remove", { n: String(i + 1) })}
                title={t("research.question.remove", { n: String(i + 1) })}
                disabled={count === 1}
                onClick={() =>
                  questions(
                    plan.questions.filter((_, j) => j !== i),
                    i,
                  )
                }
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          className="tbtn add"
          disabled={count >= PLAN_QUESTIONS_MAX}
          onClick={() => questions([...plan.questions, ""], count)}
        >
          <Icon name="add" />
          {t("research.question.add")}
        </button>
      </Section>
      <Section title={t("research.where")}>
        <div className="dr-where">
          <div className="w">
            <Switch label={t("research.web")} on={plan.web} onChange={(web) => change({ ...plan, web })} />
            <span>
              {t("research.web")}
              <span className="sb">{t("research.web.sub")}</span>
            </span>
          </div>
          {hasFiles && (
            <div className="w">
              <Switch
                label={project ? t("research.files", { name: project.name }) : t("research.files.attached")}
                on={plan.files}
                onChange={(files) => change({ ...plan, files })}
              />
              <span>
                {project ? t("research.files", { name: project.name }) : t("research.files.attached")}
                <span className="sb">{plan.fileNames?.join(", ") ?? t("research.files.sub")}</span>
              </span>
            </div>
          )}
        </div>
      </Section>
      <Section title={t("research.depth")}>
        <Pick
          label={t("research.depth")}
          name={`${task.id}-depth`}
          options={DEPTHS.map((id) => ({ id, text: t(`research.depth.${id}`) }))}
          value={plan.depth}
          onChange={(depth) => change({ ...plan, depth })}
        />
        <p className="est">
          <b>{t("research.depth.max", { n: String(MAX_SOURCES[plan.depth]) })}</b>{" "}
          {run.auth === "key"
            ? t("research.use.key")
            : range
              ? t(`research.use.${range.own ? "own" : "range"}${ofWeek(use) ? "Week" : ""}`, {
                  part: part(range),
                  hours,
                  ai,
                })
              : t("research.use.unknown", { ai })}
        </p>
        {use && (
          <div className="dr-use">
            <div className="bar" aria-hidden="true">
              <i className="now" style={{ width: `${use.percent}%` }} />
              {range && (
                <>
                  <i className="lo" style={{ left: `${use.percent}%`, width: `${range.low}%` }} />
                  <i
                    className="hi"
                    style={{ left: `${use.percent + range.low}%`, width: `${range.high - range.low}%` }}
                  />
                </>
              )}
            </div>
            <div className="key">
              <span className="now">
                <i />
                {t(ofWeek(use) ? "research.use.nowWeek" : "research.use.now", {
                  hours,
                  n: String(Math.round(use.percent)),
                })}
                {use.resetsAt && ` · ${t("research.use.resets", { when: when(use.resetsAt) })}`}
              </span>
              {range && (
                <span className="lo">
                  <i />
                  {t("research.use.this", { part: part(range) })}
                </span>
              )}
              {use.week && <span>{t("research.use.nowWeek", { n: String(Math.round(use.week.percent)) })}</span>}
            </div>
            <p>
              {t("research.use.all", { ai })}{" "}
              {use.others
                ? use.others === 1
                  ? t("research.use.others.one")
                  : t("research.use.others", { n: String(use.others) })
                : null}
            </p>
          </div>
        )}
        {tight && <Warning title={t("research.use.tight")}>{t("research.use.tight.sub")}</Warning>}
      </Section>
      <Section title={t("research.report")}>
        <Pick
          label={t("research.report.format")}
          name={`${task.id}-format`}
          options={REPORT_FORMATS.map((id) => ({ id, text: FORMAT_NAME[id] }))}
          value={plan.format}
          onChange={(format) => change({ ...plan, format })}
        />
        <p className="est">
          {project ? t("research.report.sub", { name: project.name }) : t("research.report.subQuick")}
        </p>
      </Section>
    </article>
  );
}

/** The two ways out of the plan, above the box, where they stay in view however long the plan is. */
export function ResearchStartRow({
  draft,
  onStart,
  onCancel,
}: {
  draft: PlanDraft;
  onStart: (plan: ResearchPlan) => Promise<unknown>;
  onCancel: () => Promise<unknown>;
}) {
  const t = useT();
  const [busy, act] = useBusy();
  const { ready } = draft;
  return (
    <div className="dr-go">
      <button
        type="button"
        className="btn dark"
        disabled={!ready || busy}
        // What's typed goes with the start, so a save on its way can't land after it.
        onClick={() => ready && act(async () => (await draft.flush()) && (await onStart(ready)))}
      >
        <Icon name="play" />
        {t("research.start")}
      </button>
      <span className="grow">
        {t(`research.depth.${draft.plan.depth}`)} · {FORMAT_NAME[draft.plan.format]}
      </span>
      <button type="button" className="tbtn" disabled={busy} onClick={() => act(onCancel)}>
        {t("research.cancel")}
      </button>
    </div>
  );
}

/** One action at a time: a second click before the first returns would run it twice. */
function useBusy(): [boolean, (run: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  return [
    busy,
    (run) => {
      setBusy(true);
      void run().finally(() => setBusy(false));
    },
  ];
}

/** The numbers of the sources something rests on. */
function Numbers({ of }: { of: number[] }) {
  const cites = useContext(CitesContext);
  if (!cites || !of.length) return null;
  return (
    <span className="cites">
      {of.map((n) => (
        <button
          type="button"
          key={n}
          className="cite"
          aria-label={cites.label(n) ?? String(n)}
          onClick={(e) => cites.open(n, e.currentTarget)}
        >
          {n}
        </button>
      ))}
    </span>
  );
}

function QuestionRow({
  question,
  finding,
  sources,
  live,
  reading,
}: {
  question: string;
  finding: Finding;
  /** How many sources it has so far. */
  sources: number;
  live: boolean;
  /** What the AI is doing now, on the question it's working on. */
  reading?: string;
}) {
  const t = useT();
  const { status, text, doubt, pages = 0 } = finding;
  const working = status === "working" && live;
  return (
    <li className={status === "done" ? "dr-q done" : working ? "dr-q now" : "dr-q"}>
      <span className="s">
        {working ? <WorkingDots /> : <Icon name={status === "done" ? "check" : "time"} />}
        <span className="sr-only">{t(`research.status.${status}`)}</span>
      </span>
      <div>
        <div className="t">
          <b>{question}</b>
          {(sources > 0 || pages > 0) && (
            <span className="n">
              {[
                sources === 1
                  ? t("research.sources.one")
                  : sources
                    ? t("research.sources.n", { n: String(sources) })
                    : "",
                pages === 1 ? t("research.pages.one") : pages ? t("research.pages.n", { n: String(pages) }) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </div>
        {text && (
          <p className="f">
            {text} <Numbers of={finding.sources} />
            {doubt && (
              <span className="mark">
                <Icon name="alert" />
                {t("research.doubt")}
              </span>
            )}
          </p>
        )}
        {working && reading && (
          <p className="live">
            <Icon name="web" />
            <span className="truncate">{reading}</span>
          </p>
        )}
      </div>
    </li>
  );
}

/** The questions of the plan, ticked off as they're answered, each with what was found. */
function Questions({ research, live, reading }: { research: Research; live: boolean; reading?: string }) {
  const good = goodSources(research);
  const rows = research.found.map((finding, i) => ({ finding, i, id: `q${i}` }));
  // An AI with helpers works on more than one question, and what it reads now is for one of them.
  const now = research.found.findLastIndex((f) => f.status === "working");
  return (
    <ol className="dr-list" aria-live={live ? "polite" : undefined}>
      {/* The plan can't change any more, so a question's place is its own. */}
      {rows.map(({ finding, i, id }) => (
        <QuestionRow
          key={id}
          question={research.plan?.questions[i] ?? ""}
          finding={finding}
          sources={good.filter((s) => serves(s, i + 1) || finding.sources.includes(s.n)).length}
          live={live}
          reading={i === now ? reading : undefined}
        />
      ))}
    </ol>
  );
}

/** A research that started: the plan ticking itself off, and once it's over, one line that opens onto it. */
export function ResearchRunView({ api, task, reading }: { api: TostWorkApi; task: Task; reading?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { research } = task;
  const live = task.status === "running";
  const use = usePlanUse(api, task, live ? USE_IN_RUN : null);
  if (!research?.plan || (research.phase !== "running" && research.phase !== "ended")) return null;
  const { plan, hold, usedAtStart } = research;
  const total = research.found.length;
  if (research.phase === "ended")
    return (
      <div className="answered dr-ended">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="world-2" />
          {t("research.ended", { n: String(answeredCount(research)), total: String(total) })}
          <Icon name="down" className="chev" />
        </button>
        {open && <Questions research={research} live={false} />}
      </div>
    );
  const read = goodSources(research).length;
  const title: MessageKey = live
    ? "research.running"
    : hold?.why === "offline"
      ? "research.paused"
      : hold || task.status === "failed"
        ? "research.held"
        : "research.stopped";
  const where = plan.web && plan.files ? "both" : plan.web ? "web" : "files";
  return (
    <section className="dr-run" aria-label={t("research.name")}>
      <div className="dr-head">
        <b>{t(title)}</b>
        <span className="tag">{read === 1 ? t("research.read.one") : t("research.read", { n: String(read) })}</span>
        {live && use && usedAtStart && comparable(use, usedAtStart) && (
          <span className="use">
            {t(ofWeek(use) ? "research.use.runningWeek" : "research.use.running", {
              hours: String(Math.round((use.minutes ?? 300) / 60)),
              n: String(Math.round(use.percent)),
              before: String(Math.round(usedAtStart.percent)),
            })}
          </span>
        )}
        <span className="pl">
          {t(total === 1 ? "research.line.one" : "research.line", {
            n: String(total),
            where: t(`research.line.${where}`),
            depth: t(`research.depth.${plan.depth}`),
            format: FORMAT_NAME[plan.format],
          })}
        </span>
      </div>
      <Questions research={research} live={live} reading={reading} />
      {live && <p className="dr-foot">{t("research.foot")}</p>}
    </section>
  );
}

function Card({
  mark,
  icon = "alert",
  title,
  children,
  acts,
  fine,
}: {
  mark: string;
  icon?: string;
  title: string;
  children: ReactNode;
  acts: ReactNode;
  fine?: string;
}) {
  return (
    <section className="dr-card" aria-label={mark}>
      <div className="k">
        <Icon name={icon} />
        {mark}
      </div>
      <b>{title}</b>
      {children}
      <div className="acts">{acts}</div>
      {fine && <p className="fine">{fine}</p>}
    </section>
  );
}

/** The other AI, when the user is signed in to it: what a research at its limit can go on with. */
function useOtherAi(api: TostWorkApi, task: Task, wanted: boolean): AgentProvider | null {
  const [other, setOther] = useState<AgentProvider | null>(null);
  const now = task.provider ?? "codex";
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    api.models.choices().then(
      ({ lists }) => alive && setOther(lists.find((l) => l.ai !== "key" && l.provider !== now)?.provider ?? null),
      // Without the list there's no button: the model can still be changed in the side panel.
      () => alive && setOther(null),
    );
    return () => {
      alive = false;
    };
  }, [api, now, wanted]);
  return other;
}

/** Which card a research that isn't working shows, or null. */
export function researchCard(task: Task): "stopped" | "limit" | "offline" | "failed" | "nothing" | null {
  const { research, status } = task;
  if (!research || status === "running") return null;
  if (research.phase === "running") {
    if (status === "failed")
      return task.signIn || task.updateCli || task.sandboxNotReady || task.contextFull
        ? null
        : (research.hold?.why ?? "failed");
    return status === "stopped" && !task.interrupted ? "stopped" : null;
  }
  const over = research.phase === "ended" && status === "done" && !goodSources(research).length;
  return over && !task.files.some((f) => f.role === "made") ? "nothing" : null;
}

/** What to do with a research that stopped before its report: each way on is a button. */
export function ResearchCard({
  api,
  task,
  onAct,
  onGrow,
}: {
  api: TostWorkApi;
  task: Task;
  onAct: (action: ResearchAction) => Promise<unknown>;
  /** The card came up or got taller, so the page may have to scroll to its end. */
  onGrow: () => void;
}) {
  const t = useT();
  const when = useWhen();
  const [busy, run] = useBusy();
  const kind = researchCard(task);
  const other = useOtherAi(api, task, kind === "limit");
  const { research } = task;
  // At the reset the card offers to go on at once. A little later, since a timer can come a moment early.
  const until = research?.hold?.until;
  const [, setReset] = useState("");
  useEffect(() => {
    const wait = until ? Date.parse(until) - Date.now() : 0;
    if (!until || wait <= 0) return;
    const reset = setTimeout(() => setReset(until), wait + 100);
    return () => clearTimeout(reset);
  }, [until]);
  // The other AI's button and the line on resuming by itself come in after the card.
  const lines = kind && `${kind} ${other} ${research?.hold?.auto}`;
  useLayoutEffect(() => {
    if (lines) onGrow();
  }, [lines, onGrow]);
  if (!kind || !research) return null;
  const { hold } = research;
  const ai = AI_NAME[task.provider ?? "codex"];
  const counts = { n: String(answeredCount(research)), total: String(research.found.length) };
  const button = (action: ResearchAction, words: string, look = "btn") => (
    <button type="button" className={look} disabled={busy} onClick={() => run(() => onAct(action))}>
      {words}
    </button>
  );
  const found = goodSources(research).length > 0;
  if (kind === "failed") return <div className="agent row">{button("goOn", t("research.goOn"))}</div>;
  if (kind === "stopped")
    return (
      <Card
        mark={t("research.stopped")}
        icon="stop"
        title={t("research.stop.title")}
        acts={
          <>
            {found && button("writeNow", t("research.writeNow"), "btn dark")}
            {button("goOn", t("research.goOn"), found ? "btn" : "btn dark")}
            {button("cancel", t("research.leave"), "tbtn")}
          </>
        }
      >
        {found && <p>{t("research.stop.count", counts)}</p>}
        <p>{t(found ? "research.stop.text" : "research.stop.none")}</p>
      </Card>
    );
  if (kind === "nothing")
    return (
      <Card
        mark={t("research.over")}
        title={t("research.nothing.title")}
        acts={
          <>
            {button("widen", t("research.widen"), "btn dark")}
            {!research.plan?.files && task.projectId && button("filesOnly", t("research.filesOnly"))}
          </>
        }
      >
        <p>{t("research.nothing.text")}</p>
      </Card>
    );
  if (!hold) return null;
  if (kind === "offline")
    return (
      <Card
        mark={t("research.paused")}
        title={t("research.offline.title")}
        acts={
          <>
            {button("goOn", t("research.retry"), "btn dark")}
            {button("cancel", t("research.giveUp"), "tbtn")}
          </>
        }
      >
        <p>{t(hold.auto ? "research.offline.text" : "research.offline.wait", { time: hhmm(new Date(hold.at)) })}</p>
      </Card>
    );
  // Once the time has come it can go on at once, and when the AI didn't say one, trying is the only way to know.
  const ahead = hold.until && Date.parse(hold.until) > Date.now() ? when(hold.until) : null;
  return (
    <Card
      mark={t("research.held")}
      title={t("research.limit.title", { ai })}
      acts={
        <>
          {ahead
            ? hold.auto
              ? button("notAuto", t("research.limit.notAuto"))
              : button("auto", t("research.limit.auto", { when: ahead }), "btn dark")
            : button("goOn", t("research.goOn"), "btn dark")}
          {other && button("otherAi", t("research.limit.other", { ai: AI_NAME[other] }))}
        </>
      }
      fine={other ? t("research.limit.otherSub", { ai: AI_NAME[other] }) : undefined}
    >
      <p>
        {hold.until
          ? t("research.limit.at", { ...counts, when: when(hold.until) })
          : t("research.limit.unknown", { ...counts, ai })}
      </p>
      <p>{t("research.limit.kept", { ai })}</p>
      {ahead && hold.auto && (
        <p role="status">
          <b>{t("research.limit.willResume", { when: ahead })}</b>
        </p>
      )}
    </Card>
  );
}

/**
 * What the user should look at in a finished research: what Tost Work found wrong, and what stayed uncertain. `follows`
 * when the AI's own list of things to check is right above, whose title covers these too.
 */
export function ResearchChecks({ research, follows }: { research: Research; follows: boolean }) {
  const t = useT();
  if (research.phase !== "ended") return null;
  const doubts = research.found.flatMap((f, i) => (f.doubt ? [{ i, doubt: f.doubt, sources: f.sources }] : []));
  const bad = research.sources.filter((s) => s.discarded !== undefined).map((s) => s.n);
  const trusted = (trust: SourceTrust) =>
    goodSources(research)
      .filter((s) => trustOf(research, s) === trust)
      .map((s) => s.n);
  const unopened = trusted("unopened");
  const missing = trusted("missing");
  const wrong = research.unresolved ?? [];
  const row = (key: string, text: string, sub: string, numbers: number[] = []) => (
    <div className="chk" key={key}>
      <Icon name="alert" className="need" />
      <span>
        {text} <Numbers of={numbers} />
        <span className="sub">{sub}</span>
      </span>
      <span />
    </div>
  );
  if (!doubts.length && !bad.length && !unopened.length && !missing.length && !wrong.length) return null;
  return (
    <>
      {!follows && (bad.length > 0 || unopened.length > 0 || missing.length > 0 || wrong.length > 0) && (
        <div className="grp-k">{t("research.check")}</div>
      )}
      {bad.length > 0 &&
        row(
          "bad",
          bad.length === 1 ? t("research.check.bad.one") : t("research.check.bad", { n: String(bad.length) }),
          t(bad.length === 1 ? "research.check.bad.sub" : "research.check.bad.subs"),
          bad,
        )}
      {missing.length > 0 &&
        row(
          "missing",
          missing.length === 1
            ? t("research.check.missing.one")
            : t("research.check.missing", { n: String(missing.length) }),
          t("research.check.missing.sub"),
          missing,
        )}
      {unopened.length > 0 &&
        row(
          "unopened",
          unopened.length === 1
            ? t("research.check.unopened.one")
            : t("research.check.unopened", { n: String(unopened.length) }),
          t("research.check.unopened.sub"),
          unopened,
        )}
      {wrong.length > 0 &&
        row("wrong", t("research.check.numbers", { n: wrong.join(", ") }), t("research.check.numbers.sub"))}
      {doubts.length > 0 && <div className="grp-k">{t("research.doubts")}</div>}
      {doubts.map(({ i, doubt, sources }) => row(`q${i}`, research.plan?.questions[i] ?? "", doubt, sources))}
    </>
  );
}

/** How old a report is when bringing it up to date is worth offering. */
const STALE = 24 * 60 * 60_000;

/**
 * What a finished report is often used for next, as requests that go in the box for the user to change and send. Until
 * the user writes something after the report, when they know what they want.
 */
export function ResearchNext({ task, onPick }: { task: Task; onPick: (request: string) => void }) {
  const t = useT();
  const { research } = task;
  const last = task.messages.findLast((m) => m.from === "user");
  if (research?.phase !== "ended" || !research.endedAt || task.status !== "done" || !goodSources(research).length)
    return null;
  if (!last || last.at > research.endedAt) return null;
  const next: [icon: string, label: MessageKey, request: MessageKey][] = [
    ["table", "research.next.sheet", "research.next.sheet.ask"],
    ["layout", "research.next.slides", "research.next.slides.ask"],
  ];
  if (Date.now() - Date.parse(research.endedAt) > STALE)
    next.unshift(["refresh-2", "research.next.update", "research.next.update.ask"]);
  return (
    <section className="dr-next" aria-label={t("research.next")}>
      <span>{t("research.next")}</span>
      {next.map(([icon, label, request]) => (
        <button key={label} type="button" className="btn" title={t(request)} onClick={() => onPick(t(request))}>
          <Icon name={icon} />
          {t(label)}
        </button>
      ))}
    </section>
  );
}

function SourceRow({ research, source }: { research: Research; source: Source }) {
  const t = useT();
  const cites = useContext(CitesContext);
  const bad = source.discarded !== undefined;
  const trust = bad ? null : trustOf(research, source);
  const place = source.url ? siteOf(source.url) : source.path && fileName(source.path);
  return (
    <button
      type="button"
      className={bad ? "src bad" : "src"}
      onClick={(e) => cites?.open(source.n, e.currentTarget)}
      title={source.title}
    >
      <span className="cite">{source.n}</span>
      <span className="grow">
        <span className="nm">{source.title}</span>
        <span className="sb">
          {bad ? `${t("research.bad.one")} · ${place}` : place}
          {trust === "found" && source.url && (
            <>
              <Icon name="check" className="ok" />
              <span className="sr-only">{t("research.found")}</span>
            </>
          )}
        </span>
        {trust === "unopened" && <span className="sb need">{t("research.notOpened")}</span>}
        {trust === "missing" && <span className="sb need">{t("research.notFound")}</span>}
      </span>
    </button>
  );
}

/** The numbered sources, in the task's side panel. */
export function ResearchSources({ research }: { research: Research }) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (!research.sources.length) return null;
  const good = goodSources(research);
  const groups: [MessageKey, Source[]][] = [
    ["research.fromWeb", good.filter((s) => s.url)],
    ["research.fromFiles", good.filter((s) => s.path)],
    ["research.bad", research.sources.filter((s) => s.discarded !== undefined)],
  ];
  return (
    <div className="srcs">
      <h3>
        {t(research.phase === "ended" ? "research.panel.used" : "research.panel.read", { n: String(good.length) })}
      </h3>
      {groups.map(([title, list]) => {
        if (!list.length) return null;
        const folds = title === "research.fromWeb" && list.length > SOURCES_FIRST + 1;
        return (
          <section key={title} aria-label={t(title)}>
            <div className="src-k" aria-hidden="true">
              {t(title)}
            </div>
            {(folds && !all ? list.slice(0, SOURCES_FIRST) : list).map((source) => (
              <SourceRow key={source.n} research={research} source={source} />
            ))}
            {folds && (
              <button type="button" className="tbtn more-files" aria-expanded={all} onClick={() => setAll(!all)}>
                <Icon name="down" />
                {all ? t("task.showLess") : t("research.all", { n: String(list.length) })}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

function SourceCard({
  api,
  taskId,
  research,
  source,
  onError,
}: {
  api: TostWorkApi;
  taskId: string;
  research: Research;
  source: Source;
  onError: (err: unknown) => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const [copied, setCopied] = useState(false);
  const { url, path, discarded } = source;
  const passages = passagesOf(source).filter((p) => p.quote);
  const quote = passages.map((p) => p.quote).join("\n\n");
  const at = new Date(source.at);
  const now = new Date();
  const read = t("research.source.read", {
    when: at.toDateString() === now.toDateString() ? t("research.at", { time: hhmm(at) }) : sentText(lang, at, now),
  });
  const bad = discarded !== undefined;
  return (
    <>
      <header>
        <span className="cite">{source.n}</span>
        <span className="grow">
          <Popover.Title render={<b />}>{source.title}</Popover.Title>
          {/* The whole site, never a shortened one, so an address can't pass for another. */}
          <span className="d">{url ? `${URL.parse(url)?.hostname ?? url} · ${read}` : path && fileName(path)}</span>
        </span>
        <Popover.Close className="iconbtn" aria-label={t("box.keyClose")}>
          <Icon name="close" />
        </Popover.Close>
      </header>
      {bad && (
        <p className="k">
          <Icon name="alert" />
          {t("research.source.bad")}
        </p>
      )}
      {!bad && trustOf(research, source) === "unopened" && (
        <p className="k">
          <Icon name="alert" />
          {t("research.source.unopened")}
        </p>
      )}
      {bad && discarded && (
        <>
          <h5>{t("research.source.said")}</h5>
          <blockquote>{discarded}</blockquote>
        </>
      )}
      {!bad && (
        <div className="passages">
          {passages.map((p) => (
            <section key={p.quote}>
              <h5>{t(path ? "research.source.inFile" : "research.source.passage")}</h5>
              <blockquote>{p.quote}</blockquote>
              {url && p.check && (
                <p className={p.check === "missing" ? "v need" : p.check === "found" ? "v ok" : "v"}>
                  <Icon name={p.check === "found" ? "check" : "alert"} />
                  {t(`research.passage.${p.check}`)}
                </p>
              )}
              {p.says && (
                <>
                  <h5>{t("research.source.says")}</h5>
                  <p>{p.says}</p>
                </>
              )}
            </section>
          ))}
        </div>
      )}
      {bad && <p className="did">{t("research.check.bad.sub")}</p>}
      {!bad && url && !mayOpen(url) && <p className="did">{t("research.source.http")}</p>}
      {!bad && (
        <div className="acts">
          {mayOpen(url) && (
            <a className="btn" href={url} target="_blank" rel="noopener noreferrer">
              <Icon name="external-link" />
              {t("research.source.open")}
            </a>
          )}
          {path && (
            <>
              <button type="button" className="btn" onClick={() => void api.files.open(taskId, path).catch(onError)}>
                <Icon name="external-link" />
                {t("research.source.file")}
              </button>
              <button type="button" className="btn" onClick={() => void api.files.reveal(taskId, path).catch(onError)}>
                <Icon name="folder-open" />
                {t("preview.reveal")}
              </button>
            </>
          )}
          {quote && (
            <button
              type="button"
              className="btn"
              onClick={() => void navigator.clipboard.writeText(quote).then(() => setCopied(true), onError)}
            >
              <Icon name={copied ? "check" : "copy-2"} />
              {t(copied ? "research.source.copied" : "research.source.copy")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Makes the numbers in the messages, in the report's preview and in the lists lead to their source, in a card beside
 * the number.
 */
export function ResearchCites({
  api,
  task,
  onError,
  children,
}: {
  api: TostWorkApi;
  task: Task;
  onError: (err: unknown) => void;
  children: ReactNode;
}) {
  const lang = useContext(LanguageContext);
  const [shown, setShown] = useState<{ n: number; from: HTMLElement } | null>(null);
  const { research } = task;
  // The task comes anew with each change, so the numbers are drawn again only when a source's name is new.
  const names = JSON.stringify(research?.sources.map((s) => [s.n, s.title]) ?? []);
  const cites = useMemo<Cites | null>(() => {
    const titles = new Map(JSON.parse(names) as [number, string][]);
    if (!titles.size) return null;
    return {
      label: (n) =>
        titles.has(n) ? translate(lang, "research.cite", { n: String(n), title: titles.get(n) ?? "" }) : null,
      open: (n, from) => setShown((now) => (now?.from === from ? null : { n, from })),
    };
  }, [names, lang]);
  const source = shown && research?.sources.find((s) => s.n === shown.n);
  // The number whose card is open looks pressed, wherever it's drawn.
  const from = source ? shown.from : null;
  useEffect(() => {
    from?.classList.add("on");
    return () => from?.classList.remove("on");
  }, [from]);
  return (
    <CitesContext.Provider value={cites}>
      {children}
      <Popover.Root
        open={!!source}
        onOpenChange={(open, { event }) => {
          // A click on a number is the number's own: it closes its card, or shows another source in it.
          const onNumber = event.target instanceof Element && event.target.closest("button.cite, button.src");
          if (!open && !onNumber) setShown(null);
        }}
      >
        <Popover.Portal>
          <Popover.Positioner anchor={from} side="bottom" align="start" sideOffset={6} collisionPadding={12}>
            <Popover.Popup className="menu cite-pop" finalFocus={() => from}>
              {source && research && (
                <SourceCard
                  key={source.n}
                  api={api}
                  taskId={task.id}
                  research={research}
                  source={source}
                  onError={onError}
                />
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </CitesContext.Provider>
  );
}
