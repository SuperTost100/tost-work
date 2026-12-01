import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (e: unknown, ...args: unknown[]) => unknown;
const handlers = new Map<string, Listener>();
const listeners = new Map<string, Listener>();
vi.mock("electron", () => ({
  BrowserWindow: { fromWebContents: () => ({}) },
  shell: { openExternal: async () => {} },
  ipcMain: {
    handle: (channel: string, fn: Listener) => handlers.set(channel, fn),
    on: (channel: string, fn: Listener) => listeners.set(channel, fn),
  },
}));
const { appIpc, appPageUrl, fromAppPage, isAppPage, keepOnAppPage, linkAction } = await import("./appPage");

const FILE = "/opt/Tost Work/resources/app.asar/out/renderer/index.html";
const built = { file: FILE };
const page = pathToFileURL(FILE).href;
const dev = { dev: "http://localhost:5173" };

describe("isAppPage", () => {
  it("knows the built page, with or without a hash, however its path is spelled", () => {
    expect(isAppPage(page, built)).toBe(true);
    expect(isAppPage(`${page}#panel`, built)).toBe(true);
    expect(isAppPage(appPageUrl("panel", built), built)).toBe(true);
    expect(isAppPage("file:///opt/Tost%20Work/resources/app.asar/out/renderer/../renderer/index.html", built)).toBe(
      true,
    );
  });

  it("knows the dev server's page, and nothing else on it", () => {
    expect(isAppPage("http://localhost:5173/", dev)).toBe(true);
    expect(isAppPage("http://localhost:5173/#panel", dev)).toBe(true);
    expect(isAppPage("http://localhost:5173/other.html", dev)).toBe(false);
    expect(isAppPage("http://localhost:5174/", dev)).toBe(false);
    expect(isAppPage("https://localhost:5173/", dev)).toBe(false);
  });

  it("refuses other files, prefixes of the page's path and other schemes", () => {
    expect(isAppPage("file:///opt/Tost%20Work/resources/app.asar/out/renderer/other.html", built)).toBe(false);
    expect(isAppPage(`${page}.html`, built)).toBe(false);
    expect(isAppPage(`${page}/x`, built)).toBe(false);
    expect(isAppPage("file:///opt/Tost%20Work/resources/app.asar/out/renderer/index.htm", built)).toBe(false);
    expect(isAppPage("file://server/opt/Tost%20Work/resources/app.asar/out/renderer/index.html", built)).toBe(false);
    expect(isAppPage("javascript:alert(1)", built)).toBe(false);
    expect(isAppPage("data:text/html,<p>hi</p>", built)).toBe(false);
    expect(isAppPage("not a url", built)).toBe(false);
    expect(isAppPage("", built)).toBe(false);
  });
});

describe("linkAction", () => {
  it("lets the app's own page reload the address it shows", () => {
    expect(linkAction(page, page, built)).toBe("stay");
    expect(linkAction(`${page}#panel`, `${page}#panel`, built)).toBe("stay");
    expect(linkAction("http://localhost:5173/", "http://localhost:5173/", dev)).toBe("stay");
    expect(linkAction("http://localhost:5173/#panel", "http://localhost:5173/#panel", dev)).toBe("stay");
  });

  it("blocks a move to another address of the app's own page", () => {
    expect(linkAction(`${page}#settings`, page, built)).toBe("block");
    expect(linkAction(`${page}#panel`, page, built)).toBe("block");
    expect(linkAction(`${page}?x=1#panel`, page, built)).toBe("block");
    expect(linkAction(`${page}?x=1`, page, built)).toBe("block");
    // An empty link in the panel goes to the page without its hash.
    expect(linkAction(page, `${page}#panel`, built)).toBe("block");
    expect(linkAction("http://localhost:5173/#panel", "http://localhost:5173/", dev)).toBe("block");
    // The app's page from a page that isn't the app's, such as the PDF print window.
    expect(linkAction(page, "file:///tmp/tost-work-pdf-1/page.html", built)).toBe("block");
  });

  it("sends https links from the app's page to the browser", () => {
    expect(linkAction("https://tost.one/", page, built)).toBe("browser");
    expect(linkAction("https://tost.one/", `${page}#panel`, built)).toBe("browser");
  });

  it("blocks everything else", () => {
    for (const url of [
      "http://tost.one/",
      "http://127.0.0.1:8080/",
      "file:///etc/passwd",
      "file:///opt/Tost%20Work/resources/app.asar/out/renderer/index.html.evil",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "mailto:someone@example.com",
      "tost-work://anything",
      "about:blank",
      "not a url",
    ])
      expect(linkAction(url, page, built), url).toBe("block");
  });

  it("opens nothing for a page that isn't the app's", () => {
    expect(linkAction("https://tost.one/", "file:///tmp/tost-work-pdf-1/page.html", built)).toBe("block");
    expect(linkAction("https://tost.one/", "https://example.com/", built)).toBe("block");
  });
});

/** A fake web contents that records its handlers, for keepOnAppPage. */
function fakeContents(url: string) {
  const on = new Map<string, (e: unknown) => void>();
  let openHandler: (d: { url: string }) => { action: string } = () => ({ action: "allow" });
  const contents = {
    getURL: () => url,
    setWindowOpenHandler: (fn: typeof openHandler) => {
      openHandler = fn;
    },
    on: (event: string, fn: (e: unknown) => void) => on.set(event, fn),
  };
  const fire = (event: string, target: string, isMainFrame = true) => {
    const e = { url: target, isMainFrame, preventDefault: vi.fn() };
    on.get(event)?.(e);
    return e.preventDefault.mock.calls.length > 0;
  };
  return { contents, fire, openWindow: (target: string) => openHandler({ url: target }).action };
}

