import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { join } from "node:path";
import source from "../../../resources/instructions.md?raw";
import { trashName } from "../../shared/i18n";
import type { Job, Project, Skill, Task } from "../../shared/model";
import type { TaskLog } from "../debugLog";
import { inside } from "../files";

const LANGUAGE_NAMES = { en: "English", it: "Italian" } as const;

/**
 * Follows the profile, which is often in another language than the request. Without it 5 of 8 short requests in English
 * got an answer in Italian from an Italian profile, and the general rule on the language didn't change that.
 */
const PROFILE_LANGUAGE =
  "These lines tell you who the user is. Unless they ask for a language in so many words, they say nothing about which one to write in. Look at the words of the request instead: when it's in English, every message you write to them is in English, also when these lines are in Italian, and the other way round.";

/** The parts of resources/instructions.md, by heading, in the order the file has them. */
export const PARTS = [
  "Every task",
  "Questions about Tost Work",
  "In a project",
  "In a quick edit",
  "Moved into a project",
  "Rules",
  "Fewer questions",
  "Files the user changed",
  "Files from a finished request",
  "Office files",
  "Office files on Windows",
  "The user's skills",
  "The skill the user chose",
  "The skills the user chose",
  "A skill's trial",
  "A job's run",
  "The folder's instructions",
] as const;
type Part = (typeof PARTS)[number];

/** Splits the file into its parts, leaving out the note at the top. Throws when a part is missing or unknown. */
export function readParts(text: string): Record<Part, string> {
  const body = text.replace(/^\s*<!--[\s\S]*?-->/, "");
  const parts: Partial<Record<string, string>> = {};
  for (const chunk of body.split(/^# /m).slice(1)) {
    const [heading = "", ...rest] = chunk.split("\n");
    parts[heading.trim()] = rest.join("\n").trim();
  }
  const found = Object.keys(parts);
  const unknown = found.filter((h) => !(PARTS as readonly string[]).includes(h));
  const missing = PARTS.filter((p) => !found.includes(p));
  if (unknown.length || missing.length)
    throw new Error(
      `instructions.md: unknown parts ${unknown.join(", ") || "none"}, missing ${missing.join(", ") || "none"}`,
    );
  return parts as Record<Part, string>;
}

/**
 * Fills a part's {{values}}. A line whose value is empty is left out, so an optional sentence goes with its value.
 * A name the part doesn't get throws, so a typo in the file shows in the tests rather than reaching the AI.
 */
export function fill(text: string, values: Record<string, string>): string {
  return text
    .split("\n")
    .filter((line) =>
      [...line.matchAll(/\{\{(\w+)\}\}/g)].every(([, name = ""]) => {
        if (!(name in values)) throw new Error(`instructions.md: no value for {{${name}}}`);
        return values[name]?.trim() !== "";
      }),
    )
    .map((line) => line.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name] ?? ""))
    .join("\n");
}

const PART = readParts(source);

/**
 * What a follow-up adds when "Ask fewer questions" changed since the conversation's last run. The instructions change
 * with the switch too, but a resumed conversation still has the earlier ones, and the AI may go on with those.
 */
export function fewerQuestionsNote(on: boolean): string {
  return on
    ? `Note from Tost Work: from this message on, this applies.\n${fill(PART["Fewer questions"], {})}`
    : 'Note from Tost Work: the user turned off "Ask fewer questions". From this message on, ask them as rule 4 says when real choices are open.';
}

/**
 * What a follow-up adds when its conversation began before Tost Work had a guide for the AI (#222), or in a run that
 * couldn't give it: a resumed conversation keeps the instructions it began with.
 */
export const guideNote = (index: string): string =>
  `Note from Tost Work: from this message on, this applies. Don't mention this note to the user.\n${fill(PART["Questions about Tost Work"], { guide: index })}`;

/** The built-in guides the Office part names, by folder name. */
export const GUIDES = ["word", "excel", "powerpoint", "pdf", "email"] as const;

/** The instruction files a project's folder can have for AI tools, in the order they're passed on. */
export const FOLDER_FILES = ["CLAUDE.md", "AGENTS.md"] as const;
/** The most of each file that's passed on: 32 KiB, Codex's own default for its project file. */
export const FOLDER_FILE_MAX = 32 * 1024;

/** The most of a chosen skill's text that comes with the instructions: 32 KiB, as for the folder's files. */
const SKILL_TEXT_MAX = 32 * 1024;
/** The most of all the chosen skills' texts together: 64 KiB, about 16,000 tokens, since any number can be chosen. */
const SKILLS_TEXT_MAX = 2 * SKILL_TEXT_MAX;

