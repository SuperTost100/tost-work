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

/** The contenteditable values that set an element's editing state. Any other value inherits it from the parent. */
const SETS_EDITING = '[contenteditable=""], [contenteditable="true" i], [contenteditable="plaintext-only" i]';
const SETS_STATE = `${SETS_EDITING}, [contenteditable="false" i]`;

/**
 * Whether the user can type into `el`. jsdom has no isContentEditable, so this reads the attributes the way Chromium
 * does: the nearest element with a valid value decides.
 */
const editable = (el: Element | null) => el?.closest(SETS_STATE)?.matches(SETS_EDITING) ?? false;

/**
 * Whether Chromium tabs to `el` although its tabIndex reads -1: an editor's outer element (Milkdown's included), or a
 * box that scrolls. A box that scrolls is a stop only when nothing inside it is, which the caller checks.
 */
function implicitStop(el: HTMLElement): "editor" | "scroller" | null {
  // An explicit negative tabindex takes the element out. An invalid one, such as "", is ignored, as Chromium does.
  if (Number.parseInt(el.getAttribute("tabindex") ?? "", 10) < 0) return null;
  if (editable(el) && !editable(el.parentElement)) return "editor";
  const tall = el.scrollHeight > el.clientHeight;
  const wide = el.scrollWidth > el.clientWidth;
  if (!tall && !wide) return null;
  const style = getComputedStyle(el);
  const scrolls = (overflow: string) => overflow === "auto" || overflow === "scroll";
  return (tall && scrolls(style.overflowY)) || (wide && scrolls(style.overflowX)) ? "scroller" : null;
}

/**
 * What Tab reaches inside `box`, in order: what Chromium 142 tabs to, as checked in Electron 45.
 * shortcut: a positive tabindex would come first; the app uses none.
 */
function tabStops(box: Element): HTMLElement[] {
  const stops: HTMLElement[] = [];
  // From the end, so that when a box that scrolls comes up, the stops inside it are already known. They follow it in
  // document order, so if any of them is a stop, the stop found last is one of them.
  for (const el of [...box.querySelectorAll<HTMLElement>("*")].reverse()) {
    if (
      el.matches(":disabled") ||
      el.closest("[inert]") ||
      // jsdom has no layout to check, so there every element counts as shown.
      !(el.checkVisibility?.({ visibilityProperty: true }) ?? true)
    )
      continue;
    const implicit = el.tabIndex >= 0 ? null : implicitStop(el);
    if (el.tabIndex >= 0 || implicit === "editor" || (implicit === "scroller" && !el.contains(stops.at(-1) ?? null)))
      stops.push(el);
  }
  return stops.reverse();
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
