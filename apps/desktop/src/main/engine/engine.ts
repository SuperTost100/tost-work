import type { AgentProvider, Decision, EngineEvent, Project, Skill, Task } from "../../shared/model";
import type { ModelChoices, ModelPick } from "../../shared/modelChoice";
import type { SummaryOutcome } from "../../shared/summaries";

export interface RunContext {
  task: Task;
  project: Project | null;
  /** Folder the agent works in: the project folder, or the quick edit's temporary folder. */
  workdir: string;
  /** The user's new message when this run continues a finished task, null on the first run. */
  followUp: string | null;
  signal: AbortSignal;
  /**
   * Set for a trial of a skill's draft (#162): the run follows this skill only, written into the trial's own folder,
   * asks the user nothing and puts up no card, since every file in its folder is a copy. With `listOnly` the trial's work
   * is over and the run only gives its list of decisions: it can't run a command or touch a file.
   */
  trial?: { skill: Pick<Skill, "id" | "title" | "description" | "steps" | "folder">; listOnly?: boolean };
  /**
   * Whether a file that changed after `since` (milliseconds) was changed by another task working in the same folder, so
   * this run doesn't list it as its own work. `was` is when it had last changed before this run began, if it was there.
   */
  byAnother?: (path: string, since: number, was?: number) => Promise<boolean>;
  /** Whether a file no run has named, last changed at that time, is the work of one of this run's commands. */
  byCommand?: () => (path: string, changedAt: number) => boolean;
}

/** A one-off answer the AI gives with no tools and no files, such as a skill written from the user's description. */
export interface OnceRequest {
  /** What it runs on, as a new task's pick. */
  pick: ModelPick;
  system: string;
  prompt: string;
  /** A JSON Schema the answer follows, which the answer then carries parsed in `structured`. */
  schema?: { name?: string; schema: Record<string, unknown> };
  signal: AbortSignal;
  /** Called once the AI it runs on is known, before it starts. */
  onStart?: (provider: AgentProvider) => void;
  /** Each piece of the answer as the AI writes it. */
  onText?: (text: string) => void;
}

export interface OnceAnswer {
  text: string;
  /** The answer parsed, when the request gave a schema and the answer was JSON. */
  structured?: unknown;
  provider: AgentProvider;
  model: string;
  effort: string;
}

/** Something that does the work of a task: the real one wraps cli-funnel, the fake one replays a script. */
export interface Engine {
  /** The agent, model and effort a new task starts with: the middle choice unless `pick` says otherwise. */
  defaults(
    pick?: ModelPick,
  ): Promise<{ provider: AgentProvider; auth?: "account" | "key"; model: string; effort: string }>;
  /** The default AI and the models of every AI a task could run on, for the picker. */
  choices(): Promise<ModelChoices>;
  /**
   * Starts a run. It reads the overwrites the user allowed after the last run ended before it sends its first event:
   * the runner keeps their copies until a run has sent one.
   */
  run(ctx: RunContext): AsyncIterable<EngineEvent>;
  /** Shortens the task's conversation to a summary now. `tell` gets what changes on the task. */
  summarise?(task: Task, signal: AbortSignal, tell: (event: EngineEvent) => void): Promise<SummaryOutcome>;
  /**
   * The user picked an answer, or wrote one, for the question the engine asked. Returns false when no run is waiting
   * for it, because the agent ended its turn to wait: then the runner sends the answer as the next message.
   */
  answer(taskId: string, questionId: string, answer: string): boolean;
  /** The user's decision on an overwrite or delete. Returns false, like `answer`, when no run is waiting. */
  decide(taskId: string, approvalId: string, decision: Decision): boolean;
}

/** An engine that also gives one-off answers. */
export interface AnswersOnce {
  /** Asks for a one-off answer (see OnceRequest). Resolves with null when stopped, and throws the reason in the user's words. */
  answerOnce(request: OnceRequest): Promise<OnceAnswer | null>;
}
