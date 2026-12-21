import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UpdateState } from "../shared/api";
import {
  aptSourceIn,
  CHECK_EVERY_MS,
  CHECK_TIMEOUT_MS,
  type Fetch,
  failureOf,
  findRelease,
  GITHUB,
  loadEngine,
  packageTypeIn,
  pickRelease,
  type Release,
  restartQuestion,
  testFeed,
  type UpdateEngine,
  Updater,
  type UpdaterDeps,
  unavailableReason,
} from "./updater";

vi.mock("electron-updater", () => ({
  MacUpdater: class {
    kind = "mac";
  },
  NsisUpdater: class {
    kind = "nsis";
  },
  AppImageUpdater: class {
    kind = "appimage";
  },
}));

const full = (tag: string): Release => ({ tag, prerelease: false });
const pre = (tag: string): Release => ({ tag, prerelease: true });

describe("which release an install updates to", () => {
  it("gives an alpha install only full releases, never a dev build", () => {
    expect(pickRelease("0.1.0-alpha", [pre("v0.1.2-dev"), pre("v0.1.1-dev"), full("v0.1.0-alpha")])).toBeNull();
    expect(pickRelease("0.1.0-alpha", [pre("v0.1.2-dev"), full("v0.2.0-alpha"), full("v0.1.0-alpha")])).toBe(
      "v0.2.0-alpha",
    );
  });

  it("leaves out an alpha that GitHub marks as a pre-release", () => {
    expect(pickRelease("0.1.0-alpha", [pre("v0.2.0-alpha")])).toBeNull();
  });

  it("gives a dev build the dev pre-releases and the full releases, whichever is newest", () => {
    expect(pickRelease("0.1.1-dev", [pre("v0.1.2-dev"), full("v0.1.0-alpha")])).toBe("v0.1.2-dev");
    expect(pickRelease("0.1.3-dev", [full("v0.2.0-alpha"), pre("v0.1.4-dev")])).toBe("v0.2.0-alpha");
  });

  it("gives a dev build no pre-release of another stage", () => {
    expect(pickRelease("0.1.1-dev", [pre("v0.2.0-beta"), pre("v0.2.0-alpha")])).toBeNull();
  });

  it("never offers the same or an older version", () => {
    expect(pickRelease("0.2.0-alpha", [full("v0.2.0-alpha"), full("v0.1.0-alpha")])).toBeNull();
    expect(pickRelease("0.1.2-dev", [pre("v0.1.2-dev"), pre("v0.1.1-dev"), full("v0.1.0-alpha")])).toBeNull();
  });

  it("orders versions as semver does", () => {
    expect(pickRelease("0.5.0-alpha", [full("v0.6.0-beta")])).toBe("v0.6.0-beta");
    expect(pickRelease("1.0.0-beta", [full("v1.0.0")])).toBe("v1.0.0");
    expect(pickRelease("1.0.0", [full("v1.0.0-beta")])).toBeNull();
    expect(pickRelease("0.1.0-alpha.9", [full("v0.1.0-alpha.10"), full("v0.1.0-alpha.2")])).toBe("v0.1.0-alpha.10");
    expect(pickRelease("0.1.0-alpha", [full("v0.1.0-alpha.1")])).toBe("v0.1.0-alpha.1");
    expect(pickRelease("0.9.0", [full("v0.10.0")])).toBe("v0.10.0");
  });

  it("skips tags that aren't versions", () => {
    expect(pickRelease("0.1.0-alpha", [full("website-2026"), full("latest"), full("v0.1.1")])).toBe("v0.1.1");
  });
});

/** A fetch that answers each address from the table, and 404 for any other. */
const fetchFrom = (answers: Record<string, unknown>) => {
  const asked: { url: string; accept?: string }[] = [];
  const fetch: Fetch = async (url, init) => {
    asked.push({ url, accept: init?.headers?.Accept });
    if (!(url in answers)) return new Response("Not Found", { status: 404 });
    const answer = answers[url];
    if (answer instanceof Response) return answer;
    return new Response(JSON.stringify(answer), { status: 200 });
  };
  return { fetch, asked };
};

