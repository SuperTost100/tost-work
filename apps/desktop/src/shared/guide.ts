import index from "../../resources/guide/index.json";
import type { Language } from "./i18n";
import type { Level, SectionKey } from "./model";
import { fold } from "./search";

/**
 * The guide of Tost Work (#127): the list of its articles, the reader of the Markdown they're written in, and the search.
 * `resources/guide/README.md` says how an article is written. Nothing here touches the disk: the page gets the files
 * from the build (`lib/guide.ts` in the renderer), and the AI reads them where they are.
 */
export interface GuideEntry {
  id: string;
  title: Record<Language, string>;
  /** Words that find the article in the search and aren't in its text. */
  find: Record<Language, string>;
  /** The section of the app it's about, when the user's level may hide that section. */
  section?: SectionKey;
}

export interface GuideGroup {
  id: string;
  name: Record<Language, string>;
  articles: GuideEntry[];
}

/** The guide's articles, by group, in the order the page lists them. */
export const GUIDE_GROUPS = index.groups as GuideGroup[];

const ENTRIES = new Map(GUIDE_GROUPS.flatMap((g) => g.articles).map((a) => [a.id, a]));
export const guideEntry = (id: string): GuideEntry | undefined => ENTRIES.get(id);

/** The computers a part of an article can be for. */
export type GuideSystem = "mac" | "windows" | "linux";
export const guideSystem = (platform: string | undefined): GuideSystem =>
  platform === "darwin" ? "mac" : platform === "win32" ? "windows" : "linux";

const SYSTEMS: readonly string[] = ["mac", "windows", "linux"] satisfies GuideSystem[];
/** Beginner has no mark, because everyone sees what a Beginner sees. */
const FROM_LEVELS: readonly string[] = ["intermediate", "advanced", "expert"] satisfies Level[];

/** The places a button can open: a section of the app, or a page of Settings. */
export const GUIDE_PLACES = [
  "home",
  "projects",
  "skills",
  "jobs",
  "board",
  "settings-level",
  "settings-accounts",
  "settings-look",
  "settings-notify",
  "settings-tasks",
  "settings-updates",
] as const;
export type GuidePlace = (typeof GUIDE_PLACES)[number];

/** A piece of a line: plain words, a name as the app shows it, a shortcut as `shortcuts.ts` writes it, or a link. */
export type GuideInline =
  { kind: "text" | "name" | "key"; text: string } | { kind: "link"; text: string; article: string; at?: string };

/** What a part is for: only some computers, or from a level up. Missing means everyone. */
export interface GuideFor {
  systems?: GuideSystem[];
  level?: Level;
}

export type GuideBlock =
  | ({ kind: "paragraph"; text: GuideInline[] } & GuideFor)
  | { kind: "heading"; id: string; text: string }
  | { kind: "steps"; steps: GuideStep[] }
  | { kind: "list"; items: ({ text: GuideInline[] } & GuideFor)[] }
  | { kind: "tip"; text: GuideInline[] }
  | { kind: "figure"; name: string; caption: string }
  | { kind: "open"; place: GuidePlace; label: string };

export interface GuideStep extends GuideFor {
  title: string;
  body: GuideBlock[];
}

export interface GuideLink {
  article: string;
  at?: string;
}

export interface GuideArticle {
  title: string;
  /** The first paragraph, which says what the article is about. */
  lede: GuideInline[];
  blocks: GuideBlock[];
  /** The articles to read next, under their own heading at the end. */
  next: { title: string; links: GuideLink[] } | null;
  /**
   * What the file holds that the README doesn't describe, each with its line. The page shows such a part as plain words,
   * and the test over the real files fails.
   */
  problems: string[];
}

interface Line {
  n: number;
  text: string;
}

