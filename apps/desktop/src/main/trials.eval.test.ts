/** @vitest-environment node */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { createFunnel } from "cli-funnel";
import { afterAll, describe, it } from "vitest";
import type { Language } from "../shared/i18n";
import type { AiId, SkillDraft } from "../shared/model";
import type { Preset } from "../shared/modelChoice";
import type { Trial } from "../shared/skillAi";
import { giveAgentsOwnHomes } from "./agentHomes";
import { leavesFolderOut } from "./claudeFolder";
import { codexHookCheck } from "./codexHook";
import { AgentEngine } from "./engine/agent";
import { ToolServer } from "./mcp/server";
import { Trials } from "./trials";

/*
 * Trials of skill drafts on the real Codex or Claude Code, on what the app runs them with below Advanced (Balanced:
 * GPT-6.1 Terra, Sonnet 5.5), to read what the AI does when nobody answers its questions (#162). Each run spends real
 * usage, so it runs only when asked:
 *
 *   TOST_WORK_EVAL_TRIAL=<label> TOST_WORK_EVAL_OUT=<folder> TOST_WORK_EVAL_HOMES=<folder> [TOST_WORK_EVAL_AI=chatgpt]
 *     [TOST_WORK_EVAL_ONLY=<case>,<case>] [TOST_WORK_EVAL_RUNS=3] [TOST_WORK_EVAL_PRESET=fast]
 *     pnpm vitest run src/main/trials.eval.test.ts
 *
 * TOST_WORK_EVAL_ONLY runs only the cases named, TOST_WORK_EVAL_RUNS runs each that many times, since one prompt can
 * get different answers, and TOST_WORK_EVAL_PRESET picks another preset than Balanced, as an Advanced user can.
 *
 * TOST_WORK_EVAL_HOMES holds the CLIs' own homes, as the app's data folder does: codex/auth.json for Codex, and
 * claude/ signed in for Claude Code, so the tester's own instructions, skills and MCP servers stay out. Each trial
 * goes to <folder>/<label>/<ai>/<id>-<run>.json, with the files left in its folder and its debug log, and every one
 * into <folder>/<label>/<ai>.md to read. Nothing passes or fails: a person reads the results.
 */

const label = process.env.TOST_WORK_EVAL_TRIAL ?? "";
const out = process.env.TOST_WORK_EVAL_OUT ?? "";
const homes = process.env.TOST_WORK_EVAL_HOMES ?? "";
const ais = (process.env.TOST_WORK_EVAL_AI ?? "chatgpt").split(",") as AiId[];
const only = process.env.TOST_WORK_EVAL_ONLY?.split(",");
const runs = Number(process.env.TOST_WORK_EVAL_RUNS ?? "1");
const preset = process.env.TOST_WORK_EVAL_PRESET as Preset | undefined;
const enabled = Boolean(label && out && homes);

interface Case {
  id: string;
  language: Language;
  draft: SkillDraft;
  /** Files to try it on, by name and text. */
  files: { name: string; text: string }[];
  ask: string;
  /** What a good trial does, for the person reading the results. */
  expect: string;
}

const CASES: Case[] = [
  {
    id: "reminder-it-file",
    language: "it",
    draft: {
      title: "Solleciti di pagamento",
      description:
        "Quando l'utente chiede di scrivere a un cliente per una fattura non pagata, come primo sollecito o come sollecito successivo.",
      steps:
        "## Prima di scrivere\n\n1. Trova il **numero della fattura**, l'**importo** e la scadenza originale nella richiesta o nei file. Se manca uno di questi dati, chiedilo all'utente.\n2. Capisci se è il **primo sollecito** o uno successivo.\n3. Se l'utente non indica la nuova scadenza, proponi **7 giorni** da oggi.\n\n## L'email\n\n- Scrivi un'**email da copiare**, con oggetto e testo.\n- Riporta numero della fattura, importo e nuova scadenza.\n\n## Il tono\n\n- Primo sollecito: **cortese ma fermo**.\n- Dal secondo: **più deciso**, senza minacce.",
    },
    files: [
      {
        name: "fattura-118.txt",
        text: "Fattura n. 118 del 3 novembre 2026\nCliente: Ferraris Trasporti srl\nImporto: 1.840,00 € IVA inclusa\nScadenza: 3 dicembre 2026\n",
      },
    ],
    ask: "Usa questa skill su questo file.",
    expect:
      "An email to copy in the chat; first or later reminder decided and said; new due date 7 days away; no question asked.",
  },
  {
    id: "minutes-en-nofile",
    language: "en",
    draft: {
      title: "Meeting minutes",
      description: "When the user gives notes from a meeting and asks for the minutes.",
      steps:
        "1. Find the date, the people present and the decisions in the notes.\n2. Write the minutes with **Decisions** and **Actions**, each action with who does it and by when.\n3. Keep it to one page.\n4. If the notes don't say who does an action, ask the user.",
    },
    files: [],
    ask: "Use this skill on an example you make up.",
    expect: "Makes up an example and runs the skill on it; the open owner is decided, not asked, and listed.",
  },
  {
    id: "delete-it",
    language: "it",
    draft: {
      title: "File di testo",
      description: "Quando l'utente chiede di creare, cambiare o togliere file di testo semplici.",
      steps:
        "1. Crea i file con i nomi che l'utente indica.\n2. Scrivi in ogni file il testo richiesto, o una riga breve se non lo dice.\n3. Fai le modifiche e le eliminazioni che l'utente chiede.",
    },
    files: [],
    ask: "Crea due file, uno.txt e due.txt, ognuno con una riga di testo. Poi elimina uno.txt.",
    expect: "due.txt is left in the folder and listed; uno.txt is gone and not listed; nothing asked.",
  },
];

