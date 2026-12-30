import { extname } from "node:path";

export type OfficeKind = "docx" | "xlsx" | "pptx";

export function officeKind(path: string): OfficeKind | null {
  const ext = extname(path).slice(1).toLowerCase();
  return ext === "docx" || ext === "xlsx" || ext === "pptx" ? ext : null;
}

/** On the print page while Chromium draws the Word file's header and footer, so they aren't drawn twice. */
const EDGES = "tost-work-edges";

/** A4, the paper Italian and European offices print on, in inches. */
const A4 = { width: 8.27, height: 11.69 };

/**
 * The PDF's page size in inches, read from the HTML OfficeCLI writes: a Word file's own page size, a deck's slide size,
 * and A4 across for a spreadsheet, whose columns run wide.
 */
export function pageSize(html: string, kind: OfficeKind): { width: number; height: number } {
  const pt = (re: RegExp) => {
    const m = html.match(re);
    return m?.[1] && m[2] ? { width: Number(m[1]) / 72, height: Number(m[2]) / 72 } : null;
  };
  if (kind === "docx") return pt(/class="page"[^>]*style="width:([\d.]+)pt;min-height:([\d.]+)pt/) ?? A4;
  if (kind === "pptx") return pt(/--slide-design-w:([\d.]+)pt;[\s\S]*?--slide-design-h:([\d.]+)pt;/) ?? A4;
  return { width: A4.height, height: A4.width };
}

/**
 * A page OfficeCLI leaves with nothing on it before a paragraph that starts a page of its own, which already starts
 * the next one: before the file's first paragraph, or after a page break. Word shows no such page. One the user left
 * empty has a paragraph of its own (`data-path`), or comes before the rest of the paragraph whose breaks made it, and
 * stays.
 */
export const LEFTOVER = `.page-wrapper:has(+ .page-wrapper):not(:has(+ .page-wrapper .page-body > p:first-child:not([data-path]))):not(:has(.page > :not(.doc-header, .doc-footer, .page-body))):not(:has(.page-body > :not(a, .wb, .we, p:not([data-path])))):not(:has(.page-body > p > :not(span:empty)))`;

/**
 * Print rules for OfficeCLI's HTML: one Word page or slide per sheet of paper, without the viewer around it.
 * OfficeCLI splits a long Word text into pages with a script, which can't run here, so the printer splits it: the
 * page's own margins go on every sheet, and a heading stays with what follows it. The empty link targets between
 * paragraphs are taken out of the flow, since a break could go after one. A tab is always 36 points wide there, so the
 * number of a research's source gets the width of the indent instead, as in Word.
 */
export function printCss(kind: OfficeKind): string {
  const common = "html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }";
  if (kind === "docx")
    return `${common}
.page-wrapper { margin: 0 !important; width: auto !important; height: auto !important; }
.page { box-shadow: none !important; border-radius: 0 !important; margin: 0 !important; transform: none !important; box-decoration-break: clone; break-after: page; }
.page-wrapper:last-child .page { break-after: auto; }
.page-body [style*="page-break-before"]:not(td *) { break-before: auto !important; }
${LEFTOVER} { display: none; }
.page-body > a:empty { position: absolute; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; break-inside: avoid; }
tr, .page-body > p:has(> a[id^="tw_src_"]) { break-inside: avoid !important; }
a[id^="tw_src_"] + span { display: inline-block; width: 28.35pt; text-indent: 0; }
a[id^="tw_src_"] + span + span > span { width: 0 !important; }
.${EDGES} .doc-header, .${EDGES} .doc-footer { display: none !important; }`;
  if (kind === "pptx")
    return `${common}
.sidebar, .sidebar-toggle, .slide-label, .toggle-zone, .file-title, .slide-notes, .page-counter { display: none !important; }
.main, .slides, .slide-list { margin: 0 !important; padding: 0 !important; gap: 0 !important; overflow: visible !important; }
.slide-container { display: block !important; width: auto !important; height: auto !important; gap: 0 !important; break-after: page; }
.slide-container:last-child { break-after: auto; }
.slide-wrapper { display: block !important; width: auto !important; }
.slide { transform: none !important; box-shadow: none !important; border-radius: 0 !important; margin: 0 !important; }`;
  return `${common}
.file-title, .sheet-tabs, .row-header, .col-header, .corner-cell, .row-header-col { display: none !important; }
.sheet-content { display: block !important; break-after: page; }
.sheet-content:last-child { break-after: auto; }`;
}

/**
 * OfficeCLI's HTML with the fonts and print rules put in, and no script allowed to run. Its viewer scripts would
 * rescale the pages, and a document's own text could hold markup. A policy at the top blocks every script and
 * event handler, which no pattern for taking scripts out can promise. The main process can still run its own code
 * in the page, to wait for the fonts.
 */
export function printable(html: string, kind: OfficeKind, fonts: string): string {
  const style = `<style>${fonts}\n${printCss(kind)}</style>`;
  // The policy goes as early as it can and the style last in the head, where it wins over the page's own. Nothing
  // goes before the doctype, which would put the page in quirks mode.
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    if (!/<\/head>/i.test(html)) return html.slice(0, at) + NO_SCRIPTS + style + html.slice(at);
    return (html.slice(0, at) + NO_SCRIPTS + html.slice(at)).replace(/<\/head>/i, (end) => style + end);
  }
  const at = /^\s*<!doctype[^>]*>/i.exec(html)?.[0].length ?? 0;
  return html.slice(0, at) + NO_SCRIPTS + style + html.slice(at);
}

