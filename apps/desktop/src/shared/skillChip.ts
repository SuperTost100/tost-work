import { chipLink, chipLinkAt, eachChipLink, plainWords } from "./mention";
import { type Skill, skillOn } from "./model";

/**
 * A skill the user picked with "/" in the task box. In the message it's a Markdown link with the skill's title and, in
 * angle brackets, its folder's name: `[Sales proposals](<skill:sales-proposals>)`. The text says which skills a message
 * asks for, so nothing else has to. The AI never reads the link itself: see `skillsNamed`.
 */
export interface SkillChip {
  id: string;
  title: string;
}

const SCHEME = "skill:";

/**
 * Whether this can be the folder name of one of the user's skills. A built-in guide (an "@" name) can't be chosen. A
 * folder name is at most 255 bytes, or 255 UTF-16 units on Windows, and never longer in UTF-16 units than in bytes.
 */
export const isSkillId = (id: string): boolean => id.length <= 255 && !/^[.@]|[\\/\p{Cc}]|^$/u.test(id);

/** A title on one line, since a chip can't hold a line break. A skill without one goes by its folder's name. */
const oneLine = ({ id, title }: SkillChip): string => title.replace(/[\s\p{Cc}]+/gu, " ").trim() || id;

/** A skill's chip as the message holds it. */
export const skillText = (skill: SkillChip): string => chipLink(oneLine(skill), SCHEME + skill.id);

const chipOf = (title: string, address: string): SkillChip | null => {
  const id = address.slice(SCHEME.length);
  return address.startsWith(SCHEME) && isSkillId(id) ? { id, title } : null;
};

/** The skill's chip `text` starts with, if it starts with one. */
export function skillAt(text: string): (SkillChip & { raw: string }) | null {
  const found = chipLinkAt(text);
  const chip = found && chipOf(found.name, found.address);
  return found && chip ? { raw: found.raw, ...chip } : null;
}

/** The message with each skill's chip replaced by what `write` gives. The rest of the text stays as it is. */
export const eachSkill = (text: string, write: (skill: SkillChip) => string): string =>
  eachChipLink(text, (title, address) => {
    const chip = chipOf(title, address);
    return chip && write(chip);
  });

/** The skills a message asks for, by folder name, each once, in the order of the text. */
export function skillsIn(text: string): string[] {
  const ids = new Set<string>();
  eachSkill(text, ({ id }) => {
    ids.add(id);
    return "";
  });
  return [...ids];
}

/** A brief with the chips of `skills` at its start, where a skill the text doesn't name yet shows. */
export function withSkills(text: string, skills: SkillChip[]): string {
  const there = skillsIn(text);
  const chips = skills.filter((s) => isSkillId(s.id) && !there.includes(s.id)).map(skillText);
  if (!chips.length) return text;
  // A list, a heading or a quote only reads as one at the start of its line.
  const block = /^\s*(?:[-+*>#]|\d+[.)]|```)/.test(text);
  return `${chips.join(" ")}${block ? "\n\n" : " "}${text}`.trim();
}

/** The message as an AI reads it: the words around a chip make sense with the skill's name in its place. */
export const skillsNamed = (text: string): string => eachSkill(text, ({ title }) => `the skill "${title}"`);

/** A title that stays plain text where a chip was, at the start of a line too, where "1." or "#" would mean something. */
const asWords = (title: string): string => plainWords(title).replace(/^(\d{0,9})([-+#=.)])/, "$1\\$2");

/**
 * A message as it's sent from a task in a project: each chip of a skill the user has, on there, with the title it has
 * now, and the skills to follow. A chip of any other skill becomes its title as plain text. With `skills` null they
 * couldn't be read, so the chips stay and the run looks again.
 */
export function placeSkills(
  text: string,
  skills: Skill[] | null,
  projectId: string | null,
): { text: string; skills: string[] } {
  if (!skills) return { text, skills: skillsIn(text) };
  const on = new Map(skills.filter((s) => !s.builtIn && skillOn(s, projectId)).map((s) => [s.id, s]));
  const placed = eachSkill(text, ({ id, title }) => {
    const skill = on.get(id);
    return skill ? skillText(skill) : asWords(title);
  });
  return { text: placed, skills: skillsIn(placed) };
}
