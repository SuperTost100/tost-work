import type { PageViewport } from "pdfjs-dist";
import type { TextContent } from "pdfjs-dist/types/src/display/api";
import { expect, it, vi } from "vitest";
import { citedPlaces } from "@/components/Preview";
import { type Cites, linkCites } from "./cites";

const cites = (open = vi.fn()): Cites => ({ label: (n) => (n <= 5 ? `Source ${n}: Prices` : null), open });
const drawn = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};

it("turns the numbers that have a source into buttons, once, and leaves links and code alone", () => {
  const root = drawn('<p>Dearer [1, 2], see [9]. <a href="https://example.org/">[3]</a> <code>a[4]</code></p>');
  const open = vi.fn();
  linkCites(root, cites(open));
  linkCites(root, cites(open));
  const buttons = [...root.querySelectorAll("button")];
  expect(buttons.map((b) => b.textContent)).toEqual(["1", "2"]);
  expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(["Source 1: Prices", "Source 2: Prices"]);
  expect(root.textContent).toBe("Dearer 12, see [9]. [3] a[4]");
  buttons[1]?.click();
  expect(open).toHaveBeenCalledExactlyOnceWith(2, buttons[1]);
});

it("gives the numbers already drawn the source's new name", () => {
  const root = drawn("<p>Dearer [1]</p>");
  linkCites(root, cites());
  linkCites(root, { ...cites(), label: (n) => `Fonte ${n}: Prezzi` });
  expect(root.querySelector("button")?.getAttribute("aria-label")).toBe("Fonte 1: Prezzi");
});

it("finds where a number is on a PDF's page", () => {
  const viewport = {
    scale: 2,
    width: 200,
    height: 400,
    convertToViewportPoint: (x: number, y: number) => [x * 2, 400 - y * 2],
  } as unknown as PageViewport;
  const item = { str: "ab [3] cd", transform: [1, 0, 0, 1, 10, 100], width: 45, height: 10 };
  const places = citedPlaces({ items: [item, { ...item, str: "none" }] } as unknown as TextContent, viewport);
  // Nine letters of 5 points from x = 10: the brackets go from the fourth to the sixth, over a page 100 points wide.
  expect(places).toHaveLength(1);
  expect(places[0]?.n).toBe(3);
  expect(places[0]?.left).toBeCloseTo(0.25);
  expect(places[0]?.width).toBeCloseTo(0.15);
  expect(places[0]?.top).toBeCloseTo(0.45);
});
