/**
 * The program that copies a task's folder before a message, compares the folder with that copy and puts files back
 * (snapshots.ts), in a process of its own: a drive that hangs then holds only this process, which can be killed, and
 * copying never slows the window down. It imports nothing of the app's, so that the build keeps it in a file of its own
 * and the tests can run it as it is.
 *
 * It never follows a link inside the folder: a link is read, copied and put back as a link.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import {
  chmod,
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  statfs,
  symlink,
  unlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, sep } from "node:path";

/** A file, folder or link as it was at one moment. */
export interface Entry {
  /** Its path inside the folder. */
  path: string;
  kind: "file" | "dir" | "link";
  mode: number;
  mtimeMs: number;
  ctimeMs: number;
  size: number;
  ino: number;
  /** Where a link points, as it's written in the link. */
  target?: string;
  /** For a link: it points to a folder, which Windows has to know when the link is made again. */
  toDir?: true;
  /** The name of the file's copy in the snapshot. Missing for a file that couldn't be copied. */
  blob?: string;
  /** The copy's inode, so copies that several snapshots share are counted once. */
  blobIno?: number;
}

/** The folder as it was before a message: `manifest.json` in the snapshot, with the copies in `files/`. */
export interface Manifest {
  /** The folder's real path. */
  folder: string;
  /** Whether names that differ only in case or Unicode form are one file here, as on a Mac or Windows disk. */
  fold: boolean;
  /** When the copy began, in milliseconds. */
  at: number;
  /** The size of all the copies. */
  bytes: number;
  entries: Entry[];
  /** Folders that couldn't be read. Nothing in them is ever touched. */
  unread: string[];
}

/** A path that isn't as the snapshot has it. */
export interface Difference {
  path: string;
  was: Entry | null;
  now: Entry | null;
  /** Only its change time differs, as after a chmod back or a virus scan: the content may well be the same. */
  touched?: true;
  /**
   * For a path that's gone, the last change of the nearest folder still there, in milliseconds: the path went no later
   * than that.
   */
  goneBy?: number;
}

/** One path to put back: how it must look now for that to be safe, and how it was. */
export interface Item {
  path: string;
  from: Entry | null;
  to: Entry | null;
}

/** What became of an item: how the path looks now, or why it wasn't done. */
export interface Done {
  path: string;
  now: Entry | null;
  /** "changed": it no longer looked as expected, so it was left alone. "locked": another program has it open. */
  failed?: "changed" | "locked" | "blocked" | "error";
  message?: string;
}

export type SnapshotQuestion =
  | {
      take: {
        folder: string;
        /** The snapshot's own folder, which must not be there yet. */
        to: string;
        /** Earlier snapshots of the same folder. A file that hasn't changed since shares its copy. */
        reuse: string[];
        /** Paths taken as the first of `reuse` has them, not as they are now: what the AI changed since. */
        carry: string[];
        /** The most entries, and the most bytes, a folder may have to be copied. */
        max: number;
        limit: number;
        /** How many bytes must stay free on the disk. */
        room: number;
        /** A file whose times are this close to the earlier copy may have changed again since, in milliseconds. */
        tick: number;
        /** A folder that is never copied: the app's own data. */
        skip: string;
      };
    }
  | { diff: { folder: string; dir: string; skip: string } }
  | { same: { folder: string; dir: string; pairs: [path: string, blob: string][] } }
  | { save: { folder: string; dir: string; paths: string[] } }
  | { apply: { folder: string; dir: string; items: Item[] } };

export type SnapshotAnswer =
  | { taken: { bytes: number; files: number } }
  | { tooLarge: number }
  | { tooMany: true }
  | { noRoom: true }
  | {
      diff: Difference[];
      fold: boolean;
      real: string;
      /** Paths that couldn't be read, then or now. Nothing in them is compared, so nothing in them may be touched. */
      closed: string[];
      /** What the copy has, as a file the user added between two runs, inside a folder it doesn't have. */
      held: string[];
    }
  | { same: boolean[] }
  | { saved: (Entry | null)[] }
  | { applied: Done[] }
  /** `path` is the file it failed on, when there is one. */
  | { failed: string; code?: string; path?: string };

