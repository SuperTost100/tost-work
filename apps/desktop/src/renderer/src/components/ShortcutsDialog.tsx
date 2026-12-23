import { Dialog } from "@base-ui/react/dialog";
import { useRef } from "react";
import { keyCaps } from "@/lib/shortcut";
import { useT } from "@/lib/useT";
import { type Combo, keysOn, SHORTCUTS } from "../../../shared/shortcuts";

/**
 * The keyboard shortcuts, grouped by where they work (#171), over the screen the user is on. Opened from Help, from
 * Settings and with ⌘/ or Ctrl+/, which closes it too, as Escape does.
 */
export function ShortcutsDialog({
  open,
  onOpenChange,
  isMac,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isMac: boolean;
}) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  const caps = (combo: Combo) => keyCaps(combo, isMac, t).map((key) => <kbd key={key}>{key}</kbd>);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="dlg-backdrop" />
        <Dialog.Popup
          className="dlg shortcuts"
          // In a short window the list scrolls, so it takes the focus and the arrows move it at once. Else Close does.
          initialFocus={() => {
            const box = list.current;
            return box && box.scrollHeight > box.clientHeight ? box : true;
          }}
        >
          <Dialog.Title className="dlg-title">{t("shortcuts.title")}</Dialog.Title>
          <div className="shortcuts-list" ref={list}>
            <div className="shortcuts-cols">
              {SHORTCUTS.map((group) => (
                <section key={group.title} aria-labelledby={group.title}>
                  <h3 id={group.title}>{t(group.title)}</h3>
                  <dl>
                    {group.rows.map((row) => {
                      const { label, note, more } = row;
                      const keys = keysOn(row, isMac);
                      if (!keys) return null;
                      return (
                        <div key={label}>
                          <dt>
                            {t(label)}
                            {note && <span className="t3"> {t(note)}</span>}
                          </dt>
                          <dd>
                            {caps(keys)}
                            {more && (
                              <>
                                <span>{t(`shortcuts.${more.join}`)}</span>
                                {caps(more.keys)}
                              </>
                            )}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </section>
              ))}
            </div>
          </div>
          <div className="shortcuts-foot">
            <p>{t("shortcuts.system")}</p>
            <Dialog.Close className="btn">{t("dialog.close")}</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
