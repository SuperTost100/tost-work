/**
 * A file the user pointed to with "@" in the task box. In the message it's a Markdown link with the file's name and, in
 * angle brackets, its path: `[prezzi 2027.xlsx](<./Clienti/prezzi 2027.xlsx>)`. The angle brackets let the path stand as
 * it is, spaces, accents and brackets included. The AI reads the same text, so nothing about the file is left to guess.
 *
 * In the box the path is whole, so a change of project can't make it another file. The main process writes it from the
 * task's folder when the message goes (`placeMentions`).
 */

/** A path as a chip writes it. Windows' backslashes would read as Markdown's escapes, and "/" works there too. */
export const slashed = (path: string): string =>
  /^(?:[A-Za-z]:[\\/]|\\\\)/.test(path) ? path.replaceAll("\\", "/") : path;

/** The file's own name, the last part of a chip's path. */
export const mentionName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** A whole path, or one from the task's folder, to something with a name. */
const PLACED = /^(?:\/|[A-Za-z]:\/|\.\/)/;
/** Whether a file can be a chip: a line break or another control character has no place in a link. */
export const canMention = (path: string): boolean =>
  PLACED.test(path) && mentionName(path) !== "" && !/\p{Cc}/u.test(path);

/** What would read as Markdown in the link's text. An underscore inside a word doesn't. */
const IN_NAME = /[\\`*[\]<>&~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;
/** In angle brackets only these mean something: the brackets, a backslash, and "&" where it starts a reference. */
const IN_PATH = /[\\<>]|&(?=#|[a-z0-9]+;)/gi;

/** A file's chip as the message holds it. */
export const mentionText = (path: string): string =>
  `[${mentionName(path).replace(IN_NAME, "\\$&")}](<${path.replace(IN_PATH, "\\$&")}>)`;

const unescaped = (text: string) => text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
/**
 * After its first bracket. The two parts match no character in more than one way, so a long text can't make the search
 * slow.
 */
const LINK = String.raw`((?:\\.|[^[\]\\\n])+)\]\(<((?:\\.|[^<>\\\n])+)>\)`;
/** A bracket with an odd number of backslashes before it is one the user typed. */
const CHIP = new RegExp(String.raw`\[(?<!(?:^|[^\\])(?:\\\\)*\\\[)${LINK}`, "g");
const ONLY = new RegExp(String.raw`^\[${LINK}`);

/** The path in a link a chip writes, or null for any other link: a chip's text is always its file's name. */
const pathIn = (name = "", address = ""): string | null => {
  const path = unescaped(address);
  return canMention(path) && mentionName(path) === unescaped(name) ? path : null;
};

/** The chip `text` starts with, if it starts with one. */
export function mentionAt(text: string): { raw: string; path: string } | null {
  const found = ONLY.exec(text);
  const path = found && pathIn(found[1], found[2]);
  return found && path !== null ? { raw: found[0], path } : null;
}

/** The message with each chip replaced by what `write` gives for its path. The rest of the text stays as it is. */
export const eachMention = (text: string, write: (path: string) => string): string =>
  text.replace(CHIP, (raw, name: string, address: string) => {
    const path = pathIn(name, address);
    return path === null ? raw : write(path);
  });

/** The paths of the chips in a message. */
export function mentionsIn(text: string): string[] {
  const paths: string[] = [];
  eachMention(text, (path) => {
    paths.push(path);
    return "";
  });
  return paths;
}

/** The message up to `at`, or up to the chip that `at` would cut in two. */
export function textBefore(text: string, at: number): string {
  let cut = at;
  text.replace(CHIP, (raw, _name: string, _address: string, start: number) => {
    if (start < at && start + raw.length > at) cut = start;
    return raw;
  });
  return text.slice(0, cut);
}

const root = (folder: string) => `${slashed(folder).replace(/\/+$/, "")}/`;
/** Whether a path climbs out of the folder it starts in, as a chip pasted from elsewhere could. */
const climbs = (path: string) => /(?:^|\/)\.\.(?:\/|$)/.test(path);

/** A chip's path, whole again: one from the task's folder gets the folder in front. */
export const wholePath = (path: string, folder: string): string =>
  path.startsWith("./") ? root(folder) + path.slice(2) : path;

/** The files the user pointed to in a task's messages, each once, by their whole paths. */
export const pointedIn = (messages: { from: string; text: string }[], folder: string): string[] => [
  ...new Set(
    messages.flatMap((m) => (m.from === "user" ? mentionsIn(m.text).map((path) => wholePath(path, folder)) : [])),
  ),
];

/**
 * The message as the task keeps it and the AI reads it: a file in the task's folder by its path from there, any other
 * by its whole path. `moved` are the files that went somewhere else with this message, as the originals of a quick edit
 * do, which works on copies: each chip then names the copy.
 */
export function placeMentions(text: string, folder: string, moved: [from: string, to: string][] = []): string {
  const places = new Map(moved.map(([from, to]) => [slashed(from), slashed(to)]));
  const inFolder = root(folder);
  return eachMention(text, (path) => {
    const now = places.get(path) ?? path;
    const inside = now.startsWith(inFolder) ? now.slice(inFolder.length) : "";
    return mentionText(inside && !climbs(inside) ? `./${inside}` : now);
  });
}
