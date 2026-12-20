/** The keys that move focus. Typing, shortcuts and a key such as Shift on its own don't. */
const MOVING_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/**
 * Marks the page with `data-keys` while the user moves around with the keyboard, and clears it on the next click or
 * tap, so the stylesheet draws focus rings only then. Chromium alone also turns on :focus-visible when any key is
 * pressed after a click, Shift included, which drew a ring on a clicked task in Recent tasks.
 */
export function trackKeyboardNav(doc: Document = document): () => void {
  const root = doc.documentElement;
  const onKey = (e: KeyboardEvent) => {
    if (MOVING_KEYS.has(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) root.dataset.keys = "";
  };
  const onPointer = () => {
    delete root.dataset.keys;
  };
  doc.addEventListener("keydown", onKey, true);
  doc.addEventListener("pointerdown", onPointer, true);
  return () => {
    doc.removeEventListener("keydown", onKey, true);
    doc.removeEventListener("pointerdown", onPointer, true);
    onPointer();
  };
}

/** What Tab reaches inside `box`, in order. shortcut: a positive tabindex would come first; the app uses none. */
function tabStops(box: Element): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>("*")].filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(":disabled") &&
      !el.closest("[inert]") &&
      // jsdom has no layout to check, so there every element counts as shown.
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );
}

/**
 * Tab from a dialog's last stop goes to its first, and Shift+Tab from its first to its last. Base UI keeps focus in a
 * dialog with a hidden stop on each side, which hands focus back a frame later, so focus left the dialog for that frame.
 * Every dialog in the app is modal, so this holds for each one.
 */
export function keepTabInDialogs(doc: Document = document): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const at = doc.activeElement;
    const box = at?.closest('[role="dialog"], [role="alertdialog"]');
    if (!box) return;
    const stops = tabStops(box);
    const edge = e.shiftKey ? stops[0] : stops.at(-1);
    const next = e.shiftKey ? stops.at(-1) : stops[0];
    if (at !== edge || !next) return;
    e.preventDefault();
    next.focus();
  };
  doc.addEventListener("keydown", onKey);
  return () => doc.removeEventListener("keydown", onKey);
}
