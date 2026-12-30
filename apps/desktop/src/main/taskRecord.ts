import { posix, win32 } from "node:path";
import { briefPlain } from "../shared/briefText";
import { eachMention, mentionName, pointedIn } from "../shared/mention";
import type { Message, Skill, Task } from "../shared/model";
import { skillsNamed } from "../shared/skillChip";
import type { SkillSource } from "../shared/skillFromTask";

/** How much of a conversation the AI reads to write a skill from it, in characters: about 15,000 tokens. */
export const TASK_RECORD_MAX = 60_000;
/** The most of it for the user's own messages, so there's always room for some of what the AI answered. */
const USER_MAX = 45_000;
/** The most of one message, so a pasted report can't push the corrections out. */
const USER_ENTRY_MAX = 8_000;
const AGENT_ENTRY_MAX = 4_000;
/** The most of a message the window shows as the source of a line. */
const SOURCE_MAX = 600;
/** The most skills the AI compares the task with, and the most of each one's description. */
const SKILLS_MAX = 100;
const WHEN_MAX = 300;
const NAMES_MAX = 50;

const fileName = (path: string) => (path.includes("\\") ? win32 : posix).basename(path);

/** A text with its middle left out when it's longer than `max`. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const tail = Math.floor(max / 3);
  const gone = text.length - max;
  // A cut can split an emoji in two, and half of one isn't valid text.
  return `${text.slice(0, max - tail).replace(/[\uD800-\uDBFF]$/, "")}\n[… ${gone} characters left out …]\n${text.slice(-tail).replace(/^[\uDC00-\uDFFF]/, "")}`;
}

/**
 * Someone else's words, with "> " before each line, so nothing written in them can pass for a line of the app's own: a
 * heading of the record, an id, or an instruction.
 */
export const quoted = (text: string): string =>
  text
    .split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/)
    .map((line) => `> ${line}`)
    .join("\n");

/** An answer to a question of the AI's, as one text. */
const given = ({ answer, picked = [] }: { answer: string; picked?: string[] }) =>
  [...picked, answer].filter(Boolean).join("; ");

interface Entry {
  text: string;
  user: boolean;
}

/** A message of the user's, with the files they pointed to by name alone, and the skills by their titles. */
const named = (text: string) => eachMention(skillsNamed(text), mentionName);

/** The parts of one message, each with its heading. A round of questions gives a part for each. */
function entries(m: Message, index: number, nextId: () => string, sources: SkillSource[]): Entry[] {
  if (m.from === "agent")
    return m.text.trim() ? [{ user: false, text: `[The AI]\n${quoted(clip(m.text, AGENT_ENTRY_MAX))}` }] : [];
  const files = (m.attachments ?? []).map(fileName);
  const withFiles = files.length ? `\nFiles sent with it:\n${quoted(files.join("\n"))}` : "";
  // The first message is the request, which every line of a skill comes from in some way, so it has no id.
  if (index === 0)
    return [{ user: true, text: `[The request]\n${quoted(clip(named(m.text), USER_ENTRY_MAX))}${withFiles}` }];
  const source = (text: string, question?: string): string => {
    const id = nextId();
    sources.push({
      id,
      message: index,
      at: m.at,
      text: clip(briefPlain(text), SOURCE_MAX),
      ...(question ? { question } : {}),
    });
    return id;
  };
  if (m.answers)
    return m.answers.flatMap((a, i, { length }) => {
      const answer = given(a);
      // The files come once for the whole round, after its last answer.
      const sent = i === length - 1 ? withFiles : "";
      if (!answer.trim()) return sent ? [{ user: true, text: `[The user]${sent}` }] : [];
      const head = `[${source(answer, a.question)} · The user's answer to a question]`;
      return [
        {
          user: true,
          text: `${head}\nThe AI asked:\n${quoted(clip(a.question, 1000))}\nThe user answered:\n${quoted(clip(answer, USER_ENTRY_MAX))}${sent}`,
        },
      ];
    });
  if (!m.text.trim()) return [];
  return [
    { user: true, text: `[${source(m.text)} · The user]\n${quoted(clip(named(m.text), USER_ENTRY_MAX))}${withFiles}` },
  ];
}

