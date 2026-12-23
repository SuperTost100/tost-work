import { createContext, useContext } from "react";
import { hasArticle } from "@/lib/guide";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import type { MessageKey } from "../../../shared/i18n";

/** Opens an article of the guide, at one of its headings when `at` says which, or What's new for `NEWS`. Null where there's no guide to open. */
export const GuideContext = createContext<((article: string, at?: string) => void) | null>(null);

/** The places where people get stuck and a message on screen can't hold the explanation, with the article that does. */
export const GUIDE_HELP = {
  projects: { article: "project", label: "guide.help.projects" },
  skills: { article: "skill", label: "guide.help.skills" },
  jobs: { article: "jobs", label: "guide.help.jobs" },
  board: { article: "board", label: "guide.help.board" },
  cantRestore: { article: "restore", at: "cant", label: "guide.help.cantRestore" },
  taskFailed: { article: "failed", label: "guide.help.taskFailed" },
  folderGone: { article: "folder", label: "guide.help.folderGone" },
} as const satisfies Record<string, { article: string; at?: string; label: MessageKey }>;

/** The small link under such a message. */
export function GuideHelp({ on }: { on: keyof typeof GUIDE_HELP }) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const open = useContext(GuideContext);
  const { article, label, at }: { article: string; label: MessageKey; at?: string } = GUIDE_HELP[on];
  if (!open || !hasArticle(lang, article)) return null;
  return (
    <button type="button" className="ghelp" onClick={() => open(article, at)}>
      <Icon name="book-2" />
      <span>{t(label)}</span>
    </button>
  );
}
