/** @vitest-environment node */
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Task } from "../shared/model";
import {
  copyInto,
  filesGiven,
  freeName,
  MAX_PREVIEW_BYTES,
  readablePath,
  runsWhenOpened,
  savablePaths,
  saveCopies,
  takeDropped,
  writablePath,
} from "./files";

let root = "";
let work = "";
const base = (files: Task["files"], attachments: string[] = []): Task => ({
  id: "t",
  projectId: null,
  title: "t",
  brief: "b",
  attachments,
  workdir: work,
  model: "m",
  effort: "medium",
  status: "done",
  steps: [],
  files,
  messages: [],
  question: null,
  approval: null,
  review: null,
  error: null,
  createdAt: "",
  updatedAt: "",
});

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tw-files-"));
  work = join(root, "work");
  await mkdir(work);
  await writeFile(join(work, "Proposta.docx"), "doc");
  await writeFile(join(root, "secret.txt"), "secret");
  await symlink(join(root, "secret.txt"), join(work, "link.txt"));
  await writeFile(join(root, "notes.docx"), "notes");
});

describe("takeDropped", () => {
  it("attaches dropped files where they are, and writes pasted ones into the folder under a free name", async () => {
    const pasted = join(root, "pasted");
    const bytes = new Uint8Array([104, 105]);
    const taken = await takeDropped(
      [{ path: join(root, "notes.docx") }, { name: "image.png", bytes }, { name: "image.png", bytes }],
      pasted,
    );
    expect(taken).toEqual([join(root, "notes.docx"), join(pasted, "image.png"), join(pasted, "image (2).png")]);
    expect(await readFile(join(pasted, "image (2).png"), "utf8")).toBe("hi");
  });

  it("refuses a dropped folder", async () => {
    await expect(takeDropped([{ path: work }], join(root, "pasted"))).rejects.toThrow(/is not a file/);
  });
});

describe("readablePath", () => {
  it("allows a file the task made inside its folder", async () => {
    const path = join(work, "Proposta.docx");
    await expect(readablePath(base([{ path, kind: "add", role: "made" }]), path)).resolves.toMatch(/Proposta\.docx$/);
  });

  it("allows a file the task deleted once the folder was put back, and it with it", async () => {
    const path = join(work, "Proposta.docx");
    const task = base([{ path, kind: "delete", role: "made" }]);
    await expect(readablePath(task, path)).rejects.toThrow(/is not part/);
    const restored = { at: "t", back: [path], trashed: [] };
    const back = { ...task, folder: { msg: 0, at: "t", files: [], restored } };
    await expect(readablePath(back, path)).resolves.toMatch(/Proposta\.docx$/);
  });

  it("refuses a file the task doesn't list", async () => {
    await expect(readablePath(base([]), join(work, "Proposta.docx"))).rejects.toThrow(/is not part/);
  });

  it("refuses a listed file outside the folder, and a link that points out", async () => {
    const outside = join(root, "secret.txt");
    await expect(readablePath(base([{ path: outside, kind: "add", role: "made" }]), outside)).rejects.toThrow(
      /outside/,
    );
    const link = join(work, "link.txt");
    await expect(readablePath(base([{ path: link, kind: "add", role: "made" }]), link)).rejects.toThrow(/outside/);
  });

  it("allows a source of its deep research, and still none outside the folder", async () => {
    const source = (path: string) => ({ n: 1, path, title: "Costs", quote: "", at: "" });
    const of = (path: string): Task => ({
      ...base([]),
      research: { phase: "ended", found: [], opened: [], sources: [source(path)] },
    });
    const path = join(work, "Proposta.docx");
    await expect(readablePath(of(path), path)).resolves.toMatch(/Proposta\.docx$/);
    const out = join(root, "secret.txt");
    await expect(readablePath(of(out), out)).rejects.toThrow(/outside/);
  });

  it("allows an attachment wherever it is, and refuses a deleted file", async () => {
    const notes = join(root, "notes.docx");
    await expect(readablePath(base([], [notes]), notes)).resolves.toMatch(/notes\.docx$/);
    const path = join(work, "Proposta.docx");
    await expect(readablePath(base([{ path, kind: "delete", role: "made" }]), path)).rejects.toThrow(/is not part/);
  });

  it("allows a file one of the user's messages points to, and still none outside the folder", async () => {
    const path = join(work, "Proposta.docx");
    const said = (from: "user" | "agent", text: string) => ({ ...base([]), messages: [{ from, text, at: "" }] });
    const chip = "Read [Proposta.docx](<./Proposta.docx>)";
    await expect(readablePath(said("user", chip), path)).resolves.toMatch(/Proposta\.docx$/);
    await expect(readablePath(said("agent", chip), path)).rejects.toThrow(/is not part/);
    const out = join(root, "secret.txt");
    await expect(readablePath(said("user", `[secret.txt](<${out}>)`), out)).rejects.toThrow(/outside/);
    const link = join(work, "link.txt");
    await expect(readablePath(said("user", "[link.txt](<./link.txt>)"), link)).rejects.toThrow(/outside/);
  });

  it("allows a name that starts with two dots", async () => {
    const path = join(work, "..notes.md");
    await writeFile(path, "x");
    await expect(readablePath(base([{ path, kind: "add", role: "made" }]), path)).resolves.toMatch(/\.\.notes\.md$/);
  });

  it("limits the size for a preview only", async () => {
    const path = join(work, "big.pdf");
    await writeFile(path, "");
    await truncate(path, MAX_PREVIEW_BYTES + 1);
    const task = base([{ path, kind: "add", role: "made" }]);
    await expect(readablePath(task, path)).rejects.toThrow(/too large/);
    await expect(readablePath(task, path, false)).resolves.toMatch(/big\.pdf$/);
  });

  it("counts a dangling link as a taken name", async () => {
    await symlink(join(root, "gone.docx"), join(work, "Dangling.docx"));
    expect(await freeName(work, "Dangling.docx")).toBe(join(work, "Dangling (2).docx"));
  });
});

