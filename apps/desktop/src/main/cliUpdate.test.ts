import type { UpdateResult } from "cli-funnel";
import { describe, expect, it, vi } from "vitest";
import type { AgentProvider } from "../shared/model";
import { CliUpdates, type UpdateSource } from "./cliUpdate";

/** A stand-in for cli-funnel: never the real CLIs, whose update this must not run. */
function source(
  versions: (string | undefined | null)[],
  update: () => Promise<UpdateResult> = async () => ({ changed: false, output: "" }),
) {
  // Each detect reads the next version; null means the program isn't installed.
  const seen = [...versions];
  const detect = vi.fn(async (_provider: AgentProvider) => {
    const version = seen.length > 1 ? seen.shift() : seen[0];
    return version === null ? { installed: false } : { installed: true, version };
  });
  const run = vi.fn(async (_provider: AgentProvider) => update());
  const src: UpdateSource = { detect, update: run };
  return { src, detect, run };
}

describe("the Update button of an AI", () => {
  it("says the versions before and after, as the CLI's updater read them", async () => {
    const { src, run } = source(["2.1.321"], async () => ({
      from: "2.1.321",
      to: "2.1.325",
      changed: true,
      output: "Updated",
    }));
    const updates = new CliUpdates(src, () => false);
    await expect(updates.update("claude")).resolves.toEqual({ ok: true, from: "2.1.321", to: "2.1.325" });
    expect(run).toHaveBeenCalledWith("claude");
  });

  it("gives the same version twice when it was already the latest", async () => {
    const { src } = source(["0.166.0"], async () => ({ from: "0.166.0", to: "0.166.0", changed: false, output: "" }));
    await expect(new CliUpdates(src, () => false).update("codex")).resolves.toEqual({
      ok: true,
      from: "0.166.0",
      to: "0.166.0",
    });
  });

  it("reads the versions itself when the updater couldn't", async () => {
    const { src, detect } = source(["2.1.321", "2.1.325"], async () => ({ changed: true, output: "" }));
    await expect(new CliUpdates(src, () => false).update("claude")).resolves.toEqual({
      ok: true,
      from: "2.1.321",
      to: "2.1.325",
    });
    expect(detect).toHaveBeenCalledTimes(2);
  });

  it("leaves out a version nobody could read", async () => {
    const { src } = source([undefined], async () => ({ changed: false, output: "" }));
    await expect(new CliUpdates(src, () => false).update("claude")).resolves.toEqual({ ok: true });
  });

  it("doesn't touch a program a task is using", async () => {
    const { src, run, detect } = source(["2.1.321"]);
    const updates = new CliUpdates(src, (provider) => provider === "claude");
    await expect(updates.update("claude")).resolves.toEqual({ ok: false, reason: "busy" });
    expect(run).not.toHaveBeenCalled();
    expect(detect).not.toHaveBeenCalled();
    // The other AI's program is free.
    await expect(updates.update("codex")).resolves.toMatchObject({ ok: true });
  });

  it("doesn't run the updater of a program that isn't installed", async () => {
    const { src, run } = source([null]);
    await expect(new CliUpdates(src, () => false).update("codex")).resolves.toEqual({ ok: false, reason: "missing" });
    expect(run).not.toHaveBeenCalled();
  });

  it("says when the program went missing during the update", async () => {
    const { src } = source(["0.166.0", null], async () => ({ changed: false, output: "codex is not installed." }));
    await expect(new CliUpdates(src, () => false).update("codex")).resolves.toEqual({ ok: false, reason: "missing" });
  });

  it("names a failure's likely cause and the version the program stays on", async () => {
    const offline = source(["2.1.321"], async () => {
      throw new Error("Failed to fetch version: getaddrinfo ENOTFOUND, could not resolve host storage.googleapis.com");
    });
    await expect(new CliUpdates(offline.src, () => false).update("claude")).resolves.toMatchObject({
      ok: false,
      reason: "offline",
      version: "2.1.321",
    });
    const full = source(["0.166.0"], async () => {
      throw new Error("write /home/u/.local/bin/codex: no space left on device");
    });
    await expect(new CliUpdates(full.src, () => false).update("codex")).resolves.toMatchObject({
      ok: false,
      reason: "space",
    });
    const other = source([undefined], async () => {
      throw new Error("Installed through Homebrew: run brew upgrade instead");
    });
    await expect(new CliUpdates(other.src, () => false).update("codex")).resolves.toEqual({
      ok: false,
      reason: "failed",
      detail: "Installed through Homebrew: run brew upgrade instead",
    });
  });

  it("says the version installed after a failed update, and none when the program is gone", async () => {
    // Claude Code on Windows moves claude.exe aside before it puts the new one in place, and a failure can leave neither.
    const gone = source(["2.1.321", null], async () => {
      throw new Error("EPERM: operation not permitted, rename claude.exe.old");
    });
    const result = await new CliUpdates(gone.src, () => false).update("claude");
    expect(result).toMatchObject({ ok: false, reason: "failed" });
    expect(result).not.toHaveProperty("version");
    const moved = source(["0.166.0", "0.167.0"], async () => {
      throw new Error("could not clean up the old binary");
    });
    await expect(new CliUpdates(moved.src, () => false).update("codex")).resolves.toMatchObject({
      ok: false,
      version: "0.167.0",
    });
  });

  it("runs one update at a time per program and says when one is running", async () => {
    let finish = (_r: UpdateResult) => {};
    const { src, run } = source(
      ["2.1.321"],
      () =>
        new Promise<UpdateResult>((resolve) => {
          finish = resolve;
        }),
    );
    const updates = new CliUpdates(src, () => false);
    const first = updates.update("claude");
    const second = updates.update("claude");
    expect(updates.updating("claude")).toBe(true);
    expect(updates.updating("codex")).toBe(false);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    finish({ from: "2.1.321", to: "2.1.325", changed: true, output: "" });
    await expect(first).resolves.toEqual({ ok: true, from: "2.1.321", to: "2.1.325" });
    await expect(second).resolves.toEqual({ ok: true, from: "2.1.321", to: "2.1.325" });
    expect(run).toHaveBeenCalledTimes(1);
    expect(updates.updating("claude")).toBe(false);
  });
});
