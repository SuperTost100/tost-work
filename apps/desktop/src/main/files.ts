import { constants } from "node:fs";
import { copyFile, lstat, mkdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { mentionsIn, pointedIn, slashed, wholePath } from "../shared/mention";
import type { Task } from "../shared/model";
import { UserError } from "./userError";

/** The biggest file the interface may load for a preview. */
export const MAX_PREVIEW_BYTES = 25 * 1024 * 1024;

// A parent step is ".." alone or followed by a separator; a name like "..notes.md" is fine. On Windows a path on
// another drive comes back absolute from relative().
export const inside = (folder: string, path: string) => {
  const rel = relative(folder, path);
  return rel !== "" && !/^\.\.(?:[\\/]|$)/.test(rel) && !isAbsolute(rel);
};

/**
 * Whether the interface may read a file for a task. Only files the task made, used or was given count, the sources of
 * its deep research, and those the user's messages point to. One it wasn't given must sit inside the task's folder. The
 * path is resolved through symlinks first, so a link can't point out.
 */
export async function readablePath(task: Task, requested: string, limitSize = true): Promise<string> {
  const listed =
    task.files.some((f) => f.path === requested && f.kind !== "delete") ||
    task.folder?.restored?.back.includes(requested) ||
    task.attachments.includes(requested) ||
    task.research?.sources.some((s) => s.path === requested) ||
    task.messages.some(
      (m) =>
        m.from === "user" && mentionsIn(m.text).some((path) => wholePath(path, task.workdir) === slashed(requested)),
    );
  if (!listed) throw new UserError("error.fileNotInTask");
  const real = await realpath(requested);
  // A chip writes a Windows path with "/".
  const isAttachment = task.attachments.some((path) => slashed(path) === slashed(requested));
  if (!isAttachment && !inside(await realpath(task.workdir), real)) throw new UserError("error.fileOutside");
  const info = await stat(real);
  if (!info.isFile()) throw new UserError("error.notFile");
  // The limit protects the preview's memory; opening or showing a big file in its own app is fine.
  if (limitSize && info.size > MAX_PREVIEW_BYTES) throw new UserError("error.fileTooBig");
  return real;
}

/**
 * Types the system runs, rather than shows, when a file is opened: Windows' programs, scripts and shortcuts (a .js or
 * .vbs runs in Windows Script Host, a .py or .pyz in Python's launcher), a Mac's .command and .tool in Terminal, and
 * Linux's .desktop launchers.
 */
const RUNS = new Set([
  ...["exe", "com", "scr", "pif", "msi", "msp", "cpl", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf"],
  ...["wsh", "hta", "lnk", "url", "reg", "jar", "appref-ms", "py", "pyw", "pyz", "pyzw", "msc", "application"],
  ...["command", "tool", "terminal", "workflow", "app", "pkg", "sh", "desktop", "appimage", "run"],
]);

/**
 * Whether opening a file would run it outside the sandbox the AI worked in: its type is one the system runs, or, on a
 * Mac or Linux, it has no type and is marked as a program, which a Mac opens in Terminal and runs. A document marked
 * as a program, as every file on some USB sticks and network drives is, opens in its own app. Open shows a file that
 * would run in its folder.
 */
export async function runsWhenOpened(path: string): Promise<boolean> {
  const ext = extname(path).slice(1).toLowerCase();
  if (RUNS.has(ext)) return true;
  return !ext && process.platform !== "win32" && ((await stat(path)).mode & 0o111) !== 0;
}

/** The files a task made that still exist, resolved through symlinks, each checked to sit inside the task's folder. */
export async function savablePaths(task: Task): Promise<string[]> {
  const folder = await realpath(task.workdir);
  const made = [...new Set(task.files.filter((f) => f.role === "made" && f.kind !== "delete").map((f) => f.path))];
  const real: string[] = [];
  for (const path of made) {
    // A file removed outside the app has nothing to save; the rest still are.
    const resolved = await realpath(path).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
    if (resolved === null) continue;
    if (!inside(folder, resolved)) throw new UserError("error.fileOutside");
    real.push(resolved);
  }
  return real;
}

/** A file inside the task's folder, resolved through symlinks. Throws for anything outside, so a link can't point out. */
export async function taskFile(task: Task, path: string): Promise<string> {
  const real = await realpath(path);
  if (!inside(await realpath(task.workdir), real)) throw new UserError("error.fileOutside");
  return real;
}

/**
 * What a deletion the user allowed takes away: for a link, the link itself, as `rm` does. taskFile gives the file it
 * points to, which the user never agreed to lose. The link has to be in the task's folder, whatever it points to.
 */
export async function taskEntry(task: Task, path: string): Promise<string> {
  // With a slash at its end, the system reads a link to a folder as the folder.
  // On a Mac or Linux a backslash is a letter like any other, and "a\\" another file than "a".
  const name = path.replace(process.platform === "win32" ? /(?<=[^\\/:])[\\/]+$/ : /(?<=[^/])\/+$/, "");
  if (!(await lstat(name)).isSymbolicLink()) return taskFile(task, name);
  const folder = await realpath(task.workdir);
  const parent = await realpath(dirname(name));
  if (parent !== folder && !inside(folder, parent)) throw new UserError("error.fileOutside");
  return join(parent, basename(name));
}

/**
 * Where to write a file of the task that may no longer exist, such as one the user removed before restoring it. An
 * existing file goes through taskFile; a missing one must sit in a folder inside the task's folder, and a broken link
 * left at its name is refused, since writing through it would land wherever it points.
 */
export async function writablePath(task: Task, path: string): Promise<string> {
  try {
    return await taskFile(task, path);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const link = await lstat(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (link) throw new UserError("error.fileBrokenLink");
  const folder = await realpath(task.workdir);
  const parent = await realpath(dirname(path));
  if (parent !== folder && !inside(folder, parent)) throw new UserError("error.fileOutside");
  return join(parent, basename(path));
}

export const describe = (path: string) => ({ name: basename(path), ext: extname(path).slice(1).toLowerCase() });

// lstat, not access: a dangling link still takes the name, and an exclusive copy onto it would fail.
const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return false;
      throw err;
    },
  );

/** A name that isn't taken in the folder yet: "letter.docx", then "letter (2).docx", "letter (3).docx" and so on. */
export async function freeName(folder: string, name: string): Promise<string> {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let n = 1; n < 1000; n++) {
    const candidate = join(folder, n === 1 ? name : `${stem} (${n})${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
  throw new UserError("error.tooManyFiles", { name });
}

/** The files of these that are still where they were. */
async function filesThere(paths: string[]): Promise<string[]> {
  const there = await Promise.all(
    paths.map((path) =>
      stat(path).then(
        (info) => info.isFile(),
        () => false,
      ),
    ),
  );
  return paths.filter((_, i) => there[i]);
}

/** The files the user gave a task that are still there: attached, or pointed to with "@". */
export const filesGiven = (task: Pick<Task, "attachments" | "messages" | "workdir">): Promise<string[]> =>
  // `resolve` writes both the way this computer does, so one given twice is there once.
  filesThere([
    ...new Set([...task.attachments, ...pointedIn(task.messages, task.workdir)].map((path) => resolve(path))),
  ]);

/** Copies the user's files into a quick edit's folder, so the agent edits copies and the originals stay untouched. */
export async function copyInto(paths: string[], folder: string): Promise<string[]> {
  const copies: string[] = [];
  try {
    for (const path of paths) {
      const info = await stat(path);
      if (!info.isFile()) throw new UserError("error.notAFile", { name: basename(path) });
      const target = await freeName(folder, basename(path));
      await copyFile(path, target, constants.COPYFILE_EXCL);
      copies.push(target);
    }
  } catch (err) {
    // A batch that fails part way leaves nothing behind, so a retry doesn't add numbered copies to the folder.
    await removeCopies(copies);
    throw err;
  }
  return copies;
}

/** The files a quick edit hands to the task that carries on from it: where each went, and how to take the copies back. */
export interface Carried {
  workdir: string;
  moved: [from: string, to: string][];
  undo: () => Promise<void>;
}

/**
 * Copies what a quick edit made and was given into `workdir`, the folder of the task that carries on from it, so
 * nothing that happens to the old folder later reaches the new task. What the task made comes first. A file that's
 * gone, or that leads outside the old folder, stays out.
 */
export async function carryFiles(task: Task, workdir: string): Promise<Carried> {
  const made = task.files.filter((f) => f.role === "made" && f.kind !== "delete").map((f) => f.path);
  const inFolder = await Promise.all(
    [...new Set([...made, ...task.attachments])].map((path) =>
      taskFile(task, path).then(
        () => path,
        (err: unknown) => {
          if (err instanceof UserError || (err as NodeJS.ErrnoException).code === "ENOENT") return null;
          throw err;
        },
      ),
    ),
  );
  const files = await filesThere(inFolder.filter((path) => path !== null));
  const undo = () => rm(workdir, { recursive: true, force: true });
  if (files.length) await mkdir(workdir, { recursive: true });
  try {
    const copies = await copyInto(files, workdir);
    return { workdir, moved: files.map((path, i) => [path, copies[i] as string]), undo };
  } catch (err) {
    await undo();
    throw err;
  }
}

/** A file dropped or pasted into a message: where it is on disk, or the bytes of one with no place, such as a screenshot. */
export type Dropped = { path: string } | { name: string; bytes: Uint8Array };

/**
 * The paths to attach for files dropped or pasted into a message. A file on disk is attached where it is, as one
 * picked in the file dialog is; one without a place is written into `folder` first. A folder isn't taken.
 */
export async function takeDropped(items: Dropped[], folder: string): Promise<string[]> {
  const taken: string[] = [];
  for (const item of items) {
    if ("path" in item) {
      if (!(await stat(item.path)).isFile()) throw new UserError("error.notAFile", { name: basename(item.path) });
      taken.push(item.path);
      continue;
    }
    await mkdir(folder, { recursive: true });
    const target = await freeName(folder, item.name);
    await writeFile(target, item.bytes, { flag: "wx" });
    taken.push(target);
  }
  return taken;
}

/** Removes copies made for a message that was then refused. */
export const removeCopies = (copies: string[]) => Promise.all(copies.map((copy) => rm(copy, { force: true })));

/** What to do when a file with the same name is already in the folder the user picked. */
export type Conflict = "replace" | "keep-both" | "cancel";

/**
 * Copies a task's files into a folder the user picked. A file already there is never overwritten without asking:
 * "replace" moves the old one to the Trash first, "keep-both" saves under a free name, and "cancel" stops.
 * Returns the paths written, including those written before a cancel.
 */
export async function saveCopies(
  sources: string[],
  folder: string,
  ask: (name: string) => Promise<Conflict>,
  trash: (path: string) => Promise<void>,
): Promise<{ saved: string[]; cancelled: boolean }> {
  const saved: string[] = [];
  // The files this save wrote, by device and inode, so a name that's taken by one of them is found however the disk
  // compares names: Report.docx and report.docx are one file on a Mac's or Windows' disk.
  const written = new Set<string>();
  const fileKey = (info: { dev: number; ino: number }) => `${info.dev}:${info.ino}`;
  const destination = await realpath(folder);
  for (const source of sources) {
    let target = join(destination, basename(source));
    // The user picked the folder the file is already in: it's saved, and Replace would trash the only copy.
    if (target === source) {
      saved.push(target);
      continue;
    }
    // Two of the task's files share a name, such as site/index.html and docs/index.html: the second gets a free name
    // rather than a question about the copy saved a moment ago.
    // lstat: a dangling link still takes the name, and the exclusive copy below would fail on it.
    const there = await lstat(target).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
    if (there && written.has(fileKey(there))) target = await freeName(destination, basename(source));
    else if (there) {
      const choice = await ask(basename(source));
      if (choice === "cancel") return { saved, cancelled: true };
      if (choice === "replace") await trash(target);
      else target = await freeName(destination, basename(source));
    }
    await copyFile(source, target, constants.COPYFILE_EXCL);
    written.add(fileKey(await stat(target)));
    saved.push(target);
  }
  return { saved, cancelled: false };
}
