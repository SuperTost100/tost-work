import { type ReactNode, useCallback, useContext, useState } from "react";
import { AccountRow } from "@/components/AccountRow";
import { AiSends } from "@/components/AiSends";
import { Choice } from "@/components/Choice";
import { EarlierVersions } from "@/components/EarlierVersions";
import { KeyRow } from "@/components/KeyRow";
import { Switch } from "@/components/Switch";
import { versionLabel } from "@/lib/changelog";
import { errorText } from "@/lib/errorText";
import { Icon } from "@/lib/Icon";
import { Spinner } from "@/lib/Spinner";
import { LanguageContext, useT } from "@/lib/useT";
import type { TostWorkApi, UpdateState } from "../../../shared/api";
import { REPO_URL } from "../../../shared/feedback";
import type { MessageKey } from "../../../shared/i18n";
import { whenText } from "../../../shared/jobText";
import {
  type AgentProvider,
  AIS,
  type AiId,
  LEVELS,
  LOGIN_OPENS,
  type LoginOpens,
  NOTIFY_KINDS,
  NOTIFY_LEVELS,
  type NotifyLevel,
  PROVIDER_OF,
  SECTION_LEVEL,
  type SectionKey,
  type Settings as SettingsData,
  SUBSCRIPTIONS,
  sectionOn,
  TEXT_SIZES,
  TEXT_ZOOM,
  THEMES,
} from "../../../shared/model";

const GROUPS = [
  { id: "level", icon: "layers", key: "settings.level" },
  { id: "accounts", icon: "key-2", key: "settings.accounts" },
  { id: "look", icon: "translate", key: "settings.look" },
  { id: "notify", icon: "notification", key: "settings.notify" },
  { id: "tasks", icon: "chat-3", key: "settings.tasks" },
  { id: "updates", icon: "refresh-2", key: "settings.updates" },
] as const;
export type SettingsGroup = (typeof GROUPS)[number]["id"];
const SECTIONS: { key: SectionKey; label: MessageKey }[] = [
  { key: "skills", label: "nav.skills" },
  { key: "quickEdit", label: "quick.title" },
  { key: "jobs", label: "nav.jobs" },
  { key: "board", label: "nav.board" },
];

/**
 * The Updates row: this version, and where the updater stands, with the one action that fits. A copy that doesn't
 * update itself says why.
 */
function UpdatesRow({
  api,
  state,
  onRestart,
  onError,
}: {
  api: TostWorkApi;
  /** Null until the main process has answered. */
  state: UpdateState | null;
  onRestart: () => void;
  onError: (err: unknown) => void;
}) {
  const t = useT();
  const lang = useContext(LanguageContext);
  const check = () => void api.updates.check().catch(onError);
  const version = (v: string) => versionLabel(v);
  // Every release is listed there, dev builds' pre-releases included.
  const github = (
    <a className="btn quiet" href={`${REPO_URL}/releases`} target="_blank" rel="noreferrer">
      {t("updates.github")}
      <Icon name="external-link" />
    </a>
  );
  let line: ReactNode = null;
  let action: ReactNode = null;
  switch (state?.status) {
    case undefined:
    case "idle":
      action = (
        <button type="button" className="btn" onClick={check}>
          {t("updates.check")}
        </button>
      );
      break;
    case "checking":
      line = <span>{t("updates.checking")}</span>;
      action = (
        <button type="button" className="btn busy" disabled>
          <Spinner />
          {t("updates.check")}
        </button>
      );
      break;
    case "upToDate":
      line = <span>{t("updates.upToDate", { when: whenText(lang, new Date(state.at), new Date()) })}</span>;
      action = (
        <button type="button" className="btn" onClick={check}>
          {t("updates.check")}
        </button>
      );
      break;
    case "downloading":
      line = (
        <span>{t("updates.downloading", { version: version(state.version), percent: String(state.percent) })}</span>
      );
      break;
    case "ready":
      line = <span>{t("updates.ready", { version: version(state.version) })}</span>;
      action = (
        <button type="button" className="btn dark" onClick={onRestart}>
          {t("updates.restart")}
        </button>
      );
      break;
    case "failed":
      line = (
        <span className="state bad" role="alert">
          <Icon name="alert" />
          <span>{t(`updates.failed.${state.reason}` as MessageKey)}</span>
        </span>
      );
      action = (
        <>
          {github}
          {state.reason !== "install" && (
            <button type="button" className="btn" onClick={check}>
              {t("updates.retry")}
            </button>
          )}
        </>
      );
      break;
    case "unavailable":
      line = <span>{t(`updates.unavailable.${state.reason}` as MessageKey)}</span>;
      if (state.reason === "notAppImage") action = github;
      break;
  }
  return (
    <div className="srow">
      <div className="lbl">
        <b>{t("updates.version", { version: version(api.versions.app) })}</b>
        {line}
      </div>
      {action && <div className="acts">{action}</div>}
      {state?.status === "downloading" && (
        <progress className="upbar" max={100} value={state.percent} aria-label={t("updates.progress")} />
      )}
    </div>
  );
}

