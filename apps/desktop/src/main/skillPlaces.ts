import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Skill, SkillPlace } from "../shared/model";
import { UserError } from "./userError";

/** What's kept about a skill outside its folder: where it's on, and the tasks it comes from (#165). */
export type SkillRecord = SkillPlace & Pick<Skill, "madeFrom" | "updatedFrom">;

/**
 * Where each skill is on, by skill id (its folder's name, or @ and a guide's): the projects a skill of some
 * projects belongs to, and the projects it's switched off in. Kept in Tost Work's own data, like the versions, so a skill's
 * folder stays a plain SKILL.md folder, and a project's own skill stays out of its folder, where the AI works.
 * A skill missing here is on in every project, as a new skill is. A file that's there but can't be read isn't taken for
 * none: that would hand a project's own skill to every project, and a change saved over it would lose all the others.
 */
export class SkillPlaces {
  constructor(private file: string) {}

  async all(): Promise<Record<string, SkillRecord>> {
    // Without a prototype, a skill named "__proto__" or "constructor" is a key like any other.
    const all: Record<string, SkillRecord> = Object.create(null);
    let data: unknown;
    try {
      data = JSON.parse(await readFile(this.file, "utf8"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return all;
      throw new UserError("error.skillPlacesUnreadable");
    }
    if (typeof data !== "object" || data === null || Array.isArray(data))
      throw new UserError("error.skillPlacesUnreadable");
    for (const [id, p] of Object.entries(data as Record<string, SkillRecord>)) all[id] = clean(p);
    return all;
  }

  async get(id: string): Promise<SkillRecord> {
    const all = await this.all();
    return Object.hasOwn(all, id) ? (all[id] ?? {}) : {};
  }

  /** Sets all that's kept about a skill. An empty record drops it, so the skill is on everywhere again. */
  async set(id: string, place: SkillRecord): Promise<void> {
    const all = await this.all();
    const next = clean(place);
    if (Object.keys(next).length) all[id] = next;
    else delete all[id];
    await this.write(all);
  }

  /**
   * Gives a skill's place to the name its folder is about to take, keeping it under the old name too until the folder
   * has moved, so the skill has its place under either name. A place left under the new name by a skill deleted
   * earlier isn't this skill's, and goes.
   */
  async copy(from: string, to: string): Promise<void> {
    if (from === to) return;
    const all = await this.all();
    if (Object.hasOwn(all, from)) all[to] = all[from] ?? {};
    else if (Object.hasOwn(all, to)) delete all[to];
    else return;
    await this.write(all);
  }

  private async write(all: Record<string, SkillRecord>): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const temp = join(dirname(this.file), `.skill-places.${randomUUID()}`);
    const saved = Object.fromEntries(Object.entries(all).map(([id, place]) => [id, stored(place)]));
    await writeFile(temp, JSON.stringify(saved), { flag: "wx" });
    await rename(temp, this.file);
  }
}

/** A place as saved: the first project alone in `only`, the others in `more`. */
type Stored = { only?: unknown; more?: unknown; off?: unknown; madeFrom?: unknown; updatedFrom?: unknown };

/** Only the fields known here, with ids that are strings, each once. */
function clean(place: Stored | null | undefined): SkillRecord {
  const first = place?.only;
  const only = ids([...(Array.isArray(first) ? first : [first]), ...ids(place?.more)]);
  const off = ids(place?.off);
  const [madeFrom] = ids([place?.madeFrom]);
  const updatedFrom = ids(place?.updatedFrom);
  return {
    ...(only.length ? { only } : {}),
    ...(off.length ? { off } : {}),
    ...(madeFrom ? { madeFrom } : {}),
    ...(updatedFrom.length ? { updatedFrom } : {}),
  };
}

/**
 * Until 0.1.5-dev a skill belonged to one project at most, and `only` was its id. Those versions take a list for no
 * limit at all, so going back to one would switch the skill on everywhere. Saved this way it stays in its first project.
 */
function stored({ only: [first, ...more] = [], ...rest }: SkillRecord): Stored {
  return { ...(first ? { only: first } : {}), ...(more.length ? { more } : {}), ...rest };
}

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((p): p is string => typeof p === "string" && p !== ""))] : [];
