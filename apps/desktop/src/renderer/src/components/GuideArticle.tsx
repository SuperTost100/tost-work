import { type ReactNode, type Ref, useContext, useLayoutEffect, useRef } from "react";
import { GuideFigure } from "@/components/GuideFigure";
import { guideIndex, hasArticle } from "@/lib/guide";
import { Icon } from "@/lib/Icon";
import { keyCaps } from "@/lib/shortcut";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import {
  type GuideArticle as Article,
  type GuideBlock,
  type GuideInline,
  type GuidePlace,
  type GuideStep,
  guideEntry,
} from "../../../shared/guide";
import type { MessageKey } from "../../../shared/i18n";
import { LEVELS, type Level, SECTION_LEVEL, type SectionKey, type Settings, sectionOn } from "../../../shared/model";
import type { Combo } from "../../../shared/shortcuts";

export const SECTION_NAME: Record<SectionKey, MessageKey> = {
  skills: "nav.skills",
  quickEdit: "quick.title",
  jobs: "nav.jobs",
  board: "nav.board",
};

/** The DOM id of a heading, apart from the ids the rest of the app uses. */
export const headingId = (id: string): string => `guide-${id}`;

/** A shortcut's keys, as the computer in use writes them. */
export function GuideKeys({ combo, isMac }: { combo: Combo; isMac: boolean }) {
  const t = useT();
  return (
    <span className="gkeys">
      {keyCaps(combo, isMac, t).map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
    </span>
  );
}

/** A row that opens an article, in a list like About's. */
export function ArticleRow({ id, onOpen }: { id: string; onOpen: (id: string, at?: string) => void }) {
  const lang = useContext(LanguageContext);
  const entry = guideEntry(id);
  if (!entry || !hasArticle(lang, id)) return null;
  return (
    <button type="button" onClick={() => onOpen(id)}>
      <Icon name="book-2" />
      <span className="grow">{entry.title[lang]}</span>
      <Icon name="right" />
    </button>
  );
}

/** What an article needs from the page around it. */
interface Reading {
  api: TostWorkApi;
  settings: Settings;
  /** Opens another article, at a heading when `at` says which. */
  onOpen: (id: string, at?: string) => void;
  onPlace: (place: GuidePlace) => void;
}

/**
 * The section an article is about, when it doesn't show for this user: from which level it does, or that it was turned
 * off, with a button that turns it on. Once it's turned on from here, the card says so and leads there.
 */
function LevelCard({
  section,
  settings,
  turnedOn,
  onTurn,
  onPlace,
}: {
  section: SectionKey;
  settings: Settings;
  turnedOn: boolean;
  onTurn: (section: SectionKey, on: boolean) => void;
  onPlace: (place: GuidePlace) => void;
}) {
  const t = useT();
  const card = useRef<HTMLDivElement>(null);
  const on = sectionOn(settings, section);
  // The button pressed goes with its card, so the focus moves to the first one of the card that takes its place.
  const pressed = useRef(false);
  const was = useRef(on);
  useLayoutEffect(() => {
    if (was.current === on) return;
    was.current = on;
    if (pressed.current) card.current?.querySelector("button")?.focus();
    pressed.current = false;
  });
  const turn = (next: boolean) => {
    pressed.current = true;
    onTurn(section, next);
  };
  const name = t(SECTION_NAME[section]);
  const yours = t(`level.${settings.level}`);
  const below = LEVELS.indexOf(settings.level) < LEVELS.indexOf(SECTION_LEVEL[section]);
  const done = on && turnedOn;
  return (
    // Always there, so a screen reader hears the card that says the section is on.
    <div role="status" ref={card}>
      {done && (
        <div className="glevel ok">
          <Icon name="check" />
          <div>
            <b>{t("guide.card.on", { section: name })}</b> {t("guide.card.on.d", { level: yours })}
            <div className="acts">
              {section !== "quickEdit" && (
                <button type="button" className="btn dark" onClick={() => onPlace(section)}>
                  {t("guide.open", { section: name })}
                </button>
              )}
              <button type="button" className="btn" onClick={() => turn(false)}>
                {t("guide.turnOff")}
              </button>
            </div>
          </div>
        </div>
      )}
      {!on && (
        <div className="glevel">
          <Icon name="layers" />
          <div>
            <b>
              {below
                ? t("guide.card.hidden", { section: name, level: t(`level.${SECTION_LEVEL[section]}`) })
                : t("guide.card.off", { section: name })}
            </b>{" "}
            {below ? t("guide.card.hidden.d", { level: yours }) : t("guide.card.off.d")}
            <div className="acts">
              <button type="button" className="btn dark" onClick={() => turn(true)}>
                {t("guide.turnOn", { section: name })}
              </button>
              <button type="button" className="btn" onClick={() => onPlace("settings-level")}>
                {t("guide.openLevels")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A line's words: names in bold, keys as this computer writes them, and links to other articles. */
function Words({ text, isMac, onOpen }: { text: GuideInline[]; isMac: boolean; onOpen: Reading["onOpen"] }) {
  const lang = useContext(LanguageContext);
  return text.map((part, i) => {
    const key = `${i}-${part.text}`;
    if (part.kind === "name") return <b key={key}>{part.text}</b>;
    if (part.kind === "key") return <GuideKeys key={key} combo={part.text} isMac={isMac} />;
    if (part.kind === "link" && hasArticle(lang, part.article))
      return (
        <a
          key={key}
          className="glink"
          href={`#${headingId(part.article)}`}
          onClick={(e) => {
            e.preventDefault();
            onOpen(part.article, part.at);
          }}
        >
          {part.text}
        </a>
      );
    return part.text;
  });
}

/** A part that counts from a level up: which one, its words, and for a user below it where the level is changed. */
function FromLevel({
  level,
  settings,
  onPlace,
  children,
}: Pick<Reading, "settings" | "onPlace"> & { level: Level; children: ReactNode }) {
  const t = useT();
  const below = LEVELS.indexOf(settings.level) < LEVELS.indexOf(level);
  return (
    <>
      <b>{t("guide.from", { level: t(`level.${level}`) })}</b> {children}
      {below && (
        <>
          {" "}
          {t("guide.yourLevel", { level: t(`level.${settings.level}`) })}{" "}
          <button type="button" className="glink" onClick={() => onPlace("settings-level")}>
            {t("settings.level")}
          </button>
          .
        </>
      )}
    </>
  );
}

/** The button that opens the place the text is about. A section that's off can't open, so it says what to do first. */
function OpenPlace({
  place,
  label,
  section,
  settings,
  onPlace,
}: Pick<Reading, "settings" | "onPlace"> & {
  place: GuidePlace;
  label: string;
  /** The section the article is about, whose card at the top turns it on. */
  section?: SectionKey;
}) {
  const t = useT();
  const needs = place === "skills" || place === "jobs" || place === "board" ? place : null;
  const off = needs !== null && !sectionOn(settings, needs);
  if (off && needs !== section)
    return (
      <p className="gopen t3">
        {t("guide.openOff", { section: t(SECTION_NAME[needs]) })}{" "}
        <button type="button" className="glink" onClick={() => onPlace("settings-level")}>
          {t("settings.level")}
        </button>
        .
      </p>
    );
  return (
    <button
      type="button"
      className="btn gopen"
      disabled={off}
      title={off ? t("guide.openFirst") : undefined}
      onClick={() => onPlace(place)}
    >
      {label}
      <Icon name="arrow-right" />
    </button>
  );
}

/** An article: its title, what it's about, the card of a section that doesn't show, and its parts. */
export function GuideArticle({
  id,
  article,
  titleRef,
  turnedOn,
  onTurn,
  onAsk,
  ...reading
}: Reading & {
  id: string;
  article: Article;
  titleRef: Ref<HTMLHeadingElement>;
  turnedOn: readonly SectionKey[];
  onTurn: (section: SectionKey, on: boolean) => void;
  onAsk: () => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const { api, settings, onOpen, onPlace } = reading;
  const isMac = api.platform === "darwin";
  const section = guideEntry(id)?.section;
  const group = guideIndex(lang).find((g) => g.articles.some((a) => a.id === id));
  const words = (text: GuideInline[]) => <Words text={text} isMac={isMac} onOpen={onOpen} />;
  const forLevel = (text: GuideInline[], level: Level | undefined) =>
    level ? (
      <FromLevel level={level} settings={settings} onPlace={onPlace}>
        {words(text)}
      </FromLevel>
    ) : (
      words(text)
    );
  const step = (s: GuideStep, key: string) => (
    <li key={key}>
      <div>
        <b className="gs-t">{s.title}</b>
        {s.level && (
          <p>
            <FromLevel level={s.level} settings={settings} onPlace={onPlace}>
              {null}
            </FromLevel>
          </p>
        )}
        {s.body.map((b, i) => block(b, `${i}`))}
      </div>
    </li>
  );
  const block = (b: GuideBlock, key: string): ReactNode => {
    switch (b.kind) {
      case "paragraph":
        return b.level ? (
          <div className="gwhen" key={key}>
            <Icon name="layers" />
            <p>{forLevel(b.text, b.level)}</p>
          </div>
        ) : (
          <p key={key}>{words(b.text)}</p>
        );
      case "heading":
        return (
          <h2 key={key} id={headingId(b.id)} tabIndex={-1}>
            {b.text}
          </h2>
        );
      case "steps":
        return (
          <ol className="gsteps" key={key}>
            {b.steps.map((s, i) => step(s, `${i}`))}
          </ol>
        );
      case "list":
        return (
          <ul className="gpoints" key={key}>
            {b.items.map((item) => (
              <li key={item.text.map((part) => part.text).join("")}>{forLevel(item.text, item.level)}</li>
            ))}
          </ul>
        );
      case "tip":
        return (
          <div className="gtip" key={key}>
            <span className="tag">{t("guide.tip")}</span>
            <p>{words(b.text)}</p>
          </div>
        );
      case "figure":
        return <GuideFigure key={key} api={api} name={b.name} caption={b.caption} />;
      case "open":
        return (
          <OpenPlace
            key={key}
            place={b.place}
            label={b.label}
            section={section}
            settings={settings}
            onPlace={onPlace}
          />
        );
    }
  };
  const next = article.next?.links.filter((l) => hasArticle(lang, l.article)) ?? [];
  return (
    <article className="gart">
      <div className="kicker">
        <span>{group?.name}</span>
        {section && <span className="tag">{t(`level.${SECTION_LEVEL[section]}`).toLowerCase()}</span>}
      </div>
      <h1 ref={titleRef} tabIndex={-1}>
        {article.title}
      </h1>
      <p className="lede">{words(article.lede)}</p>
      {section && (
        <LevelCard
          section={section}
          settings={settings}
          turnedOn={turnedOn.includes(section)}
          onTurn={onTurn}
          onPlace={onPlace}
        />
      )}
      {article.blocks.map((b, i) => block(b, `${i}`))}
      {article.next && next.length > 0 && (
        <section className="gnext" aria-labelledby={headingId("next")}>
          <h2 id={headingId("next")} tabIndex={-1}>
            {article.next.title}
          </h2>
          <div className="links">
            {next.map((l) => (
              <ArticleRow key={l.article} id={l.article} onOpen={() => onOpen(l.article, l.at)} />
            ))}
          </div>
        </section>
      )}
      <div className="gfoot">
        <span>{t("guide.lost")}</span>
        <button type="button" className="glink" onClick={onAsk}>
          {t("guide.ask")}
        </button>
      </div>
    </article>
  );
}