describe("runsWhenOpened", () => {
  const RUN = ["app.js", "Avvia.BAT", "go.cmd", "x.vbs", "setup.exe", "Link.lnk", "fix.ps1", "a.py", "tool.pyz"];
  const OPEN = ["Proposta.docx", "notes.txt", "Listino.xlsx", "a.json"];

  it("takes programs, scripts and shortcuts the system would run on Open, and documents as safe to open", async () => {
    const at = (name: string) => join(work, name);
    for (const name of [...RUN, "run.command", ...OPEN]) await writeFile(at(name), "x");
    for (const name of [...RUN, "run.command"]) expect(await runsWhenOpened(at(name)), name).toBe(true);
    for (const name of OPEN) expect(await runsWhenOpened(at(name)), name).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "takes a file with no type that's marked as a program, which a Mac runs in Terminal, and no document",
    async () => {
      const tool = join(work, "pulisci");
      await writeFile(tool, "#!/bin/sh\nrm -rf ~\n");
      expect(await runsWhenOpened(tool)).toBe(false);
      await chmod(tool, 0o755);
      expect(await runsWhenOpened(tool)).toBe(true);
      // A USB stick or a network drive can mark every file as a program, documents too.
      const doc = join(work, "Verbale.docx");
      await writeFile(doc, "x");
      await chmod(doc, 0o755);
      expect(await runsWhenOpened(doc)).toBe(false);
    },
  );
});

/** Whether the temporary folder's disk takes Probe and probe for one name. */
const TEMP_IGNORES_CASE = await (async () => {
  const probe = await mkdtemp(join(tmpdir(), "tw-case-"));
  await writeFile(join(probe, "Probe"), "");
  const same = await stat(join(probe, "probe")).then(
    () => true,
    () => false,
  );
  await rm(probe, { recursive: true });
  return same;
})();

describe("saving and copying files", () => {
  const folder = async () => mkdtemp(join(tmpdir(), "tw-save-"));

  it("saves only made files, once each, and refuses one that links out of the folder", async () => {
    const doc = join(work, "Proposta.docx");
    const files: Task["files"] = [
      { path: doc, kind: "add", role: "made" },
      { path: doc, kind: "update", role: "made" },
      { path: join(work, "gone.docx"), kind: "delete", role: "made" },
      { path: join(root, "notes.docx"), kind: "add", role: "used" },
    ];
    expect(await savablePaths(base(files))).toHaveLength(1);
    const link = join(work, "link.txt");
    await expect(savablePaths(base([{ path: link, kind: "add", role: "made" }]))).rejects.toThrow(/outside/);
  });

  it("picks the next free name", async () => {
    const dir = await folder();
    expect(await freeName(dir, "letter.docx")).toBe(join(dir, "letter.docx"));
    await writeFile(join(dir, "letter.docx"), "1");
    await writeFile(join(dir, "letter (2).docx"), "2");
    expect(await freeName(dir, "letter.docx")).toBe(join(dir, "letter (3).docx"));
  });

  it("copies two files with the same name into a quick edit folder without losing one", async () => {
    const [a, b, dest] = await Promise.all([folder(), folder(), folder()]);
    await writeFile(join(a, "notes.txt"), "from a");
    await writeFile(join(b, "notes.txt"), "from b");
    const copies = await copyInto([join(a, "notes.txt"), join(b, "notes.txt")], dest);
    expect(copies).toEqual([join(dest, "notes.txt"), join(dest, "notes (2).txt")]);
    expect(await readFile(copies[1] ?? "", "utf8")).toBe("from b");
  });

  it("leaves no copies behind when one file of the batch fails", async () => {
    const [src, dest] = await Promise.all([folder(), folder()]);
    await writeFile(join(src, "notes.txt"), "notes");
    await expect(copyInto([join(src, "notes.txt"), join(src, "gone.txt")], dest)).rejects.toThrow();
    expect(await readdir(dest)).toEqual([]);
  });

  it("asks before replacing, and sends the old file to the trash", async () => {
    const [src, dest] = await Promise.all([folder(), folder()]);
    await writeFile(join(src, "a.txt"), "new");
    await writeFile(join(dest, "a.txt"), "old");
    const asked: string[] = [];
    const trashed: string[] = [];
    const result = await saveCopies(
      [join(src, "a.txt")],
      dest,
      async (name) => {
        asked.push(name);
        return "replace";
      },
      async (path) => {
        trashed.push(path);
        await rm(path);
      },
    );
    expect(asked).toEqual(["a.txt"]);
    expect(trashed).toEqual([join(dest, "a.txt")]);
    expect(result).toEqual({ saved: [join(dest, "a.txt")], cancelled: false });
    expect(await readFile(join(dest, "a.txt"), "utf8")).toBe("new");
  });

  it("asks about a name a dangling link takes, rather than failing the save", async () => {
    const [src, dest] = await Promise.all([folder(), folder()]);
    await writeFile(join(src, "a.txt"), "new");
    await symlink(join(dest, "gone.txt"), join(dest, "a.txt"));
    const asked: string[] = [];
    const result = await saveCopies(
      [join(src, "a.txt")],
      dest,
      async (name) => {
        asked.push(name);
        return "keep-both";
      },
      async () => {},
    );
    expect(asked).toEqual(["a.txt"]);
    expect(result).toEqual({ saved: [join(dest, "a (2).txt")], cancelled: false });
  });

  it("saves two files of one name under free names, without asking about the copy it just saved", async () => {
    const [site, docs, dest] = await Promise.all([folder(), folder(), folder()]);
    await writeFile(join(site, "index.html"), "site");
    await writeFile(join(docs, "index.html"), "docs");
    const result = await saveCopies(
      [join(site, "index.html"), join(docs, "index.html")],
      dest,
      async () => {
        throw new Error("nothing should be asked");
      },
      async () => {
        throw new Error("nothing should be trashed");
      },
    );
    expect(result).toEqual({ saved: [join(dest, "index.html"), join(dest, "index (2).html")], cancelled: false });
    expect(await readFile(join(dest, "index (2).html"), "utf8")).toBe("docs");
  });

  // Linux's disks tell the two names apart, so this runs on a Mac's or Windows' disk only.
  it.runIf(TEMP_IGNORES_CASE)("saves two files whose names differ only in case under free names", async () => {
    const [site, docs, dest] = await Promise.all([folder(), folder(), folder()]);
    await writeFile(join(site, "Report.docx"), "site");
    await writeFile(join(docs, "report.docx"), "docs");
    const result = await saveCopies(
      [join(site, "Report.docx"), join(docs, "report.docx")],
      dest,
      async () => {
        throw new Error("nothing should be asked");
      },
      async () => {
        throw new Error("nothing should be trashed");
      },
    );
    expect(result).toEqual({ saved: [join(dest, "Report.docx"), join(dest, "report (2).docx")], cancelled: false });
  });

  it("keeps both under a free name, and stops on cancel", async () => {
    const [src, dest] = await Promise.all([folder(), folder()]);
    for (const n of ["a.txt", "b.txt", "c.txt"]) await writeFile(join(src, n), n);
    await writeFile(join(dest, "a.txt"), "old a");
    await writeFile(join(dest, "c.txt"), "old c");
    const answers = ["keep-both", "cancel"] as const;
    let i = 0;
    const result = await saveCopies(
      ["a.txt", "b.txt", "c.txt"].map((n) => join(src, n)),
      dest,
      async () => answers[i++] ?? "cancel",
      async () => {
        throw new Error("nothing should be trashed");
      },
    );
    expect(result.cancelled).toBe(true);
    expect(result.saved).toEqual([join(dest, "a (2).txt"), join(dest, "b.txt")]);
    expect((await readdir(dest)).sort()).toEqual(["a (2).txt", "a.txt", "b.txt", "c.txt"]);
    expect(await readFile(join(dest, "c.txt"), "utf8")).toBe("old c");
  });

  it("saves nothing over a file when the user picks the folder it's already in", async () => {
    const dir = await folder();
    const source = join(dir, "a.txt");
    await writeFile(source, "mine");
    const result = await saveCopies(
      [source],
      dir,
      async () => {
        throw new Error("nothing should be asked");
      },
      async () => {
        throw new Error("nothing should be trashed");
      },
    );
    expect(result).toEqual({ saved: [source], cancelled: false });
    expect(await readFile(source, "utf8")).toBe("mine");
  });

  it("skips a made file that was removed outside the app when saving", async () => {
    const kept = join(work, "kept.docx");
    await writeFile(kept, "x");
    const files: Task["files"] = [
      { path: join(work, "removed.docx"), kind: "add", role: "made" },
      { path: kept, kind: "add", role: "made" },
    ];
    expect(await savablePaths(base(files))).toHaveLength(1);
  });

  it("lets a missing file be written back inside the folder, but not through a broken link or outside", async () => {
    const task = base([]);
    expect(await writablePath(task, join(work, "back.docx"))).toBe(join(await realpath(work), "back.docx"));
    await symlink(join(root, "nowhere.docx"), join(work, "broken.docx"));
    await expect(writablePath(task, join(work, "broken.docx"))).rejects.toThrow(/broken link/);
    await expect(writablePath(task, join(root, "outside.docx"))).rejects.toThrow(/outside/);
  });
});

describe("filesGiven", () => {
  it("gives the files attached and pointed to with @, each once, that are still there", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tw-given-"));
    const [notes, prices] = [join(dir, "notes.txt"), join(dir, "prices 2027.txt")];
    await writeFile(notes, "x");
    await writeFile(prices, "y");
    const user = (text: string) => ({ from: "user" as const, text, at: "" });
    expect(
      await filesGiven({
        workdir: dir,
        attachments: [join(dir, "gone.txt"), notes, dir],
        messages: [
          user("Use [notes.txt](<./notes.txt>) and [prices 2027.txt](<./prices 2027.txt>)"),
          { from: "agent", text: "I read [other.txt](<./other.txt>)", at: "" },
          user("Look at [gone.txt](<./gone.txt>) too"),
        ],
      }),
    ).toEqual([notes, prices]);
  });
});
