import { citedNumbers, goodSources, passagesOf, type Research } from "../../shared/research";

/*
 * Looks in a deep research's report for figures that aren't in the passages of the sources cited beside them (#124).
 * It can't tell a wrong figure from one the AI worked out or put in other words ("two million"), so it only makes a
 * list for the AI to go through once before it hands the report over.
 */

/** A number as it's written in Italian, English and other European texts: 1.250,50 or 1,250.50 or 1 250. */
const FIGURE = /\d+(?:[.,'’\u00a0\u202f ]\d{3}(?!\d))*(?:[.,]\d+)?/g;
const DATE_AFTER = /^(?:º|°|st|nd|rd|th)?\.?\s+(?:de\s+)?\p{L}+\.?\s+(?:de\s+)?(?:19|20)\d\d/u;
const MOST = 12;
const YEAR = /^20\d\d$/;
const LEFT_OUT_MOST = 8;

/** The same amount always as the same text: no thousands marks, a dot before the decimals, no zeros at their end. */
export function figureKey(written: string): string {
  // After a lone zero the mark is always the decimals': 0,250 is a quarter, not two hundred and fifty.
  const cut = /^0[.,](\d+)$/.exec(written) ?? /[.,](\d{1,2}|\d{4,})$/.exec(written);
  const whole = (cut?.[1] ? written.slice(0, -cut[1].length) : written).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const decimals = (cut?.[1] ?? "").replace(/0+$/, "");
  return decimals ? `${whole}.${decimals}` : whole;
}

const figuresIn = (text: string): { key: string; written: string; index: number }[] =>
  [...text.matchAll(FIGURE)].map((m) => ({ key: figureKey(m[0]), written: m[0], index: m.index }));

/** Whether a figure says something to check: small counts, years and days of the month are everywhere. */
function tells(line: string, { key, written, index }: { key: string; written: string; index: number }): boolean {
  if (/^(?:19|20)\d\d$/.test(written)) return false;
  if (DATE_AFTER.test(line.slice(index + written.length))) return false;
  return Number(key) >= 10 || key.includes(".") || /^\s*%/.test(line.slice(index + written.length));
}

export interface LooseFigure {
  written: string;
  sources: number[];
  /** The words around it, to find it by. */
  near: string;
}

/** The figures of a report that no source cited in the same sentence, or table row, has in its passages. */
export function looseFigures(research: Research, text: string): LooseFigure[] {
  const known = new Map(
    goodSources(research).map((s) => [
      s.n,
      new Set([s.title, ...passagesOf(s).map((p) => p.quote)].flatMap((words) => figuresIn(words).map((f) => f.key))),
    ]),
  );
  const loose: LooseFigure[] = [];
  for (const line of text.split("\n")) {
    // A list of sources the AI wrote itself: its figures are the numbers, the dates and the addresses.
    if (/^\s*\[\d{1,3}\]\s(?!.*\[\d)/.test(line) || /https?:\/\//.test(line)) continue;
    for (const sentence of line.split(/(?<=[.!?\]])\s+(?=\p{Lu})/u)) {
      const sources = citedNumbers(sentence).filter((n) => known.has(n));
      if (!sources.length) continue;
      const words = sentence.replace(/\[[\d\s,;–-]+\]/g, (cite) => " ".repeat(cite.length));
      for (const figure of figuresIn(words)) {
        if (!tells(words, figure) || sources.some((n) => known.get(n)?.has(figure.key))) continue;
        loose.push({
          written: figure.written,
          sources,
          near: sentence.slice(Math.max(0, figure.index - 40), figure.index + figure.written.length + 30).trim(),
        });
        if (loose.length >= MOST) return loose;
      }
    }
  }
  return loose;
}

/** Passages the AI kept for the figures and dates in them, which its report left out. */
export function leftOut(research: Research, text: string): string[] {
  const cited = new Set(citedNumbers(text));
  const said = new Set(figuresIn(text).map((f) => f.key));
  const out: string[] = [];
  for (const source of goodSources(research).filter((s) => cited.has(s.n)))
    for (const { quote } of passagesOf(source)) {
      const missing = figuresIn(quote).filter((f) => (tells(quote, f) || YEAR.test(f.written)) && !said.has(f.key));
      const at = missing[0]?.index;
      if (at === undefined) continue;
      const near = quote.slice(Math.max(0, at - 80), at + 120).trim();
      out.push(`[${source.n}] "${near}"`);
      if (out.length >= LEFT_OUT_MOST) return out;
    }
  return out;
}

/**
 * What the AI hears once before its report counts as done: to read it as the person who asked. Without it a report can
 * tell its reader to look up the very date or limit they asked for.
 */
export function readBack(research: Research, text: string, hasTable: boolean): string {
  const { plan, wrapUp } = research;
  const look = wrapUp
    ? "say plainly that it wasn't found"
    : plan?.web
      ? "open the page that has it and write what it says"
      : "open the file that has it and write what it says";
  const facts = leftOut(research, text);
  return [
    "Read the report once more as the person who asked for it, and put right what you find. Tost Work asks this once.",
    `- Take the request apart: what it asks to know, one thing at a time, such as how much, by when, which one and what to do. Each needs its answer in the report itself, with the amount, the date, the limit or the name, and the first page gives the ones that matter most. Where the report tells the reader to check, confirm or watch something that a law, an office or a seller has published, ${look}. Leave to the reader only what depends on facts about them that you don't have, and say which.`,
    ...(plan?.web && !wrapUp
      ? [
          "- Where the report says that a sum the reader needs can't be done without their data, such as a total cost or when an expense pays for itself, do it: search for the typical figures it takes, name them, and give a low, a typical and a high case and the point where the answer changes. Where it names a cost and no amount, search for its usual range and give it.",
        ]
      : []),
    ...(hasTable
      ? []
      : [
          "- There's no table. When the request is about prices, offers, dates, limits or duties, put one right after the answer: a line for each, with the figure or date, what it covers or asks for, who it's for and the source's number. Dates go in order.",
        ]),
    ...(facts.length
      ? [
          `- You kept these passages for a figure or a date that the report doesn't give. Put in the ones the reader needs, and leave the others:\n${facts.map((f) => `  - ${f}`).join("\n")}`,
        ]
      : []),
    "Then report the file again.",
  ].join("\n");
}

/** What the AI hears about them, once for each report. */
export const looseNote = (loose: LooseFigure[]): string =>
  `Check these figures before you finish, because the passages you kept for the sources beside them don't have them:\n${loose
    .map(({ written, sources, near }) => `- ${written} [${sources.join(", ")}]: "…${near}…"`)
    .join(
      "\n",
    )}\nFor each one: if the page says it, call add_source again with the passage that has it. If you worked it out, say so in the report with the figures it starts from. If it's wrong or no source says it, correct it. One that's only written in another way is fine. Then report the file again.`;
