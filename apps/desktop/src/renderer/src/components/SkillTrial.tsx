import { useEffect, useMemo, useRef, useState } from "react";
import { messageHtml } from "@/components/AgentMessage";
import { FileLine, fileName } from "@/components/FileLine";
import { WorkingDots } from "@/components/TaskTag";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import { ACTIVITY_ICON, duration, useActivityText } from "@/screens/Task";
import type { SaveResult, TostWorkApi } from "../../../shared/api";
import { nameFromId } from "../../../shared/modelChoice";
import { TRIAL_ASK_MAX, TRIAL_FILES_MAX, type Trial } from "../../../shared/skillAi";

/** How many of the latest activity lines a running trial shows. */
const DOING_LINES = 6;

/** The request a trial starts with, by how many files it has (Tost, #162): the user can change it. */
export const askFor = (files: number) =>
  files === 0 ? "trial.askNone" : files === 1 ? "trial.askOne" : "trial.askMany";

/** The AI's answer, with its paragraphs, lists and bold, as in a task. */
function Answer({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const html = useMemo(() => messageHtml(text), [text]);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = html;
  }, [html]);
  return <div className="trial-answer agent" ref={ref} />;
}

/**
 * A trial of the skill's draft (#162, A), in the side column next to the skill: first the files, the request and the
 * AI, then what the AI is doing, then what it answered, what it decided by itself and the files it made. The result
 * stays until the next trial or until the user leaves the skill.
 */
