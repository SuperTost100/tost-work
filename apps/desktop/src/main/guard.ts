import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, lstat, mkdir, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { KeptCopy, Task } from "../shared/model";
import { inside, taskEntry, taskFile, writablePath } from "./files";
import { UserError } from "./userError";

/** What Tost Work does to files on the user's behalf, so the rules hold whatever the agent does. */
export interface Guard {
  /** Copies a file before it's replaced, so the user can restore it. */
  keep(task: Task, path: string, reason: KeptCopy["reason"]): Promise<KeptCopy>;
  /** Moves a file to the system Trash, never straight to erasure. */
  trash(task: Task, path: string): Promise<void>;
  /** Puts a kept copy back in place of the file. */
  restore(task: Task, kept: KeptCopy): Promise<void>;
  /** Removes a copy that turned out not to be needed. */
  drop(kept: KeptCopy): Promise<void>;
  /** Whether a copy is no longer on disk. */
  missing(kept: KeptCopy): Promise<boolean>;
}

const gone = (path: string) =>
  access(path).then(
    () => false,
    (err: NodeJS.ErrnoException) => err.code === "ENOENT" || err.code === "ENOTDIR",
  );

/** Makes a folder of the task's again when it went, each one inside a folder that is really in the task's. */
async function makeFolders(task: Task, folder: string): Promise<void> {
  if (!inside(task.workdir, folder)) return;
  const there = await lstat(folder).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (there) return;
  await makeFolders(task, dirname(folder));
  await mkdir(await writablePath(task, folder));
}

/** The guard on disk: copies go to `keptDir/<task id>/`, deletions through the system Trash. */
export function fileGuard(keptDir: string, trashItem: (path: string) => Promise<void>, now = () => new Date()): Guard {
  return {
    async keep(task, path, reason) {
      const real = await taskFile(task, path);
      const folder = join(keptDir, task.id);
      try {
        await mkdir(folder, { recursive: true });
        const at = now();
        // The time orders the copies for people; the random part keeps two copies in one millisecond apart.
        const copy = join(folder, `${at.getTime()}-${randomUUID().slice(0, 8)}-${basename(real)}`);
        await copyFile(real, copy, constants.COPYFILE_EXCL);
        return { path, copy, at: at.toISOString(), reason };
      } catch (err) {
        // A missing file means there's nothing to keep, which the caller allows. A missing copies folder, with the file
        // still there, must not pass for that: the file would be replaced with no copy kept.
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        const there = await access(real).then(
          () => true,
          (accessErr: NodeJS.ErrnoException) => {
            // Only a file that's truly gone counts as gone; a file that can't be read is still there.
            if (accessErr.code === "ENOENT") return false;
            throw accessErr;
          },
        );
        if (there) throw new UserError("error.keepFailed", { name: basename(real) });
        throw err;
      }
    },
    async trash(task, path) {
      await trashItem(await taskEntry(task, path));
    },
    async restore(task, kept) {
      if (await gone(task.workdir))
        throw task.projectId
          ? new UserError("error.folderGone", { folder: task.workdir })
          : new UserError("error.quickFolderGone", { name: basename(kept.path) });
      // The file may be gone, removed by the user after the edit, or with its folder by a command; restoring puts it back.
      await makeFolders(task, dirname(kept.path));
      await copyFile(kept.copy, await writablePath(task, kept.path));
    },
    /** Removes a copy that turned out not to be needed. Only a copy in the kept folder is ever removed. */
    async drop(kept) {
      if (!inside(keptDir, kept.copy)) throw new Error(`${kept.copy} isn't a kept copy`);
      await rm(kept.copy, { force: true });
    },
    missing: (kept) => gone(kept.copy),
  };
}
