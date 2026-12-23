/** @vitest-environment node */
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { IPC } from "../shared/api";

const handlers = new Map<string, (...args: unknown[]) => unknown>();
vi.mock("electron", () => ({
  app: { getLocale: () => "en-US" },
  BrowserWindow: { fromWebContents: () => ({}) },
  clipboard: {},
  dialog: {},
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => unknown) => void handlers.set(channel, fn),
    on: () => {},
  },
  Menu: {},
  shell: {},
}));

let root = "";
let list: (of: unknown) => Promise<unknown>;

beforeAll(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), "tw-list-")));
  for (const folder of ["project", "quick", "private"]) {
    await mkdir(join(root, folder));
    await writeFile(join(root, folder, `${folder}.txt`), "x");
  }
  const { registerIpc } = await import("./ipc");
  const { appPageUrl } = await import("./appPage");
  const store = {
    getSettings: () => ({ language: "en" }),
    getProject: (id: string) => (id === "p1" ? { id, folder: join(root, "project") } : undefined),
    getTask: (id: string) => (id === "t1" ? { id, workdir: join(root, "quick") } : undefined),
  };
  // Only what the listing touches is real: the store, and the log a refusal goes to.
  const nothing = {} as never;
  registerIpc(
    store as never,
    ...([nothing, nothing, nothing, nothing, nothing] as const),
    () => null,
    () => {},
    ...([nothing, nothing] as const),
    { app: () => {} } as never,
    async () => "no",
    ...([nothing, nothing, nothing, nothing, nothing, nothing, nothing, nothing, nothing] as const),
  );
  const frame = { url: appPageUrl() };
  list = async (of) => handlers.get(IPC.filesInFolder)?.({ sender: { mainFrame: frame }, senderFrame: frame }, of);
});

afterAll(() => rm(root, { recursive: true, force: true }));

describe("the folder the window may list for @", () => {
  it("is a project's or a task's, by its id", async () => {
    const at = (folder: string) => ({ folder: join(root, folder), files: [`${folder}.txt`], cut: false });
    expect(await list({ project: "p1" })).toEqual(at("project"));
    expect(await list({ task: "t1" })).toEqual(at("quick"));
  });

  it("is never one the window names, nor one of a project or a task that isn't there", async () => {
    const path = join(root, "private");
    for (const of of [
      path,
      { project: path },
      { task: path },
      { project: "../private" },
      { folder: path },
      { project: { folder: path } },
      { task: "p1" },
      null,
      undefined,
    ])
      await expect(list(of), JSON.stringify(of)).rejects.toThrow();
    // A folder named along with a real project is ignored.
    expect(await list({ project: "p1", folder: path })).toMatchObject({ folder: join(root, "project") });
  });
});
