import { useEffect, useRef, useState } from "react";
import type { MessageKey } from "../../../shared/i18n";
import type { BoxAction } from "./boxList";
import type { useT } from "./useT";

/**
 * The menus the task box's "/" list opens. Each belongs to a button on the same screen, and opens from it as a click
 * would do, so the choice is made in one place.
 */
export type BoxMenu = "project" | "model" | "move";

const openers = new Map<BoxMenu, () => void>();

export const openBoxMenu = (name: BoxMenu): void => openers.get(name)?.();

const ACTIONS: Record<BoxMenu, { icon: string; label: MessageKey }> = {
  project: { icon: "folder", label: "box.project" },
  model: { icon: "chip", label: "box.model" },
  move: { icon: "folder", label: "box.move" },
};

/** The row of the "/" list that opens a menu. */
export const menuAction = (t: ReturnType<typeof useT>, name: BoxMenu, label?: MessageKey): BoxAction => ({
  id: name,
  icon: ACTIONS[name].icon,
  label: t(label ?? ACTIONS[name].label),
  run: () => openBoxMenu(name),
});

/** The row of the "/" list that turns deep research (#124) on or off for the message, as the button beside "+" does. */
export const researchAction = (t: ReturnType<typeof useT>, on: boolean, run: () => void): BoxAction => ({
  id: "research",
  icon: "world-2",
  label: t("research.menu"),
  checked: on,
  run,
});

/**
 * A menu that opens from its button, and from the "/" list when it has a `name` there. Closing it gives the focus back
 * to where it was: the button, or the text of the task box. `onOpen` runs each time it opens.
 */
export function useBoxMenu(name: BoxMenu | undefined, onOpen?: () => void) {
  const [open, setOpen] = useState(false);
  const fromBox = useRef(false);
  const opening = useRef(onOpen);
  opening.current = onOpen;
  useEffect(() => {
    if (!name) return;
    const opener = () => {
      fromBox.current = true;
      setOpen(true);
      opening.current?.();
    };
    openers.set(name, opener);
    return () => {
      if (openers.get(name) === opener) openers.delete(name);
    };
  }, [name]);
  return {
    open,
    onOpenChange: (next: boolean) => {
      if (next) fromBox.current = false;
      setOpen(next);
      if (next) opening.current?.();
    },
    finalFocus: () =>
      (fromBox.current && document.querySelector<HTMLElement>(".composer .md-editor.brief [contenteditable]")) || true,
  };
}
