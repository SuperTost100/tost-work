/**
 * What the task box's text has beside bold, italic and lists: the chips of files and skills, and the list that "/" and
 * "@" open (#228).
 */
import { remarkStringifyOptionsCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode, ResolvedPos } from "@milkdown/kit/prose/model";
import { type EditorState, Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $nodeSchema, $prose, $remark } from "@milkdown/kit/utils";
import { canMention, mentionAt, mentionName, mentionText } from "../../../shared/mention";
import { isSkillId, type SkillChip, skillAt, skillText } from "../../../shared/skillChip";
import type { BoxItem, BoxKind, BoxSource } from "../lib/boxList";

/** The parts of a Markdown tree a chip is read from and written to. */
interface MdNode {
  type: string;
  path?: string;
  skill?: SkillChip;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/** The link a chip is in the message (shared/mention.ts and skillChip.ts), read as a chip. Any other stays what it is. */
const readMentions = $remark("readMentions", () => () => (tree: unknown, file: { value?: unknown }) => {
  const text = String(file.value ?? "");
  const walk = (node: MdNode) => {
    node.children = node.children?.map((child) => {
      const { start, end } = child.position ?? {};
      if (child.type === "link" && start?.offset !== undefined && end?.offset !== undefined) {
        const source = text.slice(start.offset, end.offset);
        const file = mentionAt(source);
        if (file?.raw.length === source.length) return { type: "fileMention", path: file.path };
        const skill = skillAt(source);
        if (skill?.raw.length === source.length)
          return { type: "skillMention", skill: { id: skill.id, title: skill.title } };
      }
      walk(child);
      return child;
    });
  };
  walk(tree as MdNode);
});

/**
 * A file the user pointed to with "@": its name, as one piece the caret steps over. It holds the whole path, so another
 * project picked for the task can't make it another file.
 */
const mentionSchema = $nodeSchema("file_mention", () => ({
  group: "inline",
  inline: true,
  atom: true,
  // One press of an arrow key goes past it, instead of selecting it first.
  selectable: false,
  attrs: { path: { default: "", validate: "string" } },
  leafText: (node) => mentionName(String(node.attrs.path)),
  // From a copy of the box or of a sent message. The name shown always comes from the path.
  parseDOM: [
    {
      tag: "span[data-tw-file]",
      getAttrs: (dom) => {
        const path = dom.getAttribute("data-tw-file") ?? "";
        return canMention(path) ? { path } : false;
      },
    },
  ],
  toDOM: (node) => {
    const path = String(node.attrs.path);
    return ["span", { class: "mention", "data-tw-file": path, title: path }, mentionName(path)];
  },
  parseMarkdown: {
    match: (node) => node.type === "fileMention",
    runner: (state, node, type) => void state.addNode(type, { path: node.path }),
  },
  toMarkdown: {
    match: (node) => node.type.name === "file_mention",
    runner: (state, node) => void state.addNode("fileMention", undefined, undefined, { path: node.attrs.path }),
  },
}));

/** A skill the user picked with "/": its title, as one piece like a file's chip. It holds the skill's folder name. */
export const skillSchema = $nodeSchema("skill_mention", () => ({
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  attrs: { id: { default: "", validate: "string" }, title: { default: "", validate: "string" } },
  leafText: (node) => String(node.attrs.title),
  // From a copy of the box or of a sent message. The main process checks the skill when the message goes.
  parseDOM: [
    {
      tag: "span[data-tw-skill]",
      getAttrs: (dom) => {
        const id = dom.getAttribute("data-tw-skill") ?? "";
        return isSkillId(id) ? { id, title: dom.textContent?.trim() || id } : false;
      },
    },
  ],
  toDOM: (node) => ["span", { class: "mention skill", "data-tw-skill": String(node.attrs.id) }, node.attrs.title],
  parseMarkdown: {
    match: (node) => node.type === "skillMention",
    runner: (state, node, type) => void state.addNode(type, { ...(node.skill as SkillChip) }),
  },
  toMarkdown: {
    match: (node) => node.type.name === "skill_mention",
    runner: (state, node) => void state.addNode("skillMention", undefined, undefined, { skill: node.attrs }),
  },
}));

const CHIPS = new Set(["file_mention", "skill_mention"]);

/**
 * Keeps bold and italic off the chips: "**" right after a link and before a letter wouldn't read back as the end of the
 * bold.
 */
const plainMentions = $prose(
  () =>
    new Plugin({
      appendTransaction: (trs, _old, state) => {
        if (!trs.some((tr) => tr.docChanged)) return null;
        const tr = state.tr;
        state.doc.descendants((node, pos) => {
          if (CHIPS.has(node.type.name) && node.marks.length) tr.removeMark(pos, pos + node.nodeSize);
        });
        return tr.docChanged ? tr : null;
      },
    }),
);

export const mentionPlugins = [readMentions, mentionSchema, skillSchema, plainMentions].flat();

/**
 * Writes a chip as its link. Text just before it can't become part of it: a "!" there would make it an image.
 * `skillLabel` is what a screen reader hears for a skill's chip.
 */
export function writeMentions(ctx: Ctx, skillLabel: (title: string) => string): void {
  const peek = () => "[";
  const fileMention = Object.assign((node: MdNode) => mentionText(node.path ?? ""), { peek });
  const skillMention = Object.assign((node: MdNode) => (node.skill ? skillText(node.skill) : ""), { peek });
  ctx.update(remarkStringifyOptionsCtx, (o) => ({
    ...o,
    handlers: { ...o.handlers, fileMention, skillMention } as typeof o.handlers,
  }));
  ctx.update(skillSchema.key, (schema) => (c) => ({
    ...schema(c),
    // The role is what lets the label stand for the text.
    toDOM: ({ attrs: { id, title } }) => [
      "span",
      { class: "mention skill", "data-tw-skill": id, role: "img", "aria-label": skillLabel(title) },
      title,
    ],
  }));
}

/** The open list: which one, where its "/" or "@" is, what's typed after it, and the item lit, null for the first. */
export interface OpenList {
  kind: BoxKind;
  from: number;
  query: string;
  active: string | null;
}

export const listKey = new PluginKey<OpenList | null>("boxList");

/** Past this many characters it's a text that starts with "/" or "@", not a search. */
const QUERY_MAX = 60;

/** Whether a word starts here: at the start of the box, of a line or of a list's item, and after a space. */
function startsWord($pos: ResolvedPos): boolean {
  const before = $pos.nodeBefore;
  return !before || (before.isText ? /\s$/.test(before.text ?? "") : before.type.name === "hardbreak");
}

/**
 * What's typed after the list's "/" or "@", up to the caret. Null once it's no search any more: the caret left it, the
 * sign is gone, a space or a second sign follows it, or a new line or a chip came in between.
 */
function queryAt(state: EditorState, kind: BoxKind, from: number): string | null {
  const { empty, head, $head } = state.selection;
  if (!empty || from < $head.start() || head <= from) return null;
  const typed = state.doc.textBetween(from, head, "\n", "\n");
  const query = typed.slice(1);
  const ended = /^\s|\n/.test(query) || query.includes(kind) || query.length > QUERY_MAX;
  return typed.startsWith(kind) && !ended ? query : null;
}

/** The item Enter takes: the one lit, or the first when none is or it's no longer listed. */
export const litItem = (items: BoxItem[], active: string | null): BoxItem | undefined =>
  items.find((item) => item.id === active) ?? items[0];

/** Closes the list and leaves the text as typed. */
export function closeList(view: EditorView): void {
  if (listKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(listKey, null));
}

/** Lights an item, as the arrows and the pointer do. */
export function lightItem(view: EditorView, id: string): void {
  const open = listKey.getState(view.state);
  if (open && open.active !== id) view.dispatch(view.state.tr.setMeta(listKey, { ...open, active: id }));
}

/** The chip an item puts in the text, if it does. */
function chipOf({ doc, schema }: EditorState, { path, skill }: BoxItem): ProseNode | null | undefined {
  if (path !== undefined) return schema.nodes.file_mention?.create({ path });
  if (!skill) return null;
  let there = false;
  doc.descendants((node) => {
    if (node.type.name === "skill_mention" && node.attrs.id === skill.id) there = true;
  });
  return there ? null : schema.nodes.skill_mention?.create({ ...skill });
}

/**
 * Takes an item: the sign and what was typed after it leave the text, and the item does its job. A file or a skill goes
 * in their place, with a space after it, except a skill that's in the text already. Undo brings back what was typed.
 */
export function chooseItem(view: EditorView, item: BoxItem): void {
  const open = listKey.getState(view.state);
  if (!open) return;
  const { state } = view;
  const { head } = state.selection;
  const tr = closeHistory(state.tr).setMeta(listKey, null);
  const chip = chipOf(state, item);
  if (chip) {
    const after = state.doc.resolve(head).nodeAfter;
    const spaced = after?.isText && /^\s/.test(after.text ?? "");
    const pieces: ProseNode[] = spaced ? [chip] : [chip, state.schema.text(" ")];
    tr.replaceWith(open.from, head, pieces);
    tr.setSelection(TextSelection.create(tr.doc, open.from + chip.nodeSize + 1));
  } else tr.delete(open.from, head);
  view.dispatch(tr.scrollIntoView());
  // What's typed next is a step of its own for Undo, however soon it comes.
  view.dispatch(closeHistory(view.state.tr));
  item.run?.();
}

/**
 * Tab alone, which takes the item lit in the "/" and "@" lists as Enter does. With Shift or another key it goes on
 * moving the focus.
 */
export const takesWithTab = (event: KeyboardEvent): boolean =>
  event.key === "Tab" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;

/**
 * The keys while the list is open: Up and Down move, Enter and Tab take the item, and Escape closes it. In a list that
 * has none, Enter just closes it and Tab moves the focus. Enter never sends from here, with Ctrl or ⌘ neither.
 */
export function listKeys(view: EditorView, event: KeyboardEvent, source: BoxSource | undefined): boolean {
  const open = listKey.getState(view.state);
  if (!open || !source || event.isComposing) return false;
  const { items } = source(open.kind, open.query);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (!items.length || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return false;
    const at = items.findIndex((item) => item === litItem(items, open.active));
    const next = items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length];
    if (next) lightItem(view, next.id);
    return true;
  }
  if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
    const item = litItem(items, open.active);
    if (item) chooseItem(view, item);
    else closeList(view);
    return true;
  }
  if (takesWithTab(event)) {
    const item = litItem(items, open.active);
    if (item) chooseItem(view, item);
    return item !== undefined;
  }
  if (event.key === "Escape") {
    // Only the list closes, not something the box is in.
    event.stopPropagation();
    closeList(view);
    return true;
  }
  return false;
}

