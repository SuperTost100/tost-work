/**
 * A skill written by the AI from the user's description (#161), and a trial of a skill's draft (#162): which AI each
 * runs on, and how the AI's draft is read, as it arrives and once it's whole.
 */

import { type Activity, type AgentProvider, LEVELS, type Level, type ReviewItem, type SkillDraft } from "./model";
import type { ModelPick } from "./modelChoice";

/** The longest description the box takes, as the task box's brief is cut for a title. */
export const DESCRIBE_MAX = 2000;

/** The longest request a trial takes. */
export const TRIAL_ASK_MAX = 2000;

/** The most files a trial copies. */
export const TRIAL_FILES_MAX = 10;

/** The most files a new skill can start with. More can be added once it's saved. */
export const SKILL_FILES_MAX = 50;

/** What the AI writes for a skill: the editor's three fields, and what it decided that the description didn't say. */
export interface SkillWritten {
  title: string;
  description: string;
  steps: string;
  /** Short phrases, each one choice the AI made by itself, such as "the new due date, 7 days away". */
  decided: string[];
}

/** The fields the window fills in while the AI writes, in the order they arrive. */
export type SkillPartial = Partial<Pick<SkillWritten, "title" | "description" | "steps">>;

/** What the window hears while a skill is written: the AI's name once it's known, and each field once it's whole. */
export interface WritingProgress {
  ai: string;
  fields: SkillPartial;
  /** The AI is taking out of a task's draft what belonged to that one job (#165). */
  cleaning?: true;
}

/** A finished draft, with the AI that wrote it. */
export type SkillByAi = SkillWritten & { provider: AgentProvider };

/** The JSON the AI answers with, as the CLIs take it: every object closed, every field required. */
export const SKILL_SCHEMA = {
  name: "skill",
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["name", "when", "steps", "decided"],
    properties: {
      name: { type: "string" },
      when: { type: "string" },
      steps: { type: "string" },
      decided: { type: "array", items: { type: "string" } },
    },
  },
} as const;

/** The JSON's keys, in the order the AI writes them, with the field each one fills in. */
const FIELDS = [
  ["name", "title"],
  ["when", "description"],
  ["steps", "steps"],
] as const;

/** The limits the editor and SKILL.md have, which a draft is cut to: a name of 200, a description of 1024. */
const TITLE_MAX = 200;
const WHEN_MAX = 1024;
const STEPS_MAX = 20_000;

/**
 * The value of a string field in JSON that may still be arriving, or undefined until its closing quote has come. A key
 * inside another string, such as "name" written in the steps, isn't taken for the field: only a key after `{` or `,`
 * counts.
 */
function finishedString(json: string, key: string): string | undefined {
  const start = new RegExp(`[{,]\\s*"${key}"\\s*:\\s*"`).exec(json);
  if (!start) return undefined;
  const from = start.index + start[0].length;
  for (let i = from; i < json.length; i++) {
    const c = json[i];
    if (c === "\\") {
      i++;
      continue;
    }
    if (c === '"') {
      try {
        const value: unknown = JSON.parse(json.slice(from - 1, i + 1));
        return typeof value === "string" ? value : undefined;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** The fields whose text has fully arrived in the JSON so far, for the window to fill in one by one. */
export function partialSkill(json: string): SkillPartial {
  const found: SkillPartial = {};
  for (const [key, field] of FIELDS) {
    const value = finishedString(json, key);
    if (value !== undefined) found[field] = value;
  }
  return found;
}

/** One line, as a name and "When to use it" are edited: no line breaks, no spaces at either end. */
const line = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * The AI's whole answer as a draft for the editor, or null when it isn't one: not an object, a field missing or not
 * text, or a name or steps left empty. Fields longer than the editor takes are cut, and so is a list of decisions past
 * six, which would no longer read as a note.
 */
export function skillWritten(value: unknown): SkillWritten | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.name !== "string" || typeof v.when !== "string" || typeof v.steps !== "string") return null;
  const title = line(v.name).slice(0, TITLE_MAX);
  const steps = v.steps.trim().slice(0, STEPS_MAX);
  if (!title || !steps) return null;
  const decided = Array.isArray(v.decided)
    ? v.decided
        .filter((d): d is string => typeof d === "string")
        .map((d) => line(d).replace(/[.;]+$/, ""))
        .filter(Boolean)
        .slice(0, 6)
    : [];
  return { title, description: line(v.when).slice(0, WHEN_MAX), steps, decided };
}

/** Whether the user's level is at least `level`. */
export const atLeast = (now: Level, level: Level): boolean => LEVELS.indexOf(now) >= LEVELS.indexOf(level);

/**
 * What a skill is written on (Tost, #161): Thorough on the AI new tasks use up to Intermediate, whatever the window
 * asks. From Advanced the user's own choice among the three, and at Expert a model from the full list too.
 */
export function writingPick(level: Level, asked?: ModelPick): ModelPick {
  return chosen(level, asked) ?? { preset: "thorough" };
}

/**
 * What a trial runs on (Tost, #162): Balanced on the AI new tasks use up to Intermediate, never Fast. From Advanced the
 * user's choice, as for writing a skill.
 */
export function trialPick(level: Level, asked?: ModelPick): ModelPick {
  return chosen(level, asked) ?? { preset: "balanced" };
}

/** The window's choice, when the level lets the user make it: none below Advanced, no full list below Expert. */
function chosen(level: Level, asked: ModelPick | undefined): ModelPick | null {
  if (!asked || !atLeast(level, "advanced")) return null;
  if ("ai" in asked && level !== "expert") return null;
  return asked;
}

/** What the window sends to start a trial: the skill as it is on screen, the files to copy and the request. */
export interface TrialInput {
  /** The saved skill the draft changes, whose files come along. Null for a new one, which has only `skillFiles`. */
  skillId: string | null;
  /** The files a new skill brings, by path, as they aren't in a folder of its own yet. */
  skillFiles?: string[];
  draft: SkillDraft;
  /** The user's files, which the trial copies. None for a skill that isn't about a file. */
  files: string[];
  ask: string;
  pick?: ModelPick;
}

/** How every trial's id starts, so its debug log can be told from a task's and removed with the others. */
export const TRIAL_ID_PREFIX = "trial-";

/**
 * A trial of a skill's draft (#162), as the window shows it. It isn't a task: it's never saved, and goes when the user
 * tries again, leaves the skill or quits.
 */
export interface Trial {
  id: string;
  skillId: string;
  status: "running" | "done" | "failed" | "stopped";
  provider: AgentProvider;
  model: string;
  effort: string;
  ask: string;
  /** The names of the files the user gave, as they were picked. */
  files: string[];
  activity: Activity[];
  /** What the AI answered at the end. */
  answer: string;
  /** What it decided by itself, from its review. */
  decided: ReviewItem[];
  /** The files it made or changed, in the trial's folder. */
  made: string[];
  error: string | null;
  /** Set when the trial failed because this AI's sign-in no longer works. */
  signIn?: AgentProvider;
  startedAt: string;
  endedAt?: string;
}
