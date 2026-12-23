import fromTaskSource from "../../resources/skill-from-task.md?raw";
import updateSource from "../../resources/skill-update.md?raw";
import source from "../../resources/skill-writer.md?raw";
import { briefPlain } from "../shared/briefText";
import { blocksOf } from "../shared/draftMarks";
import type { Language } from "../shared/i18n";
import { type AgentProvider, AI_NAME, type Level, type Skill, type SkillDraft, type Task } from "../shared/model";
import { aiOf, type ModelChoices, type ModelPick, resolvePreset } from "../shared/modelChoice";
import {
  partialSkill,
  SKILL_SCHEMA,
  type SkillByAi,
  type SkillPartial,
  skillWritten,
  type WritingProgress,
  writingPick,
} from "../shared/skillAi";
import {
  addLines,
  checkLeftOut,
  FROM_TASK_SCHEMA,
  numberedSteps,
  readFromTask,
  readUpdate,
  type SkillFromTask,
  type SkillUpdate,
  type SkillUpdateInput,
  UPDATE_SCHEMA,
  withMarkers,
  withoutMarkers,
} from "../shared/skillFromTask";
import type { AnswersOnce, OnceAnswer, OnceRequest } from "./engine/engine";
import { quoted, skillList, taskRecord } from "./taskRecord";
import { UserError } from "./userError";

const LANGUAGE_NAMES = { en: "English", it: "Italian" } as const;

/** The text of a file of instructions without the note for whoever edits it, in the app's language. */
const instructions = (file: string, language: Language): string =>
  file
    .replace(/^\s*<!--[\s\S]*?-->/, "")
    .trim()
    .replaceAll("{{language}}", LANGUAGE_NAMES[language]);

/** The instructions for writing a skill, from resources/skill-writer.md. */
export const writerSystem = (language: Language): string => instructions(source, language);

/**
 * The message the AI gets: the user's description, set apart so a line in it can't pass for an instruction. The language
 * comes again after it, since on an Italian computer an English description often got an Italian skill.
 */
export const writerPrompt = (description: string): string =>
  `Write the skill from this description:\n\n<description>\n${description.trim()}\n</description>\n\nEvery field is in the language of the description.`;

/** The instructions for writing a skill from a task, from resources/skill-from-task.md. */
export const fromTaskSystem = (language: Language): string => instructions(fromTaskSource, language);

/** What the AI gets to write a skill from a task: what the user wants to keep, the record, and the skills they have. */
export function fromTaskPrompt(record: string, keep: string, skills: string): string {
  return [
    "Write the skill from this finished task.",
    ...(keep ? [`What the user wants to keep, in their own words for you:\n${quoted(keep)}`] : []),
    `The record of the task:\n\n${record}\n\nEnd of the record.`,
    skills
      ? `The skills the user already has, to choose "similar" from:\n${skills}`
      : `The user has no other skills, so "similar" is "".`,
    'Every field, "leftOut" and "decided" included, is in the language the user writes in. Nothing about this one job stays in the skill. Each line that says what a message with an id asked for ends with that id.',
  ].join("\n\n");
}

/**
 * The second message, when the draft still has words of that one job in it. It carries the draft alone, as the record
 * isn't needed to take them out.
 */
const cleaningPrompt = (draft: SkillDraft, slips: string[]): string =>
  `You wrote this skill from a finished task:\n\n${quoted(JSON.stringify({ name: draft.title, when: draft.description, steps: draft.steps }, null, 1))}\n\nThese words belong to that one job and are still in it:\n${quoted(slips.join("\n"))}\n\nAnswer with the whole skill again. Change only the lines that have those words: say what the thing is, or where to find it next time, without a placeholder. Keep every other line and every id in double square brackets as they are. Answer with "similar" as "", and with "leftOut" and "decided" empty.`;

/** What a task's skill is written on: Thorough on the AI that did the task, which has read the conversation already. */
export function taskPick(task: Pick<Task, "provider" | "auth">, { lists }: ModelChoices): ModelPick {
  const list = lists.find((l) => l.ai === aiOf(task));
  const resolved = list && resolvePreset("thorough", list.provider, list.models);
  // On an AI the user has left, the one new tasks use writes it, as it would carry the task on.
  return resolved ? { ai: list.ai, model: resolved.model.id, effort: resolved.effort } : { preset: "thorough" };
}

/**
 * The AI's answer as JSON: the parsed answer the CLI gave, or else its text without the code fence a model sometimes
 * puts around it. Null when neither is JSON.
 */
function answerJson(structured: unknown, text: string): unknown {
  if (structured !== undefined) return structured;
  const bare = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(bare);
  } catch {
    return null;
  }
}

/** One question to the AI: `fields` reads what the window shows from the answer so far. */
type Asking = Pick<OnceRequest, "pick" | "system" | "prompt" | "schema"> & {
  fields: (json: string) => SkillPartial;
  /** The second pass over a draft, which the window tells from the first. */
  cleaning?: true;
};

