import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import type { MessageKey } from "../../../shared/i18n";
import { busyStatus, type Project, type Settings, type Task } from "../../../shared/model";

/** The name typed matches when it's the same once spaces at the ends and capital letters are left aside. */
export const nameMatches = (typed: string, name: string): boolean =>
  typed.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase();

/**
 * The card before a reset: what goes, what stays, and the name to type. Its button turns on only once the name is
 * typed, and while the reset runs the card stays open and can't be closed, so its outcome or its error is seen.
 */
function ResetCard({
  open,
  title,
  lede,
  goes,
  stays,
  name,
  yes,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  lede: string;
  /** Null while the counts load: the list waits rather than showing wrong numbers. */
  goes: string[] | null;
  stays: string[];
  /** What the user types to confirm. */
  name: string;
  yes: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const [typed, setTyped] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  // Each opening starts empty.
  useEffect(() => {
    if (!open) return;
    setTyped("");
    setError(null);
  }, [open]);
  const ready = goes !== null && nameMatches(typed, name) && !working;
  const go = () => {
    if (!ready) return;
    setWorking(true);
    setError(null);
    onConfirm().then(
      () => setWorking(false),
      (err: unknown) => {
        setWorking(false);
        setError(errorText(err, t));
      },
    );
  };
  return (
    <AlertDialog.Root open={open} onOpenChange={(isOpen) => !isOpen && !working && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="dlg-backdrop" />
        <AlertDialog.Popup className="modal confirmmodal resetmodal" initialFocus={field}>
          {/* A form, so Return in the field confirms once the name is typed, and an IME's Return doesn't. */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              go();
            }}
          >
            <div className="cb">
              <AlertDialog.Title render={<b />}>{title}</AlertDialog.Title>
              <AlertDialog.Description render={<div className="detail" />}>
                <p className="t2">{lede}</p>
              </AlertDialog.Description>
              <div className="fate">
                <div className="k">{t("reset.goes")}</div>
                <ul className="goes">
                  {(goes ?? []).map((line) => (
                    <li key={line} className="fl">
                      <Icon name="close" size={15} className="fic" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
                <div className="k">{t("reset.stays")}</div>
                <ul className="stays">
                  {stays.map((line) => (
                    <li key={line} className="fl">
                      <Icon name="check" size={15} className="fic" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <label className="fld">
                <span>
                  {t("reset.type")} <strong>{name}</strong>
                </span>
                <input
                  ref={field}
                  className="input"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={working}
                />
              </label>
              {error && (
                <p className="fld-error" role="alert">
                  {error}
                </p>
              )}
            </div>
            <div className="mf">
              <span className="grow" />
              <button type="button" className="btn" onClick={onClose} disabled={working}>
                {t("dialog.cancel")}
              </button>
              <button type="submit" className={`btn danger fill${working ? " busy" : ""}`} disabled={!ready}>
                {working ? t("reset.resetting") : yes}
              </button>
            </div>
          </form>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** "3 tasks, with their history", plus how many of them are still working or waiting, which stop first. */
function taskLines(t: ReturnType<typeof useT>, tasks: Task[], words: { one: MessageKey; many: MessageKey }): string[] {
  if (tasks.length === 0) return [];
  const busy = tasks.filter((task) => busyStatus(task.status)).length;
  const count = tasks.length === 1 ? t(words.one) : t(words.many, { n: String(tasks.length) });
  const stop = busy === 0 ? "" : busy === 1 ? t("reset.oneBusy") : t("reset.busy", { n: String(busy) });
  return [stop ? `${count}. ${stop}` : count];
}

/** Resetting the whole app, from Settings. Resolves with the settings of a new install once it's done. */
export function AppResetDialog({
  api,
  open,
  onClose,
  onDone,
}: {
  api: TostWorkApi;
  open: boolean;
  onClose: () => void;
  onDone: (settings: Settings) => void;
}) {
  const t = useT();
  const [counts, setCounts] = useState<{ tasks: Task[]; projects: Project[] } | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setCounts(null);
    void Promise.all([api.tasks.listAll(), api.projects.list()]).then(
      ([tasks, projects]) => alive && setCounts({ tasks, projects }),
      // Without the counts the card still says what goes, without numbers.
      () => alive && setCounts({ tasks: [], projects: [] }),
    );
    return () => {
      alive = false;
    };
  }, [api, open]);
  const goes = counts && [
    t("reset.app.settings"),
    ...taskLines(t, counts.tasks, { one: "reset.app.oneTask", many: "reset.app.tasks" }),
    ...(counts.tasks.length ? [t("reset.kept")] : []),
    ...(counts.projects.length === 1
      ? [t("reset.app.oneProject")]
      : counts.projects.length > 1
        ? [t("reset.app.projects", { n: String(counts.projects.length) })]
        : []),
    t("reset.app.you"),
  ];
  return (
    <ResetCard
      open={open}
      title={t("reset.app.ask")}
      lede={t("reset.app.lede")}
      goes={goes}
      stays={[t("reset.app.folders"), t("reset.app.skills"), t("reset.app.signIns")]}
      name="Tost Work"
      yes={t("reset.app")}
      onConfirm={async () => onDone(await api.reset.app())}
      onClose={onClose}
    />
  );
}

/** Resetting one project, from its ⋯ menu. */
export function ProjectResetDialog({
  api,
  project,
  onClose,
  onDone,
}: {
  api: TostWorkApi;
  /** The project to reset, or null while the card is closed. */
  project: Project | null;
  onClose: () => void;
  onDone: (project: Project) => void;
}) {
  const t = useT();
  // The last project stays drawn while the card closes.
  const last = useRef<Project | null>(null);
  if (project) last.current = project;
  const shown = project ?? last.current;
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const id = project?.id;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    setTasks(null);
    void api.tasks.listForProject(id).then(
      (list) => alive && setTasks(list),
      () => alive && setTasks([]),
    );
    return () => {
      alive = false;
    };
  }, [api, id]);
  const goes =
    tasks &&
    (tasks.length === 0
      ? [t("reset.project.noTasks")]
      : [...taskLines(t, tasks, { one: "reset.project.oneTask", many: "reset.project.tasks" }), t("reset.kept")]);
  return (
    <ResetCard
      open={project !== null}
      title={t("reset.project.ask", { name: shown?.name ?? "" })}
      lede={t("reset.project.lede")}
      goes={goes}
      stays={[t("reset.project.folder"), t("reset.project.details"), t("reset.project.jobs")]}
      name={shown?.name ?? ""}
      yes={t("reset.project.yes")}
      onConfirm={async () => {
        if (!shown) return;
        await api.reset.project(shown.id);
        onDone(shown);
      }}
      onClose={onClose}
    />
  );
}
