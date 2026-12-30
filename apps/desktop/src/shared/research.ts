import type { AgentProvider, Task } from "./model";

/** How deep a research goes. It decides how many sources it may keep and what the method asks for each question. */
export type Depth = "quick" | "normal" | "thorough";
export const DEPTHS: Depth[] = ["quick", "normal", "thorough"];

/** The most sources a research keeps at each depth. The app refuses more, so the card can promise it. */
export const MAX_SOURCES: Record<Depth, number> = { quick: 10, normal: 25, thorough: 50 };

/**
 * The least that has to stand behind a question before it counts as answered: this many sources. When there's little to
 * find, half of them after this many searches and pages opened, or any number after twice as many. Left to itself an AI
 * can call a question done after one search and note that more sources are needed.
 */
export const LEAST: Record<Depth, { sources: number; searches: number; pages: number }> = {
  quick: { sources: 2, searches: 3, pages: 3 },
  normal: { sources: 4, searches: 5, pages: 6 },
  thorough: { sources: 7, searches: 8, pages: 12 },
};

/** The sources that are enough for a question once the AI looked for it as hard as its depth asks. */
export const few = (sources: number): number => Math.ceil(sources / 2);

export type ReportFormat = "word" | "pdf";
export const REPORT_FORMATS: ReportFormat[] = ["word", "pdf"];

/** A share of a plan's limit, in percent, from the lowest to the highest measured. */
export interface UseRange {
  low: number;
  high: number;
}

/**
 * What a whole research takes of the five hours of the plan named here, by AI and depth, as measured for the card's
 * estimate. The same work is a smaller share of a bigger plan, so on any other plan the card says it doesn't know until
 * the user's own researches tell (`took`).
 *
 * To fill it, run src/main/engine/research.eval.test.ts, whose comment says how. It does real researches at each depth
 * on the balanced choice, reads the plan's use before and after, and prints the lines to put here. Measure again when
 * the balanced choice's model or the method (resources/research.md) changes.
 */
export const RESEARCH_USE: Record<AgentProvider, { plan: string; by: Partial<Record<Depth, UseRange>> }> = {
  // Measured on 30 December 2026 with GPT-6.1 Terra: three quick researches, six normal ones and four thorough ones.
  codex: {
    plan: "plus",
    by: { quick: { low: 2, high: 3 }, normal: { low: 4, high: 7 }, thorough: { low: 7, high: 12 } },
  },
  claude: { plan: "", by: {} },
};

/** What the user sees and changes before the research starts. */
export interface ResearchPlan {
  /** What it looks into, one question each. */
  questions: string[];
  web: boolean;
  /** The project's files, or the ones attached to a task without a project. */
  files: boolean;
  /** The files the AI found to be about the subject, by name. */
  fileNames?: string[];
  depth: Depth;
  format: ReportFormat;
}

/** Where a question of the plan stands. */
export interface Finding {
  status: "waiting" | "working" | "done";
  text?: string;
  /** What stayed uncertain, or where the sources disagree. */
  doubt?: string;
  /** The numbers of the sources it rests on. */
  sources: number[];
  /** Searches made and pages opened while the AI worked on it, as Tost Work counted them. */
  searches?: number;
  pages?: number;
}

/**
 * What Tost Work found when it read a source's page itself, to look for a passage: it's there word for word, it isn't,
 * or the page couldn't be read (a PDF, a login, a site that turns programs away).
 */
export type PassageCheck = "found" | "missing" | "unread";

/** Words a source was used for. */
export interface Passage {
  /** As the source has them. */
  quote: string;
  /** What the report says from them. */
  says?: string;
  /** The question of the plan they serve, from 1. */
  question?: number;
  check?: PassageCheck;
}

/**
 * A source, by the number the report gives it. Everything but the number, the time and the checks is the AI's words or
 * a page's, so it's only ever shown as text.
 */
export interface Source extends Passage {
  n: number;
  /** The page's address, for a source from the web. */
  url?: string;
  /** The file's whole path, for one from the user's files. */
  path?: string;
  title: string;
  /** The other passages it was used for, after the first. */
  more?: Passage[];
  at: string;
  /** Set on a page left out because it gave the AI orders: what it said. */
  discarded?: string;
}

