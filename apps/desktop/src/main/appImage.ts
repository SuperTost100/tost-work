import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, renameSync, rmSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { AppImageUpdater } from "electron-updater";

/**
 * electron-updater's AppImage updater with an install that can't lose the running AppImage. Its own install (in
 * 6.8.12) deletes the old file first and then moves the new one in, so a move that fails, onto another drive or a
 * full disk, leaves the user with no app, and the next try fails because the file is gone. This install copies the
 * new file into the old one's folder and renames it over the old one, which is a single step on one drive: until that
 * step the old file stays as it was. The rest follows electron-updater's own install.
 */
export class AppImageInstaller extends AppImageUpdater {
  protected override doInstall(options: { isForceRunAfter: boolean }): boolean {
    const running = process.env.APPIMAGE;
    if (!running || !isAbsolute(running) || running.includes("\0"))
      throw new Error(`APPIMAGE isn't the AppImage's absolute path: "${running}"`);
    const downloaded = this.installerPath;
    if (!downloaded) throw new Error("No downloaded update to install");
    // As electron-updater does: an AppImage the user renamed without a version keeps its name, while a versioned
    // name changes to the new version's.
    const name = basename(running);
    const destination =
      basename(downloaded) === name || !/\d+\.\d+\.\d+/.test(name)
        ? running
        : join(dirname(running), basename(downloaded));
    const staged = join(dirname(running), `.${basename(destination)}.update`);
    try {
      copyFileSync(downloaded, staged);
      chmodSync(staged, 0o755);
      renameSync(staged, destination);
    } catch (err) {
      rmSync(staged, { force: true });
      throw err;
    }
    // electron-updater's move left no download behind, so neither does the copy.
    rmSync(downloaded, { force: true });
    if (destination !== running) {
      rmSync(running, { force: true });
      this.emit("appimage-filename-updated", destination);
    }
    const env = { ...process.env, APPIMAGE_SILENT_INSTALL: "true" };
    if (options.isForceRunAfter)
      this.spawnLog(destination, [], env).catch((err: unknown) =>
        this._logger.error(`The new AppImage didn't open: ${String(err)}`),
      );
    else execFileSync(destination, [], { env: { ...env, APPIMAGE_EXIT_AFTER_INSTALL: "true" } });
    return true;
  }
}