export function SkillTrial({
  api,
  trial,
  files,
  taskFiles = [],
  onFiles,
  ask,
  onAsk,
  picker,
  stale,
  ranOn,
  error,
  starting,
  onStart,
  onStop,
  onClose,
}: {
  api: TostWorkApi;
  /** The trial started last, while it runs and once it ended. Null before the first. */
  trial: Trial | null;
  files: string[];
  /** The ones of these the draft's task was given (#165), which say so. */
  taskFiles?: string[];
  onFiles: (files: string[]) => void;
  ask: string;
  onAsk: (text: string) => void;
  /** The AI to try it with, from Advanced. */
  picker?: React.ReactNode;
  /** The skill changed since the trial started. */
  stale: boolean;
  /** What the trial ran on: the unsaved draft or a saved version. */
  ranOn: string;
  /** Why the last trial couldn't start. */
  error: string | null;
  /** A trial is on its way, or the AI is writing the skill: Start waits for it. */
  starting: boolean;
  onStart: () => void;
  onStop: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const activityText = useActivityText();
  const [saved, setSaved] = useState<SaveResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // A new trial starts without the last one's save or error.
  const trialId = trial?.id;
  useEffect(() => {
    if (trialId === undefined) return;
    setSaved(null);
    setProblem(null);
  }, [trialId]);
  // The trial on screen now, for an answer that comes back after another trial has started: it's dropped.
  const trialNow = useRef(trialId);
  trialNow.current = trialId;
  /**
   * Runs a file operation of this trial: it starts without the last one's error, and what it ends with, the error
   * included, shows only while the same trial is on screen.
   */
  const fileOp = <T,>(work: Promise<T>, done: (result: T) => void) => {
    const id = trialNow.current;
    setProblem(null);
    void work.then(
      (result) => trialNow.current === id && done(result),
      (err: unknown) => trialNow.current === id && setProblem(errorText(err)),
    );
  };
  const pick = () =>
    fileOp(api.files.pick(), (picked) => {
      if (picked.length) onFiles([...new Set([...files, ...picked])].slice(0, TRIAL_FILES_MAX));
    });
  const saveCopy = (id: string) =>
    fileOp(api.trials.saveCopy(id), (result) => {
      if (result?.saved.length) setSaved(result);
    });
  const head = (
    <div className="trial-h">
      <b>{t("trial.title")}</b>
      <button
        type="button"
        className="iconbtn"
        aria-label={t("trial.close")}
        title={t("trial.close")}
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
    </div>
  );
  const shownError = problem && (
    <p className="fld-error ai-error" role="alert">
      <Icon name="alert" />
      <span>{problem}</span>
    </p>
  );

  if (!trial)
    return (
      <>
        {head}
        <p className="lead">{t("trial.lead")}</p>
        <p className="trial-note">
          <Icon name="information" />
          <span>{t("trial.noQuestions")}</span>
        </p>
        <h3>{t("trial.files")}</h3>
        {files.length === 0 ? (
          <button type="button" className="trial-pick" onClick={pick}>
            <Icon name="upload-2" />
            {t("trial.pick")}
          </button>
        ) : (
          <>
            {files.map((path) => (
              <FileLine
                key={path}
                path={path}
                sub={taskFiles.includes(path) ? t("fromTask.trialFile") : undefined}
                action={
                  <button
                    type="button"
                    className="x"
                    aria-label={t("trial.remove", { name: fileName(path) })}
                    title={t("trial.remove", { name: fileName(path) })}
                    onClick={() => onFiles(files.filter((f) => f !== path))}
                  >
                    <Icon name="close" />
                  </button>
                }
              />
            ))}
            {files.length < TRIAL_FILES_MAX && (
              <button type="button" className="tbtn add" onClick={pick}>
                <Icon name="add" />
                {t("trial.addFile")}
              </button>
            )}
          </>
        )}
        <h3>
          <label htmlFor="trial-ask">{t("trial.ask")}</label>
        </h3>
        <textarea
          id="trial-ask"
          className="input area"
          rows={3}
          maxLength={TRIAL_ASK_MAX}
          value={ask}
          onChange={(e) => onAsk(e.target.value)}
        />
        {picker && (
          <>
            <h3>{t("trial.aiHead")}</h3>
            {picker}
          </>
        )}
        {error && (
          <p className="fld-error ai-error" role="alert">
            <Icon name="alert" />
            <span>{error}</span>
          </p>
        )}
        {shownError}
        <div className="go">
          <button type="button" className="btn dark" disabled={!ask.trim() || starting} onClick={onStart}>
            <Icon name="play" />
            {t("trial.start")}
          </button>
        </div>
        <p className="fine">{t(files.length ? "trial.fine" : "trial.fineNone")}</p>
      </>
    );

  const asked = (
    <>
      {trial.files.length > 0 && (
        <>
          <h3>{t("trial.files")}</h3>
          {trial.files.map((name) => (
            <FileLine key={name} path={name} />
          ))}
        </>
      )}
      <h3>{t("trial.asked")}</h3>
      <p className="asked">{trial.ask}</p>
    </>
  );

  if (trial.status === "running") {
    const lines = trial.activity.slice(-DOING_LINES);
    return (
      <>
        {head}
        {asked}
        <h3>{t("trial.doing")}</h3>
        <ol className="trial-doing" aria-live="polite">
          {lines.length === 0 ? (
            <li>
              <WorkingDots />
              <span className="truncate">{t("make.starting")}</span>
            </li>
          ) : (
            lines.map((a) => (
              // A line's first tool call names it; one without calls is told apart by when it came and what it says.
              <li key={a.ids?.[0] ?? `${a.at}-${a.kind}-${a.target ?? ""}`}>
                <Icon name={ACTIVITY_ICON[a.kind]} />
                <span className="truncate">{activityText(a)}</span>
              </li>
            ))
          )}
        </ol>
        <div className="go">
          <button type="button" className="btn" onClick={onStop}>
            <Icon name="stop" />
            {t("make.stop")}
          </button>
        </div>
      </>
    );
  }

  if (trial.status !== "done")
    return (
      <>
        {head}
        {asked}
        <p className="fld-error ai-error trial-end" role="alert">
          <Icon name={trial.status === "failed" ? "alert" : "information"} />
          <span>
            {trial.status === "failed" ? t("trial.failed", { reason: trial.error ?? "" }) : t("trial.stopped")}
          </span>
        </p>
        <div className="go">
          <button type="button" className="btn dark" disabled={starting} onClick={onStart}>
            <Icon name="refresh-2" />
            {t("trial.retry")}
          </button>
        </div>
      </>
    );

  const took = trial.endedAt ? duration(Date.parse(trial.endedAt) - Date.parse(trial.startedAt)) : "";
  return (
    <>
      {head}
      {stale && (
        <p className="trial-stale">
          <Icon name="information" />
          <span>{t("trial.stale")}</span>
        </p>
      )}
      <div className={stale ? "trial-was" : undefined}>
        {asked}
        <h3>{t("trial.answered")}</h3>
        {trial.answer.trim() ? <Answer text={trial.answer} /> : null}
        {trial.decided.length > 0 && (
          <>
            <h3>{t("trial.decided")}</h3>
            <ul className="trial-decided">
              {trial.decided.map((d) => (
                <li key={d.text}>
                  {d.text}
                  {d.detail && <span className="t3"> · {d.detail}</span>}
                </li>
              ))}
            </ul>
          </>
        )}
        {trial.made.length > 0 && (
          <>
            <h3>{t("trial.made")}</h3>
            {trial.made.map((path) => (
              <FileLine key={path} path={path} onOpen={() => fileOp(api.trials.open(trial.id, path), () => {})} />
            ))}
            <button type="button" className="tbtn add" onClick={() => saveCopy(trial.id)}>
              <Icon name="download-2" />
              {t("trial.saveCopy")}
            </button>
            {saved && (
              <p className="fine" role="status" title={saved.folder}>
                {t("quick.saved", { folder: saved.folder })}
              </p>
            )}
          </>
        )}
        {shownError}
        <p className="trial-meta">{[ranOn, nameFromId(trial.model), took].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="go">
        <button type="button" className={stale ? "btn dark" : "btn"} disabled={starting} onClick={onStart}>
          <Icon name="refresh-2" />
          {t("trial.again")}
        </button>
      </div>
      <p className="fine">{t("trial.stays")}</p>
    </>
  );
}
