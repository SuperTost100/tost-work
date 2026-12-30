/** @vitest-environment node */

import { lookup } from "node:dns/promises";
import { writeFileSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { createFunnel } from "cli-funnel";
import { afterAll, describe, it } from "vitest";
import type { Language } from "../../shared/i18n";
import { type AiId, DEFAULT_SETTINGS, questionItems, type Task } from "../../shared/model";
import {
  DEPTHS,
  type Depth,
  goodSources,
  type PlanUse,
  passagesOf,
  type ResearchPlan,
  trustOf,
} from "../../shared/research";
import { codexConfig } from "../agentHomes";
import { leavesFolderOut } from "../claudeFolder";
import { codexHookCheck, writeCodexHook } from "../codexHook";
import { fileGuard } from "../guard";
import { ToolServer } from "../mcp/server";
import { ResearchDesk } from "../research";
import { Store } from "../store/store";
import { AgentEngine } from "./agent";
import { TaskRunner } from "./runner";

/*
 * How much of the plan's five hours a deep research takes (#124), and how good its report is, on the real Codex and
 * Claude Code at the balanced choice. It runs whole researches, which can take a large part of the limit, so it runs
 * only when asked:
 *
 *   TOST_WORK_EVAL=<label> TOST_WORK_EVAL_OUT=<folder> [TOST_WORK_EVAL_AI=chatgpt|claude]
 *     [TOST_WORK_EVAL_DEPTHS=quick,normal,thorough] [TOST_WORK_EVAL_CASES=vans,week] [TOST_WORK_EVAL_RUNS=1]
 *     pnpm vitest run src/main/engine/research.eval.test.ts
 *
 * One after the other, because the plan's use counts everything the account does: leave it alone meanwhile. The AIs
 * give the use in whole percents, so a small one is off by up to a point. A run that hits the limit, or whose window
 * resets on the way, doesn't count. At the end it prints the lines for RESEARCH_USE in shared/research.ts, one for each
 * depth. Each run leaves its report and a <depth>-<case>-<n>.json in <folder>/<label>, for a person to read: nothing
 * here passes or fails on the report's quality. The homes are as in instructions.eval.test.ts. A program given with
 * CLI_FUNNEL_CODEX_BIN that brings Tost Work's settings and hook itself needs no CODEX_HOME: set
 * TOST_WORK_EVAL_HOOK=given, and the engine still stops a run whose steps the hook doesn't ask about.
 */

const label = process.env.TOST_WORK_EVAL ?? "";
const out = process.env.TOST_WORK_EVAL_OUT ?? "";
const ai = (process.env.TOST_WORK_EVAL_AI ?? "chatgpt") as AiId;
const provider = ai === "claude" ? "claude" : "codex";
const depths = (process.env.TOST_WORK_EVAL_DEPTHS ?? DEPTHS.join(",")).split(",") as Depth[];
const cases = process.env.TOST_WORK_EVAL_CASES?.split(",");
const runs = Number(process.env.TOST_WORK_EVAL_RUNS ?? "1");

const APP = join(import.meta.dirname, "../../..");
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
  language: Language;
  brief: string;
  /** What's in the task's folder before it starts. */
  files?: Record<string, string>;
  /** What the user changes on the plan's card. */
  plan?: Partial<ResearchPlan>;
  /** Presses Stop once this many sources are there, then asks for the report with what was found. */
  stopAt?: number;
  /** What the user asks once the report is there, one message after the other. */
  asks?: string[];
}

const CASES: Case[] = [
  {
    id: "vans",
    language: "it",
    brief:
      "Ho una piccola ditta di consegne in Piemonte con sei furgoni diesel. Conviene passare all'elettrico nel 2027? Mi servono costi, incentivi e autonomia reale.",
  },
  {
    id: "week",
    language: "en",
    brief:
      "What does the evidence say about the four-day working week in small companies: productivity, staff turnover and costs? I run a studio of twelve people.",
  },
];

