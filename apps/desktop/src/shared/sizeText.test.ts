import { describe, expect, it } from "vitest";
import { GB, sizeText } from "./sizeText";

describe("sizeText", () => {
  it("writes sizes in GB from 0.1 on and in MB below, with the language's decimal mark", () => {
    expect(sizeText("it", 1.8 * GB)).toBe("1,8 GB");
    expect(sizeText("en", 1.8 * GB)).toBe("1.8 GB");
    expect(sizeText("en", 5 * GB)).toBe("5 GB");
    expect(sizeText("en", 38.4 * GB)).toBe("38 GB");
    expect(sizeText("en", 0.2 * GB)).toBe("0.2 GB");
    expect(sizeText("en", 24_300_000)).toBe("24 MB");
  });

  it("never shows a file that takes space as 0", () => {
    expect(sizeText("en", 12)).toBe("0.1 MB");
    expect(sizeText("en", 0)).toBe("0 MB");
  });
});
