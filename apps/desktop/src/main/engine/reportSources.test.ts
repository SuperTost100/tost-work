/** @vitest-environment node */

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { expect, it } from "vitest";
import { applyResearch, newResearch, planFrom, type ResearchChange, startedResearch } from "../../shared/research";
import { withSources } from "./reportSources";
import { wordText } from "./research";

const AT = "2026-12-30T10:00:00.000Z";
const plan = planFrom({ questions: ["Prices"] });
if (!plan) throw new Error("no plan");
const source = (url: string, title: string, quote: string): ResearchChange => ({
  kind: "source",
  source: { url, title, quote, check: "found" },
});
const research = [
  source("https://example.org/a?x=1&y=2", 'Listino "A" & figli', "Costa 1.250 euro"),
  source("https://example.org/b", "Bando", "Copre il 70%"),
  source("https://example.org/c", "Mai citata", "Altro"),
].reduce((r, change) => applyResearch(r, change, AT), startedResearch({ ...newResearch(), plan }, plan, AT));

const p = (text: string, style = "") =>
  `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}" /></w:pPr>`}<w:r><w:rPr><w:b /></w:rPr><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
async function docx(body: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "word/document.xml",
    `<w:document><w:body>${body}<w:sectPr><w:pgSz w:w="1" /></w:sectPr></w:body></w:document>`,
  );
  zip.file(
    "word/_rels/document.xml.rels",
    '<Relationships xmlns="x"><Relationship Id="rId1" Target="styles.xml"/></Relationships>',
  );
  return zip.generateAsync({ type: "nodebuffer" });
}
async function read(file: Buffer) {
  const zip = await JSZip.loadAsync(file);
  const part = async (name: string) => (await zip.file(name)?.async("string")) ?? "";
  const dir = await mkdtemp(join(tmpdir(), "tw-sources-"));
  try {
    await writeFile(join(dir, "r.docx"), file);
    return {
      doc: await part("word/document.xml"),
      rels: await part("word/_rels/document.xml.rels"),
      text: (await wordText(join(dir, "r.docx"), true)) ?? "",
    };
  } finally {
    await rm(dir, { recursive: true });
  }
}

it("lists the sources a report cites under its heading, and links each number to its place", async () => {
  const file = await withSources(
    await docx(p("Costa 1.250 euro [1, 2] e poco altro [9].") + p("Fonti", "Heading1")),
    research,
    "en",
  );
  const { doc, rels, text } = await read(file as Buffer);
  expect(text).toContain("Fonti\n[1]Listino");
  expect(text).toContain("example.org · letto il 30 dicembre 2026");
  expect(text).toContain("“Costa 1.250 euro”");
  expect(text).not.toContain("Mai citata");
  expect(text.startsWith("Costa 1.250 euro [1, 2] e poco altro [9].")).toBe(true);
  expect(doc.match(/w:anchor="tw_src_\d"/g)).toEqual(['w:anchor="tw_src_1"', 'w:anchor="tw_src_2"']);
  expect(rels).toContain('Target="https://example.org/a?x=1&amp;y=2" TargetMode="External"');
  expect(rels).toContain('Id="rId1"');
  // The section's settings stay the last thing in the body.
  expect(doc).toMatch(/<\/w:p><w:sectPr><w:pgSz w:w="1" \/><\/w:sectPr><\/w:body>/);
});

it("replaces its own list when the report changed", async () => {
  const first = (await withSources(await docx(p("Uno [1].") + p("Sources", "Heading1")), research, "it")) as Buffer;
  const zip = await JSZip.loadAsync(first);
  const doc = (await zip.file("word/document.xml")?.async("string")) ?? "";
  zip.file("word/document.xml", doc.replace("<w:body>", `<w:body>${p("Due [2].")}`));
  const again = await read(
    (await withSources(await zip.generateAsync({ type: "nodebuffer" }), research, "it")) as Buffer,
  );
  expect(again.text.match(/Listino/g)).toHaveLength(1);
  expect(again.text.match(/Sources/g)).toHaveLength(1);
  expect(again.text).toContain("[2]Bando");
  expect(again.rels.match(/rTwSource/g)).toHaveLength(2);
  expect(again.doc.match(/w:anchor="tw_src_1"/g)).toHaveLength(1);
});

it("takes its list and its heading away when the report cites nothing any more", async () => {
  const file = (await withSources(await docx(p("Uno [1].")), research, "it")) as Buffer;
  const zip = await JSZip.loadAsync(file);
  const doc = (await zip.file("word/document.xml")?.async("string")) ?? "";
  zip.file("word/document.xml", doc.replace(/<w:p><w:r>.*?<\/w:p>/, p("Niente.")));
  const after = await read(
    (await withSources(await zip.generateAsync({ type: "nodebuffer" }), research, "it")) as Buffer,
  );
  expect(after.text).toBe("Niente.\n");
  expect(after.rels).not.toContain("rTwSource");
});

it("keeps an address with signs that mean something in a replacement", async () => {
  const odd = applyResearch(
    research,
    { kind: "source", source: { url: "https://example.org/?q=$&x=$$1", title: "Prezzi", quote: "Costa 9 euro" } },
    AT,
  );
  const { rels } = await read((await withSources(await docx(p("Quattro [4].")), odd, "it")) as Buffer);
  expect(rels).toContain('Target="https://example.org/?q=$&amp;x=$$1" TargetMode="External"/></Relationships>');
});

