import { randomUUID } from "node:crypto";
import { access, link, lstat, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import type { FolderFailure, FolderPlan, FolderRestored, FolderStay, KeptCopy, Task } from "../../shared/model";
import { GB } from "../../shared/sizeText";
import { inside } from "../files";
import { UserError } from "../userError";
import { FOLDER_ANSWER_MS, pathKey, startHelper } from "./listing";
import type { AppLog } from "./runner";
import type { Difference, Entry, Item, SnapshotAnswer, SnapshotQuestion } from "./snapshotHelper";

/** snapshotHelper.ts, which the build puts next to the main process's file as .js. The tests run the .ts. */
const HELPER = join(import.meta.dirname, `snapshotHelper${extname(import.meta.filename)}`);

/** A folder larger than this isn't copied before each message (#31). */
export const FOLDER_MAX = 2 * GB;
/** Nor is one with more files and folders than this. */
const ENTRIES_MAX = 200_000;
/** What a copy leaves free on the disk. */
const ROOM = GB;

/** How long the folder has to answer before the card or a restore gives up on it. */
const LOOK_MS = 60_000;
const WRITE_MS = 10 * 60_000;

/**
 * A disk's times can be this far from the moment a change was made: exFAT keeps them to two seconds.
 * shortcut: a network drive whose clock is off by more has its commands' changes left alone, never undone. Measure the
 * difference when the folder is copied if that turns out to be common.
 */
const SLACK = 2000;

/** The most files that get an earlier version of their own from the folder's copy. A run can change thousands. */
const OWN_VERSIONS_MAX = 200;

/** What is known about who changed the folder during one run of a task. Every time is in milliseconds. */
export interface Work {
  /** The task's folder. */
  folder: string;
  from: number;
  /** When the run ended. Missing while it works. */
  to?: number;
  /** When the agent ran commands, which can change files they don't name. Null while one runs. */
  windows: [from: number, to: number | null][];
  /** The files the agent named as its own work, or the user let it replace or delete, each with when. */
  named: Map<string, number>;
  /**
   * Set when the app closed during the run: the last moment it knew of, and whether a command was running then. What
   * changed after it can be the agent's, which works on for a moment, or the user's.
   */
  cut?: { at: number; busy: boolean };
  /** How far the disk's times can be off, when it isn't SLACK. */
  slack?: number;
}

export const newWork = (folder: string, from = Date.now()): Work => ({ folder, from, windows: [], named: new Map() });

/** Notes who changes the folder while a run works, for `settle` at its end. */
export class Watch {
  readonly work: Work;
  private commands = 0;
  private waiting = false;

  constructor(
    folder: string,
    private now: () => number = Date.now,
  ) {
    this.work = newWork(folder, now());
  }

  command(on: boolean, at: number): void {
    this.commands = Math.max(0, this.commands + (on ? 1 : -1));
    if (this.waiting) return;
    if (on && this.commands === 1) this.open(at);
    else if (!this.commands) this.close(at);
  }

  /** A card waits for the user, and so does the command that asked: what changes meanwhile is theirs. */
  pause(): void {
    this.waiting = true;
    this.close(this.now());
  }

  carryOn(): void {
    if (!this.waiting) return;
    this.waiting = false;
    if (this.commands) this.open(this.now());
  }

  name(path: string): void {
    this.work.named.set(path, this.now());
  }

  end(): void {
    this.close(this.now());
    this.work.to = this.now();
  }

  private open(at: number): void {
    this.work.windows.push([at, null]);
  }

  private close(at: number): void {
    const last = this.work.windows.at(-1);
    if (last && last[1] === null) last[1] = at;
  }
}

/** What `changes.json` in a snapshot holds: how the folder differs from the snapshot because of the agent. */
interface Changes {
  /** What the agent changed: how each path was before, and how the agent left it. */
  ours: Difference[];
  /** What may be the agent's but can't be undone safely. Named on the card. */
  others: { path: string; why: FolderStay["why"]; at?: number }[];
  /** Paths the user changed between two runs of one message, when they couldn't be copied again: never touched. */
  theirs: string[];
}

/** What `undo.json` in a snapshot holds while the folder is restored: each path as the agent left it, and as it is now. */
export interface Undo {
  at: string;
  items: { path: string; before: Entry | null; wanted: Entry | null; after: Entry | null; shown: boolean }[];
}

const NO_CHANGES: Changes = { ours: [], others: [], theirs: [] };

/** The answer the question asks for, or a throw. */
type AnswerTo<K extends string> = Extract<SnapshotAnswer, Record<K, unknown>>;

export interface SnapshotDeps {
  /** `<kept>/`, the folder of the earlier versions. */
  kept: string;
  /** The app's own data, never copied even when it's inside a task's folder. */
  data: string;
  trash: (path: string) => Promise<void>;
  log: AppLog;
  /** Smaller in the tests. */
  max?: number;
  room?: number;
  slack?: number;
  now?: () => number;
}

/** Whether two folders are the same, or one is inside the other. */
export const overlap = (a: string, b: string) => {
  const [x, y] = [pathKey(a), pathKey(b)];
  return x === y || inside(x, y) || inside(y, x);
};

const slackOf = (work: Work) => work.slack ?? SLACK;

const inWindow = (work: Work, at: number) =>
  work.windows.some(([from, to]) => at >= from - slackOf(work) && (to === null || at <= to + slackOf(work)));

/** Whether an entry still looks as it did. A folder's times change with what's in it, so they don't count. */
export function alike(a: Entry | null, b: Entry | null): boolean {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind || a.path !== b.path) return false;
  if (a.kind === "link") return a.target === b.target;
  return a.mode === b.mode && (a.kind === "dir" || (a.size === b.size && a.mtimeMs === b.mtimeMs));
}

