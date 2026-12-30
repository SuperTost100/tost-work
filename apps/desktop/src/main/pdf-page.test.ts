/** @vitest-environment jsdom */
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import { NO_SCRIPTS, namesake, officeKind, pageSize, printable, TAKE_EDGES, takeEdges } from "./pdf-page";

// Excerpts of the HTML OfficeCLI 1.0.158 writes for each kind of file.
const DOCX = `<html><head><style>.page{}</style></head><body><div class="page-wrapper"><div class="page" data-page="1" style="width:595.3pt;min-height:841.9pt;padding:72pt 90pt 72pt 90pt;"></div></div><script>scale()</script></body></html>`;
const PPTX = `<html><head><style>:root{--slide-aspect:1.7778;--slide-design-w:960pt;--slide-design-h:540pt;}</style></head><body></body></html>`;

describe("PDF pages", () => {
  it("knows the Office kinds it can print", () => {
    expect(officeKind("/w/Proposta.DOCX")).toBe("docx");
    expect(officeKind("/w/slides.pptx")).toBe("pptx");
    expect(officeKind("/w/notes.txt")).toBeNull();
  });

  it("prints a Word file on its own page size, slides on theirs, and sheets across A4", () => {
    expect(pageSize(DOCX, "docx")).toEqual({ width: 595.3 / 72, height: 841.9 / 72 });
    expect(pageSize(PPTX, "pptx")).toEqual({ width: 960 / 72, height: 540 / 72 });
    expect(pageSize("<html></html>", "xlsx")).toEqual({ width: 11.69, height: 8.27 });
    // Without the size it expects, A4 upright.
    expect(pageSize("<html></html>", "docx")).toEqual({ width: 8.27, height: 11.69 });
  });

  it("blocks every script with a policy first in the head, and puts the fonts and print rules in the head", () => {
    const page = printable(DOCX, "docx", "@font-face{}");
    expect(page.startsWith(`<html><head>${NO_SCRIPTS}`)).toBe(true);
    expect(NO_SCRIPTS).toContain("script-src 'none'");
    expect(page).toMatch(/<style>@font-face\{\}\n[\s\S]*\.page \{ box-shadow: none[\s\S]*<\/style><\/head>/);
  });

  it("gives every sheet of a Word file its margins, and keeps a heading with what follows it", () => {
    const page = printable(DOCX, "docx", "");
    expect(page).toContain("box-decoration-break: clone");
    expect(page).toMatch(/h6 \{ break-after: avoid/);
    expect(page).toContain(".page-body > a:empty { position: absolute; }");
  });

  it("knows when two Office files would have one PDF", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-pdf-page-"));
    for (const name of ["Offerta.docx", "Offerta.pdf", "Offerta.txt", "Costi.docx", "costi.XLSX"])
      await writeFile(join(work, name), "x");
    expect(await namesake(join(work, "Offerta.docx"))).toBe(false);
    expect(await namesake(join(work, "Costi.docx"))).toBe(true);
    // The second PDF of Offerta.docx is "Offerta (2).pdf".
    expect(await namesake(join(work, "Offerta (2).docx"))).toBe(true);
  });

  it("keeps the doctype first, so the page isn't drawn in quirks mode", () => {
    const page = printable(
      `<!DOCTYPE html>\n<html lang="it">\n<head>\n<meta charset="UTF-8"></head><body></body></html>`,
      "docx",
      "",
    );
    expect(page.startsWith(`<!DOCTYPE html>\n<html lang="it">\n<head>${NO_SCRIPTS}`)).toBe(true);
  });

  it("puts the print style at the end of a head written in capitals too", () => {
    expect(printable("<HTML><HEAD><STYLE>p{}</STYLE></HEAD></HTML>", "docx", "@x{}")).toMatch(
      /<STYLE>p\{\}<\/STYLE><style>@x\{\}[\s\S]*<\/style><\/HEAD>/,
    );
  });

  it("blocks scripts in a page without a head too, after its doctype", () => {
    expect(printable("<p>Ciao</p><script>x()</script>", "docx", "").startsWith(NO_SCRIPTS)).toBe(true);
    expect(printable("<!doctype html><p>Ciao</p>", "docx", "").startsWith(`<!doctype html>${NO_SCRIPTS}`)).toBe(true);
  });
});

describe("the header and footer of a Word file's PDF", () => {
  // As OfficeCLI writes them: a page for each stretch between page breaks, whose numbers don't count the sheets.
  const edge = (kind: string, inside: string) => `<div class="doc-${kind}"><p>${inside}</p></div>`;
  const numbers = (n: number) =>
    `Pagina <span class="page-num-field">${n}</span> di <span class="num-pages-field">2</span>`;
  const show = (...pages: string[]) => {
    document.documentElement.className = "";
    document.head.innerHTML = "<style>.doc-footer { color: teal; }</style>";
    document.body.innerHTML = pages
      .map((p) => `<div class="page-wrapper"><div class="page">${p}<div class="page-body">Testo</div></div></div>`)
      .join("");
  };
  beforeEach(() => show());

  it("draws them on every sheet with Chromium's own numbers, and once only", () => {
    show(
      edge("header", "Rossi &amp; figli") + edge("footer", numbers(1)),
      edge("header", "Rossi &amp; figli") + edge("footer", numbers(2)),
    );
    const edges = takeEdges("taken");
    expect(edges?.headerTemplate).toContain("Rossi &amp; figli");
    expect(edges?.footerTemplate).toContain(
      '<p>Pagina <span class="pageNumber"></span> di <span class="totalPages"></span></p>',
    );
    expect(edges?.footerTemplate).toContain("color: teal");
    expect(document.documentElement.className).toBe("taken");
  });

  it("puts nothing in the place of the one that's missing, where Chromium would write a date", () => {
    show(edge("footer", numbers(1)));
    expect(takeEdges("taken")?.headerTemplate).toBe("<span></span>");
  });

  it("leaves the page as it is when there are none, when the pages differ, or when something in them is placed freely", () => {
    const banner = '<span style="position:absolute;top:0">Logo</span>';
    for (const pages of [
      ["", ""],
      ["", edge("header", "Offerta")],
      [edge("header", "Copertina"), edge("header", "Offerta")],
      [edge("header", banner)],
    ]) {
      show(...pages);
      expect(takeEdges("taken")).toBeNull();
      expect(document.documentElement.className).toBe("");
    }
  });

  it("runs in the page on its own, with nothing from the app", () => {
    show(edge("footer", numbers(1)));
    const page = createContext({ document, getComputedStyle: window.getComputedStyle.bind(window) });
    expect(runInContext(TAKE_EDGES, page).footerTemplate).toContain("pageNumber");
  });
});
