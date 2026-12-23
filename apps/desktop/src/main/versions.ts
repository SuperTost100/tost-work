import { lstat, readdir, readFile, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import type { VersionsCount, VersionsFreed, VersionsSpace } from "../shared/api";
import type { Settings, Task } from "../shared/model";
import { GB } from "../shared/sizeText";
import type { AppLog, TaskRunner } from "./engine/runner";
import type { Manifest } from "./engine/snapshotHelper";
import { SNAPSHOT, type Undo } from "./engine/snapshots";
import type { Store } from "./store/store";

/** One earlier version on disk: a file in `<kept>/<task id>/`, or the copy of the whole folder, which is a folder. */
export interface Version {
  taskId: string;
  path: string;
  /** When it was kept, in milliseconds. */
  at: number;
  /**
   * The files it's made of, each with its size, by what tells one file on disk from another. Copies of a file that
   * didn't change between two messages are one file on disk, which goes only with the last version that has it.
   */
  parts: Map<string, number>;
  /** The copy of a folder that was cut short, as by a crash: nothing can be restored from it. */
  partial?: true;
}

const DAY = 24 * 60 * 60 * 1000;

/** Null for something that went while the folder was read, which any run or decision can cause. */
const gone = (err: NodeJS.ErrnoException) => {
  if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
  throw err;
};

/**
 * Every earlier version on disk, oldest first, whatever the tasks say: copies left by a task that was deleted count
 * too, since they take space. Links aren't followed, and only what the app itself puts there is looked at.
 */
export async function versionsIn(keptDir: string): Promise<Version[]> {
  const found: Version[] = [];
  for (const folder of (await readdir(keptDir, { withFileTypes: true }).catch(gone)) ?? []) {
    if (!folder.isDirectory()) continue;
    const at = join(keptDir, folder.name);
    for (const entry of (await readdir(at, { withFileTypes: true }).catch(gone)) ?? []) {
      const path = join(at, entry.name);
      if (entry.isDirectory() && SNAPSHOT.test(entry.name)) {
        found.push({ taskId: folder.name, path, ...(await folderCopy(path)) });
        continue;
      }
      if (!entry.isFile()) continue;
      const info = await lstat(path).catch(gone);
      if (!info) continue;
      const parts = new Map([[partKey(info.ino, path), info.size]]);
      found.push({ taskId: folder.name, path, at: keptAt(entry.name) ?? info.mtimeMs, parts });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

/** A disk that numbers no files gives them all 0. */
const partKey = (ino: number | undefined, path: string) => (ino ? String(ino) : path);

/** Whether the copy of a folder has its list, which is written last. */
const isWhole = async (path: string) => (await lstat(join(path, "manifest.json")).catch(gone)) !== null;

/** What the copy of a folder is made of: its own list, or for one that was cut short, what is on disk. */
async function folderCopy(path: string): Promise<Pick<Version, "at" | "parts" | "partial">> {
  const at = Number(SNAPSHOT.exec(basename(path))?.[1]);
  const files = join(path, "files");
  const list = await readFile(join(path, "manifest.json"), "utf8").catch(gone);
  if (list !== null) {
    const { entries } = JSON.parse(list) as Manifest;
    // A restore adds copies of what it replaced, for its undo, which only its own list names.
    const undo = await readFile(join(path, "undo.json"), "utf8").catch(gone);
    const replaced = undo === null ? [] : (JSON.parse(undo) as Undo).items.flatMap((i) => i.before ?? []);
    const copies = [...entries, ...replaced].filter((e) => e.blob);
    return { at, parts: new Map(copies.map((e) => [partKey(e.blobIno, join(files, e.blob ?? "")), e.size])) };
  }
  const parts = new Map<string, number>();
  for (const name of (await readdir(files).catch(gone)) ?? []) {
    const info = await lstat(join(files, name)).catch(gone);
    if (info) parts.set(partKey(info.ino, join(files, name)), info.size);
  }
  return { at, parts, partial: true };
}

/** The space these versions take on disk, counting once what they share. */
export const spaceOf = (versions: Version[]): number => {
  const parts = new Map(versions.flatMap((v) => [...v.parts]));
  let size = 0;
  for (const part of parts.values()) size += part;
  return size;
};

/** When a copy was made, from the time its name starts with (guard.ts), or null for a name without one. */
function keptAt(name: string): number | null {
  const [, ms] = /^(\d{12,14})-[0-9a-f]{8}-/.exec(name) ?? [];
  return ms ? Number(ms) : null;
}

/**
 * The versions the limits remove, oldest first: the ones older than `days`, then as many more as it takes for the rest
 * to fit in `max` bytes. The ones that must stay count towards the size, but never go.
 */
export function pastLimits(
  versions: Version[],
  stays: (version: Version) => boolean,
  limits: { days: number | null; max: number | null },
  now: number,
): Version[] {
  const { days, max } = limits;
  let left = spaceOf(versions);
  const holders = new Map<string, number>();
  for (const v of versions) for (const part of v.parts.keys()) holders.set(part, (holders.get(part) ?? 0) + 1);
  const going: Version[] = [];
  for (const v of [...versions].sort((a, b) => a.at - b.at)) {
    const old = days !== null && now - v.at > days * DAY;
    const over = max !== null && left > max;
    if (stays(v) || !(old || over)) continue;
    going.push(v);
    for (const [part, size] of v.parts) {
      const others = (holders.get(part) ?? 1) - 1;
      holders.set(part, others);
      if (!others) left -= size;
    }
  }
  return going;
}

const count = (versions: Version[]): VersionsCount => ({
  size: spaceOf(versions),
  versions: versions.length,
  tasks: new Set(versions.map((v) => v.taskId)).size,
});

/**
 * The earlier versions of files (#32): how much space they take, and their removal, by the limits in Settings or by the
 * user's button. The runner says which tasks keep theirs, and takes note on the task before a copy goes, so a restore
 * never starts on a copy that is being deleted. What the page shows and what the button frees come from the same scan.
 */
export class Versions {
  /** One look at the folder at a time, so a clean-up and the button can't count or delete the same copy twice. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The versions the user was last told would go, by path. */
  private shown: Set<string> | null = null;
  /** When the last clean-up ran. */
  private cleaned: number | null = null;

  constructor(
    private deps: {
      kept: string;
      store: Pick<Store, "listAllTasks" | "getSettings">;
      runner: Pick<TaskRunner, "keepsVersions" | "versionsGoing" | "isRunning">;
      log: AppLog;
      now?: () => number;
      remove?: (path: string) => Promise<void>;
    },
  ) {}

  private now = () => this.deps.now?.() ?? Date.now();

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }

  /** The copies the tasks say are gone, by path: one still on disk couldn't be deleted, and no task can use it. */
  private left(): (version: Version) => boolean {
    const gone = new Set<string>();
    for (const t of this.deps.store.listAllTasks()) {
      for (const k of t.kept ?? []) if (k.removed) gone.add(join(this.deps.kept, t.id, basename(k.copy)));
      if (t.folder?.removed && t.folder.dir) gone.add(join(this.deps.kept, t.id, t.folder.dir));
    }
    return ({ path }) => gone.has(path);
  }

  /** Which versions stay whatever the limits say, from the tasks as they are now. */
  private stays(): (version: Version) => boolean {
    const tasks = new Map<string, Task>(this.deps.store.listAllTasks().map((t) => [t.id, t]));
    const left = this.left();
    const open = new Map<string, boolean>();
    return (version) => {
      const { taskId, partial } = version;
      // Of no use to anyone, unless it's being made right now.
      if (partial) return this.deps.runner.isRunning(taskId);
      const task = tasks.get(taskId);
      if (!task || left(version)) return false;
      if (!open.has(taskId)) open.set(taskId, this.deps.runner.keepsVersions(task));
      return open.get(taskId) === true;
    };
  }

  private async look(): Promise<VersionsSpace> {
    const versions = await versionsIn(this.deps.kept);
    const stays = this.stays();
    this.shown = new Set(versions.filter((v) => !stays(v)).map((v) => v.path));
    return {
      ...count(versions),
      // What goes is the space that isn't also a version's that stays.
      free: {
        ...count(versions.filter((v) => !stays(v))),
        size: spaceOf(versions) - spaceOf(versions.filter(stays)),
      },
      open: count(versions.filter(stays)),
    };
  }

  /** The space the versions take now, and how much of it the button frees. */
  space(): Promise<VersionsSpace> {
    return this.inTurn(() => this.look());
  }

  /**
   * Removes the versions the last look said can go, less the ones a task needs again. The versions of a task that
   * closed while the user read the card, which said they stay, wait for the next time.
   */
  free(): Promise<VersionsFreed> {
    return this.inTurn(async () => {
      if (!this.shown) await this.look();
      const versions = await versionsIn(this.deps.kept);
      const stays = this.stays();
      const done = await this.removeAll(
        versions.filter((v) => this.shown?.has(v.path) && !stays(v)),
        versions,
      );
      this.deps.log("info", "Earlier versions removed by the user", done);
      return { ...done, space: await this.look() };
    });
  }

  /** Removes the versions past the limits in Settings, unless that was done less than a day ago. */
  cleanUp(): Promise<void> {
    return this.inTurn(async () => {
      const now = this.now();
      // A clock set back can't put the next clean-up off for longer than a day.
      if (this.cleaned !== null && Math.abs(now - this.cleaned) < DAY) return;
      const { versionsDays, versionsGb }: Settings = this.deps.store.getSettings();
      const limits = { days: versionsDays, max: versionsGb === null ? null : versionsGb * GB };
      const versions = await versionsIn(this.deps.kept);
      const left = this.left();
      const stays = this.stays();
      const unused = (v: Version) => left(v) || (!!v.partial && !stays(v));
      const rest = versions.filter((v) => !unused(v));
      const done = await this.removeAll(
        [...versions.filter(unused), ...pastLimits(rest, stays, limits, now)],
        versions,
      );
      this.cleaned = now;
      if (done.freed || done.failed) this.deps.log("info", "Earlier versions past the limits removed", done);
    });
  }

  /**
   * Deletes these versions, a task at a time. Each task hears first, in the same step that checks it again: one that
   * started working since, or is restoring a file, keeps its versions. A copy that can't be deleted, such as one a
   * virus scanner has open on Windows, is counted, and the next clean-up tries it again.
   */
  private async removeAll(versions: Version[], all: Version[]): Promise<{ freed: number; failed: number }> {
    const remove = this.deps.remove ?? ((path: string) => rm(path, { recursive: true, force: true }));
    const gone = new Set<Version>();
    let failed = 0;
    const left = this.left();
    const byTask = new Map<string, Version[]>();
    for (const v of versions) byTask.set(v.taskId, [...(byTask.get(v.taskId) ?? []), v]);
    for (const [taskId, going] of byTask) {
      // No task counts on a copy that was cut short, or on one left from an earlier try, which its task heard of then.
      // Those go even when the others must stay after all.
      const unused = (v: Version) => v.partial || left(v);
      const fresh = going.filter((v) => !unused(v));
      const may = !fresh.length || this.deps.runner.versionsGoing(taskId, new Set(fresh.map((v) => basename(v.path))));
      for (const v of may ? going : going.filter(unused)) {
        // It may have been made whole since the folder was read. While the task works, or if it's whole, it stays.
        if (v.partial && (this.deps.runner.isRunning(taskId) || (await isWhole(v.path)))) continue;
        await remove(v.path).then(
          () => {
            gone.add(v);
          },
          (err: unknown) => {
            failed++;
            this.deps.log("warn", "An earlier version couldn't be removed", err);
          },
        );
      }
    }
    return { freed: spaceOf(all) - spaceOf(all.filter((v) => !gone.has(v))), failed };
  }
}
