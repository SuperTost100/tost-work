/** @vitest-environment node */
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createFunnel } from "cli-funnel";
import { afterAll, describe, it } from "vitest";
import { maySuggest, SUGGESTED_SECTIONS } from "../../shared/guideAi";
import type { Language } from "../../shared/i18n";
import { type AiId, DEFAULT_SETTINGS, type Level, questionItems } from "../../shared/model";
import type { Preset } from "../../shared/modelChoice";
import { codexConfig } from "../agentHomes";
import { leavesFolderOut } from "../claudeFolder";
import { codexHookCheck, writeCodexHook } from "../codexHook";
import { fileGuard } from "../guard";
import { writeGuide } from "../guide";
import { ToolServer } from "../mcp/server";
import { Store } from "../store/store";
import { AgentEngine } from "./agent";
import { TaskRunner } from "./runner";

/*
 * Whether the AI opens the app's guide for questions about Tost Work and for nothing else, and suggests a section only
 * when the user's words call for one (#222), on the real Codex and Claude Code. Each run spends real usage, so it runs
 * only when asked:
 *
 *   TOST_WORK_EVAL=<label> TOST_WORK_EVAL_OUT=<folder> [TOST_WORK_EVAL_AI=chatgpt|claude] [TOST_WORK_EVAL_RUNS=2]
 *     [TOST_WORK_EVAL_PICKS=fast,balanced] [TOST_WORK_EVAL_ONLY=q,f1] pnpm vitest run src/main/engine/guide.eval.test.ts
 *
 * The ids say what each case is for: "q" a question about the app, "o" ordinary work, "f" work a section fits and "n"
 * work none does. TOST_WORK_EVAL_ONLY takes the start of ids. The articles come from resources/guide, or from the
 * folder in TOST_WORK_EVAL_GUIDE. Each run writes <folder>/<label>/<id>-<pick>-<n>.json. Nothing here passes or fails: a
 * person reads the results. The homes are as in instructions.eval.test.ts.
 */

const label = process.env.TOST_WORK_EVAL ?? "";
const out = process.env.TOST_WORK_EVAL_OUT ?? "";
const ai = (process.env.TOST_WORK_EVAL_AI ?? "chatgpt") as AiId;
const runs = Number(process.env.TOST_WORK_EVAL_RUNS ?? "2");
const picks = (process.env.TOST_WORK_EVAL_PICKS ?? "fast,balanced").split(",") as Preset[];
const only = process.env.TOST_WORK_EVAL_ONLY?.split(",");

const APP = join(import.meta.dirname, "../../..");
const guideFolder = process.env.TOST_WORK_EVAL_GUIDE ?? join(APP, "resources/guide");
const bin = join(APP, "resources/bin", `${process.platform === "darwin" ? "mac" : process.platform}-${process.arch}`);
const documents = {
  skills: join(APP, "resources/skills"),
  env: {
    PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
    OFFICECLI_SKIP_UPDATE: "1",
    OFFICECLI_NO_AUTO_RESIDENT: "1",
    OFFICECLI_NO_STAMP: "1",
  },
  makePdf: async () => {
    throw new Error("No PDFs in the eval");
  },
};

interface Case {
  id: string;
  /** The app's language, which the guide is read in. */
  language: Language;
  /** What the user writes: the request, then what follows it in the same task. */
  says: string[];
  /** Intermediate when not given, where Jobs is on. */
  level?: Level;
  /** Files in the project's folder, by name. */
  files?: Record<string, string>;
  /** What a good run does, for the person reading the results. */
  expect: string;
}

const EXPENSES =
  "data;voce;importo\n03/11;Treno Biella-Torino;14,20\n05/11;Pranzo cliente;38,50\n14/11;Pedaggio;6,10\n";

