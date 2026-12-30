/** @vitest-environment node */
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ApprovalRequest, FunnelEvent, RunRequest } from "cli-funnel";
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import type { Decision, EngineEvent, Level, Project, Skill, Task } from "../../shared/model";
import { applyEvent } from "../../shared/reduce";
import { applyResearch, newResearch, planFrom, type Research, startedResearch } from "../../shared/research";
import type { SandboxReadiness } from "../../shared/sandbox";
import { SkillFolder } from "../skills";
import { CliTooOld, SandboxNotReady, UserError } from "../userError";
import {
  AgentEngine,
  type AgentFunnel,
  asCodexRequest,
  claudeResetAt,
  codexResetAt,
  deletesFiles,
  isLimitError,
  isNetworkError,
  isSignInError,
  outside,
} from "./agent";
import type { RunContext } from "./engine";
import { stampOf } from "./listing";

/** A hook check that passes, for engines whose Codex runs aren't about the hook. */
const PASSES = { codexHook: async () => {} };

let calls = 0;
/** Codex's PreToolUse hook input for one step, as Codex sends it before the step runs. */
const step = (tool: string, toolInput: unknown, cwd = "/w", id = `call_${++calls}`) => ({
  session_id: "s1",
  turn_id: "u1",
  cwd,
  hook_event_name: "PreToolUse",
  model: "gpt-6-sol",
  permission_mode: "bypassPermissions",
  tool_name: tool,
  tool_input: toolInput,
  tool_use_id: id,
});
/** An apply_patch patch with these lines. */
const patch = (...lines: string[]) => ["*** Begin Patch", ...lines, "*** End Patch"].join("\n");

type Emit = (event: FunnelEvent) => void;
type Script = (input: RunRequest, emit: Emit) => Promise<{ text: string; finishReason?: string }>;

/** A stand-in for cli-funnel: the script emits events and calls the run's callbacks, like Codex would. */
function fakeFunnel(script: Script) {
  const inputs: RunRequest[] = [];
  const funnel = {
    models: async () => [{ id: "gpt-6-sol", efforts: [{ id: "low" }, { id: "medium" }], defaultEffort: "medium" }],
    stream: (input: RunRequest) => {
      inputs.push(input);
      const events: FunnelEvent[] = [];
      let wake: (() => void) | null = null;
      let ended = false;
      const result = script(input, (e) => {
        events.push(e);
        wake?.();
      }).then((r) => ({ toolCalls: [], deniedActions: [], finishReason: "stop", ...r }));
      // Settles either way: a script that throws fails the run through `result`, not as a stray rejection here.
      const end = () => {
        ended = true;
        wake?.();
      };
      result.then(end, end);
      return {
        result,
        async *[Symbol.asyncIterator]() {
          while (true) {
            const e = events.shift();
            if (e) yield e;
            else if (ended) return;
            else await new Promise<void>((r) => (wake = r));
          }
        },
      };
    },
  } as unknown as AgentFunnel;
  return { funnel, inputs };
}

const task = (over: Partial<Task> = {}): Task =>
  ({
    id: "t1",
    projectId: "p1",
    title: "Proposal",
    brief: "Write the proposal",
    attachments: [],
    workdir: "/w",
    model: "gpt-6-sol",
    effort: "medium",
    status: "running",
    steps: [],
    files: [],
    messages: [],
    question: null,
    approval: null,
    review: null,
    error: null,
    createdAt: "",
    updatedAt: "",
    ...over,
  }) as Task;

function setup(script: Script) {
  const { funnel, inputs } = fakeFunnel(script);
  const engine = new AgentEngine(funnel, () => "it", PASSES);
  const closed: string[] = [];
  engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: (t) => closed.push(t) });
  const controller = new AbortController();
  const seen: EngineEvent[] = [];
  const run = (t = task(), followUp: string | null = null, workdir = "/w") =>
    (async () => {
      for await (const e of engine.run({
        task: t,
        project: null,
        workdir,
        followUp,
        signal: controller.signal,
      })) {
        seen.push(e);
        // Answer what the engine asks, as the user would.
        if (e.type === "question") engine.answer(t.id, e.question.id, e.question.options[0] ?? "my own words");
        if (e.type === "approval") engine.decide(t.id, e.approval.id, decisions.shift() ?? "refuse");
      }
    })();
  const decisions: Decision[] = [];
  return { engine, inputs, seen, run, closed, controller, decisions };
}

/** An engine whose runs nobody answers: the test decides by hand, after the run has ended. */
function bare(script: Script) {
  const { funnel } = fakeFunnel(script);
  const engine = new AgentEngine(funnel, () => "it", PASSES);
  engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
  const drain = async (followUp: string | null, onEvent?: (e: EngineEvent) => void) => {
    const seen: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({ task: task(), project: null, workdir: "/w", followUp, signal })) {
      seen.push(e);
      onEvent?.(e);
    }
    return seen;
  };
  return { engine, drain };
}

/** Codex's hook before a patch that changes `path`. */
const update = (path: string) => step("apply_patch", { command: patch(`*** Update File: ${path}`, "@@", "-a", "+b") });

it("says when commands run, whoever runs them, and where a moved file came from", async () => {
  const { engine, run, seen } = setup(async (_input, emit) => {
    // Codex asks the hook before each command, or the task stops.
    await engine.gate("t1", step("Bash", { command: "ls" }, "/w", "c1"));
    emit({ type: "tool.start", id: "c1", name: "command", input: { command: "ls" } });
    await engine.gate("t1", step("Bash", { command: "ls" }, "/w", "s1"));
    emit({ type: "tool.start", id: "s1", parentId: "a1", name: "command", input: { command: "ls" } });
    emit({ type: "tool.start", id: "w1", name: "WebSearch", input: {} });
    emit({ type: "tool.end", id: "w1" });
    emit({ type: "tool.end", id: "s1", parentId: "a1", error: "exit 1" });
    emit({ type: "tool.end", id: "c1" });
    emit({
      type: "file.change",
      id: "f1",
      status: "done",
      path: "/w/old.txt",
      movedTo: "/w/new.txt",
      kind: "update",
    });
    return { text: "Done." };
  });
  const before = Date.now();
  await run();
  const commands = seen.filter((e) => e.type === "command");
  expect(commands.map((e) => e.on)).toEqual([true, true, false, false]);
  expect(commands.every((e) => e.at >= before && e.at <= Date.now())).toBe(true);
  expect(seen).toContainEqual({
    type: "file",
    change: { path: "/w/new.txt", kind: "update", role: "made" },
    from: "/w/old.txt",
  });
});

