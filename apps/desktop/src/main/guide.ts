import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CHANGELOG, type ChangelogEntry, shownEntries } from "../renderer/src/lib/changelog";
import { GUIDE_GROUPS } from "../shared/guide";
import { type Language, translate } from "../shared/i18n";
import { type Level, SECTION_LEVEL, type SectionKey, type Settings, sectionOn } from "../shared/model";

/** What a run knows of the app's guide (#222). */
export interface GuideForAi {
  /** The file the AI opens first: the list of articles, each with its own file, and What's new. */
  index: string;
  /** The folders the guide's files are in, to tell a read of one from any other. */
  folders: string[];
}

/** The versions of What's new the AI gets, the newest ones: the whole list takes more than 9,000 tokens. */
const NEWS_VERSIONS = 10;

const SECTION_NAME = { skills: "nav.skills", quickEdit: "quick.title", jobs: "nav.jobs", board: "nav.board" } as const;
const SYSTEM: Record<string, string> = { darwin: "mac", win32: "windows" };

interface About {
  language: Language;
  platform: string;
  version: string;
  settings: Pick<Settings, "level" | "sections">;
}

/**
 * The list the AI reads first. It holds what depends on this user, so the articles stay as they're written: which keys
 * their computer has, their level and the sections they have off. `there` are the articles whose file exists.
 */
export function guideIndex(articles: string, news: string, there: Set<string>, about: About): string {
  const { language, platform, settings, version } = about;
  const system = SYSTEM[platform] ?? "linux";
  const keys = system === "mac" ? "`mod` is ⌘, `shift` is ⇧" : "`mod` is Ctrl, `shift` is Shift";
  const level = (l: Level) => `"${translate(language, `level.${l}`)}"`;
  const off = (Object.keys(SECTION_LEVEL) as SectionKey[]).filter((key) => !sectionOn(settings, key));
  const at = `${translate(language, "nav.settings")} > ${translate(language, "settings.level")}`;
  const groups = GUIDE_GROUPS.flatMap((group) => {
    const lines = group.articles
      .filter((a) => there.has(a.id))
      .map((a) => `- ${a.title[language]}: ${join(articles, language, `${a.id}.md`)} (${a.find[language]})`);
    return lines.length ? [`## ${group.name[language]}\n\n${lines.join("\n")}`] : [];
  });
  return `${[
    "# The guide of Tost Work",
    [
      "Each article below has its title, its file and the words people look it up with. Open the one that answers the question, or two when it takes both. If none fits, say that the guide doesn't cover it.",
      "",
      "How to read an article:",
      `- Bold words are names on the user's screen. Write them as they are, also when you answer in another language.`,
      `- Keys: on this computer ${keys}. Write them that way, such as ${system === "mac" ? "⌘K" : "Ctrl+K"} for \`mod K\`.`,
      `- A line that starts with {mac}, {windows} or {linux} is only for that system. This one is {${system}}.`,
      `- A line that starts with {intermediate}, {advanced} or {expert} is only for people at that level or above. This user is at ${level(settings.level)}.`,
      "- Figures and links are for the app's own page. Leave figures out, and write a link's words without the link.",
      off.length
        ? `- Sections this user doesn't see now: ${off.map((key) => `"${translate(language, SECTION_NAME[key])}"`).join(", ")}. If the answer needs one, say first that it turns on in ${at}.`
        : "",
    ]
      .filter((line, i) => line || i === 1)
      .join("\n"),
    ...groups,
    `## ${translate(language, "news.title")}\n\n- What changed in each version, the newest first: ${news} (this computer has ${version})`,
  ].join("\n\n")}\n`;
}

/** What's new as the app shows it, in the user's language: the entries of its own stage, up to its version. */
export function newsText(entries: ChangelogEntry[], version: string, language: Language): string {
  const shown = shownEntries(entries, version).slice(0, NEWS_VERSIONS);
  return `${[
    `# ${translate(language, "news.title")}`,
    ...shown.map((e) => `## ${e.version}\n\n${e.items[language].map((line) => `- ${line}`).join("\n")}`),
  ].join("\n\n")}\n`;
}

/** Writes a file whole, and only when its text changed, so a task that's reading it never finds half of it. */
async function writeWhole(path: string, text: string): Promise<void> {
  const before = await readFile(path, "utf8").catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (before === text) return;
  const part = `${path}.part`;
  try {
    await writeFile(part, text);
    await rename(part, path);
  } catch (err) {
    await rm(part, { force: true });
    throw err;
  }
}

let writing: Promise<unknown> = Promise.resolve();

/**
 * Writes the list and What's new into `folder`, before each run, and returns where they are. The list keeps one path,
 * so a conversation that goes on finds what holds now: another language, another level, or articles that moved with an
 * update, as an AppImage's do at every start. Tasks that start together write one after the other, so what's left is
 * what held for the last one. An article whose file isn't there is left out of the list.
 */
export function writeGuide(articles: string, folder: string, about: About): Promise<GuideForAi> {
  const write = () => writeNow(articles, folder, about);
  const written = writing.then(write, write);
  writing = written;
  return written;
}

async function writeNow(articles: string, folder: string, about: About): Promise<GuideForAi> {
  const names = await readdir(join(articles, about.language)).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return [];
    throw err;
  });
  const there = new Set(names.filter((name) => name.endsWith(".md")).map((name) => name.slice(0, -".md".length)));
  const index = join(folder, "guide.md");
  const news = join(folder, "news.md");
  await mkdir(folder, { recursive: true });
  await writeWhole(news, newsText(CHANGELOG, about.version, about.language));
  await writeWhole(index, guideIndex(articles, news, there, about));
  return { index, folders: [articles, folder] };
}
