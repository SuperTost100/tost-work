import { type ChildProcess, fork } from "node:child_process";
import { stat } from "node:fs/promises";
import { extname, join } from "node:path";
import type { FileStamp } from "../../shared/model";
import type { TaskLog } from "../debugLog";
import type { Answer, Question } from "./listingHelper";

/**
 * The most entries a folder listing reads. A bigger folder gets no listing, and then every file in it counts as there
 * before the task, as it did before listings.
 */
const LISTING_MAX = 200_000;

/** listingHelper.ts, which the build puts next to the main process's file as .js. The tests run the .ts. */
const HELPER = join(import.meta.dirname, `listingHelper${extname(import.meta.filename)}`);

/**
 * All of the helper's environment, so no token or key the app has is in it. Node reads files on four threads, and
 * sixteen read a slow folder in a quarter of the time: 605 subfolders that answer in 250 ms each take 9.8 s, not 38.
 * On a fast disk the number makes little difference.
 */
const helperEnv = () => ({
  ELECTRON_RUN_AS_NODE: "1",
  UV_THREADPOOL_SIZE: "16",
  // Where an AppImage keeps libraries the app's executable may need to start.
  ...(process.env.LD_LIBRARY_PATH ? { LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH } : {}),
});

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
 * A process of its own reads the folder (listingHelper.ts), because a read of a cloud or network folder can hang, and
 * one that hangs in the app's process keeps one of its few file threads until it answers, even after Stop. The
 * process is the app's own executable run as Node, which reads faster than the app's main process or Electron's
 * utilityProcess, where each read also waits for Electron's message loop. On a Mac, Electron's `fork` runs the Helper
 * inside the app, so no second icon shows in the Dock and macOS asks for access to a folder in Tost Work's name.
 *
 * There's no time limit: without the listing the app can't tell the user's files from the task's, and keeps no copies
 * before commands. Stop kills the process at once, and the process ends by itself when the app does.
 */
export async function listFolder(
  folder: string,
  log: TaskLog,
  signal: AbortSignal,
): Promise<Map<string, Listed> | null> {
  if (signal.aborted) return null;
  let helper: ChildProcess | undefined;
  try {
    helper = fork(HELPER, {
      env: helperEnv(),
      execArgv: [],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      windowsHide: true,
      signal,
      killSignal: "SIGKILL",
    });
    const entries = await answerOf(helper, folder);
    if (!entries) log.write({ type: "listing.skipped", reason: "too many files", max: LISTING_MAX });
    return entries;
  } catch (err) {
    if (!signal.aborted)
      log.write({ type: "listing.failed", message: err instanceof Error ? err.message : String(err) });
    return null;
  } finally {
    helper?.kill("SIGKILL");
  }
}

/** The helper's listing of `folder`, or null when it holds too many entries. Rejects if the helper fails or is killed. */
function answerOf(helper: ChildProcess, folder: string): Promise<Map<string, Listed> | null> {
  return new Promise((resolve, reject) => {
    const entries = new Map<string, Listed>();
    let real: string;
    let left: number;
    const take = (answer: Answer) => {
      if ("failed" in answer) throw new Error(answer.failed);
      if ("real" in answer) {
        real = answer.real;
        left = answer.total;
        if (left > LISTING_MAX) return resolve(null);
      } else
        for (const [name, mtimeMs, size] of answer.entries) {
          left--;
          const stamp = mtimeMs === undefined || size === undefined ? null : { mtimeMs, size };
          entries.set(pathKey(join(real, name)), { path: join(folder, name), stamp });
        }
      if (left === 0) resolve(entries);
    };
    helper.on("message", (answer: Answer) => {
      try {
        take(answer);
      } catch (err) {
        reject(err);
      }
    });
    helper.on("error", reject);
    helper.on("exit", (code, killed) => reject(new Error(`The listing helper ended early (${killed ?? code})`)));
    helper.send({ folder, max: LISTING_MAX } satisfies Question);
  });
}
