import { describe, expect, it } from "vitest";
import { guideOn, guideTexts, guideWords, markWords, parseGuide, searchGuide } from "./guide";

const ARTICLE = `# Put a file back

What this is, with **Restore** and \`shift mod N\`.

[Open Skills](app:skills)

## One file {#one}

1. **Open the task**

   It's in **Recent tasks**, or in [another article](first.md#after).

   ![A replaced file.](figure:filerow)

2. {windows} {linux} **Press F1**

   {intermediate} Only from a level up.

> **Tip:** no copy
> by hand.

- One thing.
- {mac} Only on a Mac.

## Read next {#next}

- [Your first task](first.md)
`;

/** The article with a line added before "Read next". */
const withLine = (line: string) => ARTICLE.replace("## Read next", `${line}\n\n## Read next`);

describe("parseGuide", () => {
  it("reads every part the README describes", () => {
    const article = parseGuide(ARTICLE);
    expect(article.problems).toEqual([]);
    expect(article.title).toBe("Put a file back");
    expect(article.lede).toEqual([
      { kind: "text", text: "What this is, with " },
      { kind: "name", text: "Restore" },
      { kind: "text", text: " and " },
      { kind: "key", text: "shift mod N" },
      { kind: "text", text: "." },
    ]);
    expect(article.blocks.map((b) => b.kind)).toEqual(["open", "heading", "steps", "tip", "list"]);
    expect(article.blocks[0]).toEqual({ kind: "open", label: "Open Skills", place: "skills" });
    expect(article.blocks[1]).toEqual({ kind: "heading", id: "one", text: "One file" });
    const steps = article.blocks[2]?.kind === "steps" ? article.blocks[2].steps : [];
    expect(steps.map((s) => [s.title, s.systems, s.body.map((b) => b.kind)])).toEqual([
      ["Open the task", undefined, ["paragraph", "figure"]],
      ["Press F1", ["windows", "linux"], ["paragraph"]],
    ]);
    expect(steps[0]?.body[0]).toMatchObject({
      text: [{}, {}, {}, { kind: "link", text: "another article", article: "first", at: "after" }, {}],
    });
    expect(steps[0]?.body[1]).toEqual({ kind: "figure", name: "filerow", caption: "A replaced file." });
    expect(steps[1]?.body[0]).toMatchObject({ level: "intermediate" });
    expect(article.blocks[3]).toEqual({ kind: "tip", text: [{ kind: "text", text: "no copy by hand." }] });
    expect(article.next).toEqual({ title: "Read next", links: [{ article: "first" }] });
  });

  it("reads a file with Windows line ends the same", () => {
    expect(parseGuide(ARTICLE.replaceAll("\n", "\r\n"))).toEqual(parseGuide(ARTICLE));
  });

  it.each([
    ["a small heading", "### Small {#small}"],
    ["a heading without an id", "## No id"],
    ["an id used twice", "## Again {#one}"],
    ["a table", "| a | b |"],
    ["HTML", "A <br> line"],
    ["a link to the web", "[site](https://tost.one)"],
    ["a bare address", "See https://tost.one"],
    ["a picture", "![alt](picture.png)"],
    ["a place the app doesn't have", "[Open](app:nowhere)"],
    ["a mark that says nothing", "{amiga} Words"],
    ["a mark in the middle", "Words {mac} words"],
    ["italics with asterisks", "Some *words*"],
    ["italics with underscores", "Some _words_"],
    ["code that isn't a key", "Run `npm install`"],
    ["a quote that isn't a tip", "> Somebody said"],
    ["a step without a title", "1. Just words"],
    ["a code block", "```"],
    ["an item with two parts", "- One\n\n  Two"],
  ])("reports %s and still reads the rest", (_name, line) => {
    const article = parseGuide(withLine(line));
    expect(article.problems.length).toBeGreaterThan(0);
    expect(article.title).toBe("Put a file back");
    expect(article.next?.links).toEqual([{ article: "first" }]);
  });

  it("reports a file without a title, without a first paragraph, or with something after the last list", () => {
    for (const text of ["", "Words", "# Title\n\n## Heading {#h}", `${ARTICLE}\nMore words.`])
      expect(parseGuide(text).problems.length, text).toBeGreaterThan(0);
  });
});

