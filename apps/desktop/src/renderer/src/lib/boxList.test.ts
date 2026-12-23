import { describe, expect, it } from "vitest";
import { translate } from "../../../shared/i18n";
import type { Skill } from "../../../shared/model";
import { type BoxOffers, boxListFor, type FolderState, readListing } from "./boxList";

const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string>) => translate("en", key, vars);
const skill = (id: string, title: string, more: Partial<Skill> = {}) =>
  ({ id, title, builtIn: false, ...more }) as Skill;
const noop = () => {};
const attach = { id: "attach", icon: "add", label: t("box.attach"), run: noop };
const action = (id: string, label: string) => ({ id, icon: "x", label, run: noop });

const folder = "/home/giulia/Ferraris";
const read = (files: string[], cut = false): FolderState => ({
  state: "read",
  listing: readListing({ folder, files, cut }),
});
const nothing: FolderState = { state: "reading", listing: null };
const project = { name: "Ferraris", path: folder, list: async () => ({ folder, files: [], cut: false }) };

/** The list as one reads it: each group's heading, its rows and its note. */
const shown = (
  offers: Partial<BoxOffers>,
  kind: "/" | "@",
  query = "",
  { state = nothing, attached = [] as string[] } = {},
) =>
  boxListFor(t, { actions: [], folder: null, ...offers }, attach, attached, state, kind, query).groups.flatMap((g) => [
    ...(g.label ? [`# ${g.label}`] : []),
    ...g.items.map((i) => `${i.label}${i.hint ? ` (${i.hint})` : ""}${i.checked ? " ✓" : ""}`),
    ...(g.note ? [`~ ${g.note}`] : []),
  ]);

describe('what "/" lists', () => {
  const all = [
    skill("sales", "Sales proposals"),
    skill("alpi", "Alpi terms", { only: ["p1"] }),
    skill("citta", "Città e prezzi", { only: ["p2"] }),
    skill("docx", "Word documents", { builtIn: true }),
  ];
  const skills = { all, projectId: "p1", chosen: null, onChoose: noop, onNew: noop };
  const actions = [action("project", "Choose the project…"), action("model", "Choose the model…")];

  it("is the skills a task in the project can follow, then the actions", () => {
    expect(shown({ skills, actions }, "/")).toEqual([
      "# Your skills",
      "Sales proposals",
      "Alpi terms (only here)",
      "# Actions",
      "Attach files…",
      "Choose the project…",
      "Choose the model…",
    ]);
  });

  it("filters by any part of the name, whatever its case and accents, and says when nothing matches", () => {
    expect(shown({ skills, actions }, "/", "PROP")).toEqual(["# Your skills", "Sales proposals"]);
    expect(shown({ skills: { ...skills, projectId: "p2" }, actions }, "/", "citta e")).toEqual([
      "# Your skills",
      "Città e prezzi (only here)",
    ]);
    expect(shown({ skills, actions }, "/", "model")).toEqual(["# Actions", "Choose the model…"]);
    expect(shown({ skills, actions }, "/", "zz")).toEqual(['~ No skill and no action with "zz".']);
  });

  it("offers the way back to Automatic once a skill is chosen", () => {
    const list = shown({ skills: { ...skills, chosen: "sales" }, actions }, "/");
    expect(list.slice(1, 3)).toEqual(["Automatic (the AI picks them)", "Sales proposals ✓"]);
  });

  it("tells who has no skills what one is, and only lists actions where Skills is off", () => {
    expect(shown({ skills: { ...skills, all: [] }, actions }, "/").slice(0, 3)).toEqual([
      "# Your skills",
      "New skill…",
      "~ You have none yet. A skill tells the AI how to do a job you repeat.",
    ]);
    expect(shown({ actions }, "/")[0]).toBe("# Actions");
    expect(shown({ actions }, "/", "zz")).toEqual(['~ No action with "zz".']);
  });
});

describe('what "@" lists', () => {
  const files = ["prezzi.xlsx", "Clienti/prezzi.xlsx", "a.md", "b.md", "c.md", "d.md", "e.md", "Clienti/Città.docx"];

  it("starts with the attached files and the task's, then the folder's, each file once", () => {
    const list = shown({ folder: project, own: [`${folder}/a.md`, "/tmp/logo.png"] }, "@", "", {
      state: read(files),
      attached: ["/tmp/logo.png"],
    });
    expect(list).toEqual([
      "# Attached to this message",
      "logo.png",
      "# Of this task",
      "a.md",
      "# In the folder of Ferraris",
      "prezzi.xlsx",
      "prezzi.xlsx (Clienti)",
      "b.md",
      "~ 4 more files: type to find them.",
    ]);
  });

  it("finds a file by its name before its folder, and tells two of one name apart", () => {
    const found = (q: string) => shown({ folder: project }, "@", q, { state: read(files) }).slice(1);
    expect(found("cli")).toEqual(["prezzi.xlsx (Clienti)", "Città.docx (Clienti)"]);
    expect(found("citta")).toEqual(["Città.docx (Clienti)"]);
    expect(found("clienti/prezzi")).toEqual(["prezzi.xlsx (Clienti)"]);
    const list = boxListFor(t, { actions: [], folder: project }, null, [], read(files), "@", "prezzi");
    expect(list.items.map((i) => i.path)).toEqual([`${folder}/prezzi.xlsx`, `${folder}/Clienti/prezzi.xlsx`]);
  });

  it("says that nothing matches, that the folder is empty, that it's being read, and that it can't be", () => {
    const say = (state: FolderState, q = "") => shown({ folder: project }, "@", q, { state }).at(-1);
    expect(say(read(files), "qq")).toMatch(/^~ No file with "qq" in the folder of Ferraris\./);
    expect(say(read([]))).toMatch(/^~ There are no files in the folder of Ferraris yet\./);
    expect(say(nothing)).toBe("~ Reading the folder…");
    expect(say({ state: "failed", listing: null })).toMatch(/^~ The folder can't be read right now\./);
  });

  it("says when the list is only part of the folder, also when a search in it finds nothing", () => {
    const say = (q: string) => shown({ folder: project }, "@", q, { state: read(files, true) }).at(-1);
    expect(say("")).toMatch(/too many files to list them all: the search covers 8\./);
    expect(say("qq")).toMatch(/^~ No file with "qq" among the 8 listed .* which has more\./);
  });

  it("without a project offers the attached files, and the ways to get one only before a search", () => {
    const offers = { actions: [action("project", "Choose the project…"), action("model", "Choose the model…")] };
    const note = "~ Without a project there's no folder to look in. Attach the file, or choose a project.";
    expect(shown(offers, "@")).toEqual(["Attach files…", "Choose the project…", note]);
    expect(shown(offers, "@", "mario")).toEqual([note]);
    const attached = ["/tmp/logo.png"];
    expect(shown(offers, "@", "log", { attached })).toEqual(["# Attached to this message", "logo.png"]);
    expect(shown(offers, "@", "qq", { attached })).toEqual(['~ No attached file with "qq". For another one use "+".']);
  });

  it("in a quick edit has its own files, and never a folder", () => {
    const quick = { quick: true, own: ["/data/q1/quote.docx"], folder: null };
    expect(shown(quick, "@")).toEqual([
      "# Of this quick edit",
      "quote.docx",
      '~ A quick edit has no folder. For another file use "+".',
    ]);
    expect(shown(quick, "@", "qq")[0]).toMatch(/^~ No file with "qq" in this quick edit\./);
  });
});
