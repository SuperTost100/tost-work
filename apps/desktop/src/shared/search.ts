import { briefPlain, withoutEscapes } from "./briefText";

/** Lower case and without accents, so "perche" finds "Perché". */
export const fold = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/** What the user typed, as folded words: each must appear, in any order. */
export const searchWords = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

/** Whether the text holds every word, anywhere in it. */
export const matchesWords = (text: string, words: string[]): boolean => {
  const folded = fold(text);
  return words.length > 0 && words.every((w) => folded.includes(w));
};

/**
 * Whether a task's title and brief hold every word, the brief read as plain text (briefPlain). Its plain text has lost
 * the backslashes of Markdown escapes, so the words also match without theirs: `C:\[client]` finds `C:[client]`. Only
 * the escapes come off the words, so "- prezzi" still doesn't find a list item.
 */
export const taskMatches = (title: string, brief: string, words: string[]): boolean => {
  const text = `${title}\n${briefPlain(brief)}`;
  return matchesWords(text, words) || matchesWords(text, words.map(withoutEscapes));
};

/** How many tasks a search returns at most. */
export const SEARCH_LIMIT = 20;
