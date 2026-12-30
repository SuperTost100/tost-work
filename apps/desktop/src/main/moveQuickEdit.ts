import { lstat, mkdir, open, readdir, realpath, rm, rmdir, stat } from "node:fs/promises";
import { basename, extname, join, relative, sep } from "node:path";
import type { MovePlan } from "../shared/api";
import { eachMention, mentionsIn, mentionText, placeMentions, slashed, wholePath } from "../shared/mention";
import type { FileStamp, Moving, Project, Task } from "../shared/model";
import { folderThere, pathKey, sameStamp, stampOf } from "./engine/listing";
import type { AppLog } from "./engine/runner";
import { inside } from "./files";
import { folderIn } from "./reset";
import type { Store } from "./store/store";
import { UserError } from "./userError";

const codeOf = (err: unknown) => (err as NodeJS.ErrnoException | null)?.code;

/** The result of `read`, or null when what it reads isn't there. */
const orGone = <T>(read: Promise<T>): Promise<T | null> =>
  read.catch((err: unknown) => {
    if (codeOf(err) === "ENOENT" || codeOf(err) === "ENOTDIR") return null;
    throw err;
  });

/** Files the system or Office leaves in a folder, which are nobody's work: Finder's, Explorer's and Word's lock files. */
const isJunk = (name: string) => /^(\.DS_Store|\._.*|Thumbs\.db|desktop\.ini|~\$.*)$/i.test(name);

/** "quote.docx", then "quote 2.docx", "quote 3.docx". A folder's name has no ending to keep: "site 2.0", "site 2.0 2". */
function numbered(name: string, n: number, folder: boolean): string {
  if (n === 1) return name;
  const ext = folder ? "" : extname(name);
  return `${name.slice(0, name.length - ext.length)} ${n}${ext}`;
}

/**
 * The names in a folder, by `pathKey`: "Quote.docx" beside "quote.docx" is two files on Linux, but one name to the user
 * and to the Mac or Windows PC the folder may be synced to.
 */
const namesIn = async (folder: string) => new Set((await readdir(folder)).map(pathKey));

/** The first of a name's numbered forms that nothing in `folder` has, nor `taken`, which holds names by `pathKey`. */
async function freeIn(folder: string, name: string, isFolder: boolean, taken: Set<string>): Promise<string> {
  for (let n = 1; n < 1000; n++) {
    const candidate = numbered(name, n, isFolder);
    // lstat: a link that leads nowhere still takes the name.
    if (!taken.has(pathKey(candidate)) && !(await orGone(lstat(join(folder, candidate))))) return candidate;
  }
  throw new UserError("error.tooManyFiles", { name });
}

/**
 * Something right inside the quick edit's folder: a file, or a folder with what it holds. It gets one name in the
 * project, so what a folder holds keeps its place in it, and the links between its files keep working.
 */
interface Item {
  name: string;
  folder: boolean;
  /** The folders in it, itself included, and the files, each relative to the quick edit's folder. */
  folders: string[];
  files: string[];
}

/** What a quick edit's folder holds. `root` is its real path, or null when the folder is gone. */
interface Found {
  root: string | null;
  items: Item[];
}

/** Every folder and regular file under `path`. A link isn't followed or listed, so nothing outside is ever copied. */
async function walk(root: string, path: string, into: Pick<Item, "folders" | "files">): Promise<void> {
  into.folders.push(path);
  for (const entry of await readdir(join(root, path), { withFileTypes: true })) {
    if (isJunk(entry.name)) continue;
    const child = join(path, entry.name);
    if (entry.isDirectory()) await walk(root, child, into);
    else if (entry.isFile()) into.files.push(child);
  }
}

/** The paths the task's records name, wherever they lead. */
const pathsOf = (task: Task) =>
  new Set([
    ...task.attachments,
    ...task.messages.flatMap((m) => m.attachments ?? []),
    ...task.files.map((f) => f.path),
    ...(task.kept ?? []).map((k) => k.path),
    ...(task.own ?? []),
    ...(task.unkept ?? []),
    // A file only a chip names, such as one pasted from another message.
    ...task.messages.flatMap((m) =>
      m.from === "user" ? mentionsIn(m.text).map((path) => wholePath(path, task.workdir)) : [],
    ),
  ]);

/**
 * A message with each chip's file where the move put it. One written before the quick edit moved and sent after it
 * still names the file in the temporary folder.
 */
