import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentAccount, TostWorkApi } from "../../../shared/api";
import type { CliUpdateResult, InstallResult } from "../../../shared/install";
import type { AgentProvider } from "../../../shared/model";
import { errorText } from "./errorText";

/**
 * A subscription through its agent CLI (ChatGPT through Codex, Claude through Claude Code): its state, the sign-in
 * with its link and code, the sign-out, and the update of the CLI, which waits while a task is using it. `onConnected` hears every state it learns, `onSignedIn` and `onSignedOut`
 * only the user's own sign-in and sign-out.
 */
export function useAccount(
  api: TostWorkApi,
  provider: AgentProvider,
  {
    onConnected,
    onSignedIn,
    onSignedOut,
  }: { onConnected?: (connected: boolean) => void; onSignedIn?: () => void; onSignedOut?: () => void } = {},
) {
  const [account, setAccount] = useState<AgentAccount | null>(null);
  const [checking, setChecking] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installFailed, setInstallFailed] = useState<Exclude<InstallResult, { ok: true }> | null>(null);
  const [link, setLink] = useState<string | null>(null);
  // The CLI waits for the code from the sign-in page. Its own prompt isn't shown: it's in English and repeats the link.
  const [askingCode, setAskingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [updated, setUpdated] = useState<CliUpdateResult | null>(null);
  const [inUse, setInUse] = useState(false);
  // Kept in a ref so a new callback each render doesn't resubscribe to the sign-in events.
  const signedIn = useRef(onSignedIn);
  signedIn.current = onSignedIn;

  const check = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const status = await api.account.status(provider);
      setAccount(status);
      onConnected?.(status.loggedIn);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setChecking(false);
    }
  }, [api, provider, onConnected]);

  useEffect(() => {
    let live = true;
    const hear = (providers: AgentProvider[]) => {
      if (!live) return;
      const used = providers.includes(provider);
      setInUse(used);
      // An update refused because a task was using the CLI can be tried again once the task ends.
      if (!used) setUpdated((last) => (last && !last.ok && last.reason === "busy" ? null : last));
    };
    const off = api.account.onInUse(hear);
    api.account.inUse().then(hear, (err: unknown) => live && setError(errorText(err)));
    return () => {
      live = false;
      off();
    };
  }, [api, provider]);

  // Leaving the screen ends a sign-in still open, so the next one can start.
  useEffect(() => () => void api.account.cancel(provider), [api, provider]);

  useEffect(() => {
    void check();
    return api.account.onSignIn((from, event) => {
      if (from !== provider) return;
      if (event.type === "link") setLink(event.url);
      else if (event.type === "code") setAskingCode(true);
      else if (event.type === "error") {
        setError(event.message);
        setSigningIn(false);
      } else {
        setAccount(event.account);
        onConnected?.(event.account.loggedIn);
        if (event.account.loggedIn) signedIn.current?.();
        setSigningIn(false);
        setAskingCode(false);
      }
    });
  }, [api, provider, check, onConnected]);

  const signIn = async () => {
    setError(null);
    setLink(null);
    setSigningIn(true);
    try {
      await api.account.signIn(provider);
    } catch (err) {
      setError(errorText(err));
      setSigningIn(false);
    }
  };

  const sendCode = (code: string) =>
    void api.account.sendCode(provider, code).catch((err: unknown) => setError(errorText(err)));

  const signOut = async () => {
    setError(null);
    setSigningOut(true);
    try {
      const status = await api.account.signOut(provider);
      setAccount(status);
      if (!status.loggedIn) onSignedOut?.();
      setLink(null);
      setAskingCode(false);
      setSigningIn(false);
      onConnected?.(status.loggedIn);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSigningOut(false);
    }
  };

  const install = async () => {
    setError(null);
    setInstallFailed(null);
    setInstalling(true);
    try {
      const result = await api.account.install(provider);
      if (result.ok) await check();
      else setInstallFailed(result);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setInstalling(false);
    }
  };

  /** Runs the CLI's own updater, then reads its state again without the row going back to "Checking". */
  const update = async () => {
    setError(null);
    setUpdated(null);
    setUpdating(true);
    try {
      const result = await api.account.update(provider);
      setUpdated(result);
      setAccount(await api.account.status(provider));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setUpdating(false);
    }
  };

  return {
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
  };
}