/** Why a research that was working can't go on for now, and whether it starts again by itself. */
export interface ResearchHold {
  why: "limit" | "offline";
  at: string;
  /** When the plan's limit resets. Missing when the AI didn't say. */
  until?: string;
  auto?: boolean;
}

export interface Research {
  /**
   * "plan" until the user presses Start, "running" until the report is there, then "ended". "cancelled" when the user
   * gave up the plan: the task goes on as any other.
   */
  phase: "plan" | "running" | "ended" | "cancelled";
  /** Missing until the AI proposes one. */
  plan?: ResearchPlan;
  /** One for each question of the plan, in order, once the research started. */
  found: Finding[];
  sources: Source[];
  /** The pages Tost Work saw the AI open, as `pageKey` writes them. */
  opened: string[];
  startedAt?: string;
  endedAt?: string;
  /** The user asked for the report with what's there: no more searching. */
  wrapUp?: boolean;
  hold?: ResearchHold;
  /** The user let it start again by itself each time the plan's limit resets. */
  auto?: boolean;
  /** Times in a row it started again by itself, after a limit or a run that ended too early, and found nothing new. */
  retries?: number;
  /** The AI was sent back to its report, to read it as the person who asked. */
  reviewed?: boolean;
  /** The AI was asked for the report alone, with what's there, after the tries that found nothing new. */
  lastTry?: boolean;
  /** How much of the plan's short window was used when the research started. */
  usedAtStart?: PlanUse;
  /** What it took of the plan's limit from start to end, or null when it couldn't be told. Missing until it's looked at. */
  took?: { percent: number; plan?: string; minutes?: number } | null;
  /** Numbers the finished report has that lead to no source. */
  unresolved?: number[];
}

/** How much of the plan is used, in percent: of its five hours, or of its week when it has no shorter limit. */
export interface PlanUse {
  percent: number;
  /** When the window resets. */
  resetsAt?: string;
  /** How long the window is, in minutes: 300 for five hours. */
  minutes?: number;
  /** When it was read, for the one a research starts from. */
  at?: string;
}

/**
 * The plan's use as the card shows it. The AI's own count, so it holds everything the account does: other tasks, the
 * AI's own app and site, and other programs.
 */
export interface PlanNow extends PlanUse {
  /** The plan's name, as the AI gives it: "plus". */
  plan?: string;
  /** The week's use, when `percent` is of a shorter limit. */
  week?: { percent: number; resetsAt?: string };
  /** Other tasks of Tost Work that are using the same plan at the moment. */
  others?: number;
  /** What a research takes of the limit at each depth, and whether that's from the user's own researches. */
  takes?: Partial<Record<Depth, UseRange & { own?: true }>>;
}

/** The user's last researches that count for the estimate, at each depth. */
const TAKES_LAST = 5;

/** What a research takes at each depth on a plan: as the user's own last ones did, or as measured on that plan. */
export function takesOf(now: PlanNow, provider: AgentProvider, own: Research[]): NonNullable<PlanNow["takes"]> {
  const takes: NonNullable<PlanNow["takes"]> = {};
  for (const depth of DEPTHS) {
    const took = own
      .filter((r) => r.plan?.depth === depth && r.took && r.took.plan === now.plan)
      .flatMap((r) => (r.took && (r.took.minutes ?? 300) === (now.minutes ?? 300) ? [r.took.percent] : []))
      .slice(0, TAKES_LAST);
    const measured = RESEARCH_USE[provider];
    // Whole percents: a small one can read as nothing.
    if (took.length) takes[depth] = { low: Math.max(1, Math.min(...took)), high: Math.max(1, ...took), own: true };
    else if (!ofWeek(now) && measured.plan === now.plan && measured.by[depth]) takes[depth] = measured.by[depth];
  }
  return takes;
}

/** Whether a plan's use is of its week. */
export const ofWeek = (use: PlanUse | null | undefined): boolean => (use?.minutes ?? 0) > 24 * 60;

