import type { TaskMenuAction } from "./api";
import type { MessageKey } from "./i18n";
import { busyStatus, type Project, type Task, toReview } from "./model";
import type { skillFrom } from "./skillFromTask";

/** An item of a native menu, one that opens a menu of its own, or a line between groups. */
export type MenuItem<A> =
  | { label: string; action: A; enabled?: boolean }
  | { label: string; submenu: MenuItem<A>[]; enabled?: boolean }
  | "separator";

/**
 * The task menu, the same wherever it opens: the sidebar's Recent, a project's task list, the Board's rows and cards,
 * and the Board's side panel. What can be done to the task right now goes in the middle, so the menu has only items
 * that do something.
 */
export function taskMenuItems(
  task: Pick<Task, "status" | "reviewedAt" | "projectId">,
  canDelete: boolean,
  t: (key: MessageKey) => string,
  /** The task has a debug log and debug is on, so the menu offers to show it and to copy it. */
  log = false,
  /** The projects a quick edit can be moved into. */
  projects: Pick<Project, "id" | "name">[] = [],
  /** Whether a skill can be made from the task (#165): "none" while the Skills section is off. */
  skill: ReturnType<typeof skillFrom> = "none",
): MenuItem<TaskMenuAction>[] {
  const now: MenuItem<TaskMenuAction>[] = [];
  if (task.status === "draft") now.push({ label: t("board.start"), action: "start" });
  if (toReview(task)) now.push({ label: t("review.mark"), action: "review" });
  else if (task.status === "done") now.push({ label: t("review.unmark"), action: "unreview" });
  if (skill !== "none") now.push({ label: t("task.makeSkill"), action: "make-skill", enabled: skill === "ready" });
  if (task.projectId === null && task.status !== "draft")
    now.push({
      label: t("move.button"),
      // As the button in the quick edit's top bar: not while it works or waits for the user.
      enabled: canDelete && !busyStatus(task.status),
      submenu: [
        ...projects.map((p) => ({ label: p.name, action: `move:${p.id}` as const })),
        ...(projects.length ? ["separator" as const] : []),
        { label: t("picker.newProject"), action: "move-new" },
      ],
    });
  return [
    { label: t("menu.rename"), action: "rename" },
    // A saved task without a project gets its own folder only when it starts, so until then there's none to show.
    { label: t("menu.reveal"), action: "reveal", enabled: !(task.status === "draft" && task.projectId === null) },
    ...(log
      ? [
          { label: t("menu.logOpen"), action: "log-open" as const },
          { label: t("menu.logCopy"), action: "log-copy" as const },
        ]
      : []),
    "separator",
    ...(now.length ? [...now, "separator" as const] : []),
    { label: t("menu.delete"), action: "delete", enabled: canDelete },
  ];
}
