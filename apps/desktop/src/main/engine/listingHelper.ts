/**
 * The program that reads a folder for `listFolder` (listing.ts), in a process of its own. It imports nothing of the
 * app's, so that the build keeps it in a file of its own and the tests can run it as it is.
 */
import { readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";

/** What to list, and the most entries to read. */
export interface Question {
  folder: string;
  max: number;
}

/** One entry: its path inside the folder, and for a file its modification time and size. */
export type Entry = [name: string, mtimeMs?: number, size?: number];

/** First the folder's real path and how many entries follow, then the entries, some at a time. More than `max`: none. */
export type Answer = { real: string; total: number } | { entries: Entry[] } | { failed: string };

/** How many reads are asked for together, and how many entries go in one message. */
const BATCH = 1000;

// The app has quit, crashed or been killed. A read that hangs would hold up any other way to end.
process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));

process.on("message", ({ folder, max }: Question) => {
  list(folder, max).catch((err) => send({ failed: err instanceof Error ? err.message : String(err) }));
});

const send = (answer: Answer) => process.send?.(answer);

async function* inBatches<T, R>(items: T[], read: (item: T) => Promise<R>): AsyncGenerator<R[]> {
  for (let at = 0; at < items.length; at += BATCH) yield await Promise.all(items.slice(at, at + BATCH).map(read));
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
