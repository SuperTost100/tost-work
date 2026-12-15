import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { AppImageInstaller } from "./appImage";

/** What electron-updater reads of the app, so it can run without Electron. */
const app = {
  version: "0.1.0-alpha",
  name: "Tost Work",
  isPackaged: true,
  appUpdateConfigPath: "/nowhere/app-update.yml",
  userDataPath: "/nowhere",
  baseCachePath: "/nowhere",
  whenReady: async () => {},
  relaunch: () => {},
  quit: () => {},
  onQuit: () => {},
};

const made: string[] = [];
const savedAppImage = process.env.APPIMAGE;

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  if (savedAppImage === undefined) delete process.env.APPIMAGE;
  else process.env.APPIMAGE = savedAppImage;
});

/** A running AppImage named `name` and a downloaded update, which is a script that exits at once. */
function setup(name: string) {
  const folder = mkdtempSync(join(tmpdir(), "tost-appimage-"));
  const cache = mkdtempSync(join(tmpdir(), "tost-appimage-cache-"));
  made.push(folder, cache);
  const running = join(folder, name);
  writeFileSync(running, "the version that runs");
  process.env.APPIMAGE = running;
  const downloaded = join(cache, "Tost-Work-0.2.0-alpha-x86_64.AppImage");
  writeFileSync(downloaded, "#!/bin/sh\nexit 0\n");
  // electron-updater makes the download runnable as it finishes.
  chmodSync(downloaded, 0o755);
  const installer = new AppImageInstaller(undefined, app);
  installer.logger = null;
  // electron-updater keeps the download's path from the download, which these tests skip.
  Object.defineProperty(installer, "installerPath", { get: () => downloaded });
  const renamed: string[] = [];
  installer.on("appimage-filename-updated", (path: string) => renamed.push(path));
  // doInstall is what quitAndInstall runs, without quitting the test.
  const install = () =>
    (installer as unknown as { doInstall(o: object): boolean }).doInstall({
      isSilent: true,
      isForceRunAfter: false,
      isAdminRightsRequired: false,
    });
  return { folder, running, downloaded, install, renamed };
}

// AppImages are Linux only, and the stand-in AppImage is a shell script.
describe.runIf(process.platform !== "win32")("installing an AppImage update", () => {
  it("keeps the running AppImage when the new one can't be moved into place", () => {
    const { folder, running, downloaded, install } = setup("Tost Work.AppImage");
    // The download is gone, as when it sits on a drive that went away: the move fails.
    rmSync(downloaded);
    expect(install).toThrow();
    expect(readFileSync(running, "utf8")).toBe("the version that runs");
    expect(readdirSync(folder)).toEqual(["Tost Work.AppImage"]);
  });

  it("keeps the running AppImage when the rename into place fails", () => {
    const { folder, running, install } = setup("Tost-Work-0.1.0-alpha-x86_64.AppImage");
    // A folder with the new file's name, which a file can't replace.
    mkdirSync(join(folder, "Tost-Work-0.2.0-alpha-x86_64.AppImage", "inside"), { recursive: true });
    expect(install).toThrow();
    expect(readFileSync(running, "utf8")).toBe("the version that runs");
    expect(readdirSync(folder).sort()).toEqual([
      "Tost-Work-0.1.0-alpha-x86_64.AppImage",
      "Tost-Work-0.2.0-alpha-x86_64.AppImage",
    ]);
  });

  it("replaces an AppImage the user renamed in place, ready to run", () => {
    const { folder, running, downloaded, install, renamed } = setup("Tost Work.AppImage");
    expect(install()).toBe(true);
    expect(readFileSync(running, "utf8")).toBe("#!/bin/sh\nexit 0\n");
    expect(statSync(running).mode & 0o777).toBe(0o755);
    expect(readdirSync(folder)).toEqual(["Tost Work.AppImage"]);
    expect(existsSync(downloaded)).toBe(false);
    expect(renamed).toEqual([]);
  });

  it("puts a versioned AppImage under the new version's name and removes the old one", () => {
    const { folder, running, install, renamed } = setup("Tost-Work-0.1.0-alpha-x86_64.AppImage");
    expect(install()).toBe(true);
    const updated = join(folder, "Tost-Work-0.2.0-alpha-x86_64.AppImage");
    expect(readdirSync(folder)).toEqual(["Tost-Work-0.2.0-alpha-x86_64.AppImage"]);
    expect(existsSync(running)).toBe(false);
    expect(renamed).toEqual([updated]);
  });
});
