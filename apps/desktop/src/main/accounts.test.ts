/** @vitest-environment node */
import type { LoginEvent, LoginSession } from "cli-funnel";
import { describe, expect, it } from "vitest";
import type { SignInEvent } from "../shared/api";
import type { AgentProvider } from "../shared/model";
import { type AccountSource, Accounts } from "./accounts";
import { pickAi, usableAis } from "./pickAi";

function source(events: LoginEvent[], state = { installed: true, loggedIn: false }) {
  const codes: string[] = [];
  const src: AccountSource = {
    detect: async () => ({ installed: state.installed, version: "0.158.0", testedRange: { min: "0.150.0" } }),
    authStatus: async () => (state.loggedIn ? { loggedIn: true, account: "giulia@example.com" } : { loggedIn: false }),
    logout: async () => {
      state.loggedIn = false;
    },
    login: (): LoginSession => ({
      sendCode: (code) => codes.push(code),
      cancel: () => {},
      async *[Symbol.asyncIterator]() {
        for (const e of events) {
          if (e.type === "done") state.loggedIn = true;
          yield e;
        }
      },
    }),
  };
  return { src, codes };
}

const setup = (events: LoginEvent[], state?: { installed: boolean; loggedIn: boolean }) => {
  const { src, codes } = source(events, state);
  const seen: SignInEvent[] = [];
  const opened: string[] = [];
  const accounts = new Accounts(
    src,
    (e) => seen.push(e),
    async (url) => {
      if (url.includes("fail")) throw new Error("no browser");
      opened.push(url);
    },
  );
  return { accounts, seen, opened, codes };
};

describe("Accounts", () => {
  it("signs out and reports the account as signed out", async () => {
    const { accounts } = setup([], { installed: true, loggedIn: true });
    expect((await accounts.status()).loggedIn).toBe(true);
    expect(await accounts.signOut()).toMatchObject({ installed: true, loggedIn: false });
  });

  it("shows an AI whose sign-in a run found expired as signed out, until a sign-in or a run that works", async () => {
    const { accounts } = setup([{ type: "done", status: { loggedIn: true } }], { installed: true, loggedIn: true });
    accounts.signInRefused();
    // The stored login still says signed in, which is why Settings used to say connected (#362).
    expect(await accounts.status()).toMatchObject({ installed: true, loggedIn: false, needsSignIn: true });
    accounts.signInWorked();
    expect(await accounts.status()).toMatchObject({ loggedIn: true });
    expect((await accounts.status()).needsSignIn).toBeUndefined();

    // A new sign-in clears the mark, and the account it reports is signed in.
    accounts.signInRefused();
    await accounts.signIn();
    expect(await accounts.status()).toMatchObject({ loggedIn: true });
  });

  it("keeps sending tasks to an AI whose sign-in is marked expired, instead of moving them to another AI", async () => {
    const accounts = {
      codex: setup([], { installed: true, loggedIn: true }).accounts,
      claude: setup([], { installed: true, loggedIn: true }).accounts,
    };
    accounts.claude.signInRefused();
    const signedIn = (provider: AgentProvider) => accounts[provider].signedIn();
    // The task asked for Claude, so it runs on Claude and fails there with the sign-in message if the login still
    // doesn't work, rather than sending the brief and files to ChatGPT.
    expect(await pickAi("claude", signedIn)).toBe("claude");
    expect(await usableAis(signedIn, false)).toEqual(["chatgpt", "claude"]);
  });

  it("doesn't say a sign-in expired when there is no stored login at all", async () => {
    const { accounts } = setup([], { installed: true, loggedIn: false });
    accounts.signInRefused();
    expect(await accounts.status()).toEqual({ installed: true, version: "0.158.0", loggedIn: false });
  });

  it("reports Codex missing without asking for an account", async () => {
    const { accounts } = setup([], { installed: false, loggedIn: false });
    expect(await accounts.status()).toEqual({ installed: false, loggedIn: false });
  });

  it("opens the sign-in page only when Codex didn't, and ends with the account", async () => {
    const { accounts, seen, opened } = setup([
      { type: "open-url", url: "https://auth.openai.com/a", opened: true },
      { type: "open-url", url: "https://auth.openai.com/b" },
      { type: "done", status: { loggedIn: true } },
    ]);
    await accounts.signIn();
    expect(opened).toEqual(["https://auth.openai.com/b"]);
    expect(seen.map((e) => e.type)).toEqual(["link", "link", "done"]);
    expect(seen.at(-1)).toMatchObject({ account: { loggedIn: true, account: "giulia@example.com" } });
  });

  it("never opens a link that isn't a web page", async () => {
    const { accounts, seen, opened } = setup([{ type: "open-url", url: "file:///etc/passwd" }]);
    await accounts.signIn();
    expect(opened).toEqual([]);
    expect(seen).toEqual([]);
  });

  it("passes the code on, and allows one sign-in at a time", async () => {
    const { accounts, seen, codes } = setup([{ type: "code-prompt", message: "Paste the code" }]);
    const flow = accounts.signIn();
    expect(() => accounts.signIn()).toThrow(/already in progress/);
    accounts.sendCode("ABCD-1234");
    await flow;
    expect(codes).toEqual(["ABCD-1234"]);
    expect(seen).toEqual([{ type: "code", message: "Paste the code" }]);
    expect(() => accounts.sendCode("x")).toThrow(/No sign-in/);
  });

  it("turns errors into events instead of throwing", async () => {
    const { accounts, seen } = setup([{ type: "error", message: "Timed out" }]);
    await accounts.signIn();
    expect(seen).toEqual([{ type: "error", message: "Timed out" }]);
  });

  it("says so when the browser doesn't open, and still shows the link", async () => {
    const { accounts, seen } = setup([{ type: "open-url", url: "https://auth.openai.com/fail" }]);
    await accounts.signIn();
    expect(seen[0]).toEqual({ type: "link", url: "https://auth.openai.com/fail" });
    expect(seen[1]).toMatchObject({ type: "error", message: expect.stringMatching(/Could not open the browser/) });
  });

  it("drops what a cancelled sign-in still had queued", async () => {
    const { accounts, seen } = setup([
      { type: "code-prompt", message: "old prompt" },
      { type: "done", status: { loggedIn: true } },
    ]);
    const flow = accounts.signIn();
    accounts.cancel();
    await flow;
    expect(seen).toEqual([]);
  });
});
