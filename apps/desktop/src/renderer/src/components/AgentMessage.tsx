import DOMPurify from "dompurify";
import { Marked, type TokenizerAndRendererExtension, type TokenizerExtension, type Tokens } from "marked";
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useLinkedCites } from "@/lib/cites";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import { sentText } from "../../../shared/jobText";
import { eachMention, mentionAt, mentionName, mentionText, wholePath } from "../../../shared/mention";
import { skillAt } from "../../../shared/skillChip";

/** The `[text](` that opens a link. Its two alternatives never match the same character, so it can't backtrack. */
const LINK_OPEN = /^\[((?:\\.|[^[\]\\\n])+)\]\(/;

/** An address that starts like a file's path: from the root, the home folder, a drive, a share or the folder here. */
const FILE_PATH = /^(?:\/|~[\\/]|[A-Za-z]:[\\/]|\\\\|\.{1,2}[\\/]|file:)/;

/**
 * Whether the character at `at` sits in a code span, which Markdown reads before links: a `]` there closes no link
 * text. A span opens with a run of backticks and closes at the next run of the same length; a run with no such run
 * after it, or one escaped with a backslash, is plain text.
 */
function inCodeSpan(src: string, at: number): boolean {
  for (let i = 0; i < at; i++) {
    if (src[i] === "\\") {
      i++;
      continue;
    }
    if (src[i] !== "`") continue;
    let run = 1;
    while (src[i + run] === "`") run++;
    const close = new RegExp(`(?<!\`)\`{${run}}(?!\`)`, "g");
    close.lastIndex = i + run;
    const found = close.exec(src);
    if (found && found.index > at) return true;
    i = (found ? found.index : i) + run - 1;
  }
  return false;
}

/**
 * `[text](address)` whose address holds a space, such as a file in "Preventivi città". Markdown reads no such link,
 * yet the AIs write them for files in folders with spaces. One level of brackets may sit in the address, as in
 * "Program Files (x86)", and a quoted title may follow it. It's a scan rather than one regex, because a regex for this
 * backtracks for minutes on a bracket left open before a long run of spaces.
 */
function spacedLinkAt(src: string): { raw: string; text: string; href: string } | undefined {
  const open = LINK_OPEN.exec(src);
  if (!open || open[1] === undefined) return undefined;
  if (inCodeSpan(src, open[0].length - 2)) return undefined;
  let depth = 0;
  let end = open[0].length;
  for (; end < src.length; end++) {
    const c = src[end];
    if (c === "\n") return undefined;
    if (c === "(" && ++depth > 1) return undefined;
    if (c === ")") {
      if (depth === 0) break;
      depth--;
    }
  }
  if (end >= src.length) return undefined;
  const inside = src.slice(open[0].length, end).trim();
  // A normal link, whose address ends at a space followed by its title or nothing, is Markdown's own to read.
  if (/^\S+(?:$|\s+["']|\s+\([^()]*\)$)/.test(inside)) return undefined;
  let href = inside;
  // A title in quotes after the address, separated by a space.
  if (href.endsWith('"')) {
    const quote = href.lastIndexOf('"', href.length - 2);
    if (quote > 0 && /\s/.test(href.charAt(quote - 1))) href = href.slice(0, quote).trimEnd();
  }
  // An address without a space, or in angle brackets, is left to Markdown's own reading.
  if (!/\s/.test(href) || /[<>"]/.test(href) || !FILE_PATH.test(href)) return undefined;
  return { raw: src.slice(0, end + 1), text: open[1], href };
}

/** Reads a link whose address holds a space as a link, which then shows as its text like any other. */
const spacedLink: TokenizerExtension = {
  name: "spacedLink",
  level: "inline",
  start: (src) => src.indexOf("["),
  tokenizer(src) {
    if (this.lexer.state.inLink) return undefined;
    const link = spacedLinkAt(src);
    if (!link) return undefined;
    this.lexer.state.inLink = true;
    const tokens = this.lexer.inlineTokens(link.text);
    this.lexer.state.inLink = false;
    return { type: "link", ...link, title: null, tokens } satisfies Tokens.Link;
  },
};

const messageMarked = new Marked({ async: false, gfm: true, breaks: true, extensions: [spacedLink] });

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );

/** A file the user pointed to with "@": its name, marked with its path, for the page to draw and a paste to read. */
const fileChip: TokenizerAndRendererExtension = {
  name: "fileChip",
  level: "inline",
  start: (src) => src.indexOf("["),
  tokenizer(src) {
    const chip = mentionAt(src);
    return chip ? { type: "fileChip", ...chip } : undefined;
  },
  renderer: ({ path }) =>
    `<span data-tw-file="${escapeHtml(String(path))}">${escapeHtml(mentionName(String(path)))}</span>`,
};

/** A skill the user picked with "/": its title, marked with its folder's name, as a file is. */
const skillChip: TokenizerAndRendererExtension = {
  name: "skillChip",
  level: "inline",
  start: (src) => src.indexOf("["),
  tokenizer(src) {
    const chip = skillAt(src);
    return chip ? { type: "skillChip", ...chip } : undefined;
  },
  renderer: ({ id, title }) => `<span data-tw-skill="${escapeHtml(String(id))}">${escapeHtml(String(title))}</span>`,
};

/**
 * The user's own messages read Markdown but not HTML: the task box never writes HTML, and a brief from before it wrote
 * Markdown, or a job's request, is plain text, where "Replace <name> with the account name" means the angle brackets.
 * HTML in them shows as the text it is, a whole block of it as a paragraph with its line breaks.
 */
const userMarked = new Marked({
  async: false,
  gfm: true,
  breaks: true,
  extensions: [spacedLink, fileChip, skillChip],
}).use({
  renderer: {
    html({ text, block }) {
      const escaped = escapeHtml(text);
      return block ? `<p>${escaped.trimEnd().replace(/\n/g, "<br>")}</p>\n` : escaped;
    },
  },
});

let purifier: ReturnType<typeof DOMPurify> | undefined;
/** A DOMPurify of the messages' own, so its hook doesn't touch what's sanitised elsewhere in the app. */
function messagePurifier() {
  if (!purifier) {
    purifier = DOMPurify(window);
    // A numbered list that starts past 1, as "3. third", keeps its first number: digits only, on a list only.
    purifier.addHook("uponSanitizeAttribute", (node, data) => {
      if (data.attrName === "start" && (node.nodeName !== "OL" || !/^\d{1,9}$/.test(data.attrValue)))
        data.keepAttr = false;
    });
  }
  return purifier;
}

/** Simple Markdown to safe HTML: line breaks are kept, and links stay as their text, since a click would open them inside the app. */
export function messageHtml(text: string): string {
  return safeHtml(messageMarked.parse(text) as string);
}

/**
 * As messageHtml, for a message the user wrote: HTML in it shows as text (see userMarked), and the files it points to
 * carry their whole path, from `folder` for those in the task's folder.
 */
export function userMessageHtml(text: string, folder = ""): string {
  const whole = eachMention(text, (path) => mentionText(wholePath(path, folder)));
  return safeHtml(userMarked.parse(whole) as string, true);
}

function safeHtml(html: string, chips = false): string {
  // Only text formatting, and no attributes but a numbered list's first number and a chip's path or skill: nothing in a message can load a
  // resource or style itself. DOMPurify keeps data- and aria- attributes unless told not to, whatever ALLOWED_ATTR says.
  return messagePurifier().sanitize(html, {
    ALLOWED_TAGS: [
      "p",
      "br",
      "strong",
      "em",
      "b",
      "i",
      "del",
      "code",
      "pre",
      "blockquote",
      "ul",
      "ol",
      "li",
      "h1",
      "h2",
      "h3",
      "h4",
      "hr",
      "a",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      ...(chips ? ["span"] : []),
    ],
    // A chip's path isn't an address the page follows, and "C:/…" would be refused as one.
    ALLOWED_ATTR: ["start", ...(chips ? ["data-tw-file", "data-tw-skill"] : [])],
    ADD_URI_SAFE_ATTR: ["data-tw-file"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  });
}

/**
 * A message as plain text, for pastes that take no formatting: paragraphs apart, list items on their own lines, and
 * no Markdown marks.
 */
export function messagePlain(html: string): string {
  const box = document.createElement("div");
  box.innerHTML = html;
  for (const br of Array.from(box.querySelectorAll("br"))) br.replaceWith("\n");
  return blocksOf(box, "").join("\n\n");
}

/** Elements that start a block of their own; everything else is text within a line. */
const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "BLOCKQUOTE", "PRE", "UL", "OL", "TABLE", "HR", "LI"]);

/** The blocks inside `parent` as plain text. Lists nested at `indent` get it in front of each item. */
function blocksOf(parent: Node, indent: string): string[] {
  const out: string[] = [];
  let line = "";
  const flush = () => {
    if (line.trim()) out.push(line.trim());
    line = "";
  };
  for (const node of Array.from(parent.childNodes)) {
    if (!(node instanceof Element)) {
      line += node.textContent ?? "";
      continue;
    }
    if (!BLOCK_TAGS.has(node.tagName)) {
      line += node.textContent ?? "";
      continue;
    }
    flush();
    if (node.tagName === "UL" || node.tagName === "OL") out.push(listOf(node, indent));
    // Code keeps its own spacing, indentation included.
    else if (node.tagName === "PRE") out.push((node.textContent ?? "").replace(/\n$/, ""));
    else if (node.tagName === "TABLE")
      out.push(
        Array.from(node.querySelectorAll("tr"))
          .map((tr) =>
            Array.from(tr.children)
              .map((cell) => cell.textContent?.trim() ?? "")
              .join("\t"),
          )
          .join("\n"),
      );
    else if (node.tagName !== "HR") out.push(...blocksOf(node, indent));
  }
  flush();
  return out;
}

/** A list, an item per line: "1." or "-" in front, and items of a list inside an item indented under it. */
function listOf(list: Element, indent: string): string {
  const items = Array.from(list.children).filter((li) => li.tagName === "LI");
  const inner = `${indent}   `;
  const start = list.getAttribute("start") ?? "";
  const from = /^\d{1,9}$/.test(start) ? Number(start) : 1;
  return items
    .map((li, i) => {
      const [first = "", ...rest] = blocksOf(li, inner);
      const mark = list.tagName === "OL" ? `${from + i}.` : "-";
      // A nested list comes back already indented; a second paragraph in the item gets the item's indent.
      return [`${indent}${mark} ${first}`, ...rest.map((b) => (b.startsWith(inner) ? b : `${inner}${b}`))].join("\n");
    })
    .join("\n");
}

/** How long the copy button shows its tick, or that the copy failed. */
const COPIED_FOR = 1500;

/**
 * Copies a message. With `html` the copy keeps its formatting where it's pasted, such as bold and lists in Word, and
 * plain text goes along for places that take only text.
 */
export function CopyButton({
  text,
  html,
  at,
  label: named,
}: {
  text: () => string;
  html?: () => string;
  at?: string;
  /** Draws a button with this name instead of the icon alone, such as "Copy the email's text". */
  label?: string;
}) {
  const t = useT();
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  useEffect(() => {
    if (state === "ready") return;
    const timer = setTimeout(() => setState("ready"), COPIED_FOR);
    return () => clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    const plain = text();
    const rich = html?.();
    if (rich && typeof ClipboardItem !== "undefined") {
      const blob = (body: string, type: string) => new Blob([body], { type });
      await navigator.clipboard.write([
        new ClipboardItem({ "text/plain": blob(plain, "text/plain"), "text/html": blob(rich, "text/html") }),
      ]);
    } else await navigator.clipboard.writeText(plain);
    setState("copied");
  };
  const label = t(state === "copied" ? "message.copied" : state === "failed" ? "message.copyFailed" : "message.copy");
  const icon = <Icon name={state === "copied" ? "check" : state === "failed" ? "alert" : "copy-2"} />;
  if (named)
    return (
      <>
        <button type="button" className="btn" onClick={() => copy().catch(() => setState("failed"))}>
          {icon}
          {state === "ready" ? named : label}
        </button>
        {/* The button's own words change too, but only a status gets read out when it happens. */}
        <span className="sr" role="status">
          {state === "ready" ? "" : label}
        </span>
      </>
    );
  return (
    <div className="msg-tools">
      <button
        type="button"
        className="iconbtn"
        title={label}
        aria-label={label}
        onClick={() => copy().catch(() => setState("failed"))}
      >
        {icon}
      </button>
      {at && <SentAt at={at} />}
    </div>
  );
}

/** The day as the clock reads it, ticking over at midnight for every message on screen with one timer. */
const today = (() => {
  const day = () => new Date().toDateString();
  let current = day();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    const next = new Date();
    next.setHours(24, 0, 1, 0);
    timer = setTimeout(() => {
      current = day();
      for (const l of listeners) l();
      arm();
    }, next.getTime() - Date.now());
  };
  return {
    get: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      // The first message on screen starts the timer, from today as it is now: the day may have changed while none
      // was showing.
      if (listeners.size === 1) {
        current = day();
        arm();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) clearTimeout(timer);
      };
    },
  };
})();

/** When a message was sent, beside its copy button: "14:32", or with the day once it's from another one. */
export function SentAt({ at }: { at: string }) {
  const lang = useContext(LanguageContext);
  // Read so the label moves on at midnight: today's "14:32" becomes "ieri 14:32" in a task left open overnight.
  useSyncExternalStore(today.subscribe, today.get);
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) return null;
  return (
    <time className="sent" dateTime={at} title={when.toLocaleString(lang)}>
      {sentText(lang, when, new Date())}
    </time>
  );
}

/** An agent's message, with its paragraphs, lists and bold. */
export function AgentMessage({ text, at }: { text: string; at?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => messageHtml(text), [text]);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = html;
  }, [html]);
  // After the text is drawn: effects run in order.
  useLinkedCites(ref, html);
  return (
    <div className="msg">
      <div className="agent" ref={ref} />
      <CopyButton text={() => messagePlain(html)} html={() => html} at={at} />
    </div>
  );
}