export function chipsSinceMove(task: Pick<Task, "moved">, text: string): string {
  const places = (task.moved?.files ?? []).map(({ from, to }) => [slashed(from), slashed(to)] as const);
  return eachMention(text, (path) => {
    // What moved can be a folder, whose files went with it.
    const place = places.find(([from]) => path === from || path.startsWith(`${from}/`));
    return mentionText(place ? place[1] + path.slice(place[0].length) : path);
  });
}

/**
 * Where a path of the task's is, relative to its folder, or null for one outside it. A link is followed, and the
 * folder counts under both its names: a Mac's temporary folder is itself behind a link.
 */
async function within(task: Task, root: string | null, path: string): Promise<string | null> {
  const real = root && (await orGone(realpath(path)));
  if (root && real) return inside(root, real) ? relative(root, real) : null;
  for (const folder of [task.workdir, root]) if (folder && inside(folder, path)) return relative(folder, path);
  return null;
}

/**
 * What goes along: everything in the folder, whether or not the AI reported it, since the user would never find a file
 * left behind in a temporary folder. A hidden file or folder at the top, such as a program's cache, stays unless the
 * task lists it.
 */
async function look(task: Task): Promise<Found> {
  const root = await orGone(realpath(task.workdir));
  const entries = root && (await orGone(readdir(root, { withFileTypes: true })));
  if (!root || !entries) return { root: null, items: [] };
  const named = new Set<string>();
  for (const path of pathsOf(task)) {
    const at = await within(task, root, path);
    if (at) named.add(at.split(sep)[0] ?? "");
  }
  const items: Item[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const { name } = entry;
    if (isJunk(name) || (name.startsWith(".") && !named.has(name))) continue;
    if (entry.isFile()) items.push({ name, folder: false, folders: [], files: [name] });
    else if (entry.isDirectory()) {
      const item: Item = { name, folder: true, folders: [], files: [] };
      await walk(root, name, item);
      if (item.files.length) items.push(item);
    }
  }
  return { root, items };
}

/** How much of a file is read at a time. */
const CHUNK = 1024 * 1024;

/**
 * Copies a file to a name nothing has yet, and gives how the original looked. The copy is on the disk, not only on its
 * way there, when this resolves, because the original goes afterwards. It's written from start to end, so what a
 * crash leaves is the start of the original, which `isPartOf` recognises. The system's own copy gives no such promise.
 */
export async function copyNew(from: string, to: string): Promise<FileStamp> {
  const source = await open(from, "r");
  try {
    const info = await source.stat();
    const target = await open(to, "wx", info.mode & 0o777);
    try {
      const buffer = Buffer.allocUnsafe(CHUNK);
      for (;;) {
        const { bytesRead } = await source.read(buffer, 0, CHUNK, null);
        if (!bytesRead) break;
        await target.writeFile(buffer.subarray(0, bytesRead));
      }
      await target.sync();
    } finally {
      await target.close();
    }
    return { mtimeMs: info.mtimeMs, size: info.size };
  } finally {
    await source.close();
  }
}

/** Whether `path` holds the start of `whole`, or all of it: a copy of it that a crash or a full disk cut short. */
async function isPartOf(path: string, whole: string): Promise<boolean> {
  const part = await open(path, "r");
  try {
    const source = await open(whole, "r");
    try {
      const [a, b] = [Buffer.allocUnsafe(CHUNK), Buffer.allocUnsafe(CHUNK)];
      for (let at = 0; ; ) {
        const { bytesRead } = await part.read(a, 0, CHUNK, at);
        if (!bytesRead) return true;
        let had = 0;
        while (had < bytesRead) {
          const more = await source.read(b, had, bytesRead - had, at + had);
          if (!more.bytesRead) return false;
          had += more.bytesRead;
        }
        if (!a.subarray(0, bytesRead).equals(b.subarray(0, bytesRead))) return false;
        at += bytesRead;
      }
    } finally {
      await source.close();
    }
  } finally {
    await part.close();
  }
}

/** What this run of the app knows of the files it copied, by their new place. */
interface Made {
  copies: Map<string, FileStamp>;
  taken: Set<string>;
}

const nothingMade = (): Made => ({ copies: new Map(), taken: new Set() });

/**
 * Takes back what a move that didn't get to its end put in the project's folder. A file goes only when it's a regular
 * file holding what the quick edit's own file starts with, and that one is still there: anything else is somebody
 * else's, or the only copy left. A folder goes only when it's empty. Throws when the project's folder can't be read.
 * `copies` are the files this very run of the app copied, with how each looked then: one that still looks so goes even
 * when the quick edit's own was saved since. `taken` are the names something else had by the time of their copy. After
 * a crash there are none of either.
 */
