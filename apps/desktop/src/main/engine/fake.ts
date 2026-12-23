import { constants } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { type Funnel, FunnelError } from "cli-funnel";
import type { Language } from "../../shared/i18n";
import type { ActivityKind, Decision, EngineEvent, Level, Review, Task } from "../../shared/model";
import { DEFAULT_PICK, limitChoices, type ModelPick, pickOn, SAMPLE_CHOICES } from "../../shared/modelChoice";
import { FROM_TASK_SCHEMA, UPDATE_SCHEMA } from "../../shared/skillFromTask";
import type { SummaryOutcome } from "../../shared/summaries";
import type { TaskLog } from "../debugLog";
import { freeName } from "../files";
import type { ReportFunnel } from "../reportResult";
import type { AnswersOnce, Engine, OnceAnswer, OnceRequest, RunContext } from "./engine";
import { fakeFull, fakeLength, fakeSummary } from "./fakeLength";
import { fakeResearch } from "./fakeResearch";

/** A scripted run, for building the interface before the real engine is wired. */
export interface FakeScript {
  steps: string[];
  /** Asked before this step index starts. */
  question?: { beforeStep: number; text: string; options: string[] };
  files: { path: string; kind: "add" | "update"; afterStep: number }[];
  /** Reports files that already exist as changed: the copies a quick edit was given, or the last file made. */
  touches?: { which: "attachments" | "last-made"; afterStep: number };
  /** Asks to delete this file, relative to the task's folder, after the step. */
  remove?: { path: string; afterStep: number };
  review?: Review;
  /** What the agent reports doing as each step starts, by step index. */
  activity?: { kind: ActivityKind; target?: string }[][];
  summary: string;
}

export const PROPOSAL_SCRIPT: FakeScript = {
  steps: [
    "Read the call notes",
    "Open the proposal template",
    "Draft scope and timeline",
    "Build the price table",
    "Save the Word file",
  ],
  question: {
    beforeStep: 3,
    text: "The notes don't say who pays the transport insurance. What should the proposal say?",
    options: ["The client pays it", "Include it in our price", "Leave it out and mark it as open"],
  },
  files: [
    { path: "Proposta.docx", kind: "add", afterStep: 2 },
    { path: "prezzi.xlsx", kind: "add", afterStep: 3 },
  ],
  activity: [
    [{ kind: "folder" }, { kind: "read", target: "call-notes.txt" }],
    [
      { kind: "skill", target: "docx" },
      { kind: "read", target: "proposal-template.docx" },
    ],
    [
      { kind: "web", target: "transport insurance for training equipment" },
      { kind: "write", target: "Proposta.docx" },
    ],
    [
      { kind: "write", target: "prezzi.xlsx" },
      { kind: "edit", target: "prezzi.xlsx" },
    ],
    [{ kind: "edit", target: "Proposta.docx" }, { kind: "command" }],
  ],
  review: {
    asked: [{ text: "A proposal from the call notes" }, { text: "Our template, all sections filled" }],
    decided: [{ text: "Travel costs are not included", detail: "The notes don't mention them" }],
    checkYourself: [{ text: "The client's VAT number", detail: "Copied from handwritten notes" }],
  },
  summary: "Done. The proposal and the price table are in the project folder.",
};

/** A quick edit on files the user attached: the engine reports their copies as changed. */
export const EDIT_SCRIPT: FakeScript = {
  steps: ["Read your file", "Make the changes", "Check the result"],
  files: [],
  touches: { which: "attachments", afterStep: 1 },
  review: {
    asked: [{ text: "The changes in your message" }],
    decided: [{ text: "Kept your layout and fonts" }],
    checkYourself: [],
  },
  summary: "Done. Your original file stays as it is until you save a copy.",
};

/**
 * A trial of a skill's draft (#162): it reads the skill and the files, makes a proposal and says what it decided by
 * itself. A request with "[fail]" in it fails, to try the error.
 */
export const TRIAL_SCRIPT: FakeScript = {
  steps: ["Read the skill", "Write the proposal", "Check the result"],
  files: [{ path: "Proposta.docx", kind: "add", afterStep: 1 }],
  activity: [
    [
      { kind: "skill", target: "SKILL.md" },
      { kind: "read", target: "appunti-chiamata.docx" },
    ],
    [{ kind: "write", target: "Proposta.docx" }],
    [{ kind: "read", target: "Proposta.docx" }],
  ],
  review: {
    asked: [{ text: "A proposal from the call notes" }],
    decided: [{ text: "The offer is valid for 30 days, because the notes don't say" }],
    checkYourself: [],
  },
  summary:
    "I wrote the proposal from the template, one section at a time. Prices are without VAT, rounded to €50, with the 12% discount.",
};

