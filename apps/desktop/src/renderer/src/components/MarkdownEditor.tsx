import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  editorViewOptionsCtx,
  parserCtx,
  remarkStringifyOptionsCtx,
  rootCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { history } from "@milkdown/kit/plugin/history";
import {
  blockContainerTypes,
  bulletListAttr,
  bulletListKeymap,
  bulletListSchema,
  commonmark,
  docSchema,
  emphasisAttr,
  emphasisKeymap,
  emphasisSchema,
  hardbreakAttr,
  hardbreakClearMarkPlugin,
  hardbreakFilterNodes,
  hardbreakFilterPlugin,
  hardbreakSchema,
  headingAttr,
  headingSchema,
  inlineNodesCursorPlugin,
  liftFirstListItemCommand,
  liftListItemCommand,
  listItemAttr,
  listItemKeymap,
  listItemSchema,
  orderedListAttr,
  orderedListKeymap,
  orderedListSchema,
  paragraphAttr,
  paragraphSchema,
  remarkAddOrderInListPlugin,
  remarkInlineLinkPlugin,
  remarkLineBreak,
  remarkMarker,
  remarkUnsupportedPlugin,
  sinkListItemCommand,
  splitListItemCommand,
  strongAttr,
  strongKeymap,
  strongSchema,
  syncListOrderPlugin,
  textSchema,
  toggleEmphasisCommand,
  toggleStrongCommand,
  wrapInBulletListCommand,
  wrapInOrderedListCommand,
} from "@milkdown/kit/preset/commonmark";
import { extendListItemSchemaForTask, gfm, toggleStrikethroughCommand } from "@milkdown/kit/preset/gfm";
import { setBlockType } from "@milkdown/kit/prose/commands";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import { type Node as ProseNode, type ResolvedPos, type Schema, Slice } from "@milkdown/kit/prose/model";
import { liftListItem, splitListItem, wrapInList } from "@milkdown/kit/prose/schema-list";
import { type Command, type EditorState, Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { canJoin, findWrapping } from "@milkdown/kit/prose/transform";
import { Decoration, DecorationSet, type EditorView, type MarkViewConstructor } from "@milkdown/kit/prose/view";
import { $inputRule, $prose, $remark, callCommand, replaceAll } from "@milkdown/kit/utils";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import type { BoxKind, BoxSource } from "@/lib/boxList";
import { fold } from "@/lib/fold";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import { type DraftMark, lineKey, moveMarks, placedMarks } from "../../../shared/draftMarks";
import type { MessageKey } from "../../../shared/i18n";
import { BoxList } from "./BoxList";
import { keepWebLink } from "./Preview";
import {
  chooseItem,
  closeList,
  closesAt,
  lightItem,
  listKey,
  listKeys,
  listPlugin,
  litItem,
  mentionPlugins,
  type OpenList,
  takesWithTab,
  writeMentions,
} from "./taskBoxText";
import { wordLists } from "./wordLists";

/** A link in read-only text, drawn as the previews draw one: see keepWebLink. */
const webLink: MarkViewConstructor = (mark) => {
  const a = document.createElement("a");
  a.setAttribute("href", String(mark.attrs.href ?? ""));
  if (mark.attrs.title) a.setAttribute("title", String(mark.attrs.title));
  keepWebLink(a);
  return { dom: a };
};

/**
 * How marks are drawn. While the text can be edited, links are drawn as Milkdown draws them, and a click on one only
 * moves the caret. Only what's shown changes: the text, and so the file, keeps every link's address.
 */
const markViews = (readOnly: boolean): Record<string, MarkViewConstructor> => (readOnly ? { link: webLink } : {});

/** Puts a new text in the editor without it counting as the user's edit. */
function replaceQuietly(made: Editor, text: string, replacing: { current: boolean }): void {
  replacing.current = true;
  try {
    made.action(replaceAll(text));
  } finally {
    replacing.current = false;
  }
}

/** The parts of a Markdown tree the editor works on: a node's type, its children and where it is in the text. */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

/**
 * The editor has no place for a link's definition (`[name]: address`): it writes each link with its address in place
 * and drops the definition line, even one no link uses. A copy of each definition, as it is in the text, goes in as a
 * raw line, which the editor keeps and writes back unchanged. The definition stays too, for the links that use it.
 */
const keepDefinitions = $remark("keepDefinitions", () => () => (tree: unknown, file: { value?: unknown }) => {
  const text = String(file.value ?? "");
  const walk = (node: MdNode, quotes: number) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      walk(child, quotes + (child.type === "blockquote" ? 1 : 0));
      const start = child.position?.start.offset;
      const end = child.position?.end.offset;
      if (child.type !== "definition" || start === undefined || end === undefined) return [child];
      // A definition that goes on to a second line inside a quote has the quote's ">" there too. The editor writes
      // the quote's ">" before each line itself, so the copy goes in without it.
      const outer = new RegExp(String.raw`^(?:[ \t]*>[ \t]?){0,${quotes}}`);
      const lines = text.slice(start, end).split("\n");
      const value = [lines[0], ...lines.slice(1).map((line) => line.replace(outer, ""))].join("\n");
      return [{ type: "html", value }, child];
    });
  };
  walk(tree as MdNode, 0);
});

/**
 * What the formatted view can't show, such as a comment, a tag or a link's definition: the editor holds each one as it
 * is in the file, and writes it back unchanged. One that is a line of its own is marked as such, so typing next to it,
 * which would change that line, counts as changing it.
 */
function rawPieces(doc: ProseNode): string[] {
  const pieces: string[] = [];
  doc.descendants((node, _pos, parent) => {
    if (node.type.name !== "html") return;
    const line = parent?.type.name === "paragraph" && parent.childCount === 1;
    pieces.push(`${line ? "line" : "inline"}:${String(node.attrs.value)}`);
  });
  return pieces;
}

