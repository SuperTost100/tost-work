import { describe, expect, it } from "vitest";
import { briefPlain } from "./briefText";

describe("briefPlain", () => {
  it("takes out bold and italic", () => {
    expect(briefPlain("Prepara l'offerta **con i prezzi nuovi**, *subito*")).toBe(
      "Prepara l'offerta con i prezzi nuovi, subito",
    );
    expect(briefPlain("***tutto*** e **a *b* c**")).toBe("tutto e a b c");
  });

  it("takes out bold and italic written with underscores, and leaves underscores inside words", () => {
    expect(briefPlain("Un _corsivo_ e __grassetto__, ___tutto___")).toBe("Un corsivo e grassetto, tutto");
    expect(briefPlain("spese_ottobre.xlsx, a_b_c e __init")).toBe("spese_ottobre.xlsx, a_b_c e __init");
  });

  it("takes out the marks of bulleted and numbered lists", () => {
    expect(briefPlain("Ricordati di:\n\n- usare il modello\n- le date\n\n1. la validità\n2) il referente")).toBe(
      "Ricordati di:\n\nusare il modello\nle date\n\nla validità\nil referente",
    );
  });

  it("keeps characters the box escaped, without their backslash", () => {
    expect(briefPlain("5 \\* 3 \\*non grassetto\\* \\- e \\# e 1\\. punto")).toBe(
      "5 * 3 *non grassetto* - e # e 1. punto",
    );
    expect(briefPlain("\\- not a list")).toBe("- not a list");
  });

  it("leaves plain text alone", () => {
    expect(briefPlain("5 * 3 = 15, 2*3 e C:\\Users\\tost")).toBe("5 * 3 = 15, 2*3 e C:\\Users\\tost");
  });

  it("reads the spaces the writer spells as references", () => {
    expect(briefPlain("&#x20;rientro e&#32;spazio &#xD800;")).toBe(" rientro e spazio &#xD800;");
    // A reference typed as text, which the box writes with its "&" escaped, stays as typed.
    expect(briefPlain("Scrivi \\&#32; così")).toBe("Scrivi &#32; così");
  });
});