/** Whether an undo has nothing to do: a file the restore wrote has a later change time, even with the same size. */
const untouched = (now: Entry | null, before: Entry | null) =>
  alike(now, before) && (now?.kind !== "file" || now.ctimeMs === before?.ctimeMs);

type Claim = "named" | "later" | "command" | "unclear" | null;

/**
 * What says that a path's change is this run's: the agent named it, a command ran when it changed, or neither. A file
 * the agent named and someone changed again afterwards is "later". `at` is when it changed. A path that's gone left no
 * time of its own, only the last change of the folder it was in: it went before that, so it can't be the work of
 * commands that all started later.
 * shortcut: what the user does by hand while a command of the agent's runs counts as the agent's: a file they save at
 * that moment, or one they delete when a command ran before the folder it was in changed last. The disk doesn't say who
 * wrote a file. The card lists it before anything happens, and Undo brings their version back. List the folder around
 * each command if that turns out to bother people.
 */
function claim(work: Work, path: string, at: number, gone: boolean): Claim {
  const named = work.named.get(path);
  const byCommand = gone ? work.windows.some(([from]) => at >= from - slackOf(work)) : inWindow(work, at);
  if (named !== undefined) return gone || at <= named + slackOf(work) || byCommand ? "named" : "later";
  if (byCommand) return "command";
  if (gone || !work.cut || at <= work.cut.at) return null;
  // A command that was running when the app closed can have worked on for as long as it liked.
  return work.cut.busy || at <= work.cut.at + 60_000 ? "unclear" : null;
}

/**
 * Whether a file that changed after `since` is another run's work: one of `rivals` named it since then, or the user let
 * it replace the file, or it changed while only a rival's command ran. The rival has the file's earlier version. When both
 * ran one, or when the file is gone, nothing on the disk says whose the change is. Then it's the rival's if the rival's
 * command had last changed the file when this run began, at `was`: the file is one it's working on, such as a program's
 * temporary one.
 */
export async function byRival(work: Work, rivals: Work[], path: string, since: number, was?: number): Promise<boolean> {
  if (!rivals.length) return false;
  const key = pathKey(path);
  if (rivals.some((r) => [...r.named].some(([named, at]) => at >= since && pathKey(named) === key))) return true;
  const now = await lstat(path).catch(() => null);
  const ran = rivals.filter((r) =>
    now ? inWindow(r, now.ctimeMs) : r.windows.some(([, to]) => to === null || to + slackOf(r) >= since),
  );
  if (now && !inWindow(work, now.ctimeMs)) return ran.length > 0;
  return was !== undefined && ran.some((r) => inWindow(r, was));
}

/**
 * Whether a file no run has named is the work of one of this run's commands: it last changed while one ran, and while
 * none of `rivals` ran one. A file the user saved at another moment isn't. The answer is for the runs as they are now,
 * so ask again for a later look.
 */
export function byCommand(work: Work, rivals: Work[]): (path: string, changedAt: number) => boolean {
  const named = new Set([work, ...rivals].flatMap((w) => [...w.named.keys()].map(pathKey)));
  return (path, changedAt) =>
    !named.has(pathKey(path)) && inWindow(work, changedAt) && !rivals.some((r) => inWindow(r, changedAt));
}

/**
 * Sorts out whose each difference is, from what is known of this run and of the other tasks' runs at the same time in
 * the same folder. Only what is the agent's beyond a doubt can be undone. What another task, or the user, changed on
 * their own isn't in the answer at all: the restore has nothing to do with it.
 */
export function whose(
  differences: Difference[],
  before: Changes,
  work: Work,
  rivals: Work[],
  key: (path: string) => string,
): Changes {
  const had = new Map(before.ours.map((c) => [key(c.path), c]));
  const theirs = new Set(before.theirs.map(key));
  const ours: Difference[] = [];
  const others = before.others.filter((o) => differences.some((d) => key(d.path) === key(o.path)));
  const leave = (path: string, why: FolderStay["why"], at?: number) => {
    if (!others.some((o) => key(o.path) === key(path))) others.push({ path, why, ...(at ? { at } : {}) });
  };
  const newFolders: Difference[] = [];
  for (const d of differences) {
    const k = key(d.path);
    const earlier = had.get(k);
    if (earlier && alike(earlier.now, d.now)) {
      ours.push({ path: d.path, was: d.was, now: d.now });
      continue;
    }
    if (!d.was && d.now?.kind === "dir") {
      newFolders.push(d);
      continue;
    }
    const at = d.now ? d.now.ctimeMs : (d.goneBy ?? 0);
    const mine = claim(work, k, at, !d.now);
    if (!mine) {
      // Changed again by someone else since: it stays, and the card says so, from how the agent had left it.
      if (earlier) ours.push(earlier);
      continue;
    }
    const rival = rivals
      .map((r) => claim(r, k, at, !d.now))
      .reduce<Claim>((most, c) => (c === "named" || c === "later" ? "named" : (most ?? c)), null);
    if (rival === "named") leave(d.path, "other", d.now?.mtimeMs);
    else if (rival && mine === "command") leave(d.path, "maybe");
    else if (mine === "unclear") leave(d.path, "unclear");
    else if (theirs.has(k)) leave(d.path, "nocopy");
    else if (mine === "later") leave(d.path, "you", d.now?.mtimeMs);
    else ours.push({ path: d.path, was: d.was, now: d.now });
  }
  // A new folder is the agent's when everything in it is, or when it's empty and a command made it. The deepest come
  // first, so a folder that holds only the agent's folders is the agent's too.
  const mine = new Set(ours.map((c) => key(c.path)));
  const full = new Set<string>();
  const shared = new Set<string>();
  const note = (path: string, holders: Set<string>) => {
    for (let up = dirname(path); up !== "." && !holders.has(key(up)); up = dirname(up)) holders.add(key(up));
  };
  const folders = new Set(newFolders);
  for (const d of differences) {
    if (!d.now) continue;
    note(d.path, full);
    if (!folders.has(d) && !mine.has(key(d.path))) note(d.path, shared);
  }
  for (const d of newFolders.sort((a, b) => b.path.length - a.path.length)) {
    const k = key(d.path);
    const made = full.has(k)
      ? !shared.has(k)
      : claim(work, k, d.now?.ctimeMs ?? 0, false) !== null &&
        rivals.every((r) => claim(r, k, d.now?.ctimeMs ?? 0, false) === null);
    if (made) ours.push({ path: d.path, was: null, now: d.now });
    else note(d.path, shared);
  }
  return { ours, others, theirs: before.theirs };
}

