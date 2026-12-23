import { isAbsolute } from "node:path";
import type { NewTaskInput } from "../shared/api";
import { SUGGESTED_SECTIONS } from "../shared/guideAi";
import {
  AIS,
  type AiId,
  type Answer,
  ATTACH_MAX,
  BOARD_GROUPS,
  BOARD_VIEWS,
  type BoardGroup,
  type BoardView,
  BRIEF_MAX,
  LEVELS,
  type Level,
  LOGIN_OPENS,
  type LoginOpens,
  MAX_MANY_OPTIONS,
  NOTES_MAX,
  NOTIFY_KINDS,
  NOTIFY_LEVELS,
  type NotifyKind,
  type NotifyLevel,
  PASTED_MAX_BYTES,
  type Project,
  SECTION_LEVEL,
  type SectionKey,
  type Settings,
  SKILL_VIEWS,
  type SkillView,
  TEXT_SIZES,
  type TextSize,
  THEMES,
  type Theme,
  VERSIONS_DAYS,
  VERSIONS_GB,
} from "../shared/model";
import { isModelPick, type ModelPick } from "../shared/modelChoice";
import { folderThere } from "./engine/listing";
import type { Dropped } from "./files";
import { UserError } from "./userError";

/** Checks for values that come from the interface, because IPC is a trust boundary. */
export const text = (v: unknown, field: string, max = 20_000): string => {
  if (typeof v !== "string") throw new Error(`${field} must be text`);
  if (v.length > max) throw new Error(`${field} is too long`);
  return v;
};

/** One answer to a question: text, or the options ticked and the user's own words. Whether it fits is the runner's. */
export const answerInput = (v: unknown): Answer => {
  if (typeof v === "string") return text(v, "answer", BRIEF_MAX);
  if (typeof v !== "object" || v === null) throw new Error("answer must be text or ticked options");
  const { picked, own } = v as { picked?: unknown; own?: unknown };
  if (!Array.isArray(picked) || picked.length > MAX_MANY_OPTIONS)
    throw new Error("answer must list its ticked options");
  return { picked: picked.map((p) => text(p, "option", 500)), own: text(own, "answer", BRIEF_MAX) };
};

/** Absolute paths only: a relative or empty path would resolve against wherever the app happens to run. */
/** Text kept on one line, such as a project's description, which shows and is edited as a single line. */
export const oneLine = (v: string): string => v.replace(/\s+/g, " ").trim();

export const absolutePath = (v: unknown, field: string): string => {
  const path = text(v, field, 4096);
  if (!isAbsolute(path)) throw new Error(`${field} must be an absolute path`);
  return path;
};

export const paths = (v: unknown, field: string, max = 20): string[] => {
  if (v == null) return [];
  if (!Array.isArray(v)) throw new Error(`${field} must be a list`);
  if (v.length > max) throw new Error(`${field} can have at most ${max} files`);
  return v.map((p) => absolutePath(p, field));
};

/**
 * Files dropped or pasted into a message: a path, or a pasted file's name and bytes. The name loses any folders and
 * characters a file name can't have, so the file is written only where Tost Work puts it.
 */
export const droppedInput = (v: unknown): Dropped[] => {
  if (!Array.isArray(v)) throw new Error("files must be a list");
  if (v.length > ATTACH_MAX) throw new Error(`files can have at most ${ATTACH_MAX} files`);
  return v.map((item: unknown): Dropped => {
    const input = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    if (input.path !== undefined) return { path: absolutePath(input.path, "path") };
    // The window sends only the size of a paste too big to take, alone or with the others, so its bytes are never read.
    if (input.bytes === undefined && typeof input.size === "number") throw new UserError("error.pasteTooBig");
    if (!(input.bytes instanceof Uint8Array)) throw new Error("a pasted file needs its bytes");
    if (input.bytes.byteLength > PASTED_MAX_BYTES) throw new UserError("error.pasteTooBig");
    const safe = [...text(input.name, "name", 200)].map((c) => (c < " " || '\\/:*?"<>|'.includes(c) ? "_" : c));
    const name = safe.join("").trim();
    return { name: name && name !== "." && name !== ".." ? name : "pasted", bytes: input.bytes };
  });
};

