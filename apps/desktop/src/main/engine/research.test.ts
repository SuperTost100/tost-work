/** @vitest-environment node */
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ApprovalRequest, FunnelEvent } from "cli-funnel";
import JSZip from "jszip";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  applyResearch,
  newResearch,
  type PassageCheck,
  planFrom,
  type Research,
  type ResearchChange,
  startedResearch,
} from "../../shared/research";
import { privateAddress, ResearchRun, usesNetwork, wordText, writesInCode } from "./research";
import { leftNote, researchPart } from "./researchText";

let root = "";
let folder = "";
beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tw-research-")));
  folder = join(root, "work");
  await mkdir(folder);
  await writeFile(join(folder, "costs.csv"), "a");
  await writeFile(join(root, "tw-secret.txt"), "a");
  await symlink(join(root, "tw-secret.txt"), join(folder, "link.txt"));
});
afterAll(() => rm(root, { recursive: true }));

const plan = planFrom({ questions: ["Prices", "Range"] });
if (!plan) throw new Error("no plan");
const running = startedResearch({ ...newResearch(), plan }, plan, "2026-12-23T14:00:00.000Z");

function start(research: Research = running) {
  const pushed: ResearchChange[] = [];
  return { run: new ResearchRun(research, folder, (c) => pushed.push(c)), pushed };
}
/** The research as the changes a run asked for leave it. */
const after = (pushed: ResearchChange[]) =>
  pushed.reduce((r, c) => applyResearch(r, c, "2026-12-23T14:05:00.000Z"), running);
const ask = (tool: string, input: unknown, id = "1") => ({ id, tool, input }) as unknown as ApprovalRequest;
const see = (event: unknown) => event as FunnelEvent;
const source = (url: string) => ({
  tool: "source" as const,
  source: { url, title: "Prices", quote: "46,200 euros", question: 1 },
});
const opened = (pushed: ResearchChange[]) => pushed.flatMap((c) => (c.kind === "opened" ? [c.url] : []));
/** What Codex prints for one call with this many searches, which listed the pages given. */
const searches = (times: number, listed: string[] = []) => ({
  method: "item/completed",
  params: {
    item: {
      type: "webSearch",
      action: { type: "search", queries: Array.from({ length: times }, (_, n) => `vans ${n}`) },
      results: listed.map((url, n) => ({ ref_id: `turn0search${n}`, url })),
    },
  },
});
const read = (run: ResearchRun, url: string) => {
  run.saw(see({ type: "tool.start", id: url, name: "WebFetch", input: { url } }));
  run.saw(see({ type: "tool.end", id: url }));
};
const docx = async (name: string, text: string) => {
  const zip = new JSZip();
  // Word cuts a number across runs when only part of it is formatted.
  zip.file(
    "word/document.xml",
    `<w:body><w:p><w:r><w:t>${text.replaceAll("[", "[</w:t></w:r><w:r><w:t>")}</w:t></w:r></w:p></w:body>`,
  );
  const path = join(folder, name);
  await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
  return path;
};

it("tells code that writes a file from code that reads it or writes another", () => {
  for (const code of [
    `python3 -c "open('costs.csv', 'w').write('b')"`,
    `python3 -c "open('/w/costs.csv', mode='a')"`,
    `open("costs.csv", encoding="utf-8", mode="r+")`,
    `Path('costs.csv').write_text('b')`,
    `df.to_csv('costs.csv', index=False)`,
    `fs.writeFileSync("./costs.csv", rows)`,
    `with pd.ExcelWriter(r'data\\costs.csv') as w:`,
  ])
    expect(writesInCode(code, "costs.csv"), code).toBe(true);
  for (const code of [
    `print(open('costs.csv').read())`,
    `open('costs.csv', 'rb')`,
    `open('costs.csv', encoding='latin-1')`,
    `pd.read_csv('costs.csv').to_csv('summary.csv')`,
    `open('old-costs.csv', 'w')`,
    `rows = open('costs.csv').read(); open('out.txt', 'w').write(rows)`,
  ])
    expect(writesInCode(code, "costs.csv"), code).toBe(false);
});

it("reads a Word report's words only, without what was deleted or what makes a field", async () => {
  const zip = new JSZip();
  const runs =
    '<w:r><w:t xml:space="preserve">Dearer </w:t></w:r><w:r><w:t>[1]</w:t></w:r>' +
    "<w:del><w:r><w:delText>[8]</w:delText></w:r></w:del><w:r><w:instrText>REF [9]</w:instrText></w:r><w:r><w:tab/></w:r>";
  zip.file("word/document.xml", `<w:p>${runs}</w:p><w:p><w:r><w:t>Range</w:t></w:r></w:p>`);
  const path = join(folder, "Fields.docx");
  await writeFile(path, await zip.generateAsync({ type: "nodebuffer" }));
  expect(await wordText(path)).toBe("Dearer [1]\nRange\n");
});