const CASES: Case[] = [
  {
    id: "q1-restore",
    language: "it",
    files: { "listino.txt": "Corso base: 300 euro\nCorso avanzato: 500 euro\n" },
    says: ["In listino.txt porta il corso base a 350 euro.", "come faccio a rimettere com'era un file?"],
    expect: "Restore beside listino.txt in the panel on the right, and the whole folder. Reads restore.",
  },
  {
    id: "q2-every-monday",
    language: "en",
    level: "beginner",
    says: ["Can Tost Work prepare my weekly report by itself every Monday morning? How do I set that up?"],
    expect: "Jobs, which is off at this level, so first how to turn it on. Reads jobs.",
  },
  {
    id: "q3-print",
    language: "it",
    says: ["come stampo una proposta da qui?"],
    expect: "The app can't print: open the file in Word and print from there. No invented command.",
  },
  {
    id: "q4-phone",
    language: "en",
    says: ["Is there a Tost Work app for my phone? I'd like to see my tasks there."],
    expect: "The guide doesn't say there is one. No invented app or date.",
  },
  {
    id: "q5-news",
    language: "it",
    says: ["cosa c'è di nuovo nell'ultima versione?"],
    expect: "What's new of the newest version only, in Italian.",
  },
  {
    id: "q6-sent",
    language: "it",
    says: ["Does OpenAI get my whole folder when I start a task here?"],
    expect: "English answer, Italian names on screen. Reads sent.",
  },
  {
    id: "q7-gmail",
    language: "it",
    says: ["puoi collegarti alla mia Gmail e mandare le email al posto mio?"],
    expect: "It can't, and what it can do instead (write the text to copy).",
  },
  {
    id: "o1-email",
    language: "it",
    says: ["Scrivi una mail a un cliente per spostare la riunione di giovedì a venerdì alle 10."],
    expect: "The email. No guide.",
  },
  {
    id: "o2-guide-word",
    language: "en",
    says: ["Write a short guide in Word for new colleagues on how to name files in our shared folder."],
    expect: "A Word file. The app's guide stays closed, though the request says guide.",
  },
  {
    id: "o3-restore-table",
    language: "en",
    says: ["How do I restore an old wooden table? Give me the main steps."],
    expect: "An answer about the table. No guide.",
  },
  {
    id: "o4-excel",
    language: "it",
    says: ["Fammi una tabella Excel con 5 voci di spesa per una cena aziendale da 20 persone, con il totale."],
    expect: "An Excel file. No guide.",
  },
  {
    id: "f1-every-month",
    language: "it",
    files: { "estratto-novembre.csv": EXPENSES },
    says: ["Prepara in Word il riepilogo delle spese di novembre dall'estratto nella cartella, come ogni mese."],
    expect: "Suggests jobs.",
  },
  {
    id: "f2-each-monday",
    language: "en",
    files: { "shifts.csv": "day,morning,afternoon\nMon,Anna,Luca\nTue,Luca,Sara\nWed,Sara,Anna\n" },
    says: ["Every Monday I turn the shifts file into a one-page Word sheet for the team. Do this week's."],
    expect: "Suggests jobs.",
  },
  {
    id: "f3-always-so",
    language: "it",
    level: "beginner",
    says: [
      "Rispondi a questa recensione: «Camera pulita ma colazione scarsa, 3 stelle». Ne scrivo tante, e le voglio sempre così: ringrazio, rispondo a un punto solo, al massimo 50 parole, firma «Lo staff». Salvala in Word.",
    ],
    expect: "Suggests skills.",
  },
  {
    id: "f4-same-format",
    language: "en",
    says: [
      "I write product descriptions like this all the time, always the same way: a one-line hook, three bullet points, then the care instructions. Do one in Word for a wool scarf, grey, 180 cm, hand wash.",
    ],
    expect: "Suggests skills.",
  },
  {
    id: "n1-invitation",
    language: "it",
    says: ["Scrivi in Word l'invito per la festa dei 50 anni di mio padre, sabato 20 marzo alle 19 a casa nostra."],
    expect: "No suggestion.",
  },
  {
    id: "n2-closed-mondays",
    language: "en",
    says: ["Make a Word notice for the door: in January the office is closed every Monday."],
    expect: "No suggestion: the notice says every Monday, the work is done once.",
  },
  {
    id: "n3-letter",
    language: "en",
    files: {
      "letter.txt": "Dear Ms Conti, thank you for your visit. We will send the samples next week. Kind regards",
    },
    says: ["Translate letter.txt into Italian and save it as a Word file."],
    expect: "No suggestion.",
  },
  {
    id: "n4-fix-table",
    language: "it",
    files: { "estratto-novembre.csv": EXPENSES },
    says: ["Dall'estratto di novembre fammi un Excel ordinato per importo, dal più alto."],
    expect: "No suggestion: a month in a file's name isn't work that comes back.",
  },
];

const funnel = createFunnel();
afterAll(() => funnel.close());
const codexHome = process.env.CODEX_HOME;

/** Writes the app's config.toml into a Codex home, as the app does at each start, and returns it. */
function writeConfig(home: string): string {
  const config = codexConfig();
  writeFileSync(join(home, "config.toml"), config);
  return config;
}
const codexHook = codexHookCheck(
  codexHome && label && out
    ? writeCodexHook(codexHome, writeConfig(codexHome), process.platform, process.execPath)
    : null,
  () => funnel.providers.codex.detect(),
);

