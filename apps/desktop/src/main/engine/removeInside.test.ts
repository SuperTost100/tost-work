/** @vitest-environment node */
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeInside } from "./agent";

// Runs once, just before the next rm or rename of a path under `under`: the moment a command running in the trial at
// the same time could swap a folder for a link.
const race = vi.hoisted(() => ({ under: "", swap: null as null | (() => Promise<void>), rmFails: "" }));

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
  // rm fails for paths under `rmFails`, as for a file the user's account can't delete.
  const rm: typeof real.rm = async (path, options) => {
    if (race.rmFails && String(path).startsWith(race.rmFails))
      throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
    return real.rm(path, options);
  };
  return { ...real, rm: raced(rm), rename: raced(real.rename) };
});

let root: string;
let folder: string;
let away: string;
let aside: string;
const logged: unknown[][] = [];
const remove = (path: string) =>
  removeInside(folder, path, { folder: aside, log: (...line) => void logged.push(line) });

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tost-work-remove-")));
  folder = join(root, "trial", "files");
  away = join(root, "user");
  aside = join(root, "recovered");
  logged.length = 0;
  await mkdir(join(folder, "out"), { recursive: true });
  await mkdir(away);
  await writeFile(join(folder, "out", "a.txt"), "copy");
  await writeFile(join(away, "a.txt"), "the user's own");
});

afterEach(async () => {
  race.swap = null;
  race.rmFails = "";
  // The folders a test made unreadable or read-only can be deleted again.
  for (const at of [join(folder, "out"), join(folder, "out", "sub")]) await chmod(at, 0o700).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
});

describe.skipIf(process.platform === "win32")("deleting inside a trial's folder", () => {
  it("deletes a file and a folder inside, and names what went", async () => {
    expect(await remove("out")).toEqual([join(folder, "out"), join(folder, "out", "a.txt")]);
    expect(await lstat(join(folder, "out")).catch(() => null)).toBeNull();
  });

  it("deletes nothing outside when a folder on the way is swapped for a link just before the deletion", async () => {
    race.under = join(folder, "out");
    race.swap = async () => {
      await rename(join(folder, "out"), join(folder, "out-before"));
      await symlink(away, join(folder, "out"));
    };
    expect(await remove("out/a.txt")).toBeNull();
    expect(race.swap).toBeNull();
    // What came through the link isn't deleted, nor put back where the link could now lead anywhere: it's kept outside
    // the trials' folder with a note of where it came from, and the app's log names it.
    const [kept] = await readdir(aside);
    const at = join(aside, kept as string);
    expect(await readFile(join(at, "entry"), "utf8")).toBe("the user's own");
    expect(await readFile(join(at, "from.txt"), "utf8")).toContain(join(folder, "out", "a.txt"));
    expect(await readFile(join(at, "from.txt"), "utf8")).toContain(join(away, "a.txt"));
    expect(logged).toEqual([
      ["warn", expect.stringContaining("put it aside"), { from: join(folder, "out", "a.txt"), at }],
    ]);
    expect(await readdir(join(root, "trial"))).toEqual(["files"]);
  });

  it("deletes nothing outside when the folder itself is swapped for a link just before the deletion", async () => {
    race.under = join(folder, "out");
    race.swap = async () => {
      await rename(join(folder, "out"), join(folder, "out-before"));
      await symlink(away, join(folder, "out"));
    };
    expect(await remove("out")).toBeNull();
    const [kept] = await readdir(aside);
    expect(await readFile(join(aside, kept as string, "entry", "a.txt"), "utf8")).toBe("the user's own");
  });

  it("deletes a folder whose files the user's account can't list or delete, and names them as far as it can", async () => {
    // A folder inside that can't be written to: its file can't be deleted until the folder is made writable.
    const sub = join(folder, "out", "sub");
    await mkdir(sub);
    await writeFile(join(sub, "b.txt"), "copy");
    await chmod(sub, 0o500);
    expect((await remove("out"))?.sort()).toEqual([
      join(folder, "out"),
      join(folder, "out", "a.txt"),
      sub,
      join(sub, "b.txt"),
    ]);
    // A folder that can't be listed: only the folder itself is named.
    await mkdir(join(folder, "out"));
    await writeFile(join(folder, "out", "a.txt"), "copy");
    await chmod(join(folder, "out"), 0o300);
    expect(await remove("out")).toEqual([join(folder, "out")]);
    expect(await lstat(join(folder, "out")).catch(() => null)).toBeNull();
    expect(await readdir(join(root, "trial"))).toEqual(["files"]);
    expect(logged).toEqual([]);
  });

  it("leaves an entry it can't delete where it moved it, outside the trial's folder", async () => {
    race.rmFails = aside;
    expect(await remove("out")).toEqual([join(folder, "out"), join(folder, "out", "a.txt")]);
    expect(await lstat(join(folder, "out")).catch(() => null)).toBeNull();
    expect(await readdir(join(root, "trial"))).toEqual(["files"]);
    expect(await readdir(aside)).toHaveLength(1);
    expect(logged).toEqual([["warn", expect.stringContaining("couldn't delete"), expect.anything()]]);
  });

  it("deletes nothing when it can't make the folder it moves files through", async () => {
    await writeFile(aside, "a file where the folder should be");
    expect(await remove("out/a.txt")).toBeNull();
    expect(await readFile(join(folder, "out", "a.txt"), "utf8")).toBe("copy");
    expect(logged).toEqual([["error", expect.stringContaining("couldn't make"), expect.anything()]]);
  });

  it("refuses a path with .. in it, which past a link names another file than its text says", async () => {
    await mkdir(join(folder, "sub", "nested"), { recursive: true });
    await symlink(join(folder, "sub", "nested"), join(folder, "link"));
    await writeFile(join(folder, "uno.txt"), "the one the text names");
    await writeFile(join(folder, "sub", "uno.txt"), "the one the system names");
    expect(await remove("link/../uno.txt")).toBeNull();
    expect(await remove(`${folder}/link/../uno.txt`)).toBeNull();
    expect(await readFile(join(folder, "uno.txt"), "utf8")).toBe("the one the text names");
    expect(await readFile(join(folder, "sub", "uno.txt"), "utf8")).toBe("the one the system names");
  });

  it("refuses a path through a link, even one that leads inside", async () => {
    await symlink(join(folder, "out"), join(folder, "link"));
    expect(await remove("link/a.txt")).toBeNull();
    expect(await readFile(join(folder, "out", "a.txt"), "utf8")).toBe("copy");
  });

  it("deletes nothing, and refuses nothing, when nothing is there", async () => {
    expect(await remove("none.txt")).toEqual([]);
  });

  it("refuses a path outside the folder", async () => {
    expect(await remove("../../user/a.txt")).toBeNull();
    expect(await remove(join(away, "a.txt"))).toBeNull();
    expect(await remove(".")).toBeNull();
    expect(await readFile(join(away, "a.txt"), "utf8")).toBe("the user's own");
  });
});
