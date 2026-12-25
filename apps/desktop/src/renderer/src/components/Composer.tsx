import {
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { type BoxOffers, boxHint, useBoxList } from "@/lib/boxList";
import { Icon } from "@/lib/Icon";
import { withShortcut } from "@/lib/shortcut";
import { useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import { ATTACH_MAX, BRIEF_MAX } from "../../../shared/model";
import { MarkdownEditor } from "./MarkdownEditor";

/** Files attached to a brief, kept by whoever owns the brief so they survive a trip to another section. */
export interface Attachments {
  files: string[];
  onAdd: () => void;
  /** Files dragged onto the window or pasted into the box. */
  onDropped: (files: File[]) => void;
  onRemove: (path: string) => void;
}

/** The attachments of a box whose files live in `set`: picked, dropped or pasted, each once, up to the most a message takes. */
export const attachments = (
  api: TostWorkApi,
  files: string[],
  set: (update: (prev: string[]) => string[]) => void,
  onError: (err: unknown) => void,
): Attachments => {
  const add = (more: string[]) => set((prev) => [...new Set([...prev, ...more])].slice(0, ATTACH_MAX));
  return {
    files,
    onAdd: () => void api.files.pick().then(add).catch(onError),
    onDropped: (dropped) => void api.files.take(dropped).then(add).catch(onError),
    onRemove: (path) => set((prev) => prev.filter((p) => p !== path)),
  };
};

/**
 * The boxes that take files, newest last. A file dropped anywhere else on the window goes to the newest, the one the
 * user is looking at.
 */
const takers: { current: (files: File[]) => void }[] = [];
const carriesFiles = (e: { dataTransfer: DataTransfer | null }) => e.dataTransfer?.types.includes("Files") ?? false;

/**
 * Lets files dropped anywhere on the window reach the newest box that takes them. Without it Chromium would open the
 * file in the window, in place of the app. Call once, at start.
 */
export function acceptDroppedFiles(doc: Document): void {
  doc.addEventListener("dragover", (e) => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = takers.length ? "copy" : "none";
  });
  doc.addEventListener("drop", (e) => {
    // A page that takes files itself, such as Skills, has handled them already.
    if (!carriesFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) takers.at(-1)?.current(files);
  });
  // ⌘V with no text field focused attaches what was copied, as pasting into the box does.
  doc.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    const target = e.target as HTMLElement | null;
    const typing = target?.closest("input, textarea, select, [contenteditable]");
    if (e.defaultPrevented || typing || !files.length) return;
    e.preventDefault();
    takers.at(-1)?.current(files);
  });
}

/** Deep research in a box (#124): the button that turns it on, or, once the message asks for it, how to take it off. */
export type BoxResearch = { onAdd: () => void; disabled?: boolean } | { onRemove: () => void };

/** For a box without attachments, one list for every drawing. */
const NO_FILES: string[] = [];

/**
 * The quiet box from the mockups: text, attach, send. Settings go underneath, never inside. The text takes bold,
 * italic and lists, and goes out as Markdown. "/" and "@" in it list the skills, a few actions and the files.
 */