async function takeBack(moving: Moving, { copies, taken }: Made): Promise<void> {
  if (!(await folderThere(moving.folder))) throw new UserError("error.folderGone", { folder: moving.folder });
  for (const { from, to } of moving.files) {
    if (taken.has(to)) continue;
    const there = await orGone(lstat(to));
    if (!there?.isFile() || !(await orGone(stat(from)))) continue;
    const copied = copies.get(to);
    if (copied && sameStamp(copied, { mtimeMs: there.mtimeMs, size: there.size })) await rm(to);
    else if (await isPartOf(to, from)) await rm(to);
  }
  for (const folder of [...moving.folders].reverse())
    await rmdir(folder).catch((err: unknown) => {
      // Not there, because the move didn't get to it, or holding a file that isn't the move's.
      if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(codeOf(err) ?? "")) throw err;
    });
}

/** Why the files couldn't go into the project's folder, in the user's words. */
function whyNot(err: unknown, folder: string): unknown {
  if (err instanceof UserError) return err;
  const code = codeOf(err) ?? "";
  if (code === "ENOSPC" || code === "EDQUOT") return new UserError("error.moveFull", { folder });
  if (["EACCES", "EPERM", "EROFS"].includes(code)) return new UserError("error.moveReadOnly", { folder });
  return new UserError("error.moveFailed", { folder, error: err instanceof Error ? err.message : String(err) });
}

/** A quick edit's files copied into a project, before the task's records say so. */
export interface Copied {
  /** Where a path of the task's is now. Null for a file that's gone, and the path itself for one that didn't move. */
  now(path: string): string | null;
  /** The task as one of the project's, with every path at its new place. Pure: saving it is what makes the move. */
  apply(latest: Task): Task;
  /** Takes the copies back, when the task couldn't be saved. */
  undo(): Promise<void>;
  /** Removes the files that moved from the temporary folder, and the folder. Never throws: the move is already done. */
  clean(): Promise<void>;
}

/**
 * Moves a quick edit's files into a project's folder (#156). The task's runner decides when it may, and saves the task.
 *
 * The move is all or nothing. The files are copied under names nothing in the project has, then one save of the task
 * makes it the project's, and only then the temporary folder goes. Before each copy, the task's `moving` says what's
 * about to be made, so a move that fails, or that a crash cuts short, takes back exactly that and nothing else.
 */
export class QuickEditMoves {
  /** The clean-up after a crash, which a new move waits for. */
  private recovered: Promise<void> = Promise.resolve();

  constructor(
    private store: Pick<Store, "getTask" | "saveTask" | "listMovingTasks">,
    /** The folder quick edits' temporary folders are in. Nothing outside it is ever removed. */
    private quick: string,
    private log: AppLog,
    private copyFile: typeof copyNew = copyNew,
  ) {}

  /** What a move would do, for the card that asks first. Nothing is written. */
  async plan(task: Task, project: Project): Promise<MovePlan> {
    await this.mustBeThere(project);
    const { root, items } = await look(task);
    const at = async (paths: Iterable<string>) => {
      const found = new Set<string>();
      for (const path of paths) found.add((await within(task, root, path)) ?? "");
      return found;
    };
    const changed = await at(task.files.filter((f) => f.role === "made" && f.kind !== "delete").map((f) => f.path));
    const sent = await at(task.attachments);
    const taken = await namesIn(project.folder);
    const files: MovePlan["files"] = [];
    for (const { name, folder } of items) {
      const as = await freeIn(project.folder, name, folder, taken);
      taken.add(pathKey(as));
      files.push({ name, as, folder, by: !sent.has(name) ? "made" : changed.has(name) ? "edited" : "sent" });
    }
    const going = new Set(items.flatMap((item) => [...item.folders, ...item.files]));
    return {
      files,
      gone: [...new Set([...changed, ...sent])]
        .filter((path) => path && !going.has(path))
        .map((path) => basename(path)),
      originals: [...new Set(task.attachments.map((path) => basename(path)))],
    };
  }