describe("looking for the release on GitHub", () => {
  it("asks an alpha install's question at the repository's latest release, without the API", async () => {
    const { fetch, asked } = fetchFrom({
      "https://github.com/SuperTost100/tost-work/releases/latest": { tag_name: "v0.2.0-alpha" },
    });
    expect(await findRelease("0.1.0-alpha", GITHUB, fetch)).toBe("v0.2.0-alpha");
    expect(asked).toEqual([
      { url: "https://github.com/SuperTost100/tost-work/releases/latest", accept: "application/json" },
    ]);
  });

  it("finds nothing when the repository has no full release", async () => {
    const { fetch } = fetchFrom({});
    expect(await findRelease("0.1.0-alpha", GITHUB, fetch)).toBeNull();
  });

  it("fails when GitHub answers with an error", async () => {
    const { fetch } = fetchFrom({
      "https://github.com/SuperTost100/tost-work/releases/latest": new Response("", { status: 503 }),
    });
    await expect(findRelease("0.1.0-alpha", GITHUB, fetch)).rejects.toMatchObject({ statusCode: 503 });
  });

  it("lists a dev build's releases through the API, without drafts or entries it can't read", async () => {
    const { fetch, asked } = fetchFrom({
      "https://api.github.com/repos/SuperTost100/tost-work/releases?per_page=30": [
        { tag_name: "v0.1.4-dev", prerelease: true, draft: true },
        { tag_name: 42 },
        null,
        { tag_name: "v0.1.3-dev", prerelease: true, draft: false },
        { tag_name: "v0.1.0-alpha", prerelease: false, draft: false },
      ],
    });
    expect(await findRelease("0.1.2-dev", GITHUB, fetch)).toBe("v0.1.3-dev");
    expect(asked[0]?.url).toBe("https://api.github.com/repos/SuperTost100/tost-work/releases?per_page=30");
  });

  it("reads a test feed at the same paths as GitHub's", async () => {
    const feed = testFeed("http://127.0.0.1:9123/");
    expect(feed).toEqual({ site: "http://127.0.0.1:9123", api: "http://127.0.0.1:9123/api" });
    const { fetch } = fetchFrom({ "http://127.0.0.1:9123/releases/latest": { tag_name: "v0.1.1-alpha" } });
    expect(await findRelease("0.1.0-alpha", feed, fetch)).toBe("v0.1.1-alpha");
  });
});

