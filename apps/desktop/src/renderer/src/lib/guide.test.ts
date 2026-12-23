import { describe, expect, it } from "vitest";
import { FIGURES } from "@/components/GuideFigure";
import { GUIDE_HELP } from "@/components/GuideHelp";
import { GUIDE_GROUPS, type GuideBlock, type GuideInline, parseGuide } from "../../../shared/guide";
import type { Language } from "../../../shared/i18n";
import { SECTION_LEVEL } from "../../../shared/model";
import { SHORTCUTS } from "../../../shared/shortcuts";
import { GUIDE_SOURCES } from "./guide";

const LANGUAGES: Language[] = ["it", "en"];
const ENTRIES = GUIDE_GROUPS.flatMap((g) => g.articles);
const files = LANGUAGES.flatMap((lang) =>
  Object.entries(GUIDE_SOURCES[lang]).map(([id, text]) => ({ lang, id, name: `${lang}/${id}.md`, text })),
);
const both = Object.keys(GUIDE_SOURCES.it).filter((id) => GUIDE_SOURCES.en[id] !== undefined);
const read = (lang: Language, id: string) => parseGuide(GUIDE_SOURCES[lang][id] ?? "");

/** Every part of an article, those inside its steps too. */
const parts = (blocks: GuideBlock[]): GuideBlock[] =>
  blocks.flatMap((b) => (b.kind === "steps" ? [b, ...b.steps.flatMap((s) => parts(s.body))] : [b]));
const inlines = (lede: GuideInline[], blocks: GuideBlock[]): GuideInline[] => [
  ...lede,
  ...parts(blocks).flatMap((b) =>
    b.kind === "paragraph" || b.kind === "tip" ? b.text : b.kind === "list" ? b.items.flatMap((i) => i.text) : [],
  ),
];
const links = (lang: Language, id: string) => {
  const { lede, blocks, next } = read(lang, id);
  return [
    ...inlines(lede, blocks).flatMap((i) => (i.kind === "link" ? [`${i.article}#${i.at ?? ""}`] : [])),
    ...(next?.links ?? []).map((l) => `${l.article}#${l.at ?? ""}`),
  ];
};
const headings = (lang: Language, id: string) => {
  const { blocks, next } = read(lang, id);
  return [...blocks.flatMap((b) => (b.kind === "heading" ? [b.id] : [])), ...(next ? ["next"] : [])];
};

describe("the guide's list", () => {
  it("names each article once, in both languages, with a section the app has", () => {
    expect(new Set(ENTRIES.map((a) => a.id)).size).toBe(ENTRIES.length);
    for (const a of ENTRIES) {
      expect(a.title.it && a.title.en && a.find.it && a.find.en, a.id).toBeTruthy();
      if (a.section) expect(Object.keys(SECTION_LEVEL)).toContain(a.section);
    }
  });

  // Make this one strict once every article is written: `expect(missing).toEqual([])`.
  it("says which articles aren't written yet", ({ annotate }) => {
    const missing = ENTRIES.flatMap(({ id }) =>
      LANGUAGES.filter((lang) => GUIDE_SOURCES[lang][id] === undefined).map((lang) => `${lang}/${id}.md`),
    );
    if (missing.length) void annotate(`Missing from resources/guide: ${missing.join(", ")}`);
    expect(missing.length).toBeLessThan(ENTRIES.length * LANGUAGES.length);
  });

  it("has every file in the list", () => {
    expect(files.filter((f) => !ENTRIES.some((a) => a.id === f.id)).map((f) => f.name)).toEqual([]);
  });
});

describe.each(files)("$name", ({ lang, id, text }) => {
  const article = parseGuide(text);

  it("uses only the parts the README describes, under the title of the list", () => {
    expect(article.problems).toEqual([]);
    expect(article.title).toBe(ENTRIES.find((a) => a.id === id)?.title[lang]);
  });

  it("links only to articles of the list and headings they have", () => {
    for (const link of links(lang, id)) {
      const [to = "", at] = link.split("#");
      expect(ENTRIES.map((a) => a.id)).toContain(to);
      // An article that isn't written yet has no headings to check.
      if (at && GUIDE_SOURCES[lang][to] !== undefined) expect(headings(lang, to), link).toContain(at);
    }
  });

  it("shows only figures the app draws, and names only shortcuts the app has", () => {
    for (const b of parts(article.blocks)) if (b.kind === "figure") expect(Object.keys(FIGURES)).toContain(b.name);
    const combos = SHORTCUTS.flatMap((g) => g.rows).flatMap(({ keys, more }) => [
      ...(typeof keys === "string" ? [keys] : [keys.mac, keys.other]),
      ...(more ? [more.keys] : []),
    ]);
    for (const i of inlines(article.lede, article.blocks)) if (i.kind === "key") expect(combos).toContain(i.text);
  });
});

it.each(both)("%s has the same parts in both languages", (id) => {
  const shape = (lang: Language) => {
    const { blocks } = read(lang, id);
    const of = (list: GuideBlock[]): unknown[] =>
      list.map((b) => {
        if (b.kind === "steps") return b.steps.map((s) => [s.systems, s.level, of(s.body)]);
        if (b.kind === "list") return b.items.map((i) => [i.systems, i.level]);
        if (b.kind === "paragraph") return [b.kind, b.systems, b.level];
        return b.kind === "figure" ? b.name : b.kind === "open" ? b.place : b.kind === "heading" ? b.id : b.kind;
      });
    return { blocks: of(blocks), headings: headings(lang, id), links: links(lang, id).sort() };
  };
  expect(shape("en")).toEqual(shape("it"));
});

it("has a heading for each link the app shows where the user is stuck", () => {
  for (const help of Object.values(GUIDE_HELP)) {
    expect(ENTRIES.map((a) => a.id)).toContain(help.article);
    if (!("at" in help)) continue;
    for (const lang of LANGUAGES)
      if (GUIDE_SOURCES[lang][help.article] !== undefined) expect(headings(lang, help.article)).toContain(help.at);
  }
});
