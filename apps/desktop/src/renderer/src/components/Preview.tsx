import type { PageViewport } from "pdfjs-dist";
import type { TextContent } from "pdfjs-dist/types/src/display/api";
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CitesContext, citeButton, useLinkedCites } from "@/lib/cites";
import { errorText } from "@/lib/errorText";
import { useT } from "@/lib/useT";
import type { FileContent, TostWorkApi } from "../../../shared/api";
import { citedParts } from "../../../shared/research";

type Loaded =
  | { kind: "html"; html: string }
  | { kind: "docx"; bytes: Uint8Array }
  | {
      kind: "table";
      rows: { id: string; cells: { id: string; text: string }[] }[];
      sheet: string;
      /** Rows left out of the preview; null when there are more but the format doesn't say how many (CSV). */
      more: number | null;
    }
  | { kind: "pdf"; bytes: Uint8Array }
  | { kind: "image"; url: string }
  | { kind: "text"; text: string }
  | { kind: "none" };

const MAX_ROWS = 200;
const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
const TEXT = new Set(["txt", "json", "log", "xml", "html", "csv-raw"]);

/**
 * What a Markdown preview keeps. Agents write these files, and so can anyone who puts a file in a project folder, so
 * the preview keeps text formatting, tables, images and links, and nothing that can style or lay out the app around
 * it: no style elements or attributes, no classes or ids that the app's own CSS would pick up, no forms. A main
 * element in the file would also be a second main landmark inside the app's own.
 */
const MARKDOWN_TAGS = [
  "p",
  "br",
  "hr",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "s",
  "del",
  "ins",
  "mark",
  "sub",
  "sup",
  "kbd",
  "code",
  "pre",
  "blockquote",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "a",
  "img",
  "table",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "details",
  "summary",
  "div",
  "span",
  // Only as a task list's box: see markdownPurifier.
  "input",
];
/** Alignment of table cells, where a numbered list starts, a task list's boxes, and what links and images need. */
const MARKDOWN_ATTRS = ["href", "src", "alt", "title", "align", "start", "colspan", "rowspan", "type", "checked"];

/**
 * A link in a preview, or in a skill shown read-only, keeps its address only when it's an absolute https one, and
 * opens in a new window, which the main process hands to the browser. Any other link, such as an empty one, one to
 * another file or to a part of the app's own page, is shown as its text and does nothing when clicked.
 */
export function keepWebLink(a: Element): void {
  if (URL.parse(a.getAttribute("href") ?? "")?.protocol === "https:") {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
    return;
  }
  for (const name of ["href", "target", "rel"]) a.removeAttribute(name);
}

let purifier: ReturnType<typeof import("dompurify").default> | undefined;
/** A DOMPurify of the preview's own, so its link hook doesn't touch the answers sanitised elsewhere in the app. */
function markdownPurifier(DOMPurify: typeof import("dompurify").default) {
  if (!purifier) {
    purifier = DOMPurify(window);
    // The one form control a preview shows is the box of a task list ("- [x] done"), and it can't be changed.
    purifier.addHook("uponSanitizeElement", (node) => {
      if (node.nodeName === "INPUT" && (node as Element).getAttribute("type") !== "checkbox")
        node.parentNode?.removeChild(node);
    });
    purifier.addHook("afterSanitizeAttributes", (node) => {
      if (node.nodeName === "A") keepWebLink(node as Element);
      if (node.nodeName === "INPUT") (node as Element).setAttribute("disabled", "");
    });
  }
  return purifier;
}

/** The class names docx-preview gives table cells for Word's conditional formatting. */
const DOCX_TABLE_CLASSES = new Set([
  "first-row",
  "last-row",
  "first-col",
  "last-col",
  "odd-col",
  "even-col",
  "odd-row",
  "even-row",
  "ne-cell",
  "nw-cell",
  "se-cell",
  "sw-cell",
]);

/**
 * Keeps a Word document that docx-preview drew into `root` to its own box. docx-preview writes the document's styles
 * as style elements with selectors and values taken from the file, so a crafted document could write a rule for any
 * element of the app. Each rule is read back through the CSS parser and nested in one @scope with no selector, which
 * reaches only the style element's parent, `root`, and what's inside it. Rules for :root, which docx-preview uses for
 * list counters, apply to `root` instead, and fonts the document embeds are dropped, since a font face would apply to
 * the whole app. Class names that aren't docx-preview's own and ids go, so the app's CSS and code don't pick up the
 * document's elements, and links keep only web addresses. The CSS of `.pv-docx` clips what's drawn to the box.
 */
