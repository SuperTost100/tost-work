import type { AuthStatus, Installation, LoginSession } from "cli-funnel";
import type { AgentAccount, SignInEvent } from "../shared/api";
import { UserError } from "./userError";

/** The parts of cli-funnel the sign-in uses, so tests can stand in for the real Codex. */
export interface AccountSource {
  detect(): Promise<Installation>;
  authStatus(): Promise<AuthStatus>;
  login(): LoginSession;
  logout(): Promise<void>;
}

/** The ChatGPT sign-in through Codex. One sign-in at a time; its progress goes out through `emit`. */
export class Accounts {
  private session: LoginSession | null = null;
  /**
   * Set when a run found the sign-in expired or revoked. The CLI's stored login still looks fine then, so until a new
   * sign-in or a run that works, the AI counts as signed out.
   */
  private refused = false;

  constructor(
    private source: AccountSource,
    private emit: (event: SignInEvent) => void,
    /** Opens a page in the user's browser; rejects when the system can't. */
    private openUrl: (url: string) => Promise<void>,
  ) {}

  async status(): Promise<AgentAccount> {
    const install = await this.source.detect();
    if (!install.installed) return { installed: false, loggedIn: false };
    const auth = await this.source.authStatus();
    if (auth.loggedIn && this.refused)
      return { installed: true, version: install.version, loggedIn: false, needsSignIn: true };
    return {
      installed: true,
      version: install.version,
      loggedIn: auth.loggedIn,
      account: auth.account,
      plan: auth.plan,
    };
  }

  /**
   * Whether the CLI has a stored login, which decides the AI a new task runs on. Null when the CLI couldn't be asked.
   * The mark of an expired sign-in doesn't count here: it changes only what Settings and the logs show, so a task sent
   * to that AI still runs on it, and fails again with the sign-in message if the login still doesn't work.
   */
  signedIn(): Promise<boolean | null> {
    return this.source.authStatus().then(
      (auth) => auth.loggedIn,
      () => null,
    );
  }

  /** A run found that the sign-in no longer works. */
  signInRefused(): void {
    this.refused = true;
  }

  /** A run on the sign-in finished, so it works. */
  signInWorked(): void {
    this.refused = false;
  }

  /** Starts the sign-in and returns at once. Resolves when the flow ends, for tests. */
  signIn(): Promise<void> {
    if (this.session) throw new UserError("error.signInOpen");
    const session = this.source.login();
    this.session = session;
    return this.follow(session);
  }

  sendCode(code: string): void {
    if (!this.session) throw new UserError("error.signInNone");
    this.session.sendCode(code);
  }

  cancel(): void {
    this.session?.cancel();
    this.session = null;
  }

  /** Signs out of ChatGPT in Codex, ending any sign-in still open, and returns the new state. */
  async signOut(): Promise<AgentAccount> {
    this.cancel();
    await this.source.logout();
    this.refused = false;
    return this.status();
  }

  private async follow(session: LoginSession): Promise<void> {
    // After a cancel, events already queued in the old session must not reach a newer sign-in.
    const current = () => this.session === session;
    const emit = (event: SignInEvent) => {
      if (current()) this.emit(event);
    };
    try {
      for await (const event of session) {
        if (!current()) break;
        if (event.type === "open-url") {
          // Only web pages: a sign-in link is never a file or another app's scheme.
          if (!event.url.startsWith("https://")) continue;
          // The link is shown either way, so the user can open it by hand if the browser didn't.
          emit({ type: "link", url: event.url });
          if (!event.opened)
            await this.openUrl(event.url).catch((err: unknown) =>
              emit({
                type: "error",
                message: `Could not open the browser: ${err instanceof Error ? err.message : String(err)}`,
              }),
            );
        } else if (event.type === "code-prompt") {
          emit({ type: "code", message: event.message });
        } else if (event.type === "needs-terminal") {
          emit({ type: "error", message: `Run this in a terminal: ${event.command.join(" ")}` });
        } else if (event.type === "done") {
          // A new sign-in replaces the one that stopped working.
          this.refused = false;
          const account = await this.status();
          emit({ type: "done", account });
        } else if (event.type === "error") {
          emit({ type: "error", message: event.message });
        }
      }
    } catch (err) {
      emit({ type: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      if (current()) this.session = null;
    }
  }
}
