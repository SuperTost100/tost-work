import { type ChildProcess, type ForkOptions, fork } from "node:child_process";
import { stat } from "node:fs/promises";
import { extname, join } from "node:path";
import type { FileStamp } from "../../shared/model";
import type { TaskLog } from "../debugLog";
import { UserError } from "../userError";
import type { Answer, Limits, Question } from "./listingHelper";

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
 * How long the helper has to answer a check: whether a folder is there, or whether files still match their copies. A
 * disk that was asleep answers within a few seconds; one that takes longer has most likely stopped answering, as a
 * network or cloud drive whose connection hangs does.
 */
export const FOLDER_ANSWER_MS = 15_000;

/** A helper process, this file's own or the one at `path`, ready for one question. Killed when `signal` aborts. */
export const startHelper = (signal: AbortSignal, path = HELPER, more: ForkOptions = {}): ChildProcess =>
  fork(path, {
    env: helperEnv(),
    execArgv: [],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
    windowsHide: true,
    signal,
    killSignal: "SIGKILL",
    ...more,
  });

/**
 * The helper's answer to one question, which `what` names in errors. Rejects with `late()` when it doesn't come in
 * FOLDER_ANSWER_MS, and at once when `signal` aborts.
 *
 * The helper reads, never the app's process. A read of a drive that stopped answering never ends, and in the app's
 * process it would hold one of Node's four file threads until it did: a few such reads leave none for the app's other
 * files, and Node waits for those threads before the process can end, so the app couldn't quit. A read in the helper
 * holds only the helper's threads. The helper is killed when the time is up or Stop comes, and the app doesn't wait
 * for it to end, which on a FUSE drive can take until the drive answers.
 */
async function ask(question: Question, what: string, late: () => Error, signal?: AbortSignal): Promise<Answer> {
  const done = new AbortController();
  const timer = setTimeout(() => done.abort(), FOLDER_ANSWER_MS);
  const stop = () => done.abort();
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  let helper: ChildProcess | undefined;
  try {
    helper = startHelper(done.signal);
    const answer = await new Promise<Answer>((resolve, reject) => {
      helper?.once("message", resolve);
      helper?.on("error", reject);
      helper?.on("exit", (code, killed) => reject(new Error(`The ${what} ended early (${killed ?? code})`)));
      helper?.send(question);
    });
    if ("failed" in answer) throw new Error(answer.failed);
    return answer;
  } catch (err) {
    if (done.signal.aborted && !signal?.aborted) throw late();
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
    helper?.kill("SIGKILL");
  }
}

/**
 * Whether the path is there and is a folder. A missing path, or one that runs through a file, is not. Any other error,
 * such as a folder the app may not read, is thrown, so it isn't taken for a missing folder. The helper looks (see
 * `ask`): a folder that doesn't answer in FOLDER_ANSWER_MS throws a UserError that says so, and when `signal` aborts
 * first, this rejects at once.
 */
export async function folderThere(path: string, signal?: AbortSignal): Promise<boolean> {
  const late = () => new UserError("error.folderNotAnswering", { folder: path });
  const answer = await ask({ there: path }, "folder check", late, signal);
  if (!("there" in answer) || typeof answer.there !== "boolean") throw new Error("The folder check sent no answer");
  return answer.there;
}

/**
 * Whether each file still holds the same bytes as its copy, in the order given. Only a regular file inside `folder` is
 * read; a link, a file outside or one that can't be read counts as changed. The helper reads (see `ask`), and this
 * rejects when the files don't answer in FOLDER_ANSWER_MS or `signal` aborts.
 */
export async function sameAsCopies(
  folder: string,
  pairs: [file: string, copy: string][],
  signal: AbortSignal,
): Promise<boolean[]> {
  const late = () => new Error(`The files in ${folder} didn't answer in time`);
  const answer = await ask({ same: pairs, inside: folder }, "file comparison", late, signal);
  if (!("same" in answer) || answer.same.length !== pairs.length) throw new Error("The file comparison sent no answer");
  return answer.same;
}