/**
 * The folder the user chose for a project whose folder is gone. It's refused while the project's folder is there,
 * because then the tasks still work where they are, and it must be a folder that exists, as the picker gives. The
 * picker gives only such folders, so a refusal means the folder went away before the save, and the user reads that.
 */
export async function movedFolder(project: Project, v: unknown): Promise<string> {
  const folder = text(v, "folder", 4096);
  if (await folderThere(project.folder)) throw new UserError("error.folderStillThere", { folder: project.folder });
  if (!isAbsolute(folder) || !(await folderThere(folder))) throw new UserError("error.folderChosenGone", { folder });
  return folder;
}

/**
 * A new task's brief, project and files, the skill chosen for it and whether it's a deep research, checked the same way
 * whether it starts now or is saved for later.
 */
export type PlacedInput = Required<Pick<NewTaskInput, "brief" | "projectId" | "attachments">> &
  Pick<NewTaskInput, "skill" | "research">;

/**
 * The skill chosen for a task: one of the user's, by folder name, or undefined to let the AI choose. A built-in guide
 * (an "@" name) can't be chosen. The run checks that it's still there and on in the task's project.
 */
export const skillInput = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined;
  // A folder name is at most 255 bytes, or 255 UTF-16 units on Windows, and never longer in UTF-16 units than in bytes.
  const id = text(v, "skill", 255);
  if (!id || id.startsWith(".") || id.startsWith("@") || /[\\/]/.test(id))
    throw new Error("skill must be the folder name of one of the user's skills");
  return id;
};

/** The AI a new task asked for, or undefined when it asked for none and the remembered one applies. */
export const pickInput = (v: unknown): ModelPick | undefined => {
  const pick = typeof v === "object" && v !== null ? (v as Record<string, unknown>).pick : undefined;
  if (pick === undefined || pick === null) return undefined;
  if (!isModelPick(pick)) throw new Error("pick must be one of the three choices or a model");
  return pick;
};

/** A project's AI for its new tasks, from a patch: a pick, or null to follow the rest of the app. */
export const projectPickInput = (v: unknown): ModelPick | null => {
  if (v === null) return null;
  if (!isModelPick(v)) throw new Error("modelPick must be null, one of the three choices or a model");
  return v;
};

export const taskInput = (v: unknown): PlacedInput => {
  const input = (typeof v === "object" && v !== null ? v : {}) as Record<string, unknown>;
  const brief = text(input.brief, "brief", BRIEF_MAX).trim();
  const attachments = paths(input.attachments, "attachments");
  // Files alone are enough, as in a chat app: the agent is told the user sent them without a message.
  if (!brief && !attachments.length) throw new UserError("error.briefNeeded");
  const projectId = input.projectId == null ? null : text(input.projectId, "projectId", 100);
  const skill = skillInput(input.skill);
  return {
    brief,
    projectId,
    attachments,
    ...(skill ? { skill } : {}),
    ...(input.research === true ? { research: true } : {}),
  };
};

/**
 * A new or edited task's brief, project and files, with the folder it works in: its project's, or for a task without
 * a project a temporary folder of its own, as a quick edit has.
 */
export const placedTask = (
  v: unknown,
  projectOf: (id: string) => Project | undefined,
  quickFolder: () => string,
): PlacedInput & { workdir: string } => {
  const input = taskInput(v);
  const project = input.projectId ? projectOf(input.projectId) : undefined;
  if (input.projectId && !project) throw new UserError("error.noProject");
  return { ...input, workdir: project?.folder ?? quickFolder() };
};