/** A file of the user's that a run changed or deleted, with the copy of it that becomes its earlier version. */
export interface Recovered {
  path: string;
  kind: "update" | "delete";
  copy: KeptCopy;
}

/**
 * The copies of a task's folder from before the user's last message, and what is done with them. A task has one at a
 * time, in `<kept>/<task id>/folder-<ms>-<8 hex>/`. The runner decides when each thing may happen: nothing here
 * checks whether the task is working.
 */
export class Snapshots {
  constructor(private deps: SnapshotDeps) {}

  private home = (task: Pick<Task, "id">) => join(this.deps.kept, task.id);
  private dirOf(task: Task): string {
    const name = task.folder?.dir;
    // The name comes from the saved task: only one the app makes is ever joined to a path.
    if (!name || !SNAPSHOT.test(name)) throw new UserError("error.folderNoCopy");
    return join(this.home(task), name);
  }

  /** Where a task's snapshot is, for another task in the same folder to share its copies. */
  place = (task: Task): string | null => (task.folder?.dir && !task.folder.removed ? this.dirOf(task) : null);

  /**
   * Copies the task's folder. `carry` keeps the snapshot the task has as the starting point: what the agent changed
   * since stays as it was before, and only what the user changed is copied again, for a run that carries on with the
   * same message.
   */
  async take(
    task: Task,
    { carry, others = [], signal }: { carry: boolean; others?: string[]; signal: AbortSignal },
  ): Promise<{ dir?: string; off?: "large" | "room" | "failed"; size?: number }> {
    const home = this.home(task);
    const name = `folder-${this.now()}-${randomUUID().slice(0, 8)}`;
    const to = join(home, name);
    const old = carry && task.folder?.dir ? this.dirOf(task) : null;
    let had = NO_CHANGES;
    let kept: string[] = [];
    let differences: Difference[] | null = null;
    /**
     * The earlier copy still tells what the agent did before. What the user changed since isn't in it, so those files
     * are left alone from now on, whatever the agent does to them.
     */
    const keepOld = async (dir: string, changed: Difference[]) => {
      const going = new Set(kept);
      const theirs = [...had.theirs, ...changed.map((d) => d.path).filter((path) => !going.has(path))];
      await this.write(dir, "changes.json", { ...had, theirs });
      await this.only(home, basename(dir));
      return { dir: basename(dir) };
    };
    try {
      if (old) {
        had = await this.changes(old);
        const answer = await this.diff(task, old, signal);
        differences = answer.diff;
        const key = keyFor(answer.fold);
        const ours = new Map(had.ours.map((c) => [key(c.path), c]));
        kept = differences
          .filter((d) => {
            const c = ours.get(key(d.path));
            return c && alike(c.now, d.now);
          })
          .map((d) => d.path);
      }
      const reuse = [...(old ? [old] : []), ...others];
      const answer = await this.ask(
        {
          take: {
            folder: task.workdir,
            to,
            reuse,
            carry: kept,
            max: ENTRIES_MAX,
            limit: this.deps.max ?? FOLDER_MAX,
            room: this.deps.room ?? ROOM,
            tick: this.deps.slack ?? SLACK,
            skip: this.deps.data,
          },
        },
        signal,
      );
      if ("taken" in answer) {
        if (old) {
          const going = new Set(kept);
          const next = {
            ours: had.ours.filter((c) => going.has(c.path)),
            others: [],
            theirs: [],
          };
          await this.write(to, "changes.json", next);
        }
        await this.only(home, name);
        return { dir: name };
      }
      if (old && differences) return await keepOld(old, differences);
      await this.only(home, null);
      if ("noRoom" in answer) return { off: "room" };
      return { off: "large", ...("tooLarge" in answer ? { size: answer.tooLarge } : {}) };
    } catch (err) {
      const tidy = (left: unknown) => this.deps.log("warn", `Task ${task.id}: part of a copy stays`, left);
      await rm(to, { recursive: true, force: true }).catch(tidy);
      if (signal.aborted) throw err;
      this.deps.log("warn", `Task ${task.id}: its folder couldn't be copied`, err);
      if (old && differences) {
        const still = await keepOld(old, differences).catch(tidy);
        if (still) return still;
      }
      // Without knowing what the user changed since, the earlier copy can't be told from their work any more.
      await this.only(home, null).catch(tidy);
      const { code } = err as NodeJS.ErrnoException;
      return { off: code === "ENOSPC" || code === "EDQUOT" ? "room" : "failed" };
    }
  }