/** Settings: level and sections, AI accounts, language, text size and theme, one pane each. Each change is saved at once. */
export function Settings({
  api,
  group = "level",
  updateAi,
  settings,
  onChange,
  onAbout,
  onNews,
  onGuide,
  onShortcuts,
  onReport,
  update = null,
  onRestart = () => {},
  onResetApp = () => {},
  onProjects = () => {},
}: {
  api: TostWorkApi;
  /** The pane it opens on: the level unless a screen sends the user to another, such as the AI accounts. */
  group?: SettingsGroup;
  /** The AI whose Update button gets the focus, when a task's message sent the user here to update its program. */
  updateAi?: AgentProvider;
  settings: SettingsData;
  onChange: (settings: SettingsData) => void;
  onAbout: () => void;
  /** Opens What's new, from its own row just above About. */
  onNews: () => void;
  /** Opens the guide. */
  onGuide: () => void;
  /** Opens the card with the keyboard shortcuts, which the menu bar has too: Windows and Linux hide it until Alt. */
  onShortcuts: () => void;
  /** Opens the card that sends a problem to GitHub's bug form. */
  onReport: () => void;
  /** Where the app's updater stands, for the Updates row. */
  update?: UpdateState | null;
  /** Restarts to install the update that's ready. */
  onRestart?: () => void;
  /** Opens the card that resets the app. */
  onResetApp?: () => void;
  /** Goes to Projects, where each project's ⋯ menu resets it. */
  onProjects?: () => void;
}) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<SettingsGroup>(group);
  const [connected, setConnected] = useState<Partial<Record<AiId, boolean>>>({});
  const onConnected = useCallback((ai: AiId, c: boolean) => setConnected((prev) => ({ ...prev, [ai]: c })), []);
  // Without a choice, new tasks run on the first account signed in, in this order.
  const signedIn = AIS.filter((ai) => connected[ai]);
  const shownDefault: AiId =
    settings.defaultAi && signedIn.includes(settings.defaultAi) ? settings.defaultAi : (signedIn[0] ?? "chatgpt");
  // A Mac has a menu bar; Windows and Linux have a notification area.
  const stayLabel = api.platform === "darwin" ? "settings.stayInMenuBar.mac" : "settings.stayInMenuBar.other";
  const save = (patch: Partial<SettingsData>) => {
    setError(null);
    api.settings.update(patch).then(onChange, (err: unknown) => setError(errorText(err)));
  };

  return (
    <main className="main">
      <div className="top">
        <span className="crumb">
          <b>{t("nav.settings")}</b>
        </span>
      </div>
      <div className="settings">
        <nav className="snav" aria-label={t("nav.settings")}>
          {GROUPS.map((g) => (
            <button
              type="button"
              key={g.id}
              className={active === g.id ? "on" : undefined}
              aria-current={active === g.id ? "true" : undefined}
              onClick={() => setActive(g.id)}
            >
              <Icon name={g.icon} />
              {t(g.key)}
            </button>
          ))}
          <span className="off" aria-disabled="true" title={t("settings.integrations.when")}>
            <Icon name="plugin-2" />
            {t("settings.integrations")}
            <span className="lock">
              <Icon name="lock" />
              <span className="sr">{t("settings.integrations.when")}</span>
            </span>
          </span>
          {/* At the bottom of the list: the guide, two cards, then two pages of their own. */}
          <button type="button" className="guide-row" onClick={onGuide}>
            <Icon name="book-2" />
            {t("guide.title")}
          </button>
          <button type="button" className="keys" onClick={onShortcuts}>
            <Icon name="keyboard" />
            {t("shortcuts.title")}
          </button>
          <button type="button" className="report" onClick={onReport}>
            <Icon name="bug" />
            {t("report.title")}
          </button>
          <button type="button" className="news" onClick={onNews}>
            <Icon name="sparkles" />
            {t("news.title")}
          </button>
          <button type="button" onClick={onAbout}>
            <Icon name="information" />
            {t("about.crumb")}
          </button>
        </nav>
        <div className="scontent">
          <div className="sbody">
            {error && (
              <p className="fld-error" role="alert">
                {error}
              </p>
            )}
            {active === "level" && (
              <section aria-labelledby="settings-level">
                <h1 id="settings-level">{t("settings.level")}</h1>
                <p>{t("settings.level.sub")}</p>
                <div className="levels" role="radiogroup" aria-label={t("settings.level")}>
                  {LEVELS.map((level) => (
                    <label key={level} className={settings.level === level ? "lv on" : "lv"}>
                      <input
                        type="radio"
                        name="level"
                        checked={settings.level === level}
                        onChange={() => save({ level })}
                      />
                      <b>{t(`level.${level}` as MessageKey)}</b>
                      <span className="d">{t(`level.${level}.d` as MessageKey)}</span>
                    </label>
                  ))}
                </div>
                <div className="sgroup">
                  <h2>{t("settings.sections")}</h2>
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("settings.work")}</b>
                      <span>{t("settings.alwaysOn")}</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked="true"
                      aria-label={t("settings.work")}
                      className="switch on"
                      disabled
                    />
                  </div>
                  {SECTIONS.map(({ key, label }) => {
                    const on = sectionOn(settings, key);
                    return (
                      <div className="srow" key={key}>
                        <div className="lbl">
                          <b>{t(label)}</b>
                          <span>{t("settings.from", { level: t(`level.${SECTION_LEVEL[key]}` as MessageKey) })}</span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label={t(label)}
                          className={on ? "switch on" : "switch"}
                          onClick={() => save({ sections: { [key]: !on } })}
                        />
                      </div>
                    );
                  })}
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("settings.agents")}</b>
                      <span>{t("settings.arrives", { level: t("level.advanced"), version: "0.5" })}</span>
                    </div>
                    <span className="lock">
                      <Icon name="lock" />
                      {t("level.advanced")}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {active === "accounts" && (
              <section aria-labelledby="settings-accounts">
                <h1 id="settings-accounts">{t("settings.accounts")}</h1>
                <AiSends />
                {SUBSCRIPTIONS.map((ai) => (
                  <AccountRow
                    key={ai}
                    api={api}
                    ai={ai}
                    variant="settings"
                    focusUpdate={updateAi === PROVIDER_OF[ai]}
                    onConnected={onConnected}
                    // The account connected last runs new tasks; signing out of it leaves the choice to the others.
                    onSignedIn={(signedIn) => save({ defaultAi: signedIn })}
                    onSignedOut={(out) => settings.defaultAi === out && save({ defaultAi: null })}
                  />
                ))}
                <KeyRow
                  api={api}
                  variant="settings"
                  onConnected={onConnected}
                  onSaved={() => save({ defaultAi: "key" })}
                  onRemoved={() => settings.defaultAi === "key" && save({ defaultAi: null })}
                />
                {signedIn.length > 1 && (
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("settings.defaultAi")}</b>
                      <span>{t("settings.defaultAi.d")}</span>
                    </div>
                    <Choice<AiId>
                      label={t("settings.defaultAi")}
                      name="default-ai"
                      options={signedIn}
                      value={shownDefault}
                      text={(ai) => t(`ai.${ai}.short` as MessageKey)}
                      onChange={(defaultAi) => save({ defaultAi })}
                    />
                  </div>
                )}
              </section>
            )}

            {active === "look" && (
              <section aria-labelledby="settings-look">
                <h1 id="settings-look">{t("settings.look")}</h1>
                <div className="srow">
                  <label className="lbl" htmlFor="settings-language">
                    <b>{t("setup.language")}</b>
                  </label>
                  <select
                    id="settings-language"
                    className="input"
                    value={settings.language ?? ""}
                    onChange={(e) => save({ language: (e.target.value || null) as SettingsData["language"] })}
                  >
                    <option value="">{t("setup.languageSystem")}</option>
                    <option value="en">English</option>
                    <option value="it">Italiano</option>
                  </select>
                </div>
                <div className="srow">
                  <div className="lbl">
                    <b>{t("settings.textSize")}</b>
                    <span>{t("settings.textSize.d")}</span>
                  </div>
                  <Choice
                    label={t("settings.textSize")}
                    name="text-size"
                    options={TEXT_SIZES}
                    value={settings.textSize}
                    text={(size) => t(`settings.textSize.${size}` as MessageKey)}
                    // Each option's label at the size it gives: the window is already zoomed for the current one.
                    look={(size) => ({ fontSize: `${(14 * TEXT_ZOOM[size]) / TEXT_ZOOM[settings.textSize]}px` })}
                    onChange={(textSize) => save({ textSize })}
                  />
                </div>
                <div className="srow">
                  <div className="lbl">
                    <b>{t("settings.theme")}</b>
                  </div>
                  <Choice
                    label={t("settings.theme")}
                    name="theme"
                    options={THEMES}
                    value={settings.theme}
                    text={(theme) => t(`settings.theme.${theme}` as MessageKey)}
                    onChange={(theme) => save({ theme })}
                  />
                </div>
              </section>
            )}

            {active === "notify" && (
              <section aria-labelledby="settings-notify">
                <h1 id="settings-notify">{t("settings.notify")}</h1>
                <div className="srow">
                  <div className="lbl">
                    <b>{t("settings.notifications")}</b>
                    <span>{t("settings.notifications.d")}</span>
                  </div>
                  <Switch
                    label={t("settings.notifications")}
                    on={settings.notifications}
                    onChange={(notifications) => save({ notifications })}
                  />
                </div>
                {settings.notifications && (
                  <>
                    {NOTIFY_KINDS.map((kind) => (
                      <div className="srow sub" key={kind}>
                        <div className="lbl">
                          <b>{t(`settings.notify.${kind}` as MessageKey)}</b>
                        </div>
                        <Choice<NotifyLevel>
                          label={t(`settings.notify.${kind}` as MessageKey)}
                          name={`notify-${kind}`}
                          options={NOTIFY_LEVELS}
                          value={settings.notify[kind]}
                          text={(level) => t(`settings.notify.${level}` as MessageKey)}
                          onChange={(level) => save({ notify: { [kind]: level } as SettingsData["notify"] })}
                        />
                      </div>
                    ))}
                    <p className="t3 note">{t("settings.notify.quiet.d")}</p>
                  </>
                )}
                {/* Only the default profile manages starting at login: the entry is one per user account. */}
                {api.loginItem && (
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("settings.openAtLogin")}</b>
                      <span>{t("settings.openAtLogin.d")}</span>
                    </div>
                    <Switch
                      label={t("settings.openAtLogin")}
                      on={settings.openAtLogin}
                      onChange={(openAtLogin) => save({ openAtLogin })}
                    />
                  </div>
                )}
                {api.loginItem && settings.openAtLogin && (
                  <div className="srow sub">
                    <div className="lbl">
                      <b>{t("settings.loginOpens")}</b>
                    </div>
                    <Choice<LoginOpens>
                      label={t("settings.loginOpens")}
                      name="login-opens"
                      options={LOGIN_OPENS}
                      value={settings.loginOpens}
                      text={(choice) =>
                        t(
                          choice === "menuBar" && api.platform !== "darwin"
                            ? "settings.loginOpens.menuBar.other"
                            : (`settings.loginOpens.${choice}` as MessageKey),
                        )
                      }
                      onChange={(loginOpens) => save({ loginOpens })}
                    />
                  </div>
                )}
                <div className="srow">
                  <div className="lbl">
                    <b>{t(stayLabel)}</b>
                    <span>{t("settings.stayInMenuBar.d")}</span>
                  </div>
                  <Switch
                    label={t(stayLabel)}
                    on={settings.stayInMenuBar}
                    onChange={(stayInMenuBar) => save({ stayInMenuBar })}
                  />
                </div>
              </section>
            )}

            {active === "tasks" && (
              <section aria-labelledby="settings-tasks">
                <h1 id="settings-tasks">{t("settings.tasks")}</h1>
                <div className="sgroup first">
                  <h2>{t("settings.questions")}</h2>
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("settings.fewerQuestions")}</b>
                      <span>{t("settings.fewerQuestions.d")}</span>
                    </div>
                    <Switch
                      label={t("settings.fewerQuestions")}
                      on={settings.fewerQuestions}
                      onChange={(fewerQuestions) => save({ fewerQuestions })}
                    />
                  </div>
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("settings.suggestions")}</b>
                      <span>{t("settings.suggestions.d")}</span>
                    </div>
                    <Switch
                      label={t("settings.suggestions")}
                      on={settings.suggestions}
                      onChange={(suggestions) => save({ suggestions })}
                    />
                  </div>
                </div>
                <EarlierVersions api={api} settings={settings} onSave={save} />
              </section>
            )}

            {active === "updates" && (
              <section aria-labelledby="settings-updates">
                <h1 id="settings-updates">{t("settings.updates")}</h1>
                <div className="sgroup first">
                  <h2>{t("updates.title")}</h2>
                  <UpdatesRow
                    api={api}
                    state={update}
                    onRestart={onRestart}
                    onError={(err) => setError(errorText(err, t))}
                  />
                </div>
                <div className="sgroup">
                  <h2>{t("reset.title")}</h2>
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("reset.app")}</b>
                      <span>{t("reset.app.d")}</span>
                    </div>
                    <button type="button" className="btn danger" onClick={onResetApp}>
                      {t("reset.app.button")}
                    </button>
                  </div>
                  <div className="srow">
                    <div className="lbl">
                      <b>{t("reset.project")}</b>
                      <span>{t("reset.project.d")}</span>
                    </div>
                    <button type="button" className="btn" onClick={onProjects}>
                      {t("reset.project.button")}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* Shown at Expert only. Once on, debug stays on at a lower level: only the switch hides. */}
            {settings.level === "expert" && (
              <section className="sgroup" aria-labelledby="settings-advanced">
                <h2 id="settings-advanced">{t("settings.advanced")}</h2>
                <div className="srow">
                  <div className="lbl">
                    <b>{t("settings.debug")}</b>
                    <span>{t("settings.debug.d")}</span>
                  </div>
                  <Switch label={t("settings.debug")} on={settings.debug} onChange={(debug) => save({ debug })} />
                </div>
                <div className="srow">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setError(null);
                      api.debug.revealAppLog().catch((err: unknown) => setError(errorText(err)));
                    }}
                  >
                    <Icon name="folder-open" />
                    {t("settings.appLog")}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setError(null);
                      api.debug.exportLogs().catch((err: unknown) => setError(errorText(err)));
                    }}
                  >
                    <Icon name="download-2" />
                    {t("settings.exportLogs")}
                  </button>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
