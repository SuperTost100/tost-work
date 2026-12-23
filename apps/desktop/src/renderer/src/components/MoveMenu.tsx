import { Menu } from "@base-ui/react/menu";
import { useBoxMenu } from "@/lib/boxMenus";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import type { Project } from "../../../shared/model";

/** "Move to a project" in a quick edit's top bar (#156): the user's projects, and a new one. */
export function MoveMenu({
  projects,
  disabled,
  onMove,
  onNewProject,
}: {
  projects: Project[];
  /** While the task works or waits for the user. */
  disabled: boolean;
  onMove: (project: Project) => void;
  onNewProject: () => void;
}) {
  const t = useT();
  const { open, onOpenChange, finalFocus } = useBoxMenu(disabled ? undefined : "move");
  return (
    <Menu.Root disabled={disabled} open={open} onOpenChange={onOpenChange}>
      <Menu.Trigger className="tbtn move" title={disabled ? t("move.later") : undefined}>
        <Icon name="folder" />
        <span className="lbl">{t("move.button")}</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end">
          <Menu.Popup className="menu" finalFocus={finalFocus}>
            {projects.map((p) => (
              <Menu.Item key={p.id} className="menu-item" onClick={() => onMove(p)}>
                {p.name}
              </Menu.Item>
            ))}
            {projects.length > 0 && <div className="menu-sep" />}
            <Menu.Item className="menu-item" onClick={onNewProject}>
              <Icon name="add" />
              {t("picker.newProject")}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
