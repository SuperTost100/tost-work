import { describe, expect, it } from "vitest";
import { type MessageKey, translate } from "./i18n";
import type { Task } from "./model";
import { taskMenuItems } from "./taskMenu";

const t = (key: MessageKey) => translate("en", key);
const labels = (items: ReturnType<typeof taskMenuItems>) =>
  items.map((item) => (item === "separator" ? "—" : `${item.label}${item.enabled === false ? " (off)" : ""}`));
const actions = (items: ReturnType<typeof taskMenuItems>) =>
  items.map((item) => (item === "separator" ? item : "submenu" in item ? item.label : item.action));

describe("the task menu", () => {
  it("offers Start only for a task saved for later", () => {
    expect(labels(taskMenuItems({ status: "draft", projectId: "p" }, true, t))).toEqual([
      "Rename",
      "Show in folder",
      "—",
      "Start",
      "—",
      "Delete…",
    ]);
  });

  it("has no folder to show for a saved task without a project, until it starts", () => {
    expect(labels(taskMenuItems({ status: "draft", projectId: null }, true, t))).toContain("Show in folder (off)");
    expect(labels(taskMenuItems({ status: "done", projectId: null }, true, t))).toContain("Show in folder");
  });

  it("offers to mark finished work as checked, and to undo that once it is", () => {
    const check = taskMenuItems({ status: "done", projectId: "p" }, true, t);
    expect(actions(check)).toEqual(["rename", "reveal", "separator", "review", "separator", "delete"]);
    expect(labels(check)).toContain("Mark as checked");
    const undo = taskMenuItems({ status: "done", projectId: "p", reviewedAt: "2026-10-26T09:00:00Z" }, true, t);
    expect(actions(undo)).toEqual(["rename", "reveal", "separator", "unreview", "separator", "delete"]);
    expect(labels(undo)).toContain("Mark to check");
  });

  it("says da vedere on the tag, the filter and the column, and keeps controllata in the menu", () => {
    const it_ = (key: MessageKey) => translate("it", key);
    expect(labels(taskMenuItems({ status: "done", projectId: "p" }, true, it_))).toContain("Segna come controllata");
    expect(labels(taskMenuItems({ status: "done", projectId: "p", reviewedAt: "x" }, true, it_))).toContain(
      "Segna da controllare",
    );
    expect([it_("tag.toReview"), it_("board.filter.toReview"), it_("board.group.toReview")]).toEqual([
      "da vedere",
      "Da vedere",
      "Da vedere",
    ]);
  });

  it("has one line before Delete when nothing else applies, and Delete off while the task works", () => {
    expect(labels(taskMenuItems({ status: "running", projectId: "p" }, false, t))).toEqual([
      "Rename",
      "Show in folder",
      "—",
      "Delete… (off)",
    ]);
    for (const status of ["needs-you", "failed", "stopped"] as const)
      expect(actions(taskMenuItems({ status, projectId: "p" }, true, t))).toEqual([
        "rename",
        "reveal",
        "separator",
        "delete",
      ]);
  });

  it("offers to open and copy the log only when the task has one and debug is on", () => {
    expect(labels(taskMenuItems({ status: "done", projectId: "p", reviewedAt: "x" }, true, t, true))).toEqual([
      "Rename",
      "Show in folder",
      "Open the log",
      "Copy the log",
      "—",
      "Mark to check",
      "—",
      "Delete…",
    ]);
    expect(actions(taskMenuItems({ status: "running", projectId: "p" }, false, t))).not.toContain("log-open");
    const it_ = (key: MessageKey) => translate("it", key);
    expect(labels(taskMenuItems({ status: "running", projectId: "p" }, false, it_, true))).toEqual(
      expect.arrayContaining(["Apri il log", "Copia il log"]),
    );
  });

  it("moves a quick edit into one of the projects or a new one, once it stops", () => {
    const projects = [
      { id: "p1", name: "Alpi Logistica" },
      { id: "p2", name: "Ricerca & sviluppo" },
    ];
    const move = (status: Task["status"], canDelete = true, among = projects) =>
      taskMenuItems({ status, projectId: null }, canDelete, t, false, among).find(
        (item) => item !== "separator" && item.label === "Move to a project",
      );
    expect(labels(taskMenuItems({ status: "done", projectId: null }, true, t, false, projects))).toEqual([
      "Rename",
      "Show in folder",
      "—",
      "Mark as checked",
      "Move to a project",
      "—",
      "Delete…",
    ]);
    expect(move("done")).toEqual({
      label: "Move to a project",
      enabled: true,
      submenu: [
        { label: "Alpi Logistica", action: "move:p1" },
        { label: "Ricerca & sviluppo", action: "move:p2" },
        "separator",
        { label: "New project…", action: "move-new" },
      ],
    });
    expect(move("stopped", true, [])).toMatchObject({ submenu: [{ action: "move-new" }] });
    expect(move("failed")).toMatchObject({ enabled: true });
    expect(move("needs-you")).toMatchObject({ enabled: false });
    expect(move("running", false)).toMatchObject({ enabled: false });
    // Its run is still ending after the last state was saved.
    expect(move("done", false)).toMatchObject({ enabled: false });
    // One saved for later chooses its project in its editor, and a project's task stays where it is.
    expect(move("draft")).toBeUndefined();
    expect(labels(taskMenuItems({ status: "done", projectId: "p1" }, true, t, false, projects))).not.toContain(
      "Move to a project",
    );
  });

  it("offers a skill from the task once it stops, after the check", () => {
    const menu = (skill: "ready" | "busy" | "none") =>
      labels(taskMenuItems({ status: "done", projectId: "p" }, true, t, false, [], skill));
    expect(menu("ready").slice(3, 5)).toEqual(["Mark as checked", "Make a skill from this task"]);
    expect(menu("busy")).toContain("Make a skill from this task (off)");
    expect(menu("none").join()).not.toContain("skill");
  });
});