describe("keepOnAppPage", () => {
  const setup = (url = page) => {
    const opened: string[] = [];
    const log = vi.fn();
    const c = fakeContents(url);
    keepOnAppPage(c.contents as never, log, async (u) => void opened.push(u), built);
    return { ...c, opened, log };
  };

  it("lets the app's page reload, and stops it going to another address of itself", () => {
    const { fire, opened, log } = setup();
    expect(fire("will-frame-navigate", page)).toBe(false);
    expect(fire("will-redirect", page)).toBe(false);
    expect(fire("will-frame-navigate", `${page}?x=1#panel`)).toBe(true);
    expect(fire("will-frame-navigate", `${page}#panel`)).toBe(true);
    expect(opened).toEqual([]);
    expect(log).toHaveBeenCalledWith("warn", "Blocked a navigation", { scheme: "file", mainFrame: true });
  });

  it("lets the panel reload its own address", () => {
    const { fire } = setup(`${page}#panel`);
    expect(fire("will-frame-navigate", `${page}#panel`)).toBe(false);
    expect(fire("will-frame-navigate", page)).toBe(true);
  });

  it("stops a link to a website and opens it in the browser", () => {
    const { fire, opened } = setup();
    expect(fire("will-frame-navigate", "https://tost.one/")).toBe(true);
    expect(opened).toEqual(["https://tost.one/"]);
  });

  it("stops other links, frames and redirects without opening anything", () => {
    const { fire, opened, log } = setup();
    expect(fire("will-frame-navigate", "http://127.0.0.1:8080/")).toBe(true);
    expect(fire("will-frame-navigate", "file:///etc/passwd")).toBe(true);
    expect(fire("will-frame-navigate", "https://tost.one/", false)).toBe(true);
    expect(fire("will-redirect", "https://tost.one/")).toBe(true);
    expect(opened).toEqual([]);
    expect(log).toHaveBeenCalledWith("warn", "Blocked a navigation", { scheme: "http", mainFrame: true });
  });

  it("never opens a window, and hands https ones to the browser", () => {
    const { openWindow, opened } = setup();
    expect(openWindow("https://tost.one/")).toBe("deny");
    expect(openWindow(page)).toBe("deny");
    expect(openWindow("file:///etc/passwd")).toBe("deny");
    expect(opened).toEqual(["https://tost.one/"]);
  });

  it("opens nothing from a page that isn't the app's, such as the PDF print window", () => {
    const { fire, openWindow, opened } = setup("file:///tmp/tost-work-pdf-1/page.html");
    expect(fire("will-frame-navigate", "https://tost.one/")).toBe(true);
    expect(openWindow("https://tost.one/")).toBe("deny");
    expect(opened).toEqual([]);
  });
});

describe("the IPC sender check", () => {
  const mainFrame = { url: page };
  const sender = { mainFrame };
  const event = (frame: { url: string } | null, from = sender) => ({ sender: from, senderFrame: frame }) as never;
  const inWindow = () => true;

  it("accepts the app's page in the main frame of an app window", () => {
    expect(fromAppPage(event(mainFrame), built, inWindow)).toBe(true);
    const panel = { url: `${page}#panel` };
    expect(fromAppPage(event(panel, { mainFrame: panel }), built, inWindow)).toBe(true);
  });

  it("refuses another page, a child frame, a gone frame and a contents outside the app's windows", () => {
    const site = { url: "https://tost.one/" };
    expect(fromAppPage(event(site, { mainFrame: site }), built, inWindow)).toBe(false);
    expect(fromAppPage(event({ url: page }), built, inWindow)).toBe(false);
    expect(fromAppPage(event(null), built, inWindow)).toBe(false);
    expect(fromAppPage(event(mainFrame), built, () => false)).toBe(false);
  });

  beforeEach(() => {
    handlers.clear();
    listeners.clear();
  });

  it("answers the app's page and refuses anything else, in the log too", async () => {
    const log = vi.fn();
    const ipc = appIpc(log, built, (e) => fromAppPage(e, built, inWindow));
    const answered = vi.fn(() => "ok");
    const heard = vi.fn();
    ipc.handle("models:choices", answered);
    ipc.on("panel:quit", heard);
    const site = { url: "http://127.0.0.1:8080/" };
    const foreign = event(site, { mainFrame: site });

    expect(await handlers.get("models:choices")?.(event(mainFrame), 1)).toBe("ok");
    expect(answered).toHaveBeenCalledWith(event(mainFrame), 1);
    expect(() => handlers.get("models:choices")?.(foreign)).toThrow("Only Tost Work's own page can use this.");
    expect(answered).toHaveBeenCalledTimes(1);

    listeners.get("panel:quit")?.(foreign);
    expect(heard).not.toHaveBeenCalled();
    listeners.get("panel:quit")?.(event(mainFrame));
    expect(heard).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("warn", "Refused models:choices from a page that isn't Tost Work's", {
      scheme: "http",
      mainFrame: true,
    });
    expect(log).toHaveBeenCalledWith("warn", "Refused panel:quit from a page that isn't Tost Work's", {
      scheme: "http",
      mainFrame: true,
    });
  });

  it("is the only way the main process listens to the window", () => {
    const dir = import.meta.dirname;
    const sources = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(
      (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "appPage.ts",
    );
    for (const f of sources)
      expect(readFileSync(join(dir, f), "utf8"), f).not.toMatch(/ipcMain\.(handle|handleOnce|on|once|addListener)\(/);
  });
});
