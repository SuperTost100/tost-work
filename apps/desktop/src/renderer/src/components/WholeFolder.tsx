import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useContext, useRef, useState } from "react";
import { fileName } from "@/components/FileLine";
import { GuideHelp } from "@/components/GuideHelp";
import { errorText } from "@/lib/errorText";
import { Icon, type IconName } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import type { Language, MessageKey } from "../../../shared/i18n";
import { type FolderPlan, lastInstruction, type Task } from "../../../shared/model";
import { sizeText } from "../../../shared/sizeText";

/** "at 15:02", with the day when it isn't today's. */
export function useWhen(): (at: string) => string {
  const t = useT();
  const lang = useContext(LanguageContext);
  return (at) => {
    const when = new Date(at);
    const time = when.toLocaleTimeString(lang === "it" ? "it" : "en-GB", { hour: "2-digit", minute: "2-digit" });
    if (when.toDateString() === new Date().toDateString()) return t("folder.at", { time });
    const day = when.toLocaleDateString(lang === "it" ? "it" : "en-GB", { day: "numeric", month: "long" });
    return t("folder.atDay", { time, day });
  };
}

/**
 * What the folder's row says and offers, from the task alone. Null for a task with nothing to say about its folder: a
 * quick edit, which works on copies, or one from before folders were copied that changed no file.
 */
export function folderRow(
  task: Task,
  lang: Language,
): { say: MessageKey; size?: string; action?: "restore" | "undo" | "details" } | null {
  if (task.projectId === null || task.status === "draft") return null;
  if (task.status === "running" || task.status === "needs-you") return { say: "folder.running" };
  const { folder } = task;
  // The copy goes back to one message only. An older version of the app can have run the task since.
  if (!folder || folder.msg !== lastInstruction(task.messages))
    return task.files.some((f) => f.role === "made") ? { say: "folder.old" } : null;
  if (folder.off === "large")
    return folder.size === undefined
      ? { say: "folder.many" }
      : { say: "folder.large", size: sizeText(lang, folder.size) };
  if (folder.off) return { say: `folder.${folder.off}` };
  if (folder.restored?.failed) return { say: "folder.partly", ...(folder.removed ? {} : { action: "details" }) };
  if (folder.restored) return { say: "folder.restored", ...(folder.removed ? {} : { action: "undo" }) };
  if (folder.removed) return { say: "folder.removed" };
  if (folder.changed === 0) return { say: "folder.same" };
  return { say: "folder.before", action: "restore" };
}

/** Why the folder has no copy to go back to. For these the guide says what can be done all the same. */
const NO_COPY: readonly MessageKey[] = [
  "folder.large",
  "folder.many",
  "folder.room",
  "folder.failed",
  "folder.old",
  "folder.removed",
];

const ACTION = { restore: "folder.restore", undo: "folder.undo", details: "folder.details" } as const;

/**
 * The row under the task's files that puts the whole folder back as it was before the user's last message (#31), or
 * undoes that. When it can't, the row says why. Its card first lists what comes back, what goes to the Trash and what
 * stays.
 */
