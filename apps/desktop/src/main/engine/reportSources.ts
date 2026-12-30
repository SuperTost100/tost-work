import { basename } from "node:path";
import JSZip from "jszip";
import {
  citedNumbers,
  goodSources,
  passagesOf,
  type Research,
  type Source,
  siteOf,
  trustOf,
} from "../../shared/research";

/*
 * The list of sources at the end of a deep research's report (#124), written by Tost Work and not by the AI: every
 * source the report cites, once, with its real address and the words it was used for. Each number in the text leads to
 * its place in the list. Done again on a report that was changed, it replaces the list it wrote before. The tables are
 * put right on the way (`tidied`).
 */

const MARK = "tw_src_";
/** Bookmark ids only have to differ from the document's own, which count up from 0. */
const MARK_ID = 9_000_000;
const REL = "rTwSource";
const RELS = "word/_rels/document.xml.rels";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** Passages under one source, and how much of each: enough to recognise it on the page. */
const PASSAGES = 3;
const PASSAGE_MAX = 260;

const WORDS = {
  it: { heading: "Fonti", read: "letto il", check: "passaggio da ricontrollare sulla pagina", locale: "it-IT" },
  en: { heading: "Sources", read: "read on", check: "passage to check on the page", locale: "en-GB" },
};

const xml = (text: string): string =>
  text
    // Characters XML can't hold would make Word refuse the whole file.
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const run = (text: string, props = ""): string =>
  `<w:r>${props && `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>`;
const SMALL = '<w:color w:val="595959"/><w:sz w:val="18"/><w:szCs w:val="18"/>';
const LINK = '<w:color w:val="0563C1"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:u w:val="single"/>';

const PARAGRAPH = /<w:p[ >](?:(?!<\/w:p>)[\s\S])*<\/w:p>/g;
const wordsOf = (part: string): string =>
  [...part.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");

/** A paragraph in a heading's style, as Word's English and Italian call them. */
const HEADED = /<w:pStyle w:val="(?:Heading|Titolo) ?\d"/;
/** What a list of sources is called, when its heading is only a line of text. */
const LIST_NAME_IT = /^(?:\d+[.)]?\s*)?(?:fonti|bibliografia|riferimenti)\b.{0,30}$/i;
const LIST_NAME = /^(?:\d+[.)]?\s*)?(?:fonti|bibliografia|riferimenti|sources|references|bibliography)\b.{0,30}$/i;

/** Whether a paragraph is an entry of a list the AI wrote. A numbered step that names a site isn't one. */
function listsSource(text: string, listed: Source[]): boolean {
  const [, open, n] = /^(\[?)(\d{1,3})[\]).].*https?:\/\//.exec(text.toLowerCase()) ?? [];
  if (!n) return false;
  const url = listed.find((s) => s.n === Number(n))?.url;
  return !!open || (!!url && siteOf(url) !== "" && text.toLowerCase().includes(siteOf(url)));
}

/** The document without the list an earlier call wrote. The links in the text stay: they lead to the new list too. */
export const without = (doc: string): string => doc.replace(PARAGRAPH, (p) => (p.includes(`w:name="${MARK}`) ? "" : p));

/** A link from a number in the text to its place in the list. */
const TO_LIST = new RegExp(`<w:hyperlink [^>]*w:anchor="${MARK}\\d+"[^>]*>([\\s\\S]*?)</w:hyperlink>`, "g");

const TABLE = /<w:tbl>(?:(?!<w:tbl>)[\s\S])*?<\/w:tbl>/g;
const ROW = /<w:tr(?:\s[^>]*)?>(?:\s*<w:tblPrEx>[\s\S]*?<\/w:tblPrEx>)?(?:\s*<w:trPr\s*\/>|\s*(<w:trPr>))?/g;
/** A character and a cell's margins, in twentieths of a point: a little more than body text takes. */
const CHAR = 125;
const MARGINS = 230;

/**
 * A table that's easy to read: no row is cut by the end of a page, and columns that were all given the same width get
 * one that fits their words, so a column of source numbers doesn't squeeze the others. Widths the AI chose stay.
 */