/** Whether every piece in `kept` is still in `now`, as many times. */
function keepsAll(kept: string[], now: string[]): boolean {
  const left = new Map<string, number>();
  for (const piece of now) left.set(piece, (left.get(piece) ?? 0) + 1);
  return kept.every((piece) => {
    const n = left.get(piece) ?? 0;
    left.set(piece, n - 1);
    return n > 0;
  });
}

/** How many lines of the text hold something the formatted view can't show. */
export function rawLines(doc: ProseNode): number {
  let n = 0;
  doc.descendants((node) => {
    if (!node.isTextblock) return true;
    let raw = false;
    node.forEach((child) => {
      if (child.type.name === "html") raw = true;
    });
    if (raw) n++;
    return false;
  });
  return n;
}

/** The marked lines, as they are in the text now. */
const marksKey = new PluginKey<DraftMark[]>("marks");
const sameMarks = (a: DraftMark[], b: DraftMark[]) => JSON.stringify(a) === JSON.stringify(b);

/** The words of every line of text, as a draft's marks find them, and where each line is. */
function linesOf(doc: ProseNode): { keys: string[]; at: { pos: number; node: ProseNode }[] } {
  const at: { pos: number; node: ProseNode }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    at.push({ pos, node });
    return false;
  });
  return { keys: at.map(({ node }) => lineKey(node.textBetween(0, node.content.size, " ", " "))), at };
}

/** The pieces the text came in with, which no edit may take out. */
const rawKey = new PluginKey<string[]>("raw");

type ListKind = "bullet_list" | "ordered_list";

/** The list the caret is in, the nearest one when lists are nested. */
function listAt(state: EditorState): { kind: ListKind; depth: number } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const name = $from.node(d).type.name;
    if (name === "bullet_list" || name === "ordered_list") return { kind: name, depth: d };
  }
  return null;
}

/** Turns the list the caret is in into the other kind, bullets to numbers or back, keeping its items. */
export function switchList(view: EditorView): boolean {
  const at = listAt(view.state);
  if (!at) return false;
  const { $from } = view.state.selection;
  const pos = $from.before(at.depth);
  const list = $from.node(at.depth);
  const ordered = at.kind === "bullet_list";
  const type = view.state.schema.nodes[ordered ? "ordered_list" : "bullet_list"];
  if (!type) return false;
  const tr = view.state.tr.setNodeMarkup(
    pos,
    type,
    ordered ? { ...list.attrs, order: 1 } : { spread: list.attrs.spread },
  );
  // Each item says which kind of list it's in, and its number; the editor renumbers ordered ones.
  list.forEach((item, offset, i) => {
    tr.setNodeMarkup(pos + 1 + offset, undefined, {
      ...item.attrs,
      listType: ordered ? "ordered" : "bullet",
      label: ordered ? `${i + 1}.` : "•",
    });
  });
  view.dispatch(tr);
  return true;
}

/**
 * Backspace at the very start of a list item takes it out of the list, as in Word or Notes, instead of joining it to
 * the item above.
 */
