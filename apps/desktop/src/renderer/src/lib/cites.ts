import { createContext, type RefObject, useContext, useEffect } from "react";
import { citedParts } from "../../../shared/research";

/** The sources of the deep research on screen (#124), for the numbers that lead to them. */
export interface Cites {
  /** What a number leads to, as a screen reader says it, or null when no source has that number. */
  label: (n: number) => string | null;
  /** Shows a source beside the number that leads to it. */
  open: (n: number, from: HTMLElement) => void;
}

export const CitesContext = createContext<Cites | null>(null);

/** A number that opens its source, for text drawn outside React. */
export function citeButton(n: number, label: string, cites: Cites): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cite";
  button.textContent = String(n);
  button.setAttribute("aria-label", label);
  button.addEventListener("click", () => cites.open(n, button));
  return button;
}

/** Turns the source numbers in what's drawn in `root` into buttons. The ones that are already get the source's name. */
export function linkCites(root: HTMLElement, cites: Cites): void {
  for (const button of root.querySelectorAll("button.cite")) {
    const label = cites.label(Number(button.textContent));
    if (label) button.setAttribute("aria-label", label);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode as Text;
    if (text.data.includes("[") && !text.parentElement?.closest("a, button, code, pre, style")) texts.push(text);
  }
  for (const text of texts) {
    const parts = citedParts(text.data, (n) => cites.label(n) !== null, true);
    if (!parts.some((part) => "n" in part)) continue;
    text.replaceWith(
      ...parts.map((part) => ("n" in part ? citeButton(part.n, cites.label(part.n) ?? "", cites) : part.text)),
    );
  }
}

/** Links the numbers in `ref` to their sources, once something is drawn there and each time `drawn` or the sources change. */
export function useLinkedCites(ref: RefObject<HTMLElement | null>, drawn: unknown): void {
  const cites = useContext(CitesContext);
  useEffect(() => {
    if (ref.current && drawn && cites) linkCites(ref.current, cites);
  }, [ref, cites, drawn]);
}
