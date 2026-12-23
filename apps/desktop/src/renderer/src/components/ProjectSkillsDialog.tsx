import { Dialog } from "@base-ui/react/dialog";
import { useRef, useState } from "react";
import { Switch } from "@/components/Switch";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import { LEVELS, type Level, type Project, type Skill, type SkillPlace, skillOn } from "../../../shared/model";

const atLeast = (level: Level, wanted: Level) => LEVELS.indexOf(level) >= LEVELS.indexOf(wanted);

/** The user's skills of every project, and the ones kept in this project, as the project's row counts them. */
export function projectSkills(skills: Skill[], projectId: string) {
  const mine = skills.filter((s) => !s.builtIn && !s.only);
  return {
    mine,
    only: skills.filter((s) => !s.builtIn && s.only?.includes(projectId)),
    guides: skills.filter((s) => s.builtIn),
    on: mine.filter((s) => skillOn(s, projectId)).length,
  };
}

/**
 * A project's skills, as a card over its page: a switch for each skill, with its "When to use it", since that's what
 * decides whether a task reads it. Each switch saves at once; the changes count from the next task. What the card holds
 * follows the level: Beginner switches their own skills, Intermediate also has the project's own ones, and Advanced
 * can switch off the guides Tost Work comes with. A group the level doesn't offer still shows while it has something in
 * it that's set, so nothing set earlier is out of reach.
 */
export function ProjectSkillsDialog({
  project,
  skills,
  level,
  onSetOn,
  onNew,
  onEdit,
  onClose,
}: {
  project: Project;
  skills: Skill[];
  level: Level;
  /** Switches a skill in this project, and resolves with where it's on now. */
  onSetOn: (skill: Skill, on: boolean) => Promise<SkillPlace>;
  /** Makes a new skill of this project only, and opens it. */
  onNew: () => void;
  /** Opens a skill of this project in Skills. */
  onEdit: (skill: Skill) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  // Switches answer at once, so a quick second click can't wait on the first. Once a skill has no save left on its way,
  // its switch shows `skills` again, which has every save that went through, so failed ones leave it as it was saved.
  const [shown, setShown] = useState<ReadonlyMap<string, boolean>>(new Map());
  const saving = useRef(new Map<string, number>());
  const { mine, only, guides } = projectSkills(skills, project.id);
  const isOn = (s: Skill) => shown.get(s.id) ?? skillOn(s, project.id);
  const flip = (s: Skill, on: boolean) => {
    setError(null);
    saving.current.set(s.id, (saving.current.get(s.id) ?? 0) + 1);
    setShown((m) => new Map(m).set(s.id, on));
    onSetOn(s, on)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => {
        const left = (saving.current.get(s.id) ?? 1) - 1;
        saving.current.set(s.id, left);
        if (left > 0) return;
        setShown((m) => {
          const next = new Map(m);
          next.delete(s.id);
          return next;
        });
      });
  };
  const showOnly = atLeast(level, "intermediate") || only.length > 0;
  const showGuides = guides.length > 0 && (atLeast(level, "advanced") || guides.some((g) => !skillOn(g, project.id)));
  const groups = 1 + (showOnly ? 1 : 0) + (showGuides ? 1 : 0);
  const row = (s: Skill, edit: boolean) => (
    <div key={s.id} className={s.builtIn ? "srow plain" : "srow"}>
      <div className="lbl">
        <b>{s.title}</b>
        {!s.builtIn && s.description.trim() && <span title={s.description}>{s.description}</span>}
      </div>
      {edit && (
        <button type="button" className="tbtn" onClick={() => onEdit(s)}>
          {t("project.edit")}
        </button>
      )}
      <Switch label={t("projectSkills.use", { title: s.title })} on={isOn(s)} onChange={(on) => flip(s, on)} />
    </div>
  );
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="dlg-backdrop" />
        <Dialog.Popup className="modal skillsmodal">
          <div className="mh">
            <Dialog.Title render={<b className="grow" />}>
              {t("projectSkills.title", { name: project.name })}
            </Dialog.Title>
          </div>
          <div className="sb">
            <p>{t("projectSkills.lead")}</p>
            {/* With one group, as at Beginner, the list needs no heading. */}
            {groups > 1 && <h3>{t("projectSkills.yours")}</h3>}
            {mine.length === 0 && <p className="t3 none">{t("projectSkills.none")}</p>}
            {mine.map((s) => row(s, false))}
            {showOnly && (
              <>
                <h3>{t("projectSkills.only")}</h3>
                {only.map((s) => row(s, true))}
                {atLeast(level, "intermediate") && (
                  <button type="button" className="tbtn add" onClick={onNew}>
                    <Icon name="add" />
                    {t("projectSkills.new")}
                  </button>
                )}
              </>
            )}
            {showGuides && (
              <>
                <h3>{t("projectSkills.builtIn")}</h3>
                {guides.map((s) => row(s, false))}
              </>
            )}
            {error && (
              <p className="fld-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="mf">
            <span className="t3 grow">{t("projectSkills.later")}</span>
            <Dialog.Close className="btn dark">{t("projectSkills.done")}</Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
