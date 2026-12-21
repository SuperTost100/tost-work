/** A Markdown backslash escape: a backslash before an ASCII punctuation character. */
const ESCAPE = /\\([!-/:-@[-`{-~])/g;
/** Where escaped characters wait while the marks are taken out, so an escaped `*` is never read as a mark. */
const HELD = 0xe000;
/** A pair of `*` runs around text, as the task box writes bold and italic: not around spaces, as in "5 * 3". */
const STARS = /(\*{1,3})(?=[^\s*])(.*?[^\s*])\1/g;
/** A bullet or a number at the start of a line. */
const ITEM = /^[ \t]*(?:[-+*]|\d{1,9}[.)])[ \t]+/;
/** A character written as a numeric reference, as the Markdown writer does for a space it can't leave bare. */
const REFERENCE = /&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi;

/**
 * A message from the task box as plain text, for the places that show it without formatting: a task's title, the
 * board's panel and search. The box writes Markdown with bold, italic and lists, so this takes out the `**`, `*` and
 * list marks and the backslashes before characters that would otherwise read as marks. Text without Markdown, such as
 * a job's request, comes back as it is, unless it has `*` around words.
 */
export function briefPlain(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) => {
      let text = line.replace(ITEM, "").replace(ESCAPE, (_, c: string) => String.fromCharCode(HELD + c.charCodeAt(0)));
      // Bold inside italic, or the other way round, needs a second pass.
      for (let pass = 0, before = ""; pass < 3 && before !== text; pass++) {
        before = text;
        text = text.replace(STARS, "$2");
      }
      return text
        .replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - HELD))
        .replace(REFERENCE, (ref, hex: string | undefined, dec: string | undefined) => {
          const code = hex ? Number.parseInt(hex, 16) : Number(dec);
          return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : ref;
        });
    })
    .join("\n");
}