/** Whether two uses of a plan can stand side by side: of the same limit, and not reset in between. No length means five hours. */
export const comparable = (use: PlanUse, before: PlanUse): boolean =>
  (use.minutes ?? 300) === (before.minutes ?? 300) &&
  use.percent >= before.percent &&
  // The AI's programs round the time a little differently each time.
  (!use.resetsAt || !before.resetsAt || Math.abs(Date.parse(use.resetsAt) - Date.parse(before.resetsAt)) < 10 * 60_000);

/**
 * What the user can do with a research from its cards: give it up, go on with it, have the report from what's there,
 * go on without the web, search again more widely, let it start by itself or not, and hand it to the other AI.
 */
export const RESEARCH_ACTIONS = [
  "cancel",
  "goOn",
  "writeNow",
  "filesOnly",
  "widen",
  "auto",
  "notAuto",
  "otherAi",
] as const;
export type ResearchAction = (typeof RESEARCH_ACTIONS)[number];

/** What the AI tells the app through the research's tools, and what the app sees it do. */
export type ResearchChange =
  | { kind: "plan"; plan: ResearchPlanInput }
  | { kind: "question"; question: number; status: Finding["status"]; text?: string; doubt?: string; sources?: number[] }
  | { kind: "source"; source: Omit<Source, "n" | "at" | "discarded" | "more"> }
  | { kind: "discard"; url: string; title: string; said: string }
  /** A page the AI opened, which the app saw and the AI didn't declare. */
  | { kind: "opened"; url: string }
  /** Searches the app saw the AI make, by how many. */
  | { kind: "searched"; times: number }
  | { kind: "unresolved"; numbers: number[] };

export type ResearchPlanInput = Pick<ResearchPlan, "questions"> & Partial<ResearchPlan>;

export const PLAN_QUESTIONS_MAX = 10;
const QUESTION_MAX = 300;
const TITLE_MAX = 200;
const PASSAGE_MAX = 600;
const URL_MAX = 2000;
const NAMES_MAX = 5;
/** Passages kept for one source. Past it a new one takes the last one's place. */
const PASSAGES_MAX = 8;
const OPENED_MAX = 1000;
/** Discarded pages have numbers too, and don't count towards the depth's sources. */
const DISCARDED_MAX = 50;
/** How many times in a row a research starts again by itself before it waits for the user. */
export const RETRIES_MAX = 5;

const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu;

/**
 * Text from the AI or from a page, on one line and no longer than `max`. Control characters go, and so do the ones
 * that show nothing or turn the direction of the text around, with which a page could make an address read as another.
 */
export function plainText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  const text = value.replace(UNSEEN, " ").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  // A cut can split an emoji in two, and half of one isn't valid text.
  return `${text
    .slice(0, max - 1)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd()}…`;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };

/** A page's words as the page shows them. An AI sometimes copies them as they're written in its code or in Markdown. */
export const asShown = (text: string): string =>
  text
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, name: string) => ENTITY[name] ?? "")
    .replace(/\*\*([^*]+)\*\*/g, "$1");

/** A web page's address as a source may have it, or null: http or https, without a name and password in it. */
export function webAddress(value: unknown): string | null {
  if (typeof value !== "string" || value.length > URL_MAX) return null;
  const url = URL.parse(value.trim());
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  if (url.username || url.password || !url.hostname) return null;
  return url.href;
}

/** The site of a page, as the lists show it. */
export const siteOf = (url: string): string => URL.parse(url)?.hostname.replace(/^www\./, "") ?? "";

/** Whether the app may open a source's page: only what `linkAction` lets through (appPage.ts). */
export const mayOpen = (url: string | undefined): url is string =>
  !!url && URL.parse(url)?.protocol === "https:" && webAddress(url) !== null;

/** The same page under one name, however its address was written: no scheme, "www.", mark, tracking or final slash. */
export function pageKey(address: string): string | null {
  const href = webAddress(address);
  if (!href) return null;
  const url = new URL(href);
  for (const name of [...url.searchParams.keys()])
    if (/^(utm_|fbclid$|gclid$|mc_[ce]id$)/i.test(name)) url.searchParams.delete(name);
  url.searchParams.sort();
  const host = url.host.replace(/^www\./, "");
  return `${host}${url.pathname.replace(/\/+$/, "")}${url.search}`;
}

