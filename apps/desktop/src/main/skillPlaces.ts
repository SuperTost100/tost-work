import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SkillPlace } from "../shared/model";

/**
 * Where each skill is on, by skill id (its folder's name, or @ and a guide's): the project a skill of one project
 * belongs to, and the projects it's switched off in. Kept in Tost Work's own data, like the versions, so a skill's
 * folder stays a plain SKILL.md folder, and a project-only skill stays out of the project's folder, where the AI works.
 * A skill missing here is on in every project, as a new skill is.
 */
export class SkillPlaces {
  constructor(private file: string) {}

  async all(): Promise<Record<string, SkillPlace>> {
    const text = await readFile(this.file, "utf8").catch(() => null);
    if (!text) return {};
    try {
      const data = JSON.parse(text) as unknown;
      if (typeof data !== "object" || data === null || Array.isArray(data)) return {};
      // A Map-like object read from disk: only own entries count, so "constructor" can't come from the prototype.
      return Object.fromEntries(Object.entries(data as Record<string, SkillPlace>).map(([id, p]) => [id, clean(p)]));
    } catch {
      return {};
    }
  }

  async get(id: string): Promise<SkillPlace> {
    const all = await this.all();
    return Object.hasOwn(all, id) ? (all[id] ?? {}) : {};
  }

  /** Sets where a skill is on. An empty place drops it, so the skill is on everywhere again. */
  async set(id: string, place: SkillPlace): Promise<void> {
    const all = await this.all();
    const next = clean(place);
    if (next.only || next.off?.length) all[id] = next;
    else delete all[id];
    await this.write(all);
  }

  /** The place follows a skill whose folder was renamed. */
  async rename(from: string, to: string): Promise<void> {
    if (from === to) return;
    const all = await this.all();
    if (!Object.hasOwn(all, from)) {
      // A skill deleted earlier under the new name may have left its place: it isn't this skill's.
      if (Object.hasOwn(all, to)) {
        delete all[to];
        await this.write(all);
      }
      return;
    }
    all[to] = all[from] ?? {};
    delete all[from];
    await this.write(all);
  }

  private async write(all: Record<string, SkillPlace>): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const temp = join(dirname(this.file), `.skill-places.${randomUUID()}`);
    await writeFile(temp, JSON.stringify(all), { flag: "wx" });
    await rename(temp, this.file);
  }
}

/** Only the two fields, with project ids that are strings, each once. */
function clean(place: SkillPlace | null | undefined): SkillPlace {
  const only = typeof place?.only === "string" && place.only ? place.only : undefined;
  const off = Array.isArray(place?.off) ? [...new Set(place.off.filter((p) => typeof p === "string" && p))] : [];
  return { ...(only ? { only } : {}), ...(off.length ? { off } : {}) };
}