export function confineDocx(root: HTMLElement): void {
  const rules: string[] = [];
  for (const style of Array.from(root.querySelectorAll("style"))) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(style.textContent ?? "");
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      rules.push(rule.selectorText === ":root" ? `:scope { ${rule.style.cssText} }` : rule.cssText);
    }
    style.remove();
  }
  for (const el of Array.from(root.querySelectorAll("*"))) {
    el.removeAttribute("id");
    const classes = Array.from(el.classList);
    const own = classes.filter((name) => name.startsWith("docx") || DOCX_TABLE_CLASSES.has(name));
    if (own.length !== classes.length) el.setAttribute("class", own.join(" "));
    if (el.localName === "a") keepWebLink(el);
  }
  const scoped = document.createElement("style");
  scoped.textContent = `@scope {\n${rules.join("\n")}\n}`;
  root.prepend(scoped);
}

/** Turns a file into something the preview can draw. Each library loads only when a file of its kind opens. */
export async function load(file: FileContent): Promise<Loaded> {
  const { ext, bytes } = file;
  if (ext === "docx") return { kind: "docx", bytes };
  if (ext === "pdf") return { kind: "pdf", bytes };
  if (ext === "xlsx" || ext === "xls" || ext === "csv" || ext === "ods") {
    const { read, utils } = await import("xlsx");
    // sheetRows stops parsing after the rows the preview shows; the sheet's full size stays in !fullref.
    const book = read(bytes, { type: "array", sheetRows: MAX_ROWS });
    const sheet = book.SheetNames[0];
    const ws = sheet ? book.Sheets[sheet] : undefined;
    if (!sheet || !ws) return { kind: "none" };
    // XLSX and XLS record their full size; CSV doesn't, so a parse that filled the limit may have stopped early.
    const fullRef = ws["!fullref"];
    const parsed = ws["!ref"] ? utils.decode_range(ws["!ref"]) : null;
    const full = fullRef ? utils.decode_range(fullRef) : null;
    const total = full ? full.e.r - full.s.r + 1 : 0;
    const filled = parsed ? parsed.e.r - parsed.s.r + 1 >= MAX_ROWS : false;
    const rows = utils.sheet_to_json<(string | number | boolean | null)[]>(ws, {
      header: 1,
      raw: false,
      blankrows: false,
    });
    // Rows and cells get ids from their position here, once, so the table can key them.
    const shown = rows.slice(0, MAX_ROWS).map((row, r) => ({
      id: `r${r}`,
      cells: Array.from(row, (cell, c) => ({ id: `r${r}c${c}`, text: cell == null ? "" : String(cell) })),
    }));
    const more = full ? Math.max(0, total - MAX_ROWS) : filled ? null : 0;
    return { kind: "table", rows: shown, sheet, more };
  }
  if (ext === "md" || ext === "markdown") {
    const [{ marked }, { default: DOMPurify }] = await Promise.all([import("marked"), import("dompurify")]);
    const html = markdownPurifier(DOMPurify).sanitize(await marked.parse(new TextDecoder().decode(bytes)), {
      ALLOWED_TAGS: MARKDOWN_TAGS,
      ALLOWED_ATTR: MARKDOWN_ATTRS,
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
    });
    return { kind: "html", html };
  }
  if (IMAGE.has(ext)) return { kind: "image", url: URL.createObjectURL(new Blob([bytes as BlobPart])) };
  if (TEXT.has(ext)) return { kind: "text", text: new TextDecoder().decode(bytes).slice(0, 200_000) };
  return { kind: "none" };
}

/** Called when a file can't be drawn, such as a damaged Word file or a PDF with a password. */
type OnError = (error: unknown) => void;

/**
 * Scales each page of a drawn Word document down to the width of its box, as a PDF's pages are. docx-preview gives a
 * page and its tables their real sizes and hides what passes the page's edge, so a page only made narrower lost the
 * last columns of its tables.
 */
