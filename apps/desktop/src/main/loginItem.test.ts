/** @vitest-environment node */
import { access, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { AT_LOGIN, managesLoginItem, setOpenAtLogin } from "./loginItem";

describe("setOpenAtLogin", () => {
  it("uses the system's login items on Mac and Windows", async () => {
    const calls: unknown[] = [];
    const deps = {
      platform: "darwin" as const,
      setLoginItemSettings: (s: unknown) => calls.push(s),
      autostartDir: "/x",
      exec: "/x",
    };
    await setOpenAtLogin(true, deps);
    await setOpenAtLogin(false, deps);
    expect(calls).toEqual([
      { openAtLogin: true, args: [AT_LOGIN] },
      { openAtLogin: false, args: [AT_LOGIN] },
    ]);
  });

  it("writes and removes an autostart entry on Linux, quoting the path", async () => {
    const dir = join(await mkdtemp(join(tmpdir(), "tw-login-")), "autostart");
    const deps = {
      platform: "linux" as const,
      setLoginItemSettings: () => {
        throw new Error("not on Linux");
      },
      autostartDir: dir,
      exec: '/home/giulia/Apps/Tost Work "beta".AppImage',
    };
    await setOpenAtLogin(true, deps);
    const entry = await readFile(join(dir, "tost-work.desktop"), "utf8");
    expect(entry).toContain('Exec="/home/giulia/Apps/Tost Work \\"beta\\".AppImage" --at-login');
    // The desktop skips the entry once the program is gone, as when the .deb was removed. TryExec is a plain string,
    // so the spaces stay as they are and only a backslash is escaped.
    expect(entry).toContain('\nTryExec=/home/giulia/Apps/Tost Work "beta".AppImage\n');
    await setOpenAtLogin(false, deps);
    await expect(access(join(dir, "tost-work.desktop"))).rejects.toThrow();
  });

  it("writes a backslash in the program's path as the desktop entry format asks", async () => {
    const dir = join(await mkdtemp(join(tmpdir(), "tw-login-")), "autostart");
    const deps = {
      platform: "linux" as const,
      setLoginItemSettings: () => {},
      autostartDir: dir,
      exec: "/opt/a\\b/tost-work",
    };
    await setOpenAtLogin(true, deps);
    expect(await readFile(join(dir, "tost-work.desktop"), "utf8")).toContain("\nTryExec=/opt/a\\\\b/tost-work\n");
  });
});

describe("managesLoginItem", () => {
  it("is true only for the default profile, since the entry is one per user account", () => {
    const appData = join("/home", "giulia", ".config");
    expect(managesLoginItem(join(appData, "Tost Work"), appData, "Tost Work")).toBe(true);
    expect(managesLoginItem(`${join(appData, "Tost Work")}${sep}`, appData, "Tost Work")).toBe(true);
    // A test or second profile started with --user-data-dir.
    expect(managesLoginItem(join("/home", "giulia", "test-profile"), appData, "Tost Work")).toBe(false);
    expect(managesLoginItem(join(appData, "Tost Work 2"), appData, "Tost Work")).toBe(false);
  });
});