describe("which copies update themselves", () => {
  const app = {
    packaged: true,
    windowsStore: false,
    platform: "darwin" as NodeJS.Platform,
    appImage: undefined,
    packageType: null,
    aptSource: false,
  };

  it("leaves the Microsoft Store build to the Store", () => {
    expect(unavailableReason({ ...app, platform: "win32", windowsStore: true })).toBe("store");
  });

  it("leaves out a development run", () => {
    expect(unavailableReason({ ...app, packaged: false })).toBe("notPackaged");
  });

  it("updates on Linux only as an AppImage", () => {
    expect(unavailableReason({ ...app, platform: "linux" })).toBe("notAppImage");
    expect(unavailableReason({ ...app, platform: "linux", appImage: "/home/a/Tost.Work-0.1.0-alpha.AppImage" })).toBe(
      null,
    );
  });

  it("leaves a copy installed from the .deb to apt", () => {
    expect(unavailableReason({ ...app, platform: "linux", packageType: "deb", aptSource: true })).toBe("apt");
    // Without the apt source, which the package's install script may have failed to add, apt brings nothing new, so
    // Settings sends the user to GitHub as before.
    expect(unavailableReason({ ...app, platform: "linux", packageType: "deb" })).toBe("notAppImage");
    // An .rpm or a pacman package would update through its own system, but none is built, so it keeps the old reason.
    expect(unavailableReason({ ...app, platform: "linux", packageType: "rpm" })).toBe("notAppImage");
    // The AppImage updates itself even if the files it runs from say "deb".
    expect(
      unavailableReason({ ...app, platform: "linux", appImage: "/home/a/Tost.Work.AppImage", packageType: "deb" }),
    ).toBeNull();
    expect(unavailableReason({ ...app, packaged: false, platform: "linux", packageType: "deb" })).toBe("notPackaged");
  });

  it("reads how a Linux package installed this copy", () => {
    const dir = mkdtempSync(join(tmpdir(), "tost-package-type-"));
    try {
      expect(packageTypeIn(dir)).toBeNull();
      writeFileSync(join(dir, "package-type"), "deb\n");
      expect(packageTypeIn(dir)).toBe("deb");
      writeFileSync(join(dir, "package-type"), "");
      expect(packageTypeIn(dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("whether apt has a source for the Tost Work repository", () => {
    const URL = "https://supertost100.github.io/tost-work/apt";
    let root = "";
    const sourcesIn = (files: Record<string, string>): boolean => {
      root = mkdtempSync(join(tmpdir(), "tost-apt-"));
      mkdirSync(join(root, "sources.list.d"));
      for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
      return aptSourceIn(root);
    };
    afterEach(() => {
      if (root) rmSync(root, { recursive: true, force: true });
      root = "";
    });

    it("finds the package's own deb822 source", () => {
      expect(
        sourcesIn({
          "sources.list.d/tost-work.sources": `# Added by the package.\nTypes: deb\nURIs: ${URL}\nSuites: stable\nComponents: main\n`,
        }),
      ).toBe(true);
    });

    it("finds a deb line in sources.list or a .list file", () => {
      expect(
        sourcesIn({ "sources.list": `deb [signed-by=/etc/apt/keyrings/tost-work.gpg] ${URL} stable main\n` }),
      ).toBe(true);
      expect(sourcesIn({ "sources.list.d/tost-work.list": `deb ${URL} stable main\n` })).toBe(true);
    });

    it("ignores comments, deb-src lines and files apt doesn't read", () => {
      expect(
        sourcesIn({
          "sources.list": `# deb ${URL} stable main\n`,
          "sources.list.d/other.list": "deb https://example.invalid/apt stable main\n",
          "sources.list.d/src.list": `deb-src ${URL} stable main\n`,
          "sources.list.d/tost-work.sources.save": `Types: deb\nURIs: ${URL}\n`,
        }),
      ).toBe(false);
    });

    it("needs an enabled deb822 stanza of type deb", () => {
      const stanza = (extra: string): string => `${extra}URIs: ${URL}\nSuites: stable\nComponents: main\n`;
      expect(sourcesIn({ "sources.list.d/a.sources": stanza("Types: deb\nEnabled: no\n") })).toBe(false);
      expect(sourcesIn({ "sources.list.d/a.sources": stanza("Types: deb-src\n") })).toBe(false);
      expect(sourcesIn({ "sources.list.d/a.sources": stanza("") })).toBe(false);
      expect(sourcesIn({ "sources.list.d/a.sources": stanza("Types: deb-src deb\nenabled: yes\n") })).toBe(true);
      // Fields belong to their own stanza: another repository's stanza doesn't lend its type to this one.
      expect(
        sourcesIn({
          "sources.list.d/a.sources": `Types: deb\nURIs: https://example.invalid/apt\n\n${stanza("Enabled: no\nTypes: deb\n")}\nTypes: deb-src\nURIs:\n ${URL}\n`,
        }),
      ).toBe(false);
      expect(
        sourcesIn({
          "sources.list.d/a.sources": `Types: deb\nURIs: https://example.invalid/apt\n\nTypes: deb\nURIs:\n https://example.invalid/b\n ${URL}\n`,
        }),
      ).toBe(true);
    });

    it("needs the repository's own address, not one that only starts the same", () => {
      expect(sourcesIn({ "sources.list.d/a.list": `deb ${URL}-dev stable main\n` })).toBe(false);
      expect(sourcesIn({ "sources.list.d/a.sources": `Types: deb\nURIs: ${URL}/old\n` })).toBe(false);
      expect(sourcesIn({ "sources.list.d/a.list": `deb ${URL}/ stable main\n` })).toBe(true);
      expect(sourcesIn({ "sources.list.d/a.sources": `Types: deb\nURIs: ${URL}/\n` })).toBe(true);
    });

    it("reads a quoted address in a one-line source, as apt does, but not in a deb822 one, which apt refuses", () => {
      expect(sourcesIn({ "sources.list.d/a.list": `deb "${URL}" stable main\n` })).toBe(true);
      expect(sourcesIn({ "sources.list.d/a.list": `deb [arch=amd64] "${URL}/" stable main\n` })).toBe(true);
      expect(sourcesIn({ "sources.list.d/a.list": `deb "${URL}-dev" stable main\n` })).toBe(false);
      expect(sourcesIn({ "sources.list.d/a.sources": `Types: deb\nURIs: "${URL}"\n` })).toBe(false);
    });

    it("skips the files in sources.list.d whose names apt ignores", () => {
      // apt reads only names made of letters, digits, _, - and . (sources.list(5)).
      expect(sourcesIn({ "sources.list.d/tost work.sources": `Types: deb\nURIs: ${URL}\n` })).toBe(false);
      expect(sourcesIn({ "sources.list.d/tost-work (copy).list": `deb ${URL} stable main\n` })).toBe(false);
      expect(sourcesIn({ "sources.list.d/Tost_Work-2.0.list": `deb ${URL} stable main\n` })).toBe(true);
    });

    it("counts what can't be read as no source", () => {
      expect(aptSourceIn(join(tmpdir(), "tost-apt-missing"))).toBe(false);
      root = mkdtempSync(join(tmpdir(), "tost-apt-"));
      mkdirSync(join(root, "sources.list.d", "folder.list"), { recursive: true });
      mkdirSync(join(root, "sources.list"));
      expect(aptSourceIn(root)).toBe(false);
      // A sources.list that reads still counts when the folder doesn't.
      rmSync(join(root, "sources.list"), { recursive: true });
      rmSync(join(root, "sources.list.d"), { recursive: true });
      writeFileSync(join(root, "sources.list"), `deb ${URL} stable main\n`);
      expect(aptSourceIn(root)).toBe(true);
    });
  });

  it("updates the Mac app and the Windows installer's copy", () => {
    expect(unavailableReason(app)).toBeNull();
    expect(unavailableReason({ ...app, platform: "win32" })).toBeNull();
  });

  it("loads electron-updater's updater for the platform", async () => {
    expect(await loadEngine("darwin")).toMatchObject({ kind: "mac" });
    expect(await loadEngine("win32")).toMatchObject({ kind: "nsis" });
    expect(await loadEngine("linux")).toMatchObject({ kind: "appimage" });
  });
});

describe("the reason of a failure", () => {
  it("says offline before anything else, except for the install", () => {
    expect(failureOf(new Error("net::ERR_INTERNET_DISCONNECTED"), "check", false)).toBe("offline");
    expect(failureOf(new Error("x"), "install", false)).toBe("install");
  });

  it("tells a release without update files from a network error", () => {
    expect(failureOf(Object.assign(new Error(), { code: "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND" }), "check", true)).toBe(
      "missingFiles",
    );
    expect(failureOf(Object.assign(new Error(), { statusCode: 404 }), "download", true)).toBe("missingFiles");
    expect(failureOf(Object.assign(new Error(), { statusCode: 502 }), "check", true)).toBe("network");
    expect(failureOf(Object.assign(new Error(), { code: "ERR_CHECKSUM_MISMATCH" }), "download", true)).toBe("download");
  });

  it("reads a 429 on a check as a rate limit, and a 403 only when the API said it was one", () => {
    expect(failureOf(Object.assign(new Error(), { statusCode: 429 }), "check", true)).toBe("rateLimited");
    expect(failureOf(Object.assign(new Error(), { statusCode: 403, rateLimited: true }), "check", true)).toBe(
      "rateLimited",
    );
    // electron-updater's own 403, from GitHub's downloads or a proxy, is a failure to reach the release.
    expect(failureOf(Object.assign(new Error(), { statusCode: 403 }), "check", true)).toBe("network");
    // Offline still comes first, and a download that GitHub refuses is still a download failure.
    expect(failureOf(Object.assign(new Error(), { statusCode: 429 }), "check", false)).toBe("offline");
    expect(failureOf(Object.assign(new Error(), { statusCode: 403 }), "download", true)).toBe("download");
  });
});

/** Stands in for electron-updater: each check answers with the version and download the test gives it. */
class FakeEngine extends EventEmitter implements UpdateEngine {
  autoDownload = false;
  autoInstallOnAppQuit = true;
  autoRunAppAfterInstall = false;
  requestHeaders: UpdateEngine["requestHeaders"] = null;
  previousBlockmapBaseUrlOverride: string | null = null;
  logger: UpdateEngine["logger"] = null;
  feeds: string[] = [];
  checks = 0;
  installs: [boolean | undefined, boolean | undefined][] = [];
  answer: { version: string; available: boolean; download: Promise<unknown> } = {
    version: "0.2.0-alpha",
    available: true,
    download: Promise.resolve([]),
  };
  failCheck: Error | null = null;

  setFeedURL(options: { url: string }): void {
    this.feeds.push(options.url);
  }

  async checkForUpdates() {
    this.checks++;
    if (this.failCheck) throw this.failCheck;
    return {
      isUpdateAvailable: this.answer.available,
      updateInfo: { version: this.answer.version },
      downloadPromise: this.answer.available ? this.answer.download : null,
    };
  }

  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void {
    this.installs.push([isSilent, isForceRunAfter]);
  }
}

const latestIs = (tag: string | null): Fetch =>
  fetchFrom(tag ? { "https://github.com/SuperTost100/tost-work/releases/latest": { tag_name: tag } } : {}).fetch;

function setup(over: Partial<UpdaterDeps> = {}) {
  const engine = new FakeEngine();
  const states: UpdateState[] = [];
  const events: [string, Record<string, unknown>][] = [];
  let loads = 0;
  let restartFailed = 0;
  const deps: UpdaterDeps = {
    version: "0.1.0-alpha",
    unavailable: null,
    load: async () => {
      loads++;
      return engine;
    },
    fetch: latestIs("v0.2.0-alpha"),
    feed: GITHUB,
    online: () => true,
    changed: (state) => states.push(state),
    confirmRestart: async () => true,
    restartFailed: () => {
      restartFailed++;
    },
    events: {
      app: (event, fields = {}) => events.push([event, fields]),
      error: (where) => events.push(["error", { where }]),
    },
    log: () => {},
    now: () => new Date("2026-12-15T08:12:00.000Z"),
    ...over,
  };
  const updater = new Updater(deps);
  return {
    updater,
    engine,
    states,
    events,
    loads: () => loads,
    restartFailed: () => restartFailed,
  };
}

describe("restartQuestion", () => {
  it("restarts without asking when no task works or waits", () => {
    expect(restartQuestion("en", { working: 0, waiting: 0 })).toBeNull();
  });

  it("asks, in red, while a task works, since the restart stops it", () => {
    expect(restartQuestion("en", { working: 1, waiting: 0 })).toEqual({
      message: "Restart now?",
      detail: "A task is still working, and it stops if you restart now. You can resume it when Tost Work opens again.",
      yes: "Restart now",
      danger: true,
    });
  });

  it("asks without red while tasks only wait for an answer, which they still do after it", () => {
    const question = restartQuestion("it", { working: 0, waiting: 2 });
    expect(question?.danger).toBe(false);
    expect(question?.message).toBe("Riavviare adesso?");
    expect(question?.detail).toBe(
      "2 attività aspettano una tua risposta. Restano in attesa, e potrai risponder loro quando Tost Work si riapre.",
    );
  });

  it("says both when tasks work and others wait", () => {
    const detail = restartQuestion("en", { working: 3, waiting: 1 })?.detail ?? "";
    expect(detail).toContain("3 tasks are still working");
    expect(detail).toContain("A task is waiting for your answer");
  });
});

describe("the updater", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("goes from checking to downloading to ready, with the download's progress", async () => {
    const { updater, engine, states } = setup();
    let finish = (_: unknown) => {};
    engine.answer.download = new Promise((resolve) => {
      finish = resolve;
    });
    const checked = updater.check();
    await vi.waitFor(() => expect(updater.state.status).toBe("downloading"));
    engine.emit("download-progress", { percent: 41.7 });
    engine.emit("download-progress", { percent: 41.9 });
    engine.emit("download-progress", { percent: 100 });
    finish([]);
    expect(await checked).toEqual({ status: "ready", version: "0.2.0-alpha" });
    expect(states).toEqual([
      { status: "checking" },
      { status: "downloading", version: "0.2.0-alpha", percent: 0 },
      { status: "downloading", version: "0.2.0-alpha", percent: 41 },
      { status: "downloading", version: "0.2.0-alpha", percent: 100 },
      { status: "ready", version: "0.2.0-alpha" },
    ]);
    expect(engine.feeds).toEqual(["https://github.com/SuperTost100/tost-work/releases/download/v0.2.0-alpha"]);
  });

  it("sets electron-updater to download by itself and install only when asked", async () => {
    const { updater, engine } = setup();
    await updater.check();
    expect(engine.autoDownload).toBe(true);
    expect(engine.autoInstallOnAppQuit).toBe(false);
    expect(engine.autoRunAppAfterInstall).toBe(true);
    expect(engine.requestHeaders).toEqual({ "x-user-staging-id": "none" });
    expect(engine.previousBlockmapBaseUrlOverride).toBe(
      "https://github.com/SuperTost100/tost-work/releases/download/v0.1.0-alpha",
    );
  });

  it("is up to date without loading electron-updater when there's no newer release", async () => {
    const { updater, loads } = setup({ fetch: latestIs("v0.1.0-alpha") });
    expect(await updater.check()).toEqual({ status: "upToDate", at: "2026-12-15T08:12:00.000Z" });
    expect(loads()).toBe(0);
  });

  it("is up to date when the release's files name a version that isn't newer", async () => {
    const { updater, engine } = setup();
    engine.answer.available = false;
    expect(await updater.check()).toEqual({ status: "upToDate", at: "2026-12-15T08:12:00.000Z" });
  });

  it("doesn't start a second check while one runs or an update is downloading", async () => {
    const { updater, engine } = setup();
    engine.answer.download = new Promise(() => {});
    const first = updater.check();
    expect(await updater.check()).toEqual({ status: "checking" });
    await vi.waitFor(() => expect(updater.state.status).toBe("downloading"));
    expect((await updater.check()).status).toBe("downloading");
    expect(engine.checks).toBe(1);
    void first;
  });

  it("fails with the reason, and checks again afterwards", async () => {
    const { updater, engine } = setup();
    engine.failCheck = Object.assign(new Error("Cannot find latest-linux.yml"), {
      code: "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND",
    });
    expect(await updater.check()).toEqual({ status: "failed", reason: "missingFiles" });
    engine.failCheck = null;
    expect(await updater.check()).toEqual({ status: "ready", version: "0.2.0-alpha" });
  });

  it("says offline when GitHub can't be reached without internet", async () => {
    const { updater } = setup({
      online: () => false,
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(await updater.check()).toEqual({ status: "failed", reason: "offline" });
  });

  it("says to try later when the API's rate limit refuses a dev build's check, and logs the status", async () => {
    const api = "https://api.github.com/repos/SuperTost100/tost-work/releases?per_page=30";
    for (const [status, body, headers] of [
      [403, '{"message":"API rate limit exceeded for 203.0.113.7."}', {}],
      [403, "{}", { "x-ratelimit-remaining": "0" }],
      [403, "{}", { "retry-after": "60" }],
      [429, "", {}],
    ] as const) {
      const errors: unknown[] = [];
      const { updater, states } = setup({
        version: "0.1.3-dev",
        fetch: fetchFrom({ [api]: new Response(body, { status, headers }) }).fetch,
        events: { app: () => {}, error: (_where, err) => errors.push(err) },
      });
      const label = `${status} ${body} ${JSON.stringify(headers)}`;
      expect(await updater.check(), label).toEqual({ status: "failed", reason: "rateLimited" });
      expect(states.at(-1)).toEqual({ status: "failed", reason: "rateLimited" });
      expect(errors).toEqual([expect.objectContaining({ name: "HttpStatusError", statusCode: status })]);
    }
  });

  it("still logs a 403's status when its body can't be read", async () => {
    const api = "https://api.github.com/repos/SuperTost100/tost-work/releases?per_page=30";
    const broken = new ReadableStream({ start: (c) => c.error(new TypeError("terminated")) });
    const errors: unknown[] = [];
    const { updater } = setup({
      version: "0.1.3-dev",
      fetch: fetchFrom({ [api]: new Response(broken, { status: 403 }) }).fetch,
      events: { app: () => {}, error: (_where, err) => errors.push(err) },
    });
    expect(await updater.check()).toEqual({ status: "failed", reason: "network" });
    expect(errors).toEqual([expect.objectContaining({ name: "HttpStatusError", statusCode: 403, rateLimited: false })]);
  });

  it("reads a 403 that doesn't say it's GitHub's rate limit as a network failure", async () => {
    // A proxy that refuses the API, and a stable build's check, which doesn't use the API.
    for (const [version, url] of [
      ["0.1.3-dev", "https://api.github.com/repos/SuperTost100/tost-work/releases?per_page=30"],
      ["0.1.0-alpha", "https://github.com/SuperTost100/tost-work/releases/latest"],
    ] as const) {
      const { updater } = setup({
        version,
        fetch: fetchFrom({ [url]: new Response("Access denied by the network administrator", { status: 403 }) }).fetch,
      });
      expect(await updater.check(), version).toEqual({ status: "failed", reason: "network" });
    }
  });

  it("fails as a download when the download breaks off", async () => {
    const { updater, engine } = setup();
    engine.answer.download = Promise.reject(new Error("socket hang up"));
    expect(await updater.check()).toEqual({ status: "failed", reason: "download" });
  });

  it("gives up on a release check that stalls, and checks again afterwards", async () => {
    vi.useFakeTimers();
    let stall = true;
    const signals: (AbortSignal | undefined)[] = [];
    const fetch: Fetch = async (url, init) => {
      signals.push(init?.signal);
      // GitHub sends the headers, then the body never comes.
      return stall ? new Response(new ReadableStream({ start: () => {} })) : latestIs("v0.2.0-alpha")(url, init);
    };
    const { updater } = setup({ fetch });
    const checked = updater.check();
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS - 1);
    expect(updater.state).toEqual({ status: "checking" });
    await vi.advanceTimersByTimeAsync(1);
    expect(await checked).toEqual({ status: "failed", reason: "network" });
    // The request itself is cancelled too, not only the wait for it.
    expect(signals[0]?.aborted).toBe(true);
    stall = false;
    expect(await updater.check()).toEqual({ status: "ready", version: "0.2.0-alpha" });
  });

  it("writes each step to the events log, not each percent", async () => {
    const { updater, engine, events } = setup();
    let finish = (_: unknown) => {};
    engine.answer.download = new Promise((resolve) => {
      finish = resolve;
    });
    const checked = updater.check();
    await vi.waitFor(() => expect(updater.state.status).toBe("downloading"));
    engine.emit("download-progress", { percent: 50 });
    finish([]);
    await checked;
    expect(events).toEqual([
      ["update", { status: "checking", version: undefined, reason: undefined }],
      ["update", { status: "downloading", version: "0.2.0-alpha", reason: undefined }],
      ["update", { status: "ready", version: "0.2.0-alpha", reason: undefined }],
    ]);
  });

  it("checks at start and every few hours", async () => {
    vi.useFakeTimers();
    let latest: string | null = null;
    const fetch = vi.fn<Fetch>((url, init) => latestIs(latest)(url, init));
    const { updater, engine } = setup({ fetch });
    updater.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(updater.state).toEqual({ status: "upToDate", at: "2026-12-15T08:12:00.000Z" });
    expect(fetch).toHaveBeenCalledTimes(1);
    // The next check finds a release published meanwhile.
    latest = "v0.2.0-alpha";
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS - 1);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(updater.state).toEqual({ status: "ready", version: "0.2.0-alpha" });
    // Once an update is ready, the next checks leave it as it is.
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(engine.checks).toBe(1);
    updater.stop();
  });

  it("does nothing on the Store build", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn(latestIs("v0.2.0-alpha"));
    const { updater, states, loads } = setup({ unavailable: "store", fetch });
    expect(updater.state).toEqual({ status: "unavailable", reason: "store" });
    updater.start();
    await vi.advanceTimersByTimeAsync(CHECK_EVERY_MS * 2);
    expect(await updater.check()).toEqual({ status: "unavailable", reason: "store" });
    expect(fetch).not.toHaveBeenCalled();
    expect(loads()).toBe(0);
    expect(states).toEqual([]);
  });
});

describe("restarting to update", () => {
  it("does nothing before an update is ready", async () => {
    const { updater, engine } = setup();
    await updater.restart();
    expect(engine.installs).toEqual([]);
  });

  it("installs silently and opens the new version once the user goes ahead", async () => {
    const { updater, engine, events } = setup();
    await updater.check();
    await updater.restart();
    expect(engine.installs).toEqual([[true, true]]);
    expect(events.at(-1)).toEqual(["update", { status: "restart", version: "0.2.0-alpha" }]);
  });

  it("stays ready when the user cancels the question about working tasks, and asks again next time", async () => {
    let asked = 0;
    const { updater, engine } = setup({
      confirmRestart: async () => {
        asked++;
        return false;
      },
    });
    await updater.check();
    await updater.restart();
    expect(engine.installs).toEqual([]);
    expect(updater.state).toEqual({ status: "ready", version: "0.2.0-alpha" });
    await updater.restart();
    expect(asked).toBe(2);
  });

  it("asks once and installs once when Restart is pressed again while the question is open", async () => {
    const answers: ((yes: boolean) => void)[] = [];
    const { updater, engine } = setup({ confirmRestart: () => new Promise((resolve) => answers.push(resolve)) });
    await updater.check();
    const first = updater.restart();
    const second = updater.restart();
    for (const answer of answers) answer(true);
    await Promise.all([first, second]);
    expect(answers).toHaveLength(1);
    expect(engine.installs).toEqual([[true, true]]);
  });

  it("holds new runs from the user's yes until the app quits, and lets them run again if the install fails", async () => {
    const answers: ((yes: boolean) => void)[] = [];
    const { updater, engine } = setup({ confirmRestart: () => new Promise((resolve) => answers.push(resolve)) });
    await updater.check();
    expect(updater.restarting).toBe(false);
    // While the question is open, tasks still run: the user may say no.
    const cancelled = updater.restart();
    expect(updater.restarting).toBe(false);
    answers[0]?.(false);
    await cancelled;
    expect(updater.restarting).toBe(false);
    const approved = updater.restart();
    answers[1]?.(true);
    await approved;
    expect(engine.installs).toHaveLength(1);
    expect(updater.restarting).toBe(true);
    // On a Mac, Squirrel.Mac reports a failed install after quitAndInstall has returned.
    engine.emit("error", new Error("Squirrel.Mac couldn't install"));
    expect(updater.restarting).toBe(false);
  });

  it("fails as an install, and lets the app carry on, when the installer reports an error", async () => {
    const { updater, engine, restartFailed } = setup();
    await updater.check();
    // A check's own errors reach the listener too, and change nothing while no install runs.
    engine.emit("error", new Error("an earlier check"));
    expect(updater.state.status).toBe("ready");
    await updater.restart();
    engine.emit("error", new Error("Squirrel.Mac couldn't install"));
    expect(updater.state).toEqual({ status: "failed", reason: "install" });
    expect(restartFailed()).toBe(1);
  });

  it("fails as an install when quitAndInstall throws", async () => {
    const { updater, engine, restartFailed } = setup();
    await updater.check();
    engine.quitAndInstall = () => {
      throw new Error("APPIMAGE env is not defined");
    };
    await updater.restart();
    expect(updater.state).toEqual({ status: "failed", reason: "install" });
    expect(restartFailed()).toBe(1);
  });
});