export const newResearch = (): Research => ({ phase: "plan", found: [], sources: [], opened: [] });

const oneOf = <T extends string>(value: unknown, of: T[], or: T): T => (of.includes(value as T) ? (value as T) : or);

/** A plan within its limits, or null when it has no question or no place to look in. */
export function planFrom(given: ResearchPlanInput, before?: ResearchPlan): ResearchPlan | null {
  const questions = (Array.isArray(given.questions) ? given.questions : [])
    .map((q) => plainText(q, QUESTION_MAX))
    .filter(Boolean)
    .slice(0, PLAN_QUESTIONS_MAX);
  const plan: ResearchPlan = {
    questions,
    web: given.web ?? before?.web ?? true,
    files: given.files ?? before?.files ?? false,
    depth: oneOf(given.depth, DEPTHS, before?.depth ?? "normal"),
    format: oneOf(given.format, REPORT_FORMATS, before?.format ?? "word"),
  };
  const names = (Array.isArray(given.fileNames) ? given.fileNames : (before?.fileNames ?? []))
    .map((name) => plainText(name, TITLE_MAX))
    .filter(Boolean)
    .slice(0, NAMES_MAX);
  if (names.length) plan.fileNames = names;
  return questions.length && (plan.web || plan.files) ? plan : null;
}

/** The sources the report may use: every one but the discarded pages. */
export const goodSources = (research: Research): Source[] => research.sources.filter((s) => s.discarded === undefined);

/** Whether the app saw the AI open the source's page. A file of the user's was checked to be there instead. */
export function wasOpened(research: Research, source: Source): boolean {
  if (!source.url) return true;
  const key = pageKey(source.url);
  return key !== null && research.opened.includes(key);
}

export const passagesOf = ({ quote, says, question, check, more = [] }: Source): Passage[] => [
  { quote, says, question, check },
  ...more,
];

/** Whether a source was used for a question of the plan, by its number from 1. */
export const serves = (source: Source, question: number): boolean =>
  passagesOf(source).some((p) => p.question === question);

/**
 * How far a source can be trusted to say what it's cited for: Tost Work found all its passages on the page, one of them
 * isn't there, one couldn't be checked but the AI opened the page, or nothing shows that it was ever opened.
 */
export type SourceTrust = "found" | "missing" | "opened" | "unopened";
export function trustOf(research: Research, source: Source): SourceTrust {
  const checks = passagesOf(source).map((p) => p.check);
  if (checks.includes("missing")) return "missing";
  if (checks.every((check) => check === "found")) return "found";
  return checks.includes("found") || wasOpened(research, source) ? "opened" : "unopened";
}

/** The source already kept for a page or a file, discarded ones too. */
export function sourceFor(research: Research, of: { url?: string; path?: string }): Source | undefined {
  if (of.path) return research.sources.find((s) => s.path === of.path);
  const key = of.url ? pageKey(of.url) : null;
  return key === null ? undefined : research.sources.find((s) => s.url && pageKey(s.url) === key);
}

/** How many questions of the plan have an answer. */
export const answeredCount = (research: Research): number => research.found.filter((f) => f.status === "done").length;

/** How many of a depth's sources wait for the review of the report, whose new figures need theirs too. */
const FOR_REVIEW: Record<Depth, number> = { quick: 0, normal: 6, thorough: 10 };

/** The most sources a research may have by now. */
export function mostSources({ plan, phase, reviewed, wrapUp }: Research): number {
  const depth = plan?.depth ?? "normal";
  return MAX_SOURCES[depth] - (reviewed || wrapUp || phase === "ended" ? 0 : FOR_REVIEW[depth]);
}

/** Whether another source fits the depth the user chose. */
export const roomForSource = (research: Research): boolean => goodSources(research).length < mostSources(research);

/** The research once it found something new: the tries that found nothing count from there. */
function triedAfresh(research: Research): Research {
  const { retries: _retries, lastTry: _lastTry, ...rest } = research;
  return rest;
}

