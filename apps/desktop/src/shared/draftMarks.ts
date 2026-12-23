/**
 * The marks on the lines of a skill's draft that come from the user's messages (#165). A mark is kept beside the draft,
 * never in its text, so it can't reach the SKILL.md. It finds its line by the line's words, which read the same in the
 * Markdown and in the formatted editor.
 */

/** A marked line: its words, which of the lines with those same words it is, and the message it comes from. */
export interface DraftMark {
  key: string;
  /** 0 for the first line with these words. */
  n: number;
  /** The id of the message, or null for a new line of an updated skill that comes from no message. */
  source: string | null;
}

/** A heading, a paragraph, an item of a list or a code block: the lines from `start` up to `end`, not included. */
export interface Block {
  start: number;
  end: number;
  key: string;
  kind: "heading" | "item" | "text" | "code";
}

const HEADING = /^ {0,3}#{1,6}(?:\s|$)/;
export const ITEM = /^(\s*)([-+*]|\d{1,9}[.)])(\s+|$)/;
const FENCE = /^\s*(`{3,}|~{3,})/;
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;

/** The words of a line without its formatting, so it reads the same as Markdown and formatted. */
export const lineKey = (text: string): string =>
  text
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_, hex?: string, dec?: string) => {
      const code = hex ? Number.parseInt(hex, 16) : Number(dec);
      return code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    })
    // The named ones that stand for a sign, which counts for nothing here.
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp);/g, " ")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** The blocks of a Markdown text, in order. Blank lines and rules between them belong to none. */
export function blocksOf(markdown: string): Block[] {
  const lines = markdown.split("\n");
  const blocks: Block[] = [];
  let open: Block | null = null;
  const text = (block: Block) => {
    const first = lines[block.start] ?? "";
    const head =
      block.kind === "item" ? first.replace(ITEM, "") : block.kind === "heading" ? first.replace(/^\s*#+/, "") : first;
    return [head, ...lines.slice(block.start + 1, block.end)].join(" ");
  };
  const close = () => {
    if (open) blocks.push({ ...open, key: lineKey(text(open)) });
    open = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const fence = FENCE.exec(line)?.[1];
    if (fence) {
      close();
      let end = i + 1;
      while (end < lines.length && !(lines[end] ?? "").trim().startsWith(fence)) end++;
      open = { start: i, end: Math.min(end + 1, lines.length), key: "", kind: "code" };
      close();
      i = end;
    } else if (!line.trim() || RULE.test(line)) {
      close();
    } else if (HEADING.test(line)) {
      close();
      open = { start: i, end: i + 1, key: "", kind: "heading" };
      close();
    } else if (ITEM.test(line)) {
      close();
      open = { start: i, end: i + 1, key: "", kind: "item" };
    } else if (open) {
      (open as Block).end = i + 1;
    } else {
      open = { start: i, end: i + 1, key: "", kind: "text" };
    }
  }
  close();
  return blocks;
}

export const keysOf = (markdown: string): string[] => blocksOf(markdown).map((b) => b.key);

/** The place of each mark among the lines, by its index in `keys`. A mark whose line isn't there has none. */
export function placedMarks(keys: string[], marks: DraftMark[]): Map<number, DraftMark> {
  const placed = new Map<number, DraftMark>();
  for (const mark of marks) {
    let seen = 0;
    const at = keys.findIndex((key) => key === mark.key && seen++ === mark.n);
    if (at >= 0) placed.set(at, mark);
  }
  return placed;
}

/** The marks for lines known by their index. */
export const marksAt = (keys: string[], at: Iterable<[number, string | null]>): DraftMark[] =>
  [...at].flatMap(([i, source]) => {
    const key = keys[i];
    return key ? [{ key, n: keys.slice(0, i).filter((k) => k === key).length, source }] : [];
  });

/** Whether a line is still the one it was, after a change to it: at least half of the shorter one is left as it was. */
function sameLine(before: string, after: string): boolean {
  const short = Math.min(before.length, after.length);
  if (!short) return false;
  let head = 0;
  while (head < short && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < short - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  return head + tail >= short / 2;
}

/**
 * The marks after an edit, given the words of every line before and after it. A mark follows its line when the line
 * moves or its words change. When the line goes, or gives way to another text, the mark keeps the words it had: it
 * shows nowhere, and comes back if the line does, as with Undo or a cut and paste.
 */
export function moveMarks(before: string[], after: string[], marks: DraftMark[]): DraftMark[] {
  if (!marks.length) return marks;
  const placed = placedMarks(before, marks);
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before.at(-1 - tail) === after.at(-1 - tail))
    tail++;
  const moved = new Map<number, string | null>();
  const lost: DraftMark[] = marks.filter((mark) => ![...placed.values()].includes(mark));
  /** The changed lines, which a mark can move to only once. */
  const free = new Set(after.map((_, i) => i).slice(head, after.length - tail));
  const changed: [number, DraftMark][] = [];
  for (const [i, mark] of placed) {
    if (i < head) moved.set(i, mark.source);
    else if (i >= before.length - tail) moved.set(i + after.length - before.length, mark.source);
    else changed.push([i, mark]);
  }
  const take = (mark: DraftMark, at: number | undefined): boolean => {
    if (at === undefined) return false;
    free.delete(at);
    moved.set(at, mark.source);
    return true;
  };
  // A line that only moved is found by its words first, so no other mark takes its place.
  const edited = changed.filter(
    ([, mark]) =>
      !take(
        mark,
        [...free].find((j) => after[j] === mark.key),
      ),
  );
  for (const [i, mark] of edited) {
    const near = [...free].sort((a, b) => Math.abs(a - i) - Math.abs(b - i));
    if (
      !take(
        mark,
        near.find((j) => sameLine(mark.key, after[j] ?? "")),
      )
    )
      lost.push(mark);
  }
  // A line put back takes its mark again, unless the line there has one.
  const next = marksAt(after, moved);
  return [...next, ...lost.filter((l) => !next.some((m) => m.key === l.key && m.n === l.n))];
}