  /** Removes the task's snapshots but this one. Its other earlier versions stay. */
  private async only(home: string, name: string | null): Promise<void> {
    const names = await readdir(home).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return [];
      throw err;
    });
    for (const one of names)
      if (SNAPSHOT.test(one) && one !== name) await rm(join(home, one), { recursive: true, force: true });
  }

  /** Whether the task's snapshot is no longer on disk. */
  async missing(task: Task): Promise<boolean> {
    return access(join(this.dirOf(task), "manifest.json")).then(
      () => false,
      (err: NodeJS.ErrnoException) => err.code === "ENOENT" || err.code === "ENOTDIR",
    );
  }

  /** Removes the task's snapshot, for a message whose run never started. */
  forget = (task: Task) => this.only(this.home(task), null);

  /**
   * Notes what the run changed, once it ended. Gives how many paths the agent changed, and the user's files among them
   * that the app kept no version of, each with one now, so it can be restored on its own too.
   */
  async settle(
    task: Task,
    work: Work,
    rivals: Work[],
    signal?: AbortSignal,
  ): Promise<{ changed: number; recovered: Recovered[] }> {
    const dir = this.dirOf(task);
    const { diff, fold, real } = await this.diff(task, dir, signal, FOLDER_ANSWER_MS);
    const key = keyFor(fold);
    // Only what happened since this run's copy: what another task did before is in the copy.
    const slack = this.deps.slack ?? SLACK;
    const known = (w: Work): Work => ({
      ...w,
      slack,
      named: new Map(
        [...w.named].flatMap(([path, at]) => {
          const rel = this.within(task, real, path);
          return rel === null || at < work.from - slack ? [] : [[key(rel), at] as const];
        }),
      ),
      windows: w.windows.filter(([, to]) => to === null || to >= work.from - slack),
    });
    const mine = known(work);
    // Only its change time differs, so its content is compared, and only when a command could have changed it.
    const touched = diff.filter((d) => d.touched && d.now && inWindow(mine, d.now.ctimeMs));
    const same = await this.same(
      task,
      dir,
      touched.flatMap((d) => (d.was?.blob ? [[d.path, d.was.blob]] : [])),
      signal,
    );
    const differences = diff.filter((d) => !d.touched || same.get(d.path) === false);
    const changes = whose(differences, await this.changes(dir), mine, rivals.map(known), key);
    await this.write(dir, "changes.json", changes);
    const recovered: Recovered[] = [];
    // A version the app kept since this message is the better one: it's from just before the change.
    const since = Date.parse(task.folder?.at ?? "");
    const has = new Set([
      ...(task.own ?? []),
      ...(task.kept ?? []).filter((k) => !k.removed && Date.parse(k.at) >= since).map((k) => k.path),
    ]);
    for (const { path, was, now } of changes.ours) {
      if (recovered.length >= OWN_VERSIONS_MAX) break;
      const full = join(task.workdir, path);
      if (was?.kind !== "file" || !was.blob || (now && now.kind !== "file") || has.has(full)) continue;
      const at = this.now();
      const copy = join(this.home(task), `${at}-${randomUUID().slice(0, 8)}-${basename(path)}`);
      // The same bytes on disk under a second name, so it takes no space of its own.
      const linked = await link(join(dir, "files", was.blob), copy).then(
        () => true,
        () => false,
      );
      if (linked)
        recovered.push({
          path: full,
          kind: now ? "update" : "delete",
          copy: { path: full, copy, at: new Date(at).toISOString(), reason: "overwrite" },
        });
    }
    return { changed: changes.ours.length + changes.others.length, recovered };
  }

  /** Writes what is known of a run while it works, so a crash doesn't lose it. */
  async note(task: Task, work: Work): Promise<void> {
    const at = this.now();
    const cut = { at, busy: work.windows.some(([, to]) => to === null) };
    const windows = work.windows.map(([from, to]) => [from, to ?? at]);
    await this.write(this.dirOf(task), "work.json", { ...work, windows, named: [...work.named], cut });
  }

  /** What was known of a run the app closed during. */
  async noted(task: Task): Promise<Work> {
    const work = await this.read<Omit<Work, "named"> & { named: [string, number][] }>(this.dirOf(task), "work.json");
    return work ? { ...work, named: new Map(work.named) } : newWork(task.workdir, 0);
  }

  /** What a restore would do now, for its card. `elsewhere` tells that another task changed the file after this one. */
  async plan(task: Task, elsewhere: (path: string) => boolean): Promise<FolderPlan> {
    return (await this.look(task, elsewhere)).plan;
  }

  private async look(task: Task, elsewhere: (path: string) => boolean) {
    const dir = this.dirOf(task);
    const answer = await this.diff(task, dir);
    const { diff, fold } = answer;
    const key = keyFor(fold);
    const { ours, others } = await this.changes(dir);
    // What a restore that was cut short took away, and never got to put something else in place of.
    const undo = await this.read<Undo>(dir, "undo.json");
    const cut = new Set((undo?.items ?? []).filter((i) => i.before && i.wanted && !i.after).map((i) => key(i.path)));
    // One that only looks untouched counts when the agent is known to have changed what's in it.
    const known = new Set(ours.map((c) => key(c.path)));
    const differs = new Map(diff.filter((d) => !d.touched || known.has(key(d.path))).map((d) => [key(d.path), d]));
    const full = (path: string) => join(task.workdir, path);
    const stays: FolderStay[] = [];
    const items: Item[] = [];
    const moved = ours.filter((c) => differs.has(key(c.path)) && !alike(c.now, differs.get(key(c.path))?.now ?? null));
    // Put back by hand, or by Restore on the file's own row: then there's nothing to say about it.
    const maybeBack = moved.flatMap((c) => {
      const now = differs.get(key(c.path))?.now;
      return c.was?.blob && now?.kind === "file" && now.size === c.was.size ? [[c.path, c.was.blob]] : [];
    });
    const back = await this.same(task, dir, maybeBack);
    for (const c of ours) {
      const d = differs.get(key(c.path));
      // As it was already.
      if (!d || back.get(c.path)) continue;
      const nocopy = c.was?.kind === "file" && !c.was.blob;
      if (!d.now && !nocopy && cut.has(key(c.path))) items.push({ path: c.path, from: null, to: d.was });
      else if (moved.includes(c)) {
        // A new folder of the agent's that went, or got other permissions, has nothing in it to lose.
        if (c.now?.kind === "dir" && !c.was) continue;
        // The agent made it and the user removed it.
        if (!d.now && !c.was) continue;
        const why = !d.now ? "gone" : elsewhere(full(c.path)) ? "other" : "you";
        stays.push({ path: full(c.path), why, ...(d.now ? { at: new Date(d.now.mtimeMs).toISOString() } : {}) });
      } else if (nocopy) stays.push({ path: full(c.path), why: "nocopy" });
      else items.push({ path: c.path, from: d.now, to: d.was });
    }
    for (const { path, why, at } of others)
      if (differs.has(key(path)))
        stays.push({ path: full(path), why, ...(at ? { at: new Date(at).toISOString() } : {}) });
    // A folder a file goes back into comes back too, whoever removed it.
    const planned = new Set(items.map((i) => key(i.path)));
    for (const item of [...items])
      if (item.to)
        for (let up = dirname(item.path); up !== "."; up = dirname(up)) {
          const d = differs.get(key(up));
          if (planned.has(key(up)) || d?.was?.kind !== "dir" || d.now) continue;
          planned.add(key(up));
          items.push({ path: up, from: null, to: d.was });
        }
    const sorted = this.sort(items, answer, key);
    for (const path of sorted.blocked)
      if (sorted.items.every((i) => key(i.path) !== key(path)) && differs.get(key(path))?.was)
        stays.push({ path: full(path), why: "inside" });
    const goes = new Set(sorted.tops.map((i) => key(i.path)));
    const shown = sorted.items.filter((i) => i.to && (i.to.kind !== "dir" || !hasMore(i, sorted.items, key)));
    const plan: FolderPlan = {
      at: task.folder?.at ?? "",
      back: shown.map((i) => ({ path: full(i.path), by: i.from && !goes.has(key(i.path)) ? "changed" : "deleted" })),
      // A link of the agent's goes without the Trash, which would take what it points to on some systems.
      trash: [
        ...sorted.tops,
        ...sorted.items.filter((i) => !i.to && i.from?.kind === "link" && !sorted.covered(i.path)),
      ]
        .map((i) => full(i.path))
        .sort(),
      stays,
    };
    return { plan, sorted, shown: new Set(shown.map((i) => i.path)), ...answer };
  }

  /**
   * Splits what has to change into what goes to the Trash first, as few pieces as possible, and the rest. A folder with
   * anything in it that isn't to go stays, and so does what should take its place.
   */
  private sort(items: Item[], { diff, closed, held }: AnswerTo<"diff">, key: (path: string) => string) {
    const goes = (i: Item) => {
      if (!i.from || i.from.kind === "link") return false;
      return !i.to || (i.from.kind !== i.to.kind && (i.from.kind === "dir" || i.to.kind === "dir"));
    };
    const going = new Map(items.filter(goes).map((i) => [key(i.path), i]));
    const leaves = new Set(items.filter((i) => !i.to && i.from?.kind === "link").map((i) => key(i.path)));
    const blocked = new Set<string>();
    const stayingIn = (path: string) => {
      for (let up = dirname(path); up !== "."; up = dirname(up)) if (going.has(key(up))) blocked.add(key(up));
    };
    for (const d of diff) if (d.now && !going.has(key(d.path)) && !leaves.has(key(d.path))) stayingIn(d.path);
    for (const path of closed) stayingIn(path);
    for (const path of held) if (!going.has(key(path)) && !leaves.has(key(path))) stayingIn(path);
    const free = [...going].filter(([k]) => !blocked.has(k));
    const whole = new Set(free.filter(([, i]) => i.from?.kind === "dir").map(([k]) => k));
    const covered = (path: string) => {
      for (let up = dirname(path); up !== "."; up = dirname(up)) if (whole.has(key(up))) return true;
      return false;
    };
    const tops = free.map(([, i]) => i).filter((i) => !covered(i.path));
    return { items: items.filter((i) => !blocked.has(key(i.path))), tops, covered, blocked };
  }

  /**
   * Puts the folder back as the card said, less anything that changed since. Everything it replaces or removes is
   * copied first, and when that fails nothing is touched. Gives exactly what came back and what didn't.
   */
  async restore(task: Task, elsewhere: (path: string) => boolean): Promise<FolderRestored> {
    const dir = this.dirOf(task);
    const { sorted, shown, plan, diff } = await this.look(task, elsewhere);
    const before = await this.save(task, dir, sorted.items);
    // A restore that finishes an earlier one adds to it, so one undo takes both back.
    const had = await this.read<Undo>(dir, "undo.json");
    const at = new Date(this.now()).toISOString();
    const taken = new Map((had?.items ?? []).map((i) => [i.path, i.before]));
    const items: Undo["items"] = sorted.items.map((i) => ({
      path: i.path,
      // Where nothing is now, what an earlier try that was cut short took away.
      before: (i.from ? before : taken).get(i.path) ?? null,
      wanted: i.to,
      after: i.from,
      shown:
        shown.has(i.path) || sorted.tops.includes(i) || (!i.to && i.from?.kind === "link" && !sorted.covered(i.path)),
    }));
    const redone = new Set(items.map((i) => i.path));
    const undo: Undo = { at, items: [...(had?.items ?? []).filter((i) => !redone.has(i.path)), ...items] };
    // Before the first change, so a crash from here on can be told from what is on disk.
    await this.write(dir, "undo.json", undo);
    if (had) await this.dropCopies(dir, had, undo);
    const failed = await this.carryOut(task, dir, sorted, before, diff);
    const stays = plan.stays.map((s) => s.path);
    return { ...(await this.finish(task, dir, undo, failed)), ...(stays.length ? { stays } : {}) };
  }

  /** Puts back what the restore took away, less what the user changed since, which stays and is named. */
  async undo(task: Task): Promise<{ restored?: FolderRestored; stayed: { path: string; why: FolderFailure }[] }> {
    const dir = this.dirOf(task);
    const undo = await this.read<Undo>(dir, "undo.json");
    if (!undo) throw new UserError("error.folderNoCopy");
    const answer = await this.diff(task, dir);
    const { diff, fold } = answer;
    const key = keyFor(fold);
    const now = new Map(diff.map((d) => [key(d.path), d.now]));
    const stayed: { path: string; why: FolderFailure }[] = [];
    const items: Item[] = [];
    for (const i of undo.items) {
      const k = key(i.path);
      // Not among the differences: it's as it was before the message.
      const current = now.has(k) ? (now.get(k) ?? null) : i.wanted;
      if (untouched(current, i.before)) continue;
      // What the restore couldn't put back wasn't changed by it, so there's nothing to undo.
      if (!alike(current, i.after)) stayed.push({ path: join(task.workdir, i.path), why: "changed" });
      else items.push({ path: i.path, from: current, to: i.before });
    }
    const sorted = this.sort(items, answer, key);
    for (const i of items)
      if (sorted.blocked.has(key(i.path))) stayed.push({ path: join(task.workdir, i.path), why: "inside" });
    const before = new Map(items.map((i) => [i.path, i.from]));
    const failed = await this.carryOut(task, dir, sorted, before, diff);
    for (const [path, why] of failed) stayed.push({ path: join(task.workdir, path), why });
    // The files the undo wrote have new times, so what the agent left is noted afresh for the next restore.
    await this.refresh(task, dir, undo, key);
    const locked = new Set([...failed.keys()]);
    const left = undo.items.filter((i) => locked.has(i.path));
    if (!left.length) {
      await rm(join(dir, "undo.json"), { force: true });
      await this.dropCopies(dir, undo);
      return { stayed };
    }
    // What couldn't be undone yet, as a file open in Word, can be tried again.
    const rest = { at: undo.at, items: left };
    await this.write(dir, "undo.json", rest);
    await this.dropCopies(dir, undo, rest);
    return { restored: lists(task, rest, new Map()), stayed };
  }

  /** After an undo, `changes.json` has each file as it is on disk now. */
  private async refresh(task: Task, dir: string, undo: Undo, key: (path: string) => string): Promise<void> {
    const { diff } = await this.diff(task, dir);
    const now = new Map(diff.map((d) => [key(d.path), d.now]));
    const undone = new Map(undo.items.map((i) => [key(i.path), i.before]));
    const changes = await this.changes(dir);
    const ours = changes.ours.map((c) => {
      const k = key(c.path);
      const [current, before] = [now.get(k), undone.get(k)];
      const back = current && before && current.kind === before.kind && current.size === before.size;
      return back && Math.abs(current.mtimeMs - before.mtimeMs) < SLACK ? { ...c, now: current } : c;
    });
    await this.write(dir, "changes.json", { ...changes, ours });
  }

  /**
   * After the app closed during a restore or an undo: finds from the disk what came back and what didn't. Nothing is
   * written to the user's folder.
   */
  async recover(task: Task): Promise<FolderRestored | undefined> {
    const dir = this.dirOf(task);
    const undo = await this.read<Undo>(dir, "undo.json");
    // It closed before anything was changed.
    if (!undo) return undefined;
    const { diff, fold } = await this.diff(task, dir);
    if (task.folder?.doing !== "undo") return this.finish(task, dir, undo, new Map(), "cut");
    const key = keyFor(fold);
    const now = new Map(diff.map((d) => [key(d.path), d.now]));
    // What the undo hadn't got to: still as the restore left it, or taken away with nothing in its place yet.
    const left = undo.items
      .filter((i) => {
        const current = now.has(key(i.path)) ? (now.get(key(i.path)) ?? null) : i.wanted;
        return current ? alike(current, i.after) && !untouched(current, i.before) : i.before !== null;
      })
      .sort((a, b) => a.path.length - b.path.length);
    // The files of a folder that's back have a line of their own now, or the task would say there's nothing to undo.
    const listed = new Set<string>();
    for (const i of left) {
      let up = dirname(i.path);
      while (up !== "." && !listed.has(key(up))) up = dirname(up);
      if (up === ".") i.shown = true;
      if (i.shown) listed.add(key(i.path));
    }
    await this.refresh(task, dir, undo, key);
    const restored = await this.finish(task, dir, undo, new Map(), "cut");
    if (left.length) return { at: restored.at, back: restored.back, trashed: restored.trashed };
    await rm(join(dir, "undo.json"), { force: true });
    await this.dropCopies(dir, undo);
    return undefined;
  }

  /** Deletes the copies made for an undo that `left`, what can still be undone, doesn't need. */
  private async dropCopies(dir: string, undo: Undo, left?: Undo): Promise<void> {
    const blobs = (u?: Undo) => (u?.items ?? []).flatMap((i) => i.before?.blob ?? []);
    const needed = new Set(blobs(left));
    for (const blob of blobs(undo))
      if (!needed.has(blob))
        // One that can't be deleted only takes space, until the task's earlier versions go.
        await rm(join(dir, "files", blob), { force: true }).catch((err: unknown) =>
          this.deps.log("warn", "A copy made for an undo stays", err),
        );
  }

  /** Copies everything the items replace or remove, as it is now. Throws, with nothing changed, when it can't. */
  private async save(task: Task, dir: string, items: Item[]): Promise<Map<string, Entry | null>> {
    const paths = items.filter((i) => i.from).map((i) => i.path);
    if (!paths.length) return new Map();
    try {
      const answer = await this.ask({ save: { folder: task.workdir, dir, paths } }, undefined, WRITE_MS);
      const { saved } = expect(answer, "saved");
      return new Map(paths.map((path, i) => [path, saved[i] ?? null]));
    } catch (err) {
      this.deps.log("warn", `Task ${task.id}: the files to replace couldn't be copied, so nothing was restored`, err);
      const { code, file } = err as NodeJS.ErrnoException & { file?: string };
      if (code === "ENOSPC" || code === "EDQUOT") throw new UserError("error.folderNoRoom");
      throw file ? new UserError("error.folderFileNotSaved", { file }) : new UserError("error.folderNotSaved");
    }
  }

  /**
   * Moves what goes to the Trash, then writes the rest. Gives what couldn't be done. `earlier` is how the folder
   * differed when the items were chosen.
   */
  private async carryOut(
    task: Task,
    dir: string,
    { items, tops, covered }: ReturnType<Snapshots["sort"]>,
    before: Map<string, Entry | null>,
    earlier: Difference[],
  ): Promise<Map<string, FolderFailure>> {
    const failed = new Map<string, FolderFailure>();
    const trashing = new Set(tops);
    for (const item of items) {
      if (!item.from || alike(before.get(item.path) ?? null, item.from)) continue;
      // Changed between the look and the copy. A folder it's in stays with it.
      failed.set(item.path, "changed");
      for (const top of tops) if (item === top || item.path.startsWith(top.path + sep)) failed.set(top.path, "changed");
    }
    // Copying a large folder takes a while, and the user may have saved something in it meanwhile. The helper looks
    // again before it writes a file, but the Trash takes whatever is there.
    if (tops.some((t) => !failed.has(t.path)))
      for (const top of await this.changedIn(task, dir, items, tops, earlier)) failed.set(top, "changed");
    for (const item of tops) {
      if (failed.has(item.path)) continue;
      try {
        await this.deps.trash(join(task.workdir, item.path));
      } catch (err) {
        this.deps.log("warn", `Task ${task.id}: a file couldn't be moved to the Trash`, err);
        failed.set(item.path, "trash");
      }
    }
    const lost = (path: string) =>
      tops.some((t) => failed.has(t.path) && (t.path === path || path.startsWith(t.path + sep)));
    const rest = items
      .filter((i) => !failed.has(i.path) && !lost(i.path))
      .flatMap((i): Item[] => {
        if (!trashing.has(i)) return covered(i.path) && !i.to ? [] : [i];
        return i.to ? [{ ...i, from: null }] : [];
      });
    if (!rest.length) return failed;
    const clean = rest.map((i) => ({ ...i, from: covered(i.path) ? null : i.from }));
    try {
      const answer = await this.ask({ apply: { folder: task.workdir, dir, items: clean } }, undefined, WRITE_MS);
      for (const done of expect(answer, "applied").applied) {
        if (!done.failed) continue;
        failed.set(done.path, done.failed === "blocked" ? "inside" : done.failed);
        this.deps.log("warn", `Task ${task.id}: a file couldn't be put back (${done.failed})`, done.message);
      }
    } catch (err) {
      // The process that writes was killed or the drive stopped answering: the disk tells what it had done.
      this.deps.log("error", `Task ${task.id}: the restore was cut short`, err);
      const { diff, fold } = await this.diff(task, dir);
      const key = keyFor(fold);
      const now = new Map(diff.map((d) => [key(d.path), d]));
      const differed = new Set(earlier.map((d) => key(d.path)));
      for (const i of clean) {
        const d = now.get(key(i.path));
        // One that's no longer among the differences is back. One that never was is still as the undo found it.
        if (!(d ? isAs(d.now, i.to) : differed.has(key(i.path)))) failed.set(i.path, "cut");
      }
    }
    return failed;
  }

  /** Which of `tops` hold something that isn't as it was when the items were chosen, or that wasn't there. */
  private async changedIn(
    task: Task,
    dir: string,
    items: Item[],
    tops: Item[],
    earlier: Difference[],
  ): Promise<Set<string>> {
    const { diff, fold } = await this.diff(task, dir);
    const key = keyFor(fold);
    const differed = new Set(earlier.map((d) => key(d.path)));
    const now = new Map(diff.map((d) => [key(d.path), d]));
    const byKey = new Map(tops.map((t) => [key(t.path), t.path]));
    const topOf = (path: string) => {
      for (let up = path; up !== "."; up = dirname(up)) {
        const top = byKey.get(key(up));
        if (top !== undefined) return top;
      }
      return undefined;
    };
    const changed = new Set<string>();
    const chosen = new Set<string>();
    for (const { path, from } of items) {
      chosen.add(key(path));
      const d = now.get(key(path));
      const top = topOf(path);
      if (top !== undefined && !(d ? alike(d.now, from) : !differed.has(key(path)))) changed.add(top);
    }
    for (const d of diff) {
      const top = d.now && !chosen.has(key(d.path)) ? topOf(d.path) : undefined;
      if (top !== undefined) changed.add(top);
    }
    return changed;
  }

  /** Looks at the disk after a restore, notes how each path is now, and lists what came back and what didn't. */
  private async finish(
    task: Task,
    dir: string,
    undo: Undo,
    failed: Map<string, FolderFailure>,
    otherwise?: FolderFailure,
  ): Promise<FolderRestored> {
    const { diff, fold } = await this.diff(task, dir);
    const key = keyFor(fold);
    const now = new Map(diff.map((d) => [key(d.path), d]));
    for (const item of undo.items) {
      const d = now.get(key(item.path));
      const current = d ? d.now : item.wanted;
      if (otherwise && !isAs(current, item.wanted) && item.shown) failed.set(item.path, otherwise);
      // Something that is neither what the restore put there nor what it found is the user's, saved meanwhile. It's not
      // noted as the restore's, so an undo leaves it alone.
      const known = !current || isAs(current, item.wanted) || alike(current, item.before);
      item.after = known ? current : item.wanted;
    }
    await this.write(dir, "undo.json", undo);
    return lists(task, undo, failed);
  }

  private now = () => this.deps.now?.() ?? Date.now();

  /** A path as the snapshot has it: inside the task's folder, whichever way that is spelled. Null for one outside. */
  private within(task: Task, real: string, path: string): string | null {
    for (const folder of [task.workdir, real]) if (inside(folder, path)) return relative(folder, path);
    return isAbsolute(path) ? null : path;
  }

  /** How the folder differs from the copy. A run can be stopped, so with its signal there's no limit. */
  private async diff(task: Task, dir: string, signal?: AbortSignal, limit = LOOK_MS): Promise<AnswerTo<"diff">> {
    const question = { diff: { folder: task.workdir, dir, skip: this.deps.data } };
    return expect(await this.ask(question, signal, signal ? undefined : limit), "diff");
  }

  /** Which of these files hold the same bytes as their copy. */
  private async same(task: Task, dir: string, pairs: string[][], signal?: AbortSignal): Promise<Map<string, boolean>> {
    if (!pairs.length) return new Map();
    const asked = pairs as [string, string][];
    const answer = await this.ask({ same: { folder: task.workdir, dir, pairs: asked } }, signal, LOOK_MS);
    const { same } = expect(answer, "same");
    return new Map(asked.map(([path], i) => [path, same[i] ?? false]));
  }

  private changes = async (dir: string): Promise<Changes> =>
    (await this.read<Changes>(dir, "changes.json")) ?? NO_CHANGES;

  private async read<T>(dir: string, name: string): Promise<T | null> {
    const text = await readFile(join(dir, name), "utf8").catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return null;
      throw err;
    });
    return text === null ? null : JSON.parse(text);
  }

  /** Writes a file of the snapshot's in one step, so a crash leaves the old one or the new one. */
  private async write(dir: string, name: string, what: unknown): Promise<void> {
    const part = join(dir, `${name}.${randomUUID().slice(0, 8)}.part`);
    await writeFile(part, JSON.stringify(what));
    await rename(part, join(dir, name));
  }

  /** Asks the helper one question. Rejects when `signal` aborts, or after `limit` milliseconds. */
  private async ask(question: SnapshotQuestion, signal?: AbortSignal, limit?: number): Promise<SnapshotAnswer> {
    signal?.throwIfAborted();
    const done = new AbortController();
    const stop = () => done.abort();
    signal?.addEventListener("abort", stop, { once: true });
    const timer = limit === undefined ? undefined : setTimeout(stop, limit);
    const helper = startHelper(done.signal, HELPER);
    try {
      const answer = await new Promise<SnapshotAnswer>((resolve, reject) => {
        helper.once("message", resolve);
        helper.on("error", reject);
        helper.on("exit", (code, killed) => reject(new Error(`The folder's copy ended early (${killed ?? code})`)));
        helper.send(question);
      });
      if ("failed" in answer) throw Object.assign(new Error(answer.failed), { code: answer.code, file: answer.path });
      return answer;
    } catch (err) {
      if (done.signal.aborted && !signal?.aborted && ("diff" in question || "same" in question))
        throw new UserError("error.folderNotAnswering", {
          folder: "diff" in question ? question.diff.folder : question.same.folder,
        });
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      helper.kill("SIGKILL");
    }
  }
}

