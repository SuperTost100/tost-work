import type { Language } from "./i18n";

/** Limits and sizes count a GB as the systems' own file managers on a Mac and Linux do. */
export const GB = 1_000_000_000;
const MB = 1_000_000;

/** A size as people read it: "1,8 GB", "240 MB", and never 0 for something that takes space. */
export function sizeText(lang: Language, bytes: number): string {
  // From 0.1 GB on, the unit of the limits, so the two read side by side.
  const [value, unit] = bytes >= GB / 10 ? [bytes / GB, "GB"] : [bytes / MB, "MB"];
  // Rounded down to nothing, something would read as no space at all.
  const shown = bytes > 0 ? Math.max(value, 0.1) : 0;
  const digits = new Intl.NumberFormat(lang === "it" ? "it-IT" : "en-GB", {
    maximumFractionDigits: shown < 10 ? 1 : 0,
  });
  return `${digits.format(shown)} ${unit}`;
}
