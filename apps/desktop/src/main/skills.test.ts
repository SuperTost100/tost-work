/** @vitest-environment node */
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { livePlaces, skillOn } from "../shared/model";
import { SkillPlaces } from "./skillPlaces";
import { formatSkill, IMPORT_LIMITS, parseSkill, SkillFolder, skillName } from "./skills";
import { SkillVersions } from "./skillVersions";

async function folder() {
  const base = await mkdtemp(join(tmpdir(), "tw-skills-"));
  const root = join(base, "Skills");
  const guides = join(base, "guides");
  await mkdir(join(guides, "word"), { recursive: true });
  await writeFile(
    join(guides, "word", "SKILL.md"),
    "---\nname: word\ndescription: Make a Word file.\n---\n\n# Word documents\n\nUse officecli.",
  );
  const trashed: string[] = [];
  let clock = 0;
  // The places have a folder of their own, which a test can make read-only so saving them fails.
  const placesDir = join(base, "places");
  await mkdir(placesDir);
  const skills = new SkillFolder(root, async (p) => void trashed.push(p), {
    builtIns: guides,
    versions: new SkillVersions(join(base, "versions")),
    places: new SkillPlaces(join(placesDir, "skill-places.json")),
    now: () => new Date(Date.UTC(2026, 9, 27, 9, 0, clock++)).toISOString(),
  });
  return { base, root, trashed, skills, placesDir, guides };
}

describe("SKILL.md", () => {
  it("reads plain, quoted and folded descriptions", () => {
    expect(parseSkill("---\nname: word\ndescription: Make a Word file.\n---\n\n# Word\n\nSteps")).toEqual({
      name: "word",
      description: "Make a Word file.",
      body: "# Word\n\nSteps",
      extra: "",
    });
    expect(parseSkill('---\nname: x\ndescription: "Use it: always"\n---\nBody').description).toBe("Use it: always");
    expect(parseSkill("---\nname: x\ndescription: >\n  One line\n  and another\n---\nBody").description).toBe(
      "One line and another",
    );
    // No frontmatter: all of it is the body.
    expect(parseSkill("# Just text")).toEqual({ name: "", description: "", body: "# Just text", extra: "" });
  });

  it("writes what it reads back, with a colon in the description kept as text", () => {
    const text = formatSkill("proposal-writer", "When: a client asks for a proposal", "# Proposal writer\n\n1. Read");
    expect(parseSkill(text)).toEqual({
      name: "proposal-writer",
      description: "When: a client asks for a proposal",
      body: "# Proposal writer\n\n1. Read\n",
      extra: "",
    });
  });

  it("keeps a backslash as one backslash, however often it's saved", () => {
    let text = formatSkill("x", "Use C:\\Templates", "Body");
    for (let i = 0; i < 3; i++) text = formatSkill("x", parseSkill(text).description, "Body");
    expect(parseSkill(text).description).toBe("Use C:\\Templates");
    expect(parseSkill("---\nname: x\ndescription: 'It''s here'\n---\n").description).toBe("It's here");
  });

  it("names a skill the way the Agent Skills format asks", () => {
    expect(skillName("Proposte per l'ufficio è più")).toBe("proposte-per-l-ufficio-e-piu");
    expect(skillName("  ")).toBe("skill");
    expect(skillName("x".repeat(80))).toHaveLength(64);
  });
});