describe("guideOn", () => {
  it("leaves out what's for other computers", () => {
    const shape = (system: "mac" | "windows") =>
      guideOn(parseGuide(ARTICLE), system).blocks.flatMap((b) =>
        b.kind === "steps" ? [b.steps.length] : b.kind === "list" ? [b.items.length] : [],
      );
    expect(shape("mac")).toEqual([1, 2]);
    expect(shape("windows")).toEqual([2, 1]);
  });
});

describe("searchGuide", () => {
  const list = [
    { id: "restore", title: "Rimettere un file com'era", find: "ripristinare annullare", texts: ["Premi Ripristina."] },
    { id: "skill", title: "Creare una skill", find: "istruzioni", texts: ["Scrivi. Così non ripeti il file."] },
    { id: "mention", title: "Indicare un file", find: "@", texts: ["Scrivi @ e il nome."] },
  ];
  const ids = (query: string) => searchGuide(list, query).map((h) => h.id);

  it("reads a question by the words that matter in it", () => {
    expect(ids("come faccio a creare una skill")).toEqual(["skill"]);
    expect(guideWords("how do I make a skill?")).toEqual(["make", "skil"]);
    // Alone they're still words, so the list doesn't stay as it was while a question is being typed.
    expect(guideWords("come")).toEqual(["come"]);
    expect(guideWords("refuso")).toEqual(["refus"]);
  });

  it("finds every word, whatever the accents and the ending, titles first", () => {
    expect(ids("ripristino")).toEqual(["restore"]);
    expect(ids("COSI")).toEqual(["skill"]);
    expect(ids("file")).toEqual(["restore", "mention", "skill"]);
    expect(ids("file istruzioni")).toEqual(["skill"]);
    expect(ids("file stampante")).toEqual([]);
    expect(ids("@")).toEqual(["mention"]);
    expect(ids("  a ")).toEqual([]);
    expect(ids("scriver")).toEqual(["skill", "mention"]);
    expect(ids("fileshare")).toEqual([]);
  });

  it("finds a word only where it starts, so a client's name doesn't find what has it inside", () => {
    const rossi = [{ id: "project", title: "Across projects", find: "", texts: ["It works across projects."] }];
    expect(searchGuide(rossi, "rossi")).toEqual([]);
    expect(searchGuide(rossi, "project").map((h) => h.id)).toEqual(["project"]);
    expect(markWords("Across, then Rossi", guideWords("rossi"))).toEqual([
      { text: "Across, then ", hit: false },
      { text: "Rossi", hit: true },
    ]);
  });

  it("shows the sentence the word is in, and marks the word to its end", () => {
    const [hit] = searchGuide(list, "ripeti");
    expect(hit?.text).toBe("Così non ripeti il file.");
    expect(markWords("Così non ripeti il file.", guideWords("cosi rip"))).toEqual([
      { text: "Così", hit: true },
      { text: " non ", hit: false },
      { text: "ripeti", hit: true },
      { text: " il file.", hit: false },
    ]);
  });

  it("tells one shortcut from another", () => {
    const keys = [
      { id: "open", title: "Open", find: "", texts: ["Press Ctrl+O or ⌘O."] },
      { id: "new", title: "New", find: "", texts: ["Press Ctrl+N, ⌘N or Ctrl+Shift+N."] },
    ];
    const found = (query: string) => searchGuide(keys, query).map((h) => h.id);
    expect(found("ctrl+o")).toEqual(["open"]);
    expect(found("what does Ctrl+N?")).toEqual(["new"]);
    expect(found("⌘O")).toEqual(["open"]);
    expect(found("ctrl+shift+n")).toEqual(["new"]);
    // Half typed, it finds every shortcut that starts so.
    expect(found("ctrl+")).toEqual(["open", "new"]);
  });

  it("searches keys as this computer writes them", () => {
    expect(guideTexts(parseGuide(ARTICLE), () => "Ctrl+Shift+N")[0]).toBe(
      "What this is, with Restore and Ctrl+Shift+N.",
    );
  });
});
