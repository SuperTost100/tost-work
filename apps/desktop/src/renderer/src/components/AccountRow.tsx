import { useCallback, useRef, useState } from "react";
import { Icon } from "@/lib/Icon";
import { Spinner } from "@/lib/Spinner";
import { useAccount } from "@/lib/useAccount";
import { useT } from "@/lib/useT";
import type { TostWorkApi } from "../../../shared/api";
import type { MessageKey } from "../../../shared/i18n";
import { type CliUpdateResult, installLine, UPDATE_LINE } from "../../../shared/install";
import { MAKER, PROVIDER_OF, type Subscription, VENDOR_OF } from "../../../shared/model";
import { UnconfinedNote, useAskUnconfined } from "./Unconfined";

/** The agent CLI behind each subscription. */
const CLI: Record<Subscription, string> = { chatgpt: "Codex", claude: "Claude Code" };
const INSTALL_FAILED: Record<"offline" | "space" | "failed", MessageKey> = {
  offline: "ai.install.offline",
  space: "ai.install.space",
  failed: "ai.install.failed",
};

/**
 * The line under an installed AI in Settings: the program it runs through and its version, with the Update button, or
 * how the last update went. While a task is using the program the button is off and the line says why.
 */
function UpdateLine({
  ai,
  version,
  updating,
  updated,
  inUse,
  focus,
  onUpdate,
}: {
  ai: Subscription;
  version: string | undefined;
  updating: boolean;
  updated: CliUpdateResult | null;
  inUse: boolean;
  focus: boolean;
  onUpdate: () => void;
}) {
  const t = useT();
  // Once, when the row first shows its button: the focus is the user's after that.
  const focused = useRef(false);
  const button = useCallback(
    (el: HTMLButtonElement | null) => {
      if (!el || !focus || focused.current) return;
      focused.current = true;
      el.scrollIntoView?.({ block: "nearest" });
      el.focus();
    },
    [focus],
  );
  const cli = CLI[ai];
  const through = version ? t("ai.through", { cli, version }) : t("ai.throughPlain", { cli });
  const blocked = inUse || (updated?.ok === false && updated.reason === "busy");
  let text: React.ReactNode = through;
  let look: "ok" | "bad" | null = null;
  let label = t("ai.update");
  let aria = t("ai.updateFor", { cli });
  if (updating) text = t("ai.updating", { cli });
  else if (blocked) text = `${through} · ${t("ai.inUse")}`;
  else if (updated?.ok) {
    look = "ok";
    const { from, to } = updated;
    if (from && to && from !== to) text = t("ai.updated", { cli, from, to });
    else if (from && to) text = `${t("ai.through", { cli, version: to })} · ${t("ai.latest")}`;
    // Without the version before, the update may or may not have changed it.
    else if (to) text = `${t("ai.updatedPlain", { cli })} · ${t("ai.through", { cli, version: to })}`;
    else text = t("ai.updatedPlain", { cli });
  } else if (updated && "detail" in updated) {
    const failed = updated;
    look = "bad";
    label = t("ai.updateAgain");
    aria = t("ai.updateAgainFor", { cli });
    const cause =
      failed.reason === "failed" ? t("ai.update.failed", { detail: failed.detail }) : t(`ai.update.${failed.reason}`);
    const stays = failed.version ? ` ${t("ai.update.stays", { cli, version: failed.version })}` : "";
    text = (
      <>
        {cause}
        {stays} {t(`ai.update.next.${failed.reason}`)}
        <code className="prog-cmd">{UPDATE_LINE[PROVIDER_OF[ai]]}</code>
      </>
    );
  }
  return (
    <>
      <span className={look ? `prog ${look}` : "prog"} role={look === "bad" ? "alert" : "status"}>
        {look && <Icon name={look === "ok" ? "check" : "alert"} className="prog-ic" />}
        <span>{text}</span>
      </span>
      {updating ? (
        // The button stays, so the row keeps its shape and the update can't be started twice.
        <button type="button" className="btn busy" disabled aria-busy="true" aria-label={aria}>
          <Spinner />
          {label}
        </button>
      ) : (
        <button type="button" className="btn" ref={button} disabled={blocked} aria-label={aria} onClick={onUpdate}>
          {label}
        </button>
      )}
    </>
  );
}

/**
 * One subscription: whether its CLI is there and signed in, the sign-in with its link and code, and in Settings the
 * sign-out. Setup shows it as an option card, Settings as an account row.
 */
