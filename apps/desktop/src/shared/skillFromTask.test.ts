import { describe, expect, it } from "vitest";
import { blocksOf, keysOf, placedMarks } from "./draftMarks";
import {
  addLines,
  checkLeftOut,
  markedLines,
  numberedSteps,
  readFromTask,
  readUpdate,
  takeMarks,
} from "./skillFromTask";

const ids = new Set(["m1", "m2", "m3"]);
/** The marked lines of a text, each with where it comes from. */
const marked = (steps: string, marks: ReturnType<typeof takeMarks>["marks"]) => {
  const lines = steps.split("\n");
  const blocks = blocksOf(steps);
  return [...placedMarks(keysOf(steps), marks)].map(([i, m]) => [lines[blocks[i]?.start ?? -1], m.source]);
};

describe("where the lines of a draft come from", () => {
  it("takes the AI's markers out of the text and marks their lines", () => {
    const { steps, marks } = takeMarks(
      "## Prezzi [[m1]]\n\n- Tre opzioni. [[m2]]\n- Senza IVA.\n- Viaggio a parte [[m1, m3]]",
      ids,
    );
    expect(steps).toBe("## Prezzi\n\n- Tre opzioni.\n- Senza IVA.\n- Viaggio a parte");
    expect(marked(steps, marks)).toEqual([
      ["- Tre opzioni.", "m2"],
      ["- Viaggio a parte", "m3"],
    ]);
  });

  it("gives no mark for a message that isn't there, and never leaves a marker behind", () => {
    const { steps, marks } = takeMarks("- Uno [[m9]]\n- Due\n  [[m1]]\n- Tre \\[\\[m2\\]\\]", ids);
    expect(steps).toBe("- Uno\n- Due\n- Tre");
    expect(marked(steps, marks)).toEqual([
      ["- Due", "m1"],
      ["- Tre", "m2"],
    ]);
  });

  it("counts the marked lines on screen, and tells messages from answers", () => {
    const steps = "- Uno\n- Due";
    const { marks } = takeMarks("- Uno [[m1]]\n- Due [[m2]]", ids);
    const sources = [
      { id: "m1", message: 2, at: "", text: "Uno" },
      { id: "m2", message: 3, at: "", text: "Due", question: "Due?" },
    ];
    expect(markedLines(keysOf(steps), marks, sources)).toEqual({ count: 2, messages: true, answers: true });
    expect(markedLines(keysOf("- Uno"), marks, sources)).toEqual({ count: 1, messages: true, answers: false });
  });
});

describe("what was left out", () => {
  const task =
    "Prepara la proposta per Ferraris Trasporti, 12.400 € entro il 14 novembre. Scrivi a info@ferraris.example";
  const draft = (steps: string) => ({ title: "Proposte", description: "Quando l'utente chiede una proposta", steps });
  const entries = [
    { what: "il nome del cliente", values: ["Ferraris Trasporti"] },
    { what: "gli importi", values: ["12.400 €"] },
  ];

  it("lists only what the task has and the draft doesn't", () => {
    const listed = [...entries, { what: "l'indirizzo", values: ["via Roma 1"] }, { what: "niente", values: [] }];
    expect(checkLeftOut(draft("- Tre opzioni"), listed, task, [], "")).toEqual({
      leftOut: ["il nome del cliente", "gli importi"],
      slips: [],
    });
  });

  it("finds what is still in the draft, also when the AI didn't list it", () => {
    const text = draft("- Scrivi a ferraris  trasporti da appunti-chiamata.docx, e a info@ferraris.example");
    expect(checkLeftOut(text, entries, task, ["appunti-chiamata.docx", "prezzi.xlsx"], "")).toEqual({
      leftOut: ["gli importi"],
      slips: ["Ferraris Trasporti", "appunti-chiamata.docx", "info@ferraris.example"],
    });
  });

  it("sees a name through its formatting, and a short amount of money", () => {
    const listed = [...entries, { what: "l'acconto", values: ["600 €"] }, { what: "i giorni", values: ["30"] }];
    const text = draft("- Per Ferraris **Trasporti** chiedi 600 € entro 30 giorni");
    expect(checkLeftOut(text, listed, `${task} Acconto di 600 € entro 30 giorni`, [], "")).toEqual({
      leftOut: ["gli importi", "i giorni"],
      slips: ["Ferraris Trasporti", "600 €"],
    });
  });

  it("doesn't take a word inside another, or one the user asked to keep, for a slip", () => {
    expect(checkLeftOut(draft("- Prepara la ferraristrasporti"), entries, task, [], "").slips).toEqual([]);
    expect(
      checkLeftOut(
        draft("- Per Ferraris Trasporti, tre opzioni"),
        entries,
        task,
        [],
        "vale solo per Ferraris Trasporti",
      ),
    ).toEqual({ leftOut: ["gli importi"], slips: [] });
  });
});

