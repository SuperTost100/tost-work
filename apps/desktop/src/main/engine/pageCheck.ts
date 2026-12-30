import { type PassageCheck, webAddress } from "../../shared/research";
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
const REDIRECTS_MAX = 5;
/** Below this a page says too little to tell that a passage isn't there: a login, a consent wall or an empty shell. */
const TEXT_MIN = 400;
/** A shorter piece of a passage could be anywhere, so it proves nothing. */
const PIECE_MIN = 10;

/** Letters and digits only, without accents or case: tags, quotes, dashes and spaces differ between a page and a copy. */
export const letters = (text: string): string =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

const decoded = (html: string): string =>
  html
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, hex: string) => codePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d{1,7});/g, (_, n: string) => codePoint(Number(n)))
    // An accent doesn't count, so its letter is enough. What the other names stand for is no letter or digit.
    .replace(/&([a-z])(?:grave|acute|circ|uml|cedil|tilde|ring|caron|slash);/gi, "$1")
    .replace(/&[a-z]{2,10};/gi, " ");

const codePoint = (n: number): string => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : " ");

/** What a page says, as `letters`: the text it shows, and apart from it the data its scripts would show. */
export function pageLetters(html: string): { shown: string; data: string } {
  const plain = html.replace(/<!--[\s\S]*?-->/g, " ");
  const scripts = [...plain.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map((m) => m[1] ?? "").join(" ");
  const shown = plain
    .replace(/<(script|style|svg|template)\b[^>]*>[\s\S]*?<\/\1\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  // Text inside a script has its accents and tags written as escapes.
  const data = scripts
    .replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\[nrt]/g, " ")
    .replace(/<[^>]*>/g, " ");
  return { shown: letters(decoded(shown)), data: letters(decoded(data)) };
}

/** The pieces of a passage between the marks that say words were left out. */
export const pieces = (quote: string): string[] =>
  quote
    .split(/\s*(?:\[\s*(?:\.{3}|…)\s*\]|\(\s*(?:\.{3}|…)\s*\)|\.{3}|…)\s*/)
    .map(letters)
    .filter((piece) => piece.length >= PIECE_MIN);

type Page = ReturnType<typeof pageLetters>;

/** Whether a page has the passage, in every piece of it. Null when the passage is too short to look for. */
export function hasPassage(page: Page, quote: string): boolean | null {
  const parts = pieces(quote);
  const looked = parts.length ? parts : [letters(quote)].filter((piece) => piece.length >= 4);
  if (!looked.length) return null;
  return looked.every((piece) => page.shown.includes(piece) || page.data.includes(piece));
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
async function bytesOf(response: Response): Promise<Uint8Array | null> {
  if (Number(response.headers.get("content-length") ?? 0) > PAGE_MAX) return null;
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > PAGE_MAX) {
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
    return read && has === false && read.shown.length >= TEXT_MIN ? "missing" : "unread";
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
      const response = await this.net.fetch(url, { signal, headers: { Accept: "text/html,text/plain;q=0.9" } });
      const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
      if (next !== null) {
        await response.body?.cancel();
        url = new URL(next, url).href;
        continue;
      }
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || !/^\s*(?:text\/(?:html|plain)|application\/xhtml\+xml)/i.test(type)) {
        await response.body?.cancel();
        return null;
      }
      const bytes = await bytesOf(response);
      return bytes && pageLetters(textOf(bytes, type));
    }
    return null;
  }
}