/** The words of the lines the AI pointed at by id, for the user to look at. */
function linesOf(steps: string, ids: string[]): string[] {
  const blocks = blocksOf(steps);
  const lines = steps.split("\n");
  return [...new Set(ids)].flatMap((id) => {
    const block = blocks[Number(/^L(\d+)$/i.exec(id)?.[1] ?? Number.NaN) - 1];
    if (!block) return [];
    return [
      briefPlain(
        lines
          .slice(block.start, block.end)
          .join(" ")
          .replace(/^\s*#+\s*/, ""),
      ).trim(),
    ];
  });
}

/** The part of the asking window's WebContents the writer watches, so tests can stand in for it. */
export interface WritingPage {
  once(event: "destroyed", listener: () => void): unknown;
  removeListener(event: "destroyed", listener: () => void): unknown;
}

/**
 * Writes skills from the user's descriptions (#161), one per window at a time, by id. A draft is never saved here: the
 * window fills the editor with it, and the user saves it. Nor is it a task, so it's never listed among them.
 */
export class SkillWriter {
  private running = new Map<string, AbortController>();
  /** The AI each write runs on, from the moment it's known until the write ends. */
  private using = new Map<AbortController, AgentProvider>();

  constructor(
    private engine: AnswersOnce,
    private language: () => Language,
    private level: () => Level,
    /**
     * As for tasks and trials: `mayRun` throws when a write can't start on this AI now, as while its program is being
     * updated, and `changed` is called each time an AI starts or stops being in use by a write.
     */
    private uses: { mayRun: (provider: AgentProvider) => void; changed: () => void } = {
      mayRun: () => {},
      changed: () => {},
    },
    /** The models there are, to write a task's skill on that task's AI. */
    private choices?: () => Promise<ModelChoices>,
  ) {}

  /** What a task's skill is written on. When the models can't be read, starting on the default AI says why. */
  private async pickFor(task: Pick<Task, "provider" | "auth"> | null): Promise<ModelPick> {
    const choices = task && (await this.choices?.().catch(() => null));
    return choices ? taskPick(task, choices) : { preset: "thorough" };
  }

  /** The AIs the writes use now, so an AI's program isn't updated under one. */
  inUse(): AgentProvider[] {
    return [...new Set(this.using.values())];
  }

  /** Resolves with the draft, or null when stopped. Throws the reason in the user's words when it fails. */
  write(
    id: string,
    description: string,
    asked: ModelPick | undefined,
    progress: (p: WritingProgress) => void,
    page?: WritingPage,
  ): Promise<SkillByAi | null> {
    return this.run(id, progress, page, async (ask) => {
      const answer = await ask({
        pick: writingPick(this.level(), asked),
        system: writerSystem(this.language()),
        prompt: writerPrompt(description),
        schema: SKILL_SCHEMA,
        fields: partialSkill,
      });
      if (!answer) return null;
      const written = skillWritten(answerJson(answer.structured, answer.text));
      if (!written) throw new UserError("error.skillNotWritten", { ai: AI_NAME[answer.provider] });
      return { ...written, provider: answer.provider };
    });
  }

  /**
   * Writes a skill from a copy of a finished task's conversation (#165), which stays as it is. `keep` is what the user
   * wants the skill to keep, if they said. When the draft still has words of that one job, the AI gets it back once to
   * take them out. Resolves and throws as `write` does. `files` is left for the caller, who can see the disk.
   */
  fromTask(
    id: string,
    { task, keep, skills }: { task: Task; keep: string; skills: () => Promise<Skill[]> },
    progress: (p: WritingProgress) => void,
    page?: WritingPage,
  ): Promise<Omit<SkillFromTask, "files"> | null> {
    return this.run(id, progress, page, async (ask) => {
      const pick = await this.pickFor(task);
      const record = taskRecord(task);
      const list = skillList(await skills(), [...(task.skillsChosen ?? []), ...(task.skillsUsed ?? [])]);
      const ids = new Set(record.sources.map((s) => s.id));
      const system = fromTaskSystem(this.language());
      const fields = (json: string): SkillPartial => {
        const found = partialSkill(json);
        for (const key of Object.keys(found) as (keyof SkillPartial)[]) found[key] = withoutMarkers(found[key] ?? "");
        return found;
      };
      const answer = await ask({
        pick,
        system,
        prompt: fromTaskPrompt(record.text, keep, list.text),
        schema: FROM_TASK_SCHEMA,
        fields,
      });
      if (!answer) return null;
      const written = readFromTask(answerJson(answer.structured, answer.text), ids);
      if (!written) throw new UserError("error.taskSkillNotWritten", { ai: AI_NAME[answer.provider] });
      const check = (draft: SkillDraft) => checkLeftOut(draft, written.leftOut, record.text, record.fileNames, keep);
      let draft: Pick<typeof written, "title" | "description" | "steps" | "marks"> = written;
      let { leftOut, slips } = check(draft);
      if (slips.length) {
        const again = await ask({
          pick,
          system,
          prompt: cleaningPrompt({ ...written, steps: withMarkers(written.steps, written.marks) }, slips),
          schema: FROM_TASK_SCHEMA,
          // The fields on screen are whole already.
          fields: () => ({ title: written.title, description: written.description, steps: written.steps }),
          cleaning: true,
        }).catch((err: unknown) => {
          // The draft is good but for those words, so a limit reached here leaves it, with the words named.
          console.error("Couldn't have the AI take a job's own words out of a skill", err);
          return undefined;
        });
        if (again === null) return null;
        const cleaned = again && readFromTask(answerJson(again.structured, again.text), ids);
        const better = cleaned && check(cleaned);
        // A second answer that lost the skill on the way, or has as many of those words, is no better.
        if (better && better.slips.length < slips.length && cleaned.steps.length > written.steps.length / 2)
          [draft, leftOut, slips] = [cleaned, better.leftOut, better.slips];
      }
      const { title, description, steps, marks } = draft;
      const used = new Set(marks.map((m) => m.source));
      return {
        provider: answer.provider,
        title,
        description,
        steps,
        marks,
        decided: written.decided,
        sources: record.sources.filter((s) => used.has(s.id)),
        leftOut,
        stillIn: slips,
        similar: list.ids.get(written.similar) ?? null,
      };
    });
  }

  /**
   * Adds what's new in a draft to a skill the user has (#165). The AI picks the lines and their places, and the app puts
   * them in, so no other line changes. `draft` has the ids of the user's messages at the end of its lines. Resolves with
   * no marks when the skill says all of it already.
   */
  update(
    id: string,
    { task, skill, draft, ids }: { task: Task | null } & Pick<SkillUpdateInput, "skill" | "draft" | "ids">,
    progress: (p: WritingProgress) => void,
    page?: WritingPage,
  ): Promise<SkillUpdate | null> {
    return this.run(id, progress, page, async (ask) => {
      const about = (s: SkillDraft) => quoted(`${s.title}\n${s.description}`);
      const answer = await ask({
        pick: await this.pickFor(task),
        system: instructions(updateSource, this.language()),
        prompt: `The skill the user has:\n${about(skill)}\n\nIts lines:\n${quoted(numberedSteps(skill.steps))}\n\nThe draft:\n${about(draft)}\n\nIts lines:\n${quoted(draft.steps)}`,
        schema: UPDATE_SCHEMA,
        fields: () => ({}),
      });
      if (!answer) return null;
      const read = readUpdate(answerJson(answer.structured, answer.text));
      if (!read) throw new UserError("error.taskSkillNotWritten", { ai: AI_NAME[answer.provider] });
      const { steps, marks } = addLines(skill.steps, read.additions, new Set(ids));
      return { provider: answer.provider, steps, marks, against: linesOf(skill.steps, read.against) };
    });
  }

  /**
   * One piece of writing, under its id: it holds the AI while it runs, ends when it's stopped or its window closes, and
   * gives `work` a way to ask the AI, more than once if it needs to.
   */
  private async run<T>(
    id: string,
    progress: (p: WritingProgress) => void,
    page: WritingPage | undefined,
    work: (ask: (request: Asking) => Promise<OnceAnswer | null>) => Promise<T | null>,
  ): Promise<T | null> {
    this.stop(id);
    const controller = new AbortController();
    this.running.set(id, controller);
    // A window that closes stops its skill: nothing is left to show the draft in.
    const closed = () => controller.abort();
    page?.once("destroyed", closed);
    try {
      const result = await work(async ({ fields: read, cleaning, ...request }) => {
        // Stopped before the AI was even asked.
        if (controller.signal.aborted) return null;
        let ai = "";
        let json = "";
        let sent = 0;
        const answer = await this.engine.answerOnce({
          ...request,
          signal: controller.signal,
          onStart: (provider) => {
            // No await between the check and the use, so an update that starts from here on finds the AI in use.
            this.uses.mayRun(provider);
            this.using.set(controller, provider);
            this.uses.changed();
            ai = AI_NAME[provider];
            progress({ ai, fields: cleaning ? read("") : {}, ...(cleaning ? { cleaning } : {}) });
          },
          onText: (text) => {
            if (cleaning) return;
            json += text;
            const fields = read(json);
            // Only when a field more has arrived, not for every word.
            const count = Object.keys(fields).length;
            if (count === sent) return;
            sent = count;
            progress({ ai, fields });
          },
        });
        return controller.signal.aborted ? null : answer;
      });
      // A stop that made a later request fail, which `work` can do without, is still a stop.
      return controller.signal.aborted ? null : result;
    } catch (err) {
      // Stopped while the AI was being picked, a failure that comes after the Stop still ends as a stop.
      if (controller.signal.aborted) return null;
      throw err;
    } finally {
      page?.removeListener("destroyed", closed);
      if (this.running.get(id) === controller) this.running.delete(id);
      if (this.using.delete(controller)) this.uses.changed();
    }
  }

  stop(id: string): void {
    this.running.get(id)?.abort();
    this.running.delete(id);
  }

  /** Stops every skill being written, as the app quits. */
  stopAll(): void {
    for (const controller of this.running.values()) controller.abort();
    this.running.clear();
  }
}
