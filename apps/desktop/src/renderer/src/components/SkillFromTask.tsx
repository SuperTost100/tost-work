import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import { type ReactNode, useContext, useEffect, useState } from "react";
import { WorkingDots } from "@/components/TaskTag";
import { Icon } from "@/lib/Icon";
import type { FromTask } from "@/lib/useSkillEdits";
import { LanguageContext, useT } from "@/lib/useT";
import type { MessageKey } from "../../../shared/i18n";
import { hhmm } from "../../../shared/jobText";
import type { Skill, Task } from "../../../shared/model";
import type { WritingProgress } from "../../../shared/skillAi";
import { KEEP_MAX, type markedLines, type SkillSource, skillFrom } from "../../../shared/skillFromTask";
import { writingNow } from "./SkillAi";

/** What a draft remembers of the task it's made from, before the AI has read it. */
export const fromTask = (task: Task, keep: string): FromTask => ({
  taskId: task.id,
  title: task.title,
  projectId: task.projectId,
  messages: task.messages.filter((m) => m.from === "user" && !m.answers).length,
  answers: task.messages
    .flatMap((m) => m.answers ?? [])
    .filter((a) => [...(a.picked ?? []), a.answer].join("").trim() !== "").length,
  keep,
  sources: [],
  files: [],
  leftOut: [],
  stillIn: [],
  similar: null,
});

/**
 * The row in a task's side panel that makes a skill from it (#165), under the skills it followed. While the task works
 * it says when it can be used, and once there's a skill made from the task, it opens that one.
 */
export function MakeSkillRow({
  task,
  skills,
  onMake,
  onOpen,
}: {
  task: Task;
  /** The user's skills, where one made from this task is looked for. */
  skills: Skill[];
  onMake: () => void;
  onOpen: (skillId: string) => void;
}) {
  const t = useT();
  const state = skillFrom(task);
  const made = skills.find((s) => s.madeFrom === task.id);
  const skill = made ?? skills.find((s) => s.updatedFrom?.includes(task.id));
  if (state === "none") return null;
  if (state === "busy" && !skill)
    return (
      <div className="setrow mk off">
        <Icon name="add" />
        <span className="grow">
          <span className="k">{t("fromTask.row")}</span>
          <span className="v">{t("fromTask.rowBusy")}</span>
        </span>
      </div>
    );
  return (
    <button type="button" className="setrow press mk" onClick={() => (skill ? onOpen(skill.id) : onMake())}>
      <Icon name={skill ? "magic-2" : "add"} />
      <span className="grow">
        <span className="k">{skill ? skill.title : t("fromTask.row")}</span>
        <span className="v">{t(made ? "fromTask.made" : skill ? "fromTask.updated" : "fromTask.rowText")}</span>
      </span>
      <span className="act">{t(skill ? "fromTask.open" : "fromTask.make")}</span>
    </button>
  );
}

/** Enter with ⌘ or Ctrl goes ahead, as in the box where a skill is described. */
const goes = (e: React.KeyboardEvent) => e.key === "Enter" && (e.metaKey || e.ctrlKey);

/**
 * The small box that asks what the skill should keep, before the AI starts (Tost, #165). `held` says why it can't
 * start now: there's a new skill already, which it offers to open, or the AI is writing another one.
 */
