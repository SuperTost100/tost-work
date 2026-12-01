import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BrowserWindow, ipcMain, shell, type WebContents } from "electron";
import type { AppLog } from "./engine/runner";

/** The app's own page: the built file, or in `pnpm dev` the address of electron-vite's dev server. */
export type AppPage = { file: string } | { dev: string };

export const APP_PAGE: AppPage = process.env.ELECTRON_RENDERER_URL
  ? { dev: process.env.ELECTRON_RENDERER_URL }
  : { file: join(import.meta.dirname, "../renderer/index.html") };

/** The address a window loads for the app's page; the menu-bar panel is the same page, told apart by its hash. */
export function appPageUrl(hash?: string, page: AppPage = APP_PAGE): string {
  const url = "file" in page ? pathToFileURL(page.file) : new URL(page.dev);
  if (hash) url.hash = hash;
  return url.href;
}

/**
 * Whether `url` is the app's own page, with any hash. A built page is compared by its file, so the way the address
 * spells the path doesn't matter, and on Windows neither does the case of its letters.
 */
export function isAppPage(url: string, page: AppPage = APP_PAGE): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if ("dev" in page) {
    const dev = new URL(page.dev);
    return parsed.origin === dev.origin && parsed.pathname === dev.pathname;
  }
  if (parsed.protocol !== "file:") return false;
  try {
    return relative(page.file, fileURLToPath(parsed)) === "";
  } catch {
    // A file address this system can't turn into a path, such as one naming another computer.
    return false;
  }
}

/**
 * Whether `url` is a reload of the app's page at `from`: the same page with the same query and hash. Another address
 * of the page changes what the window is, since the menu-bar panel is the page with #panel.
 */
function isReload(url: string, from: string, page: AppPage): boolean {
  if (!isAppPage(url, page) || !isAppPage(from, page)) return false;
  const to = new URL(url);
  const now = new URL(from);
  return to.search === now.search && to.hash === now.hash;
}

/**
 * What happens to a link or a navigation to `url`, asked by a page at `from`: a reload of the app's own page stays, an
 * https link from the app's own page goes to the user's browser, and anything else is blocked, other addresses of the
 * app's page included. `pnpm dev` reloads the page at its own address, so it stays.
 */
export function linkAction(url: string, from: string, page: AppPage = APP_PAGE): "stay" | "browser" | "block" {
  if (isReload(url, from, page)) return "stay";
  if (isAppPage(url, page) || !isAppPage(from, page)) return "block";
  try {
    return new URL(url).protocol === "https:" ? "browser" : "block";
  } catch {
    return "block";
  }
}

/** Only the scheme of a blocked address goes to the log: the rest can name the user's files or sites. */
const schemeOf = (url: string) => url.split(":")[0]?.slice(0, 20);

/**
 * Keeps a window's web contents on the app's own page, at the address it shows: a link or a page that tries to load
 * anything else, in any frame, is stopped, and an https link from the app's page opens in the user's browser instead.
 * New windows are never opened. Calls from code (loadURL, reload) aren't navigations a page asks for, so the panel
 * still loads its #panel address and the PDF print window its file.
 */
export function keepOnAppPage(
  contents: WebContents,
  log: AppLog,
  open: (url: string) => Promise<void> = (url) => shell.openExternal(url),
  page: AppPage = APP_PAGE,
): void {
  const external = (url: string) =>
    void open(url).catch((err: unknown) => log("error", "Couldn't open a link in the browser", err));
  contents.setWindowOpenHandler(({ url }) => {
    if (linkAction(url, contents.getURL(), page) === "browser") external(url);
    else log("warn", "Blocked a new window", { scheme: schemeOf(url) });
    return { action: "deny" };
  });
  // will-frame-navigate covers the main frame too, so will-navigate would add nothing. A redirect only ever stays.
  contents.on("will-frame-navigate", (e) => {
    const action = linkAction(e.url, contents.getURL(), page);
    if (action === "stay") return;
    e.preventDefault();
    if (action === "browser" && e.isMainFrame) external(e.url);
    else log("warn", "Blocked a navigation", { scheme: schemeOf(e.url), mainFrame: e.isMainFrame });
  });
  contents.on("will-redirect", (e) => {
    if (isAppPage(e.url, page)) return;
    e.preventDefault();
    log("warn", "Blocked a redirect", { scheme: schemeOf(e.url), mainFrame: e.isMainFrame });
  });
}

/** The part of an IPC event the sender check reads. */
export interface IpcSender {
  sender: WebContents;
  senderFrame: Electron.WebFrameMain | null;
}

/** Whether a call comes from the app's own page, in the main frame of one of the app's windows. */
export function fromAppPage(
  event: IpcSender,
  page: AppPage = APP_PAGE,
  isAppWindow: (contents: WebContents) => boolean = (contents) => BrowserWindow.fromWebContents(contents) !== null,
): boolean {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  return isAppWindow(event.sender) && isAppPage(frame.url, page);
}

/**
 * ipcMain.handle and ipcMain.on for the app's channels, which answer only the app's own page. A refused call is logged;
 * one that waits for an answer gets an error, and a one-way message is dropped.
 */
export function appIpc(log: AppLog, page: AppPage = APP_PAGE, sentByApp = (e: IpcSender) => fromAppPage(e, page)) {
  const refused = (channel: string, e: IpcSender) => {
    log("warn", `Refused ${channel} from a page that isn't Tost Work's`, {
      scheme: schemeOf(e.senderFrame?.url ?? ""),
      mainFrame: e.senderFrame !== null && e.senderFrame === e.sender.mainFrame,
    });
  };
  return {
    handle(channel: string, listener: Parameters<typeof ipcMain.handle>[1]): void {
      ipcMain.handle(channel, (e, ...args) => {
        if (!sentByApp(e)) {
          refused(channel, e);
          throw new Error("Only Tost Work's own page can use this.");
        }
        return listener(e, ...args);
      });
    },
    on(channel: string, listener: Parameters<typeof ipcMain.on>[1]): void {
      ipcMain.on(channel, (e, ...args) => {
        if (!sentByApp(e)) return refused(channel, e);
        listener(e, ...args);
      });
    },
  };
}
