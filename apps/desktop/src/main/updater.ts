import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { UpdateFailure, UpdateState, WindowQuestion } from "../shared/api";
import { type Language, translate } from "../shared/i18n";
import type { AppLog } from "./engine/runner";
import type { EventLog } from "./eventLog";

/** How often a running app looks for a new version, after the check at start. */
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** How long the question to GitHub may take, answer included, before the check fails and the next one can run. */
export const CHECK_TIMEOUT_MS = 30_000;

/** Where releases are listed and downloaded: GitHub, or a local server in a build made for testing the updater. */
export interface Feed {
  /** The repository's page: `<site>/releases/latest` and `<site>/releases/download/<tag>/`. */
  site: string;
  /** The repository in GitHub's API: `<api>/releases`. */
  api: string;
}

export const GITHUB: Feed = {
  site: "https://github.com/SuperTost100/tost-work",
  api: "https://api.github.com/repos/SuperTost100/tost-work",
};

/**
 * The feed of a build made with TOST_WORK_UPDATE_TEST_BUILD=1 (see build-info.ts): the address in
 * TOST_WORK_UPDATE_FEED, which serves `releases/latest`, `api/releases` and `releases/download/<tag>/` as GitHub does.
 */
export const testFeed = (address: string): Feed => {
  const site = address.replace(/\/+$/, "");
  return { site, api: `${site}/api` };
};

/** A release as the updater needs it: its tag and whether GitHub marks it as a pre-release. */
export interface Release {
  tag: string;
  prerelease: boolean;
}

type Version = { core: [number, number, number]; pre: string[] };

/** `0.1.0-alpha` or `v0.1.1-dev` in parts, or null for a tag that isn't a version. */
function parseVersion(text: string): Version | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text);
  if (!m) return null;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split(".") : [] };
}

/** Semver's order: the numbers first, then a version with a stage comes before the same number without one. */
function compare(a: Version, b: Version): number {
  for (let i = 0; i < 3; i++) if (a.core[i] !== b.core[i]) return (a.core[i] as number) - (b.core[i] as number);
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) - Number(y);
    if (xn !== yn) return xn ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** The stage of a version: "dev", "alpha", "beta", or null for a stable version or a tag that isn't a version. */
export const stageOf = (version: string): string | null => parseVersion(version)?.pre[0] ?? null;

/**
 * The tag to update to, or null. Tost decided on 2026-12-15 that an alpha, a beta or a stable install takes only full
 * releases, while a dev build also takes the pre-releases of dev builds. Of those, the newest version after this one
 * wins.
 */
export function pickRelease(current: string, releases: Release[]): string | null {
  const now = parseVersion(current);
  if (!now) return null;
  const dev = now.pre[0] === "dev";
  let best: { tag: string; version: Version } | null = null;
  for (const release of releases) {
    if (release.prerelease && !(dev && stageOf(release.tag) === "dev")) continue;
    const version = parseVersion(release.tag);
    if (!version || compare(version, now) <= 0) continue;
    if (!best || compare(version, best.version) > 0) best = { tag: release.tag, version };
  }
  return best?.tag ?? null;
}

/** `fetch` as Electron's `net.fetch` offers it, which goes through the system's proxy. */
export type Fetch = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<Response>;

/**
 * An HTTP error with its status, which `failureOf` reads as electron-updater's own. `rateLimited` is set when GitHub's
 * API said the request was over its rate limit.
 */
class HttpStatusError extends Error {
  constructor(
    readonly statusCode: number,
    readonly rateLimited = false,
  ) {
    super(`HTTP ${statusCode}`);
    this.name = "HttpStatusError";
  }
}

/**
 * Whether GitHub's API refused a request for its rate limit: a 429, or a 403 with no requests left, a time to wait, or
 * words about the rate limit. Any other 403, such as a proxy's, is not.
 */
