import { describe, expect, it } from "vitest";
import { partialSkill, skillWritten, trialPick, writingPick } from "./skillAi";

describe("partialSkill", () => {
  const whole = JSON.stringify({
    name: "Solleciti di pagamento",
    when: "Quando l'utente chiede un sollecito.",
    steps: '## Prima\n\n1. Trova la **fattura** e il "numero".',
    decided: ["la scadenza a 7 giorni"],
  });

  it("gives each field only once its text has arrived whole", () => {
    const cut = whole.indexOf("Quando") + 6;
    expect(partialSkill(whole.slice(0, cut))).toEqual({ title: "Solleciti di pagamento" });
    expect(partialSkill(whole)).toEqual({
      title: "Solleciti di pagamento",
      description: "Quando l'utente chiede un sollecito.",
      steps: '## Prima\n\n1. Trova la **fattura** e il "numero".',
    });
  });

  it("reads escaped quotes and new lines as text, not as the end of the field", () => {
    const upToQuote = whole.slice(0, whole.indexOf('\\"numero') + 2);
    expect(partialSkill(upToQuote).steps).toBeUndefined();
  });

  it("doesn't take a key written inside another field for the field", () => {
    const json = '{"name":"X","when":"says \\"steps\\": \\"no\\" here';
    expect(partialSkill(json)).toEqual({ title: "X" });
  });

  it("gives nothing for text before the JSON starts", () => {
    expect(partialSkill("")).toEqual({});
    expect(partialSkill('{"na')).toEqual({});
  });
});

describe("skillWritten", () => {
  it("cleans the draft: one-line name and description, trimmed steps, decisions without full stops", () => {
    expect(
      skillWritten({
        name: "  Verbali\ndi riunione ",
        when: "Quando l'utente\n ha una trascrizione.",
        steps: "\n\n- Chi c'era\n\n",
        decided: ["una pagina sola.", "", 3, "chi fa cosa;"],
      }),
    ).toEqual({
      title: "Verbali di riunione",
      description: "Quando l'utente ha una trascrizione.",
      steps: "- Chi c'era",
      decided: ["una pagina sola", "chi fa cosa"],
    });
  });

  it("refuses an answer that isn't a draft", () => {
    expect(skillWritten(null)).toBeNull();
    expect(skillWritten("text")).toBeNull();
    expect(skillWritten({ name: "X", when: "Y" })).toBeNull();
    expect(skillWritten({ name: " ", when: "Y", steps: "Z", decided: [] })).toBeNull();
    expect(skillWritten({ name: "X", when: "Y", steps: "  ", decided: [] })).toBeNull();
  });

  it("takes a missing list of decisions as none, and keeps at most six", () => {
    expect(skillWritten({ name: "X", when: "Y", steps: "Z" })?.decided).toEqual([]);
    const many = Array.from({ length: 9 }, (_, i) => `d${i}`);
    expect(skillWritten({ name: "X", when: "Y", steps: "Z", decided: many })?.decided).toHaveLength(6);
  });

  it("cuts fields to what the editor takes", () => {
    const written = skillWritten({ name: "n".repeat(300), when: "w".repeat(2000), steps: "s", decided: [] });
    expect(written?.title).toHaveLength(200);
    expect(written?.description).toHaveLength(1024);
  });
});

describe("which AI writes and tries a skill", () => {
  const fast = { preset: "fast" } as const;
  const model = { ai: "claude", model: "claude-opus-5-5", effort: "high" } as const;

  it("writes on Thorough and tries on Balanced up to Intermediate, whatever the window asks", () => {
    for (const level of ["beginner", "intermediate"] as const) {
      expect(writingPick(level, fast)).toEqual({ preset: "thorough" });
      expect(trialPick(level, fast)).toEqual({ preset: "balanced" });
      expect(trialPick(level, model)).toEqual({ preset: "balanced" });
    }
  });

  it("takes the user's choice of the three from Advanced, and a model from the full list only at Expert", () => {
    expect(writingPick("advanced", fast)).toEqual(fast);
    expect(trialPick("advanced", fast)).toEqual(fast);
    expect(writingPick("advanced", model)).toEqual({ preset: "thorough" });
    expect(writingPick("expert", model)).toEqual(model);
    expect(trialPick("expert", model)).toEqual(model);
  });

  it("starts on the same default from Advanced when the window names nothing", () => {
    expect(writingPick("expert")).toEqual({ preset: "thorough" });
    expect(trialPick("advanced")).toEqual({ preset: "balanced" });
  });
});
