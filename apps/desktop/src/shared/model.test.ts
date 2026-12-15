import { describe, expect, it } from "vitest";
import {
  answeredOf,
  answerFor,
  answersText,
  answerText,
  DEFAULT_SETTINGS,
  mergeSettings,
  type Question,
  questionItems,
  sectionOn,
} from "./model";

describe("sectionOn", () => {
  it("follows the level when the user hasn't chosen", () => {
    expect(sectionOn({ level: "beginner", sections: {} }, "skills")).toBe(true);
    expect(sectionOn({ level: "beginner", sections: {} }, "jobs")).toBe(false);
    expect(sectionOn({ level: "intermediate", sections: {} }, "board")).toBe(true);
    expect(sectionOn({ level: "expert", sections: {} }, "board")).toBe(true);
  });

  it("keeps the user's own choice over the level's", () => {
    expect(sectionOn({ level: "beginner", sections: { jobs: true } }, "jobs")).toBe(true);
    expect(sectionOn({ level: "expert", sections: { skills: false } }, "skills")).toBe(false);
  });
});

describe("mergeSettings", () => {
  const base = { ...DEFAULT_SETTINGS, level: "beginner" as const };

  it("keeps a switch the user turned against their level", () => {
    const next = mergeSettings(base, { sections: { jobs: true } });
    expect(next.sections).toEqual({ jobs: true });
    expect(sectionOn(next, "jobs")).toBe(true);
  });

  it("forgets a switch turned back to what the level shows", () => {
    const off = mergeSettings(base, { sections: { skills: false } });
    expect(mergeSettings(off, { sections: { skills: true } }).sections).toEqual({});
  });

  it("puts every switch back to the new level's when the level changes", () => {
    const own = mergeSettings(base, { sections: { jobs: true, skills: false } });
    const next = mergeSettings(own, { level: "intermediate" });
    expect(next.sections).toEqual({});
    expect(sectionOn(next, "skills")).toBe(true);
    expect(sectionOn(next, "board")).toBe(true);
    // Picking the same level again changes nothing.
    expect(mergeSettings(own, { level: "beginner" }).sections).toEqual({ jobs: true, skills: false });
  });

  it("takes the notifications it's given", () => {
    const next = mergeSettings(base, { notify: { ...base.notify, done: "normal" } });
    expect(next.notify).toEqual({ ...base.notify, done: "normal" });
  });
});

describe("questions that take several answers", () => {
  const many = { text: "Which activities?", options: ["Hiking", "Cooking class, with lunch", "Museum"], many: true };
  const round: Question = { id: "r1", text: "Who pays?", options: ["Us", "Them"], more: [many] };

  it("keeps a saved single-answer question as it was", () => {
    expect(questionItems({ id: "q", text: "Who pays?", options: ["Us", "Them"] })).toEqual([
      { text: "Who pays?", options: ["Us", "Them"] },
    ]);
    expect(questionItems({ id: "q", ...many })[0]?.many).toBe(true);
  });

  it("keeps only the question's own options, once each and in its order", () => {
    expect(answerFor(many, { picked: ["Museum", "Hiking", "Museum", "Skydiving"], own: " also a dinner " })).toEqual({
      picked: ["Hiking", "Museum"],
      own: "also a dinner",
    });
    // A plain answer, as the board or an older caller sends it: one option, or else the user's own words.
    expect(answerFor(many, "Museum")).toEqual({ picked: ["Museum"], own: "" });
    expect(answerFor(many, "Something else")).toEqual({ picked: [], own: "Something else" });
    // Ticked boxes don't fit a question that takes one answer.
    expect(answerFor({ text: "Who pays?", options: ["Us", "Them"] }, { picked: ["Us"], own: "" })).toBeNull();
  });

  it("keeps a ticked answer once when the question lists it twice", () => {
    const twice = { text: "Which activities?", options: ["Hiking", "Hiking", "Museum"], many: true };
    expect(answerFor(twice, { picked: ["Hiking"], own: "" })).toEqual({ picked: ["Hiking"], own: "" });
  });

  it("puts each ticked answer on its own line for the agent, with the user's words after them", () => {
    expect(answerText({ picked: ["Hiking", "Cooking class, with lunch"], own: "" })).toBe(
      "- Hiking\n- Cooking class, with lunch",
    );
    expect(answerText({ picked: ["Hiking"], own: "And a dinner" })).toBe(
      "- Hiking\nAlso, in my own words: And a dinner",
    );
    expect(answerText({ picked: [], own: "Only a dinner" })).toBe(
      "None of the options. In my own words: Only a dinner",
    );
    expect(answersText(round, ["Us", { picked: ["Hiking", "Museum"], own: "" }])).toBe(
      "Who pays?\n→ Us\n\nWhich activities? (more than one allowed)\n- Hiking\n- Museum",
    );
  });

  it("keeps the ticked answers apart from the user's words for the task screen", () => {
    expect(answeredOf(round, ["Them", { picked: ["Museum"], own: "And a dinner" }])).toEqual([
      { question: "Who pays?", answer: "Them" },
      { question: "Which activities?", answer: "And a dinner", picked: ["Museum"] },
    ]);
  });
});
