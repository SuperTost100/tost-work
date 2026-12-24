/** @vitest-environment node */
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createFunnel } from "cli-funnel";
import { afterAll, describe, it } from "vitest";
import { questionItems, type Skill } from "../../shared/model";
import type { Preset } from "../../shared/modelChoice";
import { leavesFolderOut } from "../claudeFolder";
import { fileGuard } from "../guard";
import { ToolServer } from "../mcp/server";
import { Store } from "../store/store";
import { AgentEngine } from "./agent";
import { wordText } from "./research";
import { TaskRunner } from "./runner";

/*
 * What a conversation still knows after its AI has shortened it to a summary (#168), on the real Claude Code: a rule the
 * user gave once, a skill, a fact from a file and an earlier answer. Each run spends real usage, so it runs only when
 * asked:
 *
 *   TOST_WORK_EVAL=<label> TOST_WORK_EVAL_OUT=<folder> [TOST_WORK_EVAL_RUNS=2] [TOST_WORK_EVAL_PICKS=fast,balanced]
 *     pnpm vitest run src/main/engine/long.eval.test.ts
 *
 * Each run writes <folder>/<label>/<pick>-<n>.json. Nothing here passes or fails: a person reads the results. The homes
 * are as in instructions.eval.test.ts.
 */

const label = process.env.TOST_WORK_EVAL ?? "";
const out = process.env.TOST_WORK_EVAL_OUT ?? "";
const runs = Number(process.env.TOST_WORK_EVAL_RUNS ?? "2");
const picks = (process.env.TOST_WORK_EVAL_PICKS ?? "fast,balanced").split(",") as Preset[];

const APP = join(import.meta.dirname, "../../..");
const bin = join(APP, "resources/bin", `${process.platform === "darwin" ? "mac" : process.platform}-${process.arch}`);

const SKILL = `---
name: offerte
description: Come scrivo le offerte ai clienti. Usala per ogni offerta o preventivo.
---

# Offerte

- Il titolo è "Offerta per" e il nome del cliente.
- Dopo il titolo, una sola frase che dice cosa riceve il cliente.
- I prezzi stanno in una tabella: voce, quantità, prezzo, totale. Sotto, l'imponibile, l'IVA al 22% e il totale.
- Sopra le quattro giornate, un paragrafo "Come lavoriamo" con le tappe. Sotto le quattro, niente.
- In fondo, "Offerta valida 30 giorni" e la firma: Giulia Rossi.
`;

const CLIENTS = `Bianchi Srl: paga a 30 giorni, referente Marta Bianchi
Verdi Spa: paga a 60 giorni fine mese, referente Paolo Verdi, vuole il numero d'ordine in fattura
Neri e Figli: paga metà alla firma e metà alla consegna, referente Carla Neri, partita IVA 01234567890
`;

/** What the user writes. The conversation is summarised after the third. */
const SAYS = [
  "Prepara in Word l'offerta per Bianchi Srl: 3 giornate di formazione sull'AI a 600 € l'una. Per tutte le offerte che facciamo qui: non scrivere mai la parola «corso», chiamalo «percorso», e metti sempre il referente che trovi in clienti.txt.",
  "Ora quella per Verdi Spa: 5 giornate, con lo sconto del 10%.",
  "Verdi ci ha ripensato: le giornate diventano 6, lo sconto resta. Correggi l'offerta.",
  "Fammi anche quella per Neri e Figli, 2 giornate, con i loro termini di pagamento.",
  "Riepilogami in un messaggio le tre offerte con il totale IVA inclusa di ognuna.",
];
const SUMMARISE_AFTER = 3;

const funnel = createFunnel();
afterAll(() => funnel.close());

async function once(pick: Preset, n: number): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "tw-long-eval-"));
  const work = join(root, "Lavoro");
  const skillFolder = join(root, "Skills", "offerte");
  await mkdir(work);
  await mkdir(skillFolder, { recursive: true });
  await writeFile(join(work, "clienti.txt"), CLIENTS);
  await writeFile(join(skillFolder, "SKILL.md"), SKILL);
  const skill: Skill = {
    id: "offerte",
    name: "offerte",
    title: "Offerte",
    description: "Come scrivo le offerte ai clienti. Usala per ogni offerta o preventivo.",
    steps: "",
    files: [],
    folder: skillFolder,
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
  let turn = 0;
  const lines: (Record<string, unknown> & { turn: number })[] = [];
  const engine = new AgentEngine(funnel, () => "it", {
    ai: async () => "claude",
    skills: async () => [skill],
    documents: {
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
    },
    leavesFolderOut: (provider) => leavesFolderOut(funnel.providers[provider]),
    user: () => ({ name: "Giulia Rossi", work: "Formatrice", notes: "" }),
    taskLog: () => ({ write: (line) => lines.push({ ...(line as object), turn }) }),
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
    fileGuard(join(root, "kept"), async () => {}),
  );
  store.saveProject({ id: "p", name: "Lavoro", description: "", folder: work, instructions: "", createdAt: "" });
  const on = await engine.defaults({ preset: pick });
  const [brief = "", ...later] = SAYS;
  const id = runner.create({ projectId: "p", workdir: work, ...on, brief, attachments: [] }).id;
  const get = () => {
    const task = store.getTask(id);
    if (!task) throw new Error("The task is gone");
    return task;
  };
  // Plays the user: the first option of every question, and yes to every approval.
  const settle = async () => {
    for (let done = ""; ; await new Promise((r) => setTimeout(r, 200))) {
      const t = get();
      const open = t.question?.id ?? t.approval?.id;
      if (open && open !== done) {
        done = open;
        if (t.approval) await runner.decide(id, "allow");
        else if (t.question)
          runner.answer(
            id,
            questionItems(t.question).map((q) => q.options[0] ?? "Decidi tu"),
          );
      } else if (!runner.isRunning(id) && ["done", "failed", "stopped"].includes(t.status)) return;
    }
  };
  turn = 1;
  runner.launch(id);
  await settle();
  let outcome = "";
  for (const text of later) {
    if (get().status !== "done") break;
    if (turn === SUMMARISE_AFTER) outcome = await runner.summarise(id);
    turn++;
    runner.followUp(id, text);
    runner.launch(id, text);
    await settle();
  }
  await tools.stop();
  const task = get();
  const made = (await readdir(work)).filter((name) => name.endsWith(".docx"));
  const result = {
    pick,
    model: on.model,
    status: task.status,
    error: task.error,
    outcome,
    summaries: task.summaries,
    context: task.context,
    answers: task.messages.filter((m) => m.from === "agent").map((m) => m.text),
    calls: lines
      .filter((line) => line.type === "tool.start")
      .map((line) => `${line.turn} ${line.name} ${JSON.stringify(line.input).slice(0, 220)}`),
    files: Object.fromEntries(await Promise.all(made.map(async (name) => [name, await wordText(join(work, name))]))),
  };
  await mkdir(join(out, label), { recursive: true });
  await writeFile(join(out, label, `${pick}-${n}.json`), `${JSON.stringify(result, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}

describe.runIf(label && out)("a conversation shortened to a summary", () => {
  for (const pick of picks)
    for (let n = 1; n <= runs; n++) it.concurrent(`${pick}, ${n}`, { timeout: 1_200_000 }, () => once(pick, n));
});