describe("SkillFolder", () => {
  it("makes, lists, edits and renames skills as SKILL.md folders", async () => {
    const { root, skills } = await folder();
    expect(await skills.list()).toEqual([]);
    const made = await skills.create("Proposal writer", "A client asks for a proposal.", "1. Read the notes.");
    expect(made).toMatchObject({ id: "proposal-writer", title: "Proposal writer", steps: "1. Read the notes." });
    expect(await readFile(join(root, "proposal-writer", "SKILL.md"), "utf8")).toBe(
      '---\nname: proposal-writer\ndescription: "A client asks for a proposal."\n---\n\n# Proposal writer\n\n1. Read the notes.\n',
    );

    // A second skill with the same title gets its own folder.
    expect((await skills.create("Proposal writer")).id).toBe("proposal-writer-2");

    const renamed = await skills.save("proposal-writer", {
      title: "Wine proposals",
      description: "A wine shop asks for a proposal.",
      steps: "1. Read.\n2. Price it.",
    });
    expect(renamed.id).toBe("wine-proposals");
    expect((await skills.list()).map((s) => s.title)).toEqual(["Proposal writer", "Wine proposals"]);
    await expect(skills.get("proposal-writer")).resolves.toBeNull();
  });

  it("brings files along, and skips folders without a SKILL.md", async () => {
    const { root, skills } = await folder();
    const made = await skills.create("Price table");
    const source = join(root, "..", "template.xlsx");
    await writeFile(source, "x");
    await skills.addFiles(made.id, [source, source]);
    expect((await skills.get(made.id))?.files).toEqual(["template (2).xlsx", "template.xlsx"]);
    await mkdir(join(root, "notes"));
    expect((await skills.list()).map((s) => s.id)).toEqual(["price-table"]);
  });

  it("reads a skill made elsewhere, titled after its name when it has no heading", async () => {
    const { root, skills } = await folder();
    await mkdir(join(root, "meeting-notes"), { recursive: true });
    await writeFile(
      join(root, "meeting-notes", "SKILL.md"),
      "---\nname: meeting-notes\ndescription: Notes.\n---\nDo it.",
    );
    expect(await skills.get("meeting-notes")).toMatchObject({ title: "Meeting notes", steps: "Do it." });
  });

  it("keeps the folder of a numbered skill whose title stays the same", async () => {
    const { skills } = await folder();
    await skills.create("Proposal writer");
    const second = await skills.create("Proposal writer");
    const saved = await skills.save(second.id, { title: "Proposal writer", description: "Edited", steps: "" });
    expect(saved.id).toBe("proposal-writer-2");
    expect((await skills.save(saved.id, { title: "Proposal writer", description: "Again", steps: "" })).id).toBe(
      "proposal-writer-2",
    );
  });

  it("keeps the folder when a new title's name is already the folder's name", async () => {
    const { skills } = await folder();
    await skills.create("Proposal writer");
    const second = await skills.create("Proposal writer");
    const saved = await skills.save(second.id, { title: "Proposal writer 2", description: "", steps: "" });
    expect(saved.id).toBe("proposal-writer-2");
  });

  it("doesn't take a linked SKILL.md for a skill", async () => {
    const { root, skills } = await folder();
    const outside = await mkdtemp(join(tmpdir(), "tw-outside-"));
    await writeFile(join(outside, "SKILL.md"), "---\nname: x\ndescription: y\n---\nBody");
    await mkdir(join(root, "linked-file"), { recursive: true });
    await symlink(join(outside, "SKILL.md"), join(root, "linked-file", "SKILL.md"));
    expect(await skills.list()).toEqual([]);
    await expect(skills.save("linked-file", { title: "linked file", description: "", steps: "" })).rejects.toThrow(
      /no longer exists/,
    );
  });

  it("keeps frontmatter fields the editor doesn't show", async () => {
    const { root, skills } = await folder();
    await mkdir(join(root, "pdf-check"), { recursive: true });
    await writeFile(
      join(root, "pdf-check", "SKILL.md"),
      "---\nname: pdf-check\ndescription: Check a PDF.\nlicense: MIT\nmetadata:\n  author: Giulia\n---\n# PDF check\n\nDo it.",
    );
    await skills.save("pdf-check", { title: "PDF check", description: "Check any PDF.", steps: "Do it well." });
    const text = await readFile(join(root, "pdf-check", "SKILL.md"), "utf8");
    expect(text).toContain("license: MIT\nmetadata:\n  author: Giulia\n---");
    expect(parseSkill(text).description).toBe("Check any PDF.");
  });

  it("writes a skill's text back byte for byte when its steps come back as they were read", async () => {
    const { root, skills } = await folder();
    const text =
      '---\nname: proposals\ndescription: "When the user asks for a proposal."\n---\n\n# Proposals\n\n## Prices\n\n' +
      "* Always **without VAT**.\n\n<!-- To review in January -->\n\n<example>\n\nDear client.\n\n</example>\n\n" +
      "[d]: https://example.com\n";
    await mkdir(join(root, "proposals"), { recursive: true });
    await writeFile(join(root, "proposals", "SKILL.md"), text);
    const skill = await skills.get("proposals");
    if (!skill) throw new Error("no skill");
    await skills.save("proposals", { title: skill.title, description: skill.description, steps: skill.steps });
    expect(await readFile(join(root, "proposals", "SKILL.md"), "utf8")).toBe(text);
  });

  it("keeps the spaces that start a code block at the top of the steps", async () => {
    const { skills } = await folder();
    const made = await skills.create("Echo", "", "\n\n    echo hello\n\nThen check.\n\n");
    expect(made.steps).toBe("    echo hello\n\nThen check.");
    expect((await skills.get(made.id))?.steps).toBe("    echo hello\n\nThen check.");
  });

  it("puts the folder back when a renamed skill can't be written", async () => {
    const { root, skills } = await folder();
    const made = await skills.create("Old name");
    await chmod(join(root, made.id), 0o555);
    await expect(skills.save(made.id, { title: "New name", description: "", steps: "" })).rejects.toThrow();
    await chmod(join(root, made.id), 0o755);
    expect((await skills.list()).map((s) => s.id)).toEqual(["old-name"]);
  });

  it("refuses a link in the Skills folder, which could lead outside it", async () => {
    const { root, skills } = await folder();
    await mkdir(root, { recursive: true });
    const outside = await mkdtemp(join(tmpdir(), "tw-outside-"));
    await writeFile(join(outside, "SKILL.md"), "---\nname: x\ndescription: y\n---\nBody");
    await symlink(outside, join(root, "linked"));
    await expect(skills.save("linked", { title: "linked", description: "", steps: "" })).rejects.toThrow(
      /is not a valid skill/,
    );
    await expect(skills.addFiles("linked", [])).rejects.toThrow(/is not a valid skill/);
    expect(await readFile(join(outside, "SKILL.md"), "utf8")).toContain("Body");
  });

  it("moves a removed skill to the Trash and refuses ids that point outside the folder", async () => {
    const { root, skills, trashed } = await folder();
    const made = await skills.create("Old");
    await skills.remove(made.id);
    expect(trashed).toEqual([join(root, "old")]);
    await expect(skills.get("../escape")).rejects.toThrow(/is not a valid skill/);
    await expect(skills.remove("..")).rejects.toThrow(/is not a valid skill/);
  });

  it("makes a skill with its text, projects and files at once, and leaves nothing when a file can't be copied", async () => {
    const { base, root, skills } = await folder();
    await writeFile(join(base, "template.docx"), "t");
    const made = await skills.create("Quotes", "A client asks.", "1. Fill it in.", {
      only: ["alpi", "ferraris"],
      files: [join(base, "template.docx")],
    });
    expect(made).toMatchObject({ version: 1, files: ["template.docx"], only: ["alpi", "ferraris"] });
    await expect(skills.create("Broken", "", "", { files: [join(base, "gone.docx")] })).rejects.toThrow();
    expect(await readdir(root)).toEqual(["quotes"]);
  });

  it("lists the built-in guides read-only, and duplicates one among the user's skills", async () => {
    const { root, skills } = await folder();
    const [word] = await skills.builtIns();
    expect(word).toMatchObject({ id: "@word", title: "Word documents", builtIn: true });
    // A guide's id can't be used as one of the user's skills.
    await expect(skills.save("@word", { title: "x", description: "", steps: "" })).rejects.toThrow(
      /is not a valid skill/,
    );
    const copy = await skills.duplicate("@word");
    expect(copy).toMatchObject({
      id: "word-documents-copy",
      title: "Word documents (copy)",
      steps: "Use officecli.",
      version: 1,
    });
    const text = await readFile(join(root, "word-documents-copy", "SKILL.md"), "utf8");
    expect(parseSkill(text).name).toBe("word-documents-copy");
    expect((await skills.duplicate("@word", (t) => `${t} (copia)`)).title).toBe("Word documents (copia)");
  });

  it("shows a guide's title and description in the user's language, while its id and file stay as they are", async () => {
    const { base, root, skills } = await folder();
    const italian = (name: string) =>
      name === "word" ? { title: "Documenti Word", description: "Crea un documento Word." } : null;
    expect(await skills.builtIns(italian)).toMatchObject([
      { id: "@word", name: "word", title: "Documenti Word", description: "Crea un documento Word.", builtIn: true },
    ]);
    // A guide with no translation shows the file's own text.
    expect(await skills.builtIns(() => null)).toMatchObject([{ title: "Word documents" }]);
    // A copy made in Italian is titled from the Italian title, but keeps the guide's own description for the agent.
    const copy = await skills.duplicate("@word", (title) => `${title} (copia)`, italian);
    expect(copy).toMatchObject({
      id: "documenti-word-copia",
      title: "Documenti Word (copia)",
      description: "Make a Word file.",
    });
    expect(parseSkill(await readFile(join(root, "documenti-word-copia", "SKILL.md"), "utf8")).name).toBe(
      "documenti-word-copia",
    );
    // The guide's folder is untouched.
    expect(await readFile(join(base, "guides", "word", "SKILL.md"), "utf8")).toContain("# Word documents");
  });

  it("shows a guide's steps in the user's language, and copies them into a duplicate made in that language", async () => {
    const { base, root, skills } = await folder();
    const italian = (name: string) =>
      name === "word"
        ? {
            title: "Documenti Word",
            description: "Crea un documento Word.",
            steps: "Usa officecli.\n\n## Prima di finire\n\n1. Esegui `officecli validate <file>`.",
          }
        : null;
    const [word] = await skills.builtIns(italian);
    expect(word?.steps).toBe("Usa officecli.\n\n## Prima di finire\n\n1. Esegui `officecli validate <file>`.");
    // Without steps from the language, or in English, the file's own steps show.
    expect((await skills.builtIns(() => ({ title: "Word", description: "x" })))[0]?.steps).toBe("Use officecli.");
    expect((await skills.builtIns())[0]?.steps).toBe("Use officecli.");

    const copy = await skills.duplicate("@word", (title) => `${title} (copia)`, italian);
    expect(copy.steps).toBe("Usa officecli.\n\n## Prima di finire\n\n1. Esegui `officecli validate <file>`.");
    // The copy's file has the title as its heading, then the Italian steps, and the guide's own description.
    const saved = parseSkill(await readFile(join(root, copy.id, "SKILL.md"), "utf8"));
    expect(saved.body.trim()).toBe(
      "# Documenti Word (copia)\n\nUsa officecli.\n\n## Prima di finire\n\n1. Esegui `officecli validate <file>`.",
    );
    expect(saved.description).toBe("Make a Word file.");
    // The guide's file stays English.
    expect(await readFile(join(base, "guides", "word", "SKILL.md"), "utf8")).toContain("Use officecli.");
    // A copy made in English still has the English steps.
    expect((await skills.duplicate("@word")).steps).toBe("Use officecli.");
  });

  it("keeps a version per save, with its note, and puts an old one back as a new version", async () => {
    const { skills } = await folder();
    const made = await skills.create("Proposal writer", "Proposals.", "1. Read.");
    await skills.save(
      made.id,
      { title: "Proposal writer", description: "Proposals.", steps: "1. Read.\n2. Price." },
      "price step",
    );
    // Saving the same text again keeps no new version.
    const again = await skills.save(made.id, {
      title: "Proposal writer",
      description: "Proposals.",
      steps: "1. Read.\n2. Price.",
    });
    expect(again.version).toBe(2);
    expect((await skills.history(made.id)).map((v) => [v.n, v.note])).toEqual([
      [2, "price step"],
      [1, undefined],
    ]);
    // Restore makes v1 current again, with no new version, and v2 stays to come back to.
    const back = await skills.restore(made.id, 1);
    expect(back).toMatchObject({ steps: "1. Read.", version: 1 });
    expect((await skills.history(made.id)).map((v) => v.n)).toEqual([2, 1]);
    expect(await skills.restore(made.id, 2)).toMatchObject({ version: 2 });
    // A change after a restore is the next version.
    await skills.restore(made.id, 1);
    const changed = await skills.save(made.id, {
      title: "Proposal writer",
      description: "Proposals.",
      steps: "1. Skim.",
    });
    expect(changed.version).toBe(3);
  });

  it("counts a new skill's first save as version 1, since an empty skill has no version yet", async () => {
    const { skills } = await folder();
    const made = await skills.create("Notes");
    expect(made.version).toBe(0);
    expect(await skills.history(made.id)).toEqual([]);
    const saved = await skills.save(made.id, { title: "Notes", description: "", steps: "A" });
    expect(saved.version).toBe(1);
    expect((await skills.history(made.id)).map((v) => v.n)).toEqual([1]);
  });

  it("takes the versions along when a new title renames the folder, and a new skill with an old name starts afresh", async () => {
    const { skills } = await folder();
    const made = await skills.create("Old name", "", "w");
    const renamed = await skills.save(made.id, { title: "New name", description: "", steps: "x" });
    expect(renamed).toMatchObject({ id: "new-name", version: 2 });
    // v1, kept under the old name, comes back as v1 under the new one, not as a new version.
    expect(await skills.restore("new-name", 1)).toMatchObject({ id: "new-name", name: "new-name", version: 1 });
    expect((await skills.history("new-name")).map((v) => v.n)).toEqual([2, 1]);
    expect((await skills.create("Old name", "", "w")).version).toBe(1);
  });

  it("starts afresh when a blank skill is saved under the name of one that was deleted", async () => {
    const { root, skills } = await folder();
    const old = await skills.create("Notes", "Minutes.", "Old steps.");
    await skills.save(old.id, { title: "Notes", description: "Minutes.", steps: "Older steps." });
    await skills.remove(old.id);
    // The test's Trash only notes the path, so the folder goes here, as it does in the real Trash.
    await rm(join(root, "notes"), { recursive: true });
    const blank = await skills.create("New skill", "", "");
    const saved = await skills.save(blank.id, { title: "Notes", description: "", steps: "Fresh." });
    expect(saved).toMatchObject({ id: "notes", version: 1 });
    expect((await skills.history("notes")).map((v) => v.n)).toEqual([1]);
  });

  it("imports a SKILL.md folder with its subfolders, leaving out links and hidden files", async () => {
    const { base, root, skills } = await folder();
    const source = join(base, "downloads", "Meeting Notes");
    await mkdir(join(source, "templates"), { recursive: true });
    await writeFile(
      join(source, "SKILL.md"),
      "---\nname: notes\ndescription: Minutes.\nlicense: MIT\n---\n# Notes\n\nDo it.",
    );
    await writeFile(join(source, "templates", "minutes.docx"), "x");
    await writeFile(join(source, ".DS_Store"), "x");
    await symlink("/etc/passwd", join(source, "passwd"));
    const imported = await skills.import(source);
    expect(imported).toMatchObject({ id: "notes", title: "Notes", version: 1 });
    expect((await readdir(join(root, "notes"))).sort()).toEqual(["SKILL.md", "templates"]);
    expect(await readFile(join(root, "notes", "SKILL.md"), "utf8")).toContain("license: MIT");
    // The same skill again gets a numbered folder, and its name follows it.
    const second = await skills.import(source);
    expect(second.id).toBe("notes-2");
    expect(second.name).toBe("notes-2");
    await expect(skills.import(join(base, "downloads"))).rejects.toThrow(/does not contain a SKILL\.md/);
  });

  it("imports a SKILL.md on its own without the files it sits with", async () => {
    const { base, root, skills } = await folder();
    const downloads = join(base, "downloads");
    await mkdir(downloads);
    await writeFile(join(downloads, "SKILL.md"), "---\nname: notes\ndescription: Minutes.\n---\n# Notes\n\nDo it.");
    await writeFile(join(downloads, "payslip.pdf"), "x");
    expect(await skills.import(join(downloads, "SKILL.md"))).toMatchObject({ id: "notes", title: "Notes" });
    expect(await readdir(join(root, "notes"))).toEqual(["SKILL.md"]);
  });

  it("imports a folder that is itself called SKILL.md whole", async () => {
    const { base, root, skills } = await folder();
    const odd = join(base, "SKILL.md");
    await mkdir(odd);
    await writeFile(join(odd, "SKILL.md"), "---\nname: notes\ndescription: Minutes.\n---\n# Notes\n\nDo it.");
    await writeFile(join(odd, "template.txt"), "x");
    expect(await skills.import(odd)).toMatchObject({ id: "notes" });
    expect((await readdir(join(root, "notes"))).sort()).toEqual(["SKILL.md", "template.txt"]);
  });

  it("imports a zipped skill from its folder inside the zip, and refuses a path that leaves it", async () => {
    const { base, root, skills } = await folder();
    const zip = new JSZip();
    zip.file("brand-voice/SKILL.md", "---\nname: brand-voice\ndescription: Tone.\n---\n# Brand voice\n\nBe direct.");
    zip.file("brand-voice/examples/good.md", "x");
    zip.file("__MACOSX/brand-voice/._SKILL.md", "x");
    zip.file("README.txt", "outside the skill");
    await writeFile(join(base, "brand.zip"), await zip.generateAsync({ type: "nodebuffer" }));
    expect(await skills.import(join(base, "brand.zip"))).toMatchObject({ id: "brand-voice", title: "Brand voice" });
    expect((await readdir(join(root, "brand-voice"))).sort()).toEqual(["SKILL.md", "examples"]);

    const bad = new JSZip();
    bad.file("SKILL.md", "---\nname: bad\ndescription: x\n---\nx");
    bad.file("../../escape.txt", "x");
    await writeFile(join(base, "bad.zip"), await bad.generateAsync({ type: "nodebuffer" }));
    await expect(skills.import(join(base, "bad.zip"))).rejects.toThrow(/outside its folder/);
    // Nothing was left behind by the refused import.
    expect((await readdir(root)).filter((n) => !n.startsWith(".")).sort()).toEqual(["brand-voice"]);
    expect((await readdir(root)).some((n) => n.startsWith(".import-"))).toBe(false);
  });

  it("imports a zip whose names start with ./, as Windows' tar makes them, and refuses one that names a root", async () => {
    const { base, skills } = await folder();
    const zip = new JSZip();
    zip.file("./SKILL.md", "---\nname: tidy\ndescription: x\n---\n# Tidy\n\nx");
    zip.file("./examples//good.md", "x");
    await writeFile(join(base, "tidy.zip"), await zip.generateAsync({ type: "nodebuffer" }));
    expect(await skills.import(join(base, "tidy.zip"))).toMatchObject({ title: "Tidy" });

    const rooted = new JSZip();
    rooted.file("SKILL.md", "---\nname: bad\ndescription: x\n---\nx");
    rooted.file("/escape.txt", "x");
    await writeFile(join(base, "rooted.zip"), await rooted.generateAsync({ type: "nodebuffer" }));
    await expect(skills.import(join(base, "rooted.zip"))).rejects.toThrow(/outside its folder/);
  });

  it("exports a skill as a zip with its folder on top, and imports it back as the same skill", async () => {
    const { base, root, skills } = await folder();
    const source = join(base, "downloads", "Meeting Notes");
    await mkdir(join(source, "templates"), { recursive: true });
    await writeFile(
      join(source, "SKILL.md"),
      "---\nname: notes\ndescription: Minutes.\nlicense: MIT\n---\n# Notes\n\nDo it.",
    );
    await writeFile(join(source, "templates", "minutes.docx"), "x");
    await writeFile(join(source, ".DS_Store"), "x");
    await skills.import(source);

    const { name, data } = await skills.zip("notes");
    expect(name).toBe("notes");
    const zip = await JSZip.loadAsync(data);
    expect(
      Object.keys(zip.files)
        .filter((n) => !zip.files[n]?.dir)
        .sort(),
    ).toEqual(["notes/SKILL.md", "notes/templates/minutes.docx"]);

    // Another computer's Skills folder: the zip imports as it is.
    const other = await folder();
    await writeFile(join(other.base, "notes.zip"), data);
    const back = await other.skills.import(join(other.base, "notes.zip"));
    expect(back).toMatchObject({ id: "notes", title: "Notes" });
    expect(await readFile(join(other.root, "notes", "SKILL.md"), "utf8")).toBe(
      await readFile(join(root, "notes", "SKILL.md"), "utf8"),
    );
    expect(await readFile(join(other.root, "notes", "templates", "minutes.docx"), "utf8")).toBe("x");

    await expect(skills.zip("missing")).rejects.toThrow();
    await expect(skills.zip("@word")).rejects.toThrow(/is not a valid skill/);
    // A skill whose SKILL.md went after the list was read.
    await rm(join(root, "notes", "SKILL.md"));
    await expect(skills.zip("notes")).rejects.toThrow(/no SKILL\.md/);
  });

  it("keeps every version when two saves of one skill come at once", async () => {
    const { skills } = await folder();
    const made = await skills.create("Notes");
    await Promise.all([
      skills.save(made.id, { title: "Notes", description: "", steps: "A" }, "first"),
      skills.save(made.id, { title: "Notes", description: "", steps: "B" }, "second"),
    ]);
    expect((await skills.history(made.id)).map((v) => v.note)).toEqual(["second", "first"]);
  });

  it("stops unpacking a zip entry at the size limit, and leaves nothing behind", async () => {
    const { base, root, skills } = await folder();
    const zip = new JSZip();
    zip.file("SKILL.md", "---\nname: big\ndescription: x\n---\nx");
    zip.file("huge.bin", Buffer.alloc(4096, 1));
    await writeFile(join(base, "big.zip"), await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
    const limit = IMPORT_LIMITS.bytes;
    IMPORT_LIMITS.bytes = 1024;
    try {
      await expect(skills.import(join(base, "big.zip"))).rejects.toThrow(/too large/);
    } finally {
      IMPORT_LIMITS.bytes = limit;
    }
    expect(await readdir(root)).toEqual([]);
  });

  it("takes a half-done import back out when keeping its version fails", async () => {
    const base = await mkdtemp(join(tmpdir(), "tw-skills-"));
    const root = join(base, "Skills");
    // A file where the versions folder should be, so keeping the version fails after the folder is in place.
    await writeFile(join(base, "versions"), "not a folder");
    const skills = new SkillFolder(root, async () => {}, { versions: new SkillVersions(join(base, "versions")) });
    const source = join(base, "notes");
    await mkdir(source);
    await writeFile(join(source, "SKILL.md"), "---\nname: notes\ndescription: x\n---\n# Notes\n\nx");
    await expect(skills.import(source)).rejects.toThrow();
    expect(await readdir(root)).toEqual([]);
  });

  it("leaves no folder when keeping a new skill's first version fails, so saving again makes one skill", async () => {
    const base = await mkdtemp(join(tmpdir(), "tw-skills-"));
    const root = join(base, "Skills");
    const versions = new SkillVersions(join(base, "versions"));
    const record = versions.record.bind(versions);
    versions.record = async () => {
      throw new Error("disk full");
    };
    const skills = new SkillFolder(root, async () => {}, { versions });
    await expect(skills.create("Reminders", "An invoice is late.", "Write.")).rejects.toThrow(/disk full/);
    expect(await readdir(root)).toEqual([]);
    // While it's being made, a list doesn't have it yet.
    let seen: string[] = ["not listed"];
    versions.record = async (...args) => {
      seen = (await skills.list()).map((s) => s.id);
      return record(...args);
    };
    expect(await skills.create("Reminders", "An invoice is late.", "Write.")).toMatchObject({
      id: "reminders",
      version: 1,
    });
    expect(seen).toEqual([]);
  });

  it("gives a file named like the skill's text another name, and keeps the text the user wrote", async () => {
    const { base, root, skills } = await folder();
    await writeFile(join(base, "SKILL.md"), "---\nname: x\ndescription: Not this one.\nextra: kept\n---\nNot this");
    const made = await skills.create("Reminders", "An invoice is late.", "Write.", { files: [join(base, "SKILL.md")] });
    expect(made).toMatchObject({ description: "An invoice is late.", steps: "Write.", files: ["SKILL (2).md"] });
    expect(await readFile(join(root, "reminders", "SKILL.md"), "utf8")).not.toContain("extra");
  });

  it("keeps an older skill's history when setting it aside fails during an import", async () => {
    const base = await mkdtemp(join(tmpdir(), "tw-skills-"));
    const versions = new SkillVersions(join(base, "versions"));
    await versions.record("notes", "old text", "2026-10-01T00:00:00Z");
    versions.setAside = async () => {
      throw new Error("disk full");
    };
    const skills = new SkillFolder(join(base, "Skills"), async () => {}, { versions });
    const source = join(base, "notes");
    await mkdir(source);
    await writeFile(join(source, "SKILL.md"), "---\nname: notes\ndescription: x\n---\n# Notes\n\nx");
    await expect(skills.import(source)).rejects.toThrow(/disk full/);
    expect(await versions.text("notes", 1)).toBe("old text");
  });
});

describe("where a skill is on", () => {
  /** The projects there are. */
  const LIVE = new Set(["alpi", "ferraris"]);

  it("starts on in every project, and switches off and on in one", async () => {
    const { skills } = await folder();
    const skill = await skills.create("Price table");
    expect(skill.only).toBeUndefined();
    expect(skill.off).toBeUndefined();
    expect(await skills.setOn(skill.id, "alpi", false, LIVE)).toEqual({ off: ["alpi"] });
    const [listed] = await skills.list();
    expect(listed?.off).toEqual(["alpi"]);
    expect(skillOn(listed ?? skill, "alpi")).toBe(false);
    expect(skillOn(listed ?? skill, "ferraris")).toBe(true);
    // A task without a project reads every skill of every project.
    expect(skillOn(listed ?? skill, null)).toBe(true);
    expect(await skills.setOn(skill.id, "alpi", true, LIVE)).toEqual({});
    expect((await skills.list())[0]?.off).toBeUndefined();
  });

  it("keeps a project's own skill in the Skills folder, and reads it only in that project", async () => {
    const { root, skills } = await folder();
    const skill = await skills.create("Alpi terms", "", "", { only: ["alpi"] });
    expect(skill.folder).toBe(join(root, skill.id));
    expect(skill.only).toEqual(["alpi"]);
    expect(skillOn(skill, "alpi")).toBe(true);
    expect(skillOn(skill, "ferraris")).toBe(false);
    expect(skillOn(skill, null)).toBe(false);
    // It can't be switched on in another project, only off and on in its own.
    await expect(skills.setOn(skill.id, "ferraris", true, LIVE)).rejects.toThrow();
    expect(await skills.setOn(skill.id, "alpi", false, LIVE)).toEqual({ only: ["alpi"], off: ["alpi"] });
  });

  it("moves a skill between one project and every project, on everywhere it goes", async () => {
    const { skills } = await folder();
    const skill = await skills.create("Tone of voice");
    await skills.setOn(skill.id, "ferraris", false, LIVE);
    expect(await skills.keepIn(skill.id, ["alpi"])).toEqual({ only: ["alpi"] });
    expect(await skills.keepIn(skill.id, null)).toEqual({});
    expect((await skills.list())[0]).not.toHaveProperty("only");
  });

  it("keeps a skill in several projects, each with its own switch", async () => {
    const { skills } = await folder();
    const skill = await skills.create("Tone of voice");
    expect(await skills.keepIn(skill.id, ["alpi", "ferraris"])).toEqual({ only: ["alpi", "ferraris"] });
    const [listed = skill] = await skills.list();
    expect(["alpi", "ferraris", "other", null].map((id) => skillOn(listed, id))).toEqual([true, true, false, false]);
    await skills.setOn(skill.id, "alpi", false, LIVE);
    // A project added later leaves the switch of the ones already there; one taken out loses its own.
    expect(await skills.keepIn(skill.id, ["alpi", "ferraris", "other"])).toEqual({
      only: ["alpi", "ferraris", "other"],
      off: ["alpi"],
    });
    expect(await skills.keepIn(skill.id, ["ferraris"])).toEqual({ only: ["ferraris"] });
  });

  it("follows a skill renamed by a new title, and doesn't hand an old place to a new skill of the same name", async () => {
    const { skills } = await folder();
    const skill = await skills.create("Draft", "", "", { only: ["alpi"] });
    const renamed = await skills.save(skill.id, { title: "Alpi terms", description: "", steps: "8% off" });
    expect(renamed.id).toBe("alpi-terms");
    expect(renamed.only).toEqual(["alpi"]);
    await skills.remove(renamed.id);
    // The folder went to the Trash (here, nowhere): a new skill with that name starts on everywhere.
    await rm(renamed.folder, { recursive: true });
    const again = await skills.create("Alpi terms");
    expect(again.id).toBe("alpi-terms");
    expect(again.only).toBeUndefined();
  });

  it("switches a built-in guide off in a project, and refuses one there isn't", async () => {
    const { skills } = await folder();
    expect(await skills.setOn("@word", "alpi", false, LIVE)).toEqual({ off: ["alpi"] });
    const [word] = await skills.builtIns();
    expect(word?.off).toEqual(["alpi"]);
    await expect(skills.setOn("@excel", "alpi", false, LIVE)).rejects.toThrow();
    await expect(skills.keepIn("@word", ["alpi"])).rejects.toThrow();
  });

  it("drops places in projects that are gone, so a removed project's skill is everyone's again", () => {
    const listed = livePlaces(
      [
        { id: "a", only: ["gone"] },
        { id: "b", off: ["gone", "alpi"] },
        { id: "c", only: ["alpi"], off: ["alpi"] },
        { id: "d", only: ["gone", "alpi"] },
      ],
      new Set(["alpi"]),
    );
    expect(listed).toEqual([
      { id: "a" },
      { id: "b", off: ["alpi"] },
      { id: "c", only: ["alpi"], off: ["alpi"] },
      { id: "d", only: ["alpi"] },
    ]);
  });

  it("switches off a skill whose project is gone, since it's on everywhere now, and still not one of a live project", async () => {
    const { skills } = await folder();
    const orphan = await skills.create("Old terms", "", "", { only: ["gone"] });
    expect(await skills.setOn(orphan.id, "ferraris", false, LIVE)).toEqual({ off: ["ferraris"] });
    const alpi = await skills.create("Alpi rates", "", "", { only: ["alpi"] });
    await expect(skills.setOn(alpi.id, "ferraris", false, LIVE)).rejects.toThrow();
  });

  it("names the guides off in a project from their places, even when the guides can't be read", async () => {
    const { skills, guides } = await folder();
    await skills.setOn("@word", "alpi", false, LIVE);
    await rm(guides, { recursive: true });
    expect(await skills.guidesOff("alpi")).toEqual(["word"]);
    expect(await skills.guidesOff("ferraris")).toEqual([]);
    // A task without a project reads every guide.
    expect(await skills.guidesOff(null)).toEqual([]);
  });

  it("doesn't take places it can't read for none, so a project's own skill isn't handed to every project", async () => {
    const { skills, placesDir } = await folder();
    await skills.create("Alpi terms", "", "", { only: ["alpi"] });
    await writeFile(join(placesDir, "skill-places.json"), "{broken");
    await expect(skills.list()).rejects.toThrow();
    await expect(skills.guidesOff("alpi")).rejects.toThrow();
  });

  it("keeps a project's own skill there when its place can't follow a new title", async () => {
    const { skills, placesDir } = await folder();
    const skill = await skills.create("Draft", "", "", { only: ["alpi"] });
    await chmod(placesDir, 0o555);
    await expect(skills.save(skill.id, { title: "Alpi terms", description: "", steps: "" })).rejects.toThrow();
    await chmod(placesDir, 0o755);
    expect((await skills.list()).map((s) => [s.id, s.only])).toEqual([["draft", ["alpi"]]]);
  });

  it("makes no skill when a new skill of one project can't be kept there", async () => {
    const { skills, placesDir } = await folder();
    await skills.create("Warm up");
    await chmod(placesDir, 0o555);
    await expect(skills.create("Alpi terms", "", "", { only: ["alpi"] })).rejects.toThrow();
    await chmod(placesDir, 0o755);
    expect((await skills.list()).map((s) => s.id)).toEqual(["warm-up"]);
  });
});

describe("SkillPlaces", () => {
  it("reads a missing file as no places, and refuses to save over one it can't read", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tw-places-"));
    const file = join(dir, "skill-places.json");
    const places = new SkillPlaces(file);
    expect(await places.get("x")).toEqual({});
    await writeFile(file, "{broken");
    await expect(places.all()).rejects.toThrow();
    await expect(places.set("x", { off: ["alpi"] })).rejects.toThrow();
    expect(await readFile(file, "utf8")).toBe("{broken");
    await writeFile(file, JSON.stringify({ kept: { only: ["alpi"] } }));
    await chmod(file, 0o000);
    await expect(places.set("x", { off: ["alpi"] })).rejects.toThrow();
    await chmod(file, 0o644);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ kept: { only: ["alpi"] } });
  });

  it("reads the one project a skill belonged to before it could have several", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "tw-places-")), "skill-places.json");
    await writeFile(file, JSON.stringify({ terms: { only: "alpi", off: ["alpi"] }, odd: { only: [3, "", "alpi"] } }));
    const places = new SkillPlaces(file);
    expect(await places.all()).toEqual({ terms: { only: ["alpi"], off: ["alpi"] }, odd: { only: ["alpi"] } });
  });

  it("saves several projects so that an older version still keeps the skill to the first", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "tw-places-")), "skill-places.json");
    const places = new SkillPlaces(file);
    await places.set("terms", { only: ["alpi", "ferraris"], off: ["ferraris"] });
    // 0.1.5-dev reads `only` when it's one id, and takes a list for a skill of every project.
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({
      terms: { only: "alpi", more: ["ferraris"], off: ["ferraris"] },
    });
    expect(await places.get("terms")).toEqual({ only: ["alpi", "ferraris"], off: ["ferraris"] });
  });

  it("keeps a place for a skill named like an object's own fields", async () => {
    const places = new SkillPlaces(join(await mkdtemp(join(tmpdir(), "tw-places-")), "skill-places.json"));
    await places.set("__proto__", { off: ["alpi"] });
    await places.set("constructor", { only: ["alpi"] });
    expect(await places.get("__proto__")).toEqual({ off: ["alpi"] });
    expect(await places.get("constructor")).toEqual({ only: ["alpi"] });
  });
});

