import type { MessageKey } from "./i18n";

/**
 * One shortcut: its keys with a space between them, the ones held down first, in the order a Mac writes them. `mod` is
 * ⌘ on a Mac and Ctrl elsewhere; `shift`, `ctrl`, `enter`, `tab`, `esc`, `space`, `up` and `down` are written as the
 * computer in use writes them; any other key is written as it is here.
 */
export type Combo = string;

export interface ShortcutRow {
  label: MessageKey;
  /** Fainter, after the label: where or when it works. */
  note?: MessageKey;
  /** With `mac` null, the shortcut is only for Windows and Linux, and a Mac doesn't list it. */
  keys: Combo | { mac: Combo | null; other: Combo };
  /** A second shortcut in the same row: another way to do the same thing (`or`), or the second thing named (`and`). */
  more?: { join: "or" | "and"; keys: Combo };
}

export interface ShortcutGroup {
  title: MessageKey;
  rows: ShortcutRow[];
}

/** A shortcut's keys on this computer, or null when it has none here. */
export const keysOn = ({ keys }: ShortcutRow, isMac: boolean): Combo | null =>
  typeof keys === "string" ? keys : isMac ? keys.mac : keys.other;

/**
 * Every shortcut the Keyboard shortcuts card lists, grouped by where it works, and only the ones that do. A new menu
 * accelerator goes here too, or the test in `appMenu.test.ts` fails. The card splits the groups over two columns in
 * this order.
 */
export const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "shortcuts.everywhere",
    rows: [
      { label: "appMenu.newTask", keys: "mod N" },
      { label: "shortcuts.newProject", keys: "shift mod N" },
      { label: "shortcuts.quickEdit", keys: "mod O" },
      { label: "search.label", keys: "mod K" },
      { label: "shortcuts.sidebar", note: "shortcuts.notTyping", keys: "mod B" },
      { label: "nav.settings", keys: "mod ," },
      { label: "appMenu.textBigger", keys: "mod +" },
      { label: "appMenu.textSmaller", keys: "mod −" },
      { label: "shortcuts.textNormal", keys: "mod 0" },
      { label: "appMenu.fullScreen", keys: { mac: "ctrl mod F", other: "F11" } },
      { label: "guide.title", keys: { mac: null, other: "F1" } },
      { label: "shortcuts.title", keys: "mod /" },
      { label: "shortcuts.close", keys: "esc" },
    ],
  },
  {
    title: "shortcuts.inSearch",
    rows: [
      { label: "shortcuts.results", keys: "up down" },
      { label: "shortcuts.openResult", keys: "enter" },
    ],
  },
  {
    title: "shortcuts.inBox",
    rows: [
      { label: "shortcuts.send", keys: "enter", more: { join: "or", keys: "mod enter" } },
      { label: "shortcuts.newLine", keys: "shift enter" },
      { label: "shortcuts.slash", keys: "/" },
      { label: "shortcuts.mention", keys: "@" },
      { label: "shortcuts.take", keys: "enter", more: { join: "or", keys: "tab" } },
      { label: "editor.bold", keys: "mod B" },
      { label: "editor.italic", keys: "mod I" },
      { label: "editor.bullets", note: "shortcuts.lineStart", keys: "- space" },
      { label: "editor.numbers", note: "shortcuts.lineStart", keys: "1. space" },
    ],
  },
  {
    title: "shortcuts.inTask",
    rows: [
      { label: "shortcuts.stop", keys: "mod ." },
      { label: "menu.reveal", keys: "shift mod R" },
      { label: "shortcuts.answers", keys: "up down" },
      { label: "shortcuts.tick", keys: "space" },
    ],
  },
  {
    title: "shortcuts.inSkills",
    rows: [
      { label: "shortcuts.turnInto", note: "shortcuts.lineStart", keys: "/" },
      { label: "shortcuts.boldItalic", keys: "mod B", more: { join: "and", keys: "mod I" } },
      { label: "shortcuts.writeSkill", keys: "mod enter" },
    ],
  },
];
