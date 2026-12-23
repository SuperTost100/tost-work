import {
  GUIDE_GROUPS,
  type GuideArticle,
  type GuideEntry,
  type GuideHit,
  type GuideSearchable,
  type GuideSystem,
  guideEntry,
  guideOn,
  guideTexts,
  parseGuide,
  searchGuide,
} from "../../../shared/guide";
import type { Language, MessageKey } from "../../../shared/i18n";
import { keyCaps } from "./shortcut";

/** The articles' files, built into the page so they show offline. The AI reads the same ones from the disk. */
const FILES = import.meta.glob<string>("../../../../resources/guide/{it,en}/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Every article's text, by language and id. */
export const GUIDE_SOURCES: Record<Language, Record<string, string>> = { en: {}, it: {} };
for (const [path, text] of Object.entries(FILES)) {
  const [, lang, id] = /\/(it|en)\/([^/]+)\.md$/.exec(path) ?? [];
  if (id) GUIDE_SOURCES[lang as Language][id] = text;
}

/** Whether the guide has the article in this language. Without its file it's nowhere in the app: no row, no link. */
export const hasArticle = (lang: Language, id: string): boolean =>
  guideEntry(id) !== undefined && Object.hasOwn(GUIDE_SOURCES[lang], id);

const read = new Map<string, GuideArticle>();
/** An article as this computer shows it, or null when the guide doesn't have it. Read from its file the first time. */
export function guideArticle(lang: Language, id: string, system: GuideSystem): GuideArticle | null {
  if (!hasArticle(lang, id)) return null;
  const name = `${lang}/${id}/${system}`;
  const article = read.get(name) ?? guideOn(parseGuide(GUIDE_SOURCES[lang][id] ?? ""), system);
  read.set(name, article);
  return article;
}

/** The index in one language: the groups with the articles that have a file. */
export const guideIndex = (lang: Language): { id: string; name: string; articles: GuideEntry[] }[] =>
  GUIDE_GROUPS.map((g) => ({
    id: g.id,
    name: g.name[lang],
    articles: g.articles.filter((a) => hasArticle(lang, a.id)),
  })).filter((g) => g.articles.length > 0);

const searchable = new Map<string, GuideSearchable[]>();
/** What the guide says about the words typed, in the guide's page and in the sidebar's search. */
export function findInGuide(
  lang: Language,
  system: GuideSystem,
  query: string,
  t: (key: MessageKey) => string,
): GuideHit[] {
  const name = `${lang}/${system}`;
  const keys = (combo: string) => keyCaps(combo, system === "mac", t).join(system === "mac" ? "" : "+");
  const list =
    searchable.get(name) ??
    guideIndex(lang)
      .flatMap((g) => g.articles)
      .map(({ id, title, find }) => {
        const article = guideArticle(lang, id, system);
        return { id, title: title[lang], find: find[lang], texts: article ? guideTexts(article, keys) : [] };
      });
  searchable.set(name, list);
  return searchGuide(list, query);
}
