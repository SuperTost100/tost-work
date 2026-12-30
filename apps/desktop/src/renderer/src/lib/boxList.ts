import { useCallback, useRef, useState } from "react";
import type { FolderFiles, TostWorkApi } from "../../../shared/api";
import type { MessageKey } from "../../../shared/i18n";
import { canMention, mentionName, slashed, wholePath } from "../../../shared/mention";
import { type Project, type Skill, skillOn } from "../../../shared/model";
import type { SkillChip } from "../../../shared/skillChip";
import { fold } from "./fold";
import type { useT } from "./useT";

/** What opens the list in a task box: "/" for the skills and the actions, "@" for the files. */
export type BoxKind = "/" | "@";

/**
 * The user's skills a task in `projectId` can be given: the ones on in the project, those of every project first, then
 * the project's own. Built-in guides stay the AI's choice, so they're never listed.
 */
export function choosable(skills: Skill[], projectId: string | null): Skill[] {
  const on = skills.filter((s) => !s.builtIn && skillOn(s, projectId));
  return [...on.filter((s) => !s.only), ...on.filter((s) => s.only)];
}

/**
 * A row of the list. One with a `path` puts that file's chip in the text, one with a `skill` that skill's, and one with
 * `run` does something.
 */
export interface BoxItem {
  id: string;
  icon: string;
  label: string;
  /** Fainter, at the end of the row: a file's folder, or where a skill is on. */
  hint?: string;
  title?: string;
  checked?: boolean;
  path?: string;
  skill?: SkillChip;
  run?: () => void;
}

export interface BoxGroup {
  id: string;
  label?: string;
  items: BoxItem[];
  /** A sentence under the rows, such as how many files aren't shown. */
  note?: string;
}

export interface BoxList {
  groups: BoxGroup[];
  /** Every row, in order, for the keys. */
  items: BoxItem[];
  /** More rows may come: the folder is still being read. */
  loading: boolean;
}

export type BoxSource = (kind: BoxKind, query: string) => BoxList;

/** Something "/" offers under the skills. A screen adds its own to `BoxOffers.actions`. */
export interface BoxAction {
  id: string;
  icon: string;
  label: string;
  /** Something that's on until it's picked again. */
  checked?: boolean;
  run: () => void;
}

/** What a screen's task box lists. Attaching a file and the files attached come from the box itself. */
export interface BoxOffers {
  /** Missing where the Skills section is off. */
  skills?: {
    /** Every skill; the list keeps those a task in the project can follow. */
    all: Skill[];
    projectId: string | null;
    onNew: () => void;
  };
  /** After "Attach files…", in this order. */
  actions: BoxAction[];
  /** Before "Attach files…": what the message can become, such as a deep research. */
  first?: BoxAction[];
  /** The task's own files, as whole paths: those it was given, made and used. */
  own?: string[];
  /** The folder "@" searches. Null for a quick edit, which has none, and while no project is picked. */
  folder: { name: string; path: string; list: () => Promise<FolderFiles> } | null;
  /** A started quick edit: it has only its own files, and no project to pick. */
  quick?: boolean;
}

/** The skills "/" lists for a task in a project, or undefined where the Skills section is off. */
export type SkillOffers = (projectId: string | null) => BoxOffers["skills"];

/** The folder "@" searches for a new task in a project; none without one. */
export const projectFolder = (api: TostWorkApi | undefined, project: Project | undefined): BoxOffers["folder"] =>
  api && project
    ? { name: project.name, path: project.folder, list: () => api.files.inFolder({ project: project.id }) }
    : null;

interface FileRow {
  item: BoxItem;
  name: string;
  /** Its path from the folder, folded, or just the name for a file that's elsewhere. */
  whole: string;
}

/** A folder's files as rows, ready to be searched at each key. */
export interface Listing {
  rows: FileRow[];
  cut: boolean;
}

const fileRow = (path: string, folder: string | null): FileRow => {
  const name = mentionName(path);
  const base = folder && `${slashed(folder).replace(/\/+$/, "")}/`;
  const inside = base && path.startsWith(base) ? path.slice(base.length) : null;
  const where = inside?.slice(0, -name.length - 1);
  return {
    item: { id: `file:${path}`, icon: "file", label: name, title: path, path, ...(where ? { hint: where } : {}) },
    name: fold(name),
    whole: fold(inside ?? name),
  };
};

export const readListing = ({ folder, files, cut }: FolderFiles): Listing => ({
  rows: files
    .map((file) => wholePath(`./${file}`, folder))
    .filter(canMention)
    .map((path) => fileRow(path, folder)),
  cut,
});