/**
 * Applies one change to a research. Pure, and the one place where what the AI says is cut to size, so nothing it sends
 * reaches the task otherwise. A change that doesn't fit is left out: a plan after the start, a question the plan
 * hasn't, a source with no page or file, one more than the depth allows, or a page that was discarded.
 */
export function applyResearch(research: Research, change: ResearchChange, at: string): Research {
  const started = research.phase === "running" || research.phase === "ended";
  switch (change.kind) {
    case "plan": {
      const plan = research.phase === "plan" ? planFrom(change.plan, research.plan) : null;
      return plan ? { ...research, plan } : research;
    }
    case "question": {
      const i = change.question - 1;
      const before = research.found[i];
      if (!started || !before) return research;
      const good = new Set(goodSources(research).map((s) => s.n));
      const text = plainText(change.text, PASSAGE_MAX) || before.text;
      const doubt = change.doubt === undefined ? before.doubt : plainText(change.doubt, PASSAGE_MAX);
      const finding: Finding = {
        status: change.status,
        ...(text ? { text } : {}),
        ...(doubt ? { doubt } : {}),
        sources: [...new Set(change.sources ?? before.sources)].filter((n) => good.has(n)),
        ...(before.searches ? { searches: before.searches } : {}),
        ...(before.pages ? { pages: before.pages } : {}),
      };
      // The same again, as a run that starts over sends it, is no progress.
      if (JSON.stringify(finding) === JSON.stringify(before)) return research;
      const found = research.found.map((f, j) => (j === i ? finding : f));
      // A question opened and closed again with the same answer is no progress either: it would go on for ever.
      if (JSON.stringify({ ...finding, status: "" }) === JSON.stringify({ ...before, status: "" }))
        return { ...research, found };
      return { ...triedAfresh(research), found };
    }
    case "source": {
      if (!started) return research;
      const { source: given } = change;
      const url = given.path ? undefined : (webAddress(given.url) ?? undefined);
      if (!url && !given.path) return research;
      const before = sourceFor(research, { url, path: given.path });
      if (before?.discarded !== undefined || (!before && !roomForSource(research))) return research;
      const question = given.question && research.found[given.question - 1] ? given.question : undefined;
      // A file's own words stay as they are: only a page's are written in code.
      const shown = (text: string) => (url ? asShown(text) : text);
      const says = plainText(given.says, PASSAGE_MAX);
      const passage: Passage = {
        quote: plainText(shown(given.quote), PASSAGE_MAX),
        ...(says ? { says } : {}),
        ...(question ? { question } : {}),
        ...(given.check ? { check: given.check } : {}),
      };
      const [first = passage, ...more] = before ? withPassage(passagesOf(before), passage) : [passage];
      const source: Source = {
        n: before?.n ?? nextNumber(research),
        ...(url ? { url: before?.url ?? url } : { path: given.path }),
        title: plainText(shown(given.title), TITLE_MAX) || before?.title || (url ? siteOf(url) : (given.path ?? "")),
        ...first,
        ...(more.length ? { more } : {}),
        at: before?.at ?? at,
      };
      if (JSON.stringify(source) === JSON.stringify(before)) return research;
      const rest = triedAfresh(research);
      return {
        ...rest,
        sources: before ? research.sources.map((s) => (s.n === before.n ? source : s)) : [...research.sources, source],
      };
    }
    case "discard": {
      const url = webAddress(change.url);
      if (!started || !url) return research;
      const before = sourceFor(research, { url });
      if (!before && research.sources.length - goodSources(research).length >= DISCARDED_MAX) return research;
      const source: Source = {
        n: before?.n ?? nextNumber(research),
        url: before?.url ?? url,
        title: plainText(asShown(change.title), TITLE_MAX) || before?.title || siteOf(url),
        quote: "",
        at: before?.at ?? at,
        discarded: plainText(change.said, PASSAGE_MAX),
      };
      return {
        ...research,
        sources: before ? research.sources.map((s) => (s.n === source.n ? source : s)) : [...research.sources, source],
        // What rested on it no longer does.
        found: research.found.map((f) => ({ ...f, sources: f.sources.filter((n) => n !== source.n) })),
      };
    }
    case "opened": {
      const key = pageKey(change.url);
      if (key === null || research.opened.includes(key)) return research;
      return { ...looked(research, "pages", 1), opened: [...research.opened, key].slice(-OPENED_MAX) };
    }
    case "searched":
      return change.times > 0 ? looked(research, "searches", change.times) : research;
    case "unresolved": {
      if (!research.unresolved && !change.numbers.length) return research;
      const { unresolved: _before, ...rest } = research;
      return change.numbers.length ? { ...rest, unresolved: change.numbers.slice(0, 20) } : rest;
    }
  }
}

