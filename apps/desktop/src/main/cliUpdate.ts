import type { Installation, UpdateResult } from "cli-funnel";
import type { CliUpdateResult } from "../shared/install";
import type { AgentProvider } from "../shared/model";
import type { AppLog } from "./engine/runner";
import { installFailure } from "./installer";

/** The parts of cli-funnel the Update button uses, so tests can stand in for the real CLIs. */
export interface UpdateSource {
  /** cli-funnel's `funnel.update`: the CLI's own `update` command on the binary every run uses. */
  update(provider: AgentProvider): Promise<UpdateResult>;
  detect(provider: AgentProvider): Promise<Pick<Installation, "installed" | "version">>;
}

/**
 * The Update button of each AI: runs its program's own updater through cli-funnel, one update at a time per program,
 * and never while a task is using that program, because replacing a program while it runs can break the task.
 */
export class CliUpdates {
  private running = new Map<AgentProvider, Promise<CliUpdateResult>>();

  constructor(
    private source: UpdateSource,
    /** Whether a task is using the program right now. */
    private inUse: (provider: AgentProvider) => boolean,
    private log: AppLog = () => {},
  ) {}

  /** Whether the program is being updated now, so a task on it waits for the update to end. */
  updating(provider: AgentProvider): boolean {
    return this.running.has(provider);
  }

  /** Resolves with how the update went and never rejects. A second click while it runs gets the same update. */
  update(provider: AgentProvider): Promise<CliUpdateResult> {
    const already = this.running.get(provider);
    if (already) return already;
    if (this.inUse(provider)) return Promise.resolve({ ok: false, reason: "busy" });
    const done = this.run(provider).finally(() => this.running.delete(provider));
    this.running.set(provider, done);
    return done;
  }

  private async run(provider: AgentProvider): Promise<CliUpdateResult> {
    const before = await this.version(provider);
    if (before === "missing") return { ok: false, reason: "missing" };
    let result: UpdateResult;
    try {
      result = await this.source.update(provider);
    } catch (err) {
      const failure = installFailure(err instanceof Error ? err.message : String(err));
      this.log("warn", `Updating ${provider} failed`, { reason: failure.reason, detail: failure.detail });
      // Read again rather than reuse `before`: an updater that failed partway may have replaced the program or removed
      // it, as Claude Code on Windows can when it moves claude.exe aside and can't put either one back.
      const now = await this.version(provider);
      return { ...failure, ...(now && now !== "missing" ? { version: now } : {}) };
    }
    // cli-funnel reads `--version` before and after; when it couldn't, the versions come from detect instead.
    const after = result.to ?? (await this.version(provider));
    if (after === "missing") return { ok: false, reason: "missing" };
    const from = result.from ?? before;
    this.log("info", `Updated ${provider}`, { from, to: after });
    return { ok: true, ...(from ? { from } : {}), ...(after ? { to: after } : {}) };
  }

  /** The installed version, undefined when it can't be read, or "missing" when the program isn't installed. */
  private async version(provider: AgentProvider): Promise<string | undefined | "missing"> {
    const found = await this.source.detect(provider).catch(() => null);
    if (!found) return undefined;
    return found.installed ? found.version : "missing";
  }
}