export function WholeFolder({
  api,
  task,
  busy = false,
  onError,
}: {
  api: TostWorkApi;
  task: Task;
  /** Another task is working in the same folder, so nothing in it can be put back now. */
  busy?: boolean;
  onError: (error: unknown) => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const when = useWhen();
  // With the copy it was made for: a new message has another, and the card of the old one must not restore that.
  const [asked, setAsked] = useState<{ plan: FolderPlan; dir?: string } | null>(null);
  const plan = asked && asked.dir === task.folder?.dir ? asked.plan : null;
  const [open, setOpen] = useState<"card" | "result" | null>(null);
  const [working, setWorking] = useState(false);
  const own = folderRow(task, lang);
  const row = busy && own?.action && own.action !== "details" ? { say: "folder.busy" as const } : own;
  if (!row) return null;
  const text = t(row.say, { size: own?.size ?? "", when: when(task.folder?.at ?? task.createdAt) });
  const name = (path: string) => shortPath(task, path);
  /** Runs one step at a time: comparing or writing a large folder takes a moment, and a second click would start again. */
  const run = (work: () => Promise<unknown>) => {
    if (working) return;
    setWorking(true);
    work()
      .catch(onError)
      .finally(() => setWorking(false));
  };
  const undo = () =>
    run(async () => {
      const { stayed } = await api.files.undoFolder(task.id);
      setOpen(null);
      if (stayed.length)
        onError(new Error(t("folder.undo.stayed", { files: stayed.map((s) => name(s.path)).join(", ") })));
    });
  // Asked for now, since the files may have changed since the task stopped.
  const ask = () =>
    run(async () => {
      const dir = task.folder?.dir;
      setAsked({ plan: await api.files.folderPlan(task.id), dir });
      setOpen("card");
    });
  const said = (
    <>
      <Icon name="history" />
      <span className="grow">
        <span className="k">{t("folder.title")}</span>
        <span className="v">{text}</span>
        {NO_COPY.includes(row.say) && <GuideHelp on="cantRestore" />}
      </span>
    </>
  );
  const action = row === own ? own.action : undefined;
  return (
    <>
      {action ? (
        <button
          type="button"
          className="setrow press folder-row"
          aria-disabled={working}
          onClick={action === "restore" ? ask : action === "undo" ? undo : () => setOpen("result")}
        >
          {said}
          <span className="act">{t(ACTION[action])}</span>
        </button>
      ) : (
        <div className="setrow folder-row off">{said}</div>
      )}
      {plan && open === "card" && (
        <FolderCard
          task={task}
          plan={plan}
          onClose={() => setOpen(null)}
          onRestore={async () => {
            const { folder } = await api.files.restoreFolder(task.id);
            // Something didn't come back: the card stays to say what.
            setOpen(folder?.restored?.failed ? "result" : null);
          }}
        />
      )}
      {open === "result" && task.folder?.restored?.failed && (
        <FolderResult task={task} working={working} onClose={() => setOpen(null)} onAgain={ask} onUndo={undo} />
      )}
    </>
  );
}

/** The path inside the task's folder, which tells two files of one name apart. */
function shortPath(task: Task, path: string): string {
  if (!path.startsWith(task.workdir)) return fileName(path);
  return path.slice(task.workdir.length).replace(/^[\\/]+/, "") || fileName(path);
}

/** One group of the card's list. A run can change thousands of files, so only the first ones are named. */
const SHOWN = 100;

function Group({
  title,
  kind,
  icon,
  items,
}: {
  title: string;
  kind: "back" | "goes" | "stays";
  icon: IconName;
  items: { path: string; name: string; why?: string }[];
}) {
  const t = useT();
  if (!items.length) return null;
  return (
    <>
      <div className="k">{title}</div>
      <ul className={kind}>
        {items.slice(0, SHOWN).map(({ path, name, why }) => (
          <li key={path} className="fl">
            <Icon name={icon} size={15} className="fic" />
            <span>
              {name}
              {why && <i> · {why}</i>}
            </span>
          </li>
        ))}
        {items.length > SHOWN && (
          <li className="fl">
            <span />
            <span>{t("folder.card.more", { n: String(items.length - SHOWN) })}</span>
          </li>
        )}
      </ul>
    </>
  );
}

/** The card before the folder goes back: what comes back, what goes to the Trash and what stays as it is. */
function FolderCard({
  task,
  plan,
  onRestore,
  onClose,
}: {
  task: Task;
  plan: FolderPlan;
  onRestore: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const when = useWhen();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const name = (path: string) => shortPath(task, path);
  const nothing = plan.back.length + plan.trash.length === 0;
  return (
    <AlertDialog.Root open onOpenChange={(isOpen) => !isOpen && !working && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="dlg-backdrop" />
        <AlertDialog.Popup className="modal confirmmodal resetmodal foldermodal" initialFocus={cancel}>
          <div className="cb">
            <AlertDialog.Title render={<b />}>{t("folder.card.title", { when: when(plan.at) })}</AlertDialog.Title>
            <AlertDialog.Description render={<div className="detail" />}>
              <p className="t2">{t(nothing ? "folder.card.nothing" : "folder.card.lede")}</p>
            </AlertDialog.Description>
            <div className="fate">
              <Group
                title={t("folder.card.back")}
                kind="back"
                icon="history"
                items={plan.back.map(({ path, by }) => ({ path, name: name(path), why: t(`folder.by.${by}`) }))}
              />
              <Group
                title={t("folder.card.trash")}
                kind="goes"
                icon="delete-2"
                items={plan.trash.map((path) => ({ path, name: name(path), why: t("folder.by.made") }))}
              />
              <Group
                title={t("folder.card.stays")}
                kind="stays"
                icon="check"
                items={plan.stays.map(({ path, why, at }) => ({
                  path,
                  name: name(path),
                  why: t(`folder.why.${why}`, { when: at ? when(at) : "" }),
                }))}
              />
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
              {t(nothing ? "dialog.close" : "dialog.cancel")}
            </button>
            {!nothing && (
              <button
                type="button"
                className={`btn danger fill${working ? " busy" : ""}`}
                disabled={working}
                onClick={() => {
                  setWorking(true);
                  setError(null);
                  onRestore()
                    .catch((err: unknown) => setError(errorText(err)))
                    .finally(() => setWorking(false));
                }}
              >
                {t("folder.card.yes")}
              </button>
            )}
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** After a restore that couldn't do everything: exactly what didn't come back, with why, and what did. */
function FolderResult({
  task,
  working,
  onAgain,
  onUndo,
  onClose,
}: {
  task: Task;
  working: boolean;
  onAgain: () => void;
  onUndo: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const close = useRef<HTMLButtonElement>(null);
  const name = (path: string) => shortPath(task, path);
  const { back = [], trashed = [], failed = [] } = task.folder?.restored ?? {};
  const plain = (paths: string[]) => paths.map((path) => ({ path, name: name(path) }));
  return (
    <AlertDialog.Root open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="dlg-backdrop" />
        <AlertDialog.Popup className="modal confirmmodal resetmodal foldermodal" initialFocus={close}>
          <div className="cb">
            <AlertDialog.Title render={<b />}>{t("folder.result.title")}</AlertDialog.Title>
            <AlertDialog.Description render={<div className="detail" />}>
              <p className="t2">{t("folder.result.lede")}</p>
            </AlertDialog.Description>
            <div className="fate">
              <Group
                title={t("folder.result.failed")}
                kind="goes"
                icon="close"
                items={failed.map(({ path, why }) => ({ path, name: name(path), why: t(`folder.fail.${why}`) }))}
              />
              <Group title={t("folder.result.back")} kind="back" icon="history" items={plain(back)} />
              <Group title={t("folder.result.trash")} kind="stays" icon="delete-2" items={plain(trashed)} />
            </div>
          </div>
          <div className="mf">
            {back.length + trashed.length > 0 && (
              <button type="button" className="btn" onClick={onUndo} disabled={working}>
                {t("folder.undo")}
              </button>
            )}
            <span className="grow" />
            <button ref={close} type="button" className="btn" onClick={onClose}>
              {t("dialog.close")}
            </button>
            <button type="button" className="btn fill" onClick={onAgain} disabled={working}>
              {t("folder.result.again")}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** The line in the conversation after the folder was put back: to when, and what stayed when not everything did. */
export function FolderNote({ task, to, left }: { task: Task; to: string; left?: string[] }) {
  const t = useT();
  const when = useWhen();
  const files = (left ?? []).map((path) => shortPath(task, path));
  return (
    <p className="turn-note">
      <span>
        {files.length
          ? t("folder.notePartly", {
              when: when(to),
              files: [
                ...files.slice(0, 5),
                ...(files.length > 5 ? [t("folder.card.more", { n: String(files.length - 5) })] : []),
              ].join(", "),
            })
          : t("folder.note", { when: when(to) })}
      </span>
    </p>
  );
}

/** What the restore did to one of the task's files, or null when it left it alone. */
export function folderFate(task: Task, path: string): "back" | "trash" | null {
  const restored = task.folder?.restored;
  if (!restored) return null;
  if (restored.back.includes(path)) return "back";
  const gone = restored.trashed.some((t) => path === t || (path.startsWith(t) && /[\\/]/.test(path[t.length] ?? "")));
  return gone ? "trash" : null;
}