const KEY_NAME = /^(?:mod|shift|ctrl|enter|tab|esc|space|up|down|F\d{1,2}|1\.|\S)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*(?:\{#([a-z0-9-]+)\})?$/;
const ITEM = /^(\d+\.|-) +(?=\S)/;
const FIGURE = /^!\[([^\]]+)\]\(figure:([a-z0-9-]+)\)$/;
const OPEN = /^\[([^\]]+)\]\(app:([a-z-]+)\)$/;
const ARTICLE = /^([a-z0-9-]+)\.md(?:#([a-z0-9-]+))?$/;
const TIP = /^\*\*(?:Tip|Consiglio):\*\*\s+/;
const MARK = /^\{([a-z]+)\}\s*/;
/** The Markdown and HTML the guide doesn't use, in words that should be plain. */
const FOREIGN: [RegExp, string][] = [
  [/!\[/, "an image that isn't a figure on a line of its own"],
  [/\]\(|\[[^\]]*\]\[/, "a link that isn't to an article"],
  [/https?:\/\/|www\./, "an address on the web"],
  [/<\/?[a-z!]/i, "HTML"],
  [/&(?:[a-z]+|#\d+);/i, "an HTML character code"],
  [/\*/, "an asterisk that isn't bold"],
  [/(?<![\p{L}\p{N}_])_[^_]+_(?![\p{L}\p{N}_])/u, "italics"],
  [/~~/, "struck-through text"],
  [/`/, "a backtick that isn't a key"],
  [/\\/, "a backslash"],
  [/\{#?[a-z]+\}/, "a mark that isn't at the start"],
];

/** Reads an article. It never fails: what it doesn't know becomes plain words and a line in `problems`. */
export function parseGuide(source: string): GuideArticle {
  const problems: string[] = [];
  const wrong = (n: number, what: string) => problems.push(`line ${n}: ${what}`);
  const lines = source.split(/\r?\n/).map((text, i): Line => ({ n: i + 1, text: text.trimEnd() }));

  const plain = (text: string, n: number): string => {
    for (const [pattern, what] of FOREIGN) if (pattern.test(text)) wrong(n, what);
    return text;
  };

  const inline = (text: string, n: number): GuideInline[] => {
    const out: GuideInline[] = [];
    let at = 0;
    const words = (to: number) => {
      if (to > at) out.push({ kind: "text", text: plain(text.slice(at, to), n) });
    };
    for (const m of text.matchAll(/\*\*([^*]+)\*\*|`([^`]+)`|(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g)) {
      const [whole, name, key, label, target] = m;
      const article = target === undefined ? null : ARTICLE.exec(target);
      // Left where it is, so it's reported with the plain words around it.
      if (target !== undefined && !article?.[1]) continue;
      words(m.index);
      at = m.index + whole.length;
      if (name !== undefined) out.push({ kind: "name", text: plain(name, n) });
      else if (key !== undefined) {
        if (!key.split(" ").every((k) => KEY_NAME.test(k))) wrong(n, `"${key}" isn't a key`);
        out.push({ kind: "key", text: key });
      } else if (article?.[1])
        out.push({
          kind: "link",
          text: plain(label ?? "", n),
          article: article[1],
          ...(article[2] ? { at: article[2] } : {}),
        });
    }
    words(text.length);
    return out;
  };

  /** Takes the marks off the start of a part: which computers it's for, and from which level. */
  const marks = (text: string, n: number): { rest: string; on: GuideFor } => {
    const on: GuideFor = {};
    let rest = text;
    for (let m = MARK.exec(rest); m; m = MARK.exec(rest)) {
      const mark = m[1] ?? "";
      if (SYSTEMS.includes(mark)) on.systems = [...(on.systems ?? []), mark as GuideSystem];
      else if (FROM_LEVELS.includes(mark) && !on.level) on.level = mark as Level;
      else wrong(n, `{${mark}} isn't a computer or a level`);
      rest = rest.slice(m[0].length);
    }
    return { rest, on };
  };

  /** The lines of each item of a list from `from`, without the marker and the indent, and the line after the list. */
  const itemsAt = (all: Line[], from: number, ordered: boolean): { items: Line[][]; end: number } => {
    const items: Line[][] = [];
    let width = 0;
    let i = from;
    for (; i < all.length; i++) {
      const line = all[i] as Line;
      const marker = ITEM.exec(line.text);
      if (marker && (marker[1] !== "-") === ordered) {
        width = marker[0].length;
        items.push([{ n: line.n, text: line.text.slice(width) }]);
      } else if (!line.text) items.at(-1)?.push(line);
      else if (line.text.startsWith(" ".repeat(width))) items.at(-1)?.push({ n: line.n, text: line.text.slice(width) });
      else break;
    }
    return { items, end: i };
  };

  /** Whether a line starts something of its own, so the paragraph before it ends there. */
  const starts = (text: string) => /^(?:#{1,6}\s|>|!\[)/.test(text) || ITEM.test(text);

  const blocksOf = (all: Line[], inStep: boolean): GuideBlock[] => {
    const out: GuideBlock[] = [];
    let i = 0;
    while (i < all.length) {
      const line = all[i] as Line;
      const { n } = line;
      if (!line.text) {
        i++;
        continue;
      }
      if (/^\s/.test(line.text)) wrong(n, "an indent that belongs to no item");
      if (/^(?:```|\||---|\*\*\*$)/.test(line.text)) wrong(n, "a table, a code block or a rule");
      const heading = HEADING.exec(line.text);
      if (heading) {
        const [, hashes, words = "", id] = heading;
        if (inStep || hashes !== "##" || !id) wrong(n, 'a heading is "## Words {#id}"');
        out.push({ kind: "heading", id: id ?? `line-${n}`, text: plain(words, n) });
        i++;
        continue;
      }
      if (line.text.startsWith(">")) {
        const quote: string[] = [];
        for (; all[i]?.text.startsWith(">"); i++) quote.push((all[i] as Line).text.slice(1).trim());
        const text = quote.join(" ").trim();
        if (!TIP.test(text)) wrong(n, 'a quote is a tip, and starts with "**Tip:**" or "**Consiglio:**"');
        out.push({ kind: "tip", text: inline(text.replace(TIP, ""), n) });
        continue;
      }
      const marker = ITEM.exec(line.text);
      if (marker) {
        const ordered = marker[1] !== "-";
        const { items, end } = itemsAt(all, i, ordered);
        i = end;
        if (ordered && inStep) wrong(n, "steps inside a step");
        out.push(ordered ? { kind: "steps", steps: items.map(step) } : { kind: "list", items: items.map(point) });
        continue;
      }
      const text: string[] = [];
      do text.push((all[i++] as Line).text.trim());
      while (all[i]?.text && !starts((all[i] as Line).text));
      out.push(paragraph(text.join(" "), n));
    }
    return out;
  };

  const paragraph = (text: string, n: number): GuideBlock => {
    const figure = FIGURE.exec(text);
    if (figure) return { kind: "figure", caption: plain(figure[1] ?? "", n), name: figure[2] ?? "" };
    const open = OPEN.exec(text);
    const place = GUIDE_PLACES.find((p) => p === open?.[2]);
    if (open && place) return { kind: "open", label: plain(open[1] ?? "", n), place };
    const { rest, on } = marks(text, n);
    return { kind: "paragraph", text: inline(rest, n), ...on };
  };

  const step = (item: Line[]): GuideStep => {
    const n = item[0]?.n ?? 0;
    const { rest, on } = marks(item[0]?.text ?? "", n);
    const title = /^\*\*([^*]+)\*\*$/.exec(rest)?.[1];
    if (!title || item[1]?.text) wrong(n, "a step's first line is its title in bold, with an empty line after it");
    return { title: plain(title ?? rest, n), body: blocksOf(item.slice(1), true), ...on };
  };

  const point = (item: Line[]): { text: GuideInline[] } & GuideFor => {
    const n = item[0]?.n ?? 0;
    const [first, ...more] = blocksOf(item, true);
    if (first?.kind !== "paragraph" || more.length) wrong(n, "an item of a list is one paragraph");
    return first?.kind === "paragraph"
      ? { text: first.text, systems: first.systems, level: first.level }
      : { text: [{ kind: "text", text: item.map((l) => l.text).join(" ") }] };
  };

  const top = HEADING.exec(lines[0]?.text ?? "");
  if (top?.[1] !== "#" || top[3]) wrong(1, 'the first line is the title, "# Title"');
  const blocks = blocksOf(top ? lines.slice(1) : lines, false);
  const first = blocks[0];
  const led = first?.kind === "paragraph" && !first.systems && !first.level;
  if (!led) wrong(2, "after the title comes a paragraph that says what the article is about");
  const body = led ? blocks.slice(1) : blocks;

  const ids = body.flatMap((b) => (b.kind === "heading" ? [b.id] : []));
  for (const id of ids.filter((id, i) => ids.indexOf(id) !== i)) problems.push(`the heading {#${id}} is there twice`);

  let next: GuideArticle["next"] = null;
  const at = body.findIndex((b) => b.kind === "heading" && b.id === "next");
  const [head, list, ...after] = at < 0 ? [] : body.slice(at);
  if (head?.kind === "heading") {
    const links =
      list?.kind === "list" ? list.items.map(({ text: [link, ...rest] }) => (rest.length ? null : link)) : [];
    const read = links.flatMap((l) =>
      l?.kind === "link" ? [{ article: l.article, ...(l.at ? { at: l.at } : {}) }] : [],
    );
    if (!read.length || read.length !== links.length || after.length)
      problems.push("{#next} is the last heading, with a list of links to articles and nothing else");
    next = { title: head.text, links: read };
  }
  return {
    title: plain(top?.[2] ?? "", 1),
    lede: led ? first.text : [],
    blocks: at < 0 ? body : body.slice(0, at),
    next,
    problems,
  };
}

/** The article as one computer shows it, without the parts that are only for others. */
export function guideOn(article: GuideArticle, system: GuideSystem): GuideArticle {
  const here = (part: GuideFor) => !part.systems || part.systems.includes(system);
  const filter = (blocks: GuideBlock[]): GuideBlock[] =>
    blocks.flatMap((b): GuideBlock[] => {
      if (b.kind === "paragraph") return here(b) ? [b] : [];
      if (b.kind === "list") {
        const items = b.items.filter(here);
        return items.length ? [{ ...b, items }] : [];
      }
      if (b.kind !== "steps") return [b];
      const steps = b.steps.filter(here).map((s) => ({ ...s, body: filter(s.body) }));
      return steps.length ? [{ ...b, steps }] : [];
    });
  return { ...article, blocks: filter(article.blocks) };
}

/** A line as plain words. `key` writes a shortcut as the computer in use does. */
const plainText = (text: GuideInline[], key: (combo: string) => string): string =>
  text.map((part) => (part.kind === "key" ? key(part.text) : part.text)).join("");

/** An article's own words, a string for each part, for the search. */
export function guideTexts(article: GuideArticle, key: (combo: string) => string = (combo) => combo): string[] {
  const of = (b: GuideBlock): string[] => {
    if (b.kind === "paragraph" || b.kind === "tip") return [plainText(b.text, key)];
    if (b.kind === "heading") return [b.text];
    if (b.kind === "list") return b.items.map((i) => plainText(i.text, key));
    if (b.kind === "steps") return b.steps.flatMap((s) => [s.title, ...s.body.flatMap(of)]);
    // A button or a caption repeats what the text next to it says.
    return [];
  };
  return [plainText(article.lede, key), ...article.blocks.flatMap(of)].filter(Boolean);
}

/** The words that only hold a question together, folded, in both languages: "come faccio a creare una skill". */
const FILLERS = new Set(
  `come cosa dove quando perche faccio fare fa si puo posso devo voglio vorrei il lo la gli le un uno una di del dello
  della dei degli delle dell al allo alla ai agli alle all da dal dalla in nel nella nell con su sul sulla per che mi ho
  ha e ed mio mia how what where when why do does can could should want to the an of in on at for with from my is are it
  and`.split(/\s+/),
);

/** A word without its ending: "ripristinare" also finds "Ripristina" and "ripristino", and "refuso" finds "refusi". */
const stem = (w: string): string =>
  w.length >= 7 ? w.slice(0, Math.max(5, w.length - 3)) : w.length >= 5 ? w.slice(0, -1) : w;

/** A shortcut as the articles show it, "Ctrl+O" or "⌘O", folded. Taken apart, its key would be lost. */
const SHORTCUT = /^(?:(?:(?:ctrl|shift|maiusc|alt)\+)+|[⌘⇧⌃⌥]+)(?:[\p{L}\p{N}]+|[^\s\p{L}\p{N}])/u;

/**
 * The words typed, folded and without their endings. The ones that only hold a question together are left out, unless
 * there's nothing else. A letter on its own says nothing, while a sign does: "@" finds the article about it.
 */
export const guideWords = (query: string): string[] => {
  const typed = fold(query).split(/\s+/);
  const shortcuts = typed.flatMap((w) => SHORTCUT.exec(w)?.[0] ?? []);
  const words = typed
    .filter((w) => !SHORTCUT.test(w))
    .flatMap((w) => w.match(/[\p{L}\p{N}]+/gu) ?? (w ? [w] : []))
    .filter((w) => w.length > 1 || !/[\p{L}\p{N}]/u.test(w));
  const telling = words.filter((w) => !FILLERS.has(w));
  return [...shortcuts, ...(telling.length || shortcuts.length ? telling : words).map(stem)];
};

/** Where a word typed starts a word of the text, from `at` on, or -1: "ross" is in "Rossi", and not in "across". */
const wordAt = (flat: string, w: string, at = 0): number => {
  let from = flat.indexOf(w, at);
  // A sign or a shortcut is found wherever it stands.
  if (!/^[\p{L}\p{N}]/u.test(w)) return from;
  while (from > 0 && /[\p{L}\p{N}]/u.test(flat[from - 1] ?? "")) from = flat.indexOf(w, from + 1);
  return from;
};
const holds = (flat: string, w: string): boolean => wordAt(flat, w) >= 0;

export interface GuideHit {
  id: string;
  title: string;
  /** The sentence the words are in, or how the article starts. */
  text: string;
}

/** What the search looks through: an article's title, the words that find it, and its own text. */
export interface GuideSearchable {
  id: string;
  title: string;
  find: string;
  texts: string[];
}

/** The articles that hold every word typed, those with the words in their title first, then in the guide's order. */
export function searchGuide(articles: readonly GuideSearchable[], query: string): GuideHit[] {
  const words = guideWords(query);
  if (!words.length) return [];
  const found: (GuideHit & { score: number })[] = [];
  for (const { id, title, find, texts } of articles) {
    const [inTitle, inFind] = [fold(title), fold(find)];
    const all = `${inTitle} ${inFind} ${fold(texts.join(" "))}`;
    if (!words.every((w) => holds(all, w))) continue;
    const text = texts.flatMap((t) => t.split(/(?<=[.:?!])\s+/)).find((s) => words.some((w) => holds(fold(s), w)));
    const score = words.reduce((sum, w) => sum + (holds(inTitle, w) ? 2 : 0) + (holds(inFind, w) ? 1 : 0), 0);
    found.push({ id, title, text: text ?? texts[0] ?? "", score });
  }
  return found.sort((a, b) => b.score - a.score).map(({ score: _score, ...hit }) => hit);
}

/** The text cut where the words match, each match to the end of its word, for the page to mark. */
export function markWords(text: string, words: readonly string[]): { text: string; hit: boolean }[] {
  const flat = fold(text);
  // The places are the same only while taking the accents off doesn't change the length.
  if (flat.length !== text.length || !words.length) return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  while (at < text.length) {
    const spots = words.map((w) => ({ from: wordAt(flat, w, at), w })).filter((s) => s.from >= 0);
    if (!spots.length) break;
    const { from, w } = spots.reduce((a, b) => (b.from < a.from ? b : a));
    let to = from + w.length;
    while (to < flat.length && /[\p{L}\p{N}]/u.test(flat[to] ?? "")) to++;
    if (from > at) out.push({ text: text.slice(at, from), hit: false });
    out.push({ text: text.slice(from, to), hit: true });
    at = to;
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out;
}