/** Only the known settings, each with the right type. Anything else is refused rather than stored. */
export const settingsPatch = (v: unknown): Partial<Settings> => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("settings must be an object");
  const input = v as Record<string, unknown>;
  const patch: Partial<Settings> = {};
  for (const key of Object.keys(input)) {
    const value = input[key];
    if (key === "name") patch.name = text(value, "name", 80).trim();
    else if (key === "work") patch.work = text(value, "work", 300).trim();
    else if (key === "notes") patch.notes = text(value, "notes", NOTES_MAX).trim();
    else if (key === "level") {
      if (!LEVELS.includes(value as Level)) throw new Error("level must be one of the four levels");
      patch.level = value as Level;
    } else if (key === "language") {
      if (value !== null && value !== "en" && value !== "it") throw new Error("language must be en, it or null");
      patch.language = value;
    } else if (key === "sections") {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        throw new Error("sections must be an object");
      const sections: Settings["sections"] = {};
      for (const [name, on] of Object.entries(value)) {
        if (!Object.hasOwn(SECTION_LEVEL, name)) throw new Error(`Unknown section: ${name}`);
        if (typeof on !== "boolean") throw new Error(`The ${name} section must be on or off`);
        sections[name as SectionKey] = on;
      }
      patch.sections = sections;
    } else if (key === "textSize") {
      if (!TEXT_SIZES.includes(value as TextSize)) throw new Error("textSize must be small, normal or large");
      patch.textSize = value as TextSize;
    } else if (key === "theme") {
      if (!THEMES.includes(value as Theme)) throw new Error("theme must be light, dark or system");
      patch.theme = value as Theme;
    } else if (key === "defaultAi") {
      if (value !== null && !AIS.includes(value as AiId))
        throw new Error("defaultAi must be chatgpt, claude, key or null");
      patch.defaultAi = value as AiId | null;
    } else if (key === "modelPick") {
      if (!isModelPick(value)) throw new Error("modelPick must be one of the three choices or a model");
      patch.modelPick = value;
    } else if (
      key === "notifications" ||
      key === "openAtLogin" ||
      key === "stayInMenuBar" ||
      key === "sidebarHidden" ||
      key === "fewerQuestions" ||
      key === "suggestions" ||
      key === "debug"
    ) {
      if (typeof value !== "boolean") throw new Error(`${key} must be true or false`);
      patch[key] = value;
    } else if (key === "suggestionsClosed") {
      if (!Array.isArray(value) || !value.every((section) => SUGGESTED_SECTIONS.includes(section)))
        throw new Error("suggestionsClosed must list sections that can be suggested");
      patch.suggestionsClosed = value;
    } else if (key === "versionsDays") {
      if (!VERSIONS_DAYS.includes(value as Settings["versionsDays"]))
        throw new Error("versionsDays must be 30, 90, 365 or null");
      patch.versionsDays = value as Settings["versionsDays"];
    } else if (key === "versionsGb") {
      if (!VERSIONS_GB.includes(value as Settings["versionsGb"]))
        throw new Error("versionsGb must be 1, 5, 20 or null");
      patch.versionsGb = value as Settings["versionsGb"];
    } else if (key === "loginOpens") {
      if (!LOGIN_OPENS.includes(value as LoginOpens)) throw new Error("loginOpens must be menuBar or window");
      patch.loginOpens = value as LoginOpens;
    } else if (key === "notify") {
      if (typeof value !== "object" || value === null || Array.isArray(value))
        throw new Error("notify must be an object");
      const notify: Partial<Settings["notify"]> = {};
      for (const [kind, level] of Object.entries(value)) {
        if (!NOTIFY_KINDS.includes(kind as NotifyKind)) throw new Error(`Unknown notification: ${kind}`);
        if (!NOTIFY_LEVELS.includes(level as NotifyLevel)) throw new Error(`${kind} must be off, quiet or normal`);
        notify[kind as NotifyKind] = level as NotifyLevel;
      }
      patch.notify = notify as Settings["notify"];
    } else if (key === "boardView") {
      if (!BOARD_VIEWS.includes(value as BoardView)) throw new Error("boardView must be list or columns");
      patch.boardView = value as BoardView;
    } else if (key === "boardGroup") {
      if (!BOARD_GROUPS.includes(value as BoardGroup)) throw new Error("boardGroup must be status or project");
      patch.boardGroup = value as BoardGroup;
    } else if (key === "skillView") {
      if (!SKILL_VIEWS.includes(value as SkillView)) throw new Error("skillView must be formatted or markdown");
      patch.skillView = value as SkillView;
    } else if (key === "welcomed") {
      patch.welcomed = value === null ? null : text(value, "welcomed", 40);
    } else if (key === "setupDone") {
      if (typeof value !== "boolean") throw new Error("setupDone must be true or false");
      patch.setupDone = value;
    } else if (key === "unconfinedAcknowledged") {
      if (typeof value !== "boolean") throw new Error("unconfinedAcknowledged must be true or false");
      patch.unconfinedAcknowledged = value;
    } else throw new Error(`Unknown setting: ${key}`);
  }
  return patch;
};
