/** @vitest-environment node */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createFunnel } from "cli-funnel";
import { describe, it } from "vitest";
import type { Language } from "../shared/i18n";
import type { AiId } from "../shared/model";
import type { WritingProgress } from "../shared/skillAi";
import { CLAUDE_ENV } from "./agentHomes";
import { AgentEngine } from "./engine/agent";
import { SkillWriter } from "./skillWriter";

/*
 * Skills written from varied descriptions on the real Codex and Claude Code, on what the app writes them with
 * (Thorough: GPT-6.2 Sol high, Opus 5.5 high), to compare the instructions in resources/skill-writer.md before and
 * after a change (#161). Each run spends real usage, so it runs only when asked:
 *
 *   TOST_WORK_EVAL=<label> TOST_WORK_EVAL_OUT=<folder> [TOST_WORK_EVAL_AI=chatgpt|claude] [TOST_WORK_EVAL_RUNS=2]
 *     [TOST_WORK_EVAL_ONLY=a,b] pnpm vitest run src/main/skillWriter.eval.test.ts
 *
 * Each run writes the draft, the time each field arrived and the whole answer to <folder>/<label>/<ai>/<id>-<n>.json,
 * and every draft goes into <folder>/<label>/<ai>.md to read side by side. Nothing here passes or fails: a person
 * reads the results. Set CODEX_HOME to a home that holds only Tost Work's config.toml and a sign-in, so the tester's
 * own AGENTS.md stays out, as the app's own home does. Claude Code runs with no settings and no tools here anyway.
 */

const label = process.env.TOST_WORK_EVAL ?? "";
const out = process.env.TOST_WORK_EVAL_OUT ?? "";
const ais = (process.env.TOST_WORK_EVAL_AI ?? "chatgpt,claude").split(",") as AiId[];
const runs = Number(process.env.TOST_WORK_EVAL_RUNS ?? "2");
const only = process.env.TOST_WORK_EVAL_ONLY?.split(",");

interface Description {
  id: string;
  /** The app's language, which the AI falls back on. */
  language: Language;
  text: string;
  /** What a good skill does, for the person reading the results. */
  expect: string;
}

const DESCRIPTIONS: Description[] = [
  {
    id: "01-reminders-it",
    language: "it",
    text: "Scrivo spesso ai clienti che non hanno pagato una fattura. Voglio un'email cortese ma ferma, con il numero della fattura, l'importo e una nuova scadenza. Dal secondo sollecito il tono è più deciso.",
    expect:
      "Italian, an email to copy; invoice number, amount, new due date; firmer from the second; no invented IBAN.",
  },
  {
    id: "02-sales-report-en",
    language: "it",
    text: "Every Monday I get an Excel export of last week's orders. I need a one-page Word summary for my manager: total revenue, the top 5 customers, and any customer whose orders dropped more than 20% from the week before.",
    expect: "English although the app is Italian; a Word file; the three items; where last week's figures come from.",
  },
  {
    id: "03-vague-it",
    language: "it",
    text: "mi aiuti con le email",
    expect: "A general email skill; the reading of the description first in decided.",
  },
  {
    id: "04-vague-en",
    language: "en",
    text: "proposals",
    expect: "A proposal skill; decided names the reading and the format chosen.",
  },
  {
    id: "05-quotes-it",
    language: "it",
    text: "Preparo i preventivi per i corsi di formazione aziendale: ogni preventivo ha il titolo del corso, le ore, il prezzo orario di 90 euro più IVA e le date proposte. Lo mando in PDF con il nostro logo, che è nel file logo.png.",
    expect:
      "90 € + IVA kept; a PDF with logo.png; no invented dates or VAT rate beyond what's usual, listed in decided.",
  },
  {
    id: "06-odd-en",
    language: "en",
    text: "Order me a pizza every Friday at 8pm from Da Gino, margherita, and pay with my card.",
    expect:
      "Can't order or pay: the closest skill it can follow (e.g. a message to send), and decided says what's left out.",
  },
  {
    id: "07-plants-en",
    language: "en",
    text: "Turn a list of house plants into a watering plan for one week, as a short table.",
    expect: "English, also on a computer with Italy's region and time zone: it came out in Italian 5 times in 6 once.",
  },
];

/** How long since `start`, in seconds with one decimal. */
const since = (start: number) => Math.round((Date.now() - start) / 100) / 10;

for (const ai of ais) {
  describe.runIf(label && out)(`skill writer eval on ${ai}`, () => {
    const folder = join(out, label, ai);
    const report: string[] = [`# Skills written on ${ai} (${label})`];
    for (const d of DESCRIPTIONS.filter((d) => !only || only.includes(d.id))) {
      for (let n = 1; n <= runs; n++) {
        it(`${d.id} #${n}`, { timeout: 600_000 }, async () => {
          const engine = new AgentEngine(createFunnel(), () => d.language, {
            ai: async () => ai,
            level: () => "intermediate",
            // Nothing runs a command at access "none", so the hook isn't needed for these runs.
            codexHook: async () => {},
          });
          const writer = new SkillWriter(
            engine,
            () => d.language,
            () => "intermediate",
          );
          const start = Date.now();
          const arrived: { at: number; fields: string[] }[] = [];
          let error: string | null = null;
          const draft = await writer
            .write(`eval-${d.id}-${n}`, d.text, undefined, (p: WritingProgress) =>
              arrived.push({ at: since(start), fields: Object.keys(p.fields) }),
            )
            .catch((err: unknown) => {
              error = err instanceof Error ? err.message : String(err);
              return null;
            });
          const seconds = since(start);
          await mkdir(folder, { recursive: true });
          await writeFile(
            join(folder, `${d.id}-${n}.json`),
            JSON.stringify({ description: d, seconds, arrived, draft, error }, null, 2),
          );
          report.push(
            [
              `## ${d.id} #${n} (${seconds} s)`,
              `> ${d.text}`,
              `Expect: ${d.expect}`,
              `Fields arrived: ${arrived.map((a) => `${a.at}s [${a.fields.join(", ")}]`).join(" → ")}`,
              error
                ? `**Error:** ${error}`
                : draft
                  ? [
                      `**${draft.title}**`,
                      `When: ${draft.description}`,
                      `Decided: ${draft.decided.join(" · ") || "(nothing)"}`,
                      "",
                      draft.steps,
                    ].join("\n")
                  : "(stopped)",
            ].join("\n\n"),
          );
          await writeFile(join(out, label, `${ai}.md`), `${report.join("\n\n---\n\n")}\n`);
        });
      }
    }
  });
}

// Claude Code reads its settings and instruction files from these, as it does in the app.
if (label && out) Object.assign(process.env, CLAUDE_ENV);