describe("the AI's answer", () => {
  it("reads the draft with its marks, and drops what isn't in shape", () => {
    const read = readFromTask(
      {
        name: "Proposte",
        when: "Quando l'utente chiede una proposta. [[m1]]",
        steps: "- Tre opzioni [[m1]]",
        similar: " s2 ",
        leftOut: [{ what: "il cliente.", values: ["Ferraris", 3] }, { what: "" }, null],
        decided: ["la validità"],
      },
      ids,
    );
    expect(read).toMatchObject({
      description: "Quando l'utente chiede una proposta.",
      steps: "- Tre opzioni",
      similar: "s2",
      leftOut: [{ what: "il cliente", values: ["Ferraris"] }],
    });
    expect(readFromTask({ name: "Proposte", when: "", steps: "[[m1]]" }, ids)).toBeNull();
    expect(readUpdate({ additions: "no" })).toBeNull();
  });
});

describe("the new lines of a skill the user has", () => {
  const SKILL = `## Prima

1. Leggi gli appunti.
2. Apri il modello.

## Prezzi

- Senza IVA.
  - Dillo sotto la tabella.
- Valida 30 giorni.

Alla fine rileggi.`;
  const add = (after: string, text: string, message = "") => ({ after, text, message });
  const kept = (before: string, next: string) => {
    const words = next.split("\n").map((l) => l.replace(/^\d+\./, "1."));
    for (const line of before.split("\n")) expect(words).toContain(line.replace(/^\d+\./, "1."));
  };

  it("numbers the lines for the AI", () => {
    expect(numberedSteps(SKILL).split("\n")[2]).toBe("L2  | 1. Leggi gli appunti.");
    expect(numberedSteps(SKILL)).toContain("L6  |   - Dillo sotto la tabella.");
  });

  it("puts each where the AI says, in the shape of its list, and marks it", () => {
    const { steps, marks } = addLines(
      SKILL,
      [add("L2", "Chiedi chi paga.", "m1"), add("L5", "- Tre opzioni.", "m2"), add("L4", "Prima i tempi.", "m9")],
      ids,
    );
    expect(steps).toBe(`## Prima

1. Leggi gli appunti.
2. Chiedi chi paga.
3. Apri il modello.

## Prezzi

- Prima i tempi.
- Senza IVA.
  - Dillo sotto la tabella.
- Tre opzioni.
- Valida 30 giorni.

Alla fine rileggi.`);
    expect(marked(steps, marks)).toEqual([
      ["2. Chiedi chi paga.", "m1"],
      ["- Prima i tempi.", null],
      ["- Tre opzioni.", "m2"],
    ]);
    kept(SKILL, steps);
  });

  it("adds a section at the end, and a line after an item under another", () => {
    const { steps } = addLines(
      SKILL,
      [add("end", "## Email"), add("end", "Breve.", "m1"), add("L6", "Anche in fondo.")],
      ids,
    );
    expect(steps).toContain("  - Dillo sotto la tabella.\n  - Anche in fondo.\n- Valida");
    expect(steps.endsWith("Alla fine rileggi.\n\n## Email\n\n- Breve.")).toBe(true);
    kept(SKILL, steps);
  });

  it("doesn't add what the skill already says", () => {
    expect(addLines(SKILL, [add("L5", "**Senza** IVA")], ids)).toEqual({ steps: SKILL, marks: [] });
  });

  it("adds a line that differs only in a number", () => {
    const { steps } = addLines("- Sconto del 10%.", [add("L1", "Sconto del 1.0%.")], ids);
    expect(steps).toBe("- Sconto del 10%.\n- Sconto del 1.0%.");
  });

  it("starts from nothing when the skill has no steps", () => {
    expect(addLines("", [add("L1", "Breve.", "m1"), add("", "Cortese.")], ids).steps.trim()).toBe(
      "- Breve.\n- Cortese.",
    );
  });

  it("keeps the space between the items of a list that has it", () => {
    expect(addLines("- Uno\n\n- Due", [add("L1", "Nuovo")], ids).steps).toBe("- Uno\n\n- Nuovo\n\n- Due");
  });
});