/** The questions the AI is working on, by number from 1, or the ones still waiting when it didn't say which. */
export function underWay(research: Research): number[] {
  const of = (status: Finding["status"]) => research.found.flatMap((f, i) => (f.status === status ? [i + 1] : []));
  const working = of("working");
  return working.length ? working : of("waiting");
}

/** The research with a search or a page more behind the questions under way. */
function looked(research: Research, what: "searches" | "pages", more: number): Research {
  const at = new Set(underWay(research));
  if (research.phase !== "running" || !at.size) return research;
  return {
    ...research,
    found: research.found.map((f, i) => (at.has(i + 1) ? { ...f, [what]: (f[what] ?? 0) + more } : f)),
  };
}

/**
 * What a question of the plan still lacks before it can count as answered, or null when enough stands behind it.
 * `cited` are the sources the AI names as it closes it. Nothing is asked of a research without the web, of one the user
 * wants written up now, or once every source the depth allows is taken.
 */
export function lacking(
  research: Research,
  question: number,
  cited: number[] = [],
): { has: (typeof LEAST)[Depth]; least: (typeof LEAST)[Depth] } | null {
  const { plan } = research;
  const finding = research.found[question - 1];
  if (research.phase !== "running" || research.wrapUp || !plan?.web || !finding || !roomForSource(research))
    return null;
  const { sources, searches, pages } = LEAST[plan.depth];
  // Many questions share the depth's sources, so each can be asked for its part at most.
  const least = {
    sources: Math.max(1, Math.min(sources, Math.floor(mostSources(research) / plan.questions.length))),
    searches,
    pages,
  };
  const behind = goodSources(research).filter(
    (s) => cited.includes(s.n) || finding.sources.includes(s.n) || serves(s, question),
  );
  const has = { sources: behind.length, searches: finding.searches ?? 0, pages: finding.pages ?? 0 };
  const looked = (times: number) => has.searches >= times * searches && has.pages >= times * pages;
  const enough = has.sources >= least.sources || (looked(1) && has.sources >= few(least.sources)) || looked(2);
  return enough ? null : { has, least };
}

/**
 * A source's passages with one more. The same words again bring what was missing from the first time, and a passage that
 * wasn't on the page gives way to the one the AI copied in its stead.
 */
function withPassage(passages: Passage[], passage: Passage): Passage[] {
  if (!passage.quote) return passages;
  const same = passages.findIndex((p) => !p.quote || p.quote === passage.quote);
  if (same >= 0) {
    // A second look that couldn't read the page takes nothing away from the first one that could.
    const before = passages[same]?.quote ? passages[same]?.check : undefined;
    const check = passage.check === "unread" && before ? { check: before } : {};
    return passages.map((p, i) => (i === same ? { ...p, ...passage, ...check } : p));
  }
  const wrong = passages.findIndex(
    (p) => p.check === "missing" && (p.question ?? passage.question) === passage.question,
  );
  if (wrong >= 0) return passages.map((p, i) => (i === wrong ? { ...p, ...passage, check: passage.check } : p));
  return [...passages.slice(0, PASSAGES_MAX - 1), passage];
}

/** Numbers are never used twice: a report already written may name one. */
const nextNumber = (research: Research): number => Math.max(0, ...research.sources.map((s) => s.n)) + 1;