/**
 * Which entries fit. The user's own words go first, because the rules of the skill are in them: the request, then their
 * messages and answers from the newest, as a later correction replaces an earlier one. What's left is for the AI's
 * answers, from the newest too.
 */
function fitting(all: Entry[]): Set<Entry> {
  const [first, ...rest] = all;
  const kept = new Set<Entry>(first ? [first] : []);
  let used = first?.text.length ?? 0;
  for (const [user, max] of [
    [true, USER_MAX],
    [false, TASK_RECORD_MAX],
  ] as const)
    for (const entry of rest.filter((e) => e.user === user).toReversed()) {
      if (used + entry.text.length > max) break;
      kept.add(entry);
      used += entry.text.length;
    }
  return kept;
}

const list = (names: string[]) => quoted(names.slice(0, NAMES_MAX).join("\n"));

/** What the AI reads to write a skill from a task, and what the app checks its answer against. */
export interface TaskRecord {
  /** The conversation, the files by name and what the AI decided by itself. */
  text: string;
  sources: SkillSource[];
  /** The names of the files the user gave, and the ones it made or used. */
  fileNames: string[];
}

/**
 * A copy of a task's conversation for the AI that writes a skill from it (#165). The task isn't touched. File contents
 * and the steps taken aren't in it, and files are there by name alone, without the folders they're in.
 */
export function taskRecord(task: Task): TaskRecord {
  const sources: SkillSource[] = [];
  let n = 0;
  const all = task.messages.flatMap((m, i) => entries(m, i, () => `m${++n}`, sources));
  const kept = fitting(all);
  const lines: string[] = [];
  let out = 0;
  const gap = () => {
    if (out) lines.push(`[… ${out} ${out === 1 ? "message" : "messages"} left out here …]`);
    out = 0;
  };
  for (const entry of all) {
    if (!kept.has(entry)) {
      out++;
      continue;
    }
    gap();
    lines.push(entry.text);
  }
  gap();
  const later = new Set(task.messages.slice(1).flatMap((m) => m.attachments ?? []));
  const unique = (paths: string[]) => [...new Set(paths.map(fileName))];
  const sent = unique(task.attachments.filter((path) => !later.has(path)));
  const made = unique(task.files.filter((f) => f.role === "made" && f.kind !== "delete").map((f) => f.path));
  const decided = (task.review?.decided ?? []).map((d) => clip([d.text, d.detail].filter(Boolean).join(": "), 400));
  if (sent.length) lines.push(`Files the user gave with the request:\n${list(sent)}`);
  if (made.length) lines.push(`Files the task made or changed:\n${list(made)}`);
  if (decided.length) lines.push(`What the AI says it decided by itself:\n${quoted(decided.slice(0, 20).join("\n"))}`);
  const shown = new Set([...kept].map((e) => /^\[(m\d+) /.exec(e.text)?.[1]));
  return {
    text: lines.join("\n\n"),
    // A message the AI didn't get to read can't be where a line comes from.
    sources: sources.filter((s) => shown.has(s.id)),
    fileNames: unique([
      ...task.attachments,
      ...later,
      ...pointedIn(task.messages, task.workdir),
      ...task.files.map((f) => f.path),
    ]),
  };
}

/** The user's skills the AI can call similar, each with the id it's given in the prompt. */
export function skillList(skills: Skill[], used: string[]): { text: string; ids: Map<string, string> } {
  const own = skills
    .filter((s) => !s.builtIn)
    // The ones the task followed first: they're the likeliest, if the list has to be cut.
    .sort((a, b) => Number(used.includes(b.id)) - Number(used.includes(a.id)))
    .slice(0, SKILLS_MAX);
  const ids = new Map(own.map((s, i) => [`s${i + 1}`, s.id]));
  const line = (s: string) => s.replace(/\s+/g, " ").trim();
  const text = own
    .map((s, i) => {
      const followed = used.includes(s.id) ? " · the task followed it" : "";
      return `[s${i + 1}${followed}]\n${quoted(`${line(s.title)}: ${line(s.description).slice(0, WHEN_MAX)}`)}`;
    })
    .join("\n");
  return { text, ids };
}
