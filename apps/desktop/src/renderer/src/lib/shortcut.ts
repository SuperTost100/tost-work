import type { MessageKey } from "../../../shared/i18n";
import type { Combo } from "../../../shared/shortcuts";

/** Whether the app runs on a Mac, where shortcuts use ⌘ rather than Ctrl. */
export const onMac = (): boolean => typeof window !== "undefined" && window.tostWork?.platform === "darwin";

/** A shortcut as the platform writes it: ⌘N on a Mac, Ctrl+N elsewhere. */
export const shortcut = (key: string, mac = onMac()): string =>
  mac ? `⌘${key === "Enter" ? "↩" : key}` : `Ctrl+${key}`;

/** A tooltip with the shortcut after the label, as menus show it. */
export const withShortcut = (label: string, key: string, mac = onMac()): string => `${label} (${shortcut(key, mac)})`;

/** The keys of a shortcut from the shared list, one by one, as the computer in use writes them. */
export function keyCaps(combo: Combo, mac: boolean, t: (key: MessageKey) => string): string[] {
  const names: Record<string, string> = {
    mod: mac ? "⌘" : "Ctrl",
    ctrl: mac ? "⌃" : "Ctrl",
    shift: mac ? "⇧" : t("shortcuts.shift"),
    enter: mac ? "↩" : t("task.keyEnter"),
    esc: mac ? "esc" : "Esc",
    tab: mac ? "tab" : "Tab",
    space: t("task.keySpace"),
    up: "↑",
    down: "↓",
  };
  const keys = combo.split(" ");
  // A Mac writes ⇧⌘N, Windows and Linux Ctrl+Shift+N.
  if (!mac && keys[0] === "shift" && keys[1] === "mod") keys.splice(0, 2, "mod", "shift");
  return keys.map((key) => names[key] ?? key);
}

/**
 * Whether the key pressed is "/", wherever the keyboard has it: an Italian one has it on Shift+7. A Mac can leave Shift
 * out of the key while ⌘ is down, and say "7" there.
 */
export const isSlash = (e: Pick<KeyboardEvent, "key" | "code" | "shiftKey">): boolean =>
  e.key === "/" || (e.key === "7" && e.shiftKey && e.code === "Digit7");
