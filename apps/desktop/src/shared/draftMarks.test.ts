import { describe, expect, it } from "vitest";
import { blocksOf, type DraftMark, keysOf, moveMarks, placedMarks } from "./draftMarks";

const TEXT = `## Prima di scrivere

1. Leggi gli appunti.
2. Se non è detto, l'**assicurazione** la paga il cliente.

## La proposta

- Proponi tre opzioni.
- Metti il viaggio a parte.`;

const mark = (words: string, source: string | null = "m1", n = 0): DraftMark => ({
  key: keysOf(words)[0] ?? "",
  n,
  source,
});
const three = [mark("Proponi tre opzioni")];
/** The marked lines after an edit, as they read in the new text. */
const linesAfter = (before: string, next: string, marks: DraftMark[]) => {
  const moved = moveMarks(keysOf(before), keysOf(next), marks);
  const lines = next.split("\n");
  const blocks = blocksOf(next);
  return [...placedMarks(keysOf(next), moved).keys()].map((i) => lines[blocks[i]?.start ?? -1]);
};

describe("the lines of a draft", () => {
  it("reads the same with and without the formatting", () => {
    expect(keysOf("- Se manca, l'**assicurazione** la paga [il cliente](https://a.example).")).toEqual(
      keysOf("Se manca, l'assicurazione la paga il cliente."),
    );
    expect(keysOf("- Usa il modello caf&#233; &amp; bar&#x20;blu")).toEqual(keysOf("Usa il modello café & bar blu"));
    expect(blocksOf(TEXT).map((b) => b.kind)).toEqual(["heading", "item", "item", "heading", "item", "item"]);
  });

  it("keeps an item that goes on to the next line, and a code block, as one", () => {
    expect(keysOf("- one\n  two\n\n```\n- three\n\n- four\n```\nfive")).toEqual(["onetwo", "threefour", "five"]);
  });
});

describe("a mark", () => {
  it("follows its line while its words change", () => {
    expect(linesAfter(TEXT, TEXT.replace("tre opzioni", "tre opzioni di prezzo"), three)).toEqual([
      "- Proponi tre opzioni di prezzo.",
    ]);
  });

  it("follows its line to another place, and stays when a line comes before it", () => {
    const moved = TEXT.replace("- Proponi tre opzioni.\n", "").replace("1. Leggi", "1. Proponi tre opzioni.\n2. Leggi");
    expect(linesAfter(TEXT, moved, three)).toEqual(["1. Proponi tre opzioni."]);
    expect(linesAfter(TEXT, TEXT.replace("- Proponi", "- Una riga nuova.\n- Proponi"), three)).toEqual([
      "- Proponi tre opzioni.",
    ]);
  });

  it("goes with a line that's deleted or gives way to another, and comes back with it", () => {
    const gone = TEXT.replace("- Proponi tre opzioni.\n", "");
    expect(linesAfter(TEXT, gone, three)).toEqual([]);
    const kept = moveMarks(keysOf(TEXT), keysOf(gone), three);
    expect(linesAfter(gone, TEXT, kept)).toEqual(["- Proponi tre opzioni."]);
    expect(linesAfter(TEXT, TEXT.replace("Proponi tre opzioni", "Scrivi i prezzi senza IVA"), three)).toEqual([]);
  });

  it("stays on its own line among lines with the same words", () => {
    const twice = "- Uguale\n- Altro\n- Uguale";
    const second = [mark("Uguale", "m1", 1)];
    expect(moveMarks(keysOf(twice), keysOf("- Altro\n- Uguale"), second)).toEqual([mark("Uguale", "m1", 0)]);
    expect([...placedMarks(keysOf(twice), second).keys()]).toEqual([2]);
  });

  it("stays on one part when its line is split in two", () => {
    expect(
      linesAfter("- Proponi tre opzioni con i tempi", "- Proponi tre opzioni\n- con i tempi", [
        mark("Proponi tre opzioni con i tempi"),
      ]),
    ).toHaveLength(1);
  });
});
