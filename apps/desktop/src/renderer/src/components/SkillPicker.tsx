import { Menu } from "@base-ui/react/menu";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import { type Skill, skillOn } from "../../../shared/model";

/** The menu's value for "Automatic". A skill's folder name never starts with "@", so it can't be taken for one. */
const AUTO = "@auto";

/**
 * The user's skills a task in `projectId` can be given: the ones on in the project, those of every project first, then
 * the project's own. Built-in guides stay the AI's choice, so they're never listed.
 */
export function choosable(skills: Skill[], projectId: string | null): Skill[] {
  const on = skills.filter((s) => !s.builtIn && skillOn(s, projectId));
  return [...on.filter((s) => !s.only), ...on.filter((s) => s.only)];
}

/** Whether the skill button shows: once the user has a skill of their own, whatever the project. */
export const hasOwnSkill = (skills: Skill[]): boolean => skills.some((s) => !s.builtIn);

/**
 * The skill a task follows: "Automatic", where the AI picks from each skill's "When to use it", then the user's skills
 * on in the project, the ones of this project alone marked "only here". Under the task box (`row` false) it's a button beside the
 * project; in a started task's panel (`row`) it's the "Skill" row with Change, and the menu says when a change counts.
 */
export function SkillPicker({
  skills,
  projectId,
  value,
  onChange,
  row = false,
  pending = false,
}: {
  /** Every skill, as Skills lists them; the picker keeps the ones a task in the project can be given. */
  skills: Skill[];
  projectId: string | null;
  /** The chosen skill's folder name, or null while the AI chooses. */
  value: string | null;
  onChange: (skill: string | null) => void;
  /** The started task's "Skill" row rather than the button under the task box. */
  row?: boolean;
  /** In the row: the choice was made after the latest run started, so it counts from the next message. */
  pending?: boolean;
}) {
  const t = useT();
  const list = choosable(skills, projectId);
  // The row names the skill by its title. Callers pass only a skill on offer here: one switched off in the project
  // since is the AI's choice again (skillNow in Task.tsx).
  const chosen = value === null ? null : (skills.find((s) => s.id === value)?.title ?? value);
  const shown = value !== null && list.some((s) => s.id === value) ? value : AUTO;
  const items = (
    <Menu.RadioGroup
      value={row ? (value ?? AUTO) : shown}
      onValueChange={(v: string) => onChange(v === AUTO ? null : v)}
    >
      <Menu.RadioItem value={AUTO} className="menu-item model-item" closeOnClick>
        <Icon name="sparkles" className="model-icon" />
        <span className="model-text">
          <b>{t("skillPick.auto")}</b>
          <span className="model-d">{t("skillPick.auto.d")}</span>
        </span>
        <Menu.RadioItemIndicator className="menu-check">
          <Icon name="check" />
        </Menu.RadioItemIndicator>
      </Menu.RadioItem>
      {list.length > 0 && <div className="menu-sep" />}
      {list.map((s) => (
        <Menu.RadioItem key={s.id} value={s.id} className="menu-item" closeOnClick>
          <span className="name">{s.title}</span>
          {s.only?.length === 1 && <span className="menu-hint">{t("skillPick.onlyHere")}</span>}
          <Menu.RadioItemIndicator className="menu-check" keepMounted>
            <Icon name="check" />
          </Menu.RadioItemIndicator>
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  );

  if (row)
    return (
      <Menu.Root>
        <Menu.Trigger className="setrow press skill-row">
          <Icon name="magic-2" />
          <span className="grow">
            <span className="k">{t("task.skill")}</span>
            <span className="v">{chosen ?? (pending ? t("skillPick.auto") : t("task.skillAuto"))}</span>
            {pending && <span className="v">{t("task.skillNext")}</span>}
          </span>
          <span className="act">{t("task.skillChange")}</span>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            side="bottom"
            sideOffset={4}
            align="end"
            collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
          >
            <Menu.Popup className="menu skill-menu">
              {items}
              <p className="menu-note">{t("skillPick.next")}</p>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    );

  const name = shown === AUTO ? null : (list.find((s) => s.id === shown)?.title ?? null);
  return (
    <Menu.Root>
      <Menu.Trigger
        className={name ? "pick skill-pick" : "pick skill-pick auto"}
        aria-label={`${t("skillPick.label")}: ${name ?? t("skillPick.auto")}`}
      >
        <Icon name="magic-2" className="lead" />
        {name ? <b className="name">{name}</b> : <span className="name">{t("skillPick.button")}</span>}
        <Icon name="down" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          side="bottom"
          sideOffset={6}
          align="start"
          collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
        >
          <Menu.Popup className="menu skill-menu">{items}</Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
