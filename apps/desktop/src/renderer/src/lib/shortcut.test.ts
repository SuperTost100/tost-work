import { describe, expect, it } from "vitest";
import { type Language, translate } from "../../../shared/i18n";
import { isSlash, keyCaps } from "./shortcut";

const caps = (combo: string, mac: boolean, lang: Language = "en") =>
  keyCaps(combo, mac, (key) => translate(lang, key)).join(" ");

describe("keyCaps", () => {
  it("writes the keys as a Mac does", () => {
    expect(caps("shift mod N", true)).toBe("⇧ ⌘ N");
    expect(caps("ctrl mod F", true)).toBe("⌃ ⌘ F");
    expect(caps("mod enter", true)).toBe("⌘ ↩");
    expect(caps("tab", true)).toBe("tab");
  });

  it("writes them as Windows and Linux do, Ctrl first, in the interface's language", () => {
    expect(caps("shift mod N", false)).toBe("Ctrl Shift N");
    expect(caps("shift mod N", false, "it")).toBe("Ctrl Maiusc N");
    expect(caps("mod enter", false, "it")).toBe("Ctrl Invio");
    expect(caps("1. space", false, "it")).toBe("1. Spazio");
    expect(caps("tab", false, "it")).toBe("Tab");
  });
});

describe("isSlash", () => {
  it("knows the key on a US and an Italian keyboard, and on a Mac that leaves Shift out", () => {
    expect(isSlash({ key: "/", code: "Slash", shiftKey: false })).toBe(true);
    expect(isSlash({ key: "/", code: "Digit7", shiftKey: true })).toBe(true);
    expect(isSlash({ key: "7", code: "Digit7", shiftKey: true })).toBe(true);
  });

  it("leaves 7 alone, and Shift+7 where that types something else", () => {
    expect(isSlash({ key: "7", code: "Digit7", shiftKey: false })).toBe(false);
    expect(isSlash({ key: "&", code: "Digit7", shiftKey: true })).toBe(false);
  });
});