export function backspaceOutOfList(view: EditorView, event: KeyboardEvent): boolean {
  if (event.key !== "Backspace" || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
  const { empty, $from } = view.state.selection;
  const item = view.state.schema.nodes.list_item;
  if (!empty || !item || $from.parentOffset > 0 || $from.depth < 2) return false;
  if ($from.node(-1).type !== item || $from.index(-1) > 0) return false;
  return liftListItem(item)(view.state, view.dispatch);
}

/** What a line can become from the slash menu. */
type Block = "paragraph" | "heading" | ListKind | "code_block";

/** The slash menu's choices, in the order it shows them. */
const BLOCKS: { block: Block; icon: string; label: MessageKey }[] = [
  { block: "paragraph", icon: "font-size", label: "editor.text" },
  { block: "heading", icon: "heading-2", label: "editor.heading" },
  { block: "bullet_list", icon: "list-check", label: "editor.bullets" },
  { block: "ordered_list", icon: "list-ordered", label: "editor.numbers" },
  { block: "code_block", icon: "code", label: "editor.code" },
];

/** The block the caret's line already is, so the slash menu doesn't offer it. Only level 2 counts as the heading. */
function blockAt(state: EditorState): Block | null {
  const line = state.selection.$from.parent;
  if (line.type.name === "heading") return line.attrs.level === 2 ? "heading" : null;
  if (line.type.name === "code_block") return "code_block";
  const list = listAt(state);
  if (list) return list.kind;
  return line.type.name === "paragraph" ? "paragraph" : null;
}

/**
 * Whether the caret's line holds only plain text. A code block takes text alone, so an image, a line break, a link or
 * bold would be lost in one.
 */
function textOnly(state: EditorState): boolean {
  let only = true;
  state.selection.$from.parent.forEach((node) => {
    if (!node.isText || node.marks.length > 0) only = false;
  });
  return only;
}

/** Whether what's typed after "/" starts one of the label's words, as "num" does in "Numbered list". */
export function matches(label: string, query: string): boolean {
  return ` ${fold(label)}`.includes(` ${fold(query)}`);
}

/** The open slash menu: where its "/" is, what's typed after it, and the choice it has highlighted. */
interface Slash {
  from: number;
  query: string;
  active: number;
}

const slashKey = new PluginKey<Slash | null>("slash");

/** Lines the slash menu and its hint work on: text at the top level or in a list, not in a table or code. */
function plainLine($pos: ResolvedPos): boolean {
  if ($pos.depth < 1 || $pos.parent.type.spec.code || !$pos.parent.isTextblock) return false;
  const holder = $pos.node($pos.depth - 1).type.name;
  return holder === "doc" || holder === "list_item";
}

/** "/" typed at the start of a line or after a space opens the slash menu. */
function openSlash(view: EditorView, from: number, to: number, text: string): boolean {
  const $from = view.state.doc.resolve(from);
  if (text !== "/" || !plainLine($from)) return false;
  const before = $from.parent.textBetween(0, $from.parentOffset);
  if (before !== "" && !/\s$/.test(before)) return false;
  view.dispatch(view.state.tr.insertText("/", from, to).setMeta(slashKey, { from, query: "", active: 0 }));
  return true;
}

/** What's typed after the menu's "/", or null once the caret has left it, the "/" is gone or a space follows it. */
function queryAt(state: EditorState, from: number): string | null {
  const { empty, head, $head } = state.selection;
  if (!empty || from < $head.start() || head <= from) return null;
  const typed = state.doc.textBetween(from, head);
  return typed.startsWith("/") && !typed.startsWith("/ ") ? typed.slice(1) : null;
}

/** Turns the caret's line into text, a heading or a list, taking out the slash menu's "/…" first. */
export function turnInto(view: EditorView, block: Block): void {
  const open = slashKey.getState(view.state);
  if (open) view.dispatch(view.state.tr.delete(open.from, view.state.selection.head).setMeta(slashKey, null));
  const { nodes } = view.state.schema;
  const run = (command: Command) => command(view.state, view.dispatch);
  const list = listAt(view.state);
  if (block === "bullet_list" || block === "ordered_list") {
    if (list) {
      if (list.kind !== block) switchList(view);
      return;
    }
    const type = nodes[block];
    const paragraph = nodes.paragraph;
    if (!type || !paragraph) return;
    if (view.state.selection.$from.parent.type !== paragraph) run(setBlockType(paragraph));
    run(wrapInList(type, block === "ordered_list" ? { order: 1 } : null));
    return;
  }
  const type = nodes[block];
  const item = nodes.list_item;
  if (!type || !item) return;
  // Text and headings stand on their own: out of the list, nested ones too.
  for (let i = 0; i < 8 && listAt(view.state); i++) if (!run(liftListItem(item))) break;
  run(setBlockType(type, block === "heading" ? { level: 2 } : null));
}

/** Takes the caret's list away when it's the kind asked for, else makes the line, or the selected lines, that list. */
export function toggleList(view: EditorView, kind: ListKind): void {
  const item = view.state.schema.nodes.list_item;
  if (listAt(view.state)?.kind !== kind || !item) {
    turnInto(view, kind);
    return;
  }
  for (let i = 0; i < 8 && listAt(view.state); i++) if (!liftListItem(item)(view.state, view.dispatch)) break;
}

/**
 * The task box's keys while its "/" or "@" list is closed. Enter sends, inside a list too, as in a chat app, and so does
 * Ctrl+Enter or ⌘+Enter. Shift+Enter starts the next item in a list, takes an
 * empty item out of it, and elsewhere starts a new line.
 */
export function briefKeys(view: EditorView, event: KeyboardEvent, onEnter: () => void): boolean {
  if (event.key !== "Enter" || event.isComposing || event.altKey) return false;
  if (!event.shiftKey) {
    // A key held down sends once.
    if (!event.repeat) onEnter();
    return true;
  }
  if (event.metaKey || event.ctrlKey) return false;
  const { state } = view;
  const { list_item: item, hardbreak } = state.schema.nodes;
  if (item && listAt(state)) {
    const lift = state.selection.empty && state.selection.$from.parent.content.size === 0;
    return (lift ? liftListItem(item) : splitListItem(item))(state, view.dispatch);
  }
  if (!hardbreak) return false;
  view.dispatch(state.tr.replaceSelectionWith(hardbreak.create({ isInline: true })).scrollIntoView());
  return true;
}

/**
 * "- " or "1. " typed at the start of a line starts a list. A line is also what follows a Shift+Enter, which is a line
 * break inside the paragraph: the text after it goes into the list, and the text before it stays above.
 */
const listRule = (kind: ListKind) =>
  $inputRule(
    () =>
      new InputRule(
        // The input rules read a line break as U+FFFC, the character for an object in the text.
        kind === "bullet_list" ? /(?:^|\ufffc)[ \t]*[-+*] $/ : /(?:^|\ufffc)[ \t]*(\d{1,9})\. $/,
        (state, match, start, end) => {
          const type = state.schema.nodes[kind];
          const afterBreak = match[0].startsWith("\ufffc");
          if (!type || (afterBreak && state.doc.resolve(start).nodeAfter?.type.name !== "hardbreak")) return null;
          const tr = state.tr.delete(start, end);
          // After a line break the break goes too, and the line after it becomes a paragraph of its own.
          let at = start;
          if (afterBreak) {
            tr.split(start);
            at = start + 2;
          }
          const range = tr.doc.resolve(at).blockRange();
          const wrapping =
            range && findWrapping(range, type, kind === "ordered_list" ? { order: Number(match[1]) } : null);
          if (!range || !wrapping) return null;
          tr.wrap(range, wrapping);
          // Next to a list of the same kind, as after taking an empty item out of one, the two become one list.
          const before = tr.doc.resolve(range.start).nodeBefore;
          if (before?.type === type && canJoin(tr.doc, range.start)) tr.join(range.start);
          return tr;
        },
      ),
  );

/**
 * Text pasted without formatting, as one paragraph for each block between blank lines, with its line breaks kept.
 */
function plainSlice(schema: Schema, text: string): Slice {
  const { paragraph, hardbreak } = schema.nodes;
  if (!paragraph || !hardbreak) return Slice.empty;
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((block) =>
      paragraph.create(
        null,
        block
          .split("\n")
          .flatMap((line, i) => [
            ...(i > 0 ? [hardbreak.create({ isInline: true })] : []),
            ...(line ? [schema.text(line)] : []),
          ]),
      ),
    );
  return Slice.maxOpen(schema.topNodeType.create(null, blocks).content);
}

/**
 * The files a paste brings, which go in as attachments, or none when its text goes in instead. A copy from Word or a
 * web page can bring a picture of what was copied along with its text, and then the text wins. A file copied in the
 * Finder brings its name as text, and an image copied from a web page brings HTML with no text: those are files.
 */
export function pastedFiles(data: DataTransfer | null): File[] {
  const files = [...(data?.files ?? [])];
  const html = data?.getData("text/html") ?? "";
  if (!files.length || !html) return files;
  const text = new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";
  return text.trim() ? [] : files;
}

/**
 * The task box's editor: bold, italic and the two kinds of list, and nothing else Markdown has. Markdown with more,
 * such as a heading pasted as Markdown, comes in as its text. HTML pasted from Word or a web page keeps the same four
 * and drops the rest.
 */
const BRIEF_PLUGINS: MilkdownPlugin[] = [
  docSchema,
  paragraphAttr,
  paragraphSchema,
  hardbreakAttr,
  hardbreakSchema,
  bulletListAttr,
  bulletListSchema,
  orderedListAttr,
  orderedListSchema,
  listItemAttr,
  listItemSchema,
  emphasisAttr,
  emphasisSchema,
  strongAttr,
  strongSchema,
  textSchema,
  listRule("bullet_list"),
  listRule("ordered_list"),
  toggleStrongCommand,
  toggleEmphasisCommand,
  wrapInBulletListCommand,
  wrapInOrderedListCommand,
  sinkListItemCommand,
  liftListItemCommand,
  splitListItemCommand,
  liftFirstListItemCommand,
  strongKeymap,
  emphasisKeymap,
  listItemKeymap,
  bulletListKeymap,
  orderedListKeymap,
  hardbreakClearMarkPlugin,
  hardbreakFilterNodes,
  hardbreakFilterPlugin,
  inlineNodesCursorPlugin,
  syncListOrderPlugin,
  blockContainerTypes,
  remarkAddOrderInListPlugin,
  remarkInlineLinkPlugin,
  remarkLineBreak,
  remarkMarker,
].flat();

/** Set when the task box is asked for the caret before its editor has started: the next one to start takes it. */
let focusWanted = false;

/**
 * Puts the caret in the task box, now or as soon as its editor has started. After New task the box is new on the page,
 * and its editor starts a moment after it shows.
 */
export function focusTaskBox(): void {
  const box = document.querySelector<HTMLElement>(".composer .md-editor.brief [contenteditable]");
  focusWanted = !box;
  if (box?.getAttribute("contenteditable") === "true") box.focus();
}

/** Only one paragraph, with nothing in it: what shows the placeholder. A list with an empty item isn't empty. */
function blank(doc: ProseNode): boolean {
  const only = doc.childCount === 1 ? doc.firstChild : null;
  return only?.type.name === "paragraph" && only.content.size === 0;
}

/** The bubble's height and its gap: with less than this above the selection, it goes under it. */
const BUBBLE_ROOM = 48;

/** Where the bubble sits over the selected text, and what the selection already is. */
interface Bubble {
  left: number;
  top: number;
  /** Under the selection, when there's no room above it inside the box. */
  below: boolean;
  strong: boolean;
  emphasis: boolean;
  strike: boolean;
  /** The kind of list the selection starts in, if any. */
  list: ListKind | null;
}

/**
 * `overBox`: the bubble may go over what's above the editor, as the task box's does over the page, when the window has
 * room for it. A skill's goes over its own text only.
 */
function bubbleFor(view: EditorView, box: HTMLElement, overBox = false): Bubble | null {
  const { state } = view;
  const { from, to, empty } = state.selection;
  // Focus on the bubble's own buttons, from the keyboard, still counts as being in the text.
  const focused = view.hasFocus() || Boolean(box.querySelector(".md-bubble")?.contains(document.activeElement));
  if (empty || !focused || !state.doc.textBetween(from, to).trim()) return null;
  const start = view.coordsAtPos(from);
  const end = view.coordsAtPos(to);
  const frame = box.getBoundingClientRect();
  // Over the middle of the selection when it's on one line, over its start when it runs onto more.
  const middle = start.top === end.top ? (start.left + end.right) / 2 : start.left;
  const { strong, emphasis, strike_through: strike } = state.schema.marks;
  const below = start.top - (overBox ? 0 : frame.top) < BUBBLE_ROOM;
  return {
    left: Math.min(Math.max(middle - frame.left, 70), Math.max(frame.width - 70, 70)),
    top: below ? end.bottom - frame.top : start.top - frame.top,
    below,
    strong: Boolean(strong && state.doc.rangeHasMark(from, to, strong)),
    emphasis: Boolean(emphasis && state.doc.rangeHasMark(from, to, emphasis)),
    strike: Boolean(strike && state.doc.rangeHasMark(from, to, strike)),
    list: listAt(state)?.kind ?? null,
  };
}

/** The slash menu's width and the height of one choice, as app.css draws them, plus its padding and gap. */
const MENU_WIDTH = 220;
const MENU_ITEM = 32;
const MENU_EDGES = 16;

/** Where the slash menu sits, and what it offers. */
interface SlashMenu {
  left: number;
  top: number;
  /** Over the line, when there's no room for it below inside the window or the panel that scrolls. */
  above: boolean;
  blocks: typeof BLOCKS;
  active: number;
}

/** The lowest point the slash menu can reach without being cut off: the window's edge, or the scrolling panel's. */
function roomBottom(el: HTMLElement): number {
  for (let up = el.parentElement; up; up = up.parentElement) {
    const { overflowY } = getComputedStyle(up);
    if (overflowY === "auto" || overflowY === "scroll")
      return Math.min(up.getBoundingClientRect().bottom, window.innerHeight);
  }
  return window.innerHeight;
}

function slashFor(
  view: EditorView,
  box: HTMLElement,
  shown: (state: EditorState, query: string) => typeof BLOCKS,
): SlashMenu | null {
  const open = slashKey.getState(view.state);
  if (!open) return null;
  const blocks = shown(view.state, open.query);
  const at = view.coordsAtPos(open.from);
  const frame = box.getBoundingClientRect();
  const height = blocks.length * MENU_ITEM + MENU_EDGES;
  const above = at.bottom + height > roomBottom(box) && at.top - height > 0;
  return {
    left: Math.max(0, Math.min(at.left - frame.left, frame.width - MENU_WIDTH)),
    top: above ? at.top - frame.top : at.bottom - frame.top,
    above,
    blocks,
    active: open.active,
  };
}

/**
 * Markdown edited the way it looks, like in Word: headings, bold and lists show formatted and the Markdown marks stay
 * out of sight. The text going in and out is Markdown, so the file on disk stays a plain SKILL.md. Editing tidies the
 * file's spelling of the same formatting, such as `*` for bullets becoming `-`, without changing what it says. What it
 * can't show, such as a comment or a tag, shows as grey text that stays in the file as it is.
 */
const NO_MARKS: DraftMark[] = [];

export function MarkdownEditor({
  id,
  value,
  onChange,
  readOnly = false,
  label,
  placeholder,
  placeholderRoom,
  editorRef,
  onRawLines,
  keepRaw = false,
  brief = false,
  onEnter,
  onFiles,
  list: source,
  onListOpened,
  marks = NO_MARKS,
  markLabel = "",
  onMark,
}: {
  id?: string;
  value: string;
  onChange: (markdown: string) => void;
  readOnly?: boolean;
  label: string;
  placeholder?: string;
  /** Another placeholder that can take this one's place: the box is as tall as the taller of the two needs. */
  placeholderRoom?: string;
  /** The editor, once it's made: for the toolbar and for tests. */
  editorRef?: RefObject<Editor | null>;
  /** How many lines hold what the formatted view can't show, once the editor has the text and after each change. */
  onRawLines?: (n: number) => void;
  /**
   * Refuses an edit that would take out or change a grey line. Only where the text has another way to change them,
   * such as a skill's Markdown view or its file: elsewhere, the grey lines can be deleted like any other text.
   */
  keepRaw?: boolean;
  /**
   * The task box: bold, italic and lists only, no "/" menu, Enter sends and Shift+Enter starts a new line. Fixed once
   * the editor is made.
   */
  brief?: boolean;
  /** In the task box, Enter without Shift. */
  onEnter?: () => void;
  /** In the task box, files pasted into it. Files dropped on it are left to the box around it. */
  onFiles?: (files: File[]) => void;
  /** In the task box, what "/" and "@" list for what's typed after them. Without it they're characters like any other. */
  list?: BoxSource;
  /** "/" or "@" just opened the list, so what it shows can be read again. */
  onListOpened?: (kind: BoxKind) => void;
  /**
   * Lines to mark, such as the ones of a skill's draft that come from the user's messages. They're drawn over the text
   * and never part of it. They follow it here as it's edited, by the rule their owner uses on the Markdown (moveMarks).
   */
  marks?: DraftMark[];
  /** What the button at the end of a marked line with a source is called. */
  markLabel?: string;
  /** That button was pressed. */
  onMark?: (source: string, button: HTMLElement) => void;
}) {
  const t = useT();
  const menuId = useId();
  const root = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  // The Markdown the editor holds, so a value the editor itself sent isn't put back, which would move the caret.
  const last = useRef(value);
  const latest = useRef({
    onChange,
    onRawLines,
    keepRaw,
    readOnly,
    label,
    placeholder,
    id,
    editorRef,
    value,
    t,
    menuId,
    brief,
    onEnter,
    onFiles,
    source,
    onListOpened,
    marks,
    markLabel,
    onMark,
  });
  latest.current = {
    onChange,
    onRawLines,
    keepRaw,
    readOnly,
    label,
    placeholder,
    id,
    editorRef,
    value,
    t,
    menuId,
    brief,
    onEnter,
    onFiles,
    source,
    onListOpened,
    marks,
    markLabel,
    onMark,
  };
  // Set while the editor puts in a new value itself: its own tidying of that text, such as "*" bullets becoming "-",
  // isn't an edit, so the draft keeps the text as it came.
  const replacing = useRef(false);
  const [empty, setEmpty] = useState(value.trim() === "");
  const body = useRef<HTMLDivElement>(null);
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const [slash, setSlash] = useState<SlashMenu | null>(null);
  const [open, setOpen] = useState<OpenList | null>(null);

  // Made once: changes to the value and to read-only reach it through the effects below.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const { id, editorRef, brief } = latest.current;
    let alive = true;
    // Every change as it happens, not Milkdown's listener, which waits 200 ms: a Save straight after typing has it all.
    const changes = $prose(
      (ctx) =>
        new Plugin({
          view: () => ({
            update: (view, prev) => {
              const doc = view.state.doc;
              if (doc.eq(prev.doc)) return;
              setEmpty(blank(doc));
              if (replacing.current) return;
              // The file keeps its own ending: the editor's closing newline isn't a change.
              const markdown = ctx.get(serializerCtx)(doc).replace(/\n+$/, "");
              if (markdown === last.current) return;
              last.current = markdown;
              latest.current.onChange(markdown);
            },
          }),
        }),
    );
    // The formatting bubble follows the selection, and goes when the text loses focus.
    const bubbles = $prose(
      () =>
        new Plugin({
          view: () => ({
            update: (view) => {
              const box = body.current;
              setBubble(box && !latest.current.readOnly ? bubbleFor(view, box, latest.current.brief) : null);
            },
          }),
          props: {
            handleDOMEvents: {
              // Focus moving onto the bubble's own buttons, as Shift+Tab does, keeps it.
              blur: (_view, event) => {
                const to = (event as FocusEvent).relatedTarget;
                if (!(to instanceof Node && body.current?.querySelector(".md-bubble")?.contains(to))) setBubble(null);
                return false;
              },
            },
          },
        }),
    );
    // What the formatted view can't show is drawn as grey lines. With keepRaw they stay as they are: an edit that would
    // take one out or change it doesn't happen. A new value, such as another skill's or a restored version, brings its own.
    const raw = $prose(
      () =>
        new Plugin<string[]>({
          key: rawKey,
          state: {
            init: (_config, state) => rawPieces(state.doc),
            apply: (tr, kept, _old, state) => (replacing.current && tr.docChanged ? rawPieces(state.doc) : kept),
          },
          filterTransaction: (tr, state) =>
            !latest.current.keepRaw ||
            !tr.docChanged ||
            replacing.current ||
            keepsAll(rawKey.getState(state) ?? [], rawPieces(tr.doc)),
          props: {
            decorations: (state) => {
              const lines: Decoration[] = [];
              state.doc.descendants((node, pos) => {
                if (node.type.name !== "paragraph") return true;
                if (node.childCount === 1 && node.firstChild?.type.name === "html")
                  lines.push(Decoration.node(pos, pos + node.nodeSize, { class: "md-raw", contenteditable: "false" }));
                return false;
              });
              return DecorationSet.create(state.doc, lines);
            },
          },
          view: (view) => {
            latest.current.onRawLines?.(rawLines(view.state.doc));
            return {
              update: (view, prev) => {
                if (!view.state.doc.eq(prev.doc)) latest.current.onRawLines?.(rawLines(view.state.doc));
              },
            };
          },
        }),
    );
    // The button is part of the drawing, not of the text: the editor leaves its events alone and never saves it.
    const markButton = (source: string) => () => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "src";
      button.contentEditable = "false";
      button.title = latest.current.markLabel;
      button.setAttribute("aria-label", latest.current.markLabel);
      button.append(document.createElement("span"));
      // Keeps the caret where it is.
      button.addEventListener("mousedown", (e) => e.preventDefault());
      button.addEventListener("click", () => latest.current.onMark?.(source, button));
      return button;
    };
    const marked = $prose(
      () =>
        new Plugin<DraftMark[]>({
          key: marksKey,
          state: {
            init: () => latest.current.marks,
            apply: (tr, now, old) => {
              const given = tr.getMeta(marksKey) as DraftMark[] | undefined;
              if (given) return given;
              if (!tr.docChanged || !now.length || replacing.current) return now;
              return moveMarks(linesOf(old.doc).keys, linesOf(tr.doc).keys, now);
            },
          },
          props: {
            decorations: (state) => {
              const now = marksKey.getState(state) ?? [];
              if (!now.length) return null;
              const { keys, at } = linesOf(state.doc);
              const drawn: Decoration[] = [];
              for (const [i, { source }] of placedMarks(keys, now)) {
                const line = at[i];
                if (!line) continue;
                const end = line.pos + line.node.nodeSize;
                drawn.push(Decoration.node(line.pos, end, { class: source ? "yours from" : "yours" }));
                if (source)
                  drawn.push(
                    Decoration.widget(end - 1, markButton(source), {
                      side: 1,
                      key: `mark-${source}`,
                      ignoreSelection: true,
                      stopEvent: () => true,
                    }),
                  );
              }
              return DecorationSet.create(state.doc, drawn);
            },
          },
        }),
    );
    // The choices that fit what's typed, without the kind of line the caret is already on.
    const shown = (state: EditorState, query: string) => {
      const here = blockAt(state);
      const code = textOnly(state);
      return BLOCKS.filter(
        (b) => b.block !== here && (code || b.block !== "code_block") && matches(latest.current.t(b.label), query),
      );
    };
    // Headings and lists come from typing "/": a menu under the caret, filtered by what follows the "/".
    const slashes = $prose(
      () =>
        new Plugin<Slash | null>({
          key: slashKey,
          state: {
            init: () => null,
            apply: (tr, prev, _old, state) => {
              const meta = tr.getMeta(slashKey) as Slash | null | undefined;
              if (meta !== undefined) return meta;
              if (!prev || (!tr.docChanged && !tr.selectionSet)) return prev;
              const from = tr.mapping.map(prev.from);
              const query = queryAt(state, from);
              // Typing something no choice starts with closes the menu, and the text stays as typed.
              if (query === null || shown(state, query).length === 0) return null;
              return { from, query, active: query === prev.query ? prev.active : 0 };
            },
          },
          view: () => ({
            update: (view) => {
              const box = body.current;
              setSlash(box && !latest.current.readOnly ? slashFor(view, box, shown) : null);
            },
          }),
          props: {
            handleTextInput: (view, from, to, text) => !latest.current.readOnly && openSlash(view, from, to, text),
            handleDOMEvents: {
              blur: (view) => {
                if (slashKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(slashKey, null));
                return false;
              },
            },
            // Focus stays in the text, so the highlighted choice is announced from there.
            attributes: (state): Record<string, string> => {
              const open = slashKey.getState(state);
              const block = open && shown(state, open.query)[open.active]?.block;
              const menu = latest.current.menuId;
              return block ? { "aria-controls": menu, "aria-activedescendant": `${menu}-${block}` } : {};
            },
          },
        }),
    );
    // Up and Down move through the slash menu, Enter and Tab pick, Escape closes it and leaves the text as typed.
    const slashKeys = (view: EditorView, event: KeyboardEvent): boolean => {
      const open = slashKey.getState(view.state);
      if (!open || event.isComposing) return false;
      const blocks = shown(view.state, open.query);
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const step = event.key === "ArrowDown" ? 1 : blocks.length - 1;
        view.dispatch(view.state.tr.setMeta(slashKey, { ...open, active: (open.active + step) % blocks.length }));
        return true;
      }
      const chosen = blocks[open.active];
      if ((event.key === "Enter" || takesWithTab(event)) && chosen) {
        turnInto(view, chosen.block);
        return true;
      }
      if (event.key === "Escape") {
        // Only the menu closes, not a dialog the editor is in.
        event.stopPropagation();
        view.dispatch(view.state.tr.setMeta(slashKey, null));
        return true;
      }
      return false;
    };
    const lists = listPlugin(
      () => latest.current.source,
      setOpen,
      (kind) => latest.current.onListOpened?.(kind),
    );
    const plugins = brief
      ? // The chips are read before the step that turns every other link into its text.
        [mentionPlugins, BRIEF_PLUGINS, history, changes, bubbles, lists, remarkUnsupportedPlugin].flat()
      : // keepDefinitions goes before the presets, whose own step takes the definitions out.
        [keepDefinitions, commonmark, gfm, history, raw, marked, changes, bubbles, slashes].flat();
    const made = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, el);
        ctx.set(defaultValueCtx, last.current);
        // "-" for bullets and rules, as people and agents usually write them.
        ctx.update(remarkStringifyOptionsCtx, (o) => ({ ...o, bullet: "-" as const, rule: "-" as const }));
        // Since Milkdown 7.24 a list keeps the marker the file had, so "*" bullets would stay "*". Off, every list is
        // written with the options above.
        ctx.set(remarkMarker.options.key, { list: false });
        ctx.update(editorViewOptionsCtx, (o) => ({
          ...o,
          editable: () => !latest.current.readOnly,
          markViews: markViews(latest.current.readOnly),
          // The view's own handler comes before the presets' keymaps, which would split the line on Enter or join the
          // item to the one above on Backspace.
          handleKeyDown: (view, event) => slashKeys(view, event) || backspaceOutOfList(view, event),
          // Read on each update, so a label that changes, as the task box's does while the AI works, is the one heard.
          attributes: () => ({
            role: "textbox",
            "aria-multiline": "true",
            "aria-label": latest.current.label,
            ...(id ? { id } : {}),
          }),
        }));
        if (brief) {
          // A line break in the task box is a line of its own, shown as one and written as a plain newline, as the
          // box wrote it before it had formatting. Milkdown draws a soft break as a space and writes a typed break as
          // a backslash at the end of the line.
          ctx.update(hardbreakSchema.key, (schema) => (c) => {
            const made = schema(c);
            return {
              ...made,
              toDOM: (node) => ["br", c.get(hardbreakAttr.key)(node)],
              toMarkdown: { ...made.toMarkdown, runner: (state) => void state.addNode("text", undefined, "\n") },
            };
          });
          ctx.update(editorViewOptionsCtx, (o) => ({
            ...o,
            handleKeyDown: (view, event) =>
              listKeys(view, event, latest.current.source) ||
              briefKeys(view, event, () => latest.current.onEnter?.()) ||
              backspaceOutOfList(view, event),
            // Focus stays in the text while the list is open, so the text says which list it works and the item lit.
            attributes: (state): Record<string, string> => {
              const { source, label, menuId, placeholder } = latest.current;
              const open = listKey.getState(state);
              const items = open && source ? source(open.kind, open.query).items : [];
              const lit = open && items.length ? items.findIndex((item) => item === litItem(items, open.active)) : -1;
              return {
                "aria-label": label,
                ...(id ? { id } : {}),
                ...(lit < 0
                  ? {
                      role: "textbox",
                      "aria-multiline": "true",
                      ...(placeholder ? { "aria-placeholder": placeholder } : {}),
                    }
                  : {
                      role: "combobox",
                      "aria-expanded": "true",
                      "aria-haspopup": "listbox",
                      "aria-autocomplete": "list",
                      "aria-controls": menuId,
                      "aria-activedescendant": `${menuId}-${lit}`,
                    }),
              };
            },
            handlePaste: (_view, event) => {
              const files = pastedFiles(event.clipboardData);
              const take = latest.current.onFiles;
              if (!files.length || !take) return false;
              take(files);
              return true;
            },
            // Files dropped on the text go to the box around it, which attaches them, instead of their names going in.
            handleDrop: (_view, event) => Boolean(event.dataTransfer?.types.includes("Files")),
            transformPastedHTML: wordLists,
            // Text without HTML, such as Markdown copied from a chat with an AI, reads as Markdown, so its lists and bold
            // come in formatted. Shift+Cmd+V keeps it as text.
            clipboardTextParser: (text, _context, plain, view) => {
              if (plain) return plainSlice(view.state.schema, text);
              return Slice.maxOpen(ctx.get(parserCtx)(text).content);
            },
          }));
          writeMentions(ctx, (title) => latest.current.t("box.skill", { title }));
          return;
        }
        // Milkdown gives each heading an id made from its text, so a heading "root" would take the id the app's page
        // is mounted on. Nothing links to a heading, so they get none.
        ctx.update(headingSchema.key, (schema) => (c) => ({
          ...schema(c),
          toDOM: (node) => [`h${node.attrs.level}`, c.get(headingAttr.key)(node), 0],
        }));
        // Milkdown writes an empty line as "<br />", so a blank line survives a save. An empty bullet would then be
        // saved as "- <br />". A list item holding only an empty line is written with nothing in it instead, a bare
        // "-" or "2.", which the editor reads back as an empty item. A task keeps its "<br />": its "[ ]" needs text.
        ctx.update(extendListItemSchemaForTask.key, (schema) => (c) => {
          const made = schema(c);
          return {
            ...made,
            toMarkdown: {
              ...made.toMarkdown,
              runner: (state, node) => {
                const only = node.childCount === 1 ? node.firstChild : null;
                const empty = only?.type.name === "paragraph" && only.content.size === 0 && node.attrs.checked == null;
                made.toMarkdown.runner(state, empty ? node.type.create(node.attrs) : node);
              },
            },
          };
        });
      })
      .use(plugins);
    made.create().then(
      () => {
        if (!alive) return void made.destroy();
        editor.current = made;
        if (editorRef) editorRef.current = made;
        if (brief && focusWanted) {
          focusWanted = false;
          if (!latest.current.readOnly) made.action((ctx) => ctx.get(editorViewCtx).focus());
        }
        // A value that changed while the editor was starting, such as a restore, goes in now.
        const now = latest.current.value;
        if (now !== last.current) {
          last.current = now;
          replaceQuietly(made, now, replacing);
        }
      },
      // A failed start leaves an empty box; Save stays off, as nothing changed, so the file is safe.
      () => alive && setEmpty(true),
    );
    return () => {
      alive = false;
      editor.current = null;
      if (editorRef) editorRef.current = null;
      void made.destroy();
    };
  }, []);

  // A different skill, or a restored version: the editor shows the new text. Before the editor has started, the
  // value waits for it: see above.
  useEffect(() => {
    const made = editor.current;
    if (!made || value === last.current) return;
    last.current = value;
    replaceQuietly(made, value, replacing);
  }, [value]);

  // Marks that came from elsewhere, such as a new draft's. After an edit here, the ones that come back are the same.
  useEffect(() => {
    editor.current?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const now = marksKey.getState(view.state);
      if (now && !sameMarks(now, marks))
        view.dispatch(view.state.tr.setMeta(marksKey, marks).setMeta("addToHistory", false));
    });
  }, [marks]);

  useEffect(() => {
    editor.current?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      // The view reads its mark views again only when nodeViews changes too, and then draws the text anew with them.
      view.setProps({
        editable: () => !readOnly,
        markViews: markViews(readOnly),
        nodeViews: { ...view.props.nodeViews },
      });
    });
  }, [readOnly]);

  useEffect(() => {
    // The view sets its attributes again on its next change only, so a new label goes on now.
    editor.current?.action((ctx) => ctx.get(editorViewCtx).dom.setAttribute("aria-label", label));
  }, [label]);

  const listed = open && source ? source(open.kind, open.query) : null;
  const listedNow = listed && [listed.loading ? "reading" : "", ...listed.items.map((item) => item.id)].join("\n");
  // Files that arrive while the list is open change what's lit, which the text says, or end a search that has none, as
  // does a folder read to its end with no file that matches.
  useEffect(() => {
    if (listedNow === null) return;
    editor.current?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      const now = listKey.getState(view.state);
      if (!now) return;
      if (closesAt(latest.current.source, now.kind, now.query)) closeList(view);
      else view.setProps({});
    });
  }, [listedNow]);
  const inView = (act: (view: EditorView) => void) =>
    editor.current?.action((ctx) => {
      act(ctx.get(editorViewCtx));
    });

  const run = (command: Parameters<typeof callCommand>[0]) => () => {
    editor.current?.action(callCommand(command));
    editor.current?.action((ctx) => ctx.get(editorViewCtx).focus());
  };
  const pick = (block: Block) =>
    editor.current?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      turnInto(view, block);
      view.focus();
    });

  const list = (kind: ListKind) => () => {
    editor.current?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      toggleList(view, kind);
      view.focus();
    });
  };
  type Tool = [icon: string, name: string, act: () => void, on: boolean];
  const more: Tool[] = !bubble
    ? []
    : brief
      ? [
          ["list-check", t("editor.bullets"), list("bullet_list"), bubble.list === "bullet_list"],
          ["list-ordered", t("editor.numbers"), list("ordered_list"), bubble.list === "ordered_list"],
        ]
      : [["strikethrough", t("editor.strike"), run(toggleStrikethroughCommand.key), bubble.strike]];
  const tools: Tool[] = bubble
    ? [
        ["bold", t("editor.bold"), run(toggleStrongCommand.key), bubble.strong],
        ["italic", t("editor.italic"), run(toggleEmphasisCommand.key), bubble.emphasis],
        ...more,
      ]
    : [];

  return (
    <div className={["md-editor", brief && "brief", readOnly && "readonly"].filter(Boolean).join(" ")}>
      <div className="md-body" ref={body}>
        {bubble && (
          <div
            className={bubble.below ? "md-bubble below" : "md-bubble"}
            role="toolbar"
            // Leaving the bubble for anywhere but the text closes it, as leaving the text does.
            onBlur={(e) => {
              const to = e.relatedTarget;
              if (!(to instanceof Node && (e.currentTarget.contains(to) || root.current?.contains(to))))
                setBubble(null);
            }}
            aria-label={t("editor.tools")}
            style={{ left: bubble.left, top: bubble.top }}
          >
            {tools.map(([icon, name, act, on]) => (
              <button
                key={icon}
                type="button"
                title={name}
                aria-label={name}
                aria-pressed={on}
                // Keeps the selection in the text, so the button applies to it.
                onMouseDown={(e) => e.preventDefault()}
                onClick={act}
              >
                <Icon name={icon} />
              </button>
            ))}
          </div>
        )}
        {slash && (
          <div
            id={menuId}
            className={slash.above ? "menu md-slash above" : "menu md-slash"}
            role="listbox"
            aria-label={t("editor.turnInto")}
            style={{ left: slash.left, top: slash.top }}
          >
            {slash.blocks.map(({ block, icon, label }, i) => (
              <div
                key={block}
                id={`${menuId}-${block}`}
                className="menu-item"
                role="option"
                aria-selected={i === slash.active}
                data-highlighted={i === slash.active ? "" : undefined}
                // Out of the Tab order: the keys work the menu from the text, through aria-activedescendant.
                tabIndex={-1}
                // Picked on press, which keeps the caret in the text instead of moving focus to the menu.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(block);
                }}
              >
                <Icon name={icon} />
                {t(label)}
              </div>
            ))}
          </div>
        )}
        {source && (
          <BoxList
            id={menuId}
            open={open}
            list={listed}
            active={listed && open ? (litItem(listed.items, open.active)?.id ?? null) : null}
            anchor={() => {
              let at = { left: 0, top: 0, bottom: 0 };
              if (open) inView((view) => (at = view.coordsAtPos(Math.min(open.from, view.state.doc.content.size))));
              return at;
            }}
            onLight={(item) => inView((view) => lightItem(view, item.id))}
            onChoose={(item) => inView((view) => chooseItem(view, item))}
          />
        )}
        {empty && !readOnly && (
          <span className="md-placeholder" aria-hidden="true">
            <span>{placeholder}</span>
            {placeholderRoom && <span className="md-placeholder-room">{placeholderRoom}</span>}
            {!brief && <span className="md-placeholder-hint">{t("editor.slashHint")}</span>}
          </span>
        )}
        <div ref={root} />
      </div>
    </div>
  );
}
