import { type ReactNode, useContext } from "react";
import { type Attachments, Composer } from "@/components/Composer";
import { ModelPicker } from "@/components/ModelPicker";
import { ProjectPicker } from "@/components/ProjectPicker";
import { MakeBox } from "@/components/SkillAi";
import { WholeFolder } from "@/components/WholeFolder";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import { BriefCheck, MadeFile, madeHeading } from "@/screens/Task";
import type { TostWorkApi } from "../../../shared/api";
import type { Language } from "../../../shared/i18n";
import type { Project, Review, Task } from "../../../shared/model";

/** The invented work the figures show, in the reader's language. */
const SAMPLE: Record<Language, { brief: string; notes: string; file: string; skill: string; review: Review }> = {
  it: {
    brief: "Scrivi una proposta per Ferraris Trasporti dagli appunti della chiamata",
    notes: "appunti-chiamata-ferraris.docx",
    file: "proposta-ferraris.docx",
    skill:
      "Dopo ogni chiamata con un cliente uso i miei appunti per preparare una proposta dal nostro modello, con i prezzi IVA esclusa.",
    review: {
      asked: [{ text: "Una proposta dagli appunti della chiamata" }],
      decided: [{ text: "Offerta valida 30 giorni", detail: "Non indicato negli appunti" }],
      checkYourself: [{ text: "Partita IVA del cliente", detail: "Copiata da appunti scritti a mano" }],
    },
  },
  en: {
    brief: "Write a proposal for Ferraris Trasporti from the call notes",
    notes: "call-notes-ferraris.docx",
    file: "ferraris-proposal.docx",
    skill: "After every client call I use my notes to draft a proposal from our template, with prices excluding VAT.",
    review: {
      asked: [{ text: "A proposal based on the call notes" }],
      decided: [{ text: "Offer valid for 30 days", detail: "Not stated in the notes" }],
      checkYourself: [{ text: "Client's VAT number", detail: "Copied from handwritten notes" }],
    },
  },
};

const AT = "2026-10-26T09:00:00.000Z";
const FOLDER = "/Alpi Logistica";
const PROJECT: Project = {
  id: "guide",
  name: "Alpi Logistica",
  description: "",
  folder: FOLDER,
  instructions: "",
  createdAt: AT,
};

/** A finished task that replaced one file of the user's, whose folder can go back. */
const sampleTask = (brief: string, path: string): Task => ({
  id: "guide",
  projectId: PROJECT.id,
  title: brief,
  brief,
  attachments: [],
  workdir: FOLDER,
  model: "",
  effort: "",
  status: "done",
  steps: [],
  files: [{ path, kind: "update", role: "made" }],
  messages: [{ from: "user", text: brief, at: AT }],
  question: null,
  approval: null,
  error: null,
  review: null,
  kept: [{ path, copy: "", at: AT, reason: "overwrite" }],
  folder: { msg: 0, at: AT, dir: "guide", changed: 1, files: [] },
  createdAt: AT,
  updatedAt: AT,
});

const nothing = () => {};
const never = async () => {};

function Box({ api }: { api: TostWorkApi }) {
  const t = useT();
  const { brief, notes } = SAMPLE[useContext(LanguageContext)];
  const attach: Attachments = { files: [notes], onAdd: nothing, onDropped: nothing, onRemove: nothing };
  return (
    <>
      <Composer
        value={brief}
        onChange={nothing}
        onSubmit={nothing}
        label={t("composer.placeholder")}
        sendLabel={t("composer.start")}
        attach={attach}
        onSaveLater={nothing}
        research={{ on: false, onToggle: nothing, named: true }}
      />
      <div className="under">
        <ProjectPicker projects={[PROJECT]} value={PROJECT.id} onChange={nothing} onNewProject={nothing} />
        <ModelPicker api={api} pick={{ preset: "balanced" }} level="beginner" onChange={nothing} />
      </div>
    </>
  );
}

function FileRow() {
  const t = useT();
  const { brief, file } = SAMPLE[useContext(LanguageContext)];
  const path = `${FOLDER}/${file}`;
  const task = sampleTask(brief, path);
  return (
    <aside className="rp">
      <div className="body">
        <h3>{t(madeHeading(task.files))}</h3>
        <MadeFile task={task} path={path} onRestore={never} onSelect={nothing} />
      </div>
    </aside>
  );
}

function FolderRow({ api }: { api: TostWorkApi }) {
  const { brief, file } = SAMPLE[useContext(LanguageContext)];
  return (
    <aside className="rp">
      <div className="body">
        <WholeFolder api={api} task={sampleTask(brief, `${FOLDER}/${file}`)} onError={nothing} />
      </div>
    </aside>
  );
}

function Make() {
  const { skill } = SAMPLE[useContext(LanguageContext)];
  return <MakeBox text={skill} onText={nothing} writing={null} onWrite={nothing} onStop={nothing} error={null} />;
}

function Checked() {
  const t = useT();
  return (
    <BriefCheck review={SAMPLE[useContext(LanguageContext)].review}>
      <button type="button" className="btn dark">
        <Icon name="check" />
        {t("review.mark")}
      </button>
    </BriefCheck>
  );
}

/**
 * The figures an article can show, by the name in its Markdown: `![caption](figure:box)`. Each is a piece of the app
 * drawn by the app's own components, so it follows the language and the theme and changes when the app does.
 */
export const FIGURES: Record<string, (props: { api: TostWorkApi }) => ReactNode> = {
  /** The New task box, with a request and a file in it. */
  box: Box,
  /** A replaced file among a task's files, with Restore. */
  filerow: FileRow,
  /** The row that puts the whole folder back. */
  folderrow: FolderRow,
  /** The box where the user describes a skill to the AI. */
  make: Make,
  /** The work against the brief, under a task's file. */
  review: Checked,
};

/** A figure and its caption. Nothing in it works, so the keyboard skips it and a screen reader hears it as a picture. */
export function GuideFigure({ api, name, caption }: { api: TostWorkApi; name: string; caption: string }) {
  const Figure = Object.hasOwn(FIGURES, name) ? FIGURES[name] : undefined;
  if (!Figure) return null;
  return (
    <figure className="gfig">
      <div className="frame" role="img" aria-label={caption}>
        <div inert>
          <Figure api={api} />
        </div>
      </div>
      {/* The picture already has these words as its name. */}
      <figcaption aria-hidden="true">{caption}</figcaption>
    </figure>
  );
}
