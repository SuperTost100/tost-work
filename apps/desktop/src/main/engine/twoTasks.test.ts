/** @vitest-environment node */
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ApprovalRequest } from "cli-funnel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Decision, Task } from "../../shared/model";
import { fileGuard } from "../guard";
import { Store } from "../store/store";
import { AgentEngine, type AgentFunnel } from "./agent";
import { TaskRunner } from "./runner";
import { Snapshots } from "./snapshots";

// Every copy, look and restore starts the real helper process, which takes its time on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

/** What the agent of one task does: `run` is a command, which the policy may put on a card before `effect` happens. */
type Run = (command: string, effect?: () => Promise<unknown>) => Promise<void>;

let home: string;
let work: string;
let store: Store;
let runner: TaskRunner;
/** What each task's agent does, by the task's id, which its tool server's token carries. */
let agents: Map<string, (run: Run) => Promise<unknown>>;
/** The user's answer to every card. */
let answer: Decision;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), "tw-two-")));
  work = join(home, "work");
  const kept = join(home, "data", "kept");
  for (const dir of [work, kept, join(home, "bin")]) await mkdir(dir, { recursive: true });
  store = new Store(":memory:");
  agents = new Map();
  answer = "allow";
  const funnel = {
    models: async () => [{ id: "m", efforts: [{ id: "medium" }], defaultEffort: "medium" }],
    stream: (input: {
      mcpServers: { tost_work: { headers: { Authorization: string } } };
      onApproval: (request: ApprovalRequest) => Promise<unknown>;
    }) => {
      const id = input.mcpServers.tost_work.headers.Authorization.replace("Bearer ", "");
      const events: unknown[] = [];
      let calls = 0;
      let ended = false;
      let wake = () => {};
      const emit = (event: unknown) => {
        events.push(event);
        wake();
      };
      const run: Run = async (command, effect) => {
        const call = { id: `call-${++calls}`, name: "Bash", input: { command } };
        emit({ type: "tool.start", ...call });
        const said = await input.onApproval({ id: call.id, tool: call.name, input: call.input } as ApprovalRequest);
        if (said === "allow") await effect?.();
        emit({ type: "tool.end", id: call.id, output: "" });
      };
      const result = (agents.get(id) ?? (async () => {}))(run)
        .then(() => ({ text: "", toolCalls: [], deniedActions: [], finishReason: "stop" }))
        .finally(() => {
          ended = true;
          wake();
        });
      async function* iterate() {
        while (true) {
          while (events.length) yield events.shift();
          if (ended) return;
          await new Promise<void>((resolve) => (wake = resolve));
        }
      }
      return Object.assign(iterate(), { result });
    },
  } as unknown as AgentFunnel;
  const trash = (path: string) => rename(path, join(home, "bin", `${Date.now()}-${Math.random()}`));
  const guard = fileGuard(kept, trash);
  const engine = new AgentEngine(funnel, () => "en", {
    codexHook: async () => {},
    claudeFolder: async () => {},
    copies: guard,
  });
  engine.attachTools({ open: (token) => ({ url: "http://127.0.0.1:1/mcp", token }), close: () => {} });
  const snapshots = new Snapshots({ kept, data: join(home, "data"), slack: 20, trash, log: () => {} });
  runner = new TaskRunner(
    store,
    engine,
    (task) => {
      if (task.approval) setTimeout(() => void runner.decide(task.id, answer), 0);
    },
    undefined,
    guard,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    snapshots,
  );
});
afterEach(() => rm(home, { recursive: true, force: true }));