/**
 * The list "/" and "@" open where a word starts. It only follows what's typed: the characters are in the text all along,
 * so closing it changes nothing. `source` gives what to list, or undefined in a box without a list.
 */
export const listPlugin = (
  source: () => BoxSource | undefined,
  show: (open: OpenList | null) => void,
  opened: (kind: BoxKind) => void,
) =>
  $prose(
    () =>
      new Plugin<OpenList | null>({
        key: listKey,
        state: {
          init: () => null,
          apply: (tr, prev, _old, state) => {
            const set = tr.getMeta(listKey) as OpenList | null | undefined;
            if (set !== undefined) return set;
            if (!prev || (!tr.docChanged && !tr.selectionSet)) return prev;
            const from = tr.mapping.map(prev.from);
            const query = queryAt(state, prev.kind, from);
            if (query === null) return null;
            if (closesAt(source(), prev.kind, query)) return null;
            return { kind: prev.kind, from, query, active: query === prev.query ? prev.active : null };
          },
        },
        view: () => ({ update: (view) => show(listKey.getState(view.state) ?? null) }),
        props: {
          handleTextInput: (view, from, to, text) => {
            if ((text !== "/" && text !== "@") || !source() || !view.editable || view.composing) return false;
            if (!startsWord(view.state.doc.resolve(from))) return false;
            view.dispatch(
              view.state.tr.insertText(text, from, to).setMeta(listKey, { kind: text, from, query: "", active: null }),
            );
            opened(text);
            return true;
          },
          handleDOMEvents: {
            blur: (view) => {
              closeList(view);
              return false;
            },
          },
        },
      }),
  );

/** Nothing matches and a space came after, so it isn't a search. While files are still being read, it waits for them. */
export function closesAt(source: BoxSource | undefined, kind: BoxKind, query: string): boolean {
  if (!/\s/.test(query)) return false;
  const list = source?.(kind, query);
  return !list || (!list.items.length && !list.loading);
}