async function overRateLimit(res: Response): Promise<boolean> {
  if (res.status === 429) return true;
  if (res.status !== 403) return false;
  if (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")) return true;
  // A body that can't be read says nothing about the rate limit, and the status is still worth logging.
  return /rate limit/i.test(await res.text().catch(() => ""));
}

/** `work`, or the signal's reason once it aborts, whichever comes first. */
function until<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/** `url`'s JSON. `api` says the address is GitHub's API, whose refusals are read for its rate limit. */
async function getJson(fetch: Fetch, url: string, signal: AbortSignal, api = false): Promise<unknown> {
  // The deadline also covers reading the body, which can stall after the headers, and not every fetch stops that.
  return until(
    fetch(url, { headers: { Accept: "application/json" }, signal }).then(async (res) => {
      if (!res.ok) throw new HttpStatusError(res.status, api && (await overRateLimit(res)));
      return res.json();
    }),
    signal,
  );
}

/** A release from GitHub's answer, which comes from the network and is checked like any other input. */
function releaseOf(item: unknown): (Release & { draft: boolean }) | null {
  if (typeof item !== "object" || item === null) return null;
  const r = item as Record<string, unknown>;
  if (typeof r.tag_name !== "string" || r.tag_name.length > 100) return null;
  return { tag: r.tag_name, prerelease: r.prerelease === true, draft: r.draft === true };
}

/**
 * The tag of the release to update to, or null when there's none newer. An alpha, beta or stable install asks only
 * for GitHub's latest full release, at the repository's own address, which has no API rate limit: a classroom behind
 * one address could pass the API's 60 requests an hour. A dev build lists the newest releases through the API.
 */
export async function findRelease(
  current: string,
  feed: Feed,
  fetch: Fetch,
  signal: AbortSignal = new AbortController().signal,
): Promise<string | null> {
  let releases: Release[];
  if (stageOf(current) === "dev") {
    const list = await getJson(fetch, `${feed.api}/releases?per_page=30`, signal, true);
    releases = (Array.isArray(list) ? list : [])
      .map(releaseOf)
      .filter((r): r is Release & { draft: boolean } => r !== null && !r.draft);
  } else {
    let latest: unknown;
    try {
      latest = await getJson(fetch, `${feed.site}/releases/latest`, signal);
    } catch (err) {
      // No full release yet, so nothing to update to.
      if (err instanceof HttpStatusError && err.statusCode === 404) return null;
      throw err;
    }
    const release = releaseOf(latest);
    releases = release ? [{ tag: release.tag, prerelease: false }] : [];
  }
  return pickRelease(current, releases);
}

export type Unavailable = Extract<UpdateState, { status: "unavailable" }>["reason"];

/**
 * How a Linux package installed this copy: the `package-type` file electron-builder writes into the resources of a
 * .deb ("deb"), and of an .rpm or a pacman package, which aren't built. Null when there's no such file, as in the
 * AppImage and on the other platforms.
 */
export function packageTypeIn(resourcesPath: string): string | null {
  try {
    return readFileSync(join(resourcesPath, "package-type"), "utf8").trim() || null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** The repository's address, up to the end of the URI, so a longer path such as /tost-work/apt-dev doesn't count. */
const TOST_APT = /supertost100\.github\.io\/tost-work\/apt\/?(?=\s|$)/i;
/** The file names apt reads in sources.list.d. It ignores a name with any other character (sources.list(5)). */
const APT_FILE_NAME = /^[A-Za-z0-9_.-]+\.(list|sources)$/;
/** The values apt reads as false in a deb822 field such as Enabled. */
const APT_FALSE = new Set(["no", "false", "off", "without", "disable", "0"]);

/** Whether a file in the one-line format (sources.list, *.list) has a `deb` line for the repository, outside a comment. */
function listHasSource(text: string): boolean {
  return text.split("\n").some((line) => {
    // apt drops the double quotes in a word of this format, so "https://…/apt" is the same address (deb822 refuses them).
    const entry = line.replace(/#.*/, "").replaceAll('"', "").trim();
    return /^deb\s/.test(entry) && TOST_APT.test(entry);
  });
}

/**
 * Whether a deb822 file (*.sources) has a stanza for the repository that apt uses: one whose Types include deb and
 * that isn't switched off with Enabled: no. Field names are case-insensitive and a line starting with a space continues
 * the field above it.
 */
function sourcesHasSource(text: string): boolean {
  const stanzas: Map<string, string>[] = [];
  let fields: Map<string, string> | null = null;
  let field = "";
  for (const line of text.split(/\r?\n/)) {
    // apt skips comment lines.
    if (line.startsWith("#")) continue;
    if (line.trim() === "") {
      fields = null;
    } else if (/^[ \t]/.test(line)) {
      if (fields && field) fields.set(field, `${fields.get(field) ?? ""} ${line.trim()}`);
    } else {
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      if (!fields) {
        fields = new Map();
        stanzas.push(fields);
      }
      field = line.slice(0, colon).trim().toLowerCase();
      fields.set(field, line.slice(colon + 1).trim());
    }
  }
  return stanzas.some(
    (f) =>
      (f.get("types") ?? "").split(/\s+/).includes("deb") &&
      !APT_FALSE.has((f.get("enabled") ?? "").toLowerCase()) &&
      TOST_APT.test(f.get("uris") ?? ""),
  );
}

/**
 * Whether apt has a source for the Tost Work apt repository that brings its packages: a `deb` line in sources.list or a
 * .list file, or an enabled deb822 stanza of type deb in a .sources file. `etc` is apt's folder, /etc/apt. The .deb's
 * install script adds a source, but it leaves an existing file alone and only logs a failure, so without one apt brings
 * no new versions.
 */
export function aptSourceIn(etc = "/etc/apt"): boolean {
  // This runs as the app starts, so a folder or file that can't be read, for any reason, counts as no source: the
  // worst that follows is Settings offering the download from GitHub.
  const read = (path: string): string => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  };
  if (listHasSource(read(join(etc, "sources.list")))) return true;
  let files: string[];
  try {
    files = readdirSync(join(etc, "sources.list.d"));
  } catch {
    return false;
  }
  return files.some((f) => {
    if (!APT_FILE_NAME.test(f)) return false;
    if (f.endsWith(".list")) return listHasSource(read(join(etc, "sources.list.d", f)));
    if (f.endsWith(".sources")) return sourcesHasSource(read(join(etc, "sources.list.d", f)));
    return false;
  });
}

/**
 * Why this copy doesn't update itself, or null when it does. The Microsoft Store updates its own build. A development
 * run (`pnpm dev`) has nothing to replace. On Linux only the AppImage can replace itself, and a copy installed from the
 * .deb gets new versions from the apt repository with the system's other updates (#281), when its apt source is in
 * place; without it, it's sent to GitHub like any other Linux copy that isn't the AppImage. The AppImage is checked first
 * because electron-builder packs it from the same folder as the .deb, so a build could leave `package-type` in it.
 */
export function unavailableReason(app: {
  packaged: boolean;
  windowsStore: boolean;
  platform: NodeJS.Platform;
  appImage: string | undefined;
  packageType: string | null;
  aptSource: boolean;
}): Unavailable | null {
  if (app.windowsStore) return "store";
  if (!app.packaged) return "notPackaged";
  if (app.platform !== "linux" || app.appImage) return null;
  return app.packageType === "deb" && app.aptSource ? "apt" : "notAppImage";
}

/** What electron-updater says when a release lacks the file it looks for, or the file doesn't parse. */
const MISSING_FILES = new Set([
  "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND",
  "ERR_UPDATER_INVALID_UPDATE_INFO",
  "ERR_UPDATER_NO_FILES_PROVIDED",
  "ERR_UPDATER_ZIP_FILE_NOT_FOUND",
  "ERR_UPDATER_NO_CHECKSUM",
]);

/** The reason the window shows for an error, from where it happened and electron-updater's code. */
export function failureOf(err: unknown, phase: "check" | "download" | "install", online: boolean): UpdateFailure {
  if (phase === "install") return "install";
  if (!online) return "offline";
  const e = err as { code?: unknown; statusCode?: unknown; rateLimited?: unknown } | null;
  if (typeof e?.code === "string" && MISSING_FILES.has(e.code)) return "missingFiles";
  if (e?.statusCode === 404) return "missingFiles";
  // GitHub's API allows 60 requests an hour from one address without a token, and answers 403 or 429 past that. A 429
  // is always a rate limit. A 403 is one only when the API said so, because a proxy can answer 403 too.
  if (phase === "check" && (e?.statusCode === 429 || (e?.statusCode === 403 && e.rateLimited === true)))
    return "rateLimited";
  return phase === "download" ? "download" : "network";
}

/**
 * The question before restarting for an update, or null to restart at once. Tost decided on 2026-12-15 that it asks
 * only while a task is working, which the restart stops, or waiting for the user's answer, which waits on.
 */
export function restartQuestion(
  lang: Language,
  busy: { working: number; waiting: number },
): Omit<WindowQuestion, "id"> | null {
  if (busy.working === 0 && busy.waiting === 0) return null;
  const n = (count: number) => ({ n: String(count) });
  const detail: string[] = [];
  if (busy.working === 1) detail.push(translate(lang, "update.askWorking"));
  else if (busy.working > 1) detail.push(translate(lang, "update.askWorkingMany", n(busy.working)));
  if (busy.waiting === 1) detail.push(translate(lang, "update.askWaiting"));
  else if (busy.waiting > 1) detail.push(translate(lang, "update.askWaitingMany", n(busy.waiting)));
  return {
    message: translate(lang, "update.askTitle"),
    detail: detail.join(" "),
    yes: translate(lang, "update.restartNow"),
    // Red only when the restart cuts something off.
    danger: busy.working > 0,
  };
}

/** What the updater uses of electron-updater's AppUpdater, so the tests can stand in for it. */
export interface UpdateEngine {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  autoRunAppAfterInstall: boolean;
  requestHeaders: Record<string, string | number | string[] | undefined> | null;
  previousBlockmapBaseUrlOverride: string | null;
  logger: { info(message?: unknown): void; warn(message?: unknown): void; error(message?: unknown): void } | null;
  setFeedURL(options: { provider: "generic"; url: string; useMultipleRangeRequest: boolean }): void;
  checkForUpdates(): Promise<{
    isUpdateAvailable: boolean;
    updateInfo: { version: string };
    downloadPromise?: Promise<unknown> | null;
  } | null>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: "download-progress", listener: (progress: { percent: number }) => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
}

/** electron-updater's updater for this platform, loaded only when a check needs it. */
export async function loadEngine(platform: NodeJS.Platform): Promise<UpdateEngine> {
  const updater = await import("electron-updater");
  if (platform === "darwin") return new updater.MacUpdater();
  if (platform === "win32") return new updater.NsisUpdater();
  return new (await import("./appImage")).AppImageInstaller();
}

export interface UpdaterDeps {
  /** The running version, as electron-updater reads it. */
  version: string;
  unavailable: Unavailable | null;
  load: () => Promise<UpdateEngine>;
  fetch: Fetch;
  feed: Feed;
  online: () => boolean;
  /** Every new state, for the windows. */
  changed: (state: UpdateState) => void;
  /** Asks before restarting while tasks work, as quitting does. False when the user cancels. */
  confirmRestart: () => Promise<boolean>;
  /** The restart didn't happen after all, so the app carries on as before. */
  restartFailed: () => void;
  events: Pick<EventLog, "app" | "error">;
  log: AppLog;
  /** The time a check found no newer version, which Settings shows. */
  now?: () => Date;
}

/**
 * Checks for a new version at start and every few hours, downloads it in the background, and installs it only when
 * the user asks for the restart: never by itself, and never on quit. The checks go to GitHub only.
 */
export class Updater {
  private current: UpdateState;
  private engine: Promise<UpdateEngine> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Where a restart for the update is: asking the user, or installing once they said yes. */
  private restartStep: "asking" | "installing" | null = null;

  constructor(private deps: UpdaterDeps) {
    this.current = deps.unavailable ? { status: "unavailable", reason: deps.unavailable } : { status: "idle" };
  }

  get state(): UpdateState {
    return this.current;
  }

  /**
   * True from the user's yes to the restart until the app quits, or until the install fails. A task started then would
   * be cut off without the question, which counted only the tasks working when it was asked, so none may start.
   */
  get restarting(): boolean {
    return this.restartStep === "installing";
  }

  /** The first check now, then one every `every` milliseconds. Nothing on a build that doesn't update itself. */
  start(every = CHECK_EVERY_MS): void {
    if (this.current.status === "unavailable" || this.timer) return;
    void this.check();
    this.timer = setInterval(() => void this.check(), every);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async check(): Promise<UpdateState> {
    const { status } = this.current;
    if (status === "unavailable" || status === "checking" || status === "downloading" || status === "ready")
      return this.current;
    this.set({ status: "checking" });
    let phase: "check" | "download" = "check";
    // A timer of its own rather than AbortSignal.timeout, so the tests' fake clock runs it.
    const deadline = new AbortController();
    const timer = setTimeout(
      () => deadline.abort(new Error(`GitHub didn't answer in ${CHECK_TIMEOUT_MS / 1000} s`)),
      CHECK_TIMEOUT_MS,
    );
    try {
      const tag = await findRelease(this.deps.version, this.deps.feed, this.deps.fetch, deadline.signal).finally(() =>
        clearTimeout(timer),
      );
      if (!tag) {
        this.set(this.upToDate());
        return this.current;
      }
      const engine = await this.loadEngine();
      // GitHub's downloads don't answer several ranges in one request, as electron-updater's own GitHub provider knows.
      engine.setFeedURL({
        provider: "generic",
        url: `${this.deps.feed.site}/releases/download/${tag}`,
        useMultipleRangeRequest: false,
      });
      const result = await engine.checkForUpdates();
      // The release's files can name a version that isn't newer, and electron-updater then has nothing to download.
      if (!result?.isUpdateAvailable || !result.downloadPromise) {
        this.set(this.upToDate());
        return this.current;
      }
      phase = "download";
      this.set({ status: "downloading", version: result.updateInfo.version, percent: 0 });
      await result.downloadPromise;
      this.set({ status: "ready", version: result.updateInfo.version });
    } catch (err) {
      this.fail(failureOf(err, phase, this.deps.online()), err);
    }
    return this.current;
  }

  /** Quits and installs the update that's ready, then opens the new version. */
  async restart(): Promise<void> {
    if (this.current.status !== "ready" || this.restartStep) return;
    const { version } = this.current;
    // Taken before the question, so Restart pressed again while it's open neither asks twice nor installs twice.
    this.restartStep = "asking";
    let yes = false;
    try {
      yes = await this.deps.confirmRestart();
    } finally {
      this.restartStep = yes ? "installing" : null;
    }
    if (!yes) return;
    this.deps.events.app("update", { status: "restart", version });
    try {
      const engine = await this.loadEngine();
      // Silent, so Windows shows no installer, and the new version opens once it's in place.
      engine.quitAndInstall(true, true);
    } catch (err) {
      this.installFailed(err);
    }
  }

  private upToDate(): UpdateState {
    return { status: "upToDate", at: (this.deps.now?.() ?? new Date()).toISOString() };
  }

  private loadEngine(): Promise<UpdateEngine> {
    if (this.engine) return this.engine;
    this.engine = this.deps.load().then((engine) => {
      engine.autoDownload = true;
      // Tost decided the update installs only when the user asks for the restart. On a Mac this also keeps
      // Squirrel.Mac from fetching it ahead and installing it on the next quit.
      engine.autoInstallOnAppQuit = false;
      engine.autoRunAppAfterInstall = true;
      // electron-updater sends a random id kept in the app's data with every request, for staged rollouts the app
      // doesn't use. A fixed value keeps the requests from telling one install from another.
      engine.requestHeaders = { "x-user-staging-id": "none" };
      // A differential download compares with the running version's files, which are in that version's release.
      engine.previousBlockmapBaseUrlOverride = `${this.deps.feed.site}/releases/download/v${this.deps.version}`;
      engine.logger = {
        info: (message) => this.deps.log("info", `Updater: ${String(message)}`),
        warn: (message) => this.deps.log("warn", `Updater: ${String(message)}`),
        error: (message) => this.deps.log("error", `Updater: ${String(message)}`),
      };
      engine.on("download-progress", (progress) => {
        if (this.current.status !== "downloading") return;
        const percent = Math.min(100, Math.max(0, Math.floor(progress.percent)));
        if (percent !== this.current.percent) this.set({ ...this.current, percent });
      });
      // Errors of a check or a download also reject their promise; only the install's come here alone, as on a Mac,
      // where Squirrel.Mac installs after quitAndInstall has returned.
      engine.on("error", (err) => {
        if (this.restartStep === "installing") this.installFailed(err);
      });
      return engine;
    });
    // A load that failed is tried again at the next check.
    this.engine.catch(() => {
      this.engine = null;
    });
    return this.engine;
  }

  private installFailed(err: unknown): void {
    this.restartStep = null;
    this.fail("install", err);
    this.deps.restartFailed();
  }

  private fail(reason: UpdateFailure, err: unknown): void {
    this.deps.log("error", `Update failed (${reason})`, err);
    this.deps.events.error("update", err);
    this.set({ status: "failed", reason });
  }

  private set(state: UpdateState): void {
    this.current = state;
    this.deps.changed(state);
    // The events log gets each step, not each percent.
    if (state.status === "downloading" && state.percent > 0) return;
    this.deps.events.app("update", {
      status: state.status,
      version: "version" in state ? state.version : undefined,
      reason: "reason" in state ? state.reason : undefined,
    });
  }
}
