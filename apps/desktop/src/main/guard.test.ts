/** @vitest-environment node */
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Task } from "../shared/model";
import { fileGuard } from "./guard";

// A copy can fail with ENOENT because of its destination; this lets one test make it so.
const failing = vi.hoisted(() => ({ copy: false }));
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  return {
    ...fs,
    copyFile: (...args: Parameters<typeof fs.copyFile>) =>
      failing.copy
        ? Promise.reject(Object.assign(new Error("ENOENT: no such file or directory, copyfile"), { code: "ENOENT" }))
        : fs.copyFile(...args),
  };
});

describe("fileGuard", () => {
  it("keeps two copies made in the same millisecond apart", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-guard-work-"));
    const kept = await mkdtemp(join(tmpdir(), "tw-guard-kept-"));
    const task = { id: "t1", workdir: work } as Task;
    const path = join(work, "a.txt");
    const guard = fileGuard(
      kept,
      async () => {},
      () => new Date(0),
    );

    await writeFile(path, "first");
    const one = await guard.keep(task, path, "overwrite");
    await writeFile(path, "second");
    const two = await guard.keep(task, path, "restore");

    expect(one.copy).not.toBe(two.copy);
    expect(await readFile(one.copy, "utf8")).toBe("first");
    expect(await readFile(two.copy, "utf8")).toBe("second");
  });

  it("moves a link to the Trash, never the file or the folder it points to", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-guard-work-")));
    const elsewhere = await mkdtemp(join(tmpdir(), "tw-guard-elsewhere-"));
    const trash = vi.fn(async () => {});
    const guard = fileGuard(join(work, "kept"), trash);
    const task = { id: "t1", workdir: work } as Task;
    await writeFile(join(work, "hours.txt"), "9-18");
    await mkdir(join(work, "sub"));
    // A junction, which Windows makes without a permission of its own. The other systems ignore the type.
    await symlink(join(work, "sub"), join(work, "to sub"), "junction");
    await symlink(elsewhere, join(work, "out"), "junction");
    await guard.trash(task, join(work, "to sub"));
    await guard.trash(task, `${join(work, "to sub")}/`);
    await guard.trash(task, join(work, "out"));
    await guard.trash(task, join(work, "hours.txt"));
    expect(trash.mock.calls).toEqual([
      [join(work, "to sub")],
      [join(work, "to sub")],
      [join(work, "out")],
      [join(work, "hours.txt")],
    ]);
    // A link reached through another one that leads out of the folder isn't the task's.
    await symlink(work, join(elsewhere, "back"), "junction");
    await expect(guard.trash(task, join(work, "out", "back"))).rejects.toMatchObject({ key: "error.fileOutside" });
    expect(trash).toHaveBeenCalledTimes(4);
  });

  it.skipIf(process.platform === "win32")("takes a backslash at the end of a name for part of the name", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-guard-work-")));
    const trash = vi.fn(async () => {});
    await writeFile(join(work, "report"), "the user's");
    await writeFile(join(work, "report\\"), "the one to delete");
    await fileGuard(join(work, "kept"), trash).trash({ id: "t1", workdir: work } as Task, join(work, "report\\"));
    expect(trash.mock.calls).toEqual([[join(work, "report\\")]]);
  });

  it("says so in the user's words when the task's folder is gone, and makes nothing in its place", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-guard-work-")));
    const guard = fileGuard(await mkdtemp(join(tmpdir(), "tw-guard-kept-")), async () => {});
    const quick = { id: "t1", projectId: null, workdir: work } as Task;
    const path = join(work, "sub", "hours.txt");
    await mkdir(join(work, "sub"));
    await writeFile(path, "9-18");
    const kept = await guard.keep(quick, path, "overwrite");
    // Only the file's own folder went: it's made again.
    await rm(join(work, "sub"), { recursive: true });
    await guard.restore(quick, kept);
    expect(await readFile(path, "utf8")).toBe("9-18");
    await rm(work, { recursive: true });
    await expect(guard.restore(quick, kept)).rejects.toMatchObject({ key: "error.quickFolderGone" });
    await expect(guard.restore({ ...quick, projectId: "p1" }, kept)).rejects.toMatchObject({ key: "error.folderGone" });
    await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("doesn't pass a failed copy off as a missing file", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-guard-work-"));
    const kept = await mkdtemp(join(tmpdir(), "tw-guard-kept-"));
    const task = { id: "t1", workdir: work } as Task;
    const guard = fileGuard(kept, async () => {});
    await writeFile(join(work, "a.txt"), "data");
    failing.copy = true;
    try {
      const err = await guard.keep(task, join(work, "a.txt"), "overwrite").catch((e: NodeJS.ErrnoException) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as NodeJS.ErrnoException).code).toBeUndefined();
      expect((err as Error).message).toMatch(/Couldn't keep a copy of a\.txt/);
    } finally {
      failing.copy = false;
    }
  });
});