  /** Copies the files into the project's folder. When any of it fails, what was copied goes and the task stays as it was. */
  async copy(task: Task, project: Project): Promise<Copied> {
    await this.recovered;
    await this.mustBeThere(project);
    // Clearing the quick edit's folder later, as a reset does, would take the project with it.
    const [here, there] = await Promise.all([orGone(realpath(task.workdir)), realpath(project.folder)]);
    if (here && (pathKey(here) === pathKey(there) || inside(here, there)))
      throw new UserError("error.moveIntoItself", { folder: project.folder });
    // An earlier move whose copies couldn't be taken back then. If they still can't, such as on a disk that's gone for
    // good, this one goes ahead without them.
    if (task.moving) await this.undo(task.id).catch((err: unknown) => this.leftBehind(task.id, err));
    const moving: Moving = { folder: project.folder, files: [], folders: [] };
    const made = nothingMade();
    try {
      return await this.copyAll(task, project, moving, made);
    } catch (err) {
      this.log("error", `Task ${task.id}: couldn't move its files into a project`, err);
      if (this.store.getTask(task.id)?.moving)
        await this.undo(task.id, made).catch((undoErr: unknown) => this.leftBehind(task.id, undoErr));
      throw whyNot(err, project.folder);
    }
  }

  /** Takes back what moves cut short by a crash left in projects' folders. Call it once, as the app starts. */
  recover(): Promise<void> {
    this.recovered = (async () => {
      for (const { id } of this.store.listMovingTasks())
        await this.undo(id).catch((err: unknown) => this.leftBehind(id, err));
    })();
    return this.recovered;
  }

  /** The task keeps its `moving`, so the next start of the app tries again. */
  private leftBehind(taskId: string, err: unknown): void {
    this.log("warn", `Task ${taskId}: couldn't take back the files of a move that failed`, err);
  }

  private async mustBeThere(project: Project): Promise<void> {
    if (!(await folderThere(project.folder))) throw new UserError("error.moveNoFolder", { folder: project.folder });
  }

  private async undo(taskId: string, made = nothingMade()): Promise<void> {
    const moving = this.store.getTask(taskId)?.moving;
    if (!moving) return;
    await takeBack(moving, made);
    // Read again: the task may have been renamed meanwhile.
    const task = this.store.getTask(taskId);
    if (!task) return;
    const { moving: _done, ...rest } = task;
    this.store.saveTask(rest);
  }

  private async copyAll(task: Task, project: Project, moving: Moving, made: Made): Promise<Copied> {
    const { folder } = project;
    const { root, items } = await look(task);
    const taken = await namesIn(folder);
    /** Each file and folder that moved, by where it was in the temporary folder. */
    const placed = new Map<string, string>();
    /** How each file looked when it was copied, by its old path. */
    const were = new Map<string, FileStamp>();
    const moved: { from: string; to: string }[] = [];
    const copyOne = async (path: string, to: string) => {
      const was = await this.copyFile(join(root ?? "", path), to).catch((err: unknown) => {
        if (codeOf(err) === "EEXIST") made.taken.add(to);
        throw err;
      });
      were.set(path, was);
      const is = await stampOf(to);
      if (is) made.copies.set(to, is);
    };
    const announce = (item: Item, name: string) => {
      const to = (path: string) => join(folder, name, relative(item.name, path));
      const latest = this.store.getTask(task.id);
      if (!latest) throw new UserError("error.noTask");
      const next: Moving = {
        folder,
        files: [...moving.files, ...item.files.map((path) => ({ from: join(root ?? "", path), to: to(path) }))],
        folders: [...moving.folders, ...item.folders.map(to)],
      };
      this.store.saveTask({ ...latest, moving: next });
      return { next, to };
    };
    for (const item of items) {
      for (;;) {
        const name = await freeIn(folder, item.name, item.folder, taken);
        taken.add(pathKey(name));
        const { next, to } = announce(item, name);
        const [top = "", ...others] = item.folder ? item.folders : item.files;
        try {
          if (item.folder) await mkdir(to(top));
          else await copyOne(top, to(top));
        } catch (err) {
          // Someone took the name since it was looked up: the next free number, and what's there isn't touched.
          if (codeOf(err) === "EEXIST") continue;
          throw err;
        }
        Object.assign(moving, next);
        if (item.folder) {
          for (const path of others) await mkdir(to(path));
          for (const path of item.files) await copyOne(path, to(path));
        }
        for (const path of [...item.folders, ...item.files]) placed.set(path, to(path));
        moved.push({ from: join(task.workdir, item.name), to: join(folder, name) });
        break;
      }
    }
    // A file saved in its own app while it was being copied: the copy may hold half of each version.
    for (const [path, was] of were)
      if (!sameStamp(was, (await stampOf(join(root ?? "", path))) ?? undefined))
        throw new UserError("error.moveChanged", { name: basename(path) });

    const places = new Map<string, string | null>();
    const kept = new Set((task.kept ?? []).map((k) => k.path));
    for (const path of pathsOf(task)) {
      const at = await within(task, root, path);
      if (at === null) {
        // A link in the folder that leads out of it isn't the task's file, and didn't move.
        if (inside(task.workdir, path)) places.set(path, null);
        continue;
      }
      let to = placed.get(at) ?? null;
      if (!to && kept.has(path)) {
        // Gone, with an earlier version kept: restoring it puts it in the project, under a name nothing has now.
        const name = await freeIn(folder, basename(path), false, taken);
        taken.add(pathKey(name));
        to = join(folder, name);
      }
      places.set(path, to);
    }
    return {
      now: (path) => places.get(path) ?? (places.has(path) ? null : path),
      apply: (latest) => movedTask(latest, project, places, moved),
      undo: () => this.undo(task.id, made).catch((err: unknown) => this.leftBehind(task.id, err)),
      clean: async () => {
        // Never throws: a file the user has open, or one that changed since, stays where it is, and so does its folder.
        await this.clean(task, root, were).catch((err: unknown) =>
          this.log("warn", `Task ${task.id}: couldn't remove its temporary folder after the move`, err),
        );
      },
    };
  }