/** How many files are copied or read at once. */
const AT_ONCE = 16;

/** The name of a file being put back, until it takes its place. */
const TEMP = /^\.tost-work-[0-9a-f]{12}\.tmp$/;

/** What programs and systems leave next to the user's files while they're open, and never anyone's work. */
const LITTER = /^(~\$.*|\.~lock\..*#|\.DS_Store|Thumbs\.db|desktop\.ini)$/i;

// Electron reads an .asar file as a folder. In the user's folder it's a file like any other.
(process as { noAsar?: boolean }).noAsar = true;

// The app has quit, crashed or been killed. A read that hangs would hold up any other way to end.
process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));

process.on("message", (question: SnapshotQuestion) => {
  answer(question).then(
    (a) => process.send?.(a),
    (err: NodeJS.ErrnoException & { file?: string }) =>
      process.send?.({
        failed: err instanceof Error ? err.message : String(err),
        code: err?.code,
        path: err?.file,
      }),
  );
});

function answer(question: SnapshotQuestion): Promise<SnapshotAnswer> {
  if ("take" in question) return take(question.take);
  if ("diff" in question) return diff(question.diff);
  if ("same" in question) return same(question.same);
  if ("save" in question) return save(question.save);
  return apply(question.apply);
}

/** Runs `work` on each item, a few at a time, and gives the results in order. */
async function each<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (next < items.length && !failed) {
      const i = next++;
      try {
        results[i] = await work(items[i] as T);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  // Settled, so nothing is still being written when a failure is cleaned up after.
  const all = await Promise.allSettled(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
  for (const one of all) if (one.status === "rejected") throw one.reason;
  return results;
}

const isGone = (err: NodeJS.ErrnoException) => err.code === "ENOENT" || err.code === "ENOTDIR";
const orNull = (err: NodeJS.ErrnoException) => {
  if (isGone(err)) return null;
  throw err;
};

/** listing.ts's `pathKey`, which the helper can't import. */
const keyOf = (path: string, fold: boolean) => (fold ? path.normalize("NFC").toLowerCase() : path);

const under = (folder: string, path: string) => path === folder || path.startsWith(folder + sep);

function entryOf(path: string, info: Stats): Entry | null {
  const kind = info.isFile() ? "file" : info.isDirectory() ? "dir" : info.isSymbolicLink() ? "link" : null;
  if (!kind) return null;
  const { mtimeMs, ctimeMs, size, ino } = info;
  return { path, kind, mode: info.mode & 0o7777, mtimeMs, ctimeMs, size: kind === "file" ? size : 0, ino };
}

/** How the path looks now, or null when there's nothing there, or something that isn't a file, folder or link. */
async function look(real: string, path: string): Promise<Entry | null> {
  const at = join(real, path);
  const info = await lstat(at).catch(orNull);
  const entry = info && entryOf(path, info);
  if (entry?.kind !== "link") return entry;
  const target = await readlink(at).catch(orNull);
  if (target === null) return null;
  const toDir = await stat(at).then(
    (s) => s.isDirectory(),
    () => false,
  );
  return { ...entry, target, ...(toDir ? { toDir: true as const } : {}) };
}

/** Everything in the folder, shallowest first. Null for more than `max` entries. */
async function walk(
  real: string,
  max: number,
  skip: string,
): Promise<{ entries: Entry[]; unread: string[]; cloud: Set<string> } | null> {
  const entries: Entry[] = [];
  const unread: string[] = [];
  const cloud = new Set<string>();
  let level = [""];
  while (level.length) {
    const names = (
      await each(level, async (dir) => {
        try {
          return (await readdir(join(real, dir))).map((name) => join(dir, name));
        } catch (err) {
          // The folder itself has to be readable. One inside it that isn't, or that went meanwhile, is left out.
          if (dir === "") throw err;
          if (!isGone(err as NodeJS.ErrnoException)) unread.push(dir);
          return [];
        }
      })
    )
      .flat()
      .filter((path) => !LITTER.test(basename(path)) && !TEMP.test(basename(path)) && join(real, path) !== skip);
    if (entries.length + names.length > max) return null;
    level = [];
    const found = await each(names, async (path) => {
      try {
        const entry = await look(real, path);
        if (entry?.kind === "file" && (await inCloud(join(real, path), entry.size))) cloud.add(path);
        return entry;
      } catch {
        unread.push(path);
        return null;
      }
    });
    for (const entry of found) {
      if (!entry) continue;
      entries.push(entry);
      if (entry.kind === "dir") level.push(entry.path);
    }
  }
  return { entries, unread, cloud };
}

/**
 * Whether the file's content is only in the cloud, as OneDrive and iCloud leave files that weren't opened for a while.
 * Copying it would download it, and a folder of them would take a long time before every message. A file this small can
 * have no blocks of its own on Windows, where its content sits in the disk's index.
 */
async function inCloud(at: string, size: number): Promise<boolean> {
  if (size <= 4096 || (process.platform !== "darwin" && process.platform !== "win32")) return false;
  return (await lstat(at)).blocks === 0;
}

const manifestOf = async (dir: string): Promise<Manifest> =>
  JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));