/**
 * Characters shown per second: about the pace the AIs write at, a little faster when far behind, so an answer that
 * came all at once types like one being written. By the clock, not per frame, since a Mac's screen may draw 120.
 */
export const typingRate = (behind: number) => Math.min(300, Math.max(120, behind / 3));

/**
 * An answer appearing as it's written, at an even pace whether the words come one at a time or a paragraph at once.
 * It starts at `from` characters: the part already shown while it was still coming in.
 */
export function TypedMessage({
  text,
  from = 0,
  onShown,
  at,
}: {
  text: string;
  /** When it was sent, once it's a message of its own and not an answer still coming in. */
  at?: string;
  from?: number;
  /** Called with how much shows after each step, to follow it down the page. */
  onShown?: (shown: number) => void;
}) {
  const still = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false, []);
  const [shown, setShown] = useState(() => Math.min(from, text.length));
  const end = still ? text.length : shown;
  // Read by the running loop, so words arriving don't restart it and lose its clock.
  const latest = useRef({ shown, length: text.length });
  latest.current = { shown, length: text.length };
  const done = shown >= text.length;
  useEffect(() => {
    if (still || done) return;
    let frame = 0;
    let last: number | null = null;
    // The fraction of a character a short frame leaves over, carried to the next.
    let carry = 0;
    const step = (now: number) => {
      const { shown: at, length } = latest.current;
      if (at >= length) return;
      // A long pause, such as a hidden window, doesn't pour out the backlog at once.
      const seconds = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      const due = carry + seconds * typingRate(length - at);
      const whole = Math.floor(due);
      carry = due - whole;
      if (whole > 0) {
        latest.current = { shown: Math.min(length, at + whole), length };
        setShown(latest.current.shown);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [still, done]);
  useEffect(() => onShown?.(end), [end, onShown]);
  // Whole words only, so none shows half typed.
  const cut = end >= text.length ? end : text.slice(0, end).search(/\S*$/);
  return <AgentMessage text={text.slice(0, cut)} at={at} />;
}
