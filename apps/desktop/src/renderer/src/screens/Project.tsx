import { type MouseEvent, useEffect, useRef, useState } from "react";
import { messageHtml, messagePlain } from "@/components/AgentMessage";
import { type Attachments, type BoxResearch, Composer } from "@/components/Composer";
import { GuideHelp } from "@/components/GuideHelp";
import { TaskTag } from "@/components/TaskTag";
import type { BoxOffers } from "@/lib/boxList";
import { Icon } from "@/lib/Icon";
import { useT } from "@/lib/useT";
import { editableTitle, RenameField } from "@/shell/Sidebar";
import { DESCRIPTION_MAX, type Project as ProjectT, type Task } from "../../../shared/model";

export function Project({
  project,
  tasks,
  brief,
  onBriefChange,
  onStart,
  onSaveLater,
  attach,
  onOpenTask,
  onTaskMenu,
  onRenameTask,
  onBack,
  onAddJob,
  onMenu,
  renaming,
  onRenamed,
  describing,
  onDescribed,
  onEditInstructions,
  modelPicker,
  skillPicker,
  offers,
  research,
  projectAi,
  folderThere,
  onChooseFolder,
  skillsSummary,
  onManageSkills,
}: {
  project: ProjectT;
  tasks: Task[];
  brief: string;
  onBriefChange: (text: string) => void;
  onStart: () => void;
  /** Saves the brief to start later; missing while the board, where it would wait, is turned off. */
  onSaveLater?: () => void;
  attach?: Attachments;
  onOpenTask: (id: string) => void;
  /** Shows the task menu, the same as in Recent and on the Board, and calls `rename` if the user picks Rename. */
  onTaskMenu: (id: string, rename: () => void) => void;
  onRenameTask: (id: string, title: string) => void;
  onBack: () => void;
  /** Opens the job builder in this project; missing while Jobs is turned off. */
  onAddJob?: () => void;
  /** Shows the project's menu. */
  onMenu: () => void;
  /** Whether the name is being edited. */
  renaming: boolean;
  /** The new name, or null when the user kept the old one. */
  onRenamed: (name: string | null) => void;
  /** Whether the description is being edited. */
  describing: boolean;
  /** The new description, possibly empty, or null when the user kept the old one. */
  onDescribed: (description: string | null) => void;
  onEditInstructions: () => void;
  /** The AI and model for the task about to start, under the task box. */
  modelPicker?: React.ReactNode;
  /** The skill the task about to start follows, at the left of the row under the task box. */
  skillPicker?: React.ReactNode;
  /** What "/" and "@" list in the box. */
  offers?: BoxOffers;
  /** Deep research for the task about to start: its button, or its chip once it's on (#124). */
  research?: BoxResearch | null;
  /** The row with the AI the project's new tasks start on. */
  projectAi?: React.ReactNode;
  /** Whether the project's folder is there. Missing in a window without the app behind it. */
  folderThere?: () => Promise<boolean>;
  /** Lets the user choose the folder again, while it's gone. */
  onChooseFolder: () => void;
  /** Which skills are on here, in a few words, for the Skills row. */
  skillsSummary?: string;
  /** Opens the card that switches the project's skills; missing while Skills is turned off. */
  onManageSkills?: () => void;
}) {
  const t = useT();
  const mine = tasks.filter((x) => x.projectId === project.id);
  const folderGone = useFolderGone(project.folder, folderThere);
  // The task whose title is a field, after Rename in its menu.
  const [renamingTask, setRenamingTask] = useState<string | null>(null);
  // Right-click opens the same menu as the … button, as in Finder.
  const contextMenu = (e: MouseEvent) => {
    e.preventDefault();
    onMenu();
  };
  return (
    <main className="main">
      <div className="top">
        <span className="crumb">
          <button type="button" className="link" onClick={onBack}>
            {t("projects.title")}
          </button>
          <span className="t3">/</span>
          <b>{project.name}</b>
        </span>
        <span className="grow" />
        <button
          type="button"
          className="iconbtn"
          aria-label={t("recent.more", { name: project.name })}
          title={t("recent.more", { name: project.name })}
          onClick={onMenu}
          onContextMenu={contextMenu}
        >
          <Icon name="more-1" />
        </button>
      </div>
      <div className="scroll">
        <div className="proj">
          <div>
            {renaming ? (
              <RenameField
                title={project.name}
                label={t("menu.rename")}
                onDone={(name) => onRenamed(name && name !== project.name ? name : null)}
              />
            ) : (
              <h1 onContextMenu={contextMenu}>{project.name}</h1>
            )}
            {describing ? (
              <RenameField
                title={project.description}
                label={t("project.description")}
                placeholder={t("project.describeHint")}
                className="describe"
                allowEmpty
                maxLength={DESCRIPTION_MAX}
                onDone={(text) => onDescribed(text !== null && text !== project.description ? text : null)}
              />
            ) : (
              project.description && <p className="lede">{project.description}</p>
            )}
            <Composer
              value={brief}
              onChange={onBriefChange}
              onSubmit={onStart}
              label={t("composer.newIn", { name: project.name })}
              offers={offers}
              research={research}
              attach={attach}
              sendLabel={t("composer.start")}
              minHeight={56}
              onSaveLater={onSaveLater}
            />
            {(skillPicker || modelPicker) && (
              <div className="under">
                {skillPicker}
                {modelPicker}
              </div>
            )}
            <div className="sec">
              <span>{t("project.tasks")}</span>
            </div>
            {mine.length === 0 && <p className="t3">{t("project.noTasks")}</p>}
            {mine.map((task) =>
              // A text field can't sit inside a button, so while renamed the row is a plain box.
              renamingTask === task.id ? (
                <div key={task.id} className="item">
                  <div className="r1">
                    <RenameField
                      title={editableTitle(task.title)}
                      label={t("menu.rename")}
                      returnTo={`project-task:${task.id}`}
                      onDone={(title) => {
                        setRenamingTask(null);
                        if (title && title !== task.title) onRenameTask(task.id, title);
                      }}
                    />
                    <TaskTag task={task} />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  key={task.id}
                  className="item"
                  data-rename-return={`project-task:${task.id}`}
                  onClick={() => onOpenTask(task.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onTaskMenu(task.id, () => setRenamingTask(task.id));
                  }}
                >
                  <div className="r1">
                    <span className="ttl">{task.title}</span>
                    <TaskTag task={task} />
                  </div>
                </button>
              ),
            )}
          </div>
          <aside className="sidecol">
            <button type="button" className="setrow press" onClick={onEditInstructions}>
              <Icon name="edit-2" />
              <span className="grow">
                <span className="k">{t("project.instructions")}</span>
                {/* The text without its Markdown marks, on one line: "- Cita le fonti" reads as "Cita le fonti". */}
                <span className="v">
                  {project.instructions
                    ? messagePlain(messageHtml(project.instructions))
                        .replace(/^\s*(?:-|\d+\.)\s+/gm, "")
                        .replace(/\s+/g, " ")
                        .trim()
                    : t("project.instructionsEmpty")}
                </span>
              </span>
              <span className="act">{t("project.edit")}</span>
            </button>
            {onManageSkills && (
              <button type="button" className="setrow press" aria-haspopup="dialog" onClick={onManageSkills}>
                <Icon name="magic-2" />
                <span className="grow">
                  <span className="k">{t("project.skills")}</span>
                  {skillsSummary && <span className="v">{skillsSummary}</span>}
                </span>
                <span className="act">{t("project.skillsManage")}</span>
              </button>
            )}
            {projectAi}
            {onAddJob && (
              <div className="setrow">
                <Icon name="calendar" />
                <span className="grow">
                  <span className="k">{t("nav.jobs")}</span>
                  <span className="v">{t("project.jobs")}</span>
                </span>
                <button type="button" className="act" onClick={onAddJob}>
                  {t("project.addJob")}
                </button>
              </div>
            )}
            <div className="setrow">
              <Icon name="folder" />
              <span className="grow">
                <span className="k">{t("project.folder")}</span>
                {/* Cut at its start when long, so the folder's own name shows, and whole in the tooltip. */}
                <span className="v path">
                  <span dir="ltr" title={project.folder}>
                    {project.folder}
                  </span>
                </span>
                {/* Always in the page, so a screen reader hears the warning when it appears. */}
                <span role="status">{folderGone && <span className="v gone">{t("project.folderMissing")}</span>}</span>
                {folderGone && <GuideHelp on="folderGone" />}
              </span>
              {folderGone && (
                <button type="button" className="act" onClick={onChooseFolder}>
                  {t("project.chooseFolder")}
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}

/**
 * Whether the project's folder is gone, checked when the page opens, when the folder changes and whenever the window
 * gets the focus back, since the user may have renamed or put back the folder meanwhile. Only the latest check counts.
 */
function useFolderGone(folder: string, folderThere?: () => Promise<boolean>): boolean {
  // The folder the last check found missing, so a newly chosen folder shows as there until its own check answers.
  const [goneFolder, setGoneFolder] = useState<string | null>(null);
  const check = useRef(folderThere);
  check.current = folderThere;
  const latest = useRef(0);
  useEffect(() => {
    const look = () => {
      const n = ++latest.current;
      void check.current?.().then(
        (there) => n === latest.current && setGoneFolder(there ? null : folder),
        // A folder the app can't check, for example one it may not read, isn't offered for a change: the task says
        // what's wrong when it runs.
        () => n === latest.current && setGoneFolder(null),
      );
    };
    look();
    window.addEventListener("focus", look);
    return () => {
      window.removeEventListener("focus", look);
      latest.current++;
    };
  }, [folder]);
  return goneFolder === folder;
}