export function Composer({
  value,
  onChange,
  onSubmit,
  label,
  sendLabel,
  disabled = false,
  sendOff = false,
  filled = false,
  minHeight,
  children,
  className,
  attach,
  onSaveLater,
  laterLabel,
  laterDisabled = false,
  beforeSend,
  plain = false,
  offers,
  hint,
  skill,
  research,
}: {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  /** What the box is for, as a screen reader says it. A plain box shows it too while it's empty. */
  label: string;
  sendLabel: string;
  disabled?: boolean;
  /** Writing and attaching stay open, but nothing goes until it's off again, for example while the AI works. */
  sendOff?: boolean;
  /** Something besides the text can be sent, such as answers ticked above the box. */
  filled?: boolean;
  minHeight?: number;
  /** Shown above the text field, for example the answer choices of a question. */
  children?: ReactNode;
  className?: string;
  /** Without it the attach button stays off. */
  attach?: Attachments;
  /** Saves the brief as a task to start later, next to Send. Without it there's no such button. */
  onSaveLater?: () => void;
  /** What that button says, for example Save changes on a task saved for later. */
  laterLabel?: string;
  /** Turns that button off by itself, for example while there's nothing new to save. */
  laterDisabled?: boolean;
  /** Shown just before the send button, for example the keys that answer a question. */
  beforeSend?: ReactNode;
  /** A plain text field without formatting, for answers to the AI's questions, which show as plain text. */
  plain?: boolean;
  /** What "/" and "@" list in a formatted box. */
  offers?: BoxOffers;
  /** What an empty formatted box says, in place of the keys that open its list. */
  hint?: string;
  /** The skill chosen for the next message, as a chip, where no button under the box shows it. */
  skill?: { title: string; onRemove: () => void } | null;
  /** Shown as a button beside "+", or as a chip once it's on. Without it the box has neither. */
  research?: BoxResearch | null;
}) {
  const t = useT();
  const tooLong = value.length > BRIEF_MAX;
  // Files alone can be sent, as in a chat app.
  const canSend =
    !disabled && !sendOff && !tooLong && (filled || value.trim().length > 0 || (attach?.files.length ?? 0) > 0);
  const take = useRef<(files: File[]) => void>(() => {});
  take.current = (files) => {
    if (!disabled) attach?.onDropped(files);
  };
  const takes = Boolean(attach);
  useEffect(() => {
    if (!takes) return;
    const taker = { current: (files: File[]) => take.current(files) };
    takers.push(taker);
    return () => {
      takers.splice(takers.indexOf(taker), 1);
    };
  }, [takes]);
  const [over, setOver] = useState(false);
  const drop = takes
    ? {
        onDragOver: (e: DragEvent) => {
          if (!carriesFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = disabled ? "none" : "copy";
          setOver(!disabled);
        },
        onDragLeave: (e: DragEvent) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        },
        onDrop: (e: DragEvent) => {
          if (!carriesFiles(e)) return;
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          take.current([...e.dataTransfer.files]);
        },
      }
    : {};
  // A file copied in the Finder, or a screenshot copied to the clipboard, pastes as an attachment. Text pastes as text.
  const onPaste = (e: ClipboardEvent) => {
    const files = [...e.clipboardData.files];
    if (!takes || !files.length) return;
    e.preventDefault();
    take.current(files);
  };
  const { source, onOpened } = useBoxList(t, offers, attach?.onAdd, attach?.files ?? NO_FILES);
  const researching = research && "onRemove" in research ? research : null;
  const root = useRef<HTMLDivElement>(null);
  // The button and the chip take each other's place, so the one just pressed is gone: the keyboard goes to the text.
  const toText = (run: () => void) => () => {
    run();
    root.current?.querySelector<HTMLElement>('.md-editor.brief [contenteditable="true"]')?.focus();
  };
  const classes = ["composer", className, over && "dropping"].filter(Boolean).join(" ");
  return (
    <div className={classes} ref={root} {...drop}>
      {children}
      {plain ? (
        <textarea
          aria-label={label}
          placeholder={label}
          value={value}
          disabled={disabled}
          style={minHeight ? { minHeight } : undefined}
          onPaste={onPaste}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter starts a new line, as in chat apps.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) onSubmit();
            }
          }}
        />
      ) : (
        <div
          className="composer-text"
          // The text itself is as tall as the box, so a click anywhere in it puts the caret in the text.
          style={minHeight ? ({ "--text-min": `${Math.max(0, minHeight - 20)}px` } as CSSProperties) : undefined}
        >
          <MarkdownEditor
            brief
            value={value}
            onChange={onChange}
            label={label}
            placeholder={researching ? t("research.ask") : (hint ?? (offers && t(boxHint(offers))))}
            list={source}
            onListOpened={onOpened}
            readOnly={disabled}
            onEnter={() => {
              if (canSend) onSubmit();
            }}
            onFiles={takes ? (files) => take.current(files) : undefined}
          />
        </div>
      )}
      <div className="in">
        <button
          type="button"
          className="iconbtn"
          title={t("composer.attach")}
          aria-label={t("composer.attach")}
          disabled={disabled || !attach}
          onClick={attach?.onAdd}
        >
          <Icon name="add" />
        </button>
        {research && "onAdd" in research && (
          <button
            type="button"
            className="iconbtn"
            title={t("research.name")}
            aria-label={t("research.name")}
            disabled={disabled || research.disabled}
            onClick={toText(research.onAdd)}
          >
            <Icon name="world-2" />
          </button>
        )}
        <span className="atts">
          {researching && (
            <span className="attached skill-chip" title={t("research.chip")}>
              <Icon name="world-2" />
              <span className="truncate">{t("research.name")}</span>
              <button
                type="button"
                className="x"
                title={t("research.off")}
                aria-label={t("research.off")}
                onClick={toText(researching.onRemove)}
              >
                <Icon name="close" />
              </button>
            </span>
          )}
          {skill && (
            <span className="attached skill-chip" title={t("box.skillChip")}>
              <Icon name="magic-2" />
              <span className="sr-only">{t("box.skillChip")}: </span>
              <span className="truncate">{skill.title}</span>
              <button
                type="button"
                className="x"
                title={t("box.skillBack")}
                aria-label={t("box.skillBack")}
                onClick={skill.onRemove}
              >
                <Icon name="close" />
              </button>
            </span>
          )}
          {attach?.files.map((path) => {
            const name = path.split(/[\\/]/).pop() ?? path;
            return (
              <span className="attached" key={path} title={path}>
                <Icon name="file" />
                <span className="truncate">{name}</span>
                <button
                  type="button"
                  className="x"
                  aria-label={t("composer.remove", { name })}
                  onClick={() => attach.onRemove(path)}
                >
                  <Icon name="close" />
                </button>
              </span>
            );
          })}
        </span>
        {onSaveLater && (
          <button type="button" className="tbtn later" disabled={!canSend || laterDisabled} onClick={onSaveLater}>
            {laterLabel ?? t("composer.later")}
          </button>
        )}
        {beforeSend}
        <button
          type="button"
          className="send"
          // The box no longer says it in its own text, so the button does: a message waits until the AI stops.
          title={sendOff ? label : withShortcut(researching ? t("research.prepare") : sendLabel, "Enter")}
          aria-label={researching ? t("research.prepare") : sendLabel}
          disabled={!canSend}
          onClick={onSubmit}
        >
          <Icon name="arrow-up" />
        </button>
      </div>
      {tooLong && (
        <p className="toolong" role="alert">
          {t("composer.tooLong", { max: BRIEF_MAX.toLocaleString() })}
        </p>
      )}
    </div>
  );
}