/** What "@" in the task box reads of a folder. A folder with more is cut there, and the box says so. */
const NAMED: Limits = { files: 5_000, entries: 50_000, ms: 4_000 };

/**
 * The files in `folder` for the "@" of the task box: their paths from it, the last changed first, and whether there are
 * more than it reads. No hidden file, link or folder that a program keeps for itself, such as `node_modules`. The
 * helper reads (see `ask`): a folder that doesn't answer in FOLDER_ANSWER_MS throws a UserError that says so.
 */
export async function filesIn(folder: string, limits = NAMED): Promise<{ files: string[]; cut: boolean }> {
  const late = () => new UserError("error.folderNotAnswering", { folder });
  const answer = await ask({ filesOf: folder, ...limits }, "folder's list of files", late);
  if (!("files" in answer)) throw new Error("The folder's list of files sent no answer");
  return answer;
}

/**
 * How a path is looked up in a listing: one form for the spellings a Mac or Windows disk takes as the same name,
 * whatever their case or Unicode form. A Linux disk tells those apart, and then two names count as one, so a new
 * file whose name differs only in case from an older one is taken as the older one and asks first.
 */
export const pathKey = (path: string) => path.normalize("NFC").toLowerCase();

const PROGRAMS_OWN = /^(\.|~\$|(node_modules|__pycache__|Thumbs\.db|desktop\.ini)$)/i;
/**
 * Whether a file or folder's name is one the user would look for, rather than one a program keeps for itself. The
 * helper has its own copy for "@" (`shows` in listingHelper.ts), because it can't import anything of the app's.
 */
export const namedByUser = (name: string) => !PROGRAMS_OWN.test(name);

/** One entry of a folder listing: the path as the task names it, and for a file how it looked then. */
export interface Listed {
  path: string;
  /** The file's modification time and size; null for a folder, or a file that couldn't be read. */
  stamp: FileStamp | null;
  /** When the disk last saw the file change (its ctime, which no program can set). Not on a folder or a link. */
  changedAt?: number;
}

export const sameStamp = (a: FileStamp | undefined, b: FileStamp | undefined) =>
  a?.mtimeMs === b?.mtimeMs && a?.size === b?.size;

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
    helper = startHelper(signal);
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

/** What the helper sends for a listing. */
type Listing = Exclude<Answer, { there: boolean } | { same: boolean[] } | { files: string[] }>;

/** The helper's listing of `folder`, or null when it holds too many entries. Rejects if the helper fails or is killed. */
function answerOf(helper: ChildProcess, folder: string): Promise<Map<string, Listed> | null> {
  return new Promise((resolve, reject) => {
    const entries = new Map<string, Listed>();
    let real: string;
    let left: number;
    const take = (answer: Listing) => {
      if ("failed" in answer) throw new Error(answer.failed);
      if ("real" in answer) {
        real = answer.real;
        left = answer.total;
        if (left > LISTING_MAX) return resolve(null);
      } else
        for (const [name, mtimeMs, size, changedAt] of answer.entries) {
          left--;
          const stamp = mtimeMs === undefined || size === undefined ? null : { mtimeMs, size };
          entries.set(pathKey(join(real, name)), { path: join(folder, name), stamp, changedAt });
        }
      if (left === 0) resolve(entries);
    };
    helper.on("message", (answer: Listing) => {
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

/** How long the folder's first reading takes before the task says it's looking through the folder. */
const SLOW_LISTING_MS = 2_000;

/** Whether a listing, or the folder's copy, is still going after SLOW_LISTING_MS. */
export async function takesLong(listing: Promise<unknown>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const slow = new Promise<boolean>((resolve) => {
    timer = setTimeout(resolve, SLOW_LISTING_MS, true);
  });
  const long = await Promise.race([listing.then(() => false), slow]);
  clearTimeout(timer);
  return long;
}