export function fitPages(box: HTMLElement): void {
  const style = getComputedStyle(box);
  const room = box.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight);
  // Not laid out, as in a hidden panel or in tests: the pages keep their size until the box has one.
  if (!(room > 0)) return;
  // offsetWidth is a page's width before its own zoom. All are read first, so the browser lays the pages out once.
  const pages = Array.from(box.querySelectorAll<HTMLElement>("section.docx"), (page) => ({
    page,
    width: page.offsetWidth,
  }));
  for (const { page, width } of pages) page.style.zoom = width > room ? String(room / width) : "";
}

function Docx({ bytes, onError }: { bytes: Uint8Array; onError: OnError }) {
  const ref = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<HTMLElement | null>(null);
  useLinkedCites(ref, drawn);
  // Again when the box changes width: the window, the side panel or a hidden preview that opens.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !drawn) return;
    fitPages(el);
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => fitPages(el));
    watch.observe(el);
    return () => watch.disconnect();
  }, [drawn]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true;
    import("docx-preview")
      .then(async ({ renderAsync }) => {
        // docx-preview can't be cancelled, so it draws into a detached container that's attached only if this
        // render is still the current one.
        const staging = document.createElement("div");
        await renderAsync(bytes, staging, undefined, {
          className: "docx",
          inWrapper: false,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          ignoreFonts: true,
        });
        confineDocx(staging);
        if (!alive) return;
        el.replaceChildren(staging);
        setDrawn(staging);
      })
      .catch((err: unknown) => alive && onError(err));
    return () => {
      alive = false;
    };
  }, [bytes, onError]);
  return <div className="pv-docx" ref={ref} />;
}

/** PDF pages beyond this many are left out of the preview, with a note to open the file. */
const MAX_PAGES = 20;

/** Where a source number is on a PDF's page, in shares of the page. */
interface CitedPlace {
  n: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The source numbers written on a PDF's page. pdf.js gives a line's box and not each letter's, so a number's place in it
 * goes by its share of the line's letters: near enough to click.
 */
export function citedPlaces(content: TextContent, viewport: PageViewport): CitedPlace[] {
  return content.items.flatMap((item) => {
    if (!("str" in item) || !item.str.includes("[")) return [];
    const [x = 0, y = 0] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
    const width = (item.width * viewport.scale) / viewport.width / item.str.length;
    const height = (item.height * viewport.scale) / viewport.height;
    let at = 0;
    return citedParts(item.str, () => true).flatMap((part) => {
      const letters = "n" in part ? String(part.n).length : part.text.length;
      const from = at;
      at += letters;
      // The brackets on both sides are part of what's clicked.
      return "n" in part
        ? [
            {
              n: part.n,
              left: x / viewport.width + (from - 1) * width,
              top: y / viewport.height - height,
              width: (letters + 2) * width,
              height: height * 1.25,
            },
          ]
        : [];
    });
  });
}

function Pdf({ bytes, onError }: { bytes: Uint8Array; onError: OnError }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(0);
  // The source numbers of a deep research (#124) lie over the page, which is a picture, as buttons.
  const cites = useContext(CitesContext);
  const [pages, setPages] = useState<{ sheet: HTMLElement; marks: CitedPlace[] }[]>([]);
  useEffect(() => {
    if (!cites) return;
    for (const { sheet, marks } of pages) {
      for (const old of sheet.querySelectorAll("button.cite")) old.remove();
      for (const { n, ...box } of marks) {
        const label = cites.label(n);
        if (label === null) continue;
        const button = citeButton(n, label, cites);
        for (const [side, share] of Object.entries(box)) button.style.setProperty(side, `${share * 100}%`);
        sheet.append(button);
      }
    }
  }, [cites, pages]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let alive = true;
    void (async () => {
      const pdfjs = await import("pdfjs-dist");
      const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      // pdf.js takes ownership of the buffer it gets, so it gets a copy.
      const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
      // A newer PDF may have rendered meanwhile; an old load must not clear it.
      if (!alive) return;
      el.replaceChildren();
      setPages([]);
      setMore(Math.max(0, doc.numPages - MAX_PAGES));
      for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
        const page = await doc.getPage(n);
        if (!alive) return;
        const viewport = page.getViewport({ scale: 1.4 });
        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const sheet = document.createElement("div");
        sheet.className = "sheet";
        sheet.append(canvas);
        el.appendChild(sheet);
        await page.render({ canvas, viewport }).promise;
        const marks = citedPlaces(await page.getTextContent(), viewport);
        if (alive && marks.length) setPages((now) => [...now, { sheet, marks }]);
      }
    })().catch((err: unknown) => alive && onError(err));
    return () => {
      alive = false;
    };
  }, [bytes, onError]);
  return (
    <>
      <div className="pv-pdf" ref={ref} />
      {more > 0 && <p className="pv-note">{t("preview.morePages", { n: String(more) })}</p>}
    </>
  );
}