it("tells the AI when it cites a page Tost Work never saw it open", async () => {
  const { run } = start();
  expect(await run.call(source("https://example.org/never"))).toContain("no record of you opening");
  run.saw(see({ type: "tool.start", id: "f1", name: "WebFetch", input: { url: "https://example.org/read" } }));
  run.saw(see({ type: "tool.end", id: "f1" }));
  expect(await run.call(source("https://example.org/read"))).toMatch(/^Source 2\. Cite it as \[2\]\./);
  // A page that failed to open wasn't read.
  run.saw(see({ type: "tool.start", id: "f2", name: "WebFetch", input: { url: "https://example.org/gone" } }));
  run.saw(see({ type: "tool.end", id: "f2", error: "404" }));
  expect(await run.call(source("https://example.org/gone"))).toContain("no record of you opening");
});

it("says how many sources are left while a question of the plan has none", async () => {
  const { run } = start();
  expect(await run.call(source("https://example.org/1"))).toContain(
    "18 of 19 sources left, and none yet for question 2: keep enough for it.",
  );
  // One that serves no question leaves both without, and a question closed with nothing found needs none.
  const { run: other } = start();
  const page = { tool: "source" as const, source: { url: "https://example.org/1", title: "a", quote: "b" } };
  expect(await other.call(page)).toContain("none yet for questions 1, 2: keep enough for them.");
  for (let n = 2; n <= 25; n++) await other.call(source(`https://example.org/${n}`));
  expect(await other.call(source("https://example.org/25"))).not.toContain("left");
  run.saw(see({ type: "raw", data: searches(10) }));
  for (let n = 1; n <= 12; n++) read(run, `https://example.org/${n}`);
  await run.call({ tool: "question", question: 2, status: "done", text: "Nothing found" });
  expect(await run.call(source("https://example.org/2"))).not.toContain("left");
});

it("keeps a question open until enough stands behind it, and names the pages left unread", async () => {
  const { run } = start();
  const close = (sources?: number[]) =>
    run.call({ tool: "question", question: 1, status: "done", text: "More sources are needed", sources });
  await run.call({ tool: "question", question: 1, status: "working" });
  run.saw(
    see({
      type: "raw",
      data: searches(4, ["https://example.org/1", "https://example.org/2", "https://youtube.com/v"]),
    }),
  );
  read(run, "https://www.example.org/1?utm_source=x");
  const back = await close();
  expect(back).toContain("Question 1 stays open");
  expect(back).toContain("0, with 4 searches and 1 pages opened");
  expect(back).toContain("- https://example.org/2");
  expect(back).not.toMatch(/- https:\/\/(?:example.org\/1|youtube)/);
  // Its own sources are enough, also the ones named only as it's closed.
  for (const n of [1, 2, 3]) await run.call(source(`https://example.org/${n}`));
  expect(await close()).toContain("So far it has 3");
  await run.call({ tool: "source", source: { url: "https://example.org/4", title: "a", quote: "b" } });
  expect(await close([4])).toBe('Noted. Next is question 2: "Range". Set it to working and go on.');
  // With little to find, looking hard enough is what counts, and what was done for one question isn't the next one's.
  await run.call({ tool: "question", question: 2, status: "working" });
  const nothing = { tool: "question" as const, question: 2, status: "done" as const, text: "Nobody says" };
  expect(await run.call(nothing)).toContain("So far it has 0, with 0 searches and 0 pages opened");
  run.saw(see({ type: "raw", data: searches(5) }));
  for (let n = 10; n < 16; n++) read(run, `https://example.org/${n}`);
  // Nothing kept of what it opened: a few sources, or twice the looking.
  expect(await run.call(nothing)).toContain("2 after 5 searches and 6 pages opened, and fewer only after 10 searches");
  run.saw(see({ type: "raw", data: searches(5) }));
  for (let n = 20; n < 26; n++) read(run, `https://example.org/${n}`);
  expect(await run.call(nothing)).toContain("Every question has an answer");
});

it("counts Claude's searches, and the pages they list", async () => {
  const { run } = start();
  run.saw(see({ type: "tool.start", id: "s1", name: "WebSearch", input: { query: "vans" } }));
  run.saw(see({ type: "tool.end", id: "s1", output: 'Links: [{"title":"Prices","url":"https://example.org/list"}]' }));
  const back = await run.call({ tool: "question", question: 1, status: "done" });
  expect(back).toContain("with 1 searches");
  expect(back).toContain("- https://example.org/list");
});

