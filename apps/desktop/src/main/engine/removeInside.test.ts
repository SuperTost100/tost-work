/** @vitest-environment node */
import { lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeInside } from "./agent";

// Runs once, just before the next rm or rename of a path under `under`: the moment a command running in the trial at
// the same time could swap a folder for a link.
const race = vi.hoisted(() => ({ under: "", swap: null as null | (() => Promise<void>) }));

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const raced =
    <A extends unknown[], R>(fn: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const swap = race.swap;
      if (swap && String(args[0]).startsWith(race.under)) {
        race.swap = null;
        await swap();
      }
      return fn(...args);
    };
  return { ...real, rm: raced(real.rm), rename: raced(real.rename) };
});

let root: string;
let folder: string;
let away: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tost-work-remove-")));
  folder = join(root, "trial", "files");
  away = join(root, "user");
  await mkdir(join(folder, "out"), { recursive: true });
  await mkdir(away);
  await writeFile(join(folder, "out", "a.txt"), "copy");
  await writeFile(join(away, "a.txt"), "the user's own");
});

afterEach(async () => {
  race.swap = null;
  await rm(root, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("deleting inside a trial's folder", () => {
  it("deletes a file and a folder inside, and names what went", async () => {
    expect(await removeInside(folder, "out")).toEqual([join(folder, "out"), join(folder, "out", "a.txt")]);
    expect(await lstat(join(folder, "out")).catch(() => null)).toBeNull();
  });

  it("deletes nothing outside when a folder on the way is swapped for a link just before the deletion", async () => {
    race.under = join(folder, "out");
    race.swap = async () => {
      await rename(join(folder, "out"), join(folder, "out-before"));
      await symlink(away, join(folder, "out"));
    };
    await removeInside(folder, "out/a.txt");
    expect(race.swap).toBeNull();
    expect(await readFile(join(away, "a.txt"), "utf8")).toBe("the user's own");
  });

  it("deletes nothing outside when the folder itself is swapped for a link just before the deletion", async () => {
    race.under = join(folder, "out");
    race.swap = async () => {
      await rename(join(folder, "out"), join(folder, "out-before"));
      await symlink(away, join(folder, "out"));
    };
    await removeInside(folder, "out");
    expect(await readFile(join(away, "a.txt"), "utf8")).toBe("the user's own");
  });

  it("refuses a path through a link, even one that leads inside", async () => {
    await symlink(join(folder, "out"), join(folder, "link"));
    expect(await removeInside(folder, "link/a.txt")).toEqual([]);
    expect(await readFile(join(folder, "out", "a.txt"), "utf8")).toBe("copy");
  });

  it("refuses a path outside the folder", async () => {
    expect(await removeInside(folder, "../../user/a.txt")).toEqual([]);
    expect(await removeInside(folder, join(away, "a.txt"))).toEqual([]);
    expect(await removeInside(folder, ".")).toEqual([]);
    expect(await readFile(join(away, "a.txt"), "utf8")).toBe("the user's own");
  });
});