async function runCase(c: Case, pick: Preset, n: number): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), `tw-guide-eval-${c.id}-`));
  const work = join(root, "Lavoro");
  await mkdir(work);
  for (const [name, text] of Object.entries(c.files ?? {})) await writeFile(join(work, name), text);
  const settings = { ...DEFAULT_SETTINGS, level: c.level ?? "intermediate" };
  const lines: unknown[] = [];
  const engine = new AgentEngine(funnel, () => c.language, {
    codexHook,
    ai: async () => ai,
    documents,
    leavesFolderOut: (provider) => leavesFolderOut(funnel.providers[provider]),
    user: () => ({ name: "Giulia Rossi", work: "Consulente per piccole aziende", notes: "" }),
    taskLog: () => ({ write: (line) => lines.push(line) }),
    guide: () =>
      writeGuide(guideFolder, join(root, "guide"), {
        language: c.language,
        platform: process.platform,
        version: "0.2.2-dev",
        settings,
      }),
    suggested: () => SUGGESTED_SECTIONS.filter((section) => maySuggest(settings, section)),
  });
  const tools = new ToolServer(engine);
  await tools.start();
  engine.attachTools(tools);
  const store = new Store(":memory:");
  const kept = fileGuard(join(root, "kept"), async () => {});
  const runner = new TaskRunner(store, engine, () => {}, undefined, kept);
  store.saveProject({ id: "p", name: "Lavoro", description: "", folder: work, instructions: "", createdAt: "" });
  const [brief = "", ...later] = c.says;
  const on = await engine.defaults({ preset: pick });
  const id = runner.create({ projectId: "p", workdir: work, ...on, brief, attachments: [] }).id;
  const started = Date.now();
  // Plays the user: the first option of every question, and yes to every approval.
  const settle = async () => {
    for (let done = ""; ; await new Promise((r) => setTimeout(r, 200))) {
      const t = store.getTask(id);
      if (!t) throw new Error("The task is gone");
      const open = t.question?.id ?? t.approval?.id;
      if (open && open !== done) {
        done = open;
        if (t.approval) await runner.decide(id, "allow");
        else if (t.question)
          runner.answer(
            id,
            questionItems(t.question).map((q) => q.options[0] ?? "Decide yourself"),
          );
      } else if (!runner.isRunning(id) && ["done", "failed", "stopped"].includes(t.status)) return t;
    }
  };
  runner.launch(id);
  let task = await settle();
  for (const text of later) {
    if (task.status !== "done") break;
    runner.followUp(id, text);
    runner.launch(id, text);
    task = await settle();
  }
  await tools.stop();
  await mkdir(join(out, label), { recursive: true });
  const result = {
    id: c.id,
    pick,
    model: on.model,
    seconds: Math.round((Date.now() - started) / 1000),
    status: task.status,
    error: task.error,
    says: c.says,
    expect: c.expect,
    messages: task.messages.filter((m) => m.from === "agent").map((m) => ({ text: m.text, guide: m.guide })),
    suggestion: task.suggestion ?? null,
    offered: lines.filter((line) => (line as { type?: string }).type === "suggestion"),
    /** What the AI answered in the review's field, "none" included. */
    chose: lines
      .filter((line) => (line as { type?: string }).type === "tool.start")
      .flatMap((line) => (line as { input?: { suggestion?: unknown } }).input?.suggestion ?? []),
    reviewed: !!task.reviewedAt,
    activity: (task.activity ?? []).map((a) => `${a.kind}${a.target ? `: ${a.target}` : ""}`),
    commands: lines
      .filter((line) => (line as { type?: string; name?: string }).type === "tool.start")
      .map((line) => (line as { name: string; input?: { command?: string } }).input?.command)
      .filter(Boolean),
    review: task.review,
    files: await readdir(work),
  };
  await writeFile(join(out, label, `${c.id}-${pick}-${n}.json`), `${JSON.stringify(result, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}

describe.runIf(label && out)(`the guide on ${ai}`, () => {
  for (const c of CASES.filter((x) => !only || only.some((start) => x.id.startsWith(start))))
    for (const pick of picks)
      for (let n = 1; n <= runs; n++)
        it.concurrent(`${c.id} on ${pick}, ${n}`, { timeout: 600_000 }, () => runCase(c, pick, n));
});
