import { Fragment, useContext, useEffect, useRef, useState } from "react";
import { GuideContext } from "@/components/GuideHelp";
import { Icon } from "@/lib/Icon";
import { LanguageContext, useT } from "@/lib/useT";
import { guideTitle, NEWS, SUGGESTED } from "../../../shared/guideAi";
import type { Suggestion } from "../../../shared/model";

const row = (root: Element, inside: string, of: string) => root.querySelector(inside)?.closest<HTMLElement>(of) ?? null;

/**
 * Where on the task's screen each article's place is, looked for as the screen is now: a file's own Restore comes
 * before the whole folder's. An article that isn't here has its place on another screen, or none.
 */
const PLACES: Record<string, (task: Element) => HTMLElement | null> = {
  restore: (task) =>
    row(task, ".side-col .fileline:not(:has(> .tbtn:disabled)) .kept", ".fileline") ??
    task.querySelector<HTMLElement>(".side-col button.folder-row"),
  review: (task) => task.querySelector<HTMLElement>(".check-h"),
  where: (task) => task.querySelector<HTMLElement>(".artifact .head"),
  models: (task) => task.querySelector<HTMLElement>(".side-col .model-row"),
  switch: (task) => task.querySelector<HTMLElement>(".side-col .model-row"),
  // The box, where "/" lists the skills. The one that answers a question has no such list.
  pickskill: (task) => task.querySelector<HTMLElement>(".composer:has(.md-editor)"),
  skill: (task) => task.querySelector<HTMLElement>(".side-col button.mk"),
  quick: (task) => task.querySelector<HTMLElement>(".side-col .wc .foot2"),
};

/** The place of the first article that has one on this screen. */
const placeOf = (from: Element | null, ids: string[]): HTMLElement | null => {
  const task = from?.closest(".main");
  for (const id of ids) {
    const place = task && PLACES[id]?.(task);
    if (place) return place;
  }
  return null;
};

/** How long the ring stays round the place. */
const RING_MS = 4000;

/**
 * Under an answer that came from the app's guide (#222): the articles the AI read for it, each a way to that article,
 * and "Show me where" while the place one of them is about is on this screen.
 */
export function FromGuide({ ids }: { ids: string[] }) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const openGuide = useContext(GuideContext);
  const line = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState(false);
  // The panel's rows come and go on their own, as when the models load or a file is put back.
  const key = ids.join(" ");
  useEffect(() => {
    const look = () => setPlaced(placeOf(line.current, key.split(" ")) !== null);
    look();
    const main = line.current?.closest(".main");
    if (!main) return;
    const watch = new MutationObserver(look);
    watch.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    return () => watch.disconnect();
  }, [key]);
  const ring = useRef<() => void>(() => {});
  useEffect(() => () => ring.current(), []);
  const show = () => {
    const place = placeOf(line.current, ids);
    if (!place) return;
    ring.current();
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // In the conversation the message box covers the bottom of the page, where "nearest" would leave the place.
    const block = place.closest(".side-col") ? "nearest" : "center";
    place.scrollIntoView?.({ block, behavior: still ? "auto" : "smooth" });
    place.classList.add("spot");
    // The keyboard and a screen reader go there too. A row that is a button takes the focus as it is.
    if (place.tabIndex < 0) place.tabIndex = -1;
    place.focus({ preventScroll: true });
    const timer = setTimeout(() => place.classList.remove("spot"), RING_MS);
    ring.current = () => {
      clearTimeout(timer);
      place.classList.remove("spot");
    };
  };
  // An article this version doesn't have any more has no title, and nothing to open.
  const known = ids.flatMap((id) => {
    const title = id === NEWS ? t("news.title") : guideTitle(id, lang);
    return title ? [{ id, title }] : [];
  });
  if (!known.length) return null;
  return (
    <div className="from-guide" ref={line}>
      <Icon name="book-2" />
      <span>{t(known.every(({ id }) => id === NEWS) ? "guide.source" : "guide.read")}</span>
      {known.map(({ id, title }, i) => (
        <Fragment key={id}>
          {i > 0 && i === known.length - 1 && <span>{t("guide.and")}</span>}
          <span>
            <button type="button" className="glink" onClick={() => openGuide?.(id)}>
              {title}
            </button>
            {i < known.length - 2 && ","}
          </span>
        </Fragment>
      ))}
      {placed && (
        <button type="button" className="tbtn show" onClick={show}>
          <Icon name="eye-2" />
          {t("guide.show")}
        </button>
      )}
    </div>
  );
}

/** The one line that names a section fitting the finished work (#222), with a way to its article and one to close it. */
export function SuggestionLine({ suggestion, onClose }: { suggestion: Suggestion; onClose: () => void }) {
  const t = useT();
  const openGuide = useContext(GuideContext);
  const { article, icon, name } = SUGGESTED[suggestion.section];
  return (
    <div className="suggestion" role="note">
      <Icon name={icon} />
      <span className="grow">
        <b>{suggestion.ask}</b> {suggestion.how}
      </span>
      <button type="button" className="tbtn" onClick={() => openGuide?.(article)}>
        {t("suggestion.how")}
      </button>
      <button
        type="button"
        className="iconbtn"
        title={t("suggestion.close")}
        aria-label={t("suggestion.closeName", { section: t(name) })}
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
