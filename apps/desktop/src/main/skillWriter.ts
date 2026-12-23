import source from "../../resources/skill-writer.md?raw";
import type { Language } from "../shared/i18n";
import { type AgentProvider, AI_NAME, type Level } from "../shared/model";
import type { ModelPick } from "../shared/modelChoice";
import {
  partialSkill,
  SKILL_SCHEMA,
  type SkillByAi,
  skillWritten,
  type WritingProgress,
  writingPick,
} from "../shared/skillAi";
import type { AnswersOnce } from "./engine/engine";
import { UserError } from "./userError";

const LANGUAGE_NAMES = { en: "English", it: "Italian" } as const;

/** The instructions for writing a skill, from resources/skill-writer.md without its note, in the app's language. */
export function writerSystem(language: Language): string {
  return source
    .replace(/^\s*<!--[\s\S]*?-->/, "")
    .trim()
    .replaceAll("{{language}}", LANGUAGE_NAMES[language]);
}

/**
 * The message the AI gets: the user's description, set apart so a line in it can't pass for an instruction. The language
 * comes again after it, since on an Italian computer an English description often got an Italian skill.
 */
export const writerPrompt = (description: string): string =>
  `Write the skill from this description:\n\n<description>\n${description.trim()}\n</description>\n\nEvery field is in the language of the description.`;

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
  ) {}

  /** The AIs the writes use now, so an AI's program isn't updated under one. */
  inUse(): AgentProvider[] {
    return [...new Set(this.using.values())];
  }

  /** Resolves with the draft, or null when stopped. Throws the reason in the user's words when it fails. */
  async write(
    id: string,
    description: string,
    asked: ModelPick | undefined,
    progress: (p: WritingProgress) => void,
    page?: WritingPage,
  ): Promise<SkillByAi | null> {
    this.stop(id);
    const controller = new AbortController();
    this.running.set(id, controller);
    // A window that closes stops its skill: nothing is left to show the draft in.
    const closed = () => controller.abort();
    page?.once("destroyed", closed);
    let ai = "";
    let json = "";
    let sent = 0;
    try {
      const answer = await this.engine.answerOnce({
        pick: writingPick(this.level(), asked),
        system: writerSystem(this.language()),
        prompt: writerPrompt(description),
        schema: SKILL_SCHEMA,
        signal: controller.signal,
        onStart: (provider) => {
          // No await between the check and the use, so an update that starts from here on finds the AI in use.
          this.uses.mayRun(provider);
          this.using.set(controller, provider);
          this.uses.changed();
          ai = AI_NAME[provider];
          progress({ ai, fields: {} });
        },
        onText: (text) => {
          json += text;
          const fields = partialSkill(json);
          // Only when a field more has arrived, not for every word.
          const count = Object.keys(fields).length;
          if (count === sent) return;
          sent = count;
          progress({ ai, fields });
        },
      });
      if (!answer) return null;
      const written = skillWritten(answerJson(answer.structured, answer.text));
      if (!written) throw new UserError("error.skillNotWritten", { ai: AI_NAME[answer.provider] });
      return { ...written, provider: answer.provider };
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
