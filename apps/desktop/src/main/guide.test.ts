/** @vitest-environment node */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChangelogEntry } from "../renderer/src/lib/changelog";
import { DEFAULT_SETTINGS } from "../shared/model";
import { newsText, writeGuide } from "./guide";

let root: string;
let articles: string;
let folder: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "tw-guide-"));
  articles = join(root, "resources", "guide");
  folder = join(root, "data", "guide");
  for (const lang of ["it", "en"]) await mkdir(join(articles, lang), { recursive: true });
  for (const id of ["restore", "jobs"])
    for (const lang of ["it", "en"]) await writeFile(join(articles, lang, `${id}.md`), `# ${id}\n`);
});
afterEach(() => rm(root, { recursive: true, force: true }));

const about = { language: "en" as const, platform: "linux", version: "0.2.2-dev", settings: DEFAULT_SETTINGS };
const written = async (over: Partial<Parameters<typeof writeGuide>[2]> = {}) => {
  const guide = await writeGuide(articles, folder, { ...about, ...over });
  return { guide, index: await readFile(guide.index, "utf8"), news: await readFile(join(folder, "news.md"), "utf8") };
};

describe("the guide's list for the AI", () => {
  it("names each article that's there by its title and its file, in the user's language, and What's new", async () => {
    const { guide, index } = await written({ language: "it" });
    expect(index).toContain(`- Ripristinare un file o una cartella: ${join(articles, "it", "restore.md")} (`);
    expect(index).not.toContain("Provare una skill");
    // A group whose articles are all missing leaves no empty heading.
    expect(index).not.toContain("## Privacy e sicurezza");
    expect(index).toContain(join(folder, "news.md"));
    expect(guide.folders).toEqual([articles, folder]);
  });

  it("keeps one path whatever changes, with what holds for this user inside", async () => {
    const linux = await written();
    expect(linux.index).toContain("`mod` is Ctrl");
    expect(linux.index).toContain("This one is {linux}");
    expect(linux.index).toContain('at "Beginner"');
    expect(linux.index).toContain('doesn\'t see now: "Jobs", "Board"');
    expect(linux.index).toContain("Settings > Level and sections");
    const mac = await written({ platform: "darwin", settings: { level: "expert", sections: {} } });
    expect(mac.guide.index).toBe(linux.guide.index);
    expect(mac.index).toContain("`mod` is ⌘");
    expect(mac.index).toContain("This one is {mac}");
    expect(mac.index).not.toContain("doesn't see now");
    expect((await written({ platform: "win32" })).index).toContain("This one is {windows}");
  });

  it("leaves what holds for the task that started last when two start together", async () => {
    // The first one's articles take longer to list: 300 more files are there.
    for (let i = 0; i < 300; i++) await writeFile(join(articles, "en", `extra-${i}.md`), "");
    for (let round = 0; round < 5; round++) {
      await Promise.all([
        writeGuide(articles, folder, about),
        writeGuide(articles, folder, { ...about, language: "it" }),
      ]);
      expect(await readFile(join(folder, "guide.md"), "utf8")).toContain("Ripristinare un file o una cartella");
      expect(await readFile(join(folder, "news.md"), "utf8")).toContain("# Novità");
    }
  });

  it("still gives What's new when no article is there, and leaves nothing half written", async () => {
    await rm(articles, { recursive: true });
    const { index } = await written();
    expect(index).toContain("## What's new");
    expect(index).not.toContain("restore.md");
    expect((await readdir(folder)).sort()).toEqual(["guide.md", "news.md"]);
  });

  it("can be written by several tasks at once", async () => {
    const all = await Promise.all(Array.from({ length: 8 }, () => written()));
    expect(new Set(all.map((w) => w.index)).size).toBe(1);
    expect((await readdir(folder)).sort()).toEqual(["guide.md", "news.md"]);
  });
});

describe("What's new for the AI", () => {
  const entry = (version: string): ChangelogEntry => ({
    version,
    items: { en: [`In ${version}`], it: [`Nella ${version}`] },
  });

  it("has the user's language and no version they don't have yet", () => {
    const text = newsText([entry("0.3.0-dev"), entry("0.2.2-dev"), entry("0.2.1-dev")], "0.2.2-dev", "it");
    expect(text).toBe("# Novità\n\n## 0.2.2-dev\n\n- Nella 0.2.2-dev\n\n## 0.2.1-dev\n\n- Nella 0.2.1-dev\n");
  });

  it("keeps to the newest versions", () => {
    const text = newsText(
      Array.from({ length: 30 }, (_, i) => entry(`0.0.${i + 1}-dev`)),
      "0.0.30-dev",
      "en",
    );
    expect(text).toContain("## 0.0.30-dev");
    expect(text).toContain("## 0.0.21-dev");
    expect(text).not.toContain("## 0.0.20-dev");
  });
});