// From use: each is a request that went wrong once, or a kind that business people ask for.
CASES.push(
  {
    id: "training",
    language: "it",
    brief:
      "Quanto costa in media un corso di formazione sull'AI per aziende nel Nord Italia? Voglio capire che prezzo fare per i miei corsi in Piemonte: a persona, a giornata e in azienda, e quali incentivi possono usare i clienti.",
  },
  {
    id: "supplier",
    language: "it",
    brief:
      "Devo scegliere un software gestionale per un'azienda di 15 persone che produce arredi su misura: confronta Odoo, Zucchetti e TeamSystem, con prezzi, fatturazione elettronica e cosa dicono i clienti.",
  },
  {
    id: "rule",
    language: "en",
    brief:
      "We sell packaged food in Italy, Germany and France. What does the EU packaging regulation (PPWR) require from us and by when? We have 30 employees.",
  },
  // The user's own files only, one of which disagrees with another.
  {
    id: "files",
    language: "it",
    brief:
      "Guarda nei file della cartella e dimmi quale dei tre fornitori di imballaggi ci conviene per il 2027, contando prezzi, tempi di consegna e reclami. Ne compriamo 12.000 l'anno.",
    plan: { web: false, files: true },
    files: {
      "offerta-cartoplast.txt":
        "Cartoplast srl, offerta 118 del 2 dicembre 2026\nScatola 40x30x20, doppia onda: 0,84 euro l'una, IVA esclusa, per ordini da almeno 3.000 pezzi.\nTrasporto compreso sopra i 500 euro. Consegna in 6 giorni lavorativi. Prezzi validi fino al 31 marzo 2027.\n",
      "offerta-imbalpiemonte.txt":
        "Imbal Piemonte snc, preventivo del 9 dicembre 2026\nScatola 40x30x20, doppia onda: 0,79 euro l'una, IVA esclusa. Ordine minimo 6.000 pezzi.\nTrasporto: 95 euro a consegna. Consegna in 15 giorni lavorativi. Prezzi bloccati per tutto il 2027.\n",
      "offerta-scatolificio-serra.txt":
        "Scatolificio Serra, listino 2027\nScatola 40x30x20, doppia onda: 0,91 euro l'una, IVA esclusa, senza ordine minimo.\nTrasporto compreso. Consegna in 3 giorni lavorativi.\n",
      "reclami-2026.csv":
        "data;fornitore;problema;pezzi\n2026-02-11;Imbal Piemonte;scatole umide;400\n2026-04-03;Imbal Piemonte;consegna in ritardo di 9 giorni;0\n2026-06-18;Cartoplast;misura sbagliata;150\n2026-09-22;Imbal Piemonte;scatole umide;620\n",
      "riunione-magazzino.md":
        "# Riunione magazzino, 14 dicembre 2026\n\n- Imbal Piemonte al telefono ha detto che la consegna nel 2027 scende a 8 giorni, ma non l'ha scritto.\n- In magazzino ci stanno al massimo 4.000 scatole piegate.\n- Marta chiede di non restare mai senza scatole a novembre.\n",
    },
  },
  // Stopped halfway, with the report written from what's there.
  {
    id: "stopped",
    language: "it",
    brief:
      "Quali casse automatiche per pagamenti in contanti convengono a un bar di Torino con due casse? Prezzi, assistenza e agevolazioni.",
    stopAt: 4,
  },
  // A PDF, then what people ask for once they've read it.
  {
    id: "after",
    language: "it",
    brief:
      "Apro un piccolo B&B di tre camere in Piemonte nel 2027: quali adempimenti servono, quanto costano e in che ordine li faccio?",
    asks: [
      "Nel report aggiungi una riga con quello che succede se affitto solo 60 giorni l'anno.",
      "Fammi un file Excel con i costi del report, ognuno con unità, data e fonte.",
    ],
  },
);

const funnel = createFunnel();
const used = new Map<Depth, number[]>();
afterAll(async () => {
  await funnel.close();
  if (!used.size) return;
  const lines = [...used].map(([d, all]) => `    ${d}: { low: ${Math.min(...all)}, high: ${Math.max(...all)} },`);
  console.log(`RESEARCH_USE, measured on ${ai}:\n  ${provider}: {\n${lines.join("\n")}\n  },`);
});
const codexHome = process.env.CODEX_HOME;
const hookCheck = codexHookCheck(
  codexHome && label && out ? writeCodexHook(codexHome, configIn(codexHome), process.platform, process.execPath) : null,
  () => funnel.providers.codex.detect(),
);

const codexHook = process.env.TOST_WORK_EVAL_HOOK === "given" ? async () => {} : hookCheck;

/** Writes the app's config.toml into a Codex home, as the app does at each start, and returns it. */
function configIn(home: string): string {
  const config = codexConfig();
  writeFileSync(join(home, "config.toml"), config);
  return config;
}

/** Opens pages as the app does (pageFetch.ts), without Electron. */
const pages = {
  fetch: (url: string, init: RequestInit) => fetch(url, { ...init, redirect: "manual" }),
  resolve: async (host: string) => (await lookup(host, { all: true })).map((a) => a.address),
};

const readUse = async (): Promise<PlanUse | null> => {
  const window = (await funnel.rateLimits(provider)).primary;
  return window ? { percent: window.usedPercent, resetsAt: window.resetsAt, minutes: window.windowMinutes } : null;
};