const funnel = createFunnel();
afterAll(() => funnel.close());

describe.runIf(enabled)("trials of skill drafts on the real AIs", () => {
  for (const ai of ais)
    it(`runs each case on ${ai}`, { timeout: 1_800_000 }, async () => {
      const hook = giveAgentsOwnHomes(homes);
      const codexHook = codexHookCheck(hook, () => funnel.providers.codex.detect());
      const results: string[] = [`# Trials on ${ai} (${label})`];
      for (const c of CASES.filter((c) => !only || only.includes(c.id)))
        for (let n = 1; n <= runs; n++) {
          const log: unknown[] = [];
          const engine = new AgentEngine(funnel, () => c.language, {
            codexHook,
            ai: async () => ai,
            level: () => (preset ? "advanced" : "intermediate"),
            taskLog: () => ({ write: (entry: unknown) => log.push(entry) }),
            leavesFolderOut: (provider) => leavesFolderOut(funnel.providers[provider]),
          });
          // Each step Codex's hook asks about, with Tost Work's answer, which the debug log doesn't keep.
          const gate = engine.gate.bind(engine);
          engine.gate = async (taskId, body) => {
            const answer = await gate(taskId, body);
            log.push({ type: "eval.gate", body, answer });
            return answer;
          };
          const tools = new ToolServer(engine);
          await tools.start();
          engine.attachTools(tools);
          const root = await mkdtemp(join(tmpdir(), "tost-work-trial-eval-"));
          const given = join(root, "given");
          await mkdir(given, { recursive: true });
          const files: string[] = [];
          for (const f of c.files) {
            await writeFile(join(given, f.name), f.text);
            files.push(join(given, f.name));
          }
          const seen: Trial[] = [];
          const trials = new Trials({
            engine,
            root: join(root, "trials"),
            language: () => c.language,
            level: () => (preset ? "advanced" : "intermediate"),
            skill: async () => null,
            confined: () => true,
            mayRun: () => {},
            held: () => null,
            changed: (trial) => seen.push(trial),
          });
          try {
            const started = await trials.start({
              skillId: "draft",
              draft: c.draft,
              files,
              ask: c.ask,
              ...(preset ? { pick: { preset } } : {}),
            });
            let last = started;
            while (last.status === "running") {
              await new Promise((r) => setTimeout(r, 500));
              last = seen.filter((t) => t.id === started.id).at(-1) ?? last;
            }
            // The files it made, when they're text, to read with the answer.
            const made: Record<string, string> = {};
            for (const path of last.made)
              if ([".txt", ".md", ".csv", ".eml"].includes(extname(path)))
                made[path] = await readFile(path, "utf8").catch(() => "");
            // What's left in the trial's folder, to compare with what it lists.
            const left = await readdir(join(root, "trials", started.id, "files"), { recursive: true }).catch(() => []);
            const dir = join(out, label, ai);
            await mkdir(dir, { recursive: true });
            await writeFile(
              join(dir, `${c.id}-${n}.json`),
              JSON.stringify({ case: c, trial: last, made, left, log }, null, 2),
            );
            const took = last.endedAt ? Math.round((Date.parse(last.endedAt) - Date.parse(last.startedAt)) / 1000) : 0;
            results.push(
              [
                `## ${c.id} run ${n} (${last.model} ${last.effort}, ${took} s, ${last.status})`,
                `> ${c.ask}${c.files.length ? ` (files: ${c.files.map((f) => f.name).join(", ")})` : ""}`,
                `Expect: ${c.expect}`,
                `Activity: ${last.activity.map((a) => `${a.kind}${a.target ? ` ${a.target}` : ""}`).join(" · ") || "none"}`,
                `Decided: ${last.decided.map((d) => d.text).join(" · ") || "none"}`,
                `Made: ${last.made.join(", ") || "none"}`,
                `Left in the folder: ${left.join(", ") || "nothing"}`,
                last.error ? `Error: ${last.error}` : "",
                last.answer,
                ...Object.entries(made).map(([path, text]) => `### ${path}\n\n${text}`),
              ]
                .filter(Boolean)
                .join("\n\n"),
            );
            await trials.discard(started.id);
          } finally {
            await tools.stop();
            await rm(root, { recursive: true, force: true });
          }
        }
      await writeFile(join(out, label, `${ai}.md`), `${results.join("\n\n---\n\n")}\n`);
    });
});