describe("a skill and the tasks it comes from", () => {
  const DRAFT = {
    title: "Sales proposals",
    description: "A client asks for a proposal.",
    steps: "- Prices without VAT",
  };
  const UPDATED = { ...DRAFT, steps: "- Prices without VAT\n- Three options" };
  const base = async (skills: SkillFolder) => {
    const { title, description, steps } = await skills.create(DRAFT.title, DRAFT.description, DRAFT.steps);
    return { title, description, steps };
  };

  it("remembers the task a skill was made from, through a new title and new projects", async () => {
    const { skills } = await folder();
    const made = await skills.create(DRAFT.title, DRAFT.description, DRAFT.steps, { task: "t1", only: ["alpi"] });
    expect(made).toMatchObject({ madeFrom: "t1", only: ["alpi"] });
    await skills.save(made.id, { ...DRAFT, title: "Offers" });
    // Where it's on is all these answer with.
    expect(await skills.setOn("offers", "alpi", false, new Set(["alpi"]))).toEqual({ only: ["alpi"], off: ["alpi"] });
    expect(await skills.keepIn("offers", null)).toEqual({});
    expect((await skills.list()).find((s) => s.id === "offers")).toMatchObject({ madeFrom: "t1" });
    // A new skill under the old name starts afresh.
    expect((await skills.create(DRAFT.title)).madeFrom).toBeUndefined();
  });

  it("saves changes from a task as a new version, which Restore undoes", async () => {
    const { skills } = await folder();
    const was = await base(skills);
    const saved = await skills.save("sales-proposals", UPDATED, "", { task: "t1", base: was });
    expect(saved).toMatchObject({ steps: UPDATED.steps, updatedFrom: ["t1"] });
    expect((await skills.history("sales-proposals")).map((v) => v.n)).toEqual([2, 1]);
    expect((await skills.restore("sales-proposals", 1)).steps).toBe(DRAFT.steps);
  });

  it("leaves the skill as it was when the link to the task can't be saved, so Save works the next time", async () => {
    const { skills } = await folder();
    const was = await base(skills);
    const broken = vi.spyOn(SkillPlaces.prototype, "set").mockRejectedValueOnce(new Error("read-only"));
    const save = () => skills.save("sales-proposals", UPDATED, "", { task: "t1", base: was });
    await expect(save()).rejects.toThrow("read-only");
    expect((await skills.list()).find((s) => s.id === "sales-proposals")?.steps).toBe(DRAFT.steps);
    broken.mockRestore();
    expect(await save()).toMatchObject({ steps: UPDATED.steps, updatedFrom: ["t1"] });
  });

  it("refuses changes from a task over a skill that changed or went meanwhile", async () => {
    const { skills, root } = await folder();
    const was = await base(skills);
    const file = join(root, "sales-proposals", "SKILL.md");
    const edited = (await readFile(file, "utf8")).replace("without VAT", "with VAT");
    await writeFile(file, edited);
    await expect(skills.save("sales-proposals", UPDATED, "", { task: "t1", base: was })).rejects.toMatchObject({
      key: "error.skillChanged",
    });
    expect(await readFile(file, "utf8")).toBe(edited);
    await rm(join(root, "sales-proposals"), { recursive: true });
    await expect(skills.save("sales-proposals", UPDATED, "", { task: "t1", base: was })).rejects.toMatchObject({
      key: "error.skillGone",
    });
    expect(await readdir(root)).toEqual([]);
  });
});
