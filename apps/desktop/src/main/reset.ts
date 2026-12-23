import { lstat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import type { AppResetDone, JobChange, ProjectResetDone } from "../shared/api";
import type { Settings, Task } from "../shared/model";
import type { DebugLogs } from "./debugLog";
import type { AppLog, TaskRunner } from "./engine/runner";
import type { Store } from "./store/store";
import type { Trials } from "./trials";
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
 * pasted into its messages, and the folder a task without a project worked in, also one moved into a project since,
 * whose folder stays when it couldn't be emptied. Never a project's folder, which a project's task works in, nor
 * anything outside the three folders.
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
    if (task.moved) add(folderIn(folders.quick, task.moved.from));
  }
  return [...found];
}

export interface ResetDeps {
  store: Pick<
    Store,
    "getProject" | "listAllTasks" | "listJobs" | "resetAll" | "resetProject" | "compact" | "getSettings"
  >;
  runner: Pick<TaskRunner, "startsSettled" | "stopEverything" | "stopProject" | "projectStays">;
  /** The trials of skills' drafts (#162), which an app reset stops and removes, folder and logs, as it does tasks. */
  trials: Pick<Trials, "reset">;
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
 * tasks. Neither touches a project's folder or the files in it, the Skills folder, or the AIs' own sign-ins. While a
 * reset runs, `busy` is true and no task or job may start (the runner's `held`); it waits for the starts already on
 * their way, then stops the working tasks, as removing a project does.
 *
 * The records go first, in one transaction, then the files, then the database is compacted. A folder or log that can't
 * be removed doesn't stop the rest: the result lists it, so the window can say where it is. A compaction that fails
 * doesn't either, since the data is already gone: the result says so with `compactFailed`, and the next reset
 * compacts again.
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
  async app(): Promise<AppResetDone> {
    return this.once(async () => {
      const { store, folders, logs } = this.deps;
      await this.deps.runner.startsSettled();
      await this.deps.runner.stopEverything();
      // No trial starts while `busy` is true (held), and a start already on its way checks again before it runs. A
      // trial that can't be stopped stops the reset here; its files that can't be deleted are listed with the others.
      const trialsLeft = await this.deps.trials.reset();
      const jobs = store.listJobs();
      store.resetAll();
      for (const job of jobs) this.deps.jobChanged({ id: job.id, removed: true });
      // Every kept copy and pasted file belongs to a task, including ones left by tasks deleted before, and the quick
      // edits' folder holds only copies the app made: each goes whole.
      const leftOver = await this.removeAll([folders.kept, folders.pasted, folders.quick, ...folders.databaseCopies]);
      leftOver.push(...(await logs.removeAll()));
      // A trial's log that couldn't be deleted with the trials may have gone with the other logs just now.
      for (const path of trialsLeft)
        if (
          !leftOver.includes(path) &&
          // Only a path that's known to be gone drops out: one that can't be checked may still be there.
          (await lstat(path).then(
            () => true,
            (err: NodeJS.ErrnoException) => err.code !== "ENOENT",
          ))
        )
          leftOver.push(path);
      const settings = store.getSettings();
      this.deps.settingsSaved(settings);
      const compactFailed = !this.compact();
      this.deps.log("info", "Tost Work was reset", { leftOver: leftOver.length, compactFailed });
      return { settings, leftOver, compactFailed };
    });
  }

  /** Removes the project's tasks and their history. The project, its folder and files, and its jobs stay. */
  async project(id: string): Promise<ProjectResetDone> {
    return this.once(async () => {
      const { store, runner, logs } = this.deps;
      if (!store.getProject(id)) throw new UserError("error.noProject");
      await runner.startsSettled();
      // Its working tasks end first: a run still ending would save its task back after the reset.
      await runner.stopProject(id);
      try {
        const { tasks, jobs } = store.resetProject(id);
        for (const job of jobs) this.deps.jobChanged(job);
        const leftOver = await this.removeAll(taskFolders(tasks, this.deps.folders));
        // Each task's own log files, never the folder they share with other tasks' logs.
        for (const task of tasks)
          leftOver.push(
            ...(await logs.removeTask(task.id).catch((err: unknown) => {
              // Only a task id that isn't a safe file name, whose log can't be in the logs folder.
              this.deps.log("error", `Couldn't delete the log of ${task.id}`, err);
              return [];
            })),
          );
        const compactFailed = !this.compact();
        this.deps.log("info", `Project ${id} was reset`, {
          tasks: tasks.length,
          leftOver: leftOver.length,
          compactFailed,
        });
        return { taskIds: tasks.map((t) => t.id), leftOver, compactFailed };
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

  /** Compacts the database, and says whether it could. A failure is logged, and the next reset tries again. */
  private compact(): boolean {
    try {
      this.deps.store.compact();
      return true;
    } catch (err) {
      this.deps.log("error", "Couldn't compact the database after a reset", err);
      return false;
    }
  }

  /** Removes each path, going on past one that fails, which is logged. Gives the paths it couldn't remove. */
  private async removeAll(paths: string[]): Promise<string[]> {
    const failed: string[] = [];
    for (const path of paths)
      await this.remove(path).catch((err: unknown) => {
        this.deps.log("error", "Couldn't delete a reset folder", err);
        failed.push(path);
      });
    return failed;
  }
}
