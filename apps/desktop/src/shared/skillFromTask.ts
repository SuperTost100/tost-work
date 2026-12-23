/**
 * A skill written from a finished task (#165), and the rules of one added to a similar skill the user already has: what
 * the AI answers with, and how the app reads it. The AI only proposes. The marks, the list of what was left out and the
 * new lines of an updated skill are all checked here against what the task really holds.
 */

import { type Block, blocksOf, type DraftMark, ITEM, lineKey, marksAt, placedMarks } from "./draftMarks";
import { type AgentProvider, busyStatus, type SkillDraft, type Task } from "./model";
import { type SkillWritten, skillWritten } from "./skillAi";

/**
 * Whether a skill can be made from a task: finished, checked, stopped or failed, as long as the AI answered or the user
 * wrote again, since the request alone teaches nothing about how to do the work. A task with no correction gives a
 * draft without marks. While it works it's "busy", and a task saved for later has none.
 */
export function skillFrom(task: Pick<Task, "status" | "messages">): "ready" | "busy" | "none" {
  if (task.status === "draft") return "none";
  if (busyStatus(task.status)) return "busy";
  return task.messages.length > 1 ? "ready" : "none";
}

/** The longest answer to "What should the skill keep from this task?". */
export const KEEP_MAX = 1000;

/** A message of the user's that a line of the draft can come from. */
export interface SkillSource {
  /** What the AI calls it, such as "m3". */
  id: string;
  /** Its place in the task's messages. */
  message: number;
  at: string;
  /** The question it answers, when it's an answer to the AI. */
  question?: string;
  text: string;
}

/** Something the draft leaves out, such as "the client's name", with the words of the task it stands for. */
export interface LeftOut {
  what: string;
  values: string[];
}

/** A finished draft from a task, with the AI that wrote it. */
export interface SkillFromTask extends SkillWritten {
  provider: AgentProvider;
  marks: DraftMark[];
  /** The messages the marks come from. */
  sources: SkillSource[];
  /** What isn't in the draft, checked. */
  leftOut: string[];
  /** Words that belong to that one job and are still in the draft, for the user to look at. */
  stillIn: string[];
  /** The id of a skill the user already has for the same kind of work. */
  similar: string | null;
  /** The files the user gave the task that are still there, by path, for a trial. */
  files: string[];
}

/** The draft of an updated skill, whose own lines are as they were. */
export interface SkillUpdate {
  provider: AgentProvider;
  steps: string;
  marks: DraftMark[];
  /** Lines the skill had that say something else than a new one. */
  against: string[];
}

/** What the window sends to have a draft's new rules added to a skill: both as they are on screen. */
export interface SkillUpdateInput {
  taskId: string;
  skill: SkillDraft;
  /** Its steps have the ids of the messages at the end of the marked lines (withMarkers). */
  draft: SkillDraft;
  /** The ids a line can have. */
  ids: string[];
}

const strings = { type: "array", items: { type: "string" } } as const;

export const FROM_TASK_SCHEMA = {
  name: "skill_from_task",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["name", "when", "steps", "similar", "leftOut", "decided"],
    properties: {
      name: { type: "string" },
      when: { type: "string" },
      steps: { type: "string" },
      similar: { type: "string" },
      leftOut: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["what", "values"],
          properties: { what: { type: "string" }, values: strings },
        },
      },
      decided: strings,
    },
  },
} as const;

export const UPDATE_SCHEMA = {
  name: "skill_update",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["additions", "against"],
    properties: {
      additions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["after", "text", "message"],
          properties: { after: { type: "string" }, text: { type: "string" }, message: { type: "string" } },
        },
      },
      against: strings,
    },
  },
} as const;

/** Where a line comes from, as the AI writes it at the line's end: `[[m3]]`. */
const MARKER = /[ \t]*\\?\[\\?\[\s*((?:m\d+)(?:\s*[,;]\s*m\d+)*)\s*\\?\]\\?\]/gi;

/** A text without the AI's `[[m3]]`, for a field shown while it's being written. */
export const withoutMarkers = (text: string): string => text.replace(MARKER, "");

/** The steps with `[[m3]]` at the end of each marked line, as the AI writes and reads them. */
export function withMarkers(steps: string, marks: DraftMark[]): string {
  const lines = steps.split("\n");
  const blocks = blocksOf(steps);
  const keys = blocks.map((b) => b.key);
  for (const [i, { source }] of placedMarks(keys, marks)) {
    const last = (blocks[i]?.end ?? 0) - 1;
    if (source && last >= 0) lines[last] = `${lines[last]} [[${source}]]`;
  }
  return lines.join("\n");
}