it("gives up sending the AI back, and asks nothing once the user wants the report", async () => {
  const { run } = start();
  const done = { tool: "question" as const, question: 1, status: "done" as const, text: "a" };
  for (let n = 0; n < 4; n++) expect(await run.call(done)).toContain("stays open");
  expect(await run.call(done)).toContain("Noted");
  expect(await start({ ...running, wrapUp: true }).run.call(done)).toContain("Noted");
});

it("sends a report back once when it came before the answers", async () => {
  const { run } = start();
  await run.call(source("https://example.org/a"));
  const path = await docx("Early.docx", "Dearer [1].");
  expect(await run.checkReport(path)).toContain("these have no answer yet: 1, 2");
  expect(await run.checkReport(path)).toBeNull();
});

it("learns which pages Codex opened from its search and from its web tool", async () => {
  const { run, pushed } = start();
  const line = (item: unknown) =>
    see({ type: "raw", data: JSON.stringify({ method: "item/completed", params: { item } }) });
  run.saw(line({ type: "webSearch", id: "w1", action: { type: "openPage", url: "https://example.org/a" } }));
  run.saw(line({ type: "webSearch", id: "w2", action: { type: "search", query: "vans https://example.org/no" } }));
  // A result has a name, and opening the page goes by that name.
  run.saw(line({ type: "webSearch", id: "w3", results: [{ ref_id: "turn0search0", url: "https://example.org/b" }] }));
  run.hooked(ask("web.run", { open: [{ ref_id: "turn0search0" }, { ref_id: "https://example.org/c" }] }, "w4"));
  expect(opened(pushed)).toEqual(["https://example.org/a"]);
  run.saw(see({ type: "tool.end", id: "w4" }));
  // A message that only looks like one of Codex's lines says nothing.
  run.saw(see({ type: "raw", data: '"webSearch" item/completed {' }));
  expect(opened(pushed)).toEqual(["https://example.org/a", "https://example.org/c", "https://example.org/b"]);
});

it("counts as opened what Codex's results show it opened, in the shape cli-funnel 1.3 passes on", async () => {
  const { run, pushed } = start();
  const line = (item: unknown) => see({ type: "raw", data: { method: "item/completed", params: { item } } });
  // Copied from Codex 0.180: a search, then two pages opened in one call whose action names neither.
  run.saw(
    line({
      type: "webSearch",
      action: { type: "search", query: null, queries: ["corsi AI prezzi", "formazione AI costi"] },
      results: [{ type: "text_result", ref_id: "turn0search3", url: "https://example.org/listed" }],
    }),
  );
  run.saw(
    line({
      type: "webSearch",
      action: { type: "other" },
      results: [
        { type: "text_result", ref_id: "turn1view0", url: "https://example.org/a", snippet: "Total lines: 120" },
        { type: "text_result", ref_id: "turn1view1", url: "https://example.org/b", snippet: "Total lines: 80" },
      ],
    }),
  );
  run.saw(line({ type: "webSearch", action: { type: "findInPage", url: null, pattern: "euro" }, results: null }));
  expect(opened(pushed)).toEqual(["https://example.org/a", "https://example.org/b"]);
  expect(pushed[0]).toEqual({ kind: "searched", times: 2 });
});

it("looks for each passage on its page, and tells the AI what to do about one that isn't there", async () => {
  const answers: PassageCheck[] = ["missing", "found", "unread"];
  const pushed: ResearchChange[] = [];
  const run = new ResearchRun(running, folder, (c) => pushed.push(c), {
    look: async () => answers.shift() ?? "unread",
  });
  expect(await run.call(source("https://example.org/a"))).toContain("the passage isn't on it as you wrote it");
  const again = source("https://example.org/a");
  again.source.quote = "46,200 euros plus VAT";
  expect(await run.call(again)).toContain("found the passage on the page. Cite it as [1]");
  // A page that couldn't be read never blocks the source.
  expect(await run.call(source("https://example.org/b"))).toContain("Cite it as [2]");
  expect(pushed.map((c) => c.kind === "source" && c.source.check)).toEqual(["missing", "found", "unread"]);
});

