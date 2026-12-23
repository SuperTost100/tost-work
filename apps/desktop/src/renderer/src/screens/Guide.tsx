import { type KeyboardEvent, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArticleRow, GuideArticle, GuideKeys, headingId } from "@/components/GuideArticle";
import { versionLabel } from "@/lib/changelog";
import { findInGuide, guideArticle, guideIndex } from "@/lib/guide";
import { Icon } from "@/lib/Icon";
import type { Guide as GuideState } from "@/lib/useGuide";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import { type GuideEntry, type GuidePlace, guideSystem, guideWords, markWords } from "../../../shared/guide";
import { LEVELS, SECTION_LEVEL, type SectionKey, type Settings, sectionOn } from "../../../shared/model";

/** The articles the first page sends a new user to. */
const START = ["first", "restore", "skill"];
/** The row after the articles, which opens the keyboard shortcuts. No article has this id. */
const KEYS_ROW = "keyboard shortcuts";

/** The text with the words of the search marked in it. */
function Marked({ text, words }: { text: string; words: readonly string[] }) {
  let at = 0;
  return markWords(text, words).map((part) => {
    const key = at;
    at += part.text.length;
    return part.hit ? <mark key={key}>{part.text}</mark> : part.text;
  });
}

/**
 * The guide (#127): its articles on the left, under a search field, and the one that's open beside them. The arrows
 * move through the list, which is one stop for Tab. Where the user is stays in `guide`, above this page.
 */
