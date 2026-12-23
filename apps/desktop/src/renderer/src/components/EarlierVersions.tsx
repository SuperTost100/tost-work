import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Choice } from "@/components/Choice";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi, VersionsCount, VersionsSpace } from "../../../shared/api";
import type { MessageKey } from "../../../shared/i18n";
import { type Settings, VERSIONS_DAYS, VERSIONS_GB } from "../../../shared/model";
import { GB, sizeText } from "../../../shared/sizeText";

/** A limit's options as the segmented choice takes them: text, with "null" for no limit. */
const asText = (values: readonly (number | null)[]) => values.map(String);
const fromText = <V extends number | null>(values: readonly V[], text: string): V | undefined =>
  values.find((v) => String(v) === text);

/** "214 versions of 37 tasks", with the words for one or many of each. */
function useCount() {
  const t = useT();
  return (
    { versions, tasks }: VersionsCount,
    n: { one: MessageKey; many: MessageKey },
    of: { one: MessageKey; many: MessageKey },
  ) => {
    const counted = versions === 1 ? t(n.one) : t(n.many, { n: String(versions) });
    return t(tasks === 1 ? of.one : of.many, { versions: counted, n: String(tasks) });
  };
}

const VERSIONS = { one: "versions.one", many: "versions.many" } as const;
const OPEN = { one: "versions.openOne", many: "versions.openMany" } as const;

/**
 * The earlier versions of files in Settings (#32): the space they take, the button that frees it, and the two limits
 * that remove the old ones. The numbers on the page and in the card come from the main process, which counts the copies
 * on disk each time.
 */
export function EarlierVersions({
  api,
  settings,
  onSave,
}: {
  api: TostWorkApi;
  settings: Settings;
  onSave: (patch: Partial<Settings>) => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const count = useCount();
  const [space, setSpace] = useState<VersionsSpace | null>(null);
  const [freed, setFreed] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const counting = useRef(false);
  const read = useCallback(
    () =>
      api.files.versions().then(
        (now) => {
          setSpace(now);
          return now;
        },
        (err: unknown) => {
          setError(errorText(err));
          return null;
        },
      ),
    [api],
  );
  useEffect(() => {
    void read();
  }, [read]);

  const max = settings.versionsGb === null ? null : settings.versionsGb * GB;
  const line = () => {
    if (!space) return null;
    if (space.versions === 0) return t("versions.empty");
    const words = {
      size: sizeText(lang, space.size),
      count: count(
        space,
        VERSIONS,
        space.free.versions === 0 ? OPEN : { one: "versions.ofOne", many: "versions.ofMany" },
      ),
    };
    if (max === null) return t("versions.used", words);
    return t(space.size > max ? "versions.over" : "versions.usedOf", { ...words, max: sizeText(lang, max) });
  };

  return (
    <div className="sgroup">
      <h2>{t("versions.title")}</h2>
      <div className="srow">
        <div className="lbl">
          <b>{t("versions.space")}</b>
          <span>{line()}</span>
          {space !== null && space.versions > 0 && max !== null && (
            <span className="meter" aria-hidden="true">
              <i style={{ width: `${Math.min(100, Math.round((space.size / max) * 100))}%` }} />
            </span>
          )}
          {freed && (
            <span className="freed" role="status">
              {freed}
            </span>
          )}
          {error && (
            <span className="fld-error" role="alert">
              {error}
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn"
          disabled={!space?.free.versions}
          onClick={() => {
            // One count at a time: a second one, ending with the card open, would change what the card removes.
            if (counting.current) return;
            counting.current = true;
            setError(null);
            setFreed(null);
            // Counted again: tasks may have changed since the page opened, and the card says what will go.
            void read().then((now) => {
              counting.current = false;
              if (now && now.free.versions > 0) setAsking(true);
            });
          }}
        >
          {t("versions.free")}
        </button>
      </div>
      <div className="srow">
        <div className="lbl">
          <b>{t("versions.days")}</b>
          <span>{t("versions.days.d")}</span>
        </div>
        <Choice
          label={t("versions.days")}
          name="versions-days"
          options={asText(VERSIONS_DAYS)}
          value={String(settings.versionsDays)}
          text={(days) => t(`versions.days.${days}` as MessageKey)}
          onChange={(days) => onSave({ versionsDays: fromText(VERSIONS_DAYS, days) })}
        />
      </div>
      <div className="srow">
        <div className="lbl">
          <b>{t("versions.gb")}</b>
          <span>{t("versions.gb.d")}</span>
        </div>
        <Choice
          label={t("versions.gb")}
          name="versions-gb"
          options={asText(VERSIONS_GB)}
          value={String(settings.versionsGb)}
          text={(gb) => (gb === "null" ? t("versions.gb.null") : `${gb} GB`)}
          onChange={(gb) => onSave({ versionsGb: fromText(VERSIONS_GB, gb) })}
        />
      </div>
      <p className="t3 note">{t("versions.note")}</p>
      {space && (
        <FreeDialog
          open={asking}
          space={space}
          onClose={() => setAsking(false)}
          onConfirm={async () => {
            const done = await api.files.freeVersions();
            setSpace(done.space);
            setFreed(done.freed > 0 ? t("versions.freed", { size: sizeText(lang, done.freed) }) : null);
            if (done.failed > 0) setError(t("versions.failed"));
          }}
        />
      )}
    </div>
  );
}

/** The card before the versions go: how many and how much space, and what stays. */
function FreeDialog({
  open,
  space,
  onConfirm,
  onClose,
}: {
  open: boolean;
  space: VersionsSpace;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const count = useCount();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const goes = count(
    space.free,
    { one: "versions.card.one", many: "versions.card.many" },
    { one: "versions.card.closedOne", many: "versions.card.closedMany" },
  );
  const stays = [
    t("versions.card.files"),
    ...(space.open.versions > 0
      ? [
          t("versions.card.open", {
            count: count(space.open, VERSIONS, OPEN),
            size: sizeText(lang, space.open.size),
          }),
        ]
      : []),
  ];
  return (
    <AlertDialog.Root open={open} onOpenChange={(isOpen) => !isOpen && !working && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="dlg-backdrop" />
        <AlertDialog.Popup className="modal confirmmodal resetmodal" initialFocus={cancel}>
          <div className="cb">
            <AlertDialog.Title render={<b />}>{t("versions.card.title")}</AlertDialog.Title>
            <AlertDialog.Description render={<div className="detail" />}>
              <p className="t2">{t("versions.card.lede", { size: sizeText(lang, space.free.size) })}</p>
            </AlertDialog.Description>
            <div className="fate">
              <div className="k">{t("versions.card.goes")}</div>
              <ul className="goes">
                <li className="fl">
                  <Icon name="close" size={15} className="fic" />
                  <span>{goes}</span>
                </li>
              </ul>
              <div className="k">{t("versions.card.stays")}</div>
              <ul className="stays">
                {stays.map((line) => (
                  <li key={line} className="fl">
                    <Icon name="check" size={15} className="fic" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
            {error && (
              <p className="fld-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="mf">
            <span className="grow" />
            <button ref={cancel} type="button" className="btn" onClick={onClose} disabled={working}>
              {t("dialog.cancel")}
            </button>
            <button
              type="button"
              className={`btn danger fill${working ? " busy" : ""}`}
              disabled={working}
              onClick={() => {
                setWorking(true);
                setError(null);
                onConfirm()
                  .then(onClose, (err: unknown) => setError(errorText(err)))
                  .finally(() => setWorking(false));
              }}
            >
              {t("versions.card.yes")}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
