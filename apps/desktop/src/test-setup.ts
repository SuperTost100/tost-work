import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { forgetModelChoices } from "@/lib/lastModelChoices";
import { clearUnsent } from "@/lib/useUnsent";

// Testing Library only cleans up on its own when Vitest globals are on, which they aren't here.
afterEach(() => {
  cleanup();
  clearUnsent();
  forgetModelChoices();
});

// jsdom lays nothing out and has no rectangles for a range, which the task box's editor measures to scroll the caret
// into view after an edit.
if (typeof Range !== "undefined" && !("getClientRects" in Range.prototype)) {
  const none = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Object.assign(Range.prototype, { getClientRects: none, getBoundingClientRect: () => new DOMRect() });
}