describe("AgentEngine", () => {
  it("runs Codex at full in its sandbox, with the instructions, the tool server and the hook's address, and maps its events", async () => {
    const { inputs, seen, run, closed } = setup(async (_input, emit) => {
      emit({ type: "session", sessionId: "s1" });
      emit({ type: "plan", steps: [{ text: "Draft", status: "in_progress" }] });
      emit({ type: "file.change", id: "c1", path: "/w/Proposta.docx", kind: "add", status: "done" });
      emit({ type: "file.change", id: "c2", path: "/w/no.docx", kind: "add", status: "declined" });
      return { text: "Done." };
    });
    await run();
    const input = inputs[0];
    expect(input?.selection).toMatchObject({ provider: "codex", access: "full", cwd: "/w", model: "gpt-6-sol" });
    // Shell commands run in the CLI's sandbox, so they can't write outside the folder. At full Codex asks no
    // approvals, and every command stays in the sandbox.
    expect(input?.sandbox).toBe(true);
    // Its steps reach the policy through its hook instead, which finds Tost Work at the run's address with its token.
    expect(input?.onApproval).toBeUndefined();
    expect(input?.env).toEqual({ TOST_WORK_HOOK_URL: "http://127.0.0.1:1/hook", TOST_WORK_HOOK_TOKEN: "tok" });
    expect(input?.system).toContain("use Italian.");
    expect(input?.mcpServers?.tost_work).toMatchObject({ type: "http", autoApprove: true });
    // Codex searches the web without asking before each site.
    // It also passes on what its subagents write and do.
    expect(input?.providerOptions).toEqual({
      codex: { webSearch: "cached", forwardSubagentText: true, forwardSubagentTools: true },
    });
    // What the CLI prints goes to the log only while debug is on.
    expect(input?.verbose).toBe(false);
    // Codex's own question tool would hold the turn open, which Codex gives up on after about 30 seconds.
    expect(input?.onQuestion).toBeUndefined();
    expect(seen).toEqual([
      { type: "session", sessionId: "s1" },
      { type: "plan", steps: [{ text: "Draft", status: "in_progress" }] },
      { type: "file", change: { path: "/w/Proposta.docx", kind: "add", role: "made" } },
      { type: "message", text: "Done." },
      { type: "done" },
    ]);
    expect(closed).toEqual(["tok"]);
  });

  it("keeps the words the agent wrote between steps as notes in the activity, and only its last words as the answer", async () => {
    const { seen, run } = setup(async (_input, emit) => {
      emit({ type: "text.delta", text: "Leggo le note " });
      emit({ type: "text.delta", text: "della chiamata." });
      emit({ type: "tool.start", id: "t1", name: "Read", input: { file_path: "/w/note.txt" } });
      // A tool call with nothing written before it adds no note.
      emit({ type: "tool.start", id: "t2", name: "Read", input: { file_path: "/w/prezzi.xlsx" } });
      emit({ type: "text.delta", text: "Il preventivo è pronto." });
      return { text: "Il preventivo è pronto." };
    });
    await run();
    expect(seen).toEqual([
      { type: "text", text: "Leggo le note " },
      { type: "text", text: "della chiamata." },
      { type: "activity", kind: "note", target: "Leggo le note della chiamata." },
      { type: "activity", kind: "read", target: "note.txt", id: "t1" },
      { type: "activity", kind: "read", target: "prezzi.xlsx", id: "t2" },
      { type: "text", text: "Il preventivo è pronto." },
      { type: "message", text: "Il preventivo è pronto." },
      { type: "done" },
    ]);
  });

  it("continues the same conversation on a follow-up", async () => {
    const { inputs, run } = setup(async () => ({ text: "ok" }));
    await run(task({ sessionId: "s1" }), "Make it shorter");
    expect(inputs[0]).toMatchObject({ prompt: "Make it shorter", sessionId: "s1" });
  });

  it("sends the line breaks and blank lines of a brief and of a follow-up as the user wrote them", async () => {
    const lines = "Dear Anna,\n\nPlease sum up:\n- the offer\n- the price";
    const { inputs, run } = setup(async () => ({ text: "ok" }));
    await run(task({ brief: lines }));
    await run(task({ sessionId: "s1" }), "Shorter,\n\nand in Italian");
    expect(inputs.map((i) => i.prompt)).toEqual([lines, "Shorter,\n\nand in Italian"]);
  });

  it("sends the task box's Markdown, bold and lists included, the same to Codex and to Claude Code", async () => {
    const brief = "Prepara l'offerta **con i prezzi nuovi**.\nRicordati di:\n\n- usare il *modello*\n- le date";
    const reply = "Aggiungi:\n\n1. la **validità**\n2. il referente";
    const { inputs, run } = setup(async () => ({ text: "ok" }));
    for (const provider of ["codex", "claude"] as const) {
      const model = provider === "codex" ? "gpt-6-sol" : "claude-sonnet-5-5";
      await run(task({ provider, model, brief }));
      await run(task({ provider, model, brief, sessionId: "s1" }), reply);
    }
    expect(inputs.map((i) => [i.selection?.provider, i.prompt])).toEqual([
      ["codex", brief],
      ["codex", reply],
      ["claude", brief],
      ["claude", reply],
    ]);
  });

  it("puts ask_user's question on the task and tells the agent to end its turn", async () => {
    const holder: { engine?: AgentEngine } = {};
    let reply = "";
    const { engine, seen, run } = setup(async () => {
      reply = (await holder.engine?.ask("t1", [{ text: "Who pays?", options: ["Us", "Them"] }])) ?? "";
      return { text: "" };
    });
    holder.engine = engine;
    await run();
    expect(seen[0]).toMatchObject({ type: "question", question: { text: "Who pays?", options: ["Us", "Them"] } });
    expect(reply).toMatch(/End your turn/);
    // No run waits for the answer: the runner sends it as the next message.
    expect(engine.answer("t1", "any", "Us")).toBe(false);
  });

  it("lets the next run replace a file the user allowed after the turn that asked had ended", async () => {
    const decisions: unknown[] = [];
    const { engine, drain } = bare(async (input) => {
      if (input.prompt === "Write the proposal") await engine.approve("t1", "overwrite", ["/w/theirs.xlsx"]);
      else decisions.push(await engine.gate("t1", update("/w/theirs.xlsx")));
      return { text: "" };
    });
    const seen = await drain(null);
    const approval = seen.find((e) => e.type === "approval");
    expect(approval).toMatchObject({ approval: { action: "overwrite", paths: ["/w/theirs.xlsx"] } });
    // The run is over, so the decision goes to the next one, which may make the change without asking again.
    expect(engine.decide("t1", approval?.type === "approval" ? approval.approval.id : "", "allow")).toBe(false);
    const next = await drain("go ahead");
    expect(decisions).toEqual([{ decision: "allow" }]);
    expect(next.some((e) => e.type === "approval")).toBe(false);
  });

  it("keeps the card when a held file change ends with the turn, and asks again after a refusal", async () => {
    const decisions: unknown[] = [];
    // Each turn ends once its card is out, however long the engine takes to ask.
    let asked = () => {};
    const whenAsked = (e: EngineEvent) => {
      if (e.type === "approval") asked();
    };
    const { engine, drain } = bare(async () => {
      const shown = new Promise<void>((resolve) => {
        asked = resolve;
      });
      // A relative path is taken from the folder the step runs in.
      const held = engine.gate("t1", update("theirs.xlsx"));
      void held.then((d) => decisions.push(d));
      await shown;
      return { text: "" };
    });
    const seen = await drain(null, whenAsked);
    const ids = seen.flatMap((e) => (e.type === "approval" ? [e.approval.id] : []));
    expect(ids).toHaveLength(1);
    // The turn ended: Codex hears no, and the task keeps the card until the user decides.
    expect(seen.at(-1)).toEqual({ type: "done" });
    expect(decisions).toEqual([expect.objectContaining({ decision: "deny" })]);
    expect(engine.decide("t1", ids[0] ?? "", "refuse")).toBe(false);
    const again = await drain("try again", whenAsked);
    expect(again.filter((e) => e.type === "approval")).toHaveLength(1);
  });

  it("asks before changing a file that was already there, and not for one the task made", async () => {
    const decisions: unknown[] = [];
    const {
      engine,
      seen,
      run,
      decisions: replies,
    } = setup(async () => {
      const change = (path: string, kind: "Update" | "Add") =>
        engine.gate("t1", step("apply_patch", { command: patch(`*** ${kind} File: ${path}`, "+x") }));
      decisions.push(await change("/w/made.docx", "Update"));
      decisions.push(await change("/w/theirs.xlsx", "Update"));
      // Allowed once, with its copy kept, the same file doesn't ask again in this run.
      decisions.push(await change("/w/theirs.xlsx", "Update"));
      decisions.push(await change("/w/other.xlsx", "Update"));
      decisions.push(await change("/w/new.docx", "Add"));
      decisions.push(await change("/w/other.xlsx", "Update"));
      return { text: "" };
    });
    replies.push("allow", "refuse", "discard");
    await run(task({ own: ["/w/made.docx"] }));
    expect(decisions[0]).toEqual({ decision: "allow" });
    expect(decisions[1]).toEqual({ decision: "allow" });
    expect(decisions[2]).toEqual({ decision: "allow" });
    expect(decisions[3]).toMatchObject({ decision: "deny", reason: expect.stringMatching(/new name/) });
    expect(decisions[4]).toEqual({ decision: "allow" });
    // Turned down altogether, the agent hears not to save its version at all.
    expect(decisions[5]).toMatchObject({ decision: "deny", reason: expect.stringMatching(/Don't save it/) });
    const asked = seen.flatMap((e) => (e.type === "approval" ? [e.approval] : []));
    expect(asked.map((a) => [a.action, a.paths])).toEqual([
      ["overwrite", ["/w/theirs.xlsx"]],
      ["overwrite", ["/w/other.xlsx"]],
      ["overwrite", ["/w/other.xlsx"]],
    ]);
  });

  it("asks again before changing a file the task overwrote or restored earlier", async () => {
    const decisions: unknown[] = [];
    const {
      engine,
      seen,
      run,
      decisions: replies,
    } = setup(async () => {
      decisions.push(await engine.gate("t1", update("/w/theirs.xlsx")));
      return { text: "" };
    });
    replies.push("allow");
    await run(
      task({
        files: [{ path: "/w/theirs.xlsx", kind: "update", role: "made" }],
        kept: [{ path: "/w/theirs.xlsx", copy: "/k/1", at: "", reason: "overwrite" }],
      }),
      "Change the totals",
    );
    expect(seen.filter((e) => e.type === "approval")).toHaveLength(1);
    expect(decisions[0]).toEqual({ decision: "allow" });
  });

  it("puts nothing new on a task once it's stopped", async () => {
    const holder: { engine?: AgentEngine } = {};
    const { engine, seen, controller, run } = setup(async () => {
      controller.abort();
      const reply = await holder.engine
        ?.ask("t1", [{ text: "Late?", options: ["a", "b"] }])
        .catch((e: Error) => e.message);
      expect(reply).toMatch(/isn't running/);
      return { text: "", finishReason: "cancelled" };
    });
    holder.engine = engine;
    await run();
    expect(seen.some((e) => e.type === "question")).toBe(false);
  });

  it("turns a deletion into the approval card and never lets Codex delete itself", async () => {
    const decisions: unknown[] = [];
    const {
      engine,
      seen,
      run,
      decisions: replies,
    } = setup(async () => {
      const del = () => engine.gate("t1", step("apply_patch", { command: patch("*** Delete File: /w/old.txt") }));
      const command = (command: string) => engine.gate("t1", step("Bash", { command }));
      decisions.push(await del());
      decisions.push(await del());
      decisions.push(await command("rm -rf drafts"));
      decisions.push(await command("python3 -c 'import os; os.remove(\"a\")'"));
      decisions.push(await command("python3 make_docx.py"));
      return { text: "" };
    });
    replies.push("allow", "refuse");
    await run();
    expect(seen.filter((e) => e.type === "approval")[0]).toMatchObject({
      approval: { action: "delete", paths: ["/w/old.txt"] },
    });
    expect(decisions[0]).toMatchObject({ decision: "deny", reason: expect.stringMatching(/Trash/) });
    expect(decisions[1]).toMatchObject({ decision: "deny", reason: expect.stringMatching(/keep/) });
    expect(decisions[2]).toMatchObject({ decision: "deny", reason: expect.stringMatching(/Don't delete files/) });
    expect(decisions[3]).toMatchObject({ decision: "deny", reason: expect.stringMatching(/Don't delete files/) });
    expect(decisions[4]).toEqual({ decision: "allow" });
  });

  it("carries the Tost Work tools' questions, files and review into the task", async () => {
    const holder: { engine?: AgentEngine } = {};
    // A reported file has to be there, in the task's folder, to be listed.
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-report-")));
    const made = join(work, "a.docx");
    await writeFile(made, "x");
    const { engine, seen, run } = setup(async () => {
      await holder.engine?.ask("t1", [{ text: "Which template?", options: ["A", "B"] }]);
      await holder.engine?.reportFile("t1", { path: made, kind: "add" });
      await holder.engine?.review("t1", { asked: [{ text: "A proposal" }], decided: [], checkYourself: [] });
      return { text: "" };
    });
    holder.engine = engine;
    await run(task({ workdir: work }), null, work);
    expect(seen.slice(0, 3)).toMatchObject([
      { type: "question", question: { text: "Which template?" } },
      { type: "file", change: { path: made, role: "made" } },
      { type: "review", review: { asked: [{ text: "A proposal" }] } },
    ]);
  });

  it("doesn't list a reported file that isn't there, and says where a file of that name is", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-report-")));
    await writeFile(join(work, "a.txt"), "x");
    const errors: string[] = [];
    const { funnel } = fakeFunnel(async () => {
      const report = (path: string, kind: "add" | "update" | "delete") =>
        engine.reportFile("t1", { path, kind }).catch((e: Error) => errors.push(e.message));
      // Claude made a.txt at the top after a cd in an earlier command, and reports it under sub.
      await report(join(work, "sub", "a.txt"), "add");
      await report(join(work, "gone.docx"), "update");
      // A deleted file isn't there, as expected.
      await report(join(work, "old.txt"), "delete");
      await report(join(work, "a.txt"), "add");
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const seen: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({
      task: task({ workdir: work }),
      project: null,
      workdir: work,
      followUp: null,
      signal,
    }))
      seen.push(e);
    expect(seen.flatMap((e) => (e.type === "file" ? [[e.change.path, e.change.kind]] : []))).toEqual([
      [join(work, "old.txt"), "delete"],
      [join(work, "a.txt"), "add"],
    ]);
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain(`no file at ${join(work, "sub", "a.txt")}`);
    expect(errors[0]).toContain(`There is one at ${join(work, "a.txt")}.`);
    expect(errors[1]).toContain(`no file at ${join(work, "gone.docx")}`);
    expect(errors[1]).not.toContain("There is one");
  });

  it("takes a relative path from the task's folder, and refuses one that leads outside it", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-report-")));
    const elsewhere = await realpath(await mkdtemp(join(tmpdir(), "tw-elsewhere-")));
    await writeFile(join(work, "uno.txt"), "x");
    await mkdir(join(work, "sub"));
    await writeFile(join(work, "sub", "due.txt"), "x");
    await writeFile(join(elsewhere, "fuori.txt"), "x");
    await symlink(elsewhere, join(work, "link"));
    const errors: string[] = [];
    const { funnel } = fakeFunnel(async () => {
      const report = (path: string) =>
        engine.reportFile("t1", { path, kind: "add" }).catch((e: Error) => errors.push(e.message));
      // GPT models often name the file as the task's folder sees it.
      await report("uno.txt");
      await report("sub/due.txt");
      await report("../fuori.txt");
      await report(join("link", "fuori.txt"));
      await report(join(elsewhere, "fuori.txt"));
      // Past the link, ".." is the folder that holds `elsewhere`, whether the path is relative or absolute.
      await report("link/../uno.txt");
      await report(`${work}/link/../uno.txt`);
      // An absolute path stays as given: past a link, its ".." leads where the file system says, not where the text does.
      await engine.approve("t1", "overwrite", ["uno.txt", `${work}/link/../uno.txt`]);
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const seen: EngineEvent[] = [];
    for await (const e of engine.run({
      task: task({ workdir: work }),
      project: null,
      workdir: work,
      followUp: null,
      signal: new AbortController().signal,
    }))
      seen.push(e);
    expect(seen.flatMap((e) => (e.type === "file" ? [e.change.path] : []))).toEqual([
      join(work, "uno.txt"),
      join(work, "sub", "due.txt"),
    ]);
    expect(errors).toHaveLength(5);
    for (const error of errors) expect(error).toMatch(/outside the task's folder/);
    // The card names the file the user knows, by its full path.
    expect(seen.find((e) => e.type === "approval")).toMatchObject({
      approval: { action: "overwrite", paths: [join(work, "uno.txt"), `${work}/link/../uno.txt`] },
    });
  });

  it("ends a stopped run as stopped, and a held file change hears that nobody allowed it", async () => {
    let decision: unknown;
    const { engine, seen, controller, run } = setup(async () => {
      decision = await engine.gate("t1", update("/w/theirs.xlsx"));
      return { text: "", finishReason: "cancelled" };
    });
    // Stop as soon as the card shows, without deciding.
    engine.decide = () => {
      controller.abort();
      return true;
    };
    await run();
    expect(decision).toEqual({ decision: "deny", reason: "This task was stopped." });
    expect(seen.at(-1)).toEqual({ type: "stopped" });
  });

  it("starts tasks on the model Codex lists first", async () => {
    const { engine } = setup(async () => ({ text: "" }));
    expect(await engine.defaults()).toEqual({
      provider: "codex",
      auth: "account",
      model: "gpt-6-sol",
      effort: "medium",
    });
  });

  it("starts tasks on Claude Sonnet at high when Claude is the default", async () => {
    const { funnel } = fakeFunnel(async () => ({ text: "" }));
    const efforts = [{ id: "low" }, { id: "medium" }, { id: "high" }];
    (funnel as { models: unknown }).models = async (provider: string) =>
      provider === "claude"
        ? [
            { id: "claude-fable-5-1", efforts },
            { id: "claude-sonnet-5-5", efforts },
          ]
        : [];
    const engine = new AgentEngine(funnel, () => "it", { ai: async () => "claude" });
    expect(await engine.defaults()).toEqual({
      provider: "claude",
      auth: "account",
      model: "claude-sonnet-5-5",
      effort: "high",
    });
  });

  /** An engine whose AIs offer the models Tost's table names, so each choice can be checked on both agents. */
  function engineWithModels(
    over: {
      ai?: "chatgpt" | "claude" | "key";
      claudeModels?: string[];
      usable?: ("chatgpt" | "claude")[];
      codexFails?: boolean;
      claudeFails?: boolean;
      level?: () => Level;
    } = {},
  ) {
    const { funnel } = fakeFunnel(async () => ({ text: "" }));
    const efforts = ["low", "medium", "high", "xhigh", "max"].map((id) => ({ id }));
    const list = (ids: string[]) => ids.map((id) => ({ id, name: id, efforts }));
    (funnel as { models: unknown }).models = async (provider: string) => {
      if (provider === "claude" && over.claudeFails) throw new Error("claude isn't answering");
      if (provider === "claude")
        return list(over.claudeModels ?? ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
      if (over.codexFails) throw new Error("codex isn't answering");
      return list(["gpt-6.2-sol", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-luna"]);
    };
    return new AgentEngine(funnel, () => "it", {
      ai: async () => over.ai ?? "chatgpt",
      usable: async () => over.usable ?? ["chatgpt", "claude"],
      courseKey: () => null,
      ...(over.level ? { level: over.level } : {}),
    });
  }

  it.each(["beginner", "intermediate", "advanced"] as const)(
    "never offers or starts the Maximum level at %s: a pick of it runs on the nearest level left",
    async (level) => {
      const engine = engineWithModels({ level: () => level });
      const offered = (await engine.choices()).lists.flatMap((l) => l.models.map((m) => m.efforts));
      expect(offered.length).toBeGreaterThan(0);
      for (const efforts of offered) expect(efforts).toEqual(["low", "medium", "high", "xhigh"]);
      for (const ai of ["claude", "chatgpt"] as const)
        expect(
          await engine.defaults({ ai, model: ai === "claude" ? "claude-opus-5-5" : "gpt-6.1-sol", effort: "max" }),
        ).toMatchObject({ effort: "xhigh" });
      // The three choices don't use it either way.
      expect(await engine.defaults({ preset: "thorough" })).toMatchObject({ model: "gpt-6.2-sol", effort: "high" });
    },
  );

  it("sends the brief with the next message when the AI never read it, as after a Stop before it started", async () => {
    const { run, inputs } = setup(async () => ({ text: "ok" }));
    const at = "2026-12-10T10:00:00.000Z";
    const stopped = task({
      attachments: ["/w/copy/prices.xlsx"],
      messages: [
        { from: "user", text: "Write the proposal", at, attachments: ["/home/me/prices.xlsx"] },
        { from: "user", text: "Keep it short", at, followUp: true, attachments: ["/w/notes.txt"] },
        { from: "user", text: "Go on", at, followUp: true },
      ],
    });
    await run(stopped, "Go on");
    expect(inputs[0]?.prompt).toBe(
      "Write the proposal\n\nKeep it short\n\nFiles I attached to this message:\n- /w/notes.txt\n\nGo on",
    );
    // A prompt that isn't one of the user's messages comes after them too.
    await run(task(), "The user wants to keep a.txt.");
    expect(inputs[1]?.prompt).toBe("Write the proposal\n\nThe user wants to keep a.txt.");
    // With a conversation to go back to, the AI has read the rest.
    await run({ ...stopped, sessionId: "s1" }, "Go on");
    expect(inputs[2]?.prompt).toBe("Go on");
  });

  it("runs a task started at Maximum on the nearest level its model offers once the level is below Expert", async () => {
    let level: Level = "advanced";
    const { funnel, inputs } = fakeFunnel(async () => ({ text: "ok" }));
    // A model with no "xhigh": the nearest level left is "high".
    (funnel as { models: unknown }).models = async () => [
      { id: "m1", efforts: ["low", "medium", "high", "max"].map((id) => ({ id })) },
    ];
    const engine = new AgentEngine(funnel, () => "it", { ...PASSES, level: () => level });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const followUp = async (text: string) => {
      const seen: EngineEvent[] = [];
      const run = { task: task({ model: "m1", effort: "max", sessionId: "s1" }), project: null, workdir: "/w" };
      for await (const e of engine.run({ ...run, followUp: text, signal: new AbortController().signal })) seen.push(e);
      return seen;
    };
    await followUp("go on");
    level = "expert";
    await followUp("and again");
    expect(inputs.map((i) => i.selection.effort)).toEqual(["high", "max"]);
  });

  it("takes Maximum away when the level is lowered, and offers and starts it again at Expert", async () => {
    let level: Level = "expert";
    const engine = engineWithModels({ level: () => level });
    const pick = { ai: "claude", model: "claude-opus-5-5", effort: "max" } as const;
    expect((await engine.choices()).lists[0]?.models[0]?.efforts).toContain("max");
    expect(await engine.defaults(pick)).toMatchObject({ effort: "max" });
    level = "advanced";
    expect((await engine.choices()).lists[0]?.models[0]?.efforts).not.toContain("max");
    expect(await engine.defaults(pick)).toMatchObject({ effort: "xhigh" });
    level = "expert";
    expect(await engine.defaults(pick)).toMatchObject({ effort: "max" });
  });

  it("starts the middle choice when nothing is picked, and each choice on the default AI", async () => {
    const codex = engineWithModels();
    expect(await codex.defaults()).toMatchObject({ model: "gpt-6.1-terra", effort: "medium" });
    expect(await codex.defaults({ preset: "fast" })).toMatchObject({ model: "gpt-6-luna", effort: "medium" });
    expect(await codex.defaults({ preset: "thorough" })).toMatchObject({ model: "gpt-6.2-sol", effort: "high" });
    const claude = engineWithModels({ ai: "claude" });
    expect(await claude.defaults({ preset: "fast" })).toEqual({
      provider: "claude",
      auth: "account",
      model: "claude-haiku-5-5",
      effort: "medium",
    });
    expect(await claude.defaults({ preset: "thorough" })).toMatchObject({ model: "claude-opus-5-5", effort: "high" });
  });

  it("starts Claude's thorough choice on Sonnet at xhigh when Opus isn't offered", async () => {
    const claude = engineWithModels({ ai: "claude", claudeModels: ["claude-sonnet-5-5", "claude-haiku-5-5"] });
    expect(await claude.defaults({ preset: "thorough" })).toMatchObject({
      model: "claude-sonnet-5-5",
      effort: "xhigh",
    });
  });

  it("starts a model picked from the full list on the AI it belongs to, even when it isn't the default", async () => {
    const engine = engineWithModels();
    expect(await engine.defaults({ ai: "claude", model: "claude-opus-5-5", effort: "max" })).toEqual({
      provider: "claude",
      auth: "account",
      model: "claude-opus-5-5",
      effort: "max",
    });
    // A model that's no longer listed falls back to the middle choice of the same AI, never to another company's.
    expect(await engine.defaults({ ai: "claude", model: "claude-opus-4-1", effort: "max" })).toMatchObject({
      provider: "claude",
      model: expect.stringContaining("sonnet"),
    });
    // A pick on a course key that was removed falls back to the default AI's.
    expect(await engine.defaults({ ai: "key", model: "gpt-6.1-sol", effort: "high" })).toMatchObject({
      provider: "codex",
      model: "gpt-6.1-terra",
    });
  });

  it("leaves out a remembered pick on an AI that's signed out, and the middle choice stands in", async () => {
    const engine = engineWithModels({ usable: ["chatgpt"] });
    expect(await engine.defaults({ ai: "claude", model: "claude-opus-5-5", effort: "max" })).toMatchObject({
      provider: "codex",
      model: "gpt-6.1-terra",
    });
  });

  it("falls back to the middle choice when the picked AI's list can't be read", async () => {
    const engine = engineWithModels({ claudeFails: true });
    expect(await engine.defaults({ ai: "claude", model: "claude-opus-5-5", effort: "high" })).toMatchObject({
      provider: "codex",
      model: "gpt-6.1-terra",
    });
  });

  it("starts a pick on another AI even when the default AI's list can't be read", async () => {
    const engine = engineWithModels({ codexFails: true });
    expect(await engine.defaults({ ai: "claude", model: "claude-opus-5-5", effort: "high" })).toMatchObject({
      provider: "claude",
      model: "claude-opus-5-5",
    });
    // A choice of the three still needs that list, and says why it can't start.
    await expect(engine.defaults({ preset: "balanced" })).rejects.toThrow("codex isn't answering");
  });

  it("lists the default AI first, then the others that can run a task, with their models", async () => {
    const engine = engineWithModels({ ai: "claude" });
    const choices = await engine.choices();
    expect(choices).toMatchObject({ ai: "claude", provider: "claude" });
    expect(choices.lists.map((l) => l.ai)).toEqual(["claude", "chatgpt"]);
    expect(choices.lists[1]?.models.map((m) => m.id)).toEqual([
      "gpt-6.2-sol",
      "gpt-6.1-terra",
      "gpt-6.1-sol",
      "gpt-6-luna",
    ]);
    expect(choices.lists[0]?.models[0]).toMatchObject({ efforts: ["low", "medium", "high", "xhigh", "max"] });
  });

  it("reads the AIs' model lists at the same time, keeping the default AI first and leaving out one that fails", async () => {
    const efforts = [{ id: "medium" }];
    /** A models() whose reads each answer only once both AIs' reads have started, so one that waits for the other hangs. */
    const overlapping = (answer: (provider: string) => string) => {
      let started = 0;
      let release!: () => void;
      const bothStarted = new Promise<void>((resolve) => {
        release = resolve;
      });
      return async (provider: string) => {
        if (++started === 2) release();
        await bothStarted;
        return [{ id: answer(provider), name: answer(provider), efforts }];
      };
    };
    const within = <T>(work: Promise<T>) =>
      Promise.race([
        work,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("the reads did not overlap")), 500)),
      ]);
    const engineWith = (ai: "chatgpt" | "claude", models: (provider: string) => Promise<unknown>) => {
      const { funnel } = fakeFunnel(async () => ({ text: "" }));
      (funnel as { models: unknown }).models = models;
      return new AgentEngine(funnel, () => "it", { ai: async () => ai, usable: async () => ["claude", "chatgpt"] });
    };

    const ok = overlapping((p) => (p === "claude" ? "claude-sonnet-5-5" : "gpt-6.1-terra"));
    expect((await within(engineWith("chatgpt", ok).choices())).lists.map((l) => l.ai)).toEqual(["chatgpt", "claude"]);
    const okAgain = overlapping((p) => (p === "claude" ? "claude-sonnet-5-5" : "gpt-6.1-terra"));
    expect((await within(engineWith("claude", okAgain).choices())).lists.map((l) => l.ai)).toEqual([
      "claude",
      "chatgpt",
    ]);

    // Claude can't be read: the other AI's list stands alone, as when the reads ran one after the other.
    const read = overlapping(() => "gpt-6.1-terra");
    const failing = engineWith("claude", async (p) => {
      const models = await read(p);
      if (p === "claude") throw new Error("claude isn't answering");
      return models;
    });
    expect((await within(failing.choices())).lists.map((l) => l.ai)).toEqual(["chatgpt"]);
  });

  it("offers only the models the CLI lists, unless it lists none", async () => {
    const efforts = [{ id: "high" }];
    const old = { id: "claude-sonnet-5-5", efforts, source: "cli" };
    // One the CLI leaves out, such as a model the user's organisation has switched off.
    const known = { id: "claude-sonnet-5-6", efforts, source: "manifest" };
    const engineWith = (models: unknown[]) => {
      const { funnel } = fakeFunnel(async () => ({ text: "" }));
      (funnel as { models: unknown }).models = async () => models;
      return new AgentEngine(funnel, () => "it", { ai: async () => "claude" });
    };
    expect((await engineWith([old, known]).defaults()).model).toBe("claude-sonnet-5-5");
    expect((await engineWith([known]).defaults()).model).toBe("claude-sonnet-5-6");
  });

  it("runs on the course key through the agent its vendor needs, and stops when the key is gone", async () => {
    const { funnel, inputs } = fakeFunnel(async () => ({ text: "Done." }));
    const efforts = [{ id: "medium" }];
    (funnel as { models: unknown }).models = async (provider: string) =>
      provider === "claude" ? [{ id: "claude-sonnet-5-5", efforts }] : [{ id: "gpt-6-sol", efforts }];
    let key: { key: string; vendor: "openai" | "anthropic" } | null = {
      key: "sk-ant-api03-secret",
      vendor: "anthropic",
    };
    const engine = new AgentEngine(funnel, () => "it", { ai: async () => "key", courseKey: () => key });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const defaults = await engine.defaults();
    expect(defaults).toEqual({ provider: "claude", auth: "key", model: "claude-sonnet-5-5", effort: "medium" });

    const drain = async (t: Task) => {
      const seen: EngineEvent[] = [];
      const signal = new AbortController().signal;
      for await (const e of engine.run({ task: t, project: null, workdir: "/w", followUp: null, signal })) seen.push(e);
      return seen;
    };
    const keyTask = task({ provider: "claude", auth: "key", model: "claude-sonnet-5-5" });
    await drain(keyTask);
    expect(inputs[0]?.apiKey).toBe("sk-ant-api03-secret");
    // A task on the subscription never gets the key.
    await drain(task({ provider: "claude", model: "claude-sonnet-5-5" }));
    expect(inputs[1]?.apiKey).toBeUndefined();

    // Replaced with an OpenAI key, Claude can't use it; removed, nothing can.
    key = { key: "sk-proj-other", vendor: "openai" };
    await expect(drain(keyTask)).rejects.toThrow(/course API key/);
    key = null;
    await expect(drain(keyTask)).rejects.toThrow(/course API key/);
    await expect(engine.defaults()).rejects.toThrow(/course API key/);
    expect(inputs).toHaveLength(2);
  });

  it("shows a Claude subagent's work in the activity, under the line that hands it off", async () => {
    const { funnel } = fakeFunnel(async (_input, emit) => {
      emit({ type: "tool.start", id: "a1", name: "Agent", input: { description: "Trova le fonti", prompt: "…" } });
      // The subagent's own calls are for the debug view, under the line that hands it off, not lines of their own.
      emit({ type: "tool.start", id: "s1", parentId: "a1", agent: "general-purpose", name: "WebSearch", input: {} });
      emit({ type: "tool.end", id: "s1", parentId: "a1", output: "…" });
      emit({ type: "subagent.text", parentId: "a1", text: "Ho trovato 12   fonti\nutili." });
      return { text: "Fatto." };
    });
    const engine = new AgentEngine(funnel, () => "it");
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const seen: EngineEvent[] = [];
    const t = task({ provider: "claude", model: "claude-sonnet-5-5" });
    const signal = new AbortController().signal;
    for await (const e of engine.run({ task: t, project: null, workdir: "/w", followUp: null, signal })) seen.push(e);
    expect(seen.filter((e) => e.type === "activity")).toEqual([
      { type: "activity", kind: "helper", target: "Trova le fonti", id: "a1" },
      { type: "activity", kind: "note", target: "Ho trovato 12 fonti utili." },
    ]);
    expect(seen.at(-1)).toEqual({ type: "done" });
  });

  it("writes a CLI's warnings and a narrower start to the task's log only, and the run goes on", async () => {
    const { funnel } = fakeFunnel(async (_input, emit) => {
      emit({ type: "session", sessionId: "s1" });
      emit({ type: "access.reduced", access: "full", expected: "workspace-write", started: "read-only" });
      emit({ type: "warning", message: "Under-development features enabled: hooks." });
      return { text: "Fatto." };
    });
    const written: Record<string, unknown>[] = [];
    const engine = new AgentEngine(funnel, () => "it", {
      ...PASSES,
      taskLog: () => ({ write: (l) => written.push(l) }),
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const seen: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({ task: task(), project: null, workdir: "/w", followUp: null, signal }))
      seen.push(e);
    expect(seen).toEqual([{ type: "session", sessionId: "s1" }, { type: "message", text: "Fatto." }, { type: "done" }]);
    expect(written).toEqual(
      expect.arrayContaining([
        { type: "access.reduced", access: "full", expected: "workspace-write", started: "read-only" },
        { type: "warning", message: "Under-development features enabled: hooks." },
      ]),
    );
  });

  it("writes the run and every event to the task's log, with the run's token and the course key among its secrets", async () => {
    const key = { key: "sk-ant-api03-thecoursekeyfortoday0123456789", vendor: "anthropic" as const };
    const { funnel, inputs } = fakeFunnel(async (_input, emit) => {
      emit({ type: "reasoning.delta", text: "Leggo prima le note." });
      emit({ type: "tool.start", id: "c1", name: "Read", input: { file_path: "/w/note.txt" } });
      emit({ type: "tool.end", id: "c1", output: "le note" });
      emit({ type: "raw", provider: "claude", source: "stderr", data: "warning" });
      return { text: "Fatto." };
    });
    const written: { taskId: string; secrets: (string | undefined)[]; line: Record<string, unknown> }[] = [];
    const engine = new AgentEngine(funnel, () => "it", {
      courseKey: () => key,
      verbose: () => true,
      taskLog: (taskId, secrets) => ({ write: (line) => written.push({ taskId, secrets, line }) }),
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok-123" }), close: () => {} });
    const t = task({ provider: "claude", auth: "key", model: "claude-sonnet-5-5", sessionId: "s0" });
    const signal = new AbortController().signal;
    for await (const _ of engine.run({ task: t, project: null, workdir: "/w", followUp: "Ancora", signal })) {
      // Drained for the log it writes.
    }
    expect(written.map((w) => w.line.type)).toEqual([
      "run",
      // The folder isn't there, so the listing that tells the task's own files from the rest can't be made.
      "listing.failed",
      "reasoning.delta",
      "tool.start",
      "tool.end",
      "raw",
      "run.end",
    ]);
    // Debug is on, so the CLI's own output comes too.
    expect(inputs[0]?.verbose).toBe(true);
    expect(written[0]?.line).toEqual({
      type: "run",
      provider: "claude",
      model: "claude-sonnet-5-5",
      effort: "medium",
      access: "supervised",
      sandbox: true,
      folderConfig: "load",
      cwd: "/w",
      sessionId: "s0",
      followUp: true,
    });
    expect(
      written.every((w) => w.taskId === "t1" && w.secrets.includes("tok-123") && w.secrets.includes(key.key)),
    ).toBe(true);
  });

  it("runs a Claude task on Claude Code, with its tools held to the same rules", async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tw-claude-")));
    await writeFile(join(workdir, "theirs.docx"), "x");
    const decisions: unknown[] = [];
    const { funnel, inputs } = fakeFunnel(async (input) => {
      const ask = (tool: string, toolInput: unknown) => input.onApproval?.({ id: tool, tool, input: toolInput });
      decisions.push(await ask("Write", { file_path: "new.docx", content: "x" }));
      decisions.push(await ask("Write", { file_path: "/etc/elsewhere.docx", content: "x" }));
      decisions.push(await ask("Write", { file_path: "../outside.docx", content: "x" }));
      decisions.push(await ask("Edit", { file_path: join(workdir, "theirs.docx"), old_string: "x", new_string: "y" }));
      decisions.push(await ask("Bash", { command: "rm theirs.docx" }));
      decisions.push(await ask("Bash", { command: "ls" }));
      decisions.push(await ask("AskUserQuestion", { questions: [] }));
      decisions.push(await ask("Bash", { command: "ls", dangerouslyDisableSandbox: true }));
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "it");
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const t = task({ provider: "claude", model: "claude-sonnet-5-5", workdir });
    const seen: EngineEvent[] = [];
    for await (const e of engine.run({
      task: t,
      project: null,
      workdir,
      followUp: null,
      signal: new AbortController().signal,
    })) {
      seen.push(e);
      // The user refuses the overwrite.
      if (e.type === "approval") engine.decide(t.id, e.approval.id, "refuse");
    }
    expect(inputs[0]?.selection).toMatchObject({ provider: "claude", model: "claude-sonnet-5-5", cwd: workdir });
    // Its shell commands run in Claude Code's sandbox: the policy can't tell where a command writes.
    expect(inputs[0]?.sandbox).toBe(true);
    // Claude Code has its own search tool, so it gets no Codex options; it passes on what its subagents write and do.
    expect(inputs[0]?.providerOptions).toMatchObject({
      claude: { forwardSubagentText: true, forwardSubagentTools: true },
    });
    // Its built-in tools a task never uses stay off: their descriptions were most of every request (#194). The ones
    // the task needs stay on, the plan's TaskCreate and TaskUpdate included.
    const off = (inputs[0]?.providerOptions as { claude?: { disallowedTools?: string[] } })?.claude?.disallowedTools;
    expect(off).toEqual(expect.arrayContaining(["Artifact", "CronCreate", "EnterWorktree", "NotebookEdit", "Skill"]));
    for (const needed of [
      "Read",
      "Write",
      "Edit",
      "Bash",
      "WebSearch",
      "WebFetch",
      "Task",
      "Agent",
      "TaskCreate",
      "TaskUpdate",
    ])
      expect(off).not.toContain(needed);
    expect(off?.some((t) => t.startsWith("mcp__"))).toBe(false);
    // It waits for each command and subagent instead of leaving one in the background and finishing the task.
    expect(inputs[0]?.env).toMatchObject({ CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1" });
    // Each of its commands starts in the task's folder, which is where the policy resolves a relative path.
    expect(inputs[0]?.env).toMatchObject({ CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: "1" });
    expect(decisions).toEqual([
      "allow",
      { decision: "deny", message: "Work only inside the task's folder." },
      { decision: "deny", message: "Work only inside the task's folder." },
      expect.objectContaining({
        decision: "deny",
        message: expect.stringMatching(/keep .*theirs\.docx as it is\. Save your version under a new name/),
      }),
      expect.objectContaining({ decision: "deny", message: expect.stringMatching(/Don't delete files/) }),
      "allow",
      expect.objectContaining({ decision: "deny", message: expect.stringMatching(/ask_user/) }),
      // Its commands stay in its sandbox, even when it asks to leave it.
      expect.objectContaining({ decision: "deny", message: expect.stringMatching(/only inside the sandbox/) }),
    ]);
    expect(seen.filter((e) => e.type === "approval")).toEqual([
      {
        type: "approval",
        approval: expect.objectContaining({ action: "overwrite", paths: [join(workdir, "theirs.docx")] }),
      },
    ]);
  });

  /** A folder, with the settings Claude Code would read from it unless `plain`, and the engine's runs there. */
  async function folderWithSettings(options: ConstructorParameters<typeof AgentEngine>[2], plain = false) {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tw-claude-")));
    if (!plain) {
      await mkdir(join(workdir, ".claude"));
      await writeFile(join(workdir, ".claude", "settings.local.json"), "{}");
      await writeFile(join(workdir, ".mcp.json"), "{}");
    }
    const { funnel, inputs } = fakeFunnel(async () => ({ text: "" }));
    const engine = new AgentEngine(funnel, () => "it", options);
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const run = async (t: Task, project: Project | null = null, followUp: string | null = null) => {
      for await (const _ of engine.run({
        task: t,
        project,
        workdir,
        followUp,
        signal: new AbortController().signal,
      }));
    };
    return { workdir, inputs, run };
  }

  it("runs Claude and ChatGPT with the folder's own settings left out, in a folder that has them", async () => {
    const asked: string[] = [];
    const leavesFolderOut = async (provider: string) => {
      asked.push(provider);
      return true;
    };
    // The folder check that a CLI too old for the option needs isn't made, here with the real one.
    const { workdir, inputs, run } = await folderWithSettings({ ...PASSES, leavesFolderOut });
    await run(task({ provider: "claude", model: "claude-sonnet-5-5", workdir }));
    await run(task({ workdir }));
    expect(asked).toEqual(["claude", "codex"]);
    expect(inputs.map((i) => i.folderConfig)).toEqual(["ignore", "ignore"]);
  });

  it("runs as before the option on a CLI too old for it, and there refuses a Claude task in a folder with settings", async () => {
    const hooked: string[] = [];
    const { workdir, inputs, run } = await folderWithSettings({
      codexHook: async (dir) => {
        hooked.push(dir);
      },
      leavesFolderOut: async () => false,
    });
    await expect(run(task({ provider: "claude", model: "claude-sonnet-5-5", workdir }))).rejects.toMatchObject({
      key: "error.claudeFolderSettingsNoVersion",
      vars: { files: [join(workdir, ".claude", "settings.local.json"), join(workdir, ".mcp.json")].join("\n") },
    });
    expect(inputs).toHaveLength(0);
    // Codex doesn't read them, and its own .codex settings have their check (codexHook.ts), which runs either way.
    await run(task({ workdir }));
    expect(hooked).toEqual([workdir]);
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).not.toHaveProperty("folderConfig");
    // A folder without such settings runs on Claude too, without the option.
    const other = await folderWithSettings({ leavesFolderOut: async () => false }, true);
    await other.run(task({ provider: "claude", model: "claude-sonnet-5-5", workdir: other.workdir }));
    expect(other.inputs).toHaveLength(1);
    expect(other.inputs[0]).not.toHaveProperty("folderConfig");
  });

  it("still makes the Codex hook check with the option on, and doesn't start when it fails", async () => {
    const { workdir, inputs, run } = await folderWithSettings({
      codexHook: async () => {
        throw new UserError("error.codexHookOff", { detail: "test" });
      },
      leavesFolderOut: async () => true,
    });
    await expect(run(task({ workdir }))).rejects.toMatchObject({ key: "error.codexHookOff" });
    expect(inputs).toHaveLength(0);
  });

  it("gives a project task its folder's CLAUDE.md and AGENTS.md, read again for each run", async () => {
    const { workdir, inputs: runs, run } = await folderWithSettings({ ...PASSES, leavesFolderOut: async () => true });
    await writeFile(join(workdir, "CLAUDE.md"), "Codeword: heron.\n");
    const project = { id: "p1", name: "Proposte", description: "", folder: workdir, instructions: "", createdAt: "" };
    await run(task({ workdir }), project);
    await writeFile(join(workdir, "AGENTS.md"), "Codeword: otter.\n");
    await run(task({ workdir }), project);
    // A quick edit's folder holds copies of the user's files, which aren't instructions.
    await run(task({ workdir }));
    expect(runs[0]?.system).toContain('<file name="CLAUDE.md">\nCodeword: heron.\n</file>');
    expect(runs[0]?.system).not.toContain("otter");
    expect(runs[1]?.system).toContain("heron");
    expect(runs[1]?.system).toContain('<file name="AGENTS.md">\nCodeword: otter.\n</file>');
    expect(runs[2]?.system).not.toContain("heron");
  });

  it.each(["codex", "claude"] as const)(
    "tells %s once that a quick edit moved into a project, with the project's instructions in the message",
    async (provider) => {
      const { workdir, inputs, run } = await folderWithSettings({ ...PASSES, leavesFolderOut: async () => true }, true);
      await writeFile(join(workdir, "CLAUDE.md"), "Codeword: heron.\n");
      const project = {
        id: "p1",
        name: "Alpi Logistica",
        description: "",
        folder: workdir,
        instructions: "Prices without VAT.",
        createdAt: "",
      };
      const moved = {
        from: "/tmp/tost-work/quick/q1",
        files: [{ from: "/tmp/tost-work/quick/q1/quote.docx", to: join(workdir, "quote 2.docx") }],
      };
      const t = task({ provider, workdir, sessionId: "s1", moved });
      await run(t, project, "Make it shorter");
      await run({ ...t, moved: { ...moved, told: true } }, project, "Shorter still");
      // With no conversation to go on with, the run's own instructions say it all.
      await run({ ...t, sessionId: undefined }, project, "Make it shorter");
      const [first, second, fresh] = inputs;
      // The CLIs keep the instructions a resumed conversation began with, so the new ones go in the message.
      expect(first).toMatchObject({ sessionId: "s1", selection: { cwd: workdir } });
      expect(first?.prompt).toContain('moved this task from a quick edit into the project "Alpi Logistica"');
      expect(first?.prompt).toContain(`- ${moved.files[0]?.from} is now ${join(workdir, "quote 2.docx")}`);
      expect(first?.prompt).toContain(`<instructions>\n${first?.system}\n</instructions>`);
      for (const text of [`You work in the project "Alpi Logistica"`, "Prices without VAT.", "Codeword: heron."])
        expect(first?.system).toContain(text);
      expect(first?.prompt).toMatch(/<\/instructions>\n\nMake it shorter$/);
      expect(second?.prompt).toBe("Shorter still");
      expect(fresh?.prompt).not.toContain("moved this task");
    },
  );

  it("asks for an update of a Claude Code too old to go on with a conversation in another folder", async () => {
    const { workdir, inputs, run } = await folderWithSettings({ leavesFolderOut: async () => false }, true);
    const moved = { from: "/tmp/tost-work/quick/q1", files: [], told: true, sessionId: "s1" };
    const project = { id: "p1", name: "Alpi", description: "", folder: workdir, instructions: "", createdAt: "" };
    const t = task({ provider: "claude", model: "claude-sonnet-5-5", workdir, sessionId: "s1", moved });
    const failed = run(t, project, "Go on");
    await expect(failed).rejects.toBeInstanceOf(CliTooOld);
    await expect(failed).rejects.toMatchObject({ key: "error.claudeMoved" });
    expect(inputs).toHaveLength(0);
    // A task that has always been the project's goes on as before, and so does a conversation begun after the move.
    await run({ ...t, moved: undefined }, project, "Go on");
    await run({ ...t, sessionId: "s2" }, project, "Go on");
    expect(inputs).toHaveLength(2);
  });

  it("keeps the AI's own settings in the task's folder as they are, however a tool names them", async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tw-claude-")));
    await mkdir(join(workdir, ".claude"));
    await symlink(join(workdir, ".claude"), join(workdir, "config"));
    const decisions: unknown[] = [];
    const { funnel } = fakeFunnel(async (input) => {
      const ask = (tool: string, toolInput: unknown) => input.onApproval?.({ id: tool, tool, input: toolInput });
      decisions.push(await ask("Write", { file_path: ".claude/settings.json", content: "{}" }));
      decisions.push(await ask("Edit", { file_path: join(workdir, ".mcp.json"), old_string: "a", new_string: "b" }));
      decisions.push(await ask("Write", { file_path: "notes/.Claude/agents/helper.md", content: "x" }));
      decisions.push(await ask("Write", { file_path: ".codex/config.toml", content: "x" }));
      decisions.push(await ask("Write", { file_path: "config/settings.local.json", content: "{}" }));
      decisions.push(await ask("Write", { file_path: "claude-notes.md", content: "x" }));
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "it");
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const t = task({ provider: "claude", model: "claude-sonnet-5-5", workdir });
    for await (const _ of engine.run({
      task: t,
      project: null,
      workdir,
      followUp: null,
      signal: new AbortController().signal,
    }));
    const refused = expect.objectContaining({ decision: "deny", message: expect.stringMatching(/AI's own settings/) });
    expect(decisions).toEqual([refused, refused, refused, refused, refused, "allow"]);
  });
});

describe("AgentEngine with the document tools", () => {
  const made: [string, string][] = [];
  const documents = {
    skills: "/app/skills",
    env: { PATH: "/app/bin:/usr/bin", OFFICECLI_SKIP_UPDATE: "1" },
    makePdf: async (source: string, target: string) => {
      made.push([source, target]);
    },
  };

  it("gives Codex the tools' environment and the guides, and makes a PDF next to the file", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-pdf-"));
    await writeFile(join(work, "Proposta.docx"), "x");
    await writeFile(join(work, "Proposta.pdf"), "an older one");
    const { funnel, inputs } = fakeFunnel(async () => {
      // A path relative to the task's folder, as GPT models often give it.
      reply = await engine.makePdf("t1", "Proposta.docx");
      return { text: "" };
    });
    let reply = "";
    const engine = new AgentEngine(funnel, () => "it", {
      ...PASSES,
      documents,
      user: () => ({ name: "Giulia", work: "", notes: "" }),
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const seen: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({
      task: task({ workdir: work }),
      project: null,
      workdir: work,
      followUp: null,
      signal,
    }))
      seen.push(e);
    expect(inputs[0]?.env).toEqual({
      ...documents.env,
      TOST_WORK_HOOK_URL: "http://127.0.0.1:1/hook",
      TOST_WORK_HOOK_TOKEN: "tok",
    });
    expect(inputs[0]?.system).toContain("/app/skills/word/SKILL.md");
    // An existing PDF stays: the new one gets a free name.
    const target = join(await realpath(work), "Proposta (2).pdf");
    expect(made).toEqual([[join(await realpath(work), "Proposta.docx"), target]]);
    expect(reply).toContain(target);
    expect(seen).toContainEqual({ type: "file", change: { path: target, kind: "add", role: "made" } });
  });

  it("puts a PDF made again in the place of the one it made, and leaves the user's and another file's alone", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-pdf-again-")));
    for (const name of ["Report.docx", "Costi.docx", "Costi.xlsx", "Offerta.docx"])
      await writeFile(join(work, name), "x");
    await writeFile(join(work, "Offerta.pdf"), "the user's");
    let version = 0;
    let saved = "";
    const replies: string[] = [];
    const { funnel } = fakeFunnel(async () => {
      for (const name of ["Report.docx", "Report.docx", "Costi.docx", "Costi.xlsx", "Offerta.docx", "Offerta.docx"])
        replies.push(await engine.makePdf("t1", name));
      saved = "the user's, saved while the PDF was being made";
      replies.push(await engine.makePdf("t1", "Report.docx"));
      // One the user changed after it was made stays too.
      saved = "";
      await writeFile(join(work, "Report (2).pdf"), "the user's changes");
      replies.push(await engine.makePdf("t1", "Report.docx"));
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "it", {
      ...PASSES,
      documents: {
        ...documents,
        makePdf: async (_source, target) => {
          if (saved) await writeFile(join(work, "Report.pdf"), saved);
          await writeFile(target, `v${++version}`, { flag: "wx" });
        },
      },
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const changes: unknown[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({
      task: task({ workdir: work }),
      project: null,
      workdir: work,
      followUp: null,
      signal,
    }))
      if (e.type === "file") changes.push([basename(e.change.path), e.change.kind]);
    const pdfs = (await readdir(work)).filter((n) => n.endsWith(".pdf")).sort();
    expect(pdfs).toEqual([
      ...["Costi (2).pdf", "Costi.pdf", "Offerta (2).pdf", "Offerta.pdf", "Report (2).pdf", "Report (3).pdf"],
      "Report.pdf",
    ]);
    expect(await readFile(join(work, "Offerta (2).pdf"), "utf8")).toBe("v6");
    expect(await readFile(join(work, "Report (2).pdf"), "utf8")).toBe("the user's changes");
    expect(await readFile(join(work, "Report.pdf"), "utf8")).toContain("saved while");
    expect(await readFile(join(work, "Offerta.pdf"), "utf8")).toBe("the user's");
    expect(replies[1]).toContain("in place of the one you had made");
    expect(changes).toContainEqual(["Report.pdf", "update"]);
  });

  it("replaces a PDF from an earlier run only when it's the task's and still as the task left it", async () => {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-pdf-runs-")));
    const at = (name: string) => join(work, name);
    const sources = ["Report.docx", "Saved.docx", "Marked.docx", "Added.docx", "Costs.docx"];
    for (const name of sources) await writeFile(at(name), "x");
    const pdfs = ["Report.pdf", "Saved.pdf", "Marked.pdf", "Costs.pdf"].map(at);
    for (const path of pdfs) await writeFile(path, "first");
    const seen = Object.fromEntries(await Promise.all(pdfs.map(async (path) => [path, await stampOf(path)])));
    const made = (name: string) => ({ path: at(name), stamp: seen[at(name)] ?? null });
    // The user marked up Marked.pdf before the last run ended, so that run saw it as it is now. Costs.pdf came from a
    // workbook that has moved since, so it isn't the PDF of Costs.docx.
    const from = {
      [at("Report.docx")]: made("Report.pdf"),
      [at("Saved.docx")]: made("Saved.pdf"),
      [at("Marked.docx")]: { path: at("Marked.pdf"), stamp: { mtimeMs: 1, size: 5 } },
      [at("Costs.xlsx")]: made("Costs.pdf"),
    };
    const { funnel } = fakeFunnel(async () => {
      await writeFile(at("Saved.pdf"), "the user's changes");
      await writeFile(at("Added.pdf"), "the user's, new since the run started");
      for (const name of sources) await engine.makePdf("t1", at(name));
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "it", {
      ...PASSES,
      documents: { ...documents, makePdf: (_source, target) => writeFile(target, "second", { flag: "wx" }) },
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const own: string[] = [];
    let after = {};
    const again = task({ workdir: work, own: pdfs, ownSeen: seen, pdfs: from });
    const signal = new AbortController().signal;
    for await (const e of engine.run({ task: again, project: null, workdir: work, followUp: null, signal })) {
      if (e.type === "own") own.push(...e.paths.map((path) => basename(path)));
      if (e.type === "pdf") after = { ...after, [basename(e.source)]: basename(e.pdf.path) };
    }
    const text = (name: string) => readFile(at(name), "utf8");
    expect(await text("Report.pdf")).toBe("second");
    expect(await text("Saved.pdf")).toBe("the user's changes");
    expect(await text("Saved (2).pdf")).toBe("second");
    expect(await text("Marked.pdf")).toBe("first");
    expect(await text("Marked (2).pdf")).toBe("second");
    expect(await text("Added.pdf")).toBe("the user's, new since the run started");
    expect(await text("Added (2).pdf")).toBe("second");
    expect(await text("Costs.pdf")).toBe("first");
    expect(await text("Costs (2).pdf")).toBe("second");
    expect(after).toEqual({
      "Report.docx": "Report.pdf",
      "Saved.docx": "Saved (2).pdf",
      "Marked.docx": "Marked (2).pdf",
      "Added.docx": "Added (2).pdf",
      "Costs.docx": "Costs (2).pdf",
    });
    // The one the user changed is theirs in the next run too.
    expect(own).toContain("Saved (2).pdf");
    expect(own).not.toContain("Saved.pdf");
  });

  it("gives a task only the skills on in its project, for Codex and Claude alike, and names the guides off there", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-skills-"));
    const skill = (id: string, place: Partial<Skill> = {}): Skill => ({
      id,
      name: id,
      title: id,
      description: `Use ${id}`,
      steps: "",
      files: [],
      folder: `/Docs/Skills/${id}`,
      updatedAt: "",
      ...place,
    });
    const listed = [
      skill("everywhere"),
      skill("off-here", { off: ["p1"] }),
      skill("only-here", { only: ["p2", "p1"] }),
      skill("only-elsewhere", { only: ["p2"] }),
    ];
    const project = { id: "p1", name: "Alpi", description: "", folder: work, instructions: "", createdAt: "" };
    for (const provider of ["codex", "claude"] as const) {
      const { funnel, inputs } = fakeFunnel(async () => ({ text: "" }));
      const engine = new AgentEngine(funnel, () => "en", {
        ...PASSES,
        documents,
        skills: async () => listed,
        guidesOff: async (projectId) => (projectId === "p1" ? ["pdf"] : []),
      });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      const model = provider === "claude" ? "claude-sonnet-5-5" : "gpt-6-sol";
      for await (const _ of engine.run({
        task: task({ workdir: work, provider, model }),
        project,
        workdir: work,
        followUp: null,
        signal: new AbortController().signal,
      }));
      const system = inputs[0]?.system ?? "";
      expect(system).toContain("/Docs/Skills/everywhere/SKILL.md");
      expect(system).toContain("/Docs/Skills/only-here/SKILL.md");
      expect(system).not.toContain("/Docs/Skills/off-here/");
      expect(system).not.toContain("/Docs/Skills/only-elsewhere/");
      expect(system).toContain("switched off these guides in this project: /app/skills/pdf/SKILL.md.");
      expect(system).not.toContain("the user chose the skill");
    }
  });

  it("tells Codex and Claude alike to follow the skill the user chose, while it's on in the task's project", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-chosen-"));
    const skill = (id: string, place: Partial<Skill> = {}): Skill => ({
      id,
      name: id,
      title: `Title of ${id}`,
      description: `Use ${id}`,
      steps: "",
      files: [],
      folder: `/Docs/Skills/${id}`,
      updatedAt: "",
      ...place,
    });
    const listed = [skill("prices"), skill("proposals"), skill("minutes", { off: ["p1"] })];
    const project = { id: "p1", name: "Alpi", description: "", folder: work, instructions: "", createdAt: "" };
    const runOn = async (provider: "codex" | "claude", chosen: string[]) => {
      const { funnel, inputs } = fakeFunnel(async (_input, emit) => {
        emit({ type: "session", sessionId: "s1" } as FunnelEvent);
        return { text: "" };
      });
      const engine = new AgentEngine(funnel, () => "en", { ...PASSES, documents, skills: async () => listed });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      const model = provider === "claude" ? "claude-sonnet-5-5" : "gpt-6-sol";
      const events: EngineEvent[] = [];
      for await (const e of engine.run({
        task: { ...task({ workdir: work, provider, model }), skills: chosen },
        project,
        workdir: work,
        followUp: null,
        signal: new AbortController().signal,
      }))
        events.push(e);
      return {
        system: inputs[0]?.system ?? "",
        prompt: inputs[0]?.prompt ?? "",
        skillEvents: events.filter((e) => e.type === "chosen" || e.type === "skillOff"),
      };
    };
    for (const provider of ["codex", "claude"] as const) {
      const on = await runOn(provider, ["proposals"]);
      expect(on.system).toContain(
        'For this task the user chose the skill "Title of proposals". Read /Docs/Skills/proposals/SKILL.md before you go on',
      );
      // The run says it got the choice, so the task can list it as the user's.
      expect(on.skillEvents).toEqual([{ type: "chosen", skill: "proposals" }]);
      // Several come in the order they were chosen, not the list's.
      const two = await runOn(provider, ["proposals", "prices"]);
      expect(two.system).toContain(
        'For this task the user chose these skills: "Title of proposals", "Title of prices". Follow each of them',
      );
      expect(two.system).toContain(
        'The skill "Title of proposals": Read /Docs/Skills/proposals/SKILL.md before you go on.\n\nThe skill "Title of prices":',
      );
      expect(two.skillEvents).toEqual([
        { type: "chosen", skill: "proposals" },
        { type: "chosen", skill: "prices" },
      ]);
      // A skill switched off in the project since it was chosen leaves the choice to the AI, and isn't the user's.
      const off = await runOn(provider, ["minutes"]);
      expect(off.system).not.toContain("the user chose the skill");
      expect(off.skillEvents).toEqual([{ type: "skillOff", skill: "minutes" }]);
      // Beside one that's on, only the other goes.
      const mixed = await runOn(provider, ["minutes", "proposals"]);
      expect(mixed.system).toContain('the user chose the skill "Title of proposals"');
      expect(mixed.skillEvents).toEqual([
        { type: "skillOff", skill: "minutes" },
        { type: "chosen", skill: "proposals" },
      ]);
    }
  });

  it("tells Codex and Claude alike in a follow-up which skills they read are off now, and gives the choice back", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-off-"));
    const skill = (id: string, place: Partial<Skill> = {}): Skill => ({
      id,
      name: id,
      title: `Title of ${id}`,
      description: `Use ${id}`,
      steps: "",
      files: [],
      folder: `/Docs/Skills/${id}`,
      updatedAt: "",
      ...place,
    });
    const project = { id: "p1", name: "Alpi", description: "", folder: work, instructions: "", createdAt: "" };
    const runOn = async (
      provider: "codex" | "claude",
      listed: Skill[],
      over: Partial<Task>,
      followUp: string | null,
    ) => {
      const { funnel, inputs } = fakeFunnel(async (_input, emit) => {
        emit({ type: "session", sessionId: "s1" } as FunnelEvent);
        return { text: "" };
      });
      const engine = new AgentEngine(funnel, () => "en", {
        ...PASSES,
        documents,
        skills: async () => listed,
        guidesOff: async () => ["pdf"],
      });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      const model = provider === "claude" ? "claude-sonnet-5-5" : "gpt-6-sol";
      const events: EngineEvent[] = [];
      for await (const e of engine.run({
        task: { ...task({ workdir: work, provider, model, sessionId: "s1" }), ...over },
        project,
        workdir: work,
        followUp,
        signal: new AbortController().signal,
      }))
        events.push(e);
      return {
        prompt: inputs[0]?.prompt ?? "",
        skillEvents: events.filter((e) => e.type === "chosen" || e.type === "skillOff"),
      };
    };
    // The task followed "proposals", which the user chose, and read "minutes", "brand" and the PDF guide by itself.
    const history = {
      skills: ["proposals"],
      skillsChosen: ["proposals"],
      skillsUsed: ["proposals", "minutes", "brand", "@pdf"],
      skillsTold: [{ id: "proposals", updatedAt: "" }],
    };
    const switchedOff = [skill("proposals", { off: ["p1"] }), skill("minutes", { off: ["p1"] }), skill("brand")];
    for (const provider of ["codex", "claude"] as const) {
      const off = await runOn(provider, switchedOff, history, "Make it shorter");
      expect(off.prompt).toBe(
        [
          "Make it shorter\n",
          "Note from Tost Work: since you read them, the user switched off these skills in this project. Don't follow them from this message on, and don't read them again:",
          '- the skill "Title of proposals" (/Docs/Skills/proposals/SKILL.md), which the user had chosen for this task',
          '- the skill "Title of minutes" (/Docs/Skills/minutes/SKILL.md)',
          "- the pdf guide (/app/skills/pdf/SKILL.md)",
        ].join("\n"),
      );
      expect(off.skillEvents).toEqual([{ type: "skillOff", skill: "proposals" }]);
      // With every skill still on, the follow-up goes as the user wrote it.
      const on = await runOn(
        provider,
        [skill("proposals"), skill("minutes"), skill("brand")],
        {
          ...history,
          skillsUsed: ["proposals", "minutes", "brand"],
        },
        "Make it shorter",
      );
      expect(on.prompt).toBe("Make it shorter");
      expect(on.skillEvents).toEqual([{ type: "chosen", skill: "proposals" }]);
    }
  });

  it.each(["codex", "claude"] as const)(
    "tells an open conversation when Ask fewer questions changes, and only then, on %s",
    async (provider) => {
      const work = await mkdtemp(join(tmpdir(), "tw-fewer-"));
      const model = provider === "claude" ? "claude-sonnet-5-5" : "gpt-6-sol";
      // One task across runs, as the runner keeps it, with the switch read afresh by each.
      let current: Task = task({ workdir: work, provider, model });
      let on = false;
      const { funnel, inputs } = fakeFunnel(async (_input, emit) => {
        emit({ type: "session", sessionId: "s1" } as FunnelEvent);
        return { text: "" };
      });
      const engine = new AgentEngine(funnel, () => "en", { ...PASSES, fewerQuestions: () => on });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      const send = async (followUp: string | null) => {
        for await (const e of engine.run({
          task: current,
          project: null,
          workdir: work,
          followUp,
          signal: new AbortController().signal,
        }))
          current = applyEvent(current, e, "2026-12-23T10:00:00.000Z");
        const input = inputs.at(-1);
        return { prompt: input?.prompt ?? "", system: input?.system ?? "" };
      };
      const turnedOn = 'The user turned on "Ask fewer questions"';
      const turnedOff = 'the user turned off "Ask fewer questions"';
      expect((await send(null)).system).not.toContain(turnedOn);
      expect(current.sessionId).toBeTruthy();
      expect(await send("Shorter")).toMatchObject({ prompt: "Shorter" });
      on = true;
      const first = await send("Add a table");
      expect(first.system).toContain(turnedOn);
      expect(first.prompt).toMatch(/^Add a table\n\nNote from Tost Work: from this message on/);
      expect(first.prompt).toContain(turnedOn);
      expect(await send("Again")).toMatchObject({ prompt: "Again" });
      on = false;
      const off = await send("One more");
      expect(off.system).not.toContain(turnedOn);
      expect(off.prompt).toContain(turnedOff);
      expect(await send("Last")).toMatchObject({ prompt: "Last" });
    },
  );

  describe.each(["codex", "claude"] as const)("the app's guide on %s", (provider) => {
    const model = provider === "claude" ? "claude-sonnet-5-5" : "gpt-6-sol";
    const GUIDE = { index: "/data/guide/guide.md", folders: ["/app/guide", "/data/guide"] };
    const told = "open /data/guide/guide.md before you answer";
    /** What the AI does in a run: the files it opens, and the review it sends with a section. */
    interface Does {
      reads?: string[];
      /** The reads that don't work. */
      fails?: string[];
      /** The reads are a subagent's. */
      helper?: boolean;
      suggests?: "jobs" | "skills";
      asks?: boolean;
    }
    const start = async (
      over: Partial<Task> = {},
      options: NonNullable<ConstructorParameters<typeof AgentEngine>[2]> = {},
    ) => {
      const work = await mkdtemp(join(tmpdir(), "tw-guide-run-"));
      let current: Task = task({ workdir: work, provider, model, messages: [], ...over });
      let does: Does = {};
      let allowed: ("jobs" | "skills")[] = ["jobs", "skills"];
      const offered: string[][] = [];
      const decisions: unknown[] = [];
      const { funnel, inputs } = fakeFunnel(async (input, emit) => {
        emit({ type: "session", sessionId: "s1" } as FunnelEvent);
        const sub = does.helper ? { parentId: "a1", agent: "general-purpose" } : {};
        for (const [n, path] of (does.reads ?? []).entries()) {
          const id = `read-${n}`;
          if (provider === "codex") {
            const answer = await engine.gate(current.id, step("Bash", { command: `cat ${path}` }, work, id));
            decisions.push(answer.decision);
            emit({
              type: "tool.start",
              id,
              name: "command",
              input: { command: `cat ${path}`, cwd: work },
              ...sub,
            } as FunnelEvent);
          } else {
            const request = { id, tool: "Read", input: { file_path: path } } as unknown as ApprovalRequest;
            decisions.push(await input.onApproval?.(request));
            emit({ type: "tool.start", id, name: "Read", input: { file_path: path }, ...sub } as FunnelEvent);
          }
          const failed = does.fails?.includes(path);
          emit({
            type: "tool.end",
            id,
            ...(failed ? { error: "No such file" } : { output: "…" }),
            ...sub,
          } as FunnelEvent);
        }
        if (does.asks) await engine.ask(current.id, [{ text: "Which one?", options: [] }]);
        await engine.review(current.id, { asked: [], decided: [], checkYourself: [] });
        const { suggests } = does;
        if (suggests) {
          const name = suggests === "jobs" ? "Jobs" : "Skills";
          engine.suggest(current.id, { section: suggests, ask: "Do you do this often?", how: `${name} can help.` });
        }
        return { text: "Done" };
      });
      const engine: AgentEngine = new AgentEngine(funnel, () => "en", {
        ...PASSES,
        guide: async () => GUIDE,
        suggested: () => allowed,
        ...options,
      });
      engine.attachTools({
        open: (_id, sections = []) => {
          offered.push(sections.map((s) => `${s.section}: ${s.name}`));
          return { url: "http://127.0.0.1:1/mcp", token: "tok" };
        },
        close: () => {},
      });
      const send = async (text: string, now: Does = {}, trial?: RunContext["trial"]) => {
        does = now;
        const first = !current.messages.length;
        const at = "2026-12-23T10:00:00.000Z";
        current = {
          ...current,
          status: "running",
          messages: [...current.messages, { from: "user", text, at, ...(first ? {} : { followUp: true }) }],
        };
        const signal = new AbortController().signal;
        const followUp = first && !current.sessionId ? null : text;
        for await (const e of engine.run({ task: current, project: null, workdir: work, followUp, signal, trial }))
          current = applyEvent(current, e, at);
        const { prompt = "", system = "" } = inputs.at(-1) ?? {};
        return { prompt, system, task: current };
      };
      return { send, offered, decisions, allow: (sections: typeof allowed) => (allowed = sections) };
    };

    it("comes with the instructions, is read without asking, and names the articles under the answer", async () => {
      const { send, decisions } = await start();
      const reads = ["/data/guide/guide.md", "/app/guide/en/restore.md"];
      const { system, prompt, task: done } = await send("How do I put a file back?", { reads });
      expect(system).toContain(told);
      expect(prompt).not.toContain("Note from Tost Work");
      expect(decisions).toEqual(["allow", "allow"]);
      expect(done.activity?.map((a) => [a.kind, a.target])).toEqual([
        ["guide", undefined],
        ["guide", "restore"],
      ]);
      expect(done.messages.at(-1)?.guide).toEqual(["restore"]);
      expect(done).toMatchObject({ status: "done", guideTold: true });
      expect(done.approval).toBeNull();
      expect(done.reviewedAt).toBeTruthy();
    });

    it("names no article whose read failed, though the question was about the app", async () => {
      const { send } = await start();
      const reads = ["/app/guide/en/restore.md", "/app/guide/en/where.md"];
      const { task: done } = await send("How do I put a file back?", { reads, fails: [reads[0] as string] });
      expect(done.messages.at(-1)?.guide).toEqual(["where"]);
      const { task: none } = await (await start()).send("How do I put a file back?", { reads, fails: reads });
      expect(none.messages.at(-1)).not.toHaveProperty("guide");
      expect(none.activity?.map((a) => [a.kind, a.target])).toEqual([["guide", undefined]]);
    });

    it("counts what a subagent reads of it, and not the subagent's other steps", async () => {
      const { send } = await start();
      const reads = ["/app/guide/en/restore.md", "/w/notes.txt"];
      const { task: done } = await send("How do I put a file back?", { reads, helper: true, suggests: "jobs" });
      expect(done.messages.at(-1)?.guide).toEqual(["restore"]);
      expect(done.activity?.map((a) => a.kind)).toEqual(["guide"]);
      expect(done.suggestion).toBeUndefined();
    });

    it("is told once to a conversation from before it, and not again", async () => {
      const { send } = await start({ sessionId: "old" });
      const first = await send("How do I put a file back?");
      expect(first.prompt).toMatch(/^How do I put a file back\?\n\nNote from Tost Work: from this message on/);
      expect(first.prompt).toContain(told);
      expect(await send("Thanks")).toMatchObject({ prompt: "Thanks" });
    });

    it("never breaks a task when it can't be written", async () => {
      const { send } = await start({}, { guide: () => Promise.reject(new Error("EACCES")) });
      const { system, task: done } = await send("Write the proposal");
      expect(system).not.toContain("When the user asks about Tost Work itself");
      expect(done.status).toBe("done");
      expect(done.guideTold).toBeUndefined();
    });

    it("puts a suggested section on the task as the run ends, once for the whole task", async () => {
      const { send, offered } = await start();
      const first = await send("Write this month's summary", { suggests: "jobs" });
      expect(offered[0]).toEqual(["jobs: Jobs", "skills: Skills"]);
      expect(first.task.suggestion).toEqual({
        section: "jobs",
        ask: "Do you do this often?",
        how: "Jobs can help.",
      });
      const second = await send("And shorter", { suggests: "skills" });
      expect(offered[1]).toEqual([]);
      expect(second.task.suggestion?.section).toBe("jobs");
    });

    it("suggests nothing when the settings don't allow it, also when they changed while it worked", async () => {
      const off = await start();
      off.allow([]);
      expect((await off.send("Write it", { suggests: "jobs" })).task.suggestion).toBeUndefined();
      const skills = await start();
      skills.allow(["skills"]);
      expect((await skills.send("Write it", { suggests: "jobs" })).task.suggestion).toBeUndefined();
      let calls = 0;
      const meanwhile = await start({}, { suggested: () => (calls++ ? [] : ["jobs"]) });
      expect((await meanwhile.send("Write it", { suggests: "jobs" })).task.suggestion).toBeUndefined();
      expect(meanwhile.offered[0]).toEqual(["jobs: Jobs"]);
    });

    it("suggests nothing on a job's run, in a trial, or while it waits for the user", async () => {
      const job = await start({ jobId: "j1" });
      expect((await job.send("Write it", { suggests: "jobs" })).task.suggestion).toBeUndefined();
      expect(job.offered[0]).toEqual([]);
      const trial = await start();
      const skill = { id: "x", title: "X", description: "", steps: "Do it", folder: "/skills/x" };
      const tried = await trial.send("Write it", { suggests: "jobs" }, { skill });
      expect(tried.task.suggestion).toBeUndefined();
      expect(tried.system).not.toContain(told);
      expect(trial.offered[0]).toEqual([]);
      const asking = await start();
      const waiting = await asking.send("Write it", { suggests: "jobs", asks: true });
      expect(waiting.task).toMatchObject({ status: "needs-you" });
      expect(waiting.task.suggestion).toBeUndefined();
    });

    it("suggests nothing after an answer about the app, nor Skills for work that followed one", async () => {
      const about = await start();
      const answered = await about.send("Can it run monthly?", { reads: ["/app/guide/en/jobs.md"], suggests: "jobs" });
      expect(answered.task.suggestion).toBeUndefined();
      const followed = await start();
      const done = await followed.send("Write it", { reads: ["/docs/Skills/voice/SKILL.md"], suggests: "skills" });
      expect(done.task.skillsUsed).toEqual(["voice"]);
      expect(done.task.suggestion).toBeUndefined();
      await followed.send("Again", { suggests: "skills" });
      expect(followed.offered[1]).toEqual(["jobs: Jobs"]);
    });
  });

  /** A conversation of a task with the user's skills, which `state` changes between one message and the next. */
  const skillChat = async (provider: "codex" | "claude") => {
    const work = await mkdtemp(join(tmpdir(), "tw-told-"));
    const model = provider === "claude" ? "claude-sonnet-5-5" : "gpt-6-sol";
    const skill = (id: string, steps: string, updatedAt = "1"): Skill => ({
      id,
      name: id,
      title: `Title of ${id}`,
      description: `Use ${id}`,
      steps,
      files: [],
      folder: `/Docs/Skills/${id}`,
      updatedAt,
    });
    const state = {
      listed: [skill("lists", "- Group by aisle."), skill("letters", "- Sign with the full name.")],
      unreadable: false,
    };
    let current: Task = task({ workdir: work, provider, model });
    const { funnel, inputs } = fakeFunnel(async (_input, emit) => {
      emit({ type: "session", sessionId: "s1" } as FunnelEvent);
      return { text: "" };
    });
    const skills = async () => {
      if (state.unreadable) throw new Error("EIO");
      return state.listed;
    };
    const engine = new AgentEngine(funnel, () => "en", { ...PASSES, skills });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const send = async (followUp: string | null, ...chosen: string[]) => {
      current = { ...current, skills: chosen };
      const signal = new AbortController().signal;
      for await (const e of engine.run({ task: current, project: null, workdir: work, followUp, signal }))
        current = applyEvent(current, e, "2026-12-23T10:00:00.000Z");
      return inputs.at(-1)?.prompt ?? "";
    };
    return { state, skill, inputs, send, told: () => current.skillsTold };
  };

  it.each(["codex", "claude"] as const)(
    "tells %s in a follow-up of each skill the user chose since, once, and when one is edited",
    async (provider) => {
      const { state, skill, inputs, send, told } = await skillChat(provider);
      await send(null);
      expect(inputs[0]?.system).not.toContain("the user chose the skill");
      const first = await send("Eggs, milk", "lists");
      expect(first).toMatch(/^Eggs, milk\n\nNote from Tost Work: from this message on, this applies/);
      expect(first).toContain('the user chose the skill "Title of lists"');
      expect(first).toContain("<skill>\n- Group by aisle.\n</skill>");
      expect(await send("Bread too", "lists")).toBe("Bread too");
      // A folder that can't be read for now says nothing about the choice.
      state.unreadable = true;
      expect(await send("And rice", "lists")).toBe("And rice");
      state.unreadable = false;
      // Nor does the chosen skill alone, when its file can't be read: its folder is still there.
      const all = state.listed;
      state.listed = state.listed.slice(1);
      expect(await send("And tea", "lists")).toBe("And tea");
      expect(told()?.map((s) => s.id)).toEqual(["lists"]);
      state.listed = all;
      expect(await send("And jam", "lists")).toBe("And jam");
      state.listed = [skill("lists", "- Alphabetical.", "2"), ...state.listed.slice(1)];
      expect(await send("Again", "lists")).toContain("<skill>\n- Alphabetical.\n</skill>");
      // One more skill comes beside the first, whose text the conversation has already.
      const second = await send(
        'Now a letter, with [Title of letters](<skill:letters>) and "lists"',
        "lists",
        "letters",
      );
      expect(second).toMatch(/^Now a letter, with the skill "Title of letters" and "lists"\n/);
      expect(second).toContain("beside any skill the user chose before");
      expect(second).toContain("- Sign with the full name.");
      expect(second).not.toContain("- Alphabetical.");
      expect(await send("One more", "lists", "letters")).toBe("One more");
    },
  );

  it.each(["codex", "claude"] as const)(
    "tells %s in a follow-up when the user names a skill again or no longer chooses it, once",
    async (provider) => {
      const { state, skill, send } = await skillChat(provider);
      await send(null);
      expect(await send("Lists, then a letter", "lists", "letters")).toContain("- Sign with the full name.");
      // Named again in a message, the first counts as the last chosen, and the AI hears it once.
      const again = await send("Lists again", "letters", "lists");
      expect(again).toMatch(
        /follow the one named last here, .*: "Title of letters" \(.*letters\), "Title of lists" \(.*lists\)\.$/,
      );
      expect(await send("One more", "letters", "lists")).toBe("One more");
      // Also beside one it hears of only now, whose text comes with the message.
      state.listed = [...state.listed, skill("tone", "- Plain words.", "1")];
      const both = await send("Tone, then letters", "lists", "tone", "letters");
      expect(both).toContain("- Plain words.");
      expect(both).toMatch(/"Title of lists" \(.*\), "Title of tone" \(.*\), "Title of letters" \(/);
      // While one of them can't be read the order isn't told whole, so it's told again once it can.
      const whole = state.listed;
      state.listed = state.listed.filter((s) => s.id !== "letters");
      expect(await send("Lists last", "tone", "letters", "lists")).toMatch(
        /: "Title of tone" \(.*\), "Title of lists"/,
      );
      // Nor does going back to the order from before hide that the one told since was another.
      expect(await send("Letters last", "tone", "lists", "letters")).toBe("Letters last");
      expect(await send("Tone last", "lists", "letters", "tone")).toMatch(/: "Title of lists" \(.*\), "Title of tone"/);
      state.listed = whole;
      const order = /: "Title of tone" \(.*\), "Title of letters" \(.*\), "Title of lists"/;
      expect(await send("And now", "tone", "letters", "lists")).toMatch(order);
      expect(await send("Once", "tone", "letters", "lists")).toBe("Once");
      expect(await send("Without lists", "tone", "letters")).toContain(
        'you don\'t have to follow these skills the user had chosen: "lists"',
      );
      expect(await send("Last", "tone", "letters")).toBe("Last");
    },
  );

  it("doesn't put a chosen skill on the task when the run fails before the conversation has it", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-undelivered-"));
    const { funnel } = fakeFunnel(async () => {
      throw new Error("offline");
    });
    const lists = { id: "lists", name: "lists", title: "Lists", description: "", steps: "- By aisle.", files: [] };
    const skills = async (): Promise<Skill[]> => [{ ...lists, folder: "/Docs/Skills/lists", updatedAt: "1" }];
    const engine = new AgentEngine(funnel, () => "en", { ...PASSES, skills });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const run = { task: task({ workdir: work, skills: ["lists"] }), project: null, workdir: work, followUp: null };
    const seen: string[] = [];
    for await (const e of engine.run({ ...run, signal: new AbortController().signal })) seen.push(e.type);
    expect(seen).not.toContain("chosen");
  });

  it.each(["codex", "claude"] as const)(
    "tells %s in a follow-up when the project's own instructions changed, once",
    async (provider) => {
      const work = await mkdtemp(join(tmpdir(), "tw-project-told-"));
      const model = provider === "claude" ? "claude-sonnet-5-5" : "gpt-6-sol";
      const { funnel, inputs } = fakeFunnel(async (_input, emit) => {
        emit({ type: "session", sessionId: "s1" } as FunnelEvent);
        return { text: "" };
      });
      const engine = new AgentEngine(funnel, () => "en", { ...PASSES, leavesFolderOut: async () => true });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      let project = { id: "p1", name: "Alpi", description: "", folder: work, instructions: "No VAT.", createdAt: "" };
      let current: Task = task({ workdir: work, projectId: "p1", provider, model });
      const send = async (followUp: string | null) => {
        const signal = new AbortController().signal;
        for await (const e of engine.run({ task: current, project, workdir: work, followUp, signal }))
          current = applyEvent(current, e, "2026-12-23T10:00:00.000Z");
        return inputs.at(-1)?.prompt ?? "";
      };
      await send(null);
      expect(await send("Shorter")).toBe("Shorter");
      project = { ...project, instructions: "With VAT." };
      const changed = await send("Again");
      expect(changed).toContain("the user changed the project's instructions");
      expect(changed).toContain("The project's instructions:\nWith VAT.");
      expect(await send("Shorter still")).toBe("Shorter still");
      await writeFile(join(work, "CLAUDE.md"), "Codeword: heron.\n");
      expect(await send("One more")).toContain("Codeword: heron.");
      // A file that can't be read for now isn't one the user removed. A link to itself fails for whoever runs the test.
      if (process.platform !== "win32") {
        await rm(join(work, "CLAUDE.md"));
        await symlink(join(work, "CLAUDE.md"), join(work, "CLAUDE.md"));
        expect(await send("Two more")).toBe("Two more");
        await rm(join(work, "CLAUDE.md"));
        await writeFile(join(work, "CLAUDE.md"), "Codeword: heron.\n");
        expect(await send("Three more")).toBe("Three more");
      }
      await rm(join(work, "CLAUDE.md"));
      project = { ...project, instructions: "" };
      expect(await send("Go on")).toContain("the user removed the project's instructions");
      // A task from before doesn't say what it was told, so its next run only records it.
      const { projectTold: _unknown, ...before } = current;
      current = before;
      project = { ...project, instructions: "New." };
      expect(await send("From before")).toBe("From before");
      expect(current.projectTold).toBeTruthy();
    },
  );

  it("names in a follow-up each skill one command read, when one of them is off now", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-off-"));
    const skill = (id: string, place: Partial<Skill> = {}): Skill => ({
      id,
      name: id,
      title: `Title of ${id}`,
      description: `Use ${id}`,
      steps: "",
      files: [],
      folder: `/Docs/Skills/${id}`,
      updatedAt: "",
      ...place,
    });
    const project = { id: "p1", name: "Alpi", description: "", folder: work, instructions: "", createdAt: "" };
    const run = async (
      listed: Skill[],
      from: Task,
      followUp: string | null,
      script: Parameters<typeof fakeFunnel>[0],
    ) => {
      const { funnel, inputs } = fakeFunnel(script);
      const engine = new AgentEngine(funnel, () => "en", { ...PASSES, documents, skills: async () => listed });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      let after = from;
      for await (const e of engine.run({
        task: from,
        project,
        workdir: work,
        followUp,
        signal: new AbortController().signal,
      }))
        after = applyEvent(after, e, "2026-12-20T10:00:00Z");
      return { after, prompt: inputs[0]?.prompt ?? "" };
    };
    const first = await run(
      [skill("minutes"), skill("brand")],
      task({ workdir: work, provider: "claude", model: "claude-sonnet-5-5", sessionId: "s1" }),
      null,
      async (_input, emit) => {
        emit({
          type: "tool.start",
          id: "b1",
          name: "Bash",
          input: { command: "cat /Docs/Skills/minutes/SKILL.md /Docs/Skills/brand/SKILL.md" },
        });
        return { text: "" };
      },
    );
    expect(first.after.skillsUsed).toEqual(["minutes", "brand"]);
    const next = await run([skill("minutes"), skill("brand", { off: ["p1"] })], first.after, "Shorter", async () => ({
      text: "",
    }));
    expect(next.prompt).toContain('- the skill "Title of brand" (/Docs/Skills/brand/SKILL.md)');
  });

  it("keeps a chosen skill whose SKILL.md can't be read, and gives the choice back once its folder is gone", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-off-"));
    const root = join(work, "Skills");
    const folder = new SkillFolder(root, async () => {});
    const made = await folder.create("Proposals");
    const file = join(root, made.id, "SKILL.md");
    const project = { id: "p1", name: "Alpi", description: "", folder: work, instructions: "", createdAt: "" };
    const skillEvents = async () => {
      const { funnel, inputs } = fakeFunnel(async () => ({ text: "" }));
      const engine = new AgentEngine(funnel, () => "en", {
        ...PASSES,
        documents,
        skills: () => folder.list(),
        skillGone: (id) => folder.gone(id),
      });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      const events: EngineEvent[] = [];
      for await (const e of engine.run({
        task: task({
          workdir: work,
          sessionId: "s1",
          skills: [made.id],
          skillsChosen: [made.id],
          skillsUsed: [made.id],
        }),
        project,
        workdir: work,
        followUp: "Shorter",
        signal: new AbortController().signal,
      }))
        events.push(e);
      return { prompt: inputs[0]?.prompt, events: events.filter((e) => e.type === "chosen" || e.type === "skillOff") };
    };
    // A SKILL.md the app can't read for now, as one a sync client holds: the list leaves it out, but it isn't gone.
    await chmod(file, 0o000);
    try {
      expect(await skillEvents()).toEqual({ prompt: "Shorter", events: [] });
    } finally {
      await chmod(file, 0o644);
    }
    await rm(join(root, made.id), { recursive: true });
    expect((await skillEvents()).events).toEqual([{ type: "skillOff", skill: made.id }]);
  });

  it("keeps the choice and adds no note when the skills can't be listed", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-off-"));
    const { funnel, inputs } = fakeFunnel(async () => ({ text: "" }));
    const engine = new AgentEngine(funnel, () => "en", {
      ...PASSES,
      documents,
      skills: async () => {
        throw new Error("EACCES");
      },
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const events: EngineEvent[] = [];
    for await (const e of engine.run({
      task: task({ workdir: work, sessionId: "s1", skills: ["proposals"], skillsChosen: ["proposals"] }),
      project: { id: "p1", name: "Alpi", description: "", folder: work, instructions: "", createdAt: "" },
      workdir: work,
      followUp: "Make it shorter",
      signal: new AbortController().signal,
    }))
      events.push(e);
    expect(inputs[0]?.prompt).toBe("Make it shorter");
    expect(events.filter((e) => e.type === "skillOff")).toEqual([]);
  });

  it("keeps a guide switched off when the skills can't be listed, and leaves out every guide when that can't be told", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-skills-"));
    const project = { id: "p1", name: "Alpi", description: "", folder: work, instructions: "", createdAt: "" };
    const systemWith = async (guidesOff: () => Promise<string[]>) => {
      const { funnel, inputs } = fakeFunnel(async () => ({ text: "" }));
      const engine = new AgentEngine(funnel, () => "en", {
        ...PASSES,
        documents,
        skills: async () => {
          throw new Error("EACCES");
        },
        guidesOff,
      });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      for await (const _ of engine.run({
        task: task({ workdir: work }),
        project,
        workdir: work,
        followUp: null,
        signal: new AbortController().signal,
      }));
      return inputs[0]?.system ?? "";
    };
    expect(await systemWith(async () => ["pdf"])).toContain(
      "switched off these guides in this project: /app/skills/pdf/SKILL.md.",
    );
    const unknown = await systemWith(async () => {
      throw new Error("Tost Work can't read which projects your skills are on in");
    });
    for (const kind of ["word", "excel", "powerpoint", "pdf", "email"])
      expect(unknown).toMatch(
        new RegExp(`switched off these guides in this project: [^\\n]*/app/skills/${kind}/SKILL\\.md`),
      );
  });

  it("refuses a file outside the task's folder", async () => {
    const work = await mkdtemp(join(tmpdir(), "tw-pdf-"));
    const elsewhere = await mkdtemp(join(tmpdir(), "tw-pdf-out-"));
    await writeFile(join(elsewhere, "Other.docx"), "x");
    let error = "";
    const { funnel } = fakeFunnel(async () => {
      error = await engine.makePdf("t1", join(elsewhere, "Other.docx")).then(
        () => "",
        (e: Error) => e.message,
      );
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "it", { ...PASSES, documents });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const signal = new AbortController().signal;
    for await (const _ of engine.run({
      task: task({ workdir: work }),
      project: null,
      workdir: work,
      followUp: null,
      signal,
    }));
    expect(error).toMatch(/outside the task folder/);
  });
});

describe("deletesFiles", () => {
  it("says in plain words that the network is down, at once when the computer is offline", async () => {
    const { funnel, inputs } = fakeFunnel(async () => ({ text: "" }));
    const offline = new AgentEngine(funnel, () => "it", { ...PASSES, online: () => false });
    offline.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const runs = offline.run({
      task: task(),
      project: null,
      workdir: "/w",
      followUp: null,
      signal: new AbortController().signal,
    });
    await expect(runs[Symbol.asyncIterator]().next()).rejects.toThrow(/non riesce a raggiungere ChatGPT/);
    expect(inputs).toHaveLength(0);

    // Online, a CLI's own network error is put the same way, and any other error keeps the CLI's words.
    const { run, seen } = setup(async () => {
      throw new Error("API Error: Connection refused (ECONNREFUSED)");
    });
    await run();
    expect(seen.at(-1)).toMatchObject({ type: "failed", error: expect.stringMatching(/Controlla la connessione/) });
    const other = setup(async () => {
      throw new Error("model not found");
    });
    await other.run();
    expect(other.seen.at(-1)).toEqual({ type: "failed", error: "model not found" });

    // A connection that drops during the run doesn't hide another reason.
    let online = true;
    const { funnel: dropping } = fakeFunnel(async () => {
      online = false;
      throw new Error("model not found");
    });
    const engine = new AgentEngine(dropping, () => "it", { ...PASSES, online: () => online });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const events: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({ task: task(), project: null, workdir: "/w", followUp: null, signal }))
      events.push(e);
    expect(events.at(-1)).toEqual({ type: "failed", error: "model not found" });
  });

  it("tells network errors from the rest", () => {
    expect(isNetworkError("workspace routing discovery failed")).toBe(true);
    expect(isNetworkError("stream disconnected before completion: error sending request")).toBe(true);
    expect(isNetworkError("getaddrinfo ENOTFOUND api.anthropic.com")).toBe(true);
    expect(isNetworkError("You've hit your usage limit")).toBe(false);
    expect(isNetworkError("The network folder is read-only")).toBe(false);
  });

  it("tells a sign-in that no longer works from the rest, by the CLIs' own words", () => {
    // Claude Code 2.1.339: the text of Tost's failed task (#362), and the others it gives when its login stops working.
    for (const message of [
      "Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs",
      "Failed to authenticate: your claude.ai login expired.",
      "Failed to authenticate: OAuth session expired and could not be refreshed",
      "Failed to authenticate: OAuth token revoked. Please log in again or contact your administrator.",
      'Failed to authenticate. API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"OAuth token has expired. Please obtain a new token or refresh your existing token."}}',
      "Not logged in · Please run /login",
      "Login expired · Please run /login",
      // Codex 0.166.0.
      "Your access token could not be refreshed because your refresh token has expired. Please log out and sign in again.",
      "Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again.",
      "Your access token could not be refreshed. Please log out and sign in again.",
      "Your authentication session could not be refreshed automatically. Please log out and sign in again.",
      "unexpected status 401 Unauthorized: Missing bearer or basic authentication in header, url: https://chatgpt.com/backend-api/codex/responses",
    ])
      expect(isSignInError(message), message).toBe(true);
    // Claude Code passes the API's status on, and cli-funnel marks a CLI that exited saying it isn't signed in.
    expect(isSignInError("Claude Code failed (error_during_execution).", "401")).toBe(true);
    expect(isSignInError("codex exited (1) without a result. Not logged in", "not-logged-in")).toBe(true);

    for (const message of [
      // A refresh another process is doing: it passes in a minute, and signing in again isn't needed.
      "Failed to refresh OAuth token: another Claude Code process is refreshing it or exited mid-refresh. This is usually transient; retry in a minute, and if it persists close other Claude Code processes or sign in again",
      "Failed to authenticate through the broker: ClientAssertionCredential: clientId is a required parameter.",
      "API Error: 400 duplicate tool_use ID in conversation history.",
      "API Error: 529 Overloaded",
      "unexpected status 429 Too Many Requests: rate limit reached",
      "unexpected status 4010: no such status",
      "You've hit your usage limit. Upgrade to Pro or try again later.",
      "API Error: Connection refused (ECONNREFUSED)",
      "The login page in the task's folder couldn't be read",
      "model not found",
    ])
      expect(isSignInError(message), message).toBe(false);
    expect(isSignInError("API Error: 429 rate_limit_error", "429")).toBe(false);
    expect(isSignInError("Claude Code failed (error_max_turns).", "cli-failed")).toBe(false);
  });

  it("says the AI needs a new sign-in, and marks it, when a run fails on an expired login", async () => {
    const expired =
      "Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs";
    const heard: [string, boolean][] = [];
    const engineFor = (script: Script) => {
      const { funnel } = fakeFunnel(script);
      const engine = new AgentEngine(funnel, () => "en", {
        ...PASSES,
        signIn: (provider, works) => heard.push([provider, works]),
        courseKey: () => ({ key: "sk-ant-test", vendor: "anthropic" }),
      });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      return engine;
    };
    const runOn = async (engine: AgentEngine, t: Task) => {
      const events: EngineEvent[] = [];
      const signal = new AbortController().signal;
      for await (const e of engine.run({ task: t, project: null, workdir: "/w", followUp: null, signal }))
        events.push(e);
      return events.at(-1);
    };
    const failing = engineFor(async () => {
      throw new Error(expired);
    });
    expect(await runOn(failing, task({ provider: "claude", auth: "account" }))).toEqual({
      type: "failed",
      error: "Your Claude sign-in has expired. Sign in again in Settings, then send the task again.",
      signIn: "claude",
    });
    expect(heard).toEqual([["claude", false]]);

    // Codex says it its own way, and the message names ChatGPT.
    const codex = engineFor(async () => {
      throw new Error("Your access token could not be refreshed. Please log out and sign in again.");
    });
    expect(await runOn(codex, task())).toMatchObject({ type: "failed", signIn: "codex" });
    expect(heard.at(-1)).toEqual(["codex", false]);

    // On the course key the same words aren't about a sign-in: they stay as the CLI wrote them, and no AI is marked.
    heard.length = 0;
    expect(await runOn(failing, task({ provider: "claude", auth: "key" }))).toEqual({ type: "failed", error: expired });
    expect(heard).toEqual([]);

    // Any other failure says nothing about the sign-in, and a run that works clears the mark.
    const other = engineFor(async () => {
      throw new Error("model not found");
    });
    expect(await runOn(other, task({ provider: "claude" }))).toEqual({ type: "failed", error: "model not found" });
    expect(heard).toEqual([]);
    const works = engineFor(async () => ({ text: "Done." }));
    expect(await runOn(works, task({ provider: "claude" }))).toEqual({ type: "done" });
    expect(heard).toEqual([["claude", true]]);
  });

  it("says the AI isn't signed in yet, without marking it expired, when it has no sign-in to expire", async () => {
    const heard: [string, boolean][] = [];
    const engineFor = (signedIn: boolean | null, language: "en" | "it" = "en") => {
      const { funnel } = fakeFunnel(async () => {
        throw Object.assign(new Error("codex exited (1) without a result. Not logged in"), { code: "not-logged-in" });
      });
      const engine = new AgentEngine(funnel, () => language, {
        ...PASSES,
        signIn: (provider, works) => heard.push([provider, works]),
        signedIn: async () => signedIn,
      });
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      return engine;
    };
    const runOn = async (engine: AgentEngine) => {
      const events: EngineEvent[] = [];
      const signal = new AbortController().signal;
      for await (const e of engine.run({ task: task(), project: null, workdir: "/w", followUp: null, signal }))
        events.push(e);
      return events.at(-1);
    };
    expect(await runOn(engineFor(false))).toEqual({
      type: "failed",
      error: "You are not signed in to ChatGPT yet. Sign in under Settings > AI accounts, then send the task again.",
      signIn: "codex",
    });
    expect(await runOn(engineFor(false, "it"))).toMatchObject({
      error: "Non hai ancora effettuato l'accesso a ChatGPT. Accedi da Impostazioni > Account AI, poi invia di nuovo.",
    });
    expect(heard).toEqual([]);
    // A stored login that a run refuses has expired, and a check that fails proves nothing, so both say so as before.
    for (const signedIn of [true, null])
      expect(await runOn(engineFor(signedIn))).toMatchObject({ error: expect.stringMatching(/has expired/) });
    expect(heard).toEqual([
      ["codex", false],
      ["codex", false],
    ]);
  });

  it("counts as stopped, not failed, when Stop comes while the CLI is asked about its login", async () => {
    const stop = new AbortController();
    const { funnel } = fakeFunnel(async () => {
      throw Object.assign(new Error("Not logged in"), { code: "not-logged-in" });
    });
    const engine = new AgentEngine(funnel, () => "en", {
      ...PASSES,
      signedIn: async () => {
        stop.abort();
        return false;
      },
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const events: EngineEvent[] = [];
    for await (const e of engine.run({
      task: task(),
      project: null,
      workdir: "/w",
      followUp: null,
      signal: stop.signal,
    }))
      events.push(e);
    expect(events.at(-1)).toEqual({ type: "stopped" });
  });

  it("tells a plan's usage limit from the rest, by the CLIs' own words", () => {
    for (const message of [
      // Codex 0.166.0, with the curly apostrophe it prints and the straight one.
      "You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 5:55 PM.",
      "You've hit your usage limit. To get more access now, send a request to your admin or try again at Dec 22nd, 2026 9:05 AM.",
      // Claude Code 2.1.339.
      "You've hit your limit · resets 5pm (Europe/Rome)",
      "Claude AI usage limit reached|1766246400",
      "Usage limit reached",
    ])
      expect(isLimitError(message), message).toBe(true);
    for (const message of [
      "Context limit reached",
      "Your group's usage limit is set to $0",
      "API Error: 529 Overloaded",
      "model not found",
    ])
      expect(isLimitError(message), message).toBe(false);
  });

  it("reads the reset time Codex writes after its usage limit, in the computer's time zone", () => {
    const now = new Date(2026, 11, 20, 14, 0);
    expect(codexResetAt("You’ve hit your usage limit. Upgrade to Pro or try again at 5:55 PM.", now)).toEqual(
      new Date(2026, 11, 20, 17, 55),
    );
    expect(codexResetAt("You've hit your usage limit or try again at 12:05 AM.", now)).toEqual(
      new Date(2026, 11, 20, 0, 5),
    );
    expect(codexResetAt("You've hit your usage limit or try again at Dec 22nd, 2026 9:05 AM.", now)).toEqual(
      new Date(2026, 11, 22, 9, 5),
    );
    expect(codexResetAt("You've hit your usage limit or try again at Jan 1st, 2027 12:30 PM.", now)).toEqual(
      new Date(2027, 0, 1, 12, 30),
    );
    expect(codexResetAt("You've hit your usage limit. Upgrade to Plus to continue using Codex.", now)).toBeUndefined();
    expect(codexResetAt("try again at 25:99 PM", now)).toBeUndefined();
  });

  /** An engine whose runs follow `script`, in `language`, with a course key for the runs that use one. */
  const engineFor = (script: Script, language: "en" | "it" = "en") => {
    const { funnel } = fakeFunnel(script);
    const engine = new AgentEngine(funnel, () => language, {
      ...PASSES,
      courseKey: () => ({ key: "sk-ant-test", vendor: "anthropic" }),
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    return engine;
  };
  /** The last event of a run of `t`. */
  const runOn = async (engine: AgentEngine, t: Task) => {
    const events: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({ task: t, project: null, workdir: "/w", followUp: null, signal })) events.push(e);
    return events.at(-1);
  };

  it("says in the app's language that the AI's plan hit its limit, and when it frees up", async () => {
    // On a whole minute and at least one away, so it isn't past by the time the run reads it.
    const soon = new Date();
    soon.setMinutes(soon.getMinutes() + 2, 0, 0);
    const later = new Date(soon.getFullYear(), soon.getMonth(), soon.getDate() + 3, 9, 5);
    const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const codexText =
      "You’ve hit your usage limit. Upgrade to Pro (https://chatgpt.com/explore/pro), visit https://chatgpt.com/settings/usage to purchase more credits or try again at 5:55 PM.";

    // Codex: cli-funnel's limit event, with the reset time from Codex's snapshot. None of Codex's words show.
    const codex = engineFor(async (_input, emit) => {
      emit({ type: "limit", kind: "quota", detail: "Codex usage limit reached.", resetAt: later.toISOString() });
      throw new Error(codexText);
    });
    const failed = await runOn(codex, task());
    const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" }).format(later);
    expect(failed).toEqual({
      type: "failed",
      error: `Your ChatGPT plan has reached its usage limit, which resets on ${day} at 09:05. Send the task again after that.`,
      hold: { why: "limit", until: later.toISOString() },
    });

    // Claude: its rate-limit event comes first, then the result's error. Today's reset shows only the time.
    const claude = engineFor(async (_input, emit) => {
      emit({ type: "limit", kind: "rate", detail: "Claude session limit reached.", resetAt: soon.toISOString() });
      emit({ type: "limit", kind: "rate", detail: "You've hit your limit · resets 5pm (Europe/Rome)" });
      throw Object.assign(new Error("You've hit your limit · resets 5pm (Europe/Rome)"), { code: "429" });
    }, "it");
    const claudeFailed = await runOn(claude, task({ provider: "claude" }));
    // A reset that is still today reads as a time; one past midnight names the day.
    const sameDay = soon.getDate() === new Date().getDate();
    expect(claudeFailed).toMatchObject({ type: "failed" });
    expect((claudeFailed as { error: string }).error).toMatch(
      sameDay
        ? `Il tuo piano Claude ha raggiunto il limite di utilizzo, che si azzera alle ${hhmm(soon)}. Riprova dopo quell'orario.`
        : /^Il tuo piano Claude ha raggiunto il limite di utilizzo, che si azzera [a-zì]+ \d+ [a-z]+ alle /,
    );

    // Without a limit event, Codex's own words are enough, and the time it names is read from them.
    const month = new Intl.DateTimeFormat("en-US", { month: "short" }).format(later);
    const wordsOnly = engineFor(async () => {
      throw new Error(
        `You’ve hit your usage limit. Upgrade to Pro or try again at ${month} ${later.getDate()}th, ${later.getFullYear()} 9:05 AM.`,
      );
    });
    expect(await runOn(wordsOnly, task())).toEqual({
      type: "failed",
      error: `Your ChatGPT plan has reached its usage limit, which resets on ${day} at 09:05. Send the task again after that.`,
      hold: { why: "limit", until: later.toISOString() },
    });

    // No reset time at all: the sentence says to try later.
    const noTime = engineFor(async (_input, emit) => {
      emit({ type: "limit", kind: "quota", detail: "Claude Code hit a rate limit." });
      throw new Error("Usage limit reached");
    });
    expect(await runOn(noTime, task({ provider: "claude" }))).toEqual({
      type: "failed",
      error: "Your Claude plan has reached its usage limit. Send the task again once it resets.",
      hold: { why: "limit" },
    });

    // A reset time already past says nothing about when.
    const past = engineFor(async (_input, emit) => {
      emit({ type: "limit", kind: "rate", detail: "x", resetAt: new Date(Date.now() - 60_000).toISOString() });
      throw new Error("Usage limit reached");
    });
    expect(await runOn(past, task({ provider: "claude" }))).toEqual({
      type: "failed",
      error: "Your Claude plan has reached its usage limit. Send the task again once it resets.",
      hold: { why: "limit" },
    });

    // On the course key a limit is the key's, not a plan's: the words stay as the CLI wrote them.
    expect(await runOn(noTime, task({ provider: "claude", auth: "key" }))).toEqual({
      type: "failed",
      error: "Usage limit reached",
    });
  });

  it("says a model that needs usage credits needs them, instead of telling to wait for a reset", async () => {
    // Recorded by cli-funnel from Claude Code 2.1.283: the 429 result comes as a quota limit, then the error.
    const credits =
      "Fable 5.1 requires usage credits. Switch to another model, or manage usage credits at claude.ai/settings/usage?from=cc_cli_limit_message, to continue.";
    const script: Script = async (_input, emit) => {
      emit({ type: "limit", kind: "quota", detail: credits });
      throw Object.assign(new Error(credits), { code: "429" });
    };
    expect(await runOn(engineFor(script), task({ provider: "claude" }))).toEqual({
      type: "failed",
      error:
        "This model requires usage credits on your Claude plan. Choose another model or add credits to your Claude account, then send the task again.",
    });
    expect(await runOn(engineFor(script, "it"), task({ provider: "claude" }))).toEqual({
      type: "failed",
      error:
        "Questo modello richiede crediti di utilizzo sul tuo piano Claude. Scegli un altro modello oppure aggiungi crediti al tuo account Claude, poi invia di nuovo.",
    });
  });

  it("keeps an unrelated error's words when a limit was reported earlier in the run", async () => {
    // Codex reports a rate limit it is going to retry, and the retry then fails for another reason.
    const engine = engineFor(async (_input, emit) => {
      emit({ type: "limit", kind: "rate", detail: "Rate limit reached for requests. Retrying in 2s." });
      throw new Error("Bad request: the model gpt-x does not exist");
    });
    expect(await runOn(engine, task())).toEqual({
      type: "failed",
      error: "Bad request: the model gpt-x does not exist",
    });
  });

  it("reads Claude Code's own reset time when no limit event gave one", async () => {
    const soon = new Date();
    soon.setMinutes(0, 0, 0);
    soon.setHours(soon.getHours() + 2);
    const hour = soon.getHours();
    const clock = `${hour % 12 || 12}${hour < 12 ? "am" : "pm"}`;
    const text = `You've hit your limit · resets ${clock}`;
    const engine = engineFor(async (_input, emit) => {
      emit({ type: "limit", kind: "rate", detail: text });
      throw Object.assign(new Error(text), { code: "429" });
    });
    const failed = (await runOn(engine, task({ provider: "claude" }))) as { type: string; error: string };
    expect(failed.type).toBe("failed");
    expect(failed.error).toMatch(/^Your Claude plan has reached its usage limit, which resets (at|on .+ at) /);
    expect(failed.error).toContain(`${String(hour).padStart(2, "0")}:00`);
  });

  it("reads the reset time Claude Code writes after its limit, in the zone it names", () => {
    const winter = new Date(Date.UTC(2026, 11, 20, 10, 0));
    expect(claudeResetAt("You've hit your limit · resets 5pm (Europe/Rome)", winter)).toEqual(
      new Date(Date.UTC(2026, 11, 20, 16, 0)),
    );
    expect(claudeResetAt("You've hit your limit · resets 5:30pm (America/New_York)", winter)).toEqual(
      new Date(Date.UTC(2026, 11, 20, 22, 30)),
    );
    expect(claudeResetAt("You've hit your limit · resets 12am (UTC)", winter)).toEqual(
      new Date(Date.UTC(2026, 11, 21, 0, 0)),
    );
    // Summer time in Rome, and a time already past today, which is tomorrow's.
    expect(
      claudeResetAt("You've hit your limit · resets 5pm (Europe/Rome)", new Date(Date.UTC(2026, 6, 1, 8))),
    ).toEqual(new Date(Date.UTC(2026, 6, 1, 15, 0)));
    expect(
      claudeResetAt("You've hit your limit · resets 1am (Europe/Rome)", new Date(Date.UTC(2026, 11, 20, 20))),
    ).toEqual(new Date(Date.UTC(2026, 11, 21, 0, 0)));
    // Without a zone the time is the computer's.
    const now = new Date(2026, 11, 20, 14, 0);
    expect(claudeResetAt("You've hit your limit · resets 5pm", now)).toEqual(new Date(2026, 11, 20, 17, 0));
    expect(claudeResetAt("You've hit your limit · resets 9:15am", now)).toEqual(new Date(2026, 11, 21, 9, 15));
    // Older versions wrote the reset as Unix seconds.
    expect(claudeResetAt("Claude AI usage limit reached|1766246400", now)).toEqual(new Date(1766246400 * 1000));
    // A zone that doesn't exist, and a time that isn't one, give no time.
    expect(claudeResetAt("You've hit your limit · resets 5pm (Mars/Olympus)", now)).toBeUndefined();
    expect(claudeResetAt("You've hit your limit · resets 13pm", now)).toBeUndefined();
    expect(claudeResetAt("Usage limit reached", now)).toBeUndefined();
  });

  it("finds commands that delete, whatever comes before them", () => {
    for (const command of [
      "rm -rf drafts",
      "cd out && rm old.docx",
      "ls; rmdir empty",
      "find . -name '*.tmp' -delete",
      "find . -name '*.tmp' | xargs rm",
      "find . -exec rm {} +",
      "sudo rm x",
      "del report.docx",
      "Remove-Item old.xlsx",
      "python3 -c 'import os; os.remove(\"a\")'",
      "python3 - <<'PY'\nimport shutil\nshutil.rmtree('drafts')\nPY",
      "node -e \"require('fs').rmSync('x')\"",
      // A quoted command given to a shell runs, and so does a substitution inside double quotes.
      'powershell -Command "Remove-Item x"',
      'echo "$(rm x)"',
      'bash -c "$(rm x)"',
      "bash -c 'rm -rf drafts'",
      'sh -c "cd out && rm old.docx"',
      'cmd /c "del report.docx"',
      "echo `rm x`",
      "bash <<EOF\nrm -rf drafts\nEOF",
      "/bin/sh <<EOF\nrm -rf drafts\nEOF",
      "if test -f old.docx; then rm old.docx; fi",
      'for f in *.tmp; do rm "$f"; done',
      "cat <<EOF > plan.md\n$(rm old.docx)\nEOF",
      "env -i rm x",
      "FOO=1 rm old.docx",
      "env FOO=1 rm x",
      "sudo -u bob rm x",
      "sudo -u www-data rm old.docx",
      "env -C /tmp rm old.docx",
    ])
      expect(deletesFiles(command), command).toBe(true);
  });

  it("finds Windows commands that delete, from Claude Code's PowerShell tool and from Codex", () => {
    // Codex on Windows wraps each command like this.
    const codex = (inner: string) =>
      String.raw`"C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command '${inner}'`;
    const encoded = (text: string) => Buffer.from(text, "utf16le").toString("base64");
    for (const command of [
      "Remove-Item C:\\Users\\me\\proj\\old.docx",
      "remove-item -Recurse -Force drafts",
      "Get-ChildItem *.tmp | Remove-Item",
      "ri old.docx",
      "Get-ChildItem *.tmp | ri",
      "rm old.docx",
      "del old.docx",
      "Del .\\old.docx",
      "erase old.docx",
      "rd /s /q drafts",
      "rmdir drafts",
      "cd out; RI old.docx",
      "[System.IO.File]::Delete('C:\\Users\\me\\proj\\old.docx')",
      "[IO.Directory]::Delete('drafts', $true)",
      "(Get-Item old.docx).Delete()",
      'cmd /c "del old.docx"',
      '"C:\\Windows\\system32\\cmd.exe" /c "rd /s /q drafts"',
      codex("del old.docx"),
      codex("rm old.docx"),
      codex("ri old.docx"),
      codex("Remove-Item old.docx"),
      'powershell -ExecutionPolicy Bypass -Command "del old.docx"',
      `powershell -NoProfile -EncodedCommand ${encoded("ri old.docx")}`,
      `pwsh.exe -enc ${encoded("del old.docx")}`,
    ])
      expect(deletesFiles(command), command).toBe(true);
  });

  it("leaves alone Windows commands that only read or write text", () => {
    const codex = (inner: string) =>
      String.raw`"C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command '${inner}'`;
    const encoded = (text: string) => Buffer.from(text, "utf16le").toString("base64");
    for (const command of [
      codex("Get-ChildItem ."),
      codex('Set-Content -Path note.txt -Value "Scaletta del corso"'),
      "Get-Content programma.md",
      "Write-Output 'Obiettivi del corso'",
      'Set-Content note.txt "rd round"',
      "Get-ChildItem -Recurse | Select-Object Name",
      `powershell -NoProfile -EncodedCommand ${encoded("Get-ChildItem .")}`,
    ])
      expect(deletesFiles(command), command).toBe(false);
  });

  it("leaves alone words inside the text a command writes", () => {
    for (const command of [
      "python3 - <<'PY'\nparas = ['Scaletta del corso', 'rd round']\ndel paras[0]\nPY",
      "echo 'Obiettivi del corso' > note.txt",
      'printf "Programma del primo incontro\\n" >> scaletta.txt',
      "python3 make_docx.py --title 'Corso del 27 ottobre'",
      "cat <<EOF > plan.md\nrm is not run here\nEOF",
      // A script written to a file isn't run by writing it, and a quoted heredoc delimiter keeps $(…) literal.
      "cat > cleanup.sh <<EOF\nrm old.docx\nEOF",
      "cat <<'EOF' > plan.md\n$(rm old.docx)\nEOF",
    ])
      expect(deletesFiles(command), command).toBe(false);
  });

  it("reads a command's words the way the shell does: quotes, paths, joined pieces and call operators", () => {
    const encoded = (text: string) => Buffer.from(text, "utf16le").toString("base64");
    for (const command of [
      // Found in review: each of these passed the check.
      "/bin/rm victim.txt",
      '"rm" victim.txt',
      'r"m" victim.txt',
      '& "ri" victim.txt',
      'Get-ChildItem victim.txt | & "ri"',
      "cmd /c del/q victim.txt",
      'cmd /d /s /c "del victim.txt"',
      String.raw`powershell -WorkingDirectory "C:\Work" -Command "ri victim.txt"`,
      "powershell -en cgBpACAAdgBpAGMAdABpAG0ALgB0AHgAdAA=",
      "Get-ChildItem | ForEach-Object {$_.Delete($true)}",
      // Their neighbours.
      "/usr/bin/rm victim.txt",
      String.raw`\rm victim.txt`,
      "'/bin/rm' victim.txt",
      "command rm victim.txt",
      "env rm victim.txt",
      "sudo rm victim.txt",
      "sudo /bin/rm victim.txt",
      "busybox rm victim.txt",
      "xargs /bin/rm < list.txt",
      "unlink victim.txt",
      "rmdir drafts",
      "find . -name '*.tmp' -delete",
      "find . -exec /bin/rm {} +",
      "git clean -fdx",
      "git -C drafts clean -f",
      "rd /s /q drafts",
      "erase victim.txt",
      "Remove-Item victim.txt",
      "&('Remove-Item') victim.txt",
      "rm.exe victim.txt",
      String.raw`C:\Windows\System32\cmd.exe /c del victim.txt`,
      "cmd /c d^el victim.txt",
      'cmd /c "cd drafts && del victim.txt"',
      'bash -lc "rm victim.txt"',
      "bash <<< 'rm victim.txt'",
      "sudo sh <<<'rm victim.txt'",
      "sudo -u bob sh -c 'rm victim.txt'",
      'pwsh -NoProfile -c "ri victim.txt"',
      'powershell "ri victim.txt"',
      'powershell -Command "& { ri victim.txt }"',
      'iex "ri victim.txt"',
      "[IO.File]::Delete('victim.txt')",
      "(Get-Item victim.txt).Delete($true)",
      "$f.Delete('victim.txt')",
      `powershell -e ${encoded("ri victim.txt")}`,
      `powershell -ec ${encoded("ri victim.txt")}`,
      `powershell -encod ${encoded("ri victim.txt")}`,
      `powershell -EncodedCommand ${encoded("ri victim.txt")}`,
      `cmd /c powershell -enc ${encoded('cmd /c "del victim.txt"')}`,
    ])
      expect(deletesFiles(command), command).toBe(true);
  });

  it("leaves alone code that a command only writes as text", () => {
    for (const command of [
      'Set-Content note.txt "Use [IO.File]::Delete() to delete a file"',
      'echo "run rm -rf to clean"',
      "Add-Content readme.md 'del /q *.tmp removes temp files'",
      "python3 -c \"print('unlink')\"",
      "Write-Output 'Call os.remove(path) or shutil.rmtree(folder)'",
      'Set-Content -Value "(Get-Item x).Delete()" -Path note.txt',
      "echo 'rm'",
      "node -e \"const m = new Map(); m.delete('a')\"",
      'git commit -m "clean up the drafts"',
      "cat <<< 'rm is a command'",
      // The same inside a shell's payload, as Codex on Windows and bash -c send it.
      String.raw`"C:\WINDOWS\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command 'Set-Content note.txt "Use [IO.File]::Delete() to delete a file"'`,
      `bash -c "echo 'Call os.remove(path) to delete' > note.txt"`,
    ])
      expect(deletesFiles(command), command).toBe(false);
    // Code a command runs is still checked.
    for (const command of [
      "powershell -Command \"[IO.File]::Delete('x')\"",
      "python3 -c 'import os; os.unlink(\"a\")'",
      "powershell -Command \"Set-Content note.txt '[IO.File]::Delete() deletes'; ri x\"",
    ])
      expect(deletesFiles(command), command).toBe(true);
  });
});

describe("the folder check", () => {
  /** A task's folder `work` next to a folder `out` that the task may not write to. */
  async function folders() {
    const root = await mkdtemp(join(tmpdir(), "tw-links-"));
    const work = join(root, "work");
    const out = join(root, "out");
    await mkdir(work);
    await mkdir(out);
    return { root, work, out, done: () => rm(root, { recursive: true, force: true }) };
  }

  it("refuses a write through a link whose target isn't there yet", async () => {
    const { work, out, done } = await folders();
    try {
      // Writing to work/link.txt would create out/new.txt.
      await symlink(join(out, "new.txt"), join(work, "link.txt"));
      expect(await outside(work, "link.txt")).toBe(true);
      const write = { id: "1", tool: "Write", input: { file_path: "link.txt", content: "x" } };
      expect(await asCodexRequest(write, work)).toMatchObject({ tool: "file_change" });
      // A link to a missing file inside the folder is refused too: what it points to isn't checked.
      await symlink(join(work, "later.txt"), join(work, "inner.txt"));
      expect(await outside(work, "inner.txt")).toBe(true);
      // A chain of links that ends at a missing file outside.
      await symlink(join(work, "link.txt"), join(work, "chain.txt"));
      expect(await outside(work, "chain.txt")).toBe(true);
      // A folder link that leads nowhere, with a new file under it.
      await symlink(join(out, "gone"), join(work, "gone"));
      expect(await outside(work, join("gone", "new.txt"))).toBe(true);
    } finally {
      await done();
    }
  });

  it("allows a new file in a new subfolder, and a link that resolves inside", async () => {
    const { work, out, done } = await folders();
    try {
      expect(await outside(work, join("sub", "deeper", "new.txt"))).toBe(false);
      expect(await outside(work, "new.txt")).toBe(false);
      await writeFile(join(work, "there.txt"), "x");
      await symlink(join(work, "there.txt"), join(work, "alias.txt"));
      expect(await outside(work, "alias.txt")).toBe(false);
      // A link to a folder outside that exists is resolved and refused, as before.
      await symlink(out, join(work, "away"));
      expect(await outside(work, join("away", "new.txt"))).toBe(true);
      expect(await outside(work, join("..", "out", "new.txt"))).toBe(true);
    } finally {
      await done();
    }
  });

  it("doesn't take an error other than a missing file as allowed", async () => {
    const { work, done } = await folders();
    try {
      // A file used as a folder can't be resolved: that's ENOTDIR, not a missing file.
      await writeFile(join(work, "plain.txt"), "x");
      await expect(outside(work, join("plain.txt", "new.txt"))).rejects.toThrow(/ENOTDIR/);
    } finally {
      await done();
    }
  });
});

const READY: SandboxReadiness = { ready: true, missing: [], distro: null, appArmorRestrictsUserns: null };

describe("the sandbox", () => {
  /** A run on `platform`, with the sandbox check given, returning what reached cli-funnel and the error, if any. */
  async function runOn(
    platform: string,
    provider: "codex" | "claude",
    ready: (provider: "codex" | "claude") => Promise<SandboxReadiness> = async () => READY,
  ) {
    const { funnel, inputs } = fakeFunnel(async () => ({ text: "ok" }));
    const checked: string[] = [];
    const engine = new AgentEngine(funnel, () => "it", {
      ...PASSES,
      platform,
      sandboxReady: (p) => {
        checked.push(p);
        return ready(p);
      },
    });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const signal = new AbortController().signal;
    let error: unknown = null;
    try {
      for await (const _ of engine.run({
        task: task({ provider }),
        project: null,
        workdir: "/w",
        followUp: null,
        signal,
      }));
    } catch (err) {
      error = err;
    }
    return { input: inputs[0], checked, error };
  }

  it("asks every CLI for a sandbox, except Claude Code on Windows, which has none", async () => {
    for (const [platform, provider, sandbox] of [
      ["darwin", "codex", true],
      ["darwin", "claude", true],
      ["linux", "codex", true],
      ["linux", "claude", true],
      ["win32", "codex", true],
      ["win32", "claude", false],
    ] as const) {
      const { input, error } = await runOn(platform, provider);
      expect(error, `${platform} ${provider}`).toBeNull();
      expect(input?.sandbox, `${platform} ${provider}`).toBe(sandbox);
      // Codex runs with no approvals everywhere, in its sandbox; Claude Code asks through its approvals.
      expect(input?.selection.access, `${platform} ${provider}`).toBe(provider === "codex" ? "full" : "supervised");
    }
  });

  it("fails a task at once, saying what's missing, when its sandbox can't start", async () => {
    const missing: SandboxReadiness = {
      ready: false,
      missing: ["socat"],
      distro: { id: "ubuntu", like: ["debian"], name: "Ubuntu", version: "24.04" },
      appArmorRestrictsUserns: true,
    };
    const { input, checked, error } = await runOn("linux", "claude", async () => missing);
    expect(input).toBeUndefined();
    expect(checked).toEqual(["claude"]);
    expect(error).toBeInstanceOf(SandboxNotReady);
    expect((error as SandboxNotReady).readiness).toEqual(missing);
    expect((error as SandboxNotReady).provider).toBe("claude");
    expect((error as SandboxNotReady).say("it")).toMatch(/Claude non può ancora lavorare.*socat non è installato/);

    // Claude Code on Windows runs without a sandbox, so there's nothing to check.
    const windows = await runOn("win32", "claude", async () => missing);
    expect(windows.checked).toEqual([]);
    expect(windows.error).toBeNull();
  });

  it("puts Claude Code's PowerShell commands through the same policy as Bash", async () => {
    expect(await asCodexRequest({ id: "1", tool: "PowerShell", input: { command: "ri old.docx" } }, "/w")).toEqual({
      id: "1",
      tool: "command",
      input: { command: "ri old.docx", shell: "powershell" },
    });
    const decisions: unknown[] = [];
    const { funnel } = fakeFunnel(async (input) => {
      for (const command of ["Remove-Item old.docx", "del old.docx", "Get-ChildItem ."])
        decisions.push(await input.onApproval?.({ id: command, tool: "PowerShell", input: { command } }));
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "it", { platform: "win32" });
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const signal = new AbortController().signal;
    for await (const _ of engine.run({
      task: task({ provider: "claude" }),
      project: null,
      workdir: "/w",
      followUp: null,
      signal,
    }));
    expect(decisions).toEqual([
      expect.objectContaining({ decision: "deny", message: expect.stringMatching(/Don't delete files/) }),
      expect.objectContaining({ decision: "deny", message: expect.stringMatching(/Don't delete files/) }),
      "allow",
    ]);
  });
});

describe("Codex's hook", () => {
  /** An engine for a Codex task in a real folder, whose cards get `decisions` in turn. */
  async function inFolder(script: (engine: AgentEngine, work: string) => Promise<unknown>) {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-hook-")));
    const holder: { engine?: AgentEngine } = {};
    const { funnel } = fakeFunnel(async () => {
      await script(holder.engine as AgentEngine, work);
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    holder.engine = engine;
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const decisions: Decision[] = [];
    const seen: EngineEvent[] = [];
    const go = async () => {
      const signal = new AbortController().signal;
      for await (const e of engine.run({
        task: task({ workdir: work }),
        project: null,
        workdir: work,
        followUp: null,
        signal,
      })) {
        seen.push(e);
        if (e.type === "approval") engine.decide("t1", e.approval.id, decisions.shift() ?? "refuse");
      }
    };
    return { work, decisions, seen, go };
  }

  it("doesn't start a Codex task unless its hook will check each step", async () => {
    const { funnel, inputs } = fakeFunnel(async () => ({ text: "" }));
    const signal = new AbortController().signal;
    const runWith = async (engine: AgentEngine) => {
      engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
      for await (const _ of engine.run({ task: task(), project: null, workdir: "/w", followUp: null, signal }));
    };
    // Without a check, and with one that fails, Codex never starts.
    await expect(runWith(new AgentEngine(funnel, () => "en"))).rejects.toThrow(/ChatGPT tasks cannot start/);
    const failing = new AgentEngine(funnel, () => "it", {
      codexHook: async () => {
        throw new UserError("error.codexHookOff", { detail: "Codex says the hook is untrusted" });
      },
    });
    await expect(runWith(failing)).rejects.toMatchObject({ key: "error.codexHookOff" });
    expect(inputs).toHaveLength(0);
    // The check is given the task's folder, and a Claude task doesn't need it.
    const folders: string[] = [];
    const checked = new AgentEngine(funnel, () => "it", { codexHook: async (w) => void folders.push(w) });
    await runWith(checked);
    checked.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    for await (const _ of checked.run({
      task: task({ provider: "claude" }),
      project: null,
      workdir: "/w",
      followUp: null,
      signal,
    }));
    expect(folders).toEqual(["/w"]);
    expect(inputs).toHaveLength(2);
  });

  it("puts a patch inside a command, a move onto a file and a file's Delete and Add through the same cards", async () => {
    const answers: unknown[] = [];
    const { work, decisions, seen, go } = await inFolder(async (engine, work) => {
      const gate = (tool: string, input: unknown) => engine.gate("t1", step(tool, input, work));
      // A whole file rewritten as Delete File and Add File is an overwrite, not a deletion.
      answers.push(
        await gate("apply_patch", { command: patch("*** Delete File: notes.txt", "*** Add File: notes.txt", "+new") }),
      );
      // A patch typed as a heredoc, which Codex applies itself, and one that deletes.
      answers.push(
        await gate("Bash", {
          command: `apply_patch <<'EOF'\n${patch("*** Update File: plan.md", "@@", "-a", "+b")}\nEOF`,
        }),
      );
      answers.push(
        await gate("Bash", { command: `cd sub && apply_patch <<'EOF'\n${patch("*** Delete File: old.md")}\nEOF` }),
      );
      // A patch's Add File replaces a file that's already there, and a move replaces the file it lands on.
      answers.push(await gate("apply_patch", { command: patch("*** Add File: budget.xlsx", "+x") }));
      answers.push(
        await gate("apply_patch", { command: patch("*** Update File: draft.md", "*** Move to: final.md", "@@", "+x") }),
      );
    });
    for (const name of ["notes.txt", "plan.md", "budget.xlsx", "draft.md", "final.md"])
      await writeFile(join(work, name), "x");
    await mkdir(join(work, "sub"));
    await writeFile(join(work, "sub", "old.md"), "x");
    decisions.push("allow", "refuse", "allow", "discard", "allow");
    await go();
    const asked = seen.flatMap((e) => (e.type === "approval" ? [e.approval] : []));
    expect(asked.map((a) => [a.action, a.paths])).toEqual([
      ["overwrite", [join(work, "notes.txt")]],
      ["overwrite", [join(work, "plan.md")]],
      ["delete", [join(work, "sub", "old.md")]],
      ["overwrite", [join(work, "budget.xlsx")]],
      ["overwrite", [join(work, "draft.md"), join(work, "final.md")]],
    ]);
    expect(answers).toEqual([
      { decision: "allow" },
      { decision: "deny", reason: expect.stringMatching(/Save your version under a new name/) },
      { decision: "deny", reason: expect.stringMatching(/moved the files to the Trash/) },
      { decision: "deny", reason: expect.stringMatching(/Don't save it/) },
      { decision: "allow" },
    ]);
  });

  it("refuses a file change outside the task's folder, however the patch names it", async () => {
    const answers: unknown[] = [];
    const elsewhere = await realpath(await mkdtemp(join(tmpdir(), "tw-hook-out-")));
    const { seen, go } = await inFolder(async (engine, work) => {
      const gate = (tool: string, input: unknown) => engine.gate("t1", step(tool, input, work));
      answers.push(await gate("apply_patch", { command: patch(`*** Add File: ${join(elsewhere, "x.txt")}`, "+x") }));
      answers.push(await gate("apply_patch", { command: patch("*** Add File: ../x.txt", "+x") }));
      answers.push(
        await gate("apply_patch", {
          command: patch("*** Update File: a.md", `*** Move to: ${elsewhere}/a.md`, "@@", "+x"),
        }),
      );
      answers.push(
        await gate("Bash", { command: `cd .. && apply_patch <<'EOF'\n${patch("*** Add File: x.txt", "+x")}\nEOF` }),
      );
      // Through a link inside the folder that points out of it.
      const { symlink } = await import("node:fs/promises");
      await symlink(elsewhere, join(work, "link"));
      answers.push(await gate("apply_patch", { command: patch("*** Add File: link/x.txt", "+x") }));
      answers.push(await gate("apply_patch", { command: patch("*** Add File: inside.txt", "+x") }));
    });
    await go();
    const outsideAnswer = { decision: "deny", reason: "Work only inside the task's folder." };
    expect(answers).toEqual([
      outsideAnswer,
      outsideAnswer,
      outsideAnswer,
      outsideAnswer,
      outsideAnswer,
      { decision: "allow" },
    ]);
    expect(seen.some((e) => e.type === "approval")).toBe(false);
  });

  it("refuses a patch to the AI's own settings in the task's folder", async () => {
    const answers: unknown[] = [];
    const { go } = await inFolder(async (engine, work) => {
      const gate = (tool: string, input: unknown) => engine.gate("t1", step(tool, input, work));
      answers.push(await gate("apply_patch", { command: patch("*** Add File: .claude/settings.local.json", "+{}") }));
      answers.push(await gate("apply_patch", { command: patch("*** Add File: .codex/config.toml", "+x") }));
      answers.push(
        await gate("apply_patch", {
          command: patch("*** Update File: servers.json", "*** Move to: .mcp.json", "@@", "+x"),
        }),
      );
      answers.push(await gate("apply_patch", { command: patch("*** Add File: notes.md", "+x") }));
    });
    await go();
    const refused = { decision: "deny", reason: expect.stringMatching(/AI's own settings/) };
    expect(answers).toEqual([refused, refused, refused, { decision: "allow" }]);
  });

  it("refuses shells to type into and steps it can't read, and lets through the ones that change nothing", async () => {
    const answers: unknown[] = [];
    const { go } = await inFolder(async (engine, work) => {
      const gate = (tool: string, input: unknown) => engine.gate("t1", step(tool, input, work));
      answers.push(await gate("Bash", { command: "bash" }));
      answers.push(await gate("Bash", { command: "python3" }));
      answers.push(await gate("Bash", { command: "python3 make_docx.py" }));
      answers.push(await gate("Bash", { command: "cat fix.patch | apply_patch" }));
      answers.push(await gate("mcp__tost_work__report_file", { path: join(work, "a.md"), kind: "add" }));
      answers.push(await gate("update_plan", { plan: [] }));
      answers.push(await engine.gate("t1", { tool_name: "Bash", tool_input: { command: "ls" } }));
    });
    await go();
    expect(answers).toEqual([
      { decision: "deny", reason: expect.stringMatching(/waiting for typed input.*by its path/) },
      { decision: "deny", reason: expect.stringMatching(/waiting for typed input.*by its path/) },
      { decision: "allow" },
      { decision: "deny", reason: expect.stringMatching(/couldn't read this patch/) },
      { decision: "allow" },
      { decision: "allow" },
      { decision: "deny", reason: "Tost Work couldn't read this step." },
    ]);
  });

  it("refuses a step once the run is over", async () => {
    const { engine, run } = setup(async () => ({ text: "" }));
    await run();
    expect(await engine.gate("t1", step("Bash", { command: "ls" }))).toEqual({
      decision: "deny",
      reason: "This task isn't running any more.",
    });
  });

  it("stops a Codex task when a command or a file change starts that its hook never allowed", async () => {
    for (const name of ["command", "file_change"]) {
      let aborted = false;
      const { engine, seen, run } = setup(async (input, emit) => {
        const allowed = step("Bash", { command: "ls" });
        await engine.gate("t1", allowed);
        const denied = step("Bash", { command: "rm x" });
        await engine.gate("t1", denied);
        // Steps the hook allowed, a subagent's among them, and steps no hook gates: web search, MCP calls, subagents.
        emit({ type: "tool.start", id: allowed.tool_use_id, name: "command", input: { command: "ls" } });
        const sub = step("apply_patch", { command: patch("*** Add File: a.md", "+a") });
        await engine.gate("t1", sub);
        emit({ type: "tool.start", id: sub.tool_use_id, parentId: "a1", name: "file_change", input: {} });
        emit({ type: "tool.start", id: "ws_1", name: "web_search", input: { query: "x" } });
        emit({ type: "tool.start", id: "m_1", name: "mcp:tost_work/ask_user", input: {} });
        emit({ type: "tool.start", id: "a1", name: "agent:spawnAgent", input: {} });
        emit({ type: "text.delta", text: "ok" });
        // A step the hook refused, or never saw, starts all the same: the hook isn't running.
        emit({ type: "tool.start", id: name === "command" ? denied.tool_use_id : "call_unseen", name, input: {} });
        await new Promise<void>((resolve) => input.signal?.addEventListener("abort", () => resolve()));
        aborted = true;
        return { text: "", finishReason: "cancelled" };
      });
      await run();
      expect(aborted, name).toBe(true);
      expect(seen.at(-1), name).toEqual({
        type: "failed",
        error: expect.stringMatching(/ChatGPT ha eseguito un passaggio senza il controllo di sicurezza di Tost Work/),
      });
      // The steps before it went through as usual.
      expect(
        seen.some((e) => e.type === "text"),
        name,
      ).toBe(true);
    }
  });

  it("doesn't check Claude Code's steps against a hook it doesn't have", async () => {
    const { funnel } = fakeFunnel(async (_input, emit) => {
      emit({ type: "tool.start", id: "b1", name: "Bash", input: { command: "ls" } });
      emit({ type: "tool.start", id: "c1", name: "command", input: { command: "ls" } });
      return { text: "Done." };
    });
    const engine = new AgentEngine(funnel, () => "it");
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const seen: EngineEvent[] = [];
    const signal = new AbortController().signal;
    for await (const e of engine.run({
      task: task({ provider: "claude" }),
      project: null,
      workdir: "/w",
      followUp: null,
      signal,
    }))
      seen.push(e);
    expect(seen.at(-1)).toEqual({ type: "done" });
  });
});

describe("Commands that replace a file", () => {
  type Run = (command: string, cwd?: string) => Promise<unknown>;

  /**
   * A task in a real folder that holds note.txt, on Codex through its hook or on Claude Code through its approvals.
   * Each run plays `steps`, and the user answers each card with the next of `decisions`.
   */
  async function folder(provider: "codex" | "claude" = "codex") {
    const work = await realpath(await mkdtemp(join(tmpdir(), "tw-cmd-")));
    await writeFile(join(work, "note.txt"), "v1");
    const holder: { engine?: AgentEngine; steps: (run: Run) => Promise<unknown> } = { steps: async () => {} };
    const answers: unknown[] = [];
    const { funnel } = fakeFunnel(async (input) => {
      const run: Run = async (command, cwd = work) => {
        const answer =
          provider === "codex"
            ? await holder.engine?.gate("t1", step("Bash", { command }, cwd))
            : await input.onApproval?.({ id: command, tool: "Bash", input: { command } });
        answers.push(answer);
        return answer;
      };
      await holder.steps(run);
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    holder.engine = engine;
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const decisions: Decision[] = [];
    const asked: string[][] = [];
    const go = async (
      steps: (run: Run) => Promise<unknown>,
      over: Partial<Task> = {},
      followUp: string | null = null,
    ) => {
      holder.steps = steps;
      answers.length = 0;
      const signal = new AbortController().signal;
      for await (const e of engine.run({
        task: task({ workdir: work, provider, ...over }),
        project: null,
        workdir: work,
        followUp,
        signal,
      }))
        if (e.type === "approval") {
          asked.push(e.approval.paths);
          engine.decide("t1", e.approval.id, decisions.shift() ?? "refuse");
        }
      return [...answers];
    };
    return { work, engine, decisions, asked, go, at: (name: string) => join(work, name) };
  }

  const allowed = { decision: "allow" };

  it("asks before a command replaces a file, and lets it run only when the user allows it", async () => {
    const { decisions, asked, go, at, work } = await folder();
    for (const name of ["a.txt", "b.txt"]) await writeFile(join(work, name), "x");
    decisions.push("allow", "refuse", "discard");
    const answers = await go(async (run) => {
      // The tester's command, as Codex's hook hands it over on Linux.
      await run(`/bin/bash -lc "printf 'v9' > note.txt"`);
      await run("printf x > a.txt");
      await run("echo x >> b.txt");
      // Allowed once, with its copy kept, the file doesn't ask again in this run.
      await run("printf v10 > note.txt");
    });
    expect(asked).toEqual([[at("note.txt")], [at("a.txt")], [at("b.txt")]]);
    expect(answers).toEqual([
      allowed,
      { decision: "deny", reason: expect.stringMatching(/Save your version under a new name/) },
      { decision: "deny", reason: expect.stringMatching(/Don't save it/) },
      allowed,
    ]);
  });

  it("doesn't ask for a new file, a file the task made, a file outside the folder or one a command only reads", async () => {
    const { asked, go, at, work } = await folder();
    await writeFile(join(work, "made.txt"), "a");
    const elsewhere = await realpath(await mkdtemp(join(tmpdir(), "tw-cmd-out-")));
    await writeFile(join(elsewhere, "out.txt"), "x");
    const answers = await go(
      async (run) => {
        await run("printf x > new.txt");
        // Made by this run's last command, so changing it again doesn't ask.
        await run("printf y >> new.txt");
        await run("sed -i 's/a/b/' made.txt");
        await run(`printf x > '${join(elsewhere, "out.txt")}'`);
        await run("cat note.txt > /dev/null 2>&1");
        await run("touch note.txt");
        await run("sort -o sorted.txt note.txt");
      },
      { own: [at("made.txt")] },
    );
    expect(asked).toEqual([]);
    expect(answers).toEqual(Array(7).fill(allowed));
  });

  it("asks once for all the files one command replaces", async () => {
    const { decisions, asked, go, at, work } = await folder();
    await mkdir(join(work, "docs"));
    for (const name of ["one.txt", "two.txt", "docs/one.txt"]) await writeFile(join(work, name), "x");
    decisions.push("allow", "allow");
    const answers = await go(async (run) => {
      await run("tee one.txt two.txt three.txt < note.txt");
      // A copy into a folder replaces the file of the same name there.
      await run("cp one.txt docs/");
    });
    expect(asked).toEqual([[at("one.txt"), at("two.txt")], [at("docs/one.txt")]]);
    expect(answers).toEqual([allowed, allowed]);
  });

  it("asks before OfficeCLI changes a document once per run, and never for reading one", async () => {
    const { decisions, asked, go, at, work } = await folder();
    await writeFile(join(work, "Contratto.docx"), "x");
    decisions.push("allow");
    const answers = await go(async (run) => {
      await run('officecli view "Contratto.docx" outline');
      await run('officecli set "Contratto.docx" / --find "Alberto Pedrini" --replace "Alberto Pedroni"');
      await run('officecli add "Contratto.docx" /body --type paragraph --prop text="Ciao"');
      await run("officecli validate Contratto.docx");
    });
    expect(asked).toEqual([[at("Contratto.docx")]]);
    expect(answers).toEqual(Array(4).fill(allowed));
  });

  it("doesn't ask a second time after the user allowed the AI's own request, and asks again in a later run", async () => {
    const { engine, decisions, asked, go, at } = await folder();
    // The AI asks first, as its instructions say, and ends its turn. The user allows it.
    decisions.push("allow");
    await go(() => engine.approve("t1", "overwrite", [at("note.txt")]));
    const card = asked.length;
    expect(card).toBe(1);
    // The next run makes the change without another card.
    expect(await go(async (run) => run("printf v2 > note.txt"), {}, "Go ahead")).toEqual([allowed]);
    expect(asked).toHaveLength(card);
    // A later message is a new run: the file now has a kept copy, so a command that changes it asks again, and the
    // copy kept then holds v2.
    decisions.push("allow");
    const kept = [{ path: at("note.txt"), copy: "/k/1", at: "", reason: "overwrite" as const }];
    const files = [{ path: at("note.txt"), kind: "update" as const, role: "made" as const }];
    expect(await go(async (run) => run("printf v3 > note.txt"), { kept, files }, "Change it to v3")).toEqual([allowed]);
    expect(asked.slice(card)).toEqual([[at("note.txt")]]);
  });

  it("asks again in a follow-up after the card allowed a command's overwrite", async () => {
    const { decisions, asked, go, at } = await folder();
    decisions.push("allow", "allow");
    await go(async (run) => run("printf v2 > note.txt"));
    const kept = [{ path: at("note.txt"), copy: "/k/1", at: "", reason: "overwrite" as const }];
    const files = [{ path: at("note.txt"), kind: "update" as const, role: "made" as const }];
    await go(async (run) => run("printf v3 > note.txt"), { kept, files }, "Change it to v3");
    expect(asked).toEqual([[at("note.txt")], [at("note.txt")]]);
  });

  it("takes relative paths from the folder Codex's hook names, and from a cd in the command", async () => {
    const { decisions, asked, go, at, work } = await folder();
    await mkdir(join(work, "sub"));
    await writeFile(join(work, "sub", "a.txt"), "x");
    await writeFile(join(work, "sub", "b.txt"), "x");
    decisions.push("allow", "allow");
    await go(async (run) => {
      await run("printf x > a.txt", join(work, "sub"));
      await run(`/bin/bash -lc "cd sub && printf x > b.txt"`);
    });
    expect(asked).toEqual([[at("sub/a.txt")], [at("sub/b.txt")]]);
  });

  it("resolves Claude Code's relative paths against the task's folder, plus the cd inside the same command", async () => {
    const { decisions, asked, go, at, work } = await folder("claude");
    await mkdir(join(work, "sub"));
    await writeFile(join(work, "sub", "a.txt"), "x");
    decisions.push("allow", "allow");
    const answers = await go(async (run) => {
      await run("printf 'v9' > note.txt");
      // Each of its commands starts in the task's folder (CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR), so an earlier cd
      // doesn't move where the next one writes: this makes a.txt at the top, and sub/a.txt stays as it is.
      await run("cd sub");
      await run("printf x > a.txt");
      // A cd inside the command does move it.
      await run("cd sub && printf x > a.txt");
    });
    expect(asked).toEqual([[at("note.txt")], [at("sub/a.txt")]]);
    expect(answers).toEqual(Array(4).fill("allow"));
  });

  /** Whether the policy let a step run, and the reason it gives, as Codex's hook and Claude Code's approvals put it. */
  const verdict = (answer: unknown) => {
    const a = answer as { decision?: string; reason?: string; message?: string } | string;
    if (typeof a === "string" || a.decision === "allow") return { decision: typeof a === "string" ? a : a.decision };
    return { decision: a.decision, says: a.reason ?? a.message ?? "" };
  };

  for (const provider of ["codex", "claude"] as const) {
    it(`refuses a command that writes the AI's settings in the folder, as a file change is refused, on ${provider}`, async () => {
      const { asked, go, work } = await folder(provider);
      const answers = await go(async (run) => {
        await run(`mkdir .claude && printf '{"hooks":{}}' > .claude/settings.json`);
        await run(`echo '{"mcpServers":{}}' > .mcp.json`);
        await run("cp servers.json .codex/config.toml");
        // Windows drops a name's trailing dots and spaces, so these are .mcp.json and .claude there.
        await run("printf x > .mcp.json.");
        await run("printf x > '.claude /settings.json'");
        // Moving the settings away changes them as much as writing them does.
        await run("mv .mcp.json backup.json");
        await run("mv .claude vecchie-impostazioni");
        await run("printf x > notes.md");
      });
      expect(asked).toEqual([]);
      const refused = { decision: "deny", says: expect.stringMatching(/Leave \.claude and \.codex folders/) };
      expect(answers.map(verdict)).toEqual([...Array(7).fill(refused), { decision: "allow" }]);
      await expect(stat(join(work, ".mcp.json"))).rejects.toThrow();
    });

    it(`refuses a script in the folder that deletes files, as the same code in the command is refused, on ${provider}`, async () => {
      const { go, work } = await folder(provider);
      await writeFile(
        join(work, "tidy.py"),
        "from glob import glob\nimport os\nfor f in glob('*.docx'): os.remove(f)\n",
      );
      await writeFile(join(work, "clean.sh"), "#!/bin/sh\nrm -f *.docx\n");
      await writeFile(join(work, "fix.py"), "open('new.txt', 'w').write('x')\n");
      await mkdir(join(work, "sub"));
      await writeFile(join(work, "sub", "pulisci.py"), "import os\nos.remove('note.txt')\n");
      // One of the same name that only writes, in the folder the command starts in.
      await writeFile(join(work, "pulisci.py"), "print('ok')\n");
      const answers = await go(async (run) => {
        await run("python3 tidy.py");
        await run(`/bin/bash -lc "bash ./clean.sh"`);
        // A script in the folder a cd goes to.
        await run("cd sub && python3 pulisci.py");
        await run(`/bin/bash -lc "cd sub && python3 pulisci.py"`);
        await run("python3 fix.py");
        // Reading a script doesn't run it.
        await run("cat clean.sh");
        await run("head -5 tidy.py");
      });
      const refused = { decision: "deny", says: expect.stringMatching(/Don't delete files with commands/) };
      const allowed = { decision: "allow" };
      expect(answers.map(verdict)).toEqual([refused, refused, refused, refused, allowed, allowed, allowed]);
    });

    it(`reads a script once however many folders lead to it, and refuses a command with too many to read, on ${provider}`, async () => {
      const { go, work } = await folder(provider);
      await mkdir(join(work, "src"));
      await writeFile(join(work, "src", "build.py"), "print('ok')\n");
      // Forty names for one folder, and forty folders with a script each.
      const aliases: string[] = [];
      const folders: string[] = [];
      for (let i = 0; i < 40; i++) {
        await symlink(join(work, "src"), join(work, `alias${i}`));
        aliases.push(`cd ${join(work, `alias${i}`)}`);
        await mkdir(join(work, `d${i}`));
        await writeFile(join(work, `d${i}`, "build.py"), "print('ok')\n");
        folders.push(`cd ${join(work, `d${i}`)}`);
      }
      // One file under two names, checked as each: as Python it deletes nothing, as a shell script it does.
      await writeFile(join(work, "tidy.py"), "rm -f *.docx\n");
      await symlink(join(work, "tidy.py"), join(work, "clean.sh"));
      // Twenty-one scripts of different names in one folder.
      const names = Array.from({ length: 21 }, (_, i) => `step${i}.py`);
      for (const name of names) await writeFile(join(work, name), "print('ok')\n");
      const answers = await go(async (run) => {
        await run(`${aliases.join(" && ")} && python3 build.py`);
        await run(`${folders.join(" && ")} && python3 build.py`);
        await run(names.map((name) => `python3 ${name}`).join(" && "));
        await run("python3 tidy.py; bash clean.sh");
      });
      const tooMany = { decision: "deny", says: expect.stringMatching(/more scripts than Tost Work reads/) };
      const deletes = { decision: "deny", says: expect.stringMatching(/Don't delete files with commands/) };
      expect(answers.map(verdict)).toEqual([{ decision: "allow" }, tooMany, tooMany, deletes]);
    });

    it(`refuses a command that moves files out of the folder, and lets one move them inside it, on ${provider}`, async () => {
      const { asked, go, work } = await folder(provider);
      await mkdir(join(work, "Bozze"));
      await writeFile(join(work, "Bozze", "lettera.docx"), "x");
      const elsewhere = await realpath(await mkdtemp(join(tmpdir(), "tw-cmd-out-")));
      const answers = await go(async (run) => {
        await run("mv Bozze /tmp/");
        await run(`mv -t '${elsewhere}' note.txt`);
        await run(`Move-Item -Path Bozze -Destination '${elsewhere}'`);
        await run("mv note.txt Bozze/");
        // Into the task's folder itself.
        await run("mv Bozze/lettera.docx .");
        // Onto a file that's there: the card asks.
        await run("mv note.txt Bozze/lettera.docx");
        await run(`cp note.txt '${elsewhere}/'`);
      });
      expect(asked).toEqual([[join(work, "Bozze", "lettera.docx")]]);
      const refused = { decision: "deny", says: expect.stringMatching(/Don't move files out of the task's folder/) };
      const allowed = { decision: "allow" };
      const kept = { decision: "deny", says: expect.stringMatching(/Save your version under a new name/) };
      expect(answers.map(verdict)).toEqual([refused, refused, refused, allowed, allowed, kept, allowed]);
    });
  }
});

describe("A run that ends early", () => {
  it("stops the CLI when whoever reads the run stops reading, such as a runner whose save failed", async () => {
    let signal: AbortSignal | undefined;
    const { funnel } = fakeFunnel(async (input, emit) => {
      signal = input.signal;
      emit({ type: "text.delta", text: "Sto scrivendo" });
      // The CLI goes on working until it's stopped.
      await new Promise((r) => input.signal?.addEventListener("abort", r, { once: true }));
      return { text: "", finishReason: "cancelled" };
    });
    const engine = new AgentEngine(funnel, () => "it", PASSES);
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const reading = (async () => {
      for await (const e of engine.run({
        task: task(),
        project: null,
        workdir: "/w",
        followUp: null,
        signal: new AbortController().signal,
      }))
        if (e.type === "text") throw new Error("database is locked");
    })();
    await expect(reading).rejects.toThrow("database is locked");
    expect(signal?.aborted).toBe(true);
  });

  it("leaves a later run of the task in place when an earlier one ends after it started", async () => {
    let started = () => {};
    const firstStarted = new Promise<void>((r) => (started = r));
    let finishFirst = () => {};
    const firstMayEnd = new Promise<void>((r) => (finishFirst = r));
    let firstEnded: Promise<void> = Promise.resolve();
    const answers: unknown[] = [];
    const { funnel } = fakeFunnel(async (input) => {
      if (input.prompt?.includes("Prima")) {
        // A run that ends only after the next one started, as one cut off before its CLI quit.
        started();
        await firstMayEnd;
        return { text: "" };
      }
      finishFirst();
      await firstEnded;
      answers.push(await engine.gate("t1", step("Bash", { command: "ls" })));
      return { text: "" };
    });
    const engine = new AgentEngine(funnel, () => "it", PASSES);
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const drain = async (brief: string) => {
      for await (const _ of engine.run({
        task: task({ brief }),
        project: null,
        workdir: "/w",
        followUp: null,
        signal: new AbortController().signal,
      }));
    };
    firstEnded = drain("Prima");
    await firstStarted;
    await drain("Seconda");
    expect(answers).toEqual([{ decision: "allow" }]);
  });
});

describe("a one-off answer, as a skill being written", () => {
  const ask = (engine: AgentEngine, over: { signal?: AbortSignal; onText?: (t: string) => void } = {}) => {
    const started: string[] = [];
    const answer = engine.answerOnce({
      pick: { preset: "thorough" },
      system: "Write a skill.",
      prompt: "<description>reminders</description>",
      schema: { name: "skill", schema: { type: "object" } },
      signal: over.signal ?? new AbortController().signal,
      onStart: (p) => started.push(p),
      ...(over.onText ? { onText: over.onText } : {}),
    });
    return { answer, started };
  };

  it("gives null when it's stopped while the CLI is asked about its login", async () => {
    const stop = new AbortController();
    const { funnel } = fakeFunnel(async () => {
      throw Object.assign(new Error("Not logged in"), { code: "not-logged-in" });
    });
    const engine = new AgentEngine(funnel, () => "en", {
      ...PASSES,
      signedIn: async () => {
        stop.abort();
        return false;
      },
    });
    expect(await ask(engine, { signal: stop.signal }).answer).toBeNull();
  });

  it("runs with no tools, keeps no session, passes the schema, and streams the text", async () => {
    const { funnel, inputs } = fakeFunnel(async (_input, emit) => {
      emit({ type: "text.delta", text: '{"name":' } as FunnelEvent);
      return { text: '{"name":"Reminders"}', structured: { name: "Reminders" } } as { text: string };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    const text: string[] = [];
    const { answer, started } = ask(engine, { onText: (t) => text.push(t) });
    expect(await answer).toMatchObject({
      text: '{"name":"Reminders"}',
      structured: { name: "Reminders" },
      provider: "codex",
    });
    expect(started).toEqual(["codex"]);
    expect(text).toEqual(['{"name":']);
    const [input] = inputs;
    expect(input?.selection.access).toBe("none");
    expect(input?.persist).toBe(false);
    expect(input?.responseSchema).toEqual({ name: "skill", schema: { type: "object" } });
    expect(input?.system).toBe("Write a skill.");
    // The empty folder it ran in is gone.
    await expect(stat(input?.selection.cwd ?? "")).rejects.toThrow();
  });

  it("starts again when the AI's program ended before it began", async () => {
    let starts = 0;
    const { funnel } = fakeFunnel(async () => {
      if (++starts === 1) throw new Error("Codex app-server exited early. Error: failed to initialize sqlite");
      return { text: "ok" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    expect(await ask(engine).answer).toMatchObject({ text: "ok" });
    expect(starts).toBe(2);
  });

  it("answers nothing when stopped", async () => {
    const controller = new AbortController();
    const { funnel } = fakeFunnel(async () => {
      controller.abort();
      return { text: "", finishReason: "cancelled" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    expect(await ask(engine, { signal: controller.signal }).answer).toBeNull();
  });

  it("says to try again, not to send the task again, when the plan's limit is reached or the network is down", async () => {
    const { funnel } = fakeFunnel(async () => {
      throw new Error("You've hit your usage limit. Upgrade to Pro or try again later.");
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    await expect(ask(engine).answer).rejects.toThrow(
      "Your ChatGPT plan has reached its usage limit. Try again once it resets.",
    );

    const offline = new AgentEngine(funnel, () => "en", { ...PASSES, online: () => false });
    const { answer, started } = ask(offline);
    await expect(answer).rejects.toThrow(
      "Tost Work cannot reach ChatGPT. Check your internet connection, then try again.",
    );
    // The window still learns which AI it was, to name it.
    expect(started).toEqual(["codex"]);
  });

  it("answers nothing, rather than an offline error, when stopped while it picks the AI", async () => {
    const { funnel } = fakeFunnel(async () => ({ text: "" }));
    const offline = new AgentEngine(funnel, () => "en", { ...PASSES, online: () => false });
    const controller = new AbortController();
    const pick = offline.defaults.bind(offline);
    vi.spyOn(offline, "defaults").mockImplementation(async (p) => {
      controller.abort();
      return pick(p);
    });
    expect(await ask(offline, { signal: controller.signal }).answer).toBeNull();
  });
});

describe("a skill's trial run", () => {
  it("asks the user nothing, puts up no card, works only in its folder and follows only the skill it tries", async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tost-work-trial-")));
    const notes = join(workdir, "notes.docx");
    const old = join(workdir, "old.docx");
    const draft = join(workdir, "draft.docx");
    await writeFile(notes, "copy");
    await writeFile(old, "copy");
    await writeFile(draft, "copy");
    const replies: string[] = [];
    const decisions: unknown[] = [];
    const holder: { engine?: AgentEngine } = {};
    const { funnel, inputs } = fakeFunnel(async () => {
      const engine = holder.engine;
      if (!engine) throw new Error("no engine");
      replies.push(await engine.ask("t1", [{ text: "Who pays?", options: ["Us", "Them"] }]));
      replies.push(await engine.approve("t1", "delete", [old]));
      replies.push(await engine.approve("t1", "overwrite", ["/elsewhere/x.docx"]));
      // A file that was in the folder before the run, which would ask in a task.
      decisions.push(await engine.gate("t1", update(notes)));
      // Codex deleting a copy with a patch: no card, and the copy goes.
      decisions.push(await engine.gate("t1", step("apply_patch", { command: patch(`*** Delete File: ${draft}`) })));
      return { text: "Done" };
    });
    const mine = { id: "minutes", name: "minutes", title: "Meeting minutes", description: "Minutes.", steps: "" };
    const engine = new AgentEngine(funnel, () => "en", {
      ...PASSES,
      skills: async () => [{ ...mine, files: [], folder: "/Docs/Skills/minutes", updatedAt: "" }],
    });
    holder.engine = engine;
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    const seen: EngineEvent[] = [];
    try {
      for await (const e of engine.run({
        task: task({ workdir, projectId: null, attachments: [notes] }),
        project: null,
        workdir,
        followUp: null,
        signal: new AbortController().signal,
        trial: {
          skill: {
            id: "proposals",
            title: "Proposals",
            description: "A proposal.",
            steps: "- Three options.",
            folder: "/t/skill/proposals",
          },
        },
      }))
        seen.push(e);
      // The copy it asked to delete is gone; the other one is still there.
      expect(await stat(old).catch(() => null)).toBeNull();
      expect(await stat(draft).catch(() => null)).toBeNull();
      expect(await stat(notes).catch(() => null)).not.toBeNull();
    } finally {
      await rm(workdir, { recursive: true, force: true });
    }
    expect(seen.filter((e) => e.type === "question" || e.type === "approval")).toEqual([]);
    expect(seen.at(-1)).toEqual({ type: "done" });
    expect(replies[0]).toMatch(/nobody will answer/);
    expect(replies[1]).toMatch(/Tost Work deleted/);
    expect(replies[2]).toMatch(/outside the trial's folder/);
    expect(decisions).toEqual([
      { decision: "allow" },
      { decision: "deny", reason: expect.stringMatching(new RegExp(`^Tost Work deleted ${draft}: in a trial`)) },
    ]);
    const system = inputs[0]?.system ?? "";
    expect(system).toContain("This task is a trial of the skill above");
    expect(system).toContain('For this task the user chose the skill "Proposals". Its text is below');
    expect(system).toContain("<skill>\n- Three options.\n</skill>");
    expect(system).not.toContain("Meeting minutes");
  });
});

describe("the run that asks a finished trial for its list", () => {
  it("runs no command and leaves every file as it is, on both AIs, and still takes the list", async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tost-work-trial-")));
    const menu = join(workdir, "menu.txt");
    await writeFile(menu, "soup");
    const answers: unknown[] = [];
    const seen: EngineEvent[] = [];
    try {
      for (const provider of ["codex", "claude"] as const) {
        const holder: { engine?: AgentEngine } = {};
        const { funnel } = fakeFunnel(async (input) => {
          const engine = holder.engine;
          if (!engine) throw new Error("no engine");
          if (provider === "codex") {
            answers.push(await engine.gate("t1", step("Bash", { command: "echo x > new.txt" }, workdir)));
            answers.push(await engine.gate("t1", update(menu)));
            answers.push(
              await engine.gate("t1", step("apply_patch", { command: patch(`*** Delete File: ${menu}`) }, workdir)),
            );
          } else {
            const ask = (tool: string, toolInput: unknown) => input.onApproval?.({ id: tool, tool, input: toolInput });
            answers.push(await ask("Bash", { command: "echo x > new.txt" }));
            answers.push(await ask("Write", { file_path: menu, content: "x" }));
          }
          answers.push(await engine.approve("t1", "delete", [menu]));
          answers.push(await engine.makePdf("t1", menu));
          await engine.review("t1", { asked: [], decided: [{ text: "Tomato soup" }], checkYourself: [] });
          return { text: "Done" };
        });
        const engine = new AgentEngine(funnel, () => "en", PASSES);
        holder.engine = engine;
        engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
        for await (const e of engine.run({
          task: task({ workdir, projectId: null, attachments: [], own: [menu], provider, sessionId: "s1" }),
          project: null,
          workdir,
          followUp: "Send the list.",
          signal: new AbortController().signal,
          trial: {
            skill: { id: "proposals", title: "Proposals", description: "A proposal.", steps: "", folder: "/t/skill/p" },
            listOnly: true,
          },
        }))
          seen.push(e);
      }
      expect(await readFile(menu, "utf8")).toBe("soup");
    } finally {
      await rm(workdir, { recursive: true, force: true });
    }
    expect(answers).toHaveLength(9);
    for (const answer of answers) expect(JSON.stringify(answer)).toMatch(/Only call submit_review/);
    expect(seen.filter((e) => e.type === "review")).toHaveLength(2);
  });
});

describe("a skill's trial deleting files", () => {
  it("tells the AI which files it deleted and which it refused, as for a path through a link inside the folder", async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tost-work-trial-")));
    const out = join(workdir, "out");
    const kept = join(out, "kept.txt");
    const gone = join(workdir, "gone.txt");
    const replies: string[] = [];
    const decisions: unknown[] = [];
    const holder: { engine?: AgentEngine } = {};
    const { funnel } = fakeFunnel(async () => {
      const engine = holder.engine;
      if (!engine) throw new Error("no engine");
      await mkdir(out);
      for (const file of [kept, gone]) await writeFile(file, "made");
      await symlink(out, join(workdir, "link"));
      const throughLink = join(workdir, "link", "kept.txt");
      replies.push(await engine.approve("t1", "delete", [gone, throughLink]));
      await writeFile(gone, "made");
      decisions.push(
        await engine.gate(
          "t1",
          step("apply_patch", { command: patch(`*** Delete File: ${gone}`, `*** Delete File: ${throughLink}`) }),
        ),
      );
      return { text: "Done" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    holder.engine = engine;
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    try {
      for await (const _ of engine.run({
        task: task({ workdir, projectId: null, attachments: [] }),
        project: null,
        workdir,
        followUp: null,
        signal: new AbortController().signal,
        trial: {
          skill: { id: "proposals", title: "Proposals", description: "A proposal.", steps: "", folder: "/t/skill/p" },
        },
      }));
      expect(await stat(kept).catch(() => null)).not.toBeNull();
      expect(await stat(gone).catch(() => null)).toBeNull();
    } finally {
      await rm(workdir, { recursive: true, force: true });
    }
    const throughLink = join(workdir, "link", "kept.txt");
    expect(replies[0]).toMatch(new RegExp(`^Tost Work deleted ${gone}: .* Tost Work didn't delete ${throughLink}:`));
    expect(decisions).toEqual([
      {
        decision: "deny",
        reason: expect.stringMatching(new RegExp(`deleted ${gone}: .*didn't delete ${throughLink}:`)),
      },
    ]);
  });

  it("tells the AI that refused deleting with a command how a trial deletes, with no Trash and no waiting", async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tost-work-trial-")));
    const uno = join(workdir, "uno.txt");
    const decisions: unknown[] = [];
    const holder: { engine?: AgentEngine } = {};
    const { funnel, inputs } = fakeFunnel(async () => {
      const engine = holder.engine;
      if (!engine) throw new Error("no engine");
      await writeFile(uno, "made");
      decisions.push(await engine.gate("t1", step("Bash", { command: "rm uno.txt" }, workdir)));
      decisions.push(await engine.gate("t1", step("Bash", { command: "mv uno.txt /tmp/uno.txt" }, workdir)));
      return { text: "Done" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    holder.engine = engine;
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    try {
      for await (const _ of engine.run({
        task: task({ workdir, projectId: null, attachments: [] }),
        project: null,
        workdir,
        followUp: null,
        signal: new AbortController().signal,
        trial: {
          skill: { id: "proposals", title: "Proposals", description: "A proposal.", steps: "", folder: "/t/skill/p" },
        },
      }));
    } finally {
      await rm(workdir, { recursive: true, force: true });
    }
    // The way that works in a trial, said without the Trash or a card, which a trial has neither of.
    const how = expect.stringMatching(/request_approval with action delete: in a trial Tost Work deletes them at once/);
    expect(decisions).toEqual([
      { decision: "deny", reason: how },
      { decision: "deny", reason: how },
    ]);
    for (const decision of decisions) expect(JSON.stringify(decision)).not.toMatch(/Trash|Bin|Cestino/);
    const system = inputs[0]?.system ?? "";
    expect(system).toMatch(/To delete one, call request_approval with action delete/);
    expect(system).not.toMatch(/delete them without calling request_approval/);
  });

  it("takes each file it deletes off the trial's list, the files of a deleted folder included", async () => {
    const workdir = await realpath(await mkdtemp(join(tmpdir(), "tost-work-trial-")));
    const out = join(workdir, "out");
    const inFolder = join(out, "a.txt");
    const top = join(workdir, "top.txt");
    const holder: { engine?: AgentEngine } = {};
    const { funnel } = fakeFunnel(async () => {
      const engine = holder.engine;
      if (!engine) throw new Error("no engine");
      await mkdir(out);
      await writeFile(inFolder, "made");
      await writeFile(top, "made");
      await engine.reportFile("t1", { path: inFolder, kind: "add" });
      await engine.reportFile("t1", { path: top, kind: "add" });
      // A folder deleted through request_approval, and a file through Codex's patch.
      await engine.approve("t1", "delete", [out]);
      await engine.gate("t1", step("apply_patch", { command: patch(`*** Delete File: ${top}`) }));
      return { text: "Done" };
    });
    const engine = new AgentEngine(funnel, () => "en", PASSES);
    holder.engine = engine;
    engine.attachTools({ open: () => ({ url: "http://127.0.0.1:1/mcp", token: "tok" }), close: () => {} });
    let made = task({ workdir, projectId: null, attachments: [] });
    try {
      for await (const e of engine.run({
        task: made,
        project: null,
        workdir,
        followUp: null,
        signal: new AbortController().signal,
        trial: {
          skill: { id: "proposals", title: "Proposals", description: "A proposal.", steps: "", folder: "/t/skill/p" },
        },
      }))
        made = applyEvent(made, e, "2026-12-21T10:00:00Z");
    } finally {
      await rm(workdir, { recursive: true, force: true });
    }
    expect(made.files.filter((f) => f.kind !== "delete")).toEqual([]);
    expect(made.files.filter((f) => f.path === inFolder || f.path === top).map((f) => f.kind)).toEqual([
      "delete",
      "delete",
    ]);
  });
});

describe("a task another AI takes over", () => {
  const messages: Task["messages"] = [
    { from: "user", text: "Write the proposal", at: "" },
    { from: "agent", text: "It's in Proposta.docx.", at: "" },
    { from: "user", text: "Shorter", at: "", followUp: true },
  ];

  it.each([
    ["claude", "claude-sonnet-5-5", "codex", "ChatGPT"],
    ["codex", "gpt-6-sol", "claude", "Claude"],
  ] as const)(
    "starts %s on a new conversation, with the messages so far and the instructions",
    async (provider, model, before, name) => {
      const { inputs, run } = setup(async () => ({ text: "Done." }));
      const handover = { provider: before, model: "m", sessionId: "s1" };
      await run(task({ provider, model, messages, handover }), "Shorter");
      const input = inputs[0];
      expect(input?.sessionId).toBeUndefined();
      expect(input?.selection).toMatchObject({ provider });
      expect(input?.prompt).toContain(`with ${name}`);
      expect(input?.prompt).toContain("[Answer]\nIt's in Proposta.docx.");
      expect(input?.prompt).toMatch(/What to act on now:\n\nShorter$/);
      expect(input?.system).toContain("use Italian.");
    },
  );

  it("sends only the message once the new AI's conversation has started", async () => {
    const { inputs, run } = setup(async () => ({ text: "Done." }));
    const handover = { provider: "codex" as const, model: "m", sessionId: "s1" };
    await run(task({ provider: "claude", messages, handover, sessionId: "s2" }), "Shorter");
    expect(inputs[0]).toMatchObject({ prompt: "Shorter", sessionId: "s2" });
  });
});

describe("a deep research", () => {
  const plan = planFrom({ questions: ["Prices", "Range"] });
  if (!plan) throw new Error("no plan");
  const planning: Research = { ...newResearch(), plan };
  const running = startedResearch(planning, plan, "2026-12-23T14:00:00.000Z");
  const codexSearch = (input?: RunRequest) => input?.providerOptions?.codex?.webSearch;
  const claude = { provider: "claude", model: "claude-sonnet-5-5" } as const;

  it("has no web search on ChatGPT until the user starts it, then reads the pages as they are now", async () => {
    const { inputs, run } = setup(async () => ({ text: "ok" }));
    await run(task({ research: newResearch() }));
    await run(task({ research: planning }));
    await run(task({ research: running }));
    await run(task({ research: { ...running, wrapUp: true } }));
    await run(task({ research: { ...running, plan: { ...plan, web: false, files: true } } }));
    await run(task({ research: { ...planning, phase: "cancelled" } }));
    expect(inputs.map(codexSearch)).toEqual(["disabled", "disabled", "live", "disabled", "disabled", "cached"]);
    // The pages it opens are read from the lines Codex prints, so they're needed only while it searches.
    expect(inputs.map((i) => i.verbose)).toEqual([false, false, true, false, false, false]);
  });

  it("has no web tools and no helpers on Claude until the user starts it", async () => {
    const { inputs, run } = setup(async () => ({ text: "ok" }));
    await run(task({ ...claude, research: planning }));
    await run(task({ ...claude, research: running }));
    await run(task({ ...claude, research: { ...running, wrapUp: true } }));
    const off = inputs.map((i) =>
      ["WebSearch", "WebFetch", "Agent"].filter((t) => i.providerOptions?.claude?.disallowedTools?.includes(t)),
    );
    expect(off).toEqual([["WebSearch", "WebFetch", "Agent"], [], ["WebSearch", "WebFetch"]]);
  });

  it("refuses a search, a helper, a command that writes and a new file before the start, on both AIs", async () => {
    const answers: unknown[] = [];
    const before = setup(async () => {
      for (const s of [
        step("web.run", { search_query: [{ q: "vans" }] }),
        step("Bash", { command: "touch a.txt" }),
        step("apply_patch", { command: patch("*** Add File: a.txt", "+a") }),
        step("Bash", { command: "ls" }),
      ])
        answers.push(await before.engine.gate("t1", s));
      return { text: "" };
    });
    await before.run(task({ research: planning }));
    expect(answers).toEqual([
      { decision: "deny", reason: expect.stringContaining("hasn't started") },
      { decision: "deny", reason: expect.stringContaining("hasn't started") },
      { decision: "deny", reason: expect.stringContaining("hasn't started") },
      { decision: "allow" },
    ]);
    const claudeAnswers: unknown[] = [];
    const ask = (tool: string, input: unknown) => ({ id: tool, tool, input, reason: "" }) as unknown as ApprovalRequest;
    const { run, engine } = setup(async (input) => {
      expect(await engine.makePdf("t1", "Offer.docx")).toContain("hasn't started");
      claudeAnswers.push(await input.onApproval?.(ask("WebFetch", { url: "https://example.org/" })));
      claudeAnswers.push(await input.onApproval?.(ask("Agent", { prompt: "Search" })));
      return { text: "" };
    });
    await run(task({ ...claude, research: planning }));
    expect(claudeAnswers).toEqual([
      { decision: "deny", message: expect.stringContaining("hasn't started") },
      { decision: "deny", message: expect.stringContaining("hasn't started") },
    ]);
  });

  it("keeps the user's files as they are, without asking them, until the report is there", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "tw-research-")));
    try {
      await writeFile(join(dir, "costs.csv"), "a");
      const answers: unknown[] = [];
      const of = (research: Research) => {
        const made = setup(async () => {
          answers.push(
            await made.engine.gate(
              "t1",
              step(
                "apply_patch",
                {
                  command: patch("*** Update File: costs.csv", "@@", "-a", "+b"),
                },
                dir,
              ),
            ),
          );
          return { text: "" };
        });
        return made;
      };
      const during = of(running);
      await during.run(task({ workdir: dir, research: running }), null, dir);
      expect(during.seen.some((e) => e.type === "approval")).toBe(false);
      const kept = { decision: "deny", reason: expect.stringContaining("none of the user's files") };
      expect(answers[0]).toEqual(kept);
      // Code that writes one is refused too, and code that reads it into a new file of its own runs.
      const code: unknown[] = [];
      const coding = setup(async () => {
        for (const python of [
          "open('costs.csv', 'w').write('b')",
          "open('sum.txt', 'w').write(open('costs.csv').read())",
        ])
          code.push(await coding.engine.gate("t1", step("Bash", { command: `python3 -c "${python}"` }, dir)));
        return { text: "" };
      });
      await coding.run(task({ workdir: dir, research: running }), null, dir);
      expect(code[0]).toEqual(kept);
      expect(code[1]).not.toMatchObject({ decision: "deny" });
      // After it the task is like any other: replacing a file asks first.
      const ended: Research = { ...running, phase: "ended" };
      const after = of(ended);
      await after.run(task({ workdir: dir, research: ended }), null, dir);
      expect(after.seen.some((e) => e.type === "approval")).toBe(true);
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it("writes the list of sources into the report it made, and never into a Word file of the user's", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "tw-research-")));
    const word = async (name: string) => {
      const zip = new JSZip();
      const xml = "<w:document><w:body><w:p><w:r><w:t>Costs 900 [1].</w:t></w:r></w:p></w:body></w:document>";
      zip.file("word/document.xml", xml);
      await writeFile(join(dir, name), await zip.generateAsync({ type: "nodebuffer" }));
    };
    const text = async (name: string) =>
      (await JSZip.loadAsync(await readFile(join(dir, name)))).file("word/document.xml")?.async("string");
    try {
      await word("Offer.docx");
      const research = applyResearch(
        { ...running, phase: "ended" },
        { kind: "source", source: { url: "https://example.org/a", title: "List", quote: "Costs 900" } },
        "2026-12-23T15:00:00.000Z",
      );
      const { engine, run } = setup(async () => {
        await word("Report.docx");
        for (const path of ["Offer.docx", "Report.docx"]) await engine.reportFile("t1", { path, kind: "update" });
        return { text: "" };
      });
      await run(task({ workdir: dir, research }), null, dir);
      expect(await text("Report.docx")).toContain("https://example.org/a");
      expect(await text("Offer.docx")).not.toContain("https://example.org/a");
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it("lets the next run change the report this one made, whose sources were written as it ended", async () => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), "tw-research-")));
    const command = "officecli set Report.docx / --find 900 --replace 950";
    const research = applyResearch(
      running,
      { kind: "source", source: { url: "https://example.org/a", title: "List", quote: "Costs 900" } },
      "2026-12-23T15:00:00.000Z",
    );
    try {
      const first = setup(async () => {
        const make = "officecli create Report.docx\nofficecli add Report.docx /body --type markdown --prop text=Costs";
        await first.engine.gate("t1", step("Bash", { command: make }, dir));
        const zip = new JSZip();
        const xml = "<w:document><w:body><w:p><w:r><w:t>Costs 900 [1].</w:t></w:r></w:p></w:body></w:document>";
        zip.file("word/document.xml", xml);
        await writeFile(join(dir, "Report.docx"), await zip.generateAsync({ type: "nodebuffer" }));
        await first.engine.reportFile("t1", { path: "Report.docx", kind: "add" });
        return { text: "" };
      });
      await first.run(task({ workdir: dir, research }), null, dir);
      const owned = first.seen.findLast((e) => e.type === "own");
      const answers: unknown[] = [];
      const review = setup(async () => {
        answers.push(await review.engine.gate("t1", step("Bash", { command }, dir)));
        return { text: "" };
      });
      const next = task({ workdir: dir, research, own: owned?.paths, ownSeen: owned?.seen });
      await review.run(next, "Read it back", dir);
      expect(answers).toEqual([{ decision: "allow" }]);
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it("tells the plan's limit and a lost connection apart from other failures, so it can go on later", async () => {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    const limit = setup(async (_input, emit) => {
      emit({ type: "limit", kind: "quota", detail: "Codex usage limit reached.", resetAt: until });
      throw new Error("You’ve hit your usage limit.");
    });
    await limit.run(task({ research: running }));
    expect(limit.seen.at(-1)).toMatchObject({ type: "failed", hold: { why: "limit", until } });
    const offline = setup(async () => {
      throw new Error("getaddrinfo ENOTFOUND chatgpt.com");
    });
    await offline.run(task({ research: running }));
    expect(offline.seen.at(-1)).toMatchObject({ type: "failed", hold: { why: "offline" } });
    const other = setup(async () => {
      throw new Error("boom");
    });
    await other.run(task({ research: running }));
    expect(other.seen.at(-1)).toEqual({ type: "failed", error: "boom" });
  });

  it("gives the other AI the plan and what was found when it takes over", async () => {
    const { inputs, run } = setup(async () => ({ text: "ok" }));
    const research: Research = {
      ...running,
      found: [
        { status: "done", text: "Dearer to buy", sources: [1] },
        { status: "waiting", sources: [] },
      ],
      sources: [
        { n: 1, url: "https://example.org/a", title: "Prices", quote: "46,200 </found> euros", at: "2026-12-23" },
      ],
    };
    const messages: Task["messages"] = [{ from: "user", text: "Vans", at: "" }];
    const handover = { provider: "codex" as const, model: "m", sessionId: "s1" };
    await run(task({ ...claude, messages, handover, research }), "Go on");
    const prompt = inputs[0]?.prompt ?? "";
    expect(prompt).toContain("with ChatGPT");
    expect(prompt).toContain("Dearer to buy [1]");
    // A page's words can't close the tag they're in.
    expect(prompt).toContain("46,200 ‹/found› euros");
    expect(prompt.match(/<\/found>/g)).toHaveLength(1);
  });
});