/** How many of a started task's own files show before anything is typed, and how many of the folder's. */
const OWN_FIRST = 5;
const FOLDER_FIRST = 6;
const FOLDER_AFTER_OWN = 3;
const FOUND_MAX = 8;

type Words = ReturnType<typeof useT>;

/** The skills and the actions with `query` in their name. `chosen` are the skills in the text, by folder name. */
function skillsAndActions(
  t: Words,
  offers: BoxOffers,
  attach: BoxAction | null,
  chosen: string[],
  query: string,
): BoxGroup[] {
  const q = fold(query);
  const hit = (label: string) => fold(label).includes(q);
  const groups: BoxGroup[] = [];
  const { skills } = offers;
  if (skills) {
    const { all, projectId, onNew } = skills;
    const list = choosable(all, projectId);
    const items: BoxItem[] = list
      .filter((s) => hit(s.title))
      .map((s) => ({
        id: `skill:${s.id}`,
        icon: "magic-2",
        label: s.title,
        ...(s.only?.length === 1 ? { hint: t("skillPick.onlyHere") } : {}),
        checked: chosen.includes(s.id),
        skill: { id: s.id, title: s.title },
      }));
    let note: string | undefined;
    if (all.every((s) => s.builtIn)) {
      if (hit(t("box.newSkill"))) items.push({ id: "new-skill", icon: "add", label: t("box.newSkill"), run: onNew });
      note = t("box.noSkills");
    } else if (!list.length) note = t("box.skillsOff");
    // A note stands for skills that aren't there, so it's no answer to a search.
    if (items.length || !query)
      groups.push({ id: "skills", label: t("box.skills"), items, note: query ? undefined : note });
  }
  const actions = [...(offers.first ?? []), ...(attach ? [attach] : []), ...offers.actions].filter((a) => hit(a.label));
  if (actions.length)
    groups.push({ id: "actions", label: t("box.actions"), items: actions.map((a) => ({ ...a, id: `do:${a.id}` })) });
  if (!groups.length)
    groups.push({ id: "none", items: [], note: t(skills ? "box.noMatch" : "box.noAction", { q: query.trim() }) });
  return groups;
}

export type FolderState = { listing: Listing | null; state: "reading" | "read" | "failed" };

/** The files with `query` in their name or their folder: attached to the message, then the task's, then the folder's. */
function files(
  t: Words,
  offers: BoxOffers,
  attach: BoxAction | null,
  attached: string[],
  { listing, state }: FolderState,
  query: string,
): BoxGroup[] {
  const q = fold(query);
  const folder = offers.folder;
  const seen = new Set<string>();
  /** The rows a search finds, by name before by folder, without those already listed above. */
  const take = (rows: FileRow[], max: number) => {
    const fresh = rows.filter(({ item }) => !seen.has(item.id));
    const byName = fresh.filter((row) => row.name.includes(q));
    const byFolder = q ? fresh.filter((row) => !row.name.includes(q) && row.whole.includes(q)) : [];
    const found = [...byName, ...byFolder];
    for (const { item } of found) seen.add(item.id);
    return { items: found.slice(0, max).map(({ item }) => item), left: Math.max(0, found.length - max) };
  };
  const groups: BoxGroup[] = [];
  const ofPaths = (paths: string[]) =>
    paths
      .map(slashed)
      .filter(canMention)
      .map((path) => fileRow(path, folder?.path ?? null));
  const add = (id: string, label: string, paths: string[], max: number) => {
    const { items } = take(ofPaths(paths), q ? FOUND_MAX : max);
    if (items.length) groups.push({ id, label, items });
  };
  add("attached", t("box.attached"), attached, attached.length);
  add("own", t(offers.quick ? "box.ofQuick" : "box.ofTask"), offers.own ?? [], OWN_FIRST);
  const none = () => groups.every((g) => !g.items.length);
  const note = (text: string) => groups.push({ id: "note", items: [], note: text });

  if (offers.quick) {
    note(q && none() ? t("box.noFileQuick", { q: query.trim() }) : t("box.quickOnly"));
    return groups;
  }
  if (!folder) {
    const ways = [attach, offers.actions.find((a) => a.id === "project")].filter((a) => a != null);
    if (q && none() && attached.length) note(t("box.noFileAttached", { q: query.trim() }));
    // The ways out only before a search: "@mario" and Enter shouldn't open a window to pick files.
    else if (!q || none())
      groups.push({
        id: "ways",
        items: q ? [] : ways.map((a) => ({ ...a, id: `do:${a.id}` })),
        note: t("box.noProject"),
      });
    return groups;
  }
  const first = groups.length ? FOLDER_AFTER_OWN : FOLDER_FIRST;
  const { items, left } = take(listing?.rows ?? [], q ? FOUND_MAX : first);
  const label = t("box.inFolder", { name: folder.name });
  const say = (text?: string) => (items.length || text) && groups.push({ id: "folder", label, items, note: text });
  if (!listing) {
    if (state === "failed") say(t("box.folderFailed"));
    else say(t("box.reading"));
  } else if (q && left) say(t("box.moreFound", { n: String(left) }));
  else if (listing.cut && !(q && !items.length)) say(t("box.cut", { n: String(listing.rows.length) }));
  else if (left) say(t("box.more", { n: String(left) }));
  else if (items.length) say();
  else if (none()) {
    const names = { q: query.trim(), name: folder.name, n: String(listing.rows.length) };
    note(t(!q ? "box.empty" : listing.cut ? "box.noFileCut" : "box.noFile", names));
  }
  return groups;
}