/** The research as it starts, or starts again: working on the plan as the user left it. */
export function startedResearch(research: Research, plan: ResearchPlan, at: string): Research {
  return {
    ...research,
    phase: "running",
    plan,
    found: plan.questions.map(() => ({ status: "waiting" as const, sources: [] })),
    startedAt: at,
  };
}

/** The research as a run of it begins. What held it up is over, and `wrapUp` says whether it may still search. */
export function goingOn(research: Research, wrapUp = false): Research {
  const { hold: _over, wrapUp: _before, ...rest } = research;
  return wrapUp ? { ...rest, wrapUp } : rest;
}

/** The research once a run finished its turn with nothing left to wait for. */
export function endedResearch(research: Research, at: string): Research {
  if (research.phase !== "running") return research;
  const { hold: _hold, wrapUp: _wrapUp, reviewed: _reviewed, ...rest } = triedAfresh(research);
  return { ...rest, phase: "ended", endedAt: at };
}

/**
 * The research held up by the plan's limit or a lost connection. After a lost connection it goes on by itself; after a
 * limit only if the user said so, and only when the AI told when it resets.
 */
export function heldResearch(research: Research, hold: Omit<ResearchHold, "at" | "auto">, at: string): Research {
  if (research.phase !== "running") return research;
  const auto = (hold.why === "offline" || (!!research.auto && !!hold.until)) && (research.retries ?? 0) < RETRIES_MAX;
  return { ...research, hold: { ...hold, at, ...(auto ? { auto } : {}) } };
}

/** How many runs in a row may end too early with nothing new found before what's there is written up. */
const LEFT_MAX = 3;

/** What a research still lacks when its run ends: any source at all, the answer to a question, or the report. */
export type ResearchLeft = "sources" | "questions" | "report" | "review";

/**
 * What's left to do in a research whose run ended by itself, or null when it's finished or trying again wouldn't help.
 * An AI sometimes ends its turn halfway, or gives up after a few pages that don't open. Once the user wrote something of
 * their own after the start, their words decide what the run does, and it ends when the AI says so.
 */
export function researchLeft(
  task: Pick<Task, "research" | "messages" | "files" | "question" | "approval">,
): ResearchLeft | null {
  const { research } = task;
  if (research?.phase !== "running" || !research.startedAt || task.question || task.approval) return null;
  const tries = research.retries ?? 0;
  const last = task.messages.findLast((m) => m.from === "user" && m.followUp);
  if (last && last.at > research.startedAt) return null;
  const reported = task.files.some((f) => f.role === "made" && f.kind !== "delete" && /\.(?:docx|pdf)$/i.test(f.path));
  // Told while it writes, an AI hands the same report back. As a run of its own the review is what it's there to do.
  const review = research.reviewed || research.wrapUp || research.plan?.depth === "quick" ? null : "review";
  // The last try is for the report alone, so the user gets what was found.
  if (tries >= LEFT_MAX) {
    if (!goodSources(research).length) return null;
    return reported ? review : research.lastTry ? null : "report";
  }
  if (!goodSources(research).length) return research.wrapUp || reported || !research.plan?.web ? null : "sources";
  if (!research.wrapUp && research.found.some((f) => f.status !== "done")) return "questions";
  return reported ? review : "report";
}

/** The research as the AI is sent back to it, for what `left` says. */
export function sentBack(research: Research, left: ResearchLeft): Research {
  if (left === "review") return { ...research, reviewed: true };
  const retries = (research.retries ?? 0) + 1;
  return { ...research, retries, ...(retries > LEFT_MAX ? { lastTry: true } : {}) };
}

/** The research when the AI never got what it was sent back for, as after Stop or without a connection: still to do. */
export function unheard(research: Research): Research {
  const { reviewed: _reviewed, lastTry: _lastTry, ...rest } = research;
  return rest;
}

/** Lets a research on hold start again by itself, or takes that back. */
export function autoResearch(research: Research, on: boolean): Research {
  const { auto: _auto, hold, retries: _retries, ...rest } = research;
  if (!hold) return research;
  const { auto: _held, ...still } = hold;
  return { ...rest, ...(on ? { auto: on } : {}), hold: { ...still, ...(on ? { auto: on } : {}) } };
}