it("says a file's name once, and leaves out a passage that's part of another", async () => {
  const add = (r: typeof research, quote: string) =>
    applyResearch(
      r,
      { kind: "source", source: { path: "/home/giulia/Alpi/offerta.txt", title: "offerta.txt", quote } },
      AT,
    );
  const own = add(add(research, "Scatola a 0,84 euro. Consegna in 6 giorni."), "Consegna in 6 giorni.");
  const { text } = await read(
    (await withSources(await docx(p("In 6 giorni [4].") + p("Fonti", "Heading1")), own, "it")) as Buffer,
  );
  expect(text.match(/offerta\.txt/g)).toHaveLength(1);
  expect(text.match(/Consegna in 6 giorni/g)).toHaveLength(1);
});

it("adds a heading when there's none, and leaves alone a report that needs no list", async () => {
  const bare = await read((await withSources(await docx(p("Costa 1.250 euro [1].")), research, "it")) as Buffer);
  expect(bare.text).toContain("[1].\nFonti\n[1]Listino");
  expect(await withSources(await docx(p("Niente fonti.")), research, "it")).toBeNull();
  expect(
    await withSources(await docx(p("Uno [1].") + p("[1] Listino, https://example.org/a")), research, "it"),
  ).toBeNull();
  expect(
    await withSources(await docx(p("Uno [1].") + p("1. Listino, https://EXAMPLE.org/a")), research, "it"),
  ).toBeNull();
});

it("doesn't take a step that names a site for a list, nor any short last line for its heading", async () => {
  const text = async (body: string) =>
    (await read((await withSources(await docx(body), research, "it")) as Buffer)).text;
  const steps = p("Costa 1.250 euro [1].") + p("1. Registrati su https://portale.example.net/imprese");
  expect(await text(steps)).toContain("imprese\nFonti\n[1]Listino");
  expect(await text(p("Costa 1.250 euro [1].") + p("70%"))).toContain("70%\nFonti\n[1]Listino");
  // Under another name, or as plain text, the heading it has is enough.
  expect(await text(p("Costa 1.250 euro [1].") + p("Bibliografia"))).toMatch(
    /Bibliografia\n\[1\]Listino[\s\S]*letto il/,
  );
  expect(await text(p("Coûte 1.250 euro [1].") + p("Origine", "Heading1"))).toContain("Origine\n[1]Listino");
});

it("keeps a table's rows whole and gives its columns room for their words, once", async () => {
  const cell = (text: string) => `<w:tc><w:tcPr><w:shd w:val="clear" /></w:tcPr>${p(text)}</w:tc>`;
  const table = (widths: number[], first = "<w:tr><w:trPr><w:tblHeader /></w:trPr>") =>
    `<w:tbl><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}" />`).join("")}</w:tblGrid>${first}${cell("Fonte")}${cell("Offerta")}</w:tr><w:tr>${cell("[1]")}${cell("Una giornata in azienda per dieci persone, con i materiali")}</w:tr></w:tbl>`;
  const made = async (body: string) =>
    (await withSources(await docx(body + p("Fonti", "Heading1")), research, "it")) as Buffer;
  const first = await made(table([4000, 4000]));
  const { doc } = await read(first);
  const widths = (d: string) => [...d.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => Number(m[1]));
  const [narrow = 0, wide = 0] = widths(doc);
  expect(narrow).toBeLessThan(1500);
  expect(narrow + wide).toBeGreaterThan(7990);
  expect(narrow + wide).toBeLessThanOrEqual(8000);
  expect(doc.match(/<w:cantSplit\/>/g)).toHaveLength(2);
  expect(doc).toMatch(/<w:trPr><w:cantSplit\/><w:tblHeader \/><\/w:trPr>/);
  // A second time changes nothing more, and widths that somebody chose stay.
  expect((await read((await withSources(first, research, "it")) as Buffer)).doc).toBe(doc);
  expect(widths((await read(await made(table([1000, 7000])))).doc)).toEqual([1000, 7000]);
});

it("takes away the links to its list when the AI writes one of its own", async () => {
  const first = (await withSources(await docx(p("Uno [1].")), research, "it")) as Buffer;
  const zip = await JSZip.loadAsync(first);
  const text = (await zip.file("word/document.xml")?.async("string")) ?? "";
  zip.file("word/document.xml", text.replace("<w:sectPr>", `${p("[1] Listino, https://example.org/a")}<w:sectPr>`));
  const { doc, text: words } = await read(
    (await withSources(await zip.generateAsync({ type: "nodebuffer" }), research, "it")) as Buffer,
  );
  expect(words).toBe("Uno [1].\n[1] Listino, https://example.org/a\n");
  expect(doc).not.toContain("tw_src_");
});

it("puts the list among the body's paragraphs, whatever sections the report has", async () => {
  const section = '<w:p><w:pPr><w:sectPr><w:pgSz w:w="2" /></w:sectPr></w:pPr></w:p>';
  const body = async (xml: string) => {
    const zip = await JSZip.loadAsync(await docx(""));
    zip.file("word/document.xml", `<w:document><w:body>${xml}</w:body></w:document>`);
    return (await read((await withSources(await zip.generateAsync({ type: "nodebuffer" }), research, "it")) as Buffer))
      .doc;
  };
  // No settings of the body's own, which Word allows.
  expect(await body(p("Uno [1].") + section)).toMatch(
    /<\/w:sectPr><\/w:pPr><\/w:p><w:p>[\s\S]*Listino[\s\S]*<\/w:p><\/w:body>/,
  );
  // Settings that keep the ones from before a tracked change.
  const changed = '<w:sectPr><w:pgSz w:w="1" /><w:sectPrChange><w:sectPr /></w:sectPrChange></w:sectPr>';
  expect(await body(p("Uno [1].") + section + changed)).toMatch(
    /Listino[\s\S]*<\/w:p><w:sectPr><w:pgSz w:w="1" \/><w:sectPrChange>/,
  );
});