export function AccountRow({
  api,
  ai,
  variant,
  focusUpdate = false,
  onConnected,
  onSignedIn,
  onSignedOut,
}: {
  api: TostWorkApi;
  ai: Subscription;
  variant: "setup" | "settings";
  /** Puts the focus on the Update button once it's there, and brings the row into view. */
  focusUpdate?: boolean;
  onConnected?: (ai: Subscription, connected: boolean) => void;
  onSignedIn?: (ai: Subscription) => void;
  onSignedOut?: (ai: Subscription) => void;
}) {
  const t = useT();
  // The hook re-checks when its callback changes, so it gets a stable one that reads the latest prop.
  const connectedRef = useRef(onConnected);
  connectedRef.current = onConnected;
  const connected = useCallback((c: boolean) => connectedRef.current?.(ai, c), [ai]);
  const provider = PROVIDER_OF[ai];
  const {
    account,
    checking,
    signingIn,
    signingOut,
    installing,
    installFailed,
    link,
    askingCode,
    error,
    check,
    signIn,
    sendCode,
    signOut,
    install,
    updating,
    updated,
    inUse,
    update,
  } = useAccount(api, provider, {
    onConnected: connected,
    onSignedIn: () => onSignedIn?.(ai),
    onSignedOut: () => onSignedOut?.(ai),
  });
  const [code, setCode] = useState("");
  // On Windows Claude runs without a sandbox, so the row says so and asks before Install and Sign in go ahead.
  const unconfined = ai === "claude" && api.claudeUnconfined;
  const askUnconfined = useAskUnconfined(api, unconfined);
  const goAhead = (run: () => Promise<void>) => () => void askUnconfined().then((yes) => (yes ? run() : undefined));
  const setup = variant === "setup";
  const cli = CLI[ai];
  const name = t(`ai.${ai}.short` as MessageKey);

  let detail: React.ReactNode = setup ? t(`ai.${ai}.d` as MessageKey) : t("settings.notConnected");
  let action: React.ReactNode = null;
  let ok = false;
  if (installing) {
    detail = t("ai.installing", { cli });
    // The button stays, so the row keeps its shape and the install can't be started twice.
    action = (
      <button type="button" className="btn busy" disabled aria-busy="true">
        <Spinner />
        {t("ai.installingShort")}
      </button>
    );
  } else if (checking) detail = t("ai.checking", { cli });
  else if (account && !account.installed) {
    detail = installFailed ? (
      <>
        {t(INSTALL_FAILED[installFailed.reason], { detail: installFailed.detail })} {t("ai.install.manual")}{" "}
        <code className="cmd">{installLine(provider, api.platform)}</code>
      </>
    ) : (
      t("ai.missing", { cli, maker: MAKER[VENDOR_OF[provider]] })
    );
    action = (
      <span className="row">
        {installFailed && (
          <button
            type="button"
            className="btn"
            aria-label={t("ai.checkAgainFor", { cli })}
            onClick={() => void check()}
          >
            {t("ai.checkAgain")}
          </button>
        )}
        <button type="button" className="btn" onClick={goAhead(install)}>
          {t("ai.install", { cli })}
        </button>
      </span>
    );
  } else if (account?.loggedIn) {
    ok = true;
    detail = account.account ? t("ai.connected", { account: account.account }) : t("ai.connectedPlain");
    if (!setup)
      action = (
        <button
          type="button"
          className="btn"
          aria-label={t("ai.signOutOf", { name })}
          disabled={signingOut}
          onClick={() => void signOut()}
        >
          {t("settings.signOut")}
        </button>
      );
  } else if (signingIn) {
    detail = (
      <>
        {t("ai.waiting")}{" "}
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className="link">
            {t("ai.openLink")}
          </a>
        )}
      </>
    );
  } else if (account) {
    // The CLI still holds a login, but a task found it no longer works.
    if (account.needsSignIn) detail = t("ai.signInExpired");
    action = (
      <button type="button" className="btn" aria-label={t("ai.signInTo", { name })} onClick={goAhead(signIn)}>
        {t("ai.signIn")}
      </button>
    );
  }

  const body = (
    <span>
      <b>{t(`ai.${ai}` as MessageKey)}</b>
      <span className={setup ? (ok ? "d ok" : "d") : undefined}>
        {setup && ok && <Icon name="check" />}
        {detail}
      </span>
      {askingCode && (
        <span className="keybox">
          <input
            className="input grow"
            aria-label={t("ai.code")}
            placeholder={t("ai.codeHint")}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button type="button" className="btn" disabled={!code.trim()} onClick={() => sendCode(code.trim())}>
            {t("ai.sendCode")}
          </button>
        </span>
      )}
      {error && (
        <span className={setup ? "d err" : "err"} role="alert">
          {error}
        </span>
      )}
    </span>
  );
  return (
    <div className={setup ? (ok ? "opt on" : "opt") : "acct"} id={setup ? undefined : `account-${ai}`}>
      {body}
      {action}
      {/* Signed in or not: a task on the course key runs through the same program. */}
      {!setup && account?.installed && !installing && !checking && (
        <UpdateLine
          ai={ai}
          version={account?.version}
          updating={updating}
          updated={updated}
          inUse={inUse}
          focus={focusUpdate}
          onUpdate={() => void update()}
        />
      )}
      {unconfined && <UnconfinedNote />}
    </div>
  );
}
