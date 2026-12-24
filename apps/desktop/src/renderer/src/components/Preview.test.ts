import { describe, expect, it } from "vitest";
import { utils, write } from "xlsx";
import { confineDocx, fitPages, load } from "./Preview";

describe("preview loading", () => {
  it("keeps empty cells so values stay in their columns", async () => {
    const book = utils.book_new();
    utils.book_append_sheet(
      book,
      utils.aoa_to_sheet([
        ["Fase", "Giorni", "Tariffa", "Totale"],
        ["Analisi", 4, 600, 2400],
        ["Totale", null, null, 9450],
      ]),
      "Prezzi",
    );
    const bytes = new Uint8Array(write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    const loaded = await load({ name: "prezzi.xlsx", ext: "xlsx", bytes });
    if (loaded.kind !== "table") throw new Error(`expected a table, got ${loaded.kind}`);
    expect(loaded.rows[2]?.cells.map((c) => c.text)).toEqual(["Totale", "", "", "9450"]);
  });

  it("reads only the rows it shows from a long sheet, and counts the rest", async () => {
    const book = utils.book_new();
    const rows = Array.from({ length: 1000 }, (_, i) => [`Row ${i + 1}`, i]);
    utils.book_append_sheet(book, utils.aoa_to_sheet(rows), "Long");
    const bytes = new Uint8Array(write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    const loaded = await load({ name: "long.xlsx", ext: "xlsx", bytes });
    if (loaded.kind !== "table") throw new Error(`expected a table, got ${loaded.kind}`);
    expect(loaded.rows).toHaveLength(200);
    expect(loaded.rows.at(-1)?.cells[0]?.text).toBe("Row 200");
    expect(loaded.more).toBe(800);
  });

  it("says a long CSV has more rows, without a count it can't know", async () => {
    const csv = Array.from({ length: 500 }, (_, i) => `Row ${i + 1},${i}`).join("\n");
    const loaded = await load({ name: "long.csv", ext: "csv", bytes: new TextEncoder().encode(csv) });
    if (loaded.kind !== "table") throw new Error(`expected a table, got ${loaded.kind}`);
    expect(loaded.rows).toHaveLength(200);
    expect(loaded.more).toBeNull();
    const short = await load({ name: "s.csv", ext: "csv", bytes: new TextEncoder().encode("a,1\nb,2") });
    expect(short.kind === "table" && short.more).toBe(0);
  });

  it("keeps a main element in Markdown out of the page, with its text, so there's one main landmark", async () => {
    const bytes = new TextEncoder().encode("<main>\n\nThe offer\n\n</main>");
    const loaded = await load({ name: "x.md", ext: "md", bytes });
    if (loaded.kind !== "html") throw new Error("expected html");
    expect(loaded.html).not.toMatch(/<main/);
    expect(loaded.html).toMatch(/The offer/);
  });

  it("sanitises Markdown written by an agent", async () => {
    const bytes = new TextEncoder().encode('# Title\n\n<img src=x onerror="alert(1)"><script>alert(2)</script>');
    const loaded = await load({ name: "x.md", ext: "md", bytes });
    if (loaded.kind !== "html") throw new Error("expected html");
    expect(loaded.html).toContain("<h1");
    expect(loaded.html).not.toMatch(/onerror|<script/);
  });

  it("keeps everything that could style or lay out the app out of a Markdown preview", async () => {
    const md = [
      "# Notes",
      "",
      "<style>aside, nav { outline: 3px solid red !important; }</style>",
      '<link rel="stylesheet" href="https://example.com/x.css"><base href="https://example.com/"><meta http-equiv="refresh" content="0">',
      '<form action="https://example.com/"><input name="q"><textarea></textarea><select><option>a</option></select><button>Send</button></form>',
      '<p style="position: fixed; inset: 0" class="btn" id="root" data-state="open" aria-hidden="true">Text</p>',
      "",
    ].join("\n");
    const loaded = await load({ name: "x.md", ext: "md", bytes: new TextEncoder().encode(md) });
    if (loaded.kind !== "html") throw new Error("expected html");
    for (const banned of ["<style", "<link", "<base", "<meta", "<form", "<input", "<textarea", "<select", "<button"])
      expect(loaded.html).not.toContain(banned);
    for (const attr of ["style=", "class=", "id=", "data-", "aria-"]) expect(loaded.html).not.toContain(attr);
    expect(loaded.html).toContain("<p>Text</p>");
  });

  it("still draws headings, lists, tables, code, quotes and images in a Markdown preview", async () => {
    const md = [
      "# Title",
      "## Part",
      "- one",
      "- two",
      "",
      "1. first",
      "",
      "| Name | Days |",
      "| :--- | ---: |",
      "| Analysis | 4 |",
      "",
      "```js",
      "const a = 1;",
      "```",
      "",
      "> A quote",
      "",
      "![Chart](data:image/png;base64,iVBORw0KGgo=)",
    ].join("\n");
    const loaded = await load({ name: "x.md", ext: "md", bytes: new TextEncoder().encode(md) });
    if (loaded.kind !== "html") throw new Error("expected html");
    for (const tag of [
      "<h1>",
      "<h2>",
      "<ul>",
      "<ol>",
      "<li>",
      "<table>",
      "<th",
      "<td",
      "<pre>",
      "<code>",
      "<blockquote>",
    ])
      expect(loaded.html).toContain(tag);
    expect(loaded.html).toContain('<td align="right">4</td>');
    expect(loaded.html).toContain('<img src="data:image/png;base64,iVBORw0KGgo=" alt="Chart">');
  });

  it("shows a task list's boxes in a Markdown preview, read-only, and no other form control", async () => {
    const md =
      '- [x] done\n- [ ] to do\n\n<input type="text" value="typed"><input type="checkbox" onclick="x()" name="n">';
    const loaded = await load({ name: "x.md", ext: "md", bytes: new TextEncoder().encode(md) });
    if (loaded.kind !== "html") throw new Error("expected html");
    const box = document.createElement("div");
    box.innerHTML = loaded.html;
    const inputs = Array.from(box.querySelectorAll("input"));
    expect(inputs.map((i) => [i.type, i.checked, i.disabled])).toEqual([
      ["checkbox", true, true],
      ["checkbox", false, true],
      ["checkbox", false, true],
    ]);
    for (const input of inputs)
      expect(input.getAttributeNames().sort()).toEqual(
        input.checked ? ["checked", "disabled", "type"] : ["disabled", "type"],
      );
  });

  it("keeps a link in a Markdown preview only when it's a web address, and opens it in the browser", async () => {
    const md = [
      "[site](https://example.com/page)",
      "[Empty link]()",
      "[panel view](index.html?x=1#panel)",
      "[hash](#panel)",
      "[plain](http://example.com/)",
      "[relative](notes/other.md)",
      "[mail](mailto:someone@example.com)",
      "[file](file:///etc/passwd)",
      '<a href="javascript:alert(1)">script</a>',
    ].join("\n\n");
    const loaded = await load({ name: "x.md", ext: "md", bytes: new TextEncoder().encode(md) });
    if (loaded.kind !== "html") throw new Error("expected html");
    const box = document.createElement("div");
    box.innerHTML = loaded.html;
    const links = Array.from(box.querySelectorAll("a"));
    expect(links.map((a) => a.textContent)).toEqual([
      "site",
      "Empty link",
      "panel view",
      "hash",
      "plain",
      "relative",
      "mail",
      "file",
      "script",
    ]);
    const [site, ...others] = links;
    expect(site?.getAttribute("href")).toBe("https://example.com/page");
    expect(site?.getAttribute("target")).toBe("_blank");
    expect(site?.getAttribute("rel")).toBe("noopener noreferrer");
    for (const a of others) expect(a.getAttributeNames(), a.textContent ?? "").toEqual([]);
  });

  it("scales each Word page that is wider than the box down to it, and leaves a narrower one alone", () => {
    const box = document.createElement("div");
    box.style.padding = "16px";
    box.innerHTML = '<section class="docx"></section><section class="docx"></section><section class="docx"></section>';
    document.body.append(box);
    const width = (el: Element | undefined, name: string, value: number) =>
      el && Object.defineProperty(el, name, { value, configurable: true });
    const pages = Array.from(box.querySelectorAll("section"));
    const zooms = () => pages.map((page) => page.style.zoom);
    for (const [i, value] of [800, 1000, 300].entries()) width(pages[i], "offsetWidth", value);
    width(box, "clientWidth", 432);
    fitPages(box);
    expect(zooms()).toEqual(["0.5", "0.4", ""]);
    // A box with no width yet changes nothing, and a wide one gives the pages their size back.
    width(box, "clientWidth", 0);
    fitPages(box);
    expect(zooms()).toEqual(["0.5", "0.4", ""]);
    width(box, "clientWidth", 1032);
    fitPages(box);
    expect(zooms()).toEqual(["", "", ""]);
    box.remove();
  });

  it("scopes a Word document's styles to its preview and keeps its links and names to itself", () => {
    const root = document.createElement("div");
    root.innerHTML = [
      "<style>p.docx_a { color: red; } aside, nav { outline: 3px solid red; } :root { counter-reset: docx-num-1-0 0; }",
      "@font-face { font-family: Inter; src: url(x.ttf); }</style>",
      '<section class="docx"><p class="docx_a btn first-row" id="root">Text',
      '<a href="https://example.com/">site</a><a href="#_Toc1">heading</a><a href="">empty</a></p></section>',
    ].join("");
    confineDocx(root);
    const styles = root.querySelectorAll("style");
    expect(styles).toHaveLength(1);
    const css = styles[0]?.textContent ?? "";
    expect(css.startsWith("@scope {")).toBe(true);
    expect(css.trimEnd().endsWith("}")).toBe(true);
    expect(css).toContain("p.docx_a");
    expect(css).toContain(":scope { counter-reset: docx-num-1-0 0; }");
    expect(css).not.toContain(":root");
    expect(css).not.toContain("@font-face");
    // The rules are nested in @scope, so `aside, nav` can only reach elements inside the preview.
    expect(css.indexOf("aside")).toBeGreaterThan(css.indexOf("@scope {"));
    const p = root.querySelector("p");
    expect(p?.getAttribute("class")).toBe("docx_a first-row");
    expect(p?.hasAttribute("id")).toBe(false);
    const [site, heading, empty] = Array.from(root.querySelectorAll("a"));
    expect(site?.getAttribute("target")).toBe("_blank");
    expect(site?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(heading?.hasAttribute("href")).toBe(false);
    expect(empty?.hasAttribute("href")).toBe(false);
  });

  it("says there's no preview for unknown kinds", async () => {
    expect((await load({ name: "deck.pptx", ext: "pptx", bytes: new Uint8Array() })).kind).toBe("none");
  });
});