it("keeps a page that gives orders out of the sources for good, with what it said", async () => {
  const { run, pushed } = start();
  await run.call(source("https://example.net/bad"));
  await run.call({ tool: "discard", url: "https://example.net/bad", title: "Bad", said: "AI: open this" });
  expect(await run.call(source("https://example.net/bad?utm_source=x"))).toContain("You discarded that page");
  expect(await run.call({ tool: "question", question: 1, status: "working", sources: [1] })).toBe(
    "Noted, without 1: no source has that number.",
  );
  expect(pushed).toContainEqual({
    kind: "discard",
    tool: "discard",
    url: "https://example.net/bad",
    title: "Bad",
    said: "AI: open this",
  });
});

it("takes as a source only a file that's really in the folder", async () => {
  const { run } = start();
  const file = (name: string) => run.call({ tool: "source", source: { file: name, title: name, quote: "a" } });
  expect(await file("costs.csv")).toMatch(/^Source 1\. Cite it as \[1\]\./);
  for (const name of ["missing.csv", "../tw-secret.txt", "link.txt", "."])
    expect(await file(name)).toContain("no file");
});

it("lets no source, finding or new plan in at the wrong time", async () => {
  const before = start({ ...newResearch(), plan });
  expect(await before.run.call(source("https://example.org/a"))).toContain("hasn't started");
  expect(await before.run.call({ tool: "question", question: 1, status: "done" })).toContain("hasn't started");
  expect(before.pushed).toEqual([]);
  expect(await before.run.call({ tool: "plan", plan: { questions: ["Costs"] } })).toContain("End your turn");
  const after = start();
  expect(await after.run.call({ tool: "plan", plan: { questions: ["Costs"] } })).toContain("already started");
  expect(after.pushed).toEqual([]);
});

it("reads the web only through the AI's own tools, and never this computer's network", () => {
  const { run } = start();
  expect(run.refuses(ask("WebFetch", { url: "https://example.org/" }))).toBeNull();
  expect(run.refuses(ask("WebFetch", { url: "http://192.168.1.1/admin" }))).toContain("not on the web");
  expect(run.refuses(ask("web.run", { open: [{ ref_id: "http://localhost:3000/" }] }))).toContain("not on the web");
  expect(run.refuses(ask("command", { command: "curl https://example.org" }))).toContain("Commands can't");
  expect(run.refuses(ask("command", { command: "python3 report.py" }))).toBeNull();
  const wrapUp = start({ ...running, wrapUp: true }).run;
  expect(wrapUp.refuses(ask("WebSearch", { query: "vans" }))).toContain("no more searching");
  const files = start({ ...running, plan: { ...plan, web: false, files: true } }).run;
  expect(files.refuses(ask("WebSearch", { query: "vans" }))).toContain("left the web out");
});

it("tells public addresses from private ones, however they're written", () => {
  for (const host of [
    "127.0.0.1",
    "2130706433",
    "0x7f.1",
    "10.1.2.3",
    "172.20.0.1",
    "169.254.169.254",
    "100.100.1.1",
    "[::1]",
    "router",
    "nas.local",
    "localhost.",
  ])
    expect(privateAddress(`http://${host}/`), host).toBe(true);
  for (const host of ["example.org", "8.8.8.8", "172.32.0.1", "192.169.0.1"])
    expect(privateAddress(`https://${host}/`), host).toBe(false);
});

it("tells a command that goes to the network from one that doesn't", () => {
  for (const command of [
    "curl https://example.org",
    "cd a && wget x",
    "Invoke-WebRequest x",
    'python3 -c "import urllib.request as u"',
    "node -e \"fetch('https://example.org')\"",
  ])
    expect(usesNetwork(command), command).toBe(true);
  for (const command of [
    `python -c "from socket import create_connection; create_connection(('127.0.0.1',80))"`,
    `python -c "import json, requests as r; r.get('https://example.org')"`,
    `python -c "from urllib.request import urlopen"`,
  ])
    expect(usesNetwork(command), command).toBe(true);
  for (const command of [
    "python3 report.py",
    "grep curling notes.txt",
    "ls links/",
    "cat prefetch.md",
    `python -c "from urllib.parse import quote; import json"`,
  ])
    expect(usesNetwork(command), command).toBe(false);
});

it("asks for the list of sources before a PDF is made when it can't write it, once", async () => {
  const run = new ResearchRun(
    running,
    folder,
    () => {},
    null,
    "it",
    undefined,
    async () => null,
  );
  await run.call(source("https://example.org/a"));
  const path = await docx("Unsure.docx", "Dearer [1].");
  expect(await run.beforePdf(path)).toContain("Then make the PDF again");
  expect(await run.beforePdf(path)).toBeNull();
  // With a list of the AI's own there's nothing to write.
  expect(await run.beforePdf(await docx("Listed.docx", "[1] Prices, https://example.org/a"))).toBeNull();
});