function tidied(table: string): string {
  const kept = table.replace(/<w:cantSplit(?:\s[^>]*)?\/>/g, "").replace(ROW, (row, props: string | undefined) => {
    if (props) return `${row}<w:cantSplit/>`;
    return `${row.replace(/\s*<w:trPr\s*\/>$/, "")}<w:trPr><w:cantSplit/></w:trPr>`;
  });
  const widths = [...table.matchAll(/<w:gridCol w:w="(\d+)"\s*\/>/g)].map((m) => Number(m[1]));
  if (widths.length < 2 || Math.max(...widths) - Math.min(...widths) > 2) return kept;
  if (/<w:(?:tcW|gridSpan|vMerge|gridBefore|gridAfter)[ />]/.test(table)) return kept;
  const rows = table.split(/<w:tr[ >]/).slice(1);
  const cells = rows.map((row) =>
    row
      .split(/<w:tc[ >]/)
      .slice(1)
      .map(wordsOf),
  );
  const columns = widths.map((_, i) => cells.map((row) => row[i] ?? ""));
  const least = columns.map(
    (c) =>
      Math.max(
        ...c
          .join(" ")
          .split(/\s+/)
          .map((w) => w.length),
      ) *
        CHAR +
      MARGINS,
  );
  const text = columns.map((c) => c.join("").length);
  const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
  const spare = sum(widths) - sum(least);
  if (spare < 0 || !sum(text)) return kept;
  let i = 0;
  return kept.replace(/(<w:gridCol w:w=")\d+/g, (_, start: string) => {
    const width = (least[i] ?? 0) + (spare * (text[i++] ?? 0)) / sum(text);
    return `${start}${Math.floor(width)}`;
  });
}

