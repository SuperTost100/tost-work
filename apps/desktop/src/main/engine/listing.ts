import type { Dirent } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import type { FileStamp } from "../../shared/model";
import type { TaskLog } from "../debugLog";

/**
 * The most entries a folder listing reads. A bigger folder gets no listing, and then every file in it counts as there
 * before the task, as it did before listings.
 */
const LISTING_MAX = 200_000;

/**
 * How many reads a listing has waiting on the disk at once, and how many all listings have together. Node does the
 * app's file work on four threads, and a read of a cloud or network folder can hold one for seconds, so listings
 * never take all four, and one task's listing leaves a turn for another's. On an SSD (Linux, ext4) 30,000 files in
 * 300 folders take 520 ms, and 300 ms with 64 reads at once, which would leave the rest of the app waiting behind a
 * slow folder.
 */
const READS_EACH = 2;
const READS_IN_ALL = 3;

/**
 * How a path is looked up in a listing: one form for the spellings a Mac or Windows disk takes as the same name,
 * whatever their case or Unicode form. A Linux disk tells those apart, and then two names count as one, so a new
 * file whose name differs only in case from an older one is taken as the older one and asks first.
 */
export const pathKey = (path: string) => path.normalize("NFC").toLowerCase();

/** One entry of a folder listing: the path as the task names it, and for a file how it looked then. */
export interface Listed {
  path: string;
  /** The file's modification time and size; null for a folder, or a file that couldn't be read. */
  stamp: FileStamp | null;
}

/** A file's modification time and size, or null when it isn't a file that can be read now. */
export async function stampOf(path: string): Promise<FileStamp | null> {
  const entry = await stat(path).catch(() => null);
  return entry?.isFile() ? { mtimeMs: entry.mtimeMs, size: entry.size } : null;
}

let reading = 0;
const queue: (() => void)[] = [];

/** Does one read for a listing once fewer than READS_IN_ALL are under way. */
async function inTurn<T>(read: () => Promise<T>): Promise<T> {
  if (reading < READS_IN_ALL) reading++;
  else await new Promise<void>((turn) => queue.push(turn));
  try {
    return await read();
  } finally {
    // The turn goes straight to the next one waiting, so the count stays as it is.
    const next = queue.shift();
    if (next) next();
    else reading--;
  }
}

/** Reads every item, READS_EACH at a time, until one fails or Stop comes. */
async function readAll<T>(items: T[], signal: AbortSignal, read: (item: T, at: number) => Promise<void>) {
  let next = 0;
  const reader = async () => {
    while (next < items.length && !signal.aborted) {
      const at = next++;
      try {
        // Stop can come while a read waits its turn.
        await inTurn(async () => {
          if (!signal.aborted) await read(items[at] as T, at);
        });
      } catch (err) {
        next = items.length;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: READS_EACH }, reader));
}

/** The result of `work`, or null as soon as Stop comes, without waiting for the read it's in the middle of. */
export function untilStop<T>(work: Promise<T>, signal: AbortSignal): Promise<T | null> {
  return new Promise((resolve, reject) => {
    const stop = () => resolve(null);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/**
 * Every file and folder in `folder` and its subfolders, by the `pathKey` of its real path, each with the path as the
 * task names it and, for a file, its modification time and size. Null when part of the folder can't be read, it holds
 * more than LISTING_MAX entries, or Stop comes first: then nothing counts as made by the task from the listing, and
 * the check at the run's end lists no change.
 *
 * Each folder is read with its own asynchronous call. Node's recursive opendir reads the subfolders on the main
 * thread, so on a cloud or network folder the whole app froze until the last one answered. There's no time limit:
 * without the listing the app can't tell the user's files from the task's, and keeps no copies before commands. Stop
 * ends it at once.
 */
export async function listFolder(
  folder: string,
  log: TaskLog,
  signal: AbortSignal,
): Promise<Map<string, Listed> | null> {
  if (signal.aborted) return null;
  return untilStop(readFolder(folder, log, signal), signal);
}

async function readFolder(folder: string, log: TaskLog, signal: AbortSignal): Promise<Map<string, Listed> | null> {
  try {
    const real = await inTurn(() => realpath(folder));
    const entries = new Map<string, Listed>();
    const files: Listed[] = [];
    let count = 0;
    // The folders of one level at a time, so the entries come in the same order however long each folder takes.
    let level = [""];
    while (level.length) {
      const found: Dirent[][] = [];
      await readAll(level, signal, async (dir, at) => {
        if (count > LISTING_MAX) return;
        const here = await readdir(join(real, dir), { withFileTypes: true });
        count += here.length;
        found[at] = here;
      });
      if (signal.aborted) return null;
      if (count > LISTING_MAX) {
        log.write({ type: "listing.skipped", reason: "too many files", max: LISTING_MAX });
        return null;
      }
      const below: string[] = [];
      for (const [at, dir] of level.entries())
        for (const entry of found[at] ?? []) {
          const name = join(dir, entry.name);
          const listed: Listed = { path: join(folder, name), stamp: null };
          entries.set(pathKey(join(real, name)), listed);
          if (entry.isDirectory()) below.push(name);
          else if (entry.isFile() || entry.isSymbolicLink()) files.push(listed);
        }
      level = below;
    }
    await readAll(files, signal, async (listed) => {
      listed.stamp = await stampOf(listed.path);
    });
    return signal.aborted ? null : entries;
  } catch (err) {
    // A read left behind by Stop can still fail, after the run has ended.
    if (!signal.aborted)
      log.write({ type: "listing.failed", message: err instanceof Error ? err.message : String(err) });
    return null;
  }
}