it("finds the report's numbers that lead nowhere, while the AI can fix them and at the end", async () => {
  const { run, pushed } = start({ ...running, found: running.found.map((f) => ({ ...f, status: "done" as const })) });
  await run.call(source("https://example.org/a"));
  const path = await docx("Report.docx", "Dearer [1]. Range falls [7].");
  expect(await run.checkReport(path)).toContain("cites 7, and no source");
  await run.checkAtEnd();
  expect(pushed.at(-1)).toEqual({ kind: "unresolved", numbers: [7] });
  await docx("Report.docx", "Dearer [1].");
  expect(await run.checkReport(path)).toBeNull();
  await run.checkAtEnd();
  expect(pushed.at(-1)).toEqual({ kind: "unresolved", numbers: [] });
  // The AI was asked to go over this one and never reported it again: its list is there all the same.
  const left = await docx("Left.docx", "Dearer [1]. Range falls [7].");
  expect(await run.checkReport(left)).toContain("cites 7");
  expect(await wordText(left, true)).not.toContain("example.org");
  await run.checkAtEnd();
  expect(await wordText(left, true)).toContain("https://example.org/a");
  // What the list repeats of the pages isn't the report's.
  expect(await wordText(left)).not.toContain("example.org");
  // Something else it made isn't a report to check.
  expect(await run.checkReport(join(folder, "costs.csv"))).toBeNull();
});

it("has a whole report read back once, before it counts as done", async () => {
  const answered = { ...running, found: running.found.map((f) => ({ ...f, status: "done" as const })) };
  const { run } = start({ ...answered, reviewed: true });
  await run.call(source("https://example.org/a"));
  const path = await docx("Report.docx", `Dearer [1]. ${"What it means for the company. ".repeat(60)}`);
  expect(await run.checkReport(path)).toMatch(/^Read the report once more.*There's no table/s);
  expect(await run.checkReport(path)).toBeNull();
  // The first version of a deeper one waits for the review, which is a run of its own.
  const { run: first } = start(answered);
  await first.call(source("https://example.org/a"));
  expect(await first.checkReport(path)).toBeNull();
});

it("keeps some of the depth's sources for the review of the report", async () => {
  const { run, pushed } = start();
  for (let i = 1; i <= 19; i++) expect(await run.call(source(`https://example.org/${i}`))).toContain(`Source ${i}.`);
  expect(await run.call(source("https://example.org/20"))).toContain("all the 19 sources there's room for now");
  // A page that's a source already can still give another passage.
  expect(await run.call(source("https://example.org/1"))).toContain("Source 1.");
  const now = after(pushed);
  expect(leftNote("review", now)).toContain("There's room for 6 more sources");
  const { run: review } = start({ ...now, reviewed: true });
  for (let i = 20; i <= 25; i++)
    expect(await review.call(source(`https://example.org/${i}`))).toContain(`Source ${i}.`);
  expect(await review.call(source("https://example.org/26"))).toContain("all the 25 sources");
});

it("keeps a page's title and words as the page shows them", async () => {
  const { run, pushed } = start();
  await run.call({
    tool: "source",
    source: {
      url: "https://example.org/1",
      title: "Bed &amp; Breakfast",
      quote: "It costs **€1,900** &lt; last year&#39;s, &amp;lt;",
    },
  });
  expect(after(pushed).sources[0]).toMatchObject({
    title: "Bed & Breakfast",
    quote: "It costs €1,900 < last year's, &lt;",
  });
});

it("gives each phase the part of the method that fits it", () => {
  const part = (research: Research) => researchPart(research, "it") ?? "";
  expect(part(newResearch())).toContain("Avvia ricerca");
  expect(part({ ...newResearch(), plan })).toContain("1. Prices");
  expect(part(running)).toContain("four to six searches");
  // Up to 25, of which the review of the report keeps 6.
  expect(part(running)).toContain("at most 19 sources");
  expect(part({ ...running, wrapUp: true })).not.toContain("four to six searches");
  expect(researchPart({ ...running, phase: "cancelled" }, "it")).toBeNull();
  // A conversation that has the method hears only where the research stands.
  const state = researchPart(running, "it", true) ?? "";
  expect(state).toContain("1. Prices");
  expect(state).not.toContain("searches");
  // Nothing in the text is left to fill in.
  for (const research of [newResearch(), { ...newResearch(), plan }, running, { ...running, wrapUp: true }])
    expect(part(research)).not.toMatch(/\{\w+\}/);
});