/** The names the app gives snapshots, by which they're told from the other earlier versions. */
export const SNAPSHOT = /^folder-(\d{12,14})-[0-9a-f]{8}$/;

const keyFor = (fold: boolean) => (fold ? pathKey : (path: string) => path);

function expect<K extends "diff" | "same" | "saved" | "applied">(answer: SnapshotAnswer, key: K): AnswerTo<K> {
  if (!(key in answer)) throw new Error("The folder's copy gave no answer");
  return answer as AnswerTo<K>;
}

/** Whether a folder that comes back has something in it that does too, and so needs no line of its own. */
const hasMore = (item: Item, items: Item[], key: (path: string) => string) =>
  items.some((i) => i.to && key(i.path).startsWith(key(item.path) + sep));

/** Whether a path is what it should be after a restore. The disk may round the time a file is given. */
const isAs = (now: Entry | null, wanted: Entry | null) =>
  !now || !wanted
    ? now === wanted
    : now.kind === wanted.kind &&
      (now.kind === "link"
        ? now.target === wanted.target
        : now.kind === "dir" || (now.size === wanted.size && Math.abs(now.mtimeMs - wanted.mtimeMs) <= SLACK));

function lists(task: Task, undo: Undo, failed: Map<string, FolderFailure>): FolderRestored {
  const full = (path: string) => join(task.workdir, path);
  const shown = undo.items.filter((i) => i.shown && !failed.has(i.path));
  const failures = [...failed].map(([path, why]) => ({ path: full(path), why }));
  return {
    at: undo.at,
    back: shown.filter((i) => i.wanted).map((i) => full(i.path)),
    trashed: shown.filter((i) => !i.wanted).map((i) => full(i.path)),
    ...(failures.length ? { failed: failures } : {}),
  };
}