const newTask = () => {
  const at = new Date().toISOString();
  store.saveProject({ id: "p", name: "Project", folder: work, instructions: "", createdAt: at } as never);
  return runner.create({ projectId: "p", brief: "Change the flyer", workdir: work, provider: "claude" });
};
const saved = (task: Task) => store.getTask(task.id) as Task;
const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("two tasks in one folder", () => {
  /**
   * One task looks at the flyer with code the policy can't read, then goes on with something else. Meanwhile the other
   * replaces it, once the user allows it. `during` keeps the first one's command running while that happens.
   */
  async function replacedMeanwhile(look: string, during: boolean) {
    const flyer = join(work, "flyer.txt");
    await writeFile(flyer, "old flyer");
    const [reader, writer] = [newTask(), newTask()];
    const [looked, replaced] = [gate(), gate()];
    agents.set(reader.id, async (run) => {
      await run(look, async () => {
        if (!during) return;
        looked.open();
        await replaced.opened;
      });
      looked.open();
      await replaced.opened;
      await pause(60);
      await run("python3 make.py", () => writeFile(join(work, "notes.txt"), "notes"));
    });
    agents.set(writer.id, async (run) => {
      await looked.opened;
      await pause(60);
      await run("printf 'new flyer' > flyer.txt", () => writeFile(flyer, "new flyer"));
      replaced.open();
    });
    await Promise.all([runner.start(reader.id), runner.start(writer.id)]);
    return { flyer, reader, writer };
  }

  for (const [what, look, during] of [
    ["had named it in a command that ended", `python3 -c "print(open('flyer.txt').read())"`, false],
    ["still ran a command that named it", `python3 -c "print(open('flyer.txt').read())"`, true],
    ["had never named it", "python3 read_all.py", false],
  ] as const)
    it(`leaves a file the other task replaced to that task, when this one ${what}`, async () => {
      const { flyer, reader, writer } = await replacedMeanwhile(look, during);
      expect(saved(reader).files.map((f) => f.path)).not.toContain(flyer);
      expect(saved(reader).kept ?? []).toEqual([]);
      expect(saved(writer).files).toEqual([{ path: flyer, kind: "update", role: "made" }]);
      const plan = await runner.folderPlan(reader.id);
      expect(plan.back).toEqual([]);
      await runner.restoreFolder(reader.id);
      expect(await readFile(flyer, "utf8")).toBe("new flyer");
      expect((await runner.folderPlan(writer.id)).back.map((b) => b.path)).toEqual([flyer]);
      await runner.restoreFolder(writer.id);
      expect(await readFile(flyer, "utf8")).toBe("old flyer");
    });

  for (const how of ["stopped", "failed"] as const)
    it(`lists only what its own commands made when it ${how}, and doesn't take the other's file as its own`, async () => {
      const [mine, other] = [newTask(), newTask()];
      const [made, theirs] = [gate(), gate()];
      const path = (name: string) => join(work, name);
      agents.set(mine.id, async (run) => {
        await run("python3 table.py", () => writeFile(path("table.csv"), "a;b"));
        // Past the two seconds around a command in which a change can still be its work. Then the user saves a file.
        await pause(2_500);
        await writeFile(path("letter.txt"), "the user's");
        made.open();
        await theirs.opened;
        if (how === "stopped") runner.stop(mine.id);
        throw new Error("It ended");
      });
      agents.set(other.id, async (run) => {
        await made.opened;
        await run("python3 chart.py", () => writeFile(path("chart.svg"), "<svg/>"));
        theirs.open();
      });
      await Promise.all([runner.start(mine.id), runner.start(other.id)]);
      expect(saved(mine).status).toBe(how);
      expect(saved(mine).files).toEqual([{ path: path("table.csv"), kind: "add", role: "made" }]);
      expect(saved(mine).own ?? []).not.toContain(path("chart.svg"));
      expect(saved(other).own).toContain(path("chart.svg"));
    });

  it("asks again before this task changes a file it had named and the other replaced", async () => {
    const flyer = join(work, "flyer.txt");
    await writeFile(flyer, "old flyer");
    const [first, second] = [newTask(), newTask()];
    const [looked, replaced] = [gate(), gate()];
    agents.set(first.id, async (run) => {
      await run(`python3 -c "print(open('flyer.txt').read())"`);
      looked.open();
      await replaced.opened;
      await run("printf 'third flyer' > flyer.txt", () => writeFile(flyer, "third flyer"));
    });
    agents.set(second.id, async (run) => {
      await looked.opened;
      await run("printf 'new flyer' > flyer.txt", () => writeFile(flyer, "new flyer"));
      replaced.open();
    });
    await Promise.all([runner.start(first.id), runner.start(second.id)]);
    expect(saved(first).kept).toHaveLength(1);
    // Its earlier version is what the other task had left, not what it had looked at before.
    await runner.restore(first.id, flyer);
    expect(await readFile(flyer, "utf8")).toBe("new flyer");
  });
});
