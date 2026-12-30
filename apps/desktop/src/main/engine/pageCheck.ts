import { type PassageCheck, webAddress } from "../../shared/research";
import { pdfText } from "./pdfText";
import { privateAddress, privateIp } from "./research";

/*
 * Tost Work's own look at a page a deep research cites (#124): it reads the page and looks for the passage the AI
 * copied. It asks nobody and uses nothing of the user's plan, and it doesn't depend on what the AI's program tells
 * about the pages it opened, which changes from one version to the next.
 */

/** The answer to one request, as Electron's `net.fetch` gives it. */
export interface PageFetch {
  /** `fetch` without cookies, which must not follow redirects by itself: each address is checked first. */
  fetch: (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>;
  /** The addresses a name leads to, so one that points into the user's own network isn't opened. */
  resolve: (host: string) => Promise<string[]>;
}

const PAGE_WAIT = 12_000;
const PAGE_MAX = 6 * 1024 * 1024;
/** Laws, tariffs and price lists are often PDFs, and those have pictures in them. */
const PDF_MAX = 50 * 1024 * 1024;
const REDIRECTS_MAX = 5;
/** Below this a page says too little to tell that a passage isn't there: a login, a consent wall or an empty shell. */
const TEXT_MIN = 400;
/** A shorter piece of a passage could be anywhere, so it proves nothing by itself. Missing, it still tells. */
const PIECE_MIN = 10;

/** Stands between two numbers that only their signs or spaces kept apart, until they're joined. */
const CUT = "\u0001";

const folded = (text: string): string =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll("_", " ")
    .replace(/(\d)\s?[.,]\s?(?=(?:\d{1,2}|\d{4,})(?!\d))/g, "$1_")
    .replace(/[^\p{L}\p{N}_]+/gu, (signs, at: number, all: string) => {
      const between = /\d/.test(all.charAt(at - 1)) && /\d/.test(all.charAt(at + signs.length));
      return between && !/^[.,]$/.test(signs) ? CUT : "";
    });

/**
 * Letters and digits only, without accents or case: tags, quotes, dashes and spaces differ between a page and a copy.
 * A decimal mark stays, as "_", so 1.50 isn't 15.0. One before three digits goes, since that's how thousands are cut.
 */
export const letters = (text: string): string => folded(text).replaceAll(CUT, "");

/** A text as `letters`, with the places where one number ends and the next one starts. */
interface Read {
  text: string;
  cuts: Uint32Array;
}

function readOf(text: string): Read {
  const parts = folded(text).split(CUT);
  let at = 0;
  return { text: parts.join(""), cuts: Uint32Array.from(parts, (part) => (at += part.length)) };
}

/** Whether a sorted list has a number. A page can have a million cuts, and a long row of the same digits looks at each. */
function has(sorted: Uint32Array, wanted: number): boolean {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((sorted[middle] ?? 0) < wanted) low = middle + 1;
    else high = middle;
  }
  return sorted[low] === wanted;
}

/** Whether a piece is in a text, and not as part of a longer number: a page that says 1000 doesn't say 100. */
function holds({ text, cuts }: Read, piece: string): boolean {
  const inNumber = (at: number): boolean =>
    at > 0 &&
    (/^\d_?\d/.test(text.slice(at - 1, at + 2)) || /^\d_\d/.test(text.slice(Math.max(0, at - 2), at + 1))) &&
    !has(cuts, at);
  for (let at = text.indexOf(piece); at >= 0; at = text.indexOf(piece, at + 1))
    if (!inNumber(at) && !inNumber(at + piece.length)) return true;
  return false;
}

const decoded = (html: string): string =>
  html
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex: string) => codePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d{1,7});/g, (_, n: string) => codePoint(Number(n)))
    // An accent doesn't count, so its letter is enough. What the other names stand for is no letter or digit.
    .replace(/&([a-z])(?:grave|acute|circ|uml|cedil|tilde|ring|caron|slash);/gi, "$1")
    .replace(/&[a-z]{2,10};/gi, " ");

const codePoint = (n: number): string => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ");

/** The text without its tags. */
function tagless(text: string): string {
  const parts: string[] = [];
  for (let at = 0; ; ) {
    const open = text.indexOf("<", at);
    const close = open < 0 ? -1 : text.indexOf(">", open);
    if (close < 0) return [...parts, text.slice(at)].join(" ");
    parts.push(text.slice(at, open));
    at = close + 1;
  }
}

/** The elements whose content a page doesn't show as text. */
const HIDDEN = /^<(script|style|svg|template)\b/i;

/**
 * What a page says, as `letters`: the text it shows, and apart from it the data its scripts would show. It goes through
 * the page once: anyone can write a page, and a pattern that starts over at each tag left open would hold up the app.
 */