const sameFile = (a: Entry, b: Entry) =>
  a.kind === b.kind && a.size === b.size && a.mtimeMs === b.mtimeMs && a.mode === b.mode;

/** Whether the path still looks as it did. A folder's times change with what's in it, so they don't count. */
function unchanged(a: Entry | null, b: Entry | null): boolean {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "dir") return a.mode === b.mode;
  if (a.kind === "link") return a.target === b.target;
  return sameFile(a, b);
}

type Take = Extract<SnapshotQuestion, { take: unknown }>["take"];

async function take({ folder, to, reuse, carry, max, limit, room, tick, skip }: Take): Promise<SnapshotAnswer> {
  const at = Date.now();
  const real = await realpath(folder);
  const found = await walk(real, max, skip);
  if (!found) return { tooMany: true };
  // Two names that would count as one are two files here, so this disk tells them apart.
  let fold = process.platform === "darwin" || process.platform === "win32";
  if (fold && new Set(found.entries.map((e) => keyOf(e.path, true))).size !== found.entries.length) fold = false;
  const earlier = (
    await each(reuse, (dir) =>
      manifestOf(dir).then(
        (manifest) => ({ dir, manifest }),
        () => null,
      ),
    )
  )
    .filter((one) => one !== null)
    .map(({ dir, manifest }) => ({
      dir,
      at: manifest.at,
      byKey: new Map(manifest.entries.map((e) => [keyOf(e.path, fold), e])),
    }));
  const carried = new Set(carry.map((path) => keyOf(path, fold)));
  const [first] = earlier;
  if (carried.size && first?.dir !== reuse[0]) throw new Error("The earlier snapshot can't be read");
  const entries = found.entries.filter((e) => !carried.has(keyOf(e.path, fold)));
  const old = [...carried].flatMap((key) => first?.byKey.get(key) ?? []);
  const wanted = (e: Entry) => e.kind === "file" && !found.cloud.has(e.path);
  const bytes = [...entries.filter(wanted), ...old.filter((e) => e.blob)].reduce((sum, e) => sum + e.size, 0);
  if (bytes > limit) return { tooLarge: bytes };

  /** The copy an earlier snapshot has of this very file, unless it may have changed within the clock's tick. */
  const copied = (e: Entry) => {
    for (const { dir, at: when, byKey } of earlier) {
      const was = byKey.get(keyOf(e.path, fold));
      if (
        was?.blob &&
        was.ino === e.ino &&
        was.size === e.size &&
        was.mtimeMs === e.mtimeMs &&
        was.ctimeMs === e.ctimeMs &&
        Math.max(e.mtimeMs, e.ctimeMs) < when - tick
      )
        return { from: join(dir, "files", was.blob), blob: was.blob };
    }
    return null;
  };
  const files = entries.filter(wanted);
  const needed = files.filter((e) => !copied(e)).reduce((sum, e) => sum + e.size, 0);
  const home = dirname(to);
  await mkdir(home, { recursive: true });
  const disk = await statfs(home);
  if (needed && needed + room > disk.bavail * disk.bsize) return { noRoom: true };

  await mkdir(join(to, "files"), { recursive: true });
  const shared = async (from: string, blob: string): Promise<Partial<Entry> | null> => {
    const copy = join(to, "files", blob);
    try {
      await link(from, copy);
      return { blob, blobIno: (await lstat(copy)).ino };
    } catch {
      return null;
    }
  };
  await each(files, async (e) => {
    const had = copied(e);
    const copy = (had && (await shared(had.from, had.blob))) ?? (await copyIn(real, e, join(to, "files")));
    if (copy) Object.assign(e, copy);
  });
  await each(
    old.filter((e) => e.blob),
    async (e) => {
      const from = join(first?.dir ?? "", "files", e.blob ?? "");
      const copy = await shared(from, e.blob ?? "");
      if (copy) return Object.assign(e, copy);
      // A disk without hard links gets a second copy.
      const blob = randomUUID();
      await copyFile(from, join(to, "files", blob), constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
      return Object.assign(e, { blob, blobIno: (await lstat(join(to, "files", blob))).ino });
    },
  );
  const manifest: Manifest = {
    folder: real,
    fold,
    at,
    bytes,
    entries: [...entries, ...old].sort((a, b) => a.path.split(sep).length - b.path.split(sep).length),
    unread: found.unread,
  };
  // Last, so a snapshot that was cut short has no manifest, and is never taken for a whole one.
  await writeFile(join(to, "manifest.part"), JSON.stringify(manifest));
  await rename(join(to, "manifest.part"), join(to, "manifest.json"));
  return { taken: { bytes, files: files.length } };
}

/** The disk is full or can't be written: nothing more can be copied. */
const FATAL = new Set(["ENOSPC", "EDQUOT", "EROFS", "EIO"]);

/**
 * Copies one file of the folder into `files`. Null when it can't be read, as one another program has locked on Windows,
 * or keeps changing while it's copied: then the snapshot has the file, without a copy.
 */
async function copyIn(real: string, e: Entry, files: string): Promise<Partial<Entry> | null> {
  for (let tries = 0; tries < 2; tries++) {
    const blob = randomUUID();
    const copy = join(files, blob);
    try {
      const before = await look(real, e.path);
      if (before?.kind !== "file") return null;
      await copyFile(join(real, e.path), copy, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
      // Windows won't delete a read-only file, and the copy has to go one day.
      if (process.platform === "win32") await chmod(copy, 0o600);
      const after = await look(real, e.path);
      if (after && sameFile(before, after) && before.ino === after.ino && before.ctimeMs === after.ctimeMs)
        return { ...after, blob, blobIno: (await lstat(copy)).ino };
    } catch (err) {
      if (FATAL.has((err as NodeJS.ErrnoException).code ?? "")) throw err;
    }
    await rm(copy, { force: true });
  }
  return null;
}

type Diff = Extract<SnapshotQuestion, { diff: unknown }>["diff"];

async function diff({ folder, dir, skip }: Diff): Promise<SnapshotAnswer> {
  const { entries, unread, fold } = await manifestOf(dir);
  const real = await realpath(folder);
  const found = await walk(real, Number.POSITIVE_INFINITY, skip);
  if (!found) throw new Error("The folder can't be read");
  const closed = [...unread, ...found.unread];
  const readable = (e: Entry) => !closed.some((path) => under(path, e.path));
  const was = new Map(entries.filter(readable).map((e) => [keyOf(e.path, fold), e]));
  const now = new Map(found.entries.filter(readable).map((e) => [keyOf(e.path, fold), e]));
  const rootAt = (await lstat(real)).mtimeMs;
  const goneBy = (path: string) => {
    for (let up = dirname(path); up !== "."; up = dirname(up)) {
      const at = now.get(keyOf(up, fold));
      if (at) return at.mtimeMs;
    }
    return rootAt;
  };
  const differences: Difference[] = [];
  for (const [key, e] of was) {
    const n = now.get(key) ?? null;
    if (n && n.path === e.path && unchanged(e, n)) {
      if (e.kind === "file" && e.ctimeMs !== n.ctimeMs)
        differences.push({ path: e.path, was: e, now: n, touched: true });
    } else differences.push({ path: e.path, was: e, now: n, ...(n ? {} : { goneBy: goneBy(e.path) }) });
  }
  for (const [key, n] of now) if (!was.has(key)) differences.push({ path: n.path, was: null, now: n });
  const held = [...was]
    .filter(([key, e]) => now.has(key) && dirname(e.path) !== "." && !was.has(keyOf(dirname(e.path), fold)))
    .map(([, e]) => e.path);
  return { diff: differences, fold, real, closed, held };
}

type Same = Extract<SnapshotQuestion, { same: unknown }>["same"];

/** Whether each file still holds what its copy holds. A link, or a file that can't be read, doesn't. */
async function same({ folder, dir, pairs }: Same): Promise<SnapshotAnswer> {
  const real = await realpath(folder);
  return {
    same: await each(pairs, ([path, blob]) => sameBytes(real, path, join(dir, "files", blob)).catch(() => false)),
  };
}

async function sameBytes(real: string, path: string, copy: string): Promise<boolean> {
  if (!(await inPlace(real, path)) || (await look(real, path))?.kind !== "file") return false;
  const one = await open(join(real, path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const two = await open(copy);
    try {
      if ((await one.stat()).size !== (await two.stat()).size) return false;
      const [a, b] = [Buffer.alloc(64 * 1024), Buffer.alloc(64 * 1024)];
      for (let at = 0; ; ) {
        const [readA, readB] = await Promise.all([one.read(a, 0, a.length, at), two.read(b, 0, b.length, at)]);
        if (readA.bytesRead !== readB.bytesRead) return false;
        if (!a.subarray(0, readA.bytesRead).equals(b.subarray(0, readB.bytesRead))) return false;
        if (!readA.bytesRead) return true;
        at += readA.bytesRead;
      }
    } finally {
      await two.close();
    }
  } finally {
    await one.close();
  }
}

/** Whether the path's own folder is really inside the task's folder, and not reached through a link. */
async function inPlace(real: string, path: string): Promise<boolean> {
  const parts = path.split(sep);
  if (!path || path.startsWith(sep) || parts.includes("..") || /^[a-z]:/i.test(path)) return false;
  let at = real;
  for (const part of parts.slice(0, -1)) {
    at = join(at, part);
    if (!(await lstat(at).catch(orNull))?.isDirectory()) return false;
  }
  return true;
}

type Save = Extract<SnapshotQuestion, { save: unknown }>["save"];

/**
 * Copies these paths as they are now into the snapshot, so what is about to be replaced can be brought back. All or
 * none: when one can't be copied, the copies made go and nothing may be replaced.
 */
async function save({ folder, dir, paths }: Save): Promise<SnapshotAnswer> {
  const real = await realpath(folder);
  const files = join(dir, "files");
  const made: string[] = [];
  try {
    const saved = await each(paths, async (path) => {
      const now = await look(real, path);
      if (now?.kind !== "file") return now;
      const copy = await copyIn(real, now, files);
      if (!copy?.blob) throw Object.assign(new Error(`${path} couldn't be copied`), { file: path });
      made.push(copy.blob);
      return { ...now, ...copy };
    });
    return { saved };
  } catch (err) {
    await Promise.all(made.map((blob) => rm(join(files, blob), { force: true })));
    throw err;
  }
}

type Apply = Extract<SnapshotQuestion, { apply: unknown }>["apply"];

const depth = (item: Item) => item.path.split(sep).length;

/**
 * Puts each path as `to` has it, if it still looks as `from` says. Each file is written in full beside its place and
 * then takes it in one step, so a full disk or a crash leaves either the old file or the new one, never half of one.
 * A path that fails doesn't stop the others. Files are never deleted here: the app moves those to the Trash.
 */
async function apply({ folder, dir, items }: Apply): Promise<SnapshotAnswer> {
  const real = await realpath(folder);
  const done = new Map<Item, Done>();
  const step = async (item: Item, work: () => Promise<Done["failed"] | undefined>) => {
    let failed: Done["failed"];
    let message: string | undefined;
    try {
      failed = await work();
    } catch (err) {
      const { code } = err as NodeJS.ErrnoException;
      // What Windows answers for a file that Word or a virus scanner has open.
      failed = code === "EBUSY" || (process.platform === "win32" && code === "EPERM") ? "locked" : "error";
      message = (err as Error).message;
    }
    const now = await look(real, item.path).catch(() => null);
    done.set(item, { path: item.path, now, ...(failed ? { failed } : {}), ...(message ? { message } : {}) });
  };
  const isSafe = async (item: Item): Promise<Done["failed"] | undefined> => {
    if (!(await inPlace(real, item.path))) return "blocked";
    const now = await look(real, item.path);
    // Something has taken the place, or what was there has changed since it was looked at.
    return unchanged(now, item.from) ? undefined : "changed";
  };

  // What was left beside its place by a restore that was cut short.
  for (const parent of new Set(items.map((item) => dirname(item.path))))
    if (await inPlace(real, join(parent, "x")))
      for (const name of (await readdir(join(real, parent)).catch(orNull)) ?? [])
        if (TEMP.test(name)) await rm(join(real, parent, name), { force: true });

  // Links and empty folders that weren't there go, the deepest first.
  for (const item of items.filter((i) => !i.to).sort((a, b) => depth(b) - depth(a)))
    await step(item, async () => {
      const bad = await isSafe(item);
      if (bad || !item.from) return bad;
      if (item.from.kind === "file") return "error";
      await (item.from.kind === "link" ? unlink : rmdir)(join(real, item.path));
      return undefined;
    });

  // Folders come before what goes in them.
  const folders = items.filter((i) => i.to?.kind === "dir").sort((a, b) => depth(a) - depth(b));
  for (const item of folders)
    await step(item, async () => {
      const bad = await isSafe(item);
      if (bad) return bad;
      if (item.from && item.from.kind !== "dir") {
        if (item.from.kind !== "link") return "changed";
        await unlink(join(real, item.path));
      }
      if (item.from?.kind !== "dir") await mkdir(join(real, item.path));
      return undefined;
    });

  await each(
    items.filter((i) => i.to && i.to.kind !== "dir"),
    (item) =>
      step(item, async () => {
        const to = item.to as Entry;
        const bad = await isSafe(item);
        if (bad) return bad;
        if (item.from?.kind === "dir") return "changed";
        const at = join(real, to.path);
        const temp = join(dirname(at), `.tost-work-${randomBytes(6).toString("hex")}.tmp`);
        try {
          if (to.kind === "link") {
            const target = to.target ?? "";
            // Only Windows reads the type. A junction needs no special right there, but only a full path fits in one.
            await symlink(target, temp, !to.toDir ? "file" : isAbsolute(target) ? "junction" : "dir");
          } else {
            const copy = join(dir, "files", to.blob ?? "");
            // A copy that isn't whole, as after a power cut, must not replace the file there is.
            if (!to.blob || (await stat(copy)).size !== to.size) return "error";
            await copyFile(copy, temp, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
            await chmod(temp, to.mode | 0o200);
            await utimes(temp, Date.now() / 1000, to.mtimeMs / 1000);
            const written = await open(temp, "r+");
            await written.sync().finally(() => written.close());
            await chmod(temp, to.mode);
          }
          // Again, now that the copy is made: a large file takes a while, and the user may have saved meanwhile.
          const late = await isSafe(item);
          if (late) return late;
          // On a disk where Report.docx and report.docx are one file, the name goes back to how it was too.
          if (item.from && item.from.path !== to.path) await rename(join(real, item.from.path), at);
          await patiently(() => rename(temp, at));
          return undefined;
        } finally {
          await rm(temp, { force: true });
        }
      }),
  );

  // Last, since a folder that can't be written would have kept its files out.
  for (const item of [...folders].reverse())
    if (item.to && process.platform !== "win32" && !done.get(item)?.failed)
      await step(item, async () => {
        await chmod(join(real, item.path), item.to?.mode ?? 0o755);
        return undefined;
      });
  return { applied: items.map((item) => done.get(item) ?? { path: item.path, now: null, failed: "error" }) };
}

/** A virus scanner on Windows holds a file for a moment after it's written, so the last step is tried a few times. */
async function patiently(work: () => Promise<void>): Promise<void> {
  for (let wait = 50; ; wait *= 2)
    try {
      return await work();
    } catch (err) {
      const { code } = err as NodeJS.ErrnoException;
      if (process.platform !== "win32" || wait > 800 || !["EPERM", "EACCES", "EBUSY"].includes(code ?? "")) throw err;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
}
