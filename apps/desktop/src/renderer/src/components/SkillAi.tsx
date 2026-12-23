import { useContext } from "react";
import { WorkingDots } from "@/components/TaskTag";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import type { MessageKey } from "../../../shared/i18n";
import { DESCRIBE_MAX, type SkillPartial } from "../../../shared/skillAi";

/** The three examples under the box, the same for everyone (Tost, #161). */
const EXAMPLES = [1, 2, 3] as const;

/** The field the AI is writing now: the first one that hasn't arrived. */
export function writingNow(fields: SkillPartial): "title" | "description" | "steps" {
  if (fields.title === undefined) return "title";
  if (fields.description === undefined) return "description";
  return "steps";
}

/**
 * The box at the top of an empty skill where the user describes it to the AI (#161, A), with the three examples, and
 * while the AI writes, what it's writing and Stop. In the page's invitation, with no skill yet, it comes with "or
 * Write it yourself" instead of a hint.
 */
export function MakeBox({
  text,
  onText,
  writing,
  onWrite,
  onStop,
  error,
  picker,
  hint,
  held = false,
  onByHand,
}: {
  text: string;
  onText: (text: string) => void;
  /** While the AI writes: its name, once known, and the fields that arrived. */
  writing: { ai: string; fields: SkillPartial } | null;
  onWrite: () => void;
  onStop: () => void;
  error: string | null;
  /** The AI to write with, from Advanced. */
  picker?: React.ReactNode;
  /** The line under the examples. */
  hint?: string;
  /** While the AI writes another skill, as it writes one at a time. */
  held?: boolean;
  /** In the page's invitation, which has no fields to write in. */
  onByHand?: () => void;
}) {
  const t = useT();
  const busy = writing !== null;
  const ready = text.trim().length > 0 && !held;
  const doing = writing
    ? writing.ai
      ? t(`make.writing.${writingNow(writing.fields)}` as MessageKey, { ai: writing.ai })
      : t("make.starting")
    : null;
  return (
    <div className="ai-make">
      <div className="composer ai-box">
        <textarea
          id="ai-text"
          rows={3}
          maxLength={DESCRIBE_MAX}
          aria-label={t("make.aria")}
          placeholder={t("make.placeholder")}
          readOnly={busy}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            // ⌘ or Ctrl and Enter writes, as a description often runs over several lines.
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && ready && !busy) {
              e.preventDefault();
              onWrite();
            }
          }}
        />
        <div className="in">
          {doing && (
            <div className="working" role="status">
              <WorkingDots />
              <span className="truncate">{doing}</span>
            </div>
          )}
          <span className="grow" />
          {busy ? (
            <button type="button" className="btn" onClick={onStop}>
              <Icon name="stop" />
              {t("make.stop")}
            </button>
          ) : (
            <button type="button" className="btn dark" disabled={!ready} onClick={onWrite}>
              {t("make.write")}
            </button>
          )}
        </div>
      </div>
      {picker && !busy && <div className="under">{picker}</div>}
      {error && (
        <p className="fld-error ai-error" role="alert">
          <Icon name="alert" />
          <span>{t("make.failed", { reason: error })}</span>
        </p>
      )}
      {!busy && (
        <p className="ai-ex">
          <span>{t("make.examples")}</span>
          {EXAMPLES.map((n) => (
            <button
              type="button"
              key={n}
              onClick={() => onText(t(`make.ex${n}.text` as MessageKey))}
              aria-label={t("make.example", { name: t(`make.ex${n}.label` as MessageKey) })}
              title={t(`make.ex${n}.text` as MessageKey)}
            >
              {t(`make.ex${n}.label` as MessageKey)}
            </button>
          ))}
        </p>
      )}
      {!busy && hint && <p className="ai-hint">{hint}</p>}
      {!busy && onByHand && (
        <p className="invite-or">
          <span>{t("make.or")}</span>
          <button type="button" className="btn" onClick={onByHand}>
            <Icon name="pencil" />
            {t("make.byHand")}
          </button>
        </p>
      )}
    </div>
  );
}

/** The lines of each skeleton, by how wide each one is, as the mockup draws them. */
const SKELETONS = { when: ["s1:88", "s2:52"], steps: ["s1:34", "s2:92", "s3:81", "s4:28", "s5:86", "s6:64"] };

/** Lines the shape of a text the AI is still writing. */
export function Skeleton({ of }: { of: keyof typeof SKELETONS }) {
  return (
    <div className="skel" aria-hidden="true">
      {SKELETONS[of].map((line) => (
        <i key={line} style={{ width: `${line.split(":")[1]}%` }} />
      ))}
    </div>
  );
}

/**
 * The note over the AI's draft (#161): which AI wrote it, what it decided that the description didn't say, and the
 * two ways back, Rewrite and Discard the draft. There's no back-and-forth with the AI about the draft.
 */
export function DraftNote({
  ai,
  decided,
  onRewrite,
  onDiscard,
}: {
  ai: string;
  decided: string[];
  onRewrite: () => void;
  onDiscard: () => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const list = new Intl.ListFormat(lang, { type: "conjunction" }).format(decided);
  return (
    <div className="md-note ai-note" role="status">
      <Icon name="information" />
      <div>
        <span>
          <b>{t("make.draftBy", { ai })}</b> {t("make.draftCheck")}
        </span>
        {decided.length > 0 && (
          <>
            <br />
            <span>{t("make.decided", { list })}</span>
          </>
        )}
        <div className="acts">
          <button type="button" className="btn" onClick={onRewrite}>
            <Icon name="refresh-2" />
            {t("make.rewrite")}
          </button>
          <button type="button" className="btn" onClick={onDiscard}>
            {t("make.discard")}
          </button>
        </div>
      </div>
    </div>
  );
}
