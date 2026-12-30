import { eachMention, mentionName } from "./mention";
import { eachSkill } from "./skillChip";

/** A Markdown backslash escape: a backslash before an ASCII punctuation character. */
const ESCAPE = /\\([!-/:-@[-`{-~])/g;
/** Text without Markdown's backslash escapes, as briefPlain takes them out: `\[` is `[`, and nothing else changes. */
export const withoutEscapes = (text: string): string => text.replace(ESCAPE, "$1");
/** Where escaped characters wait while the marks are taken out, so an escaped `*` is never read as a mark. */
const HELD = 0xe000;
/**
 * A pair of `*` runs around text, as the task box writes bold and italic: not around spaces, as in "5 * 3". Or a pair of
 * `_` runs, as Markdown pasted into the box keeps them, outside a word only, so "spese_ottobre.xlsx" stays as it is.
 */
const MARKS = /(\*{1,3})(?=[^\s*])(.*?[^\s*])\1|(?<![\p{L}\p{N}_])(_{1,3})(?=[^\s_])(.*?[^\s_])\3(?![\p{L}\p{N}_])/gu;
/** A bullet or a number at the start of a line. */
const ITEM = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+/;
/**
 * A held character, or a character written as a numeric reference, as the Markdown writer does for a space it can't
 * leave bare. One pass does both, so an escaped `&` put back isn't read as the start of a reference.
 */
const RESTORE = /([\ue000-\ue07f])|&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi;

/**
 * A message from the task box as plain text, for the places that show it without formatting: a task's title, the
 * board's panel and search. The box writes Markdown with bold, italic and lists, so this takes out the `**`, `*` and
 * list marks, the `__` and `_` that pasted Markdown keeps, and the backslashes before characters that would otherwise
 * read as marks. A file's chip reads as the file's name, and a skill's as its title. Text without Markdown, such as a job's request, comes back as it is, unless it has `*` or `_` around
 * words.
 */
export function briefPlain(markdown: string): string {
  // A name goes in with its punctuation escaped, so a `*` in it isn't read as a mark below.
  const asItIs = (name: string) => name.replace(/[!-/:-@[-`{-~]/g, "\\$&");
  const named = eachSkill(markdown, ({ title }) => asItIs(title));
  return eachMention(named, (path) => asItIs(mentionName(path)))
    .split("\n")
    .map((line) => {
      let text = line.replace(ITEM, "").replace(ESCAPE, (_, c: string) => String.fromCharCode(HELD + c.charCodeAt(0)));
      // Bold inside italic, or the other way round, needs a second pass.
      for (let pass = 0, before = ""; pass < 3 && before !== text; pass++) {
        before = text;
        text = text.replace(MARKS, (_, _stars, starred: string | undefined, _lines, lined: string) => starred ?? lined);
      }
      return text.replace(
        RESTORE,
        (ref, held: string | undefined, hex: string | undefined, dec: string | undefined) => {
          if (held) return String.fromCharCode(held.charCodeAt(0) - HELD);
          const code = hex ? Number.parseInt(hex, 16) : Number(dec);
          return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : ref;
        },
      );
    })
    .join("\n");
}
