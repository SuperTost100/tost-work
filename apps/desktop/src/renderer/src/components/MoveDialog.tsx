import { AlertDialog } from "@base-ui/react/alert-dialog";
import { useEffect, useRef, useState } from "react";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import type { MovePlan, TostWorkApi } from "../../../shared/api";
import type { Project, Task } from "../../../shared/model";

/** The most files the card names; the rest are a number. */
const NAMED = 6;

type T = ReturnType<typeof useT>;

/** What a file or folder is called where it goes, and how it came about: "quote.docx, with the AI's changes". */
function fileLine(t: T, { name, as, folder, by }: MovePlan["files"][number]): string {
  const vars = { file: name, name: as };
  if (folder) return t(as === name ? "move.folder" : "move.folderAs", vars);
  if (by === "edited") return t(as === name ? "move.edited" : "move.editedAs", vars);
  if (by === "made") return t(as === name ? "move.made" : "move.madeAs", vars);
  return t(as === name ? "move.sent" : "move.sentAs", vars);
}

/** The files that go, the ones that get another name first, since those are the ones to know about. */
function goingLines(t: T, files: MovePlan["files"]): string[] {
  const sorted = [...files].sort((a, b) => Number(b.as !== b.name) - Number(a.as !== a.name));
  const named = sorted.length > NAMED + 1 ? sorted.slice(0, NAMED) : sorted;
  const more = sorted.length - named.length;
  return [...named.map((file) => fileLine(t, file)), ...(more ? [t("move.more", { n: String(more) })] : [])];
}

function stayingLines(t: T, { files, originals }: MovePlan): string[] {
  const clashes = files.filter((file) => file.as !== file.name);
  return [
    ...(originals.length ? [t(originals.length === 1 ? "move.original" : "move.originals")] : []),
    ...(clashes.length === 1
      ? [t("move.there", { file: clashes[0]?.name ?? "" })]
      : clashes.length
        ? [t("move.thereMany")]
        : []),
    t("move.conversation"),
  ];
}

/** Asks before a quick edit moves into a project (#156), saying where each of its files goes, and moves it. */
export function MoveDialog({
  api,
  move,
  onClose,
  onMoved,
}: {
  api: TostWorkApi;
  /** The task and the project it goes into, or null while the card is closed. */
  move: { taskId: string; project: Project } | null;
  onClose: () => void;
  onMoved: (task: Task, project: Project) => void;
}) {
  const t = useT();
  // The last move stays drawn while the card closes.
  const last = useRef(move);
  if (move) last.current = move;
  const shown = move ?? last.current;
  const [plan, setPlan] = useState<MovePlan | null>(null);
  const [error, setError] = useState<{ reason: unknown } | null>(null);
  const [working, setWorking] = useState(false);
  // The ref stops a double click in the same tick; the state greys the button out.
  const moving = useRef(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const taskId = move?.taskId;
  const projectId = move?.project.id;
  useEffect(() => {
    if (!taskId || !projectId) return;
    let alive = true;
    setPlan(null);
    setError(null);
    api.tasks.movePlan(taskId, projectId).then(
      (next) => alive && setPlan(next),
      (err: unknown) => alive && setError({ reason: err }),
    );
    return () => {
      alive = false;
    };
  }, [api, taskId, projectId]);
  const go = () => {
    if (!move || !plan || moving.current) return;
    moving.current = true;
    setWorking(true);
    setError(null);
    api.tasks
      .move(move.taskId, move.project.id)
      .then(
        (task) => onMoved(task, move.project),
        (err: unknown) => setError({ reason: err }),
      )
      .finally(() => {
        moving.current = false;
        setWorking(false);
      });
  };
  const groups = plan
    ? [
        { cls: "moves", icon: "folder" as const, title: t("move.goes"), lines: goingLines(t, plan.files) },
        {
          cls: "gone",
          icon: "close" as const,
          title: t("move.cant"),
          lines: plan.gone.map((file) => t("move.gone", { file })),
        },
        { cls: "stays", icon: "check" as const, title: t("move.stays"), lines: stayingLines(t, plan) },
      ].filter((group) => group.lines.length)
    : [];
  return (
    <AlertDialog.Root open={move !== null} onOpenChange={(isOpen) => !isOpen && !working && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="dlg-backdrop" />
        <AlertDialog.Popup className="modal confirmmodal resetmodal" initialFocus={cancel} aria-busy={working}>
          <div className="cb">
            <AlertDialog.Title render={<b />}>
              {t("move.ask", { project: shown?.project.name ?? "" })}
            </AlertDialog.Title>
            <AlertDialog.Description render={<div className="detail" />}>
              <p className="t2">{t("move.lede")}</p>
            </AlertDialog.Description>
            {groups.length > 0 && (
              <div className="fate">
                {groups.map((group) => (
                  <div key={group.cls} className="fate">
                    <div className="k">{group.title}</div>
                    <ul className={group.cls}>
                      {group.lines.map((line) => (
                        <li key={line} className="fl">
                          <Icon name={group.icon} size={15} className="fic" />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
            {error && (
              <p className="fld-error" role="alert">
                {errorText(error.reason, t)}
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
              className={`btn dark${working ? " busy" : ""}`}
              onClick={go}
              disabled={!plan || working}
            >
              {t(working ? "move.moving" : "move.yes")}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