export function MakeSkillDialog({
  task,
  held,
  onWrite,
  onOpenDraft,
  onClose,
}: {
  /** The task, or null while the box is closed. */
  task: Pick<Task, "id" | "title"> | null;
  held: "draft" | "writing" | null;
  onWrite: (keep: string) => void;
  onOpenDraft: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const [keep, setKeep] = useState("");
  // Each task starts with an empty box.
  const [last, setLast] = useState(task?.id);
  if (last !== task?.id) {
    setLast(task?.id);
    setKeep("");
  }
  return (
    <Dialog.Root open={task !== null} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="dlg-backdrop" />
        <Dialog.Popup className="dlg make-skill">
          <Dialog.Title className="dlg-title">{t("task.makeSkill")}</Dialog.Title>
          {held ? (
            <Dialog.Description className="report-p">
              {t(held === "draft" ? "fromTask.inProgress" : "fromTask.writingOther")}
            </Dialog.Description>
          ) : (
            <label className="fld">
              <span>{t("fromTask.keep")}</span>
              <textarea
                className="input area"
                rows={3}
                maxLength={KEEP_MAX}
                placeholder={t("fromTask.keepPlaceholder")}
                aria-describedby="keep-hint"
                value={keep}
                onChange={(e) => setKeep(e.target.value)}
                onKeyDown={(e) => {
                  if (!goes(e)) return;
                  e.preventDefault();
                  onWrite(keep.trim());
                }}
              />
            </label>
          )}
          {!held && (
            <p className="keep-hint" id="keep-hint">
              {t("fromTask.keepHint")}
            </p>
          )}
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
            <Dialog.Close className="btn">{t("dialog.cancel")}</Dialog.Close>
            {held === "draft" ? (
              <button type="button" className="btn dark" onClick={onOpenDraft}>
                {t("fromTask.openDraft")}
              </button>
            ) : (
              <button type="button" className="btn dark" disabled={held !== null} onClick={() => onWrite(keep.trim())}>
                {t("fromTask.write")}
              </button>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** "from the task {task}.", with the task's title set apart, as a link while the task is there. */
function OfTask({ title, children }: { title: string; children: ReactNode }) {
  const [before, rest = ""] = useT()("fromTask.of").split("{task}");
  // A title that ends as a sentence does, or was cut with an ellipsis, ends this one too.
  const after = /[.!?…]$/.test(title) ? rest.replace(/^\./, "") : rest;
  return (
    <>
      {before}
      {children}
      {after}
    </>
  );
}

/**
 * The box at the top of a skill that comes from a task, in the place of the description: the task, what the user wants
 * to keep, and while the AI writes, what it's doing.
 */
export function TaskBox({
  from,
  project,
  writing,
  held,
  error,
  onKeep,
  onWrite,
  onStop,
}: {
  from: FromTask;
  /** The name of the task's project, if it has one. */
  project: string | null;
  writing: WritingProgress | null;
  /** The AI is writing another skill. */
  held: boolean;
  error: string | null;
  onKeep: (keep: string) => void;
  onWrite: () => void;
  onStop: () => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const count = (key: "messages" | "answers") =>
    from[key] > 0 && t(from[key] === 1 ? `fromTask.${key}.one` : `fromTask.${key}.many`, { n: String(from[key]) });
  const said = [count("messages"), count("answers")].filter((s): s is string => s !== false);
  const facts = [project, new Intl.ListFormat(lang, { type: "conjunction" }).format(said)].filter(Boolean).join(" · ");
  const doing = !writing
    ? null
    : !writing.ai
      ? t("make.starting")
      : writing.cleaning
        ? t("fromTask.cleaning", { ai: writing.ai })
        : writing.fields.title === undefined
          ? t("fromTask.reading", { ai: writing.ai })
          : t(`make.writing.${writingNow(writing.fields)}` as MessageKey, { ai: writing.ai });
  return (
    <div className="ai-make">
      <div className="composer ai-box">
        <div className="from-task">
          <Icon name="chat-3" />
          <span className="grow">
            <span className="k">{t("fromTask.box")}</span>
            <b>{from.title}</b>
            <span className="v">{facts}</span>
          </span>
        </div>
        {writing ? (
          from.keep.trim() && <p className="from-keep">{from.keep}</p>
        ) : (
          <textarea
            rows={2}
            maxLength={KEEP_MAX}
            aria-label={t("fromTask.keep")}
            placeholder={t("fromTask.keep")}
            value={from.keep}
            onChange={(e) => onKeep(e.target.value)}
            onKeyDown={(e) => {
              if (!goes(e) || held) return;
              e.preventDefault();
              onWrite();
            }}
          />
        )}
        <div className="in">
          {doing && (
            <div className="working" role="status">
              <WorkingDots />
              <span className="truncate">{doing}</span>
            </div>
          )}
          <span className="grow" />
          {writing ? (
            <button type="button" className="btn" onClick={onStop}>
              <Icon name="stop" />
              {t("make.stop")}
            </button>
          ) : (
            <button type="button" className="btn dark" disabled={held} onClick={onWrite}>
              {error && <Icon name="refresh-2" />}
              {t(error ? "fromTask.again" : "fromTask.write")}
            </button>
          )}
        </div>
      </div>
      {error && !writing && (
        <p className="fld-error ai-error" role="alert">
          <Icon name="alert" />
          <span>{t("fromTask.failed", { reason: error })}</span>
        </p>
      )}
      {!writing && <p className="ai-hint">{t(held ? "fromTask.writingOther" : "fromTask.keepHint")}</p>}
    </div>
  );
}

/** What the note says about the marked lines, by how many there are and what they come from. */
function markedText(t: ReturnType<typeof useT>, { count, messages, answers }: ReturnType<typeof markedLines>): string {
  const from = messages && answers ? "both" : answers ? "answers" : "messages";
  if (count === 0) return "";
  return count === 1
    ? t(from === "answers" ? "fromTask.marked.one.answers" : "fromTask.marked.one.messages")
    : t(`fromTask.marked.many.${from}`, { n: String(count) });
}

/**
 * The note over a draft made from a task, or over the changes it proposes to a skill the user has: which AI wrote it,
 * from which task, what the marks are, what it decided and left out, and the way back.
 */
export function FromTaskNote({
  ai,
  from,
  decided,
  marked,
  stillIn,
  version,
  latest,
  busy,
  onOpenTask,
  onRewrite,
  onDiscard,
}: {
  ai: string;
  from: FromTask;
  decided: string[];
  marked: ReturnType<typeof markedLines>;
  /** Words of that one job that are in the draft now. */
  stillIn: string[];
  /** The skill's version, when these are changes to it. */
  version: number;
  /** The newest version kept, which a save follows also after going back to an earlier one. */
  latest: number;
  busy: boolean;
  /** Missing when the task is gone. */
  onOpenTask?: () => void;
  onRewrite: () => void;
  onDiscard: () => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const { update } = from;
  const list = (items: string[]) => new Intl.ListFormat(lang, { type: "conjunction" }).format(items);
  const quoted = (items: string[]) => list(items.map((item) => (lang === "it" ? `«${item}»` : `"${item}"`)));
  const facts: [key: string, text: string, tone?: "yours" | "warn"][] = [];
  if (update) {
    const count = marked.count;
    const isNew = t(count === 1 ? "fromTask.new.one" : "fromTask.new.many", { n: String(count) });
    if (count)
      facts.push(["marks", marked.messages || marked.answers ? `${isNew} ${t("fromTask.new.from")}` : isNew, "yours"]);
    if (update.against.length)
      facts.push([
        "against",
        t(update.against.length === 1 ? "fromTask.against" : "fromTask.againstMany", { list: quoted(update.against) }),
        "warn",
      ]);
    if (stillIn.length) facts.push(["still", t("fromTask.stillIn", { list: quoted(stillIn) }), "warn"]);
    facts.push([
      "unsaved",
      version > 0
        ? t("fromTask.unsavedVersion", { next: String(latest + 1), now: String(version) })
        : t("fromTask.unsaved"),
    ]);
  } else {
    if (marked.count) facts.push(["marks", markedText(t, marked), "yours"]);
    else if (from.messages <= 1 && from.answers === 0) facts.push(["marks", t("fromTask.noMarks")]);
    if (stillIn.length) facts.push(["still", t("fromTask.stillIn", { list: quoted(stillIn) }), "warn"]);
    if (decided.length) facts.push(["decided", t("fromTask.decided", { list: list(decided) })]);
    if (from.leftOut.length) facts.push(["left", t("fromTask.leftOut", { list: list(from.leftOut) })]);
  }
  return (
    <div className="md-note ai-note" role="status">
      <Icon name="information" />
      <div>
        <span>
          <b>{t(update ? "fromTask.changesBy" : "fromTask.draftBy", { ai })}</b>{" "}
          <OfTask title={from.title}>
            {onOpenTask ? (
              <button type="button" className="link" onClick={onOpenTask}>
                {from.title}
              </button>
            ) : (
              from.title
            )}
          </OfTask>{" "}
          {t(update ? "fromTask.rest" : "fromTask.draftCheck")}
        </span>
        <ul className="facts">
          {facts.map(([key, text, tone]) => (
            <li key={key} className={tone}>
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <div className="acts">
          {!update && (
            <button type="button" className="btn" disabled={busy} onClick={onRewrite}>
              <Icon name="refresh-2" />
              {t("make.rewrite")}
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={onDiscard}>
            {t(update ? "fromTask.discard" : "make.discard")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The skill the user already has for the same work, said before anything else, with the two ways to go on. */
export function SimilarSkill({
  name,
  writing,
  held,
  error,
  onUpdate,
  onKeepNew,
  onStop,
}: {
  name: string;
  /** While the AI adds the draft's rules to that skill. */
  writing: { ai: string } | null;
  /** The AI is writing another skill. */
  held: boolean;
  error: string | null;
  onUpdate: () => void;
  onKeepNew: () => void;
  onStop: () => void;
}) {
  const t = useT();
  return (
    <div className="similar">
      <Icon name="magic-2" />
      <div className="grow">
        <span role="status">
          <b>{t("fromTask.similar", { name })}</b> {t("fromTask.similarText")}
        </span>
        {error && !writing && (
          <p className="fld-error ai-error" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </p>
        )}
        <div className="acts">
          {writing ? (
            <>
              <div className="working" role="status">
                <WorkingDots />
                <span className="truncate">
                  {writing.ai ? t("fromTask.adding", { ai: writing.ai, name }) : t("make.starting")}
                </span>
              </div>
              <span className="grow" />
              <button type="button" className="btn" onClick={onStop}>
                <Icon name="stop" />
                {t("make.stop")}
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn dark" disabled={held} onClick={onUpdate}>
                {t("fromTask.update", { name })}
              </button>
              <button type="button" className="btn" onClick={onKeepNew}>
                {t("fromTask.keepNew")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** The message a marked line comes from, in a card beside its mark. */
export function SourceCard({
  shown,
  onClose,
  onOpenTask,
}: {
  shown: { source: SkillSource; mark: HTMLElement } | null;
  onClose: () => void;
  /** Opens the task at the message. Missing when the task is gone. */
  onOpenTask?: (message: number) => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const source = shown?.source;
  // The mark is part of the editor's drawing, so it's told here that its card is open.
  const mark = shown?.mark;
  useEffect(() => {
    mark?.setAttribute("aria-expanded", "true");
    return () => mark?.setAttribute("aria-expanded", "false");
  }, [mark]);
  const at = source ? new Date(source.at) : new Date();
  const today = at.toDateString() === new Date().toDateString();
  const when = {
    time: hhmm(at),
    date: at.toLocaleDateString(lang, { day: "numeric", month: "long" }),
  };
  const kind = source?.question === undefined ? "Message" : "Answer";
  return (
    <Popover.Root
      open={shown !== null}
      onOpenChange={(open, { event }) => {
        // A click on a mark is the mark's own: it closes its card, or shows another message in it.
        const onMark = event.target instanceof Element && event.target.closest(".md-editor .src");
        if (!open && !onMark) onClose();
      }}
    >
      <Popover.Portal>
        <Popover.Positioner anchor={shown?.mark} side="bottom" align="end" sideOffset={6}>
          <Popover.Popup className="menu src-pop" finalFocus={false}>
            {source && (
              <>
                <Popover.Title render={<span />} className="k">
                  {t(today ? `fromTask.from${kind}` : `fromTask.from${kind}On`, when)}
                </Popover.Title>
                {source.question === undefined ? (
                  <p>{lang === "it" ? `«${source.text}»` : `"${source.text}"`}</p>
                ) : (
                  <>
                    <p>{source.question}</p>
                    <p>
                      <b>{source.text}</b>
                    </p>
                  </>
                )}
                {onOpenTask && (
                  <button type="button" className="tbtn" onClick={() => onOpenTask(source.message)}>
                    <Icon name="chat-3" />
                    {t("fromTask.openThere")}
                  </button>
                )}
              </>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