/** One more instruction on a finished task. */
export const FOLLOW_UP_SCRIPT: FakeScript = {
  steps: ["Make the change"],
  files: [],
  touches: { which: "last-made", afterStep: 0 },
  summary: "Done, I made the change.",
};

/** The skill the fake engine writes, as the AI's JSON, from the mockup (#161). */
const FAKE_SKILL = {
  it: {
    name: "Solleciti di pagamento",
    when: "Quando l'utente chiede di sollecitare un cliente per una fattura non pagata.",
    steps:
      "## Prima di scrivere\n\n1. Trova il **numero della fattura**, l'importo e la data di scadenza.\n2. Controlla se è il primo sollecito o uno successivo.\n\n## L'email\n\n- Apri ricordando la fattura, con importo e scadenza.\n- Proponi una **nuova scadenza** a 7 giorni.\n- Al primo sollecito il tono è cortese, dal secondo è più deciso.\n- Chiudi con i dati per il bonifico.",
    decided: ["la nuova scadenza a 7 giorni", "i dati per il bonifico in chiusura"],
  },
  en: {
    name: "Payment reminders",
    when: "When the user asks to remind a client about an unpaid invoice.",
    steps:
      "## Before you write\n\n1. Find the **invoice number**, the amount and the due date.\n2. Check whether this is the first reminder or a later one.\n\n## The email\n\n- Open by recalling the invoice, with its amount and due date.\n- Offer a **new due date** 7 days away.\n- The first reminder is polite, and from the second the tone is firmer.\n- End with the details for the bank transfer.",
    decided: ["the new due date, 7 days away", "the bank details at the end"],
  },
};

/**
 * What the AI answers when it writes a skill from a task (#165). A line that would come from the user has the id of the
 * message it's about, taken from the prompt: the answer to the AI's question, then the corrections in turn.
 */
const FROM_TASK = {
  it: {
    name: "Proposte da appunti",
    when: "Quando l'utente chiede una proposta commerciale per un cliente partendo dagli appunti di una chiamata o di un incontro.",
    steps: (answer: string, first: string, second: string) =>
      `## Prima di scrivere\n\n1. Leggi gli appunti che l'utente allega e il modello di proposta che trovi nella cartella del progetto.\n2. Se gli appunti non dicono chi paga l'**assicurazione del trasporto**, scrivi che la paga il cliente.${answer}\n\n## La proposta\n\n- Segui le sezioni del modello, nello stesso ordine.\n- Nella sezione dei prezzi proponi **tre opzioni**, ognuna con i suoi tempi.${first}\n- Metti le **spese di viaggio** come voce a parte, fuori dal totale.${second}\n- Scrivi i prezzi senza IVA e dillo sotto la tabella.\n- L'offerta vale 30 giorni dalla data della proposta.\n\n## Alla fine\n\n- Salva la proposta in Word nella cartella del progetto, con il nome del cliente nel nome del file.\n- Di' all'utente quali dati hai copiato da appunti scritti a mano, perché li controlli.`,
    client: "il nome del cliente",
    files: "i nomi dei file",
    decided: ["l'offerta vale 30 giorni"],
    similar: "Proposte commerciali",
  },
  en: {
    name: "Proposals from notes",
    when: "When the user asks for a sales proposal for a client from the notes of a call or a meeting.",
    steps: (answer: string, first: string, second: string) =>
      `## Before you write\n\n1. Read the notes the user attaches and the proposal template you find in the project's folder.\n2. If the notes don't say who pays the **transport insurance**, write that the client pays it.${answer}\n\n## The proposal\n\n- Follow the template's sections, in the same order.\n- In the prices section offer **three options**, each with its own timing.${first}\n- Put the **travel costs** as a separate item, outside the total.${second}\n- Write the prices without VAT and say so under the table.\n- The offer is valid for 30 days from the date of the proposal.\n\n## At the end\n\n- Save the proposal as a Word file in the project's folder, with the client's name in the file name.\n- Tell the user which details you copied from handwritten notes, so they can check them.`,
    client: "the client's name",
    files: "the files' names",
    decided: ["the offer is valid for 30 days"],
    similar: "Sales proposals",
  },
};