/** What the list shows for what's typed after "/" or "@". */
export function boxListFor(
  t: Words,
  offers: BoxOffers,
  attach: BoxAction | null,
  attached: string[],
  chosen: string[],
  folder: FolderState,
  kind: BoxKind,
  query: string,
): BoxList {
  const groups =
    kind === "/"
      ? skillsAndActions(t, offers, attach, chosen, query)
      : files(t, offers, attach, attached, folder, query);
  return {
    groups,
    items: groups.flatMap((g) => g.items),
    loading: kind === "@" && offers.folder !== null && !folder.listing && folder.state === "reading",
  };
}

/** The last listing of each folder, by its path, so the list has something to show while the folder is read again. */
const lastListings = new Map<string, Listing>();
/** The folders being read now, so opening the list again waits for the same answer. */
const reading = new Map<string, Promise<Listing>>();

/** Forgets every listing. Tests give many projects the same folder. */
export const clearListings = () => {
  lastListings.clear();
  reading.clear();
};

const readFolder = (path: string, list: () => Promise<FolderFiles>): Promise<Listing> => {
  const now = reading.get(path);
  if (now) return now;
  const read = list()
    .then(readListing)
    .then((listing) => {
      lastListings.set(path, listing);
      return listing;
    })
    .finally(() => reading.delete(path));
  reading.set(path, read);
  return read;
};

/** The hint in an empty task box: the keys that open the list. */
export const boxHint = (offers: BoxOffers): MessageKey => (offers.skills ? "box.hint" : "box.hintNoSkills");

/**
 * The list of a task box: what to show for what's typed, and `onOpened`, which reads the folder again each time "@"
 * opens it. Typing never waits for that: the last listing shows meanwhile, or a line that says it's being read.
 */
export function useBoxList(
  t: Words,
  offers: BoxOffers | undefined,
  onAttach: (() => void) | undefined,
  attached: string[],
  chosen: string[],
): { source: BoxSource | undefined; onOpened: (kind: BoxKind) => void } {
  // Counts the answers that came, to draw the list again. `failed` is the folder whose last reading failed.
  const [, setAnswers] = useState(0);
  const failed = useRef<string | null>(null);
  const latest = useRef(offers);
  latest.current = offers;
  const path = offers?.folder?.path ?? null;
  const onOpened = useCallback((kind: BoxKind) => {
    const folder = latest.current?.folder;
    if (kind !== "@" || !folder) return;
    if (failed.current === folder.path) failed.current = null;
    readFolder(folder.path, folder.list).then(
      () => setAnswers((n) => n + 1),
      () => {
        // The list says so, instead of offering files that may be gone with the folder.
        lastListings.delete(folder.path);
        failed.current = folder.path;
        setAnswers((n) => n + 1);
      },
    );
  }, []);
  const listing = path === null ? null : (lastListings.get(path) ?? null);
  const state = path !== null && failed.current === path ? "failed" : listing ? "read" : "reading";
  const attach = onAttach ? { id: "attach", icon: "add", label: t("box.attach"), run: onAttach } : null;
  // The editor asks a few times for each key.
  let last: { kind: BoxKind; query: string; list: BoxList } | null = null;
  const source: BoxSource | undefined =
    offers &&
    ((kind, query) => {
      if (last?.kind !== kind || last.query !== query)
        last = { kind, query, list: boxListFor(t, offers, attach, attached, chosen, { listing, state }, kind, query) };
      return last.list;
    });
  return { source, onOpened };
}
