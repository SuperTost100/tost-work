/**
 * The program that reads a folder for `listFolder`, checks one for `folderThere` and compares files with their copies
 * for `sameAsCopies` (listing.ts), in a process of its own. It imports nothing of the app's, so that the build keeps it
 * in a file of its own and the tests can run it as it is.
 */
import { constants } from "node:fs";
import { lstat, open, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

/**
 * What to list, and the most entries to read; or the path to check; or the files to compare with their copies, and
 * the folder they must be in.
 */
export type Question =
  { folder: string; max: number } | { there: string } | { same: [file: string, copy: string][]; inside: string };

/** One entry: its path inside the folder, and for a file its modification time and size. */
export type Entry = [name: string, mtimeMs?: number, size?: number];

/**
 * For a listing, first the folder's real path and how many entries follow, then the entries, some at a time. More
 * than `max`: none. For a check, whether the path is a folder. For a comparison, whether each file still holds its
 * copy's bytes, in the order asked.
 */
export type Answer =
  | { real: string; total: number }
  | { entries: Entry[] }
  | { there: boolean }
  | { same: boolean[] }
  | { failed: string };

/** How many reads are asked for together, and how many entries go in one message. */
const BATCH = 1000;

// The app has quit, crashed or been killed. A read that hangs would hold up any other way to end.
process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));

process.on("message", (question: Question) => {
  const work =
    "there" in question
      ? there(question.there)
      : "same" in question
        ? same(question.same, question.inside)
        : list(question.folder, question.max);
  work.catch((err) => send({ failed: err instanceof Error ? err.message : String(err) }));
});

const send = (answer: Answer) => process.send?.(answer);

async function* inBatches<T, R>(items: T[], read: (item: T) => Promise<R>): AsyncGenerator<R[]> {
  for (let at = 0; at < items.length; at += BATCH) yield await Promise.all(items.slice(at, at + BATCH).map(read));
}

/** Whether the path is there and is a folder. A missing path, or one that runs through a file, is not. */
async function there(path: string): Promise<void> {
  const found = await stat(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
    throw err;
  });
  send({ there: found?.isDirectory() ?? false });
}

/**
 * Whether each file still holds what its copy holds. A file is read only when it's a regular file, not a link, and its
 * real path is inside `folder`, as when its copy was kept: a file the AI replaced with a link could point anywhere.
 * Anything else, or a read that fails, counts as changed.
 */
async function same(pairs: [file: string, copy: string][], folder: string): Promise<void> {
  const real = await realpath(folder);
  const answers: boolean[] = [];
  for (const [file, copy] of pairs) answers.push(await sameAsCopy(file, copy, real).catch(() => false));
  send({ same: answers });
}

// files.ts's `inside`, which the helper can't import. A parent step is ".." alone or followed by a separator; on
// Windows a path on another drive comes back absolute from relative().
const inside = (folder: string, path: string) => {
  const rel = relative(folder, path);
  return rel !== "" && !/^\.\.(?:[\\/]|$)/.test(rel) && !isAbsolute(rel);
};

async function sameAsCopy(file: string, copy: string, folder: string): Promise<boolean> {
  if (!(await lstat(file)).isFile()) return false;
  const real = await realpath(file);
  if (!inside(folder, real)) return false;
  // Not through a link put at its name since the checks above. Windows has no O_NOFOLLOW.
  const [one, two] = await Promise.all([
    open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(() => null),
    open(copy).catch(() => null),
  ]);
  try {
    if (!one || !two) return false;
    const [statOne, statTwo] = await Promise.all([one.stat(), two.stat()]);
    if (!statOne.isFile() || statOne.size !== statTwo.size) return false;
    const [bufOne, bufTwo] = [Buffer.alloc(64 * 1024), Buffer.alloc(64 * 1024)];
    // Read until both end rather than up to the size found: a file that grows meanwhile then differs from its copy.
    for (let at = 0; ; ) {
      const [readOne, readTwo] = await Promise.all([
        one.read(bufOne, 0, bufOne.length, at),
        two.read(bufTwo, 0, bufTwo.length, at),
      ]);
      if (
        readOne.bytesRead !== readTwo.bytesRead ||
        !bufOne.subarray(0, readOne.bytesRead).equals(bufTwo.subarray(0, readTwo.bytesRead))
      )
        return false;
      if (!readOne.bytesRead) break;
      at += readOne.bytesRead;
    }
    return true;
  } finally {
    await Promise.all([one?.close(), two?.close()]);
  }
}

async function list(folder: string, max: number): Promise<void> {
  const real = await realpath(folder);
  const found: { name: string; file: boolean }[] = [];
  // The folders of one level at a time, so the entries come in the same order however long each folder takes.
  let level = [""];
  while (level.length && found.length <= max) {
    const below: string[] = [];
    for await (const folders of inBatches(level, async (dir) => {
      const here = await readdir(join(real, dir), { withFileTypes: true });
      return here.map((entry) => ({ name: join(dir, entry.name), entry }));
    })) {
      for (const { name, entry } of folders.flat()) {
        found.push({ name, file: entry.isFile() || entry.isSymbolicLink() });
        if (entry.isDirectory()) below.push(name);
      }
      if (found.length > max) break;
    }
    level = below;
  }
  send({ real, total: found.length });
  if (found.length > max) return;
  for await (const entries of inBatches(found, async ({ name, file }): Promise<Entry> => {
    const now = file ? await stat(join(real, name)).catch(() => null) : null;
    return now?.isFile() ? [name, now.mtimeMs, now.size] : [name];
  }))
    send({ entries });
}