/**
 * The steps without the AI's markers, and the marks they stand for. A marker with an id no message has gives none, and
 * neither does one on a heading, which says nothing of its own.
 */
export function takeMarks(raw: string, ids: Set<string>): { steps: string; marks: DraftMark[] } {
  // A marker that slipped onto a line of its own belongs to the line before.
  const joined = raw.replace(/\s*\n\s*(?=\\?\[\\?\[\s*m\d)/gi, " ");
  const lines = joined.split("\n");
  const found = new Map<number, string>();
  const clean = lines.map((line, i) => {
    for (const [, list = ""] of line.matchAll(MARKER))
      for (const id of list.toLowerCase().split(/\s*[,;]\s*/)) if (ids.has(id)) found.set(i, id);
    return withoutMarkers(line);
  });
  const steps = clean.join("\n");
  const blocks = blocksOf(steps);
  const at = new Map<number, string>();
  for (const [line, id] of found) {
    const i = blocks.findIndex((b) => b.start <= line && line < b.end);
    const kind = blocks[i]?.kind;
    if (kind && kind !== "heading") at.set(i, id);
  }
  return {
    steps,
    marks: marksAt(
      blocks.map((b) => b.key),
      at,
    ),
  };
}

/** Read as the eye does, so bold or a code mark inside a name doesn't hide it. */
const plain = (s: string) =>
  s
    .normalize("NFC")
    .replace(/[’‘]/g, "'")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` has these words, as whole words: "Alpi" isn't in "Alpine". */
export function holds(text: string, words: string): boolean {
  const looked = plain(words).trim();
  return looked !== "" && new RegExp(`(?<![\\p{L}\\p{N}])${escaped(looked)}(?![\\p{L}\\p{N}])`, "u").test(plain(text));
}

const MONEY = /[€$£¥]|\b(?:eur|euro|usd|gbp|chf)\b/i;
/** Too short to tell from an ordinary word or number, such as "30" or "Re". An amount of money says what it is. */
const telling = (value: string) => {
  if (MONEY.test(value) && /\d/.test(value)) return true;
  const bare = value.replace(/[^\p{L}\p{N}]/gu, "");
  return bare.length >= (/^\d+$/.test(bare) ? 4 : 3);
};

/** An email address or an IBAN, which only ever belongs to somebody. */
const PERSONAL =
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+|\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/gu;

/**
 * What the draft's list of what it left out comes down to. An entry counts only if the task has its words, since what
 * was never there can't be left out. Words the user asked to keep aren't a slip. `slips` are those that are still in
 * the draft, with the task's file names and any address or IBAN of the task's.
 */
export function checkLeftOut(
  draft: { title: string; description: string; steps: string },
  leftOut: LeftOut[],
  /** Everything of the task the AI was given. */
  task: string,
  fileNames: string[],
  /** What the user asked the skill to keep. */
  keep: string,
): { leftOut: string[]; slips: string[] } {
  const text = `${draft.title}\n${draft.description}\n${draft.steps}`;
  const slips = new Set<string>();
  const slipped = (value: string) => {
    if (!telling(value) || !holds(text, value)) return false;
    if (!holds(keep, value)) slips.add(value);
    return true;
  };
  const out = leftOut.filter(({ values }) => {
    const real = values.filter((v) => holds(task, v));
    return real.length > 0 && real.filter(slipped).length === 0;
  });
  for (const name of fileNames) slipped(name);
  for (const [value] of text.matchAll(PERSONAL)) if (holds(task, value)) slipped(value);
  return { leftOut: [...new Set(out.map((o) => o.what))], slips: [...slips] };
}

const phrase = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.;]+$/, "");

/** The AI's whole answer, or null when it isn't one. `similar` is still the id the AI was given for the skill. */
export function readFromTask(
  value: unknown,
  ids: Set<string>,
): (SkillWritten & { marks: DraftMark[]; leftOut: LeftOut[]; similar: string }) | null {
  const written = skillWritten(value);
  if (!written) return null;
  const v = value as Record<string, unknown>;
  const { steps, marks } = takeMarks(written.steps, ids);
  const entries = Array.isArray(v.leftOut) ? (v.leftOut as unknown[]) : [];
  const leftOut = entries.flatMap((entry) => {
    const { what, values } = (typeof entry === "object" && entry !== null ? entry : {}) as Partial<LeftOut>;
    if (typeof what !== "string" || !phrase(what) || !Array.isArray(values)) return [];
    return [{ what: phrase(what), values: values.filter((x) => typeof x === "string" && x.trim() !== "") }];
  });
  if (!steps.trim()) return null;
  return {
    ...written,
    title: withoutMarkers(written.title),
    description: withoutMarkers(written.description),
    steps,
    marks,
    leftOut: leftOut.slice(0, 12),
    similar: typeof v.similar === "string" ? v.similar.trim() : "",
  };
}

/** A line the AI adds to a skill: after which one, its text, and the message it comes from. */
export interface Addition {
  after: string;
  text: string;
  message: string;
}

/** A skill's steps with an id before each line, for the AI to point at: `L3 | - Write the total`. */
export function numberedSteps(steps: string): string {
  const starts = new Map(blocksOf(steps).map((b, i) => [b.start, `L${i + 1}`]));
  return steps
    .split("\n")
    .map((line, i) => `${(starts.get(i) ?? "").padEnd(4)}| ${line}`)
    .join("\n");
}

/** The AI's answer for an update, or null when it isn't one. */
export function readUpdate(value: unknown): { additions: Addition[]; against: string[] } | null {
  if (typeof value !== "object" || value === null) return null;
  const { additions, against } = value as Record<string, unknown>;
  if (!Array.isArray(additions)) return null;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return {
    additions: additions
      .map((a: unknown) => {
        const v = (typeof a === "object" && a !== null ? a : {}) as Record<string, unknown>;
        return { after: text(v.after), text: withoutMarkers(text(v.text)), message: text(v.message).toLowerCase() };
      })
      .filter((a) => a.text)
      .slice(0, 30),
    against: Array.isArray(against) ? against.map(text).filter(Boolean) : [],
  };
}

/** A line's words and its numbers as written, so "1.0%" isn't taken for "10%". */
const saysKey = (text: string) => `${lineKey(text)} ${(text.match(/\d+(?:[.,:/]\d+)*/g) ?? []).join(" ")}`;

const indentOf = (line: string) => /^\s*/.exec(line)?.[0].length ?? 0;

/**
 * The skill's steps with the new lines in them. The app places them, so every line that was there stays word for word:
 * the most that changes is the number of the items after a new one in a numbered list. A new line takes the shape of
 * its neighbour, a bullet in a bullet list and the next number in a numbered one. Each new line is marked, also one that
 * comes from no message. A line the skill already has isn't added again.
 */
export function addLines(
  steps: string,
  additions: Addition[],
  ids: Set<string>,
): { steps: string; marks: DraftMark[] } {
  const lines = steps.trimEnd().split("\n");
  const blocks = blocksOf(lines.join("\n"));
  const have = new Set(blocks.map((b) => saysKey(lines.slice(b.start, b.end).join(" ").replace(ITEM, ""))));
  /** For each block, the lines to put after it. */
  const after = new Map<number, Addition[]>();
  for (const add of additions) {
    const text = add.text.replace(/\s*\n\s*/g, " ");
    const words = text.replace(ITEM, "");
    const key = saysKey(words);
    if (!lineKey(words) || have.has(key)) continue;
    have.add(key);
    // A line the AI points at nowhere goes at the end.
    const id = Number(/^L(\d+)$/i.exec(add.after)?.[1] ?? Number.NaN) - 1;
    const block = blocks[id] ? id : blocks.length - 1;
    after.set(block, [...(after.get(block) ?? []), { ...add, text }]);
  }
  /** What goes before each line of the text. */
  const before = new Map<number, Added[]>();
  // The innermost item first, where an item and one under it end on the same line.
  for (const [i, adds] of [...after].sort(([a], [b]) => b - a)) {
    const { at, added } = shaped(lines, blocks, blocks[i], adds, ids);
    before.set(at, [...(before.get(at) ?? []), ...added]);
  }
  const out: Added[] = [];
  for (let i = 0; i <= lines.length; i++) {
    out.push(...(before.get(i) ?? []));
    const line = lines[i];
    if (line !== undefined) out.push({ line });
  }
  const text = renumbered(out);
  const placed = blocksOf(text);
  return {
    steps: text,
    marks: marksAt(
      placed.map((b) => b.key),
      placed.flatMap((b, i): [number, string | null][] => {
        const source = out[b.start]?.source;
        return b.kind !== "heading" && source !== undefined ? [[i, source]] : [];
      }),
    ),
  };
}

/** A line of the new text. `source` is set on a new one: the message it comes from, or null for none. */
interface Added {
  line: string;
  source?: string | null;
}

/** The line after a block and what hangs from it: an item goes with the items and the text indented under it. */
function endOf(blocks: Block[], block: Block, lines: string[]): number {
  let end = block.end;
  if (block.kind !== "item") return end;
  const indent = indentOf(lines[block.start] ?? "");
  for (const next of blocks.slice(blocks.indexOf(block) + 1)) {
    if (indentOf(lines[next.start] ?? "") <= indent) break;
    end = next.end;
  }
  return end;
}

/** The new lines that go after a block, in the shape of the list they join, and the line they go before. */
function shaped(
  lines: string[],
  blocks: Block[],
  block: Block | undefined,
  adds: Addition[],
  ids: Set<string>,
): { at: number; added: Added[] } {
  const item = (i: number) => ITEM.exec(lines[i] ?? "");
  const end = block ? endOf(blocks, block, lines) : 0;
  let next = end;
  while (next < lines.length && !(lines[next] ?? "").trim()) next++;
  const own = block?.kind === "item" ? item(block.start) : null;
  // After a heading or a paragraph, the new line starts the list that's there.
  const starts = own ? null : item(next);
  let shape = { indent: (own ?? starts)?.[1] ?? "", mark: (own ?? starts)?.[2] ?? "-" };
  const numbers = (mark = "") => /\d/.test(mark);
  const after = item(next);
  // A bullet after a numbered item is another list.
  const nextIsSibling = after?.[1]?.length === shape.indent.length && numbers(after[2]) === numbers(shape.mark);
  // A list with a blank line between its items keeps them.
  const loose = own !== null && next > end && nextIsSibling;
  const at = starts ? next : end;
  const added: Added[] = [];
  let inList = own !== null || at === 0 || !(lines[at - 1] ?? "").trim();
  for (const add of adds) {
    const heading = /^#{1,6}\s+\S/.test(add.text);
    if (heading || !inList || loose) added.push({ line: "" });
    const source = ids.has(add.message) ? add.message : null;
    if (heading) {
      added.push({ line: add.text, source });
      shape = { indent: "", mark: "-" };
      inList = false;
    } else {
      added.push({ line: `${shape.indent}${shape.mark} ${add.text.replace(ITEM, "")}`, source });
      inList = true;
    }
  }
  // Text that follows starts apart, or it would read as part of the last new line.
  if (lines[at]?.trim() && !item(at)) added.push({ line: "" });
  return { at, added };
}

/** The items of a numbered list that has a new one, numbered again from it on. A list of only "1." stays so. */
function renumbered(added: Added[]): string {
  const out = added.map((a) => a.line);
  const isNew = (i: number) => added[i]?.source !== undefined;
  const number = (line: string | undefined) => /^(\s*)(\d{1,9})[.)](?=\s)/.exec(line ?? "");
  for (const start of added.keys()) {
    const own = isNew(start) ? number(out[start]) : null;
    if (!own) continue;
    const indent = own[1]?.length ?? 0;
    const siblings: number[] = [];
    for (let i = start; i < out.length; i++) {
      const line = out[i] ?? "";
      if (!line.trim() || indentOf(line) > indent) continue;
      if (!number(line) || indentOf(line) < indent) break;
      siblings.push(i);
    }
    let previous: number | null = null;
    for (let i = start - 1; i >= 0 && previous === null; i--) {
      const line = out[i] ?? "";
      if (!line.trim() || indentOf(line) > indent) continue;
      const n = number(line);
      if (!n || indentOf(line) < indent) break;
      previous = Number(n[2]);
    }
    const following = siblings.find((i) => !isNew(i));
    const old = following === undefined ? null : Number(number(out[following])?.[2]);
    if (previous !== null && previous === old) continue;
    let n = previous === null ? (old ?? 1) : previous + 1;
    for (const i of siblings) out[i] = (out[i] ?? "").replace(/^(\s*)\d{1,9}/, `$1${n++}`);
  }
  return out.join("\n");
}

/** How many lines of the text are marked now, and by what, for the note over the draft. */
export function markedLines(keys: string[], marks: DraftMark[], sources: SkillSource[]) {
  const shown = [...placedMarks(keys, marks).values()];
  const from = shown.map((mark) => sources.find((s) => s.id === mark.source));
  return {
    count: shown.length,
    messages: from.some((s) => s && s.question === undefined),
    answers: from.some((s) => s?.question !== undefined),
  };
}