/** Makes each number that cites a listed source lead to it. A number cut across runs stays plain text. */
function linked(doc: string, listed: Set<number>): string {
  // What's already in a link is matched first and left alone.
  const parts =
    /<w:hyperlink[ >][\s\S]*?<\/w:hyperlink>|<w:r(?:\s[^>]*)?>(<w:rPr>(?:(?!<\/w:rPr>)[\s\S])*<\/w:rPr>)?<w:t(?:\s[^>]*)?>([^<]*)<\/w:t><\/w:r>/g;
  return doc.replace(parts, (whole, props: string | undefined, text: string | undefined) => {
    if (!text || !/\[\d/.test(text)) return whole;
    const plain = (t: string) => (t ? `<w:r>${props ?? ""}<w:t xml:space="preserve">${t}</w:t></w:r>` : "");
    let out = "";
    let last = 0;
    for (const cite of text.matchAll(/\[\d{1,3}(?:\s*[,;–-]\s*\d{1,3})*\]/g))
      for (const n of cite[0].matchAll(/\d+/g)) {
        if (!listed.has(Number(n[0]))) continue;
        const at = cite.index + n.index;
        out += `${plain(text.slice(last, at))}<w:hyperlink w:anchor="${MARK}${Number(n[0])}" w:history="1">${plain(n[0])}</w:hyperlink>`;
        last = at + n[0].length;
      }
    return last ? out + plain(text.slice(last)) : whole;
  });
}

function entry(research: Research, source: Source, words: (typeof WORDS)["it"]): string {
  const { n, title, url, path } = source;
  const read = `${words.read} ${new Date(source.at).toLocaleDateString(words.locale, { day: "numeric", month: "long", year: "numeric" })}`;
  const trust = trustOf(research, source);
  const place = [
    // A file's title is often its name, which says it once already.
    url ? siteOf(url) : path && basename(path) !== title && basename(path),
    read,
    ...(trust === "missing" || trust === "unopened" ? [words.check] : []),
  ];
  const quotes = [...new Set(passagesOf(source).flatMap(({ quote }) => (quote ? [quote] : [])))];
  const passages = quotes.filter((quote) => !quotes.some((other) => other !== quote && other.includes(quote)));
  const cut = (text: string) => (text.length > PASSAGE_MAX ? `${text.slice(0, PASSAGE_MAX).trimEnd()}…` : text);
  const lines = [
    run(place.filter(Boolean).join(" · "), SMALL),
    ...(url ? [`<w:hyperlink r:id="${REL}${n}" w:history="1" xmlns:r="${R}">${run(url, LINK)}</w:hyperlink>`] : []),
    ...passages.slice(0, PASSAGES).map((quote) => run(`“${cut(quote)}”`, `<w:i/><w:iCs/>${SMALL}`)),
  ];
  return `<w:p><w:pPr><w:keepLines/><w:spacing w:before="0" w:after="140"/><w:ind w:left="567" w:hanging="567"/></w:pPr><w:bookmarkStart w:id="${MARK_ID + n}" w:name="${MARK}${n}"/><w:bookmarkEnd w:id="${MARK_ID + n}"/>${run(`[${n}]`)}<w:r><w:tab/></w:r>${run(title, "<w:b/><w:bCs/>")}${lines.map((line) => `<w:r><w:br/></w:r>${line}`).join("")}</w:p>`;
}

/**
 * The report with its list of sources, or null when there's nothing to do: it cites none, or the AI wrote a list of its
 * own. The report ends with the list's heading, in its own language. One that doesn't gets it in the app's.
 */
export async function withSources(file: Uint8Array, research: Research, language: "it" | "en"): Promise<Buffer | null> {
  const zip = await JSZip.loadAsync(file);
  const given = await zip.file("word/document.xml")?.async("string");
  if (given === undefined) return null;
  const doc = without(given);
  const paragraphs = [...doc.matchAll(PARAGRAPH)].map((p) => wordsOf(p[0]).trim());
  const cited = new Set(citedNumbers(paragraphs.join("\n")));
  const listed = goodSources(research)
    .filter((s) => cited.has(s.n))
    .sort((a, b) => a.n - b.n);
  // Nothing to list any more, or a list of the AI's own: the one written before goes, and so do the links to it.
  if (!listed.length || paragraphs.some((p) => listsSource(p, listed)))
    return doc === given ? null : written(zip, doc.replace(TO_LIST, "$1"), []);
  const last = [...doc.matchAll(PARAGRAPH)].findLast((p) => wordsOf(p[0]).trim())?.[0] ?? "";
  const title = wordsOf(last).trim();
  const headed = HEADED.test(last) || LIST_NAME.test(title);
  const words = WORDS[headed ? (LIST_NAME_IT.test(title) ? "it" : "en") : language];
  // The last heading's own style, so the list's looks like the others.
  const style = [...doc.matchAll(/<w:pStyle w:val="(Heading1|Titolo1|Heading 1)"\/>/g)].at(-1)?.[1];
  const heading = headed
    ? ""
    : `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}<w:keepNext/></w:pPr><w:bookmarkStart w:id="${MARK_ID}" w:name="${MARK}0"/><w:bookmarkEnd w:id="${MARK_ID}"/>${run(words.heading, style ? "" : '<w:b/><w:sz w:val="28"/>')}</w:p>`;
  const list = listed.map((s) => entry(research, s, words)).join("");
  const close = doc.lastIndexOf("</w:body>");
  if (close < 0) return null;
  // The section's settings, when the body has its own, are its last child, and what comes after them isn't valid. The
  // ones inside a paragraph end an earlier section.
  const blocks = Math.max(...["</w:p>", "</w:tbl>", "</w:sdt>"].map((tag) => doc.lastIndexOf(tag, close)), 0);
  const settings = doc.indexOf("<w:sectPr", blocks);
  const end = settings < 0 || settings > close ? close : settings;
  const body = linked(doc.slice(0, end).replace(TABLE, tidied), new Set(listed.map((s) => s.n)));
  return written(zip, body + heading + list + doc.slice(end), listed);
}

/** The file with a new text, and the addresses its list links to. */
async function written(zip: JSZip, xmlText: string, listed: Source[]): Promise<Buffer> {
  zip.file("word/document.xml", xmlText);
  const rels =
    (await zip.file(RELS)?.async("string")) ??
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  const links = listed.flatMap(({ n, url }) =>
    url ? [`<Relationship Id="${REL}${n}" Type="${R}/hyperlink" Target="${xml(url)}" TargetMode="External"/>`] : [],
  );
  const others = rels
    .replace(new RegExp(`<Relationship [^>]*Id="${REL}\\d+"[^>]*/>`, "g"), "")
    .replace(/<Relationships([^>]*)\/>/, "<Relationships$1></Relationships>");
  zip.file(
    RELS,
    others.replace("</Relationships>", () => `${links.join("")}</Relationships>`),
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
