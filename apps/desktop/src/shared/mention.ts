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

/** Text that Markdown reads as it is, within a line. */
export const plainWords = (text: string): string => text.replace(IN_NAME, "\\$&");
/** The link a chip is in the message, a file's or a skill's (skillChip.ts). */
export const chipLink = (name: string, address: string): string =>
  `[${plainWords(name)}](<${address.replace(IN_PATH, "\\$&")}>)`;

/** A file's chip as the message holds it. */
export const mentionText = (path: string): string => chipLink(mentionName(path), path);

const unescaped = (text: string) => text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
/**
 * After its first bracket. The two parts match no character in more than one way, so a long text can't make the search
 * slow.
 */
const LINK = String.raw`((?:\\.|[^[\]\\\n])+)\]\(<((?:\\.|[^<>\\\n])+)>\)`;
/** A bracket with an odd number of backslashes before it is one the user typed. */
const CHIP = new RegExp(String.raw`\[(?<!(?:^|[^\\])(?:\\\\)*\\\[)${LINK}`, "g");
const ONLY = new RegExp(String.raw`^\[${LINK}`);

/** The link written as a chip's that `text` starts with, if it starts with one. */
export function chipLinkAt(text: string): { raw: string; name: string; address: string } | null {
  const [raw, name = "", address = ""] = ONLY.exec(text) ?? [];
  return raw === undefined ? null : { raw, name: unescaped(name), address: unescaped(address) };
}

/** The message with each link written as a chip's replaced by what `write` gives, or left as it is for null. */
export const eachChipLink = (text: string, write: (name: string, address: string) => string | null): string =>
  text.replace(CHIP, (raw, name: string, address: string) => write(unescaped(name), unescaped(address)) ?? raw);

/** Whether a link is a file's chip: its text is always its file's name. */
const isMention = (name: string, path: string): boolean => canMention(path) && mentionName(path) === name;

/** The chip `text` starts with, if it starts with one. */
export function mentionAt(text: string): { raw: string; path: string } | null {
  const found = chipLinkAt(text);
  return found && isMention(found.name, found.address) ? { raw: found.raw, path: found.address } : null;
}

/** The message with each chip replaced by what `write` gives for its path. The rest of the text stays as it is. */
export const eachMention = (text: string, write: (path: string) => string): string =>
  eachChipLink(text, (name, path) => (isMention(name, path) ? write(path) : null));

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
