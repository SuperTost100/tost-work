import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import type { JobChange } from "../shared/api";
import type { Settings, Task } from "../shared/model";
import type { DebugLogs } from "./debugLog";
import type { AppLog, TaskRunner } from "./engine/runner";
import type { Store } from "./store/store";
import { UserError } from "./userError";

/** The folders in the app's data that hold files of tasks, which go with the tasks. */
export interface ResetFolders {
  /** The copies kept before a task replaced a file: `<kept>/<task id>/`. */
  kept: string;
  /** Files pasted into a message with no place on disk: `<pasted>/<random id>/<name>`. */
  pasted: string;
  /** The folders tasks without a project work in, on copies of the user's files: `<quick>/<random id>/`. */
  quick: string;
  /** Copies of the database the app made itself, such as the one from before 0.1, which hold old tasks. */
  databaseCopies: string[];
}

/** Where those folders are, from the app's data folder. The quick edits' folders are temporary ones. */
export function dataFolders(userData: string, temp: string = tmpdir()): ResetFolders {
  return {
    kept: join(userData, "kept"),
    pasted: join(userData, "pasted"),
    quick: join(temp, "tost-work", "quick"),
    // Made by Store's move to 0.1 (store.ts), next to the database.
    databaseCopies: [join(userData, "tost-work.db.before-0.1")],
  };
}

/**
 * The folder right inside `root` that holds `path`, or null when `path` isn't inside `root` or is `root` itself. Only
 * these folders are ever removed, so a path a task names can't lead a reset anywhere else.
 */
export function folderIn(root: string, path: string): string | null {
  const rel = relative(root, path);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
  const first = rel.split(sep)[0];
  return first && first !== ".." ? join(root, first) : null;
}

/**
 * The folders of the app's data that belong to these tasks alone: each one's kept copies, the folders of the files
 * pasted into its messages, and the folder a task without a project worked in. Never a project's folder, which a
 * project's task works in, nor anything outside the three folders.
 */
export function taskFolders(tasks: Task[], folders: Pick<ResetFolders, "kept" | "pasted" | "quick">): string[] {
  const found = new Set<string>();
  const add = (path: string | null) => path && found.add(path);
  for (const task of tasks) {
    const kept = join(folders.kept, task.id);
    if (folderIn(folders.kept, kept) === kept) add(kept);
    const attached = [...task.attachments, ...task.messages.flatMap((m) => m.attachments ?? [])];
    for (const path of attached) add(folderIn(folders.pasted, path));
    if (task.projectId === null) add(folderIn(folders.quick, task.workdir));
  }
  return [...found];
}

export interface ResetDeps {
  store: Pick<Store, "getProject" | "listAllTasks" | "listJobs" | "resetAll" | "resetProject" | "getSettings">;
  runner: Pick<TaskRunner, "stopEverything" | "stopProject" | "projectStays">;
  logs: Pick<DebugLogs, "removeTask" | "removeAll">;
  folders: ResetFolders;
  /** A job changed or went, for the window. */
  jobChanged: (change: JobChange) => void;
  /** Applies settings to the window, the menu bar, the login item and the debug switch, as a save from Settings does. */
  settingsSaved: (settings: Settings) => void;
  log: AppLog;
  remove?: (path: string) => Promise<void>;
}

/**
 * Resets the app, or one project, to how it was when new (#150). Tost decided what goes and what stays on 2026-12-15:
 * an app reset clears Tost Work's settings, setup, projects, tasks and jobs; a project reset clears only that project's
 * tasks. Neither touches a project's folder or the files in it, the Skills folder, or the AIs' own sign-ins. Working
 * tasks are stopped first, as removing a project does. While a reset runs, `busy` is true and no task or job may start.
 */
export class Reset {
  private running = false;
  private remove: (path: string) => Promise<void>;

  constructor(private deps: ResetDeps) {
    this.remove = deps.remove ?? ((path) => rm(path, { recursive: true, force: true }));
  }

  get busy(): boolean {
    return this.running;
  }

  /** Resets the app and gives the settings it starts again with, those of a new install. */
  async app(): Promise<Settings> {
    return this.once(async () => {
      const { store, folders } = this.deps;
      await this.deps.runner.stopEverything();
      const jobs = store.listJobs();
      // The records go first, in one transaction: a file that can't be removed afterwards belongs to no task any more.
      store.resetAll();
      for (const job of jobs) this.deps.jobChanged({ id: job.id, removed: true });
      // Every kept copy and pasted file belongs to a task, including ones left by tasks deleted before, and the quick
      // edits' folder holds only copies the app made: each goes whole.
      await this.removeAll([folders.kept, folders.pasted, folders.quick, ...folders.databaseCopies]);
      await this.deps.logs.removeAll();
      const settings = store.getSettings();
      this.deps.settingsSaved(settings);
      this.deps.log("info", "Tost Work was reset");
      return settings;
    });
  }

  /** Removes the project's tasks and their history. The project, its folder and files, and its jobs stay. */
  async project(id: string): Promise<void> {
    return this.once(async () => {
      const { store, runner } = this.deps;
      if (!store.getProject(id)) throw new UserError("error.noProject");
      // Its working tasks end first: a run still ending would save its task back after the reset.
      await runner.stopProject(id);
      try {
        const { tasks, jobs } = store.resetProject(id);
        for (const job of jobs) this.deps.jobChanged(job);
        for (const task of tasks)
          await this.deps.logs
            .removeTask(task.id)
            .catch((err: unknown) => this.deps.log("error", `Couldn't delete the log of ${task.id}`, err));
        await this.removeAll(taskFolders(tasks, this.deps.folders));
        this.deps.log("info", `Project ${id} was reset`, { tasks: tasks.length });
      } finally {
        runner.projectStays(id);
      }
    });
  }

  private async once<T>(work: () => Promise<T>): Promise<T> {
    if (this.running) throw new UserError("error.resetting");
    this.running = true;
    try {
      return await work();
    } finally {
      this.running = false;
    }
  }

  /** Removes each path, going on past one that fails, which is logged. */
  private async removeAll(paths: string[]): Promise<void> {
    for (const path of paths)
      await this.remove(path).catch((err: unknown) => this.deps.log("error", "Couldn't delete a reset folder", err));
  }
}