/** What the AI is told of a skill the user chose. */
type ChosenSkill = Pick<Skill, "title" | "folder"> & Partial<Pick<Skill, "steps">>;

/** One of the folder's instruction files, as it's passed on. `cut` when only its first FOLDER_FILE_MAX bytes are. */
export interface FolderFile {
  name: string;
  text: string;
  cut: boolean;
}

/**
 * A file's first `max` bytes as text, or null when there's no regular file there. Other errors are thrown. A link is
 * followed only to a file inside `folder`: one that leads out of it throws, so a folder that came from someone else
 * can't make Tost Work send a file from elsewhere on the computer to the AI. A link that leads nowhere counts as no
 * file.
 */
async function readStart(folder: string, path: string, max: number): Promise<{ text: string; cut: boolean } | null> {
  let file: Awaited<ReturnType<typeof open>>;
  try {
    const [root, real] = await Promise.all([realpath(folder), realpath(path)]);
    if (!inside(root, real)) throw new Error("It links to a file outside the project's folder");
    // Opened without waiting: a named pipe in place of the file would hold the run until something wrote to it. It's
    // turned down by the check below, as anything that isn't a regular file is.
    file = await open(real, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw err;
  }
  try {
    if (!(await file.stat()).isFile()) return null;
    const buffer = Buffer.alloc(max + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    const cut = size > max;
    let end = Math.min(size, max);
    // A cut in the middle of a character goes back to where that character starts.
    if (cut) while (end > 0 && ((buffer[end] ?? 0) & 0xc0) === 0x80) end--;
    return { text: buffer.subarray(0, end).toString("utf8"), cut };
  } finally {
    await file.close();
  }
}

/** Whether a file's whole content is an import of another file (`@AGENTS.md`), which then says nothing of its own. */
function onlyPointsTo(text: string, other: string): boolean {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    lines.length > 0 && lines.every((line) => line.replace(/^@(\.[\\/])?/, "").toLowerCase() === other.toLowerCase())
  );
}

/**
 * The CLAUDE.md and AGENTS.md in a project's folder, which people who use Claude Code or Codex there keep for them.
 * Only the folder itself is read, not the folders above or inside it, and a link is followed only to a file inside it. A file that's empty, says the same as the one
 * before it, or only imports the other one (a CLAUDE.md holding `@AGENTS.md`) is left out. Each is passed on up to
 * FOLDER_FILE_MAX bytes. A file that can't be read is left out and written to the task's log, and the task still runs.
 * `whole` is false when the disk gave an error for one, so what's here may not be all there is. A link that leads out of
 * the folder isn't one of those: it's never read, so nothing is missing.
 * shortcut: Claude Code also follows the imports (`@docs/style.md`) inside a CLAUDE.md; they're passed on as written,
 * not followed. Follow them if people rely on it.
 */
export async function folderInstructions(
  folder: string,
  log: TaskLog,
): Promise<{ files: FolderFile[]; whole: boolean }> {
  const read: FolderFile[] = [];
  let whole = true;
  for (const name of FOLDER_FILES) {
    const path = join(folder, name);
    const start = await readStart(folder, path, FOLDER_FILE_MAX).catch((err: unknown) => {
      log.write({ type: "instructions.unreadable", path, error: err instanceof Error ? err.message : String(err) });
      if ((err as NodeJS.ErrnoException).code) whole = false;
      return null;
    });
    if (start?.text.trim()) read.push({ name, ...start });
  }
  const same = (a: string, b: string) => a.replace(/\r\n/g, "\n").trim() === b.replace(/\r\n/g, "\n").trim();
  const kept = read.filter(
    (file, i) =>
      !FOLDER_FILES.some((other) => other !== file.name && onlyPointsTo(file.text, other)) &&
      !read.slice(0, i).some((earlier) => same(earlier.text, file.text)),
  );
  if (read.length)
    log.write({
      type: "instructions.folder",
      files: read.map((f) => ({ name: f.name, cut: f.cut, passed: kept.includes(f) })),
    });
  return { files: kept, whole };
}

/** The folder's instruction files as the AI gets them, under the words from instructions.md. */
function folderPart(files: FolderFile[]): string {
  return [
    fill(PART["The folder's instructions"], {}),
    ...files.map((f) =>
      [
        `<file name="${f.name}">`,
        f.text.trim(),
        "</file>",
        ...(f.cut
          ? [
              `${f.name} is longer than ${FOLDER_FILE_MAX / 1024} KB, so only its first ${FOLDER_FILE_MAX / 1024} KB are above.`,
            ]
          : []),
      ].join("\n"),
    ),
  ].join("\n\n");
}

/** The user's own instructions for the project: the folder's files, then the ones written in Tost Work. */
export const projectPart = (project: Pick<Project, "instructions"> | null, folderFiles: FolderFile[]): string =>
  [
    ...(folderFiles.length ? [folderPart(folderFiles)] : []),
    ...(project?.instructions.trim() ? [`The project's instructions:\n${project.instructions.trim()}`] : []),
  ].join("\n\n");

/**
 * What a follow-up adds when the project's own instructions changed since the conversation was told them, because a
 * resumed conversation keeps the ones it began with. `part` is what projectPart gives now.
 */
export const projectNote = (part: string): string =>
  part
    ? `Note from Tost Work: the user changed the project's instructions. From this message on these apply, in place of the earlier ones.\n${part}`
    : "Note from Tost Work: the user removed the project's instructions. From this message on the earlier ones no longer apply.";

/**
 * The skills the user chose, in their order, each with its text, because an AI told only to read the file sometimes
 * doesn't, the fast models above all. One with no text, with more than SKILL_TEXT_MAX of it, or that no longer fits in
 * SKILLS_TEXT_MAX beside the ones before it, is left for the AI to read.
 */
function chosenPart(skills: ChosenSkill[]): string {
  let left = SKILLS_TEXT_MAX;
  const told = skills.map(({ title, folder, steps = "" }) => {
    const file = join(folder, "SKILL.md");
    const text = steps.trim();
    const size = Buffer.byteLength(text);
    if (!text || size > Math.min(SKILL_TEXT_MAX, left))
      return { title, read: `Read ${file} before you go on`, text: "" };
    left -= size;
    const read = `Its text is below, as it is in ${file}, and any other file it names is in the same folder.`;
    return { title, read, text: `\n\n<skill>\n${text}\n</skill>` };
  });
  const [first] = told;
  if (first && told.length === 1) {
    const follow = first.text ? `${first.read} Follow it` : `${first.read} and follow it`;
    return fill(PART["The skill the user chose"], { title: first.title, follow }) + first.text;
  }
  return [
    fill(PART["The skills the user chose"], { titles: told.map(({ title }) => `"${title}"`).join(", ") }),
    ...told.map(({ title, read, text }) => `The skill "${title}": ${text ? read : `${read}.`}${text}`),
  ].join("\n\n");
}

/**
 * What a follow-up adds when the user chose skills its conversation wasn't told of yet, or one it was told of has
 * changed since, because a resumed conversation keeps the instructions it began with.
 */
export const chosenSkillsNote = (skills: ChosenSkill[]): string =>
  `Note from Tost Work: from this message on, this applies too, beside any skill the user chose before. Where you were given the same skill before, it has changed: follow it as it is now. Where it says something different about the same thing as a skill chosen before, follow the one chosen last, and say so in your review.\n${chosenPart(skills)}`;

/** What a follow-up adds when it names a skill the conversation already had, which then counts as the last chosen. */
export const skillsOrderNote = (skills: ChosenSkill[]): string =>
  `Note from Tost Work: from this message on, where two of the user's skills say something different about the same thing, follow the one named last here, and say so in your review: ${skills.map((s) => `"${s.title}" (${s.folder})`).join(", ")}.`;

/**
 * What a follow-up adds when a skill its conversation was told to follow is no longer one of the user's choices, as when
 * its folder is gone. Only the folder's name is left to say which.
 */
export const droppedSkillsNote = (ids: string[]): string =>
  `Note from Tost Work: from this message on you don't have to follow these skills the user had chosen: ${ids.map((id) => `"${id}"`).join(", ")}. Use the skills that fit the work.`;

/**
 * What the first message after a quick edit's move into a project (#156) starts with. A conversation that's resumed
 * keeps the instructions it began with in both CLIs, whatever the run passes, so the project's own come here, with where
 * the files are now. `instructions` is the block a new session of the task would start with.
 */
export function movedNote(moved: NonNullable<Task["moved"]>, project: Project, folder: string, instructions: string) {
  const files = moved.files.map(({ from, to }) => `- ${from} is now ${to}`).join("\n");
  return [
    fill(PART["Moved into a project"], {
      project: project.name,
      folder,
      from: moved.from,
      files: files || "- nothing",
    }),
    `<instructions>\n${instructions}\n</instructions>`,
  ].join("\n\n");
}

/**
 * The block every agent session starts with. It says who the agent works for, where it may work, the rules and the
 * Tost Work tools. The rules are enforced by Tost Work too; the text only explains them. The words are in
 * resources/instructions.md; this picks the parts that apply and fills them in. `platform` picks the words that
 * differ by system: where deleted files go, and on Windows how to pass text to officecli in PowerShell. `saved` are
 * files the task made that the user has saved since its last run: they're the user's again, so changing one asks.
 * `finished` are files the task made for a request it finished in an earlier run, which are the user's now too.
 * `folderFiles` are the project folder's CLAUDE.md and AGENTS.md (folderInstructions), which come after Tost Work's own
 * parts, below its rules, and before the project's instructions. `documents.off` names the guides switched off in the
 * task's project, by folder name, which the AI is told to leave out. The skills marked `chosen` are the ones the user
 * chose for the task, in that order, whose text comes with them and which the AI is told to follow. `fewerQuestions` is the switch in Settings; a trial
 * asks nothing anyway, so it's left out there. `guide` is the list of the app's guide's articles (guide.ts), null when
 * the run has none.
 */
export function instructionsFor(
  task: Task,
  project: Project | null,
  language: "en" | "it",
  documents: { skills: string; off?: string[] } | null = null,
  user: { name: string; work: string; notes: string } = { name: "", work: "", notes: "" },
  skills: (Pick<Skill, "description"> & ChosenSkill & { chosen?: boolean })[] = [],
  job: Pick<Job, "title" | "output"> | null = null,
  platform: string = process.platform,
  saved: string[] = [],
  finished: string[] = [],
  folderFiles: FolderFile[] = [],
  trial = false,
  fewerQuestions = false,
  guide: string | null = null,
): string {
  const parts = [
    fill(PART["Every task"], { language: LANGUAGE_NAMES[language] }),
    ...(guide ? [fill(PART["Questions about Tost Work"], { guide })] : []),
    project
      ? fill(PART["In a project"], { project: project.name, folder: task.workdir })
      : fill(PART["In a quick edit"], { folder: task.workdir }),
    fill(PART.Rules, { trash: trashName(platform) }),
  ];
  if (fewerQuestions && !trial) parts.push(fill(PART["Fewer questions"], {}));
  if (saved.length)
    parts.push(fill(PART["Files the user changed"], { files: saved.map((path) => `- ${path}`).join("\n") }));
  if (finished.length)
    parts.push(fill(PART["Files from a finished request"], { files: finished.map((path) => `- ${path}`).join("\n") }));
  if (documents) {
    const guide = (kind: string) => join(documents.skills, kind, "SKILL.md");
    parts.push(
      fill(PART["Office files"], {
        word: guide("word"),
        excel: guide("excel"),
        powerpoint: guide("powerpoint"),
        pdf: guide("pdf"),
        email: guide("email"),
        off: (documents.off ?? []).map((kind) => guide(kind)).join(", "),
        author: user.name.trim(),
      }),
    );
    if (platform === "win32") parts.push(fill(PART["Office files on Windows"], {}));
  }
  const about = [
    user.name.trim() && `Name: ${user.name.trim()}`,
    user.work.trim() && `What they do: ${user.work.trim()}`,
    user.notes.trim() && `What else to know:\n${user.notes.trim()}`,
  ].filter(Boolean);
  if (about.length)
    parts.push(`About the user, from their profile in Tost Work:\n${about.join("\n")}\n${PROFILE_LANGUAGE}`);
  if (skills.length)
    parts.push(
      [
        fill(PART["The user's skills"], {}),
        ...skills.map(
          (s) => `- ${s.title}: ${s.description.trim() || "(no description)"} (${join(s.folder, "SKILL.md")})`,
        ),
      ].join("\n"),
    );
  const chosen = skills.filter((s) => s.chosen);
  if (chosen.length) parts.push(chosenPart(chosen));
  if (trial) parts.push(fill(PART["A skill's trial"], {}));
  if (job) {
    // The computer's own date, as the user reads it, not UTC's, which is a day off around midnight.
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((n) => String(n).padStart(2, "0"))
      .join("-");
    parts.push(
      fill(PART["A job's run"], {
        job: job.title,
        today,
        output: job.output ? join(task.workdir, job.output) : "",
      }),
    );
  }
  const ofProject = projectPart(project, folderFiles);
  if (ofProject) parts.push(ofProject);
  if (task.attachments.length)
    parts.push(`Files the user attached:\n${task.attachments.map((p) => `- ${p}`).join("\n")}`);
  return parts.join("\n\n");
}
