import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { BoxItem, BoxList as List } from "@/lib/boxList";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import type { OpenList } from "./taskBoxText";

/** The list's distance from the character that opened it, and from the window's edges. */
const GAP = 6;
const EDGE = 8;

/**
 * The list "/" and "@" open in a task box, under the character or over it when there's no room below. The keys work it
 * from the text, where the focus stays. It's outside the box in the page, so nothing around the box cuts it off.
 */
export function BoxList({
  id,
  open,
  list,
  active,
  anchor,
  onLight,
  onChoose,
}: {
  id: string;
  open: OpenList | null;
  list: List | null;
  /** The id of the row Enter takes. */
  active: string | null;
  /** Where the character is in the window. */
  anchor: () => { left: number; top: number; bottom: number };
  onLight: (item: BoxItem) => void;
  onChoose: (item: BoxItem) => void;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  // Placed after each drawing, since what's typed changes how tall it is.
  const place = useRef(() => {});
  place.current = () => {
    const el = box.current;
    const inner = rows.current;
    if (!el || !inner) return;
    const at = anchor();
    const full = el.offsetHeight - inner.clientHeight + inner.scrollHeight;
    const under = window.innerHeight - EDGE - (at.bottom + GAP);
    const over = at.top - GAP - EDGE;
    const above = full > under && over > under;
    const height = Math.min(full, Math.max(0, above ? over : under));
    el.style.maxHeight = `${Math.max(0, above ? over : under)}px`;
    el.style.top = `${above ? at.top - GAP - height : at.bottom + GAP}px`;
    el.style.left = `${Math.max(EDGE, Math.min(at.left - EDGE, window.innerWidth - EDGE - el.offsetWidth))}px`;
  };
  useLayoutEffect(() => place.current());
  useLayoutEffect(() => {
    if (active !== null) rows.current?.querySelector("[data-highlighted]")?.scrollIntoView?.({ block: "nearest" });
  }, [active]);
  const shown = open !== null && list !== null;
  useLayoutEffect(() => {
    if (!shown) return;
    const again = () => place.current();
    // A press in the list leaves the focus in the text.
    const keepFocus = (e: MouseEvent) => e.preventDefault();
    const el = box.current;
    el?.addEventListener("mousedown", keepFocus);
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, true);
    return () => {
      el?.removeEventListener("mousedown", keepFocus);
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, true);
    };
  }, [shown]);

  const notes = shown ? list.groups.flatMap((g) => g.note ?? []).join(" ") : "";
  let row = -1;
  return createPortal(
    <>
      {/* Always there, so a screen reader hears a sentence that appears in the list, which isn't one of its rows. */}
      <span className="sr-only" role="status">
        {notes}
      </span>
      {shown && (
        <div ref={box} className="menu box-list">
          <div
            ref={rows}
            id={id}
            className="box-rows"
            role="listbox"
            aria-label={t(open.kind === "/" ? "box.slash" : "box.files")}
          >
            {list.groups.map((group, i) => (
              <fieldset key={group.id} aria-label={group.label}>
                {i > 0 && (group.label || group.items.length > 0) && <div className="menu-sep" />}
                {group.label && (
                  <div className="menu-label" aria-hidden="true">
                    {group.label}
                  </div>
                )}
                {group.items.map((item) => {
                  row++;
                  const lit = item.id === active;
                  return (
                    <div
                      key={item.id}
                      id={`${id}-${row}`}
                      className="menu-item"
                      role="option"
                      title={item.title}
                      aria-selected={lit}
                      aria-checked={item.checked}
                      data-highlighted={lit ? "" : undefined}
                      tabIndex={-1}
                      // On a move, not on entering: rows that scroll under a still pointer don't take the light.
                      onMouseMove={() => onLight(item)}
                      // On the press, as the Skills editor's menu.
                      onMouseDown={(e) => {
                        if (e.button !== 0) return;
                        onChoose(item);
                      }}
                    >
                      <Icon name={item.icon} />
                      <span className="name">{item.label}</span>
                      {item.hint && <span className="where">{item.hint}</span>}
                      {item.checked && <Icon name="check" className="menu-check" />}
                    </div>
                  );
                })}
                {group.note && (
                  <p className="menu-note" aria-hidden="true">
                    {group.note}
                  </p>
                )}
              </fieldset>
            ))}
          </div>
          <div className="box-keys" aria-hidden="true">
            {list.items.length > 0 && (
              <>
                <kbd>↑</kbd>
                <kbd>↓</kbd>
                <span>{t("box.keyMove")}</span>
                <kbd>↵</kbd>
                <span>{t("box.keyChoose")}</span>
              </>
            )}
            <kbd>esc</kbd>
            <span>{t("box.keyClose")}</span>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
}