  private async clean(task: Task, root: string | null, were: Map<string, FileStamp>): Promise<void> {
    if (!root || folderIn(this.quick, task.workdir) !== task.workdir) return;
    // A link in the folder's place leads somewhere else, whose files aren't the app's to remove.
    if (root !== join(await realpath(this.quick), basename(task.workdir))) return;
    for (const [path, was] of were) {
      const now = await stampOf(join(root, path));
      if (now && sameStamp(was, now)) await rm(join(root, path));
    }
    if (await onlyJunk(root)) await rm(root, { recursive: true });
    else this.log("info", `Task ${task.id}: its temporary folder still holds files, so it stays`);
  }
}

/** Whether a folder and the ones in it hold nothing but what `isJunk` names. */
async function onlyJunk(folder: string): Promise<boolean> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!(await onlyJunk(join(folder, entry.name)))) return false;
    } else if (!isJunk(entry.name)) return false;
  }
  return true;
}

/** The task as one of the project's, with each path its records name at its new place. */
function movedTask(
  task: Task,
  project: Project,
  places: Map<string, string | null>,
  moved: { from: string; to: string }[],
): Task {
  // The files it made are the user's from here on, like the rest of the project's: the AI asks before changing them.
  const { moving: _done, unkept, own: _own, ownSeen: _seen, pdfs: _pdfs, sandboxRun, ...rest } = task;
  const to = (path: string) => (places.has(path) ? (places.get(path) ?? null) : path);
  const still = (paths: string[]) => paths.flatMap((path) => to(path) ?? []);
  // A chip of the user's keeps naming its file: from the project's folder now, or where it was when it stayed there.
  const chips = [...places].flatMap(([from, now]): [string, string][] => (now ? [[from, now]] : []));
  const pointed = (words: string) =>
    placeMentions(
      eachMention(words, (path) => mentionText(wholePath(path, task.workdir))),
      project.folder,
      chips,
    );
  // Two paths of one file, one of them through a link, are one file now: the later line stays.
  const files = new Map<string, Task["files"][number]>();
  for (const file of task.files) {
    const path = to(file.path);
    if (!path) continue;
    files.delete(path);
    files.set(path, { ...file, path });
  }
  const left = unkept && still(unkept);
  // What a run the sandbox stopped was to be told names the files attached to it, at their old place.
  const renamed = [...places].filter(([from, now]) => now && now !== from).sort(([a], [b]) => b.length - a.length);
  const followUp = renamed.reduce<string | null>(
    (words, [from, now]) => words?.replaceAll(from, () => now ?? from) ?? null,
    sandboxRun?.followUp ? pointed(sandboxRun.followUp) : null,
  );
  return {
    ...rest,
    projectId: project.id,
    brief: pointed(task.brief),
    workdir: project.folder,
    attachments: still(task.attachments),
    files: [...files.values()],
    messages: task.messages.map((m) => ({
      ...m,
      ...(m.from === "user" ? { text: pointed(m.text) } : {}),
      ...(m.attachments ? { attachments: m.attachments.map((path) => to(path) ?? path) } : {}),
    })),
    ...(task.kept ? { kept: task.kept.map((k) => ({ ...k, path: to(k.path) ?? k.path })) } : {}),
    ...(left?.length ? { unkept: left } : {}),
    ...(sandboxRun ? { sandboxRun: { followUp } } : {}),
    moved: { from: task.workdir, files: moved, ...(task.sessionId ? { sessionId: task.sessionId } : {}) },
  };
}