export function pageLetters(html: string): { shown: Read; data: Read } {
  const shown: string[] = [];
  const scripts: string[] = [];
  /** The elements known to have no end tag from here on, so their end isn't looked for again. */
  const endless = new Set<string>();
  for (let at = 0; at < html.length; ) {
    const open = html.indexOf("<", at);
    shown.push(html.slice(at, open < 0 ? undefined : open));
    if (open < 0) break;
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    // "Less than" in the text, as in "< 400 euro", isn't a tag, and neither is one that never closes.
    const close = /[a-z/!?]/i.test(html.charAt(open + 1)) ? html.indexOf(">", open) : open;
    if (close < 0) {
      shown.push(html.slice(open));
      break;
    }
    at = close + 1;
    const name = HIDDEN.exec(html.slice(open, open + 10))?.[1]?.toLowerCase();
    if (!name || endless.has(name)) continue;
    const ends = new RegExp(`</${name}\\b`, "gi");
    ends.lastIndex = at;
    const end = ends.exec(html)?.index;
    // As in a browser, a script or a style left open takes the rest of the page.
    if (end === undefined && (name === "script" || name === "style")) break;
    if (end === undefined) {
      endless.add(name);
      continue;
    }
    if (name === "script") scripts.push(html.slice(at, end));
    const after = html.indexOf(">", end);
    if (after < 0) break;
    at = after + 1;
  }
  // Text inside a script has its accents and tags written as escapes.
  const data = scripts
    .join(" ")
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\[nrt]/g, " ");
  return { shown: readOf(decoded(shown.join(" "))), data: readOf(decoded(tagless(data))) };
}

/** The pieces of a passage between the marks that say words were left out. */
export const pieces = (quote: string): string[] =>
  quote
    .split(/\s*(?:\[\s*(?:\.{3}|…)\s*\]|\(\s*(?:\.{3}|…)\s*\)|\.{3}|…)\s*/)
    .map(letters)
    .filter(Boolean);

type Page = ReturnType<typeof pageLetters> & {
  /** The numbers in a PDF, whose tables and columns can come in another order than the one a reader sees. */
  numbers?: Set<string>;
};

const numbersIn = (text: string): string[] => (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map(letters);

/** What a PDF says. Some have one sign for "ti", "tt" or "tti", which reads as a letter of another alphabet. */
export function pdfLetters(text: string): Page {
  const read = text.replaceAll("Ɵ", "ti").replaceAll("Ʃ", "tt").replaceAll("ƫ", "tti");
  return { shown: readOf(read), data: readOf(""), numbers: new Set(numbersIn(read)) };
}

/** Whether a PDF has each number and each word of a passage, wherever they are. */
const hasWords = (page: Page, quote: string): boolean =>
  numbersIn(quote).every((n) => page.numbers?.has(n)) &&
  (quote.match(/\p{L}+/gu) ?? []).every((word) => page.shown.text.includes(letters(word)));

/**
 * Whether a page has the passage, in every piece of it. Null when that can't be told: the passage is too short to look
 * for, or a PDF has all its words in another order, as it does for a line of a table.
 */
export function hasPassage(page: Page, quote: string): boolean | null {
  const parts = pieces(quote);
  const looked = parts.some((piece) => piece.length >= PIECE_MIN)
    ? parts
    : [letters(quote)].filter((piece) => piece.length >= 4);
  if (!looked.length) return null;
  if (looked.every((piece) => holds(page.shown, piece) || holds(page.data, piece))) return true;
  return page.numbers && hasWords(page, quote) ? null : false;
}

/** The charset a page is written in: old sites aren't in UTF-8, and their accents would read as other signs. */
function textOf(bytes: Uint8Array, type: string): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048));
  const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    // A name no decoder knows. Most of the letters are the same in all of them.
    return new TextDecoder().decode(bytes);
  }
}

/** The first bytes of an answer, up to the most a page may have, or null for a bigger one. */
async function bytesOf(response: Response, most: number): Promise<Uint8Array | null> {
  if (Number(response.headers.get("content-length") ?? 0) > most) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Reads the pages a research cites, each once, and looks for passages in them. */
export class PageCheck {
  private pages = new Map<string, Promise<Page | null>>();

  constructor(
    private net: PageFetch,
    private signal: AbortSignal,
  ) {}

  async look(url: string, quote: string): Promise<PassageCheck> {
    const key = url.replace(/#.*$/, "");
    let page = this.pages.get(key);
    if (!page) {
      // A page that can't be read is no fault of the research: the source then rests on the AI having opened it.
      page = this.read(key).catch(() => null);
      this.pages.set(key, page);
    }
    const read = await page;
    const has = read && hasPassage(read, quote);
    if (has) return "found";
    return read && has === false && read.shown.text.length >= TEXT_MIN ? "missing" : "unread";
  }

  private async read(address: string): Promise<Page | null> {
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(PAGE_WAIT)]);
    let url = address;
    for (let hop = 0; hop <= REDIRECTS_MAX; hop++) {
      if (webAddress(url) === null || privateAddress(url)) return null;
      const { hostname } = new URL(url);
      // shortcut: the name is looked up again for the request itself, so a name that changes in between gets through;
      // the AI only hears whether its own sentence is there. Pin the address once net.fetch can.
      const addresses = await this.net.resolve(hostname);
      if (!addresses.length || addresses.some(privateIp)) return null;
      const response = await this.net.fetch(url, {
        signal,
        headers: { Accept: "text/html,application/pdf;q=0.9,text/plain;q=0.9" },
      });
      const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (next !== null) {
        await response.body?.cancel();
        url = new URL(next, url).href;
        continue;
      }
      const type = response.headers.get("content-type") ?? "";
      // Some sites say only that it's a file.
      const file = /^\s*(?:application\/(?:x-)?pdf|(?:application|binary)\/octet-stream)/i.test(type);
      if (!response.ok || !(file || /^\s*(?:text\/(?:html|plain)|application\/xhtml\+xml)/i.test(type))) {
        await response.body?.cancel();
        return null;
      }
      const bytes = await bytesOf(response, file ? PDF_MAX : PAGE_MAX);
      if (bytes && file) return pdfLetters(await pdfText(bytes, this.signal));
      return bytes && pageLetters(textOf(bytes, type));
    }
    return null;
  }
}