/** The least a research waits before it starts again by itself, so a wrong reset time can't make it try nonstop. */
const WAIT_MIN = 60_000;

/** Whether a research waiting for its limit or the connection can start again by itself now. */
export function dueAgain(task: Pick<Task, "status" | "research">, now: Date, online: boolean): boolean {
  const hold = task.status === "failed" && task.research?.phase === "running" ? task.research.hold : undefined;
  if (!hold?.auto || !online || now.getTime() - Date.parse(hold.at) < WAIT_MIN) return false;
  return hold.why === "offline" || (hold.until !== undefined && Date.parse(hold.until) <= now.getTime());
}

/** Whether the plan's card shows: there's a plan the user hasn't started, and the AI isn't changing it. */
export const planOpen = (task: Pick<Task, "status" | "research" | "question" | "approval">): boolean =>
  task.research?.phase === "plan" &&
  !!task.research.plan &&
  task.status !== "running" &&
  !task.question &&
  !task.approval;

/** Whether the task is a research that's still to be done, so its next run is one too. */
export const researchOpen = (task: Pick<Task, "research">): boolean =>
  task.research?.phase === "plan" || task.research?.phase === "running";

/**
 * The level a run of the task works at. A research under way on one of the three choices runs at high on ChatGPT: at
 * medium GPT-6.1 Terra gave up after three steps each time, sure that it couldn't finish. A model and a level picked
 * from the full list stay as they are.
 */
export const effortFor = (
  provider: AgentProvider,
  task: Pick<Task, "research" | "effort" | "choice">,
): Task["effort"] =>
  provider === "codex" && task.research?.phase === "running" && task.choice !== "custom" && task.effort === "medium"
    ? "high"
    : task.effort;

/** Whether the task's box may offer a deep research: it hasn't one, or the one it had was given up. */
export const mayResearch = (task: Pick<Task, "research">): boolean =>
  !task.research || task.research.phase === "cancelled";

/** How a report writes a source's number: [3], and [3, 7] or [3-5] for more than one. */
const CITED = /\[(\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*)\]/g;

/** The numbers a text cites, each once, in order. */
export function citedNumbers(text: string): number[] {
  const found = new Set<number>();
  for (const [, inside = ""] of text.matchAll(CITED))
    for (const part of inside.split(/[,;]/)) {
      const [from = 0, to = from] = part.split(/[–-]/).map(Number);
      for (let n = from; n <= Math.min(to, from + 50); n++) found.add(n);
    }
  return [...found].sort((a, b) => a - b);
}

/** The cited numbers that lead to no source of the research, or to one that was discarded. */
export function unresolvedNumbers(research: Research, text: string): number[] {
  const good = new Set(goodSources(research).map((s) => s.n));
  return citedNumbers(text).filter((n) => !good.has(n));
}

/** A piece of a text around its source numbers: words, or a number that leads to its source. */
export type CitedPart = { text: string } | { n: number };

/**
 * A text cut at the numbers that lead to a source. The others stay as they're written. `bare` also takes off the
 * brackets and commas around numbers that all lead to one, for where each number is drawn as a button.
 */
export function citedParts(text: string, has: (n: number) => boolean, bare = false): CitedPart[] {
  const parts: CitedPart[] = [];
  let last = 0;
  for (const match of text.matchAll(CITED)) {
    const inside = match[1] ?? "";
    if (bare && inside.match(/\d+/g)?.every((n) => has(Number(n)))) {
      if (match.index > last) parts.push({ text: text.slice(last, match.index) });
      for (const piece of inside.match(/\d+|[–-]/g) ?? [])
        parts.push(/\d/.test(piece) ? { n: Number(piece) } : { text: piece });
      last = match.index + match[0].length;
      continue;
    }
    for (const digits of inside.matchAll(/\d+/g)) {
      const n = Number(digits[0]);
      if (!has(n)) continue;
      const at = match.index + 1 + digits.index;
      if (at > last) parts.push({ text: text.slice(last, at) });
      parts.push({ n });
      last = at + digits[0].length;
    }
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