function Html({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = html;
  }, [html]);
  return <div className="pv-md" ref={ref} />;
}

export function Preview({
  api,
  taskId,
  path,
  version,
  writing = false,
}: {
  api: TostWorkApi;
  taskId: string;
  path: string;
  version: string;
  /** The agent is at work, so a missing file is one being rewritten, not one that's gone. */
  writing?: boolean;
}) {
  const t = useT();
  // `file` and `version` say what's on screen, so a missing file never keeps another file's preview.
  const [state, setState] = useState<{
    loaded?: Loaded;
    file?: string;
    version?: string;
    error?: string;
    missing?: boolean;
  }>({});
  // `version` changes whenever the task does, so a file being written is read again. The previous preview stays on
  // screen until the new one is ready. Each run of the effect owns its read: once a newer run replaces it, even one
  // for the same file and version, its result is dropped.
  useEffect(() => {
    const file = `${taskId}|${path}`;
    let current = true;
    api.files
      .read(taskId, path)
      .then((content) => (content ? load(content) : null))
      .then((loaded) => {
        if (!current) {
          if (loaded?.kind === "image") URL.revokeObjectURL(loaded.url);
          return;
        }
        // A missing file keeps the last preview on screen, if it's the same file, until the file is back.
        if (!loaded)
          setState((s) =>
            s.file === file ? { loaded: s.loaded, file, version: s.version, missing: true } : { file, missing: true },
          );
        else setState({ loaded, file, version });
      })
      .catch((e: unknown) => current && setState({ error: errorText(e), file }));
    return () => {
      current = false;
    };
  }, [api, taskId, path, version]);

  // An image's URL lives as long as it's on screen: it goes when the next preview replaces it, or on unmount.
  const shown = state.loaded?.kind === "image" ? state.loaded.url : undefined;
  useEffect(() => {
    if (!shown) return;
    return () => URL.revokeObjectURL(shown);
  }, [shown]);

  // A file that loaded but can't be drawn shows the same message as one that couldn't be read.
  const failed = useCallback((err: unknown) => setState((s) => ({ error: errorText(err), file: s.file })), []);

  // Only what belongs to the file on screen: after a switch, the last file's preview, error or message isn't shown
  // under the new name while the new one loads.
  const mine = state.file === `${taskId}|${path}`;
  const loaded = mine ? state.loaded : undefined;
  const error = mine ? state.error : undefined;
  const missing = mine ? state.missing : undefined;
  if (error) return <p className="pv-note">{error}</p>;
  if (missing && (!loaded || !writing))
    return <p className="pv-note">{t(writing ? "preview.notYet" : "preview.missing")}</p>;
  if (!loaded) return <p className="pv-note">{t("preview.loading")}</p>;
  switch (loaded.kind) {
    case "docx":
      return <Docx bytes={loaded.bytes} onError={failed} />;
    case "pdf":
      return <Pdf bytes={loaded.bytes} onError={failed} />;
    case "html":
      return <Html html={loaded.html} />;
    case "image":
      return <img className="pv-img" src={loaded.url} alt="" />;
    case "text":
      return <pre className="pv-text">{loaded.text}</pre>;
    case "table":
      return (
        <div className="pv-table">
          <table className="tbl">
            <tbody>
              {loaded.rows.map((row) => (
                <tr key={row.id}>
                  {row.cells.map((cell) => (
                    <td key={cell.id}>{cell.text}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {loaded.more === null ? (
            <p className="pv-note">{t("preview.moreRowsUnknown")}</p>
          ) : (
            loaded.more > 0 && <p className="pv-note">{t("preview.moreRows", { n: String(loaded.more) })}</p>
          )}
        </div>
      );
    default:
      return <p className="pv-note">{t("preview.none")}</p>;
  }
}
