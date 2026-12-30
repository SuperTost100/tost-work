import { expect, it } from "vitest";
import { applyResearch, newResearch, planFrom, startedResearch } from "../../shared/research";
import { figureKey, leftOut, looseFigures, readBack } from "./reportFigures";

const AT = "2026-12-30T10:00:00.000Z";
const plan = planFrom({ questions: ["Prices"] });
if (!plan) throw new Error("no plan");
const research = [
  "Il corso costa € 1.250,00 + IVA a persona e dura 16 ore",
  "In-house day: £2,400.50, a 12.5% discount for groups of 20",
].reduce(
  (r, quote, i) =>
    applyResearch(r, { kind: "source", source: { url: `https://example.org/${i}`, title: "Listino", quote } }, AT),
  startedResearch({ ...newResearch(), plan }, plan, AT),
);
const loose = (text: string) => looseFigures(research, text).map((f) => f.written);

it("reads an amount the same however it's written", () => {
  for (const [a, b] of [
    ["1.250,00", "1250"],
    ["1,250", "1 250"],
    ["2.400,5", "2,400.50"],
    ["12,5", "12.50"],
    ["1.250.000", "1,250,000"],
    ["0,250", "0.25"],
  ] as const)
    expect(figureKey(a), a).toBe(figureKey(b));
  expect(figureKey("12,5")).not.toBe(figureKey("125"));
});

it("finds the figures that aren't in the passages of the sources beside them", () => {
  expect(loose("Il prezzo è di 1.250 euro per 16 ore [1]. Con lo sconto del 12,5% si scende [2].")).toEqual([]);
  expect(loose("Il prezzo è di 1.350 euro per 16 ore [1].")).toEqual(["1.350"]);
  // The right figure beside the wrong source.
  expect(loose("Il prezzo è di 1.250 euro [2]. Dura 16 ore [1].")).toEqual(["1.250"]);
  expect(loose("Giornata in azienda | 2.400,50 | 24 | [2]")).toEqual(["24"]);
});

it("leaves out what isn't a claim: small counts, years, dates, sentences with no source and the list of sources", () => {
  expect(loose("Tra i 3 corsi del 2026, letti il 30 dicembre 2026, nessuno [1].")).toEqual([]);
  expect(loose("La mia stima è di 990 euro.")).toEqual([]);
  expect(loose("[1] Listino 777, example.org, letto il 30 dicembre 2026")).toEqual([]);
  // A finding with a number in front is still one.
  for (const n of ["1.", "[1]"]) expect(loose(`${n} Costa 1.350 euro [1].`), n).toEqual(["1.350"]);
});

it("names the passages whose figures the report leaves out, only for the sources it cites", () => {
  expect(leftOut(research, "Il corso costa 1.250 euro e dura 16 ore [1].")).toEqual([]);
  expect(leftOut(research, "Il corso dura 16 ore [1].")).toEqual([expect.stringContaining("1.250,00")]);
  const rule = applyResearch(
    research,
    { kind: "source", source: { url: "https://example.org/rule", title: "Rule", quote: "Labels from 12 August 2028" } },
    AT,
  );
  expect(leftOut(rule, "New labels will be needed later [3].")).toEqual(['[3] "Labels from 12 August 2028"']);
});

it("asks for the answers themselves, and for a table only when there's none", () => {
  const web = { ...research, plan: { ...plan, web: true } };
  expect(readBack(web, "Dura 16 ore [1].", false)).toMatch(/open the page.*There's no table.*1\.250,00/s);
  expect(readBack(web, "Costa 1.250 euro per 16 ore [1].", true)).not.toMatch(/no table|You kept/);
  expect(readBack({ ...web, wrapUp: true }, "", true)).not.toContain("open the page");
  expect(readBack({ ...web, plan: { ...plan, web: false } }, "", true)).toContain("open the file");
});
