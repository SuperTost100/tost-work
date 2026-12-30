import { describe, expect, it } from "vitest";
import { briefPlain } from "./briefText";
import { mentionsIn, mentionText, textBefore } from "./mention";
import type { Skill } from "./model";
import { eachSkill, isSkillId, placeSkills, skillAt, skillsIn, skillsNamed, skillText, withSkills } from "./skillChip";

const TITLES = [
  "Sales proposals",
  "Perché è così",
  "Offerte [v2] (finale)",
  "]](<skill:other>)",
  "`codice` *forte* _piano_ ~no~",
  "Rossi & Figli &amp; <b>",
  "barra\\rovescia \\",
  "1. Primo",
  "# Titolo",
  "- voce",
  "Prezzi 🚚",
  "!",
];

const skill = (id: string, more: Partial<Skill> = {}): Skill => ({
  id,
  name: id,
  title: `Title of ${id}`,
  description: "",
  steps: "",
  files: [],
  folder: `/s/${id}`,
  updatedAt: "",
  ...more,
});

describe("a skill's chip in the message", () => {
  it("names the skill and its title, whatever the title holds", () => {
    for (const title of TITLES) {
      const chip = skillText({ id: "offerte 2027 (b)", title });
      expect(skillAt(chip), title).toEqual({ raw: chip, id: "offerte 2027 (b)", title });
      expect(skillsIn(`Usa ${chip}, poi (${chip}).`), title).toEqual(["offerte 2027 (b)"]);
      expect(skillsNamed(`Usa ${chip}!`), title).toBe(`Usa the skill "${title}"!`);
      expect(briefPlain(`Usa ${chip}!`), title).toBe(`Usa ${title}!`);
    }
  });

  it("puts a title on one line, and goes by the folder when there's none", () => {
    expect(skillAt(skillText({ id: "a", title: " Due\n righe\t" }))?.title).toBe("Due righe");
    expect(skillAt(skillText({ id: "a", title: " " }))?.title).toBe("a");
  });

  it("is only a link to a name one of the user's folders can have", () => {
    for (const id of ["", "@word", ".hidden", "../a", "a/b", "a\\b", "a\nb", "p".repeat(256)]) {
      expect(isSkillId(id), id).toBe(false);
      expect(skillsIn(`[A](<skill:${id}>)`), id).toEqual([]);
    }
    expect(isSkillId("p".repeat(255))).toBe(true);
    for (const text of ["[A](skill:a)", "\\[A](<skill:a>)", "[A](<https://a.it>)", "[A](<skill:a>", "skill:a"])
      expect(skillsIn(text), text).toEqual([]);
  });

  it("lists each skill once, in the order of the text, and leaves files to their own chips", () => {
    const file = mentionText("./listino.xlsx");
    const text = `${skillText({ id: "b", title: "B" })} ${file} ${skillText({ id: "a", title: "A" })}${skillText({ id: "b", title: "B" })}`;
    expect(skillsIn(text)).toEqual(["b", "a"]);
    expect(mentionsIn(text)).toEqual(["./listino.xlsx"]);
    expect(eachSkill(text, ({ id }) => id)).toBe(`b ${file} ab`);
  });

  it("isn't cut in two where a long message folds", () => {
    const chip = skillText({ id: "offerte", title: "Offerte" });
    const text = `Usa ${chip} qui`;
    for (let at = 5; at < 4 + chip.length; at++) expect(textBefore(text, at), String(at)).not.toContain("[");
  });
});

describe("placeSkills", () => {
  const listed = [
    skill("on"),
    skill("off", { off: ["p1"] }),
    skill("other", { only: ["p2"] }),
    skill("@word", { builtIn: true }),
  ];
  const chip = (id: string, title = id) => `[${title}](<skill:${id}>)`;

  it("keeps the skills on in the project, with the title they have now", () => {
    expect(placeSkills(`Usa ${chip("on", "Old name")}.`, listed, "p1")).toEqual({
      text: `Usa ${chip("on", "Title of on")}.`,
      skills: ["on"],
    });
    expect(placeSkills(`${chip("off")} ${chip("on")}`, listed, "p2").skills).toEqual(["off", "on"]);
  });

  it("turns any other into its title as plain text", () => {
    const text = `Usa ${chip("off", "Offerte")}, ${chip("other")}, ${chip("gone")} e ${chip("on")}`;
    expect(placeSkills(text, listed, "p1")).toEqual({
      text: `Usa Offerte, other, gone e ${chip("on", "Title of on")}`,
      skills: ["on"],
    });
    // The title stays the words it was, also where they would be Markdown.
    for (const title of TITLES) {
      const placed = placeSkills(skillText({ id: "gone", title }), listed, "p1");
      expect(placed.skills, title).toEqual([]);
      expect(briefPlain(placed.text), title).toBe(title);
    }
  });

  it("keeps every chip when the skills can't be read", () => {
    const text = `${chip("gone")} e ${chip("on")}`;
    expect(placeSkills(text, null, "p1")).toEqual({ text, skills: ["gone", "on"] });
  });
});

describe("withSkills", () => {
  const a = { id: "a", title: "A" };

  it("puts the skills the text doesn't name at its start", () => {
    expect(withSkills("Scrivi", [a, { id: "b", title: "B" }])).toBe(`${skillText(a)} [B](<skill:b>) Scrivi`);
    expect(withSkills(`Usa ${skillText(a)}`, [a])).toBe(`Usa ${skillText(a)}`);
    expect(withSkills("", [a])).toBe(skillText(a));
    expect(withSkills("Scrivi", [])).toBe("Scrivi");
  });

  it("leaves a list or a heading at the start of its own line", () => {
    for (const text of ["- uno\n- due", "1. uno", "# Titolo"])
      expect(withSkills(text, [a])).toBe(`${skillText(a)}\n\n${text}`);
  });
});