export function Guide({
  api,
  guide,
  settings,
  onSettings,
  back,
  onPlace,
  onAsk,
  onShortcuts,
  onNews,
  onError,
}: {
  api: TostWorkApi;
  guide: GuideState;
  settings: Settings;
  onSettings: (settings: Settings) => void;
  /** The screen the guide was opened from, when a link on it did. */
  back?: { label: string; go: () => void };
  onPlace: (place: GuidePlace) => void;
  /** Puts a question to the AI, with the words searched for when there are any. */
  onAsk: (words: string) => void;
  onShortcuts: () => void;
  onNews: () => void;
  onError: (err: unknown) => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const system = guideSystem(api.platform);
  const isMac = system === "mac";
  const { spot, open, query, setQuery, scroll, turnedOn, setTurnedOn } = guide;
  const id = spot.article;
  const article = id ? guideArticle(lang, id, system) : null;

  // ----- The article: a new one starts at its title or its heading, with the focus there. Back from another section,
  // it's as far down as it was, and the focus stays where it is.
  const page = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const box = page.current;
    // Read here so that opening an article runs this again, also when it's the same one.
    if (!box || spot.visit < 0) return;
    if (scroll.current !== null) {
      box.scrollTop = scroll.current;
      // The button that led back here may be gone, as in the message that a place leaves behind.
      if (document.activeElement === document.body) title.current?.focus({ preventScroll: true });
      return;
    }
    const heading = spot.at ? document.getElementById(headingId(spot.at)) : null;
    box.scrollTop = 0;
    (heading ?? title.current)?.focus({ preventScroll: true });
    heading?.scrollIntoView?.({ block: "start" });
    scroll.current = box.scrollTop;
  }, [spot, scroll]);

  // ----- The list under the field: the index, or what the search found.
  const words = guideWords(query);
  const searching = words.length > 0;
  const hits = findInGuide(lang, system, query, t);
  const groups = guideIndex(lang);
  const rows = searching ? hits.map((h) => h.id) : [...groups.flatMap((g) => g.articles.map((a) => a.id)), KEYS_ROW];
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // The row the arrows are on. Tab comes in on it, or on the open article.
  const [row, setRow] = useState<string | null>(null);
  const tabRow = row && rows.includes(row) ? row : id && rows.includes(id) ? id : rows[0];
  useEffect(() => {
    setRow(id);
    const current = list.current?.querySelector('[aria-current="page"]');
    if (id) current?.scrollIntoView?.({ block: "nearest" });
  }, [id]);
  // What a new search found starts from its first row, however far down the list was.
  const search = (words: string) => {
    setQuery(words);
    if (list.current) list.current.scrollTop = 0;
  };
  const rowButtons = () => [...(list.current?.querySelectorAll<HTMLButtonElement>("button[data-row]") ?? [])];
  const onRowKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const buttons = rowButtons();
    const at = buttons.indexOf(e.currentTarget);
    if (at < 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    // Above the first row is the search field.
    if (to < 0) field.current?.focus();
    else buttons[to]?.focus();
  };
  const onFieldKey = (e: KeyboardEvent<HTMLInputElement>) => {
    // While an input method composes a word, its keys pick among its candidates.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      rowButtons()[0]?.focus();
    } else if (e.key === "Enter" && searching && hits[0]) {
      e.preventDefault();
      open(hits[0].id);
    } else if (e.key === "Escape" && query) {
      e.preventDefault();
      search("");
    }
  };
  const rowProps = (name: string) => ({
    type: "button" as const,
    "data-row": name,
    tabIndex: name === tabRow ? 0 : -1,
    onFocus: () => setRow(name),
    onKeyDown: onRowKey,
  });
  /** The word beside an article about a section that doesn't show: its level, or that it's off at a level that has it. */
  const hiddenTag = ({ section }: GuideEntry) => {
    if (!section || sectionOn(settings, section)) return null;
    const below = LEVELS.indexOf(settings.level) < LEVELS.indexOf(SECTION_LEVEL[section]);
    return below ? t(`level.${SECTION_LEVEL[section]}`).toLowerCase() : t("guide.off");
  };

  // The section turned on or off from an article. One at a time, so a double click can't turn it back.
  const turning = useRef(false);
  const turn = (section: SectionKey, on: boolean) => {
    if (turning.current) return;
    turning.current = true;
    void api.settings
      .update({ sections: { [section]: on } })
      .then((next) => {
        setTurnedOn((now) => (on ? [...now.filter((s) => s !== section), section] : now.filter((s) => s !== section)));
        onSettings(next);
      }, onError)
      .finally(() => {
        turning.current = false;
      });
  };

  const name = t("guide.title");
  const [before, after] = t("guide.none").split("{query}");
  return (
    <main className="main">
      <div className="top">
        <nav className="crumb" aria-label={name}>
          {back && (
            <>
              <button type="button" className="link truncate gback" onClick={back.go}>
                {back.label}
              </button>
              <span className="t3">/</span>
            </>
          )}
          {article ? (
            <button type="button" className="gcrumb" onClick={() => open(null)}>
              {name}
            </button>
          ) : (
            <b aria-current="page">{name}</b>
          )}
        </nav>
      </div>
      <div className="guide">
        <nav className="gnav" aria-label={t("guide.index")}>
          <div className="gfind">
            <Icon name="search" />
            <input
              ref={field}
              type="search"
              aria-label={t("guide.search")}
              placeholder={t("guide.search")}
              maxLength={120}
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={onFieldKey}
            />
            {query && (
              <button
                type="button"
                className="x"
                aria-label={t("guide.clear")}
                title={t("guide.clear")}
                onClick={() => {
                  search("");
                  field.current?.focus();
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
          <div className="glist" ref={list}>
            {/* Always there, so a screen reader hears what each search found. */}
            <div role="status">
              {searching && hits.length > 0 && (
                <p className="ghits-h">
                  {hits.length === 1 ? t("guide.found.one") : t("guide.found", { n: String(hits.length) })}
                </p>
              )}
              {searching && hits.length === 0 && (
                <p className="gnone">
                  {before}
                  <b>{t("guide.quoted", { query: query.trim() })}</b>
                  {after}
                </p>
              )}
            </div>
            {searching && hits.length === 0 && (
              <div className="gnone">
                <button type="button" className="btn" onClick={() => onAsk(query.trim())}>
                  <Icon name="chat-3" />
                  {t("guide.ask")}
                </button>
                <span className="fine">{t("guide.none.ask")}</span>
              </div>
            )}
            {searching && hits.length > 0 && (
              <ul>
                {hits.map((h) => (
                  <li key={h.id}>
                    <button
                      {...rowProps(h.id)}
                      className={h.id === id ? "ghit on" : "ghit"}
                      aria-current={h.id === id ? "page" : undefined}
                      onClick={() => open(h.id)}
                    >
                      <b>
                        <Marked text={h.title} words={words} />
                      </b>
                      <span>
                        <Marked text={h.text} words={words} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!searching && (
              <>
                {groups.map((g) => (
                  <section key={g.id} aria-labelledby={`guide-group-${g.id}`}>
                    <h2 id={`guide-group-${g.id}`}>{g.name}</h2>
                    <ul>
                      {g.articles.map((a) => {
                        const tag = hiddenTag(a);
                        return (
                          <li key={a.id}>
                            <button
                              {...rowProps(a.id)}
                              className={`gitem${a.id === id ? " on" : ""}${tag ? " gated" : ""}`}
                              aria-current={a.id === id ? "page" : undefined}
                              onClick={() => open(a.id)}
                            >
                              {/* The space keeps the two apart for a screen reader. */}
                              <span className="t">{a.title[lang]}</span> {tag && <span className="tag">{tag}</span>}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
                <div className="sep" />
                <button {...rowProps(KEYS_ROW)} className="gitem" onClick={onShortcuts}>
                  <Icon name="keyboard" />
                  <span className="t">{t("shortcuts.title")}</span>
                  <GuideKeys combo="mod /" isMac={isMac} />
                </button>
              </>
            )}
          </div>
        </nav>
        <div
          className="gread"
          ref={page}
          onScroll={(e) => {
            scroll.current = e.currentTarget.scrollTop;
          }}
        >
          {article && id ? (
            <GuideArticle
              key={id}
              id={id}
              article={article}
              titleRef={title}
              api={api}
              settings={settings}
              turnedOn={turnedOn}
              onTurn={turn}
              onOpen={open}
              onPlace={onPlace}
              onAsk={() => onAsk("")}
            />
          ) : (
            <>
              <article className="gart ghome">
                <h1 ref={title} tabIndex={-1}>
                  {name}
                </h1>
                <p className="lede">{t("guide.lede")}</p>
                <h2>{t("guide.start")}</h2>
                <div className="links">
                  {START.map((a) => (
                    <ArticleRow key={a} id={a} onOpen={open} />
                  ))}
                </div>
                <h2>{t("guide.more")}</h2>
                <div className="links">
                  <button type="button" onClick={onShortcuts}>
                    <Icon name="keyboard" />
                    <span className="grow">{t("shortcuts.title")}</span>
                    <GuideKeys combo="mod /" isMac={isMac} />
                  </button>
                  <button type="button" onClick={onNews}>
                    <Icon name="sparkles" />
                    <span className="grow">{t("about.news", { version: versionLabel(__APP_VERSION__) })}</span>
                    <Icon name="right" />
                  </button>
                  <button type="button" onClick={() => onAsk("")}>
                    <Icon name="chat-3" />
                    <span className="grow">{t("guide.more.ask")}</span>
                    <Icon name="right" />
                  </button>
                </div>
              </article>
              <svg className="sprig" viewBox="0 0 160 200" aria-hidden="true">
                <path d="M20 200 C40 150 70 110 140 80" stroke="var(--ink)" strokeWidth="4" fill="none" />
                <path d="M62 132 C48 112 46 88 58 66 C74 86 74 112 62 132Z" fill="#CFC3AD" />
                <path d="M96 104 C88 82 92 60 108 44 C118 66 112 88 96 104Z" fill="#B3A28B" />
                <path d="M84 116 C104 108 126 112 142 126 C120 136 100 132 84 116Z" fill="#B3A28B" />
              </svg>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