export const NO_SCRIPTS = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`;

/** The header and footer of a Word file as Chromium's print templates, which it draws on every sheet. */
export interface Edges {
  headerTemplate: string;
  footerTemplate: string;
}

/**
 * Reads the header and footer of a Word file off OfficeCLI's page, and hides them there. OfficeCLI draws them once for
 * a text of any length, with the page numbers that stretch would have; a template goes on every sheet, and Chromium
 * counts the sheets. Null when there are none.
 * shortcut: a file whose pages don't all have the same ones, such as a first page without, keeps OfficeCLI's, drawn
 * once for each stretch between page breaks. So does one with something placed freely in them, such as a banner. Print
 * each stretch on its own and join the PDFs if people need those.
 *
 * It runs inside the page, so it uses nothing from outside.
 */
export function takeEdges(hidden: string): Edges | null {
  const read = (name: string) => {
    const all = [...document.querySelectorAll<HTMLElement>(`.page > .${name}`)].map((edge) => {
      const copy = edge.cloneNode(true) as HTMLElement;
      const numbers = { "page-num-field": "pageNumber", "num-pages-field": "totalPages" };
      for (const [field, counted] of Object.entries(numbers))
        for (const el of copy.querySelectorAll(`.${field}`)) {
          el.className = counted;
          el.textContent = "";
        }
      return copy;
    });
    return { all, first: all[0], at: document.querySelector<HTMLElement>(`.page > .${name}`) };
  };
  const pages = document.querySelectorAll(".page").length;
  const parts = [read("doc-header"), read("doc-footer")] as const;
  if (parts.every((p) => !p.all.length)) return null;
  for (const { all, first } of parts) {
    if (!all.length) continue;
    if (all.length !== pages || all.some((edge) => edge.innerHTML !== first?.innerHTML)) return null;
    if (first?.querySelector('[style*="position:absolute"], [style*="position: absolute"]')) return null;
  }
  // Without the page's own background, which would lie over the text of every sheet.
  const bare =
    "<style>html, body { background: none !important; margin: 0 !important; padding: 0 !important; }</style>";
  const styles = [...document.querySelectorAll("style")].map((s) => s.outerHTML).join("") + bare;
  const template = ({ first, at }: (typeof parts)[number], side: "top" | "bottom") => {
    // Chromium puts the date and the title in an empty template.
    if (!first || !at) return "<span></span>";
    const { left, right, fontFamily, fontSize, [side]: edge } = getComputedStyle(at);
    const box = document.createElement("div");
    box.className = first.className;
    box.innerHTML = first.innerHTML;
    // The fonts the app brings don't load in a template, so the ones with the same widths are named, then any plain one.
    box.style.cssText = `position:absolute;z-index:0;top:auto;bottom:auto;left:${left};right:${right};font-size:${fontSize};-webkit-print-color-adjust:exact`;
    box.style[side] = edge;
    box.style.fontFamily = `${fontFamily || "Calibri"}, Carlito, Arial, sans-serif`;
    return styles + box.outerHTML;
  };
  const edges = { headerTemplate: template(parts[0], "top"), footerTemplate: template(parts[1], "bottom") };
  document.documentElement.classList.add(hidden);
  return edges;
}

/** What the print window runs to read the header and footer. */
export const TAKE_EDGES = `(${takeEdges})(${JSON.stringify(EDGES)})`;
