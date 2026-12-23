import { describe, expect, it } from "vitest";
import { briefPlain } from "./briefText";
import {
  eachMention,
  mentionAt,
  mentionsIn,
  mentionText,
  placeMentions,
  slashed,
  textBefore,
  wholePath,
} from "./mention";

const HARD = [
  "/home/giulia/Alpi/listino 2027.xlsx",
  "/home/giulia/Alpi/Perché è così.docx",
  "/home/giulia/Alpi/bozza [v2] (finale).docx",
  "/home/giulia/Alpi/`codice`.txt",
  "/home/giulia/Alpi/@mario/@note.md",
  "/home/giulia/Alpi/__init__ *nuovo* ~x~.py",
  "/home/giulia/Alpi/Rossi & Figli.docx",
  "/home/giulia/Alpi/a&amp;b.txt",
  "/home/giulia/Alpi/100%20.txt",
  "/home/giulia/Alpi/a<b>c.txt",
  "/home/giulia/Alpi/barra\\rovescia.txt",
  "/home/giulia/Alpi/\\",
  "./Clienti/spese_ottobre.xlsx",
  "C:/Users/Giulia/Alpi/listino.xlsx",
];

describe("a file's chip in the message", () => {
  it("names the file, whatever its name holds", () => {
    for (const path of HARD) {
      const text = `Usa ${mentionText(path)}, poi (${mentionText(path)}).`;
      expect(mentionsIn(text), path).toEqual([path, path]);
      expect(mentionAt(mentionText(path))?.path).toBe(path);
    }
  });

  it("keeps the path as it is in the text the AI reads", () => {
    expect(mentionText("./Clienti/bozza [v2] di Perché @ `x`.docx")).toBe(
      "[bozza \\[v2\\] di Perché @ \\`x\\`.docx](<./Clienti/bozza [v2] di Perché @ `x`.docx>)",
    );
  });

  it("tells two files with the same name apart", () => {
    const folder = "/home/giulia/Alpi";
    const text = `${mentionText(`${folder}/2026/listino.xlsx`)} e ${mentionText(`${folder}/2027/listino.xlsx`)}`;
    expect(placeMentions(text, folder)).toBe(
      "[listino.xlsx](<./2026/listino.xlsx>) e [listino.xlsx](<./2027/listino.xlsx>)",
    );
  });

  it("leaves other links, escaped brackets and plain text as they are", () => {
    const same = [
      "[il listino](<./listino.xlsx>)",
      "[listino.xlsx](./listino.xlsx)",
      "\\[listino.xlsx](<./listino.xlsx>)",
      "[a.txt](<https://example.com/a.txt>)",
      "entro il 24/12, in Documenti/2026, a ordini@example.com, @ e /",
    ];
    for (const text of same) expect(eachMention(text, () => "X")).toBe(text);
    // An escaped backslash before the chip escapes nothing.
    expect(eachMention("\\\\[a.txt](<./a.txt>)", () => "X")).toBe("\\\\X");
  });

  it("writes a file in the task's folder from there, and any other by its whole path", () => {
    const text = `${mentionText("/home/giulia/Alpi/a.txt")} ${mentionText("/home/giulia/Alpi 2/a.txt")}`;
    expect(placeMentions(text, "/home/giulia/Alpi/")).toBe("[a.txt](<./a.txt>) [a.txt](</home/giulia/Alpi 2/a.txt>)");
    const out = mentionText("/home/giulia/Alpi/../segreti.txt");
    expect(placeMentions(out, "/home/giulia/Alpi")).toBe(out);
    // A second time changes nothing.
    expect(placeMentions(placeMentions(text, "/home/giulia/Alpi"), "/home/giulia/Alpi")).toBe(
      placeMentions(text, "/home/giulia/Alpi"),
    );
  });

  it("names a quick edit's copy, not the original", () => {
    const moved: [string, string][] = [
      ["/home/giulia/a/lettera.docx", "/tmp/q/lettera.docx"],
      ["/home/giulia/b/lettera.docx", "/tmp/q/lettera (2).docx"],
    ];
    expect(placeMentions(mentionText("/home/giulia/b/lettera.docx"), "/tmp/q", moved)).toBe(
      "[lettera (2).docx](<./lettera (2).docx>)",
    );
  });

  it("works with Windows' paths", () => {
    const path = slashed("C:\\Users\\Giulia\\Alpi\\2027\\listino.xlsx");
    expect(placeMentions(mentionText(path), "C:\\Users\\Giulia\\Alpi")).toBe("[listino.xlsx](<./2027/listino.xlsx>)");
    expect(wholePath("./2027/listino.xlsx", "C:\\Users\\Giulia\\Alpi")).toBe(path);
    expect(slashed("\\\\server\\dati\\a.txt")).toBe("//server/dati/a.txt");
    // Elsewhere a backslash is a letter like any other.
    expect(slashed("/home/a\\b")).toBe("/home/a\\b");
  });

  it("reads as the file's name in a task's title", () => {
    for (const path of HARD)
      expect(briefPlain(`Aggiorna **i prezzi** di ${mentionText(path)}`)).toBe(
        `Aggiorna i prezzi di ${path.slice(path.lastIndexOf("/") + 1)}`,
      );
  });

  it("isn't cut in two when a long message is folded", () => {
    const text = "Leggi [a.pdf](<./a.pdf>) ora";
    expect(textBefore(text, 12)).toBe("Leggi ");
    expect(textBefore(text, 26)).toBe("Leggi [a.pdf](<./a.pdf>) o");
    expect(textBefore("Leggi [a](b) ora", 8)).toBe("Leggi [a");
  });
});
