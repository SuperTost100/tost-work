/**
 * What the AI of a task reads about Tost Work (#222): the guide's articles, by the list in resources/guide/index.json,
 * and What's new. The main process recognises a read, the task names the articles under the answer that came of it, and
 * both check here whether a line that suggests a section may show.
 */
import index from "../../resources/guide/index.json";
import type { MessageKey } from "./i18n";
import { type SectionKey, type Settings, type Suggestion, sectionOn, type Task } from "./model";

export interface GuideArticle {
  id: string;
  title: Record<"it" | "en", string>;
  /** The words that find it in the search. */
  find: Record<"it" | "en", string>;
  /** The section it's about, when the user's level may hide that section. */
  section?: SectionKey;
}

export const GUIDE_GROUPS = index.groups as {
  id: string;
  name: Record<"it" | "en", string>;
  articles: GuideArticle[];
}[];
const ARTICLES = new Map(GUIDE_GROUPS.flatMap((group) => group.articles).map((article) => [article.id, article]));
export const GUIDE_IDS = [...ARTICLES.keys()];

/** How a read of What's new is recorded, in place of an article's id. No article has it. */
export const NEWS = "@news";

/** An article's title, or undefined for one this version doesn't have, as on a task from another version. */
export const guideTitle = (id: string, language: "it" | "en"): string | undefined => ARTICLES.get(id)?.title[language];

/** The first message of the user's that the latest run answers, by its place. */
const runStart = (task: Pick<Task, "messages">) => task.messages.findLastIndex((m) => m.from === "user");

/** What the run since the user's last message read of the guide. */
const guideLines = (task: Pick<Task, "messages" | "activity">) =>
  (task.activity ?? []).filter((a) => a.kind === "guide" && (a.msg ?? -1) > runStart(task));

/** The articles that run read, and What's new, each once and in order. Reading only the list of articles gives none. */
export const guideRead = (task: Pick<Task, "messages" | "activity">): string[] => [
  ...new Set(guideLines(task).flatMap((a) => a.target ?? [])),
];

/** Whether that run opened the guide at all: the user asked about Tost Work, also when no article had the answer. */
export const askedAboutApp = (task: Pick<Task, "messages" | "activity">): boolean => guideLines(task).length > 0;

/**
 * The sections the AI may suggest once the work is done, with the article "How it works" opens. They're the two that
 * something the user said in the task can call for: work that comes back at set times, and work done the same way each
 * time. The Board and the quick edit have nothing in a task that would.
 */
export const SUGGESTED = {
  jobs: { article: "jobs", name: "nav.jobs", icon: "calendar" },
  skills: { article: "skill", name: "nav.skills", icon: "magic-2" },
} as const satisfies Partial<Record<SectionKey, { article: string; name: MessageKey; icon: string }>>;
export type SuggestedSection = keyof typeof SUGGESTED;
export const SUGGESTED_SECTIONS = Object.keys(SUGGESTED) as SuggestedSection[];

type SuggestionSettings = Pick<Settings, "level" | "sections" | "suggestions" | "suggestionsClosed">;

/** Whether a section may be suggested: the switch is on, the section is on, and the user never closed its line. */
export const maySuggest = (settings: SuggestionSettings, section: SuggestedSection): boolean =>
  settings.suggestions && sectionOn(settings, section) && !settings.suggestionsClosed.includes(section);

/** The line a task shows now: on finished work only, and only while its section may still be suggested. */
export const suggestionShown = (
  task: Pick<Task, "status" | "suggestion">,
  settings: SuggestionSettings,
): Suggestion | null =>
  task.status === "done" && task.suggestion && maySuggest(settings, task.suggestion.section) ? task.suggestion : null;

/** The most each part of the line holds: together, about two lines in the task. */
export const SUGGESTION_MAX = { ask: 80, how: 180 } as const;

/**
 * The AI's words as the line shows them, or null when they don't fit it: an empty part, one too long to read at a
 * glance, or a line that never says the section's name. `name` is the section's as the user's screen has it.
 */
export function suggestionWords(
  words: { ask: string; how: string },
  name: string,
): { ask: string; how: string } | null {
  const plain = (text: string) =>
    text
      .replace(/[*_`#]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const ask = plain(words.ask);
  const how = plain(words.how);
  if (!ask || !how || ask.length > SUGGESTION_MAX.ask || how.length > SUGGESTION_MAX.how) return null;
  return `${ask} ${how}`.toLowerCase().includes(name.toLowerCase()) ? { ask, how } : null;
}