function fakeFromTask(prompt: string, language: "it" | "en") {
  const { name, when, steps, client, files, similar, decided } = FROM_TASK[language];
  const marker = (found: string | undefined) => (found ? ` [[${found}]]` : "");
  const messages = [...prompt.matchAll(/^\[(m\d+) · The user\]/gm)].map((m) => m[1]);
  const answered = /^\[(m\d+) · The user's answer/m.exec(prompt)?.[1];
  const names = prompt.match(/Ferraris Trasporti|Alpi Logistica/g) ?? [];
  const given = /^Files the user gave with the request:\n((?:> .*\n?)+)/m.exec(prompt)?.[1] ?? "";
  return {
    name,
    when,
    steps: steps(marker(answered), marker(messages[0]), marker(messages[1])),
    similar: new RegExp(`^\\[(s\\d+)[^\\n]*\\]\\n> ${similar}:`, "m").exec(prompt)?.[1] ?? "",
    leftOut: [
      { what: client, values: [...new Set(names)] },
      { what: files, values: given.split("\n").map((l) => l.replace(/^> /, "")) },
    ],
    decided,
  };
}

/** The draft's marked lines, each put in the skill after the line it goes with in the sample skill. */
function fakeUpdate(prompt: string) {
  const [skill = "", draft = ""] = prompt.split("The draft:");
  const last = (pattern: RegExp) => [...skill.matchAll(pattern)].at(-1)?.[1] ?? "end";
  const additions = [...draft.matchAll(/^> *(\d+\.|-) (.*) \[\[(m\d+)\]\]$/gm)].map(([, mark, text, message]) => ({
    after: mark === "-" ? last(/^> (L\d+) *\| - .*(?:IVA|VAT)/gm) : last(/^> (L\d+) *\| \d+\. /gm),
    text,
    message,
  }));
  return { additions, against: [] };
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (ms <= 0 || signal.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });

/** What the real agent's tool call might have been for a line of the script, so the debug view has something to show. */
function fakeCall(kind: ActivityKind, target: string | undefined, workdir: string) {
  const path = join(workdir, target ?? "file.txt");
  switch (kind) {
    case "folder":
      return {
        name: "command",
        input: { command: "ls -la" },
        output: "total 8\n-rw-r--r--  1 giulia  staff  2140 call-notes.txt",
      };
    case "read":
      return {
        name: "Read",
        input: { file_path: path },
        output: "Call with Alpi Logistica, 14 October.\nThey want the training in two days, at their office in Biella.",
      };
    case "skill":
      return {
        name: "Read",
        input: { file_path: `/skills/${target}/SKILL.md` },
        output: "# Word documents\n\nMake it with officecli.",
      };
    case "web":
      return { name: "web_search", input: { query: target }, output: "1. Insurance for training equipment, a guide" };
    case "write":
    case "edit":
      return {
        name: "file_change",
        input: { changes: [{ path, kind: kind === "write" ? "add" : "update" }] },
        output: kind === "write" ? "Created" : "Updated",
      };
    case "command":
      // A command that prints a key, as an agent checking its setup might: the log has to mask it.
      return {
        name: "command",
        input: { command: "printenv | grep -i key" },
        output: "OPENAI_API_KEY=sk-proj-FakeKeyForTheDebugLog0123456789",
      };
    default:
      return { name: kind, input: target ? { target } : {}, output: "Done" };
  }
}

/**
 * cli-funnel's report calls for the fake engine, so "Report this result" can be tried without an account. The channels
 * are cli-funnel's own, which it reads without starting anything, and a send waits a moment and never leaves the
 * computer. `mode` comes from TOST_WORK_FAKE_REPORT: "fail" makes a send fail as Codex's timeout does, and "none"
 * gives every AI no place for reports.
 */
export function fakeFeedback(real: Pick<Funnel, "feedbackSupport">, mode = "", wait = 1500): ReportFunnel {
  return {
    feedbackSupport: (id) => (mode === "none" ? { provider: id, send: false } : real.feedbackSupport(id)),
    sendFeedback: async (id, report) => {
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (mode === "fail")
        throw new FunnelError("feedback/upload failed: Codex did not answer feedback/upload in time.", "cli-failed");
      return { provider: id, sent: true, reportId: report.sessionId ?? "fake-report" };
    },
  };
}

/** Replays a script with a delay between steps, and waits for real answers to its questions and approvals. */
export class FakeEngine implements Engine, AnswersOnce {
  private waiting = new Map<string, (reply: string) => void>();
  /** Gives each tool call an id of its own, across runs, as the real agents do. */
  private calls = 0;
  /** Gives each new conversation an id of its own. */
  private sessions = 0;

  constructor(
    private script: FakeScript = PROPOSAL_SCRIPT,
    private stepMs = 900,
    /** Folder with sample files to copy into the task's folder, so previews have something real to show. */
    private samples?: string,
    /** The task's debug log, written as the real engine writes it, so debug mode can be tried without an account. */
    private taskLog: (taskId: string) => TaskLog = () => ({ write: () => {} }),
    /** The user's level, as the real engine reads it: below Expert, the sample models offer no "max" level. */
    private level: () => Level = () => "expert",
    /** The language a deep research is written in. */
    private language: () => Language = () => "en",
  ) {}

  async defaults(pick: ModelPick = DEFAULT_PICK) {
    const picked = pickOn(pick, limitChoices(SAMPLE_CHOICES, this.level()));
    if (!picked) throw new Error("The sample models are missing");
    return { provider: picked.provider, model: picked.model.id, effort: picked.effort };
  }

  async choices() {
    return limitChoices(SAMPLE_CHOICES, this.level());
  }

  /** Resolves with the user's reply, or null when the task is stopped first. */
  private reply(id: string, signal: AbortSignal): Promise<string | null> {
    // An abort that already happened never fires its event, so it's checked here.
    if (signal.aborted) return Promise.resolve(null);
    const replied = new Promise<string>((resolve) => this.waiting.set(id, resolve));
    const stopped = new Promise<null>((r) => signal.addEventListener("abort", () => r(null), { once: true }));
    return Promise.race([replied, stopped]).finally(() => this.waiting.delete(id));
  }

  async *run(context: RunContext): AsyncIterable<EngineEvent> {
    const { task, workdir, followUp, signal, trial } = context;
    const quickEdit = task.projectId === null && task.attachments.length > 0;
    const s = trial ? TRIAL_SCRIPT : followUp ? FOLLOW_UP_SCRIPT : quickEdit ? EDIT_SCRIPT : this.script;
    if (trial && task.brief.includes("[fail]")) throw new Error("The fake engine fails when the request asks it to.");
    const steps = s.steps.map((text) => ({ text, status: "pending" as const }));
    const log = this.taskLog(task.id);
    log.write({
      type: "run",
      provider: task.provider ?? "codex",
      model: task.model,
      effort: task.effort,
      access: "supervised",
      cwd: workdir,
      followUp: !!followUp,
    });
    // As the real engines do: each AI has a conversation of its own, and a run without one starts a new one.
    const sessionId = task.sessionId ?? `fake-${task.id}-${++this.sessions}`;
    log.write({ type: "session", sessionId });
    // As the real engine does when the AI's conversation starts: the task has a result to report from here on.
    yield { type: "session", sessionId };
    if (task.research && task.research.phase !== "cancelled" && !trial)
      return yield* fakeResearch(context, {
        lang: this.language(),
        step: (share = 1) => sleep(this.stepMs * share, signal),
        reply: (id) => this.reply(id, signal),
        samples: this.samples,
      });
    const asked = followUp ?? task.brief;
    for (let i = 0; i < steps.length; i++) {
      if (signal.aborted) return yield { type: "stopped" };
      yield* fakeLength(task, asked, i);
      if (s.question && s.question.beforeStep === i) {
        const id = `${task.id}-q`;
        const answer = this.reply(id, signal);
        yield { type: "question", question: { id, text: s.question.text, options: s.question.options } };
        const reply = await answer;
        if (reply === null) return yield { type: "stopped" };
        yield { type: "message", text: `Noted: ${reply}.` };
      }
      yield {
        type: "plan",
        steps: steps.map((st, j) => ({ ...st, status: j < i ? "done" : j === i ? "in_progress" : "pending" })),
      };
      log.write({ type: "reasoning.delta", text: `Next: ${s.steps[i]?.toLowerCase()}. ` });
      for (const line of s.activity?.[i] ?? []) {
        const id = `fake-call-${++this.calls}`;
        const { output, ...call } = fakeCall(line.kind, line.target, workdir);
        log.write({ type: "tool.start", id, ...call });
        log.write({ type: "tool.end", id, output });
        yield { type: "activity", ...line, id };
      }
      log.write({ type: "usage", usage: { inputTokens: 4200, outputTokens: 380, totalTokens: 4580 } });
      await sleep(this.stepMs, signal);
      for (const f of s.files.filter((f) => f.afterStep === i)) {
        // Stop can land during the sleep above, and a stopped task writes nothing more.
        if (signal.aborted) return yield { type: "stopped" };
        let path = join(workdir, f.path);
        if (this.samples) {
          await mkdir(workdir, { recursive: true });
          // A file already in the folder (or a link left at its name) is replaced only when the user allows it,
          // as the real agent must; otherwise the sample goes under a free name with an exclusive copy. A trial asks
          // nobody, so there it takes the free name.
          const free = await freeName(workdir, f.path);
          let replace = false;
          if (free !== path && !trial) {
            const id = `${task.id}-o${i}`;
            const decision = this.reply(id, signal);
            yield { type: "approval", approval: { id, action: "overwrite", paths: [path] } };
            const decided = await decision;
            if (decided === null) return yield { type: "stopped" };
            // Asked to save nothing, the sample isn't written and the task carries on.
            if (decided === "discard") continue;
            replace = decided === "allow";
          }
          if (!replace) path = free;
          await copyFile(join(this.samples, f.path), path, replace ? 0 : constants.COPYFILE_EXCL);
        }
        yield { type: "file", change: { path, kind: f.kind, role: "made" } };
      }
      if (s.touches?.afterStep === i) {
        const lastMade = task.files.filter((f) => f.role === "made" && f.kind !== "delete").at(-1)?.path;
        const paths = s.touches.which === "attachments" ? task.attachments : lastMade ? [lastMade] : [];
        for (const path of paths) yield { type: "file", change: { path, kind: "update", role: "made" } };
      }
      if (s.remove?.afterStep === i) {
        const path = join(workdir, s.remove.path);
        const id = `${task.id}-d${i}`;
        const decision = this.reply(id, signal);
        yield { type: "approval", approval: { id, action: "delete", paths: [path] } };
        const decided = await decision;
        if (decided === null) return yield { type: "stopped" };
        // Tost Work moved the file to the Trash before passing the decision on, so the engine only reports it.
        if (decided === "allow") yield { type: "file", change: { path, kind: "delete", role: "made" } };
      }
    }
    if (signal.aborted) return yield { type: "stopped" };
    const full = fakeFull(task, asked);
    if (full) return yield full;
    if (s.review) yield { type: "review", review: s.review };
    log.write({ type: "reasoning.delta", text: "Everything is in the folder, so I can tell the user where it is." });
    // The answer comes word by word, as a real agent writes it.
    for (const word of s.summary.match(/\S+\s*/g) ?? []) {
      yield { type: "text", text: word };
      await sleep(this.stepMs / 25, signal);
      if (signal.aborted) return yield { type: "stopped" };
    }
    yield { type: "message", text: s.summary };
    yield { type: "done" };
  }

  /**
   * A skill written from a description, the same one whatever the description says, in Italian when the app is. It
   * comes as a real AI writes it, a field at a time. A description with "[fail]" in it fails, to try the error.
   */
  async answerOnce({ pick, system, prompt, schema, signal, onStart, onText }: OnceRequest): Promise<OnceAnswer | null> {
    const { provider, model, effort } = await this.defaults(pick);
    onStart?.(provider);
    const language = system.includes("Use Italian when") ? "it" : "en";
    const json = JSON.stringify(
      schema?.name === UPDATE_SCHEMA.name
        ? fakeUpdate(prompt)
        : schema?.name === FROM_TASK_SCHEMA.name
          ? fakeFromTask(prompt, language)
          : FAKE_SKILL[language],
    );
    // Cut where each field's text ends, so the window sees them arrive one by one.
    const cuts = ['"when"', '"steps"', '"decided"', ""]
      .map((key) => (key ? json.indexOf(key) : json.length))
      .filter((cut) => cut >= 0);
    let sent = 0;
    for (const cut of cuts) {
      await sleep(this.stepMs, signal);
      if (signal.aborted) return null;
      onText?.(json.slice(sent, cut));
      sent = cut;
    }
    if (prompt.includes("[fail]")) throw new Error("The fake engine fails when the text asks it to.");
    return { text: json, structured: JSON.parse(json), provider, model, effort };
  }

  summarise(task: Task, signal: AbortSignal, tell: (event: EngineEvent) => void): Promise<SummaryOutcome> {
    return fakeSummary(task, signal, tell, sleep(this.stepMs * 2, signal));
  }

  answer(_taskId: string, questionId: string, answer: string): boolean {
    const waiter = this.waiting.get(questionId);
    waiter?.(answer);
    return waiter !== undefined;
  }

  decide(_taskId: string, approvalId: string, decision: Decision): boolean {
    const waiter = this.waiting.get(approvalId);
    waiter?.(decision);
    return waiter !== undefined;
  }
}