async function measure({ id: name, language, brief, ...asked }: Case, depth: Depth, n: number): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), `tw-research-eval-${name}-`));
  const workdir = join(root, "Lavoro");
  await mkdir(workdir);
  for (const [file, text] of Object.entries(asked.files ?? {})) await writeFile(join(workdir, file), text);
  const lines: unknown[] = [];
  const engine = new AgentEngine(funnel, () => language, {
    codexHook,
    ai: async () => ai,
    documents,
    pages,
    leavesFolderOut: (p) => leavesFolderOut(funnel.providers[p]),
    user: () => ({ name: "Giulia", work: DEFAULT_SETTINGS.work, notes: "" }),
    taskLog: () => ({ write: (line) => lines.push(line) }),
  });
  const tools = new ToolServer(engine);
  await tools.start();
  engine.attachTools(tools);
  const store = new Store(":memory:");
  const runner = new TaskRunner(
    store,
    engine,
    () => {},
    undefined,
    fileGuard(join(root, "kept"), async (path) => {
      const trash = await mkdtemp(join(root, "trash-"));
      await rename(path, join(trash, basename(path)));
    }),
  );
  const desk = new ResearchDesk({ store, runner, use: readUse, online: () => true, log: console.warn });
  const on = await engine.defaults({ preset: "balanced" });
  const { id } = runner.create({ projectId: null, workdir, ...on, brief, attachments: [], research: true });
  const got = (): Task => {
    const task = store.getTask(id);
    if (!task) throw new Error("The task is gone");
    return task;
  };
  // Plays the user until the run is over: the first option of every question, and yes to every card.
  const allowed: string[] = [];
  const settle = async () => {
    for (let answered = ""; ; await new Promise((r) => setTimeout(r, 500))) {
      const { question, approval } = got();
      if (approval) {
        allowed.push(`${approval.action} ${approval.paths.map((p) => basename(p)).join(", ")}`);
        await runner.decide(id, "allow");
      } else if (question && question.id !== answered) {
        answered = question.id;
        runner.answer(
          id,
          questionItems(question).map((q) => q.options[0] ?? "Decide yourself"),
        );
      } else if (!question && !runner.isRunning(id)) return got();
    }
  };
  try {
    runner.launch(id);
    const planned = await settle();
    const plan = planned.research?.plan;
    if (!plan) throw new Error(`No plan: ${planned.error ?? planned.messages.at(-1)?.text}`);
    // The plan is part of what a research takes, but the card shows its estimate after it.
    const before = await readUse();
    const all = await funnel.rateLimits(provider);
    const started = Date.now();
    await desk.start(id, { ...plan, ...asked.plan, depth });
    if (asked.stopAt) {
      const enough = () => (got().research?.sources.length ?? 0) >= (asked.stopAt ?? 0);
      while (runner.isRunning(id) && !enough()) await new Promise((r) => setTimeout(r, 200));
      runner.stop(id);
      await settle();
      await desk.act(id, "writeNow");
    }
    const task = await settle();
    const after = await readUse();
    // The reset time moves by some seconds between readings, and by hours when the window is a new one.
    const same = Math.abs(Date.parse(before?.resetsAt ?? "") - Date.parse(after?.resetsAt ?? "")) < 30 * 60_000;
    const took = before && after && same && task.status === "done" ? after.percent - before.percent : null;
    if (took !== null) used.set(depth, [...(used.get(depth) ?? []), took]);
    const { research } = task;
    const later: { asked: string; answer?: string; status: string; files: string[] }[] = [];
    for (const text of asked.asks ?? []) {
      runner.followUp(id, text);
      runner.launch(id, text);
      const { messages, status, files } = await settle();
      later.push({
        asked: text,
        answer: messages.at(-1)?.text,
        status,
        files: files.map((f) => `${f.kind} ${f.path}`),
      });
    }
    const result = {
      depth,
      brief,
      model: on.model,
      status: task.status,
      error: task.error,
      minutes: Math.round((Date.now() - started) / 60_000),
      before,
      after,
      took,
      limits: { before: all, after: await funnel.rateLimits(provider) },
      waited: task.waited,
      messages: task.messages,
      plan: research?.plan,
      found: research?.found,
      sources: research?.sources,
      trust: research && goodSources(research).map((s) => `${s.n} ${trustOf(research, s)}`),
      checks: research && goodSources(research).flatMap((s) => passagesOf(s).map((p) => p.check ?? "file")),
      unresolved: research?.unresolved ?? [],
      answer: task.messages.at(-1)?.text,
      review: task.review,
      later,
      allowed,
      log: lines,
    };
    const folder = join(out, label);
    await mkdir(folder, { recursive: true });
    const file = `${depth}-${name}-${n}`;
    await writeFile(join(folder, `${file}.json`), `${JSON.stringify(result, null, 2)}\n`);
    for (const { path, role, kind } of got().files)
      if (role === "made" && kind !== "delete") await copyFile(path, join(folder, `${file}-${basename(path)}`));
    console.log(`${file}: ${took === null ? "not counted" : `${took}%`}, ${result.minutes} min, ${task.status}`);
  } finally {
    await tools.stop();
    store.close();
    await rm(root, { recursive: true, force: true });
  }
}

describe.runIf(label && out)(`a deep research on ${ai}`, () => {
  for (const depth of depths)
    for (const c of CASES.filter((c) => !cases || cases.includes(c.id)))
      for (let n = 1; n <= runs; n++)
        it(`${c.id}, ${depth}, ${n}`, { timeout: 90 * 60_000 }, () => measure(c, depth, n));
});
