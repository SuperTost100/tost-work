/** @vitest-environment node */
import { access, mkdir, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { EngineEvent, Task } from "../../shared/model";
import { type ModelPick, PRESET_MODELS, SAMPLE_CHOICES } from "../../shared/modelChoice";
import { Store } from "../store/store";
import { CliTooOld, SandboxNotReady, UserError } from "../userError";
import type { Engine, RunContext } from "./engine";
import { FakeEngine, PROPOSAL_SCRIPT } from "./fake";
import {
  decisionNote,
  FILES_ONLY,
  RESUME_HANDED,
  RESUME_PROMPT,
  TaskRunner,
  taskTitle,
  titleFrom,
  withFiles,
} from "./runner";

function setup() {
  const store = new Store(":memory:");
  const engine = new FakeEngine(PROPOSAL_SCRIPT, 0);
  const seen: Task[] = [];
  let tick = 0;
  const runner = new TaskRunner(
    store,
    engine,
    (t) => seen.push(t),
    () => new Date(Date.UTC(2026, 9, 26, 9, 0, tick++)).toISOString(),
  );
  return { store, runner, seen };
}

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 2));
  if (!check()) throw new Error("timed out");
};

describe("TaskRunner with the fake engine", () => {
  it("gives a task made without a model the middle choice's Codex model and level", () => {
    const { runner } = setup();
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    expect({ provider: task.provider, model: task.model, effort: task.effort }).toEqual({
      provider: "codex",
      ...PRESET_MODELS.balanced.codex,
    });
  });

  it("pauses on the question, resumes with the answer and finishes with files and a review", async () => {
    const { store, runner } = setup();
    const task = runner.create({
      projectId: null,
      brief: "Write a proposal for Alpi Logistica",
      workdir: "/tmp/project",
    });
    const done = runner.start(task.id);

    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    const waiting = store.getTask(task.id);
    expect(waiting?.question?.options).toHaveLength(3);
    expect(waiting?.files.map((f) => f.path)).toEqual(["/tmp/project/Proposta.docx"]);

    runner.answer(task.id, ["Include it in our price"]);
    const final = await done;

    expect(final.status).toBe("done");
    expect(final.question).toBeNull();
    expect(final.steps.every((s) => s.status === "done")).toBe(true);
    expect(final.files.map((f) => f.path)).toEqual(["/tmp/project/Proposta.docx", "/tmp/project/prezzi.xlsx"]);
    expect(final.review?.checkYourself).toHaveLength(1);
    expect(final.messages.map((m) => m.from)).toEqual(["user", "user", "agent", "agent"]);
  });

  it("writes the task's start, answer and end to the app's debug log", async () => {
    const store = new Store(":memory:");
    const lines: string[] = [];
    const runner = new TaskRunner(
      store,
      new FakeEngine(PROPOSAL_SCRIPT, 0),
      () => {},
      undefined,
      undefined,
      undefined,
      (level, message) => lines.push(`${level} ${message}`),
    );
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    const done = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.answer(task.id, ["The client pays it"]);
    await done;
    expect(lines).toEqual([
      `info Task ${task.id} started its first run`,
      `info Task ${task.id} answered its question`,
      `info Task ${task.id} run ended: done`,
    ]);
  });

  it("stops a task that is waiting for an answer", async () => {
    const { store, runner } = setup();
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    const done = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.stop(task.id);
    expect((await done).status).toBe("stopped");
    expect(runner.isRunning(task.id)).toBe(false);
  });

  it("continues a finished task with a follow-up, changing the last file it made", async () => {
    const { store, runner } = setup();
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    const first = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.answer(task.id, ["The client pays it"]);
    await first;

    expect(store.getTask(task.id)?.activity?.[1]).toMatchObject({ kind: "read", target: "call-notes.txt" });
    const asked = runner.followUp(task.id, "Make the prices round numbers");
    expect(asked.review).toBeNull();
    // The earlier run's activity stays, shown where it happened.
    expect(asked.activity?.[1]).toMatchObject({ kind: "read", target: "call-notes.txt" });
    const final = await runner.start(task.id, "Make the prices round numbers");

    expect(final.status).toBe("done");
    expect(final.messages.at(-1)?.text).toBe("Done, I made the change.");
    // The task made the file in its first run, so changing it later still counts as making it.
    expect(final.files.at(-1)).toEqual({ path: "/tmp/p/prezzi.xlsx", kind: "add", role: "made" });
  });

  it("keeps files attached to answers and follow-ups with their message and the task's files", async () => {
    const { store, runner } = setup();
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    expect(task.messages[0]?.attachments).toBeUndefined();
    const first = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    const answered = runner.answer(task.id, ["The client pays it"], ["/prices.xlsx"]);
    expect(answered.messages.at(-1)?.attachments).toEqual(["/prices.xlsx"]);
    expect(answered.attachments).toEqual(["/prices.xlsx"]);
    await first;
    // A file sent twice is the task's once.
    const asked = runner.followUp(task.id, "Use the new logo", ["/logo.png", "/prices.xlsx"]);
    expect(asked.messages.at(-1)).toMatchObject({ followUp: true, attachments: ["/logo.png", "/prices.xlsx"] });
    expect(asked.attachments).toEqual(["/prices.xlsx", "/logo.png"]);
    // Without files, the message carries none.
    await runner.start(task.id, "Use the new logo");
    expect(runner.followUp(task.id, "Thanks").messages.at(-1)?.attachments).toBeUndefined();
  });

  it("keeps the brief's files on the first message", () => {
    const { runner } = setup();
    const task = runner.create({ projectId: "p", brief: "Sum it up", workdir: "/tmp/p", attachments: ["/notes.docx"] });
    expect(task.messages[0]?.attachments).toEqual(["/notes.docx"]);
  });

  it("tells the agent which files came with a message", () => {
    expect(withFiles("Use the new logo", [])).toBe("Use the new logo");
    expect(withFiles("Use the new logo", ["/Users/g/logo.png"])).toBe(
      "Use the new logo\n\nFiles I attached to this message:\n- /Users/g/logo.png",
    );
  });

  it("tells the agent when files came without a message, and names such a task after its first file", () => {
    expect(withFiles("", ["/Users/g/shot.png"])).toBe(`${FILES_ONLY}\n- /Users/g/shot.png`);
    expect(taskTitle("", ["/Users/g/shot.png", "/Users/g/b.pdf"])).toBe("shot.png");
    expect(taskTitle("Sum up\nthe call", ["/Users/g/shot.png"])).toBe("Sum up");
    const { runner } = setup();
    const task = runner.create({ projectId: null, brief: "", workdir: "/tmp/p", attachments: ["/Users/g/shot.png"] });
    expect(task.title).toBe("shot.png");
  });

  it("names a task after its brief's first line without the box's formatting", () => {
    expect(taskTitle("**Prepara** l'offerta *di gennaio*\n\n- usare il modello", [])).toBe(
      "Prepara l'offerta di gennaio",
    );
    expect(taskTitle("- usare il modello\n- le date", [])).toBe("usare il modello");
    expect(taskTitle("1\\. Prepara 5 \\* 3", [])).toBe("1. Prepara 5 * 3");
  });

  it("refuses a follow-up while the task works or waits", async () => {
    const { store, runner } = setup();
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    const done = runner.start(task.id);
    expect(() => runner.followUp(task.id, "faster")).toThrow(/still running/);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.stop(task.id);
    await done;
    expect(() => runner.followUp(task.id, "go on")).not.toThrow();
  });

  it("edits the copies a quick edit was given and leaves a review", async () => {
    const { runner } = setup();
    const task = runner.create({
      projectId: null,
      brief: "Fix the typos",
      workdir: "/tmp/q",
      attachments: ["/tmp/q/letter.docx"],
    });
    const final = await runner.start(task.id);
    expect(final.status).toBe("done");
    expect(final.files).toEqual([{ path: "/tmp/q/letter.docx", kind: "update", role: "made" }]);
    expect(final.review?.decided).toHaveLength(1);
  });

  it("refuses an answer when no question is open", () => {
    const { runner } = setup();
    const task = runner.create({ projectId: null, brief: "Hello", workdir: "/tmp/p" });
    expect(() => runner.answer(task.id, ["yes"])).toThrow(/is not waiting/);
  });
});

describe("TaskRunner when a run fails with a message for the user", () => {
  it("saves the failure in the app's language", async () => {
    const store = new Store(":memory:");
    const engine: Engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      // It fails before its first event, as the engine does when the key is gone.
      run: () => ({
        [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new UserError("error.taskKeyGone")) }),
      }),
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(
      store,
      engine,
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      () => "it",
    );
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    await runner.start(task.id);
    expect(store.getTask(task.id)).toMatchObject({
      status: "failed",
      error:
        "Questa attività usava la chiave API del corso, che non è più salvata. Incollala di nuovo in Impostazioni.",
    });
  });
});

describe("TaskRunner when a project's folder is gone", () => {
  const recording = (language: "en" | "it" = "en") => {
    const runs: string[] = [];
    const engine: Engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      async *run({ task }: RunContext) {
        runs.push(task.id);
        yield { type: "done" } satisfies EngineEvent;
      },
      answer: () => false,
      decide: () => false,
    };
    const store = new Store(":memory:");
    const runner = new TaskRunner(
      store,
      engine,
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      () => language,
    );
    return { store, runner, runs };
  };
  const parents: string[] = [];
  const parent = async () => {
    const made = await mkdtemp(join(tmpdir(), "tw-gone-"));
    parents.push(made);
    return made;
  };
  afterAll(() => Promise.all(parents.map((p) => rm(p, { recursive: true }))));
  const gone = async () => join(await parent(), "Business", "AI");
  const there = (path: string) =>
    access(path).then(
      () => true,
      () => false,
    );

  it("fails a new task with a sentence that names the folder, before the engine starts, and never makes the folder", async () => {
    const { store, runner, runs } = recording();
    const folder = await gone();
    const task = runner.create({ projectId: "p", brief: "Sum up the quotes", workdir: folder });
    await runner.start(task.id);
    expect(store.getTask(task.id)).toMatchObject({
      status: "failed",
      error: `This task's folder could not be found: ${folder}. It may have been moved or renamed, or its drive or cloud storage may be disconnected. Restore it to its original location, or choose the folder again on the project page.`,
    });
    expect(runs).toEqual([]);
    expect(await there(folder)).toBe(false);
  });

  it("says it in the app's language", async () => {
    const { store, runner } = recording("it");
    const folder = await gone();
    const task = runner.create({ projectId: "p", brief: "Riassumi i preventivi", workdir: folder });
    await runner.start(task.id);
    expect(store.getTask(task.id)?.error).toBe(
      `Impossibile trovare la cartella di questa attività: ${folder}. Potrebbe essere stata spostata o rinominata, oppure il disco o il servizio cloud potrebbe essere scollegato. Riportala nella posizione originale o scegli di nuovo la cartella nella pagina del progetto.`,
    );
  });

  it("fails a follow-up when the folder was renamed after the first run", async () => {
    const { runner, runs } = recording();
    const root = await parent();
    const folder = join(root, "Business");
    await mkdir(folder);
    const task = runner.create({ projectId: "p", brief: "Sum up the quotes", workdir: folder });
    expect((await runner.start(task.id)).status).toBe("done");
    await rename(folder, join(root, "Business 2026"));
    runner.followUp(task.id, "Add the totals");
    const after = await runner.start(task.id, "Add the totals");
    expect(after.status).toBe("failed");
    expect(after.error).toContain(`This task's folder could not be found: ${folder}.`);
    expect(runs).toEqual([task.id]);
    expect(await there(folder)).toBe(false);
  });

  it("fails when the folder's path is now a file", async () => {
    const { store, runner, runs } = recording();
    const folder = join(await parent(), "AI");
    await writeFile(folder, "");
    const task = runner.create({ projectId: "p", brief: "Sum up the quotes", workdir: folder });
    await runner.start(task.id);
    expect(store.getTask(task.id)?.error).toContain(`This task's folder could not be found: ${folder}.`);
    expect(runs).toEqual([]);
  });

  it("says to start a new task when the project now uses another folder", async () => {
    const { store, runner, runs } = recording();
    const root = await parent();
    const folder = join(root, "Business");
    await mkdir(folder);
    store.saveProject({
      id: "p",
      name: "Business",
      description: "",
      folder,
      instructions: "",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    const task = runner.create({ projectId: "p", brief: "Sum up the quotes", workdir: folder });
    expect((await runner.start(task.id)).status).toBe("done");
    // The folder is renamed, and the user chooses it again on the project's page.
    const moved = join(root, "Business 2026");
    await rename(folder, moved);
    const project = store.getProject("p");
    if (!project) throw new Error("The project is gone");
    store.saveProject({ ...project, folder: moved });
    runner.followUp(task.id, "Add the totals");
    const after = await runner.start(task.id, "Add the totals");
    expect(after).toMatchObject({
      status: "failed",
      error: `This task used a folder that no longer exists: ${folder}. The project now points to a different folder, so start a new task in the project.`,
      workdir: folder,
    });
    expect(runs).toEqual([task.id]);
    expect(await there(folder)).toBe(false);
  });

  it("says that in Italian too", async () => {
    const { store, runner } = recording("it");
    const root = await parent();
    const moved = join(root, "Attività 2026");
    await mkdir(moved);
    const folder = join(root, "Attività");
    store.saveProject({
      id: "p",
      name: "Attività",
      description: "",
      folder: moved,
      instructions: "",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    const task = runner.create({ projectId: "p", brief: "Riassumi i preventivi", workdir: folder });
    await runner.start(task.id);
    expect(store.getTask(task.id)?.error).toBe(
      `Questa attività usava una cartella che non esiste più: ${folder}. Il progetto ora usa un'altra cartella, quindi avvia una nuova attività nel progetto.`,
    );
  });

  it("moves the tasks saved for later with the project's folder, and leaves the ones that ran", async () => {
    const { store, runner, runs } = recording();
    const root = await parent();
    const folder = join(root, "Business");
    await mkdir(folder);
    store.saveProject({
      id: "p",
      name: "Business",
      description: "",
      folder,
      instructions: "",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    const ran = runner.create({ projectId: "p", brief: "Sum up the quotes", workdir: folder });
    expect((await runner.start(ran.id)).status).toBe("done");
    const elsewhere = join(root, "price list.pdf");
    const saved = runner.create({
      projectId: "p",
      brief: `Check the totals of [may.xlsx](<${folder}/quotes/may.xlsx>) and [price list.pdf](<${elsewhere}>)`,
      workdir: folder,
      attachments: [join(folder, "quotes", "may.xlsx"), elsewhere],
    });
    // The folder is renamed, and the user chooses it again on the project's page.
    const moved = join(root, "Business 2026");
    await rename(folder, moved);
    runner.moveDrafts("p", folder, moved);
    // The file attached from inside the folder moved with it. The one from elsewhere didn't.
    const files = [join(moved, "quotes", "may.xlsx"), elsewhere];
    expect(store.getTask(saved.id)).toMatchObject({ status: "draft", workdir: moved, attachments: files });
    expect(store.getTask(saved.id)?.messages[0]?.attachments).toEqual(files);
    expect(store.getTask(saved.id)?.brief).toBe(
      `Check the totals of [may.xlsx](<${moved}/quotes/may.xlsx>) and [price list.pdf](<${elsewhere}>)`,
    );
    expect(store.getTask(ran.id)?.workdir).toBe(folder);
    const project = store.getProject("p");
    if (!project) throw new Error("The project is gone");
    store.saveProject({ ...project, folder: moved });
    await runner.startSaved(saved.id, async (t) => t.attachments);
    await waitFor(() => store.getTask(saved.id)?.status === "done");
    expect(runs).toEqual([ran.id, saved.id]);
    // The AI and the conversation get the file by its path from the folder it works in.
    const sent = `Check the totals of [may.xlsx](<./quotes/may.xlsx>) and [price list.pdf](<${elsewhere}>)`;
    expect(store.getTask(saved.id)).toMatchObject({ brief: sent, messages: [{ text: sent }] });
  });

  it("points at the project's page while the project's own folder is gone too", async () => {
    const { store, runner } = recording();
    const folder = await gone();
    store.saveProject({
      id: "p",
      name: "Business",
      description: "",
      folder: join(await parent(), "Elsewhere"),
      instructions: "",
      createdAt: "2026-12-01T09:00:00.000Z",
    });
    const task = runner.create({ projectId: "p", brief: "Sum up the quotes", workdir: folder });
    await runner.start(task.id);
    expect(store.getTask(task.id)?.error).toContain(`This task's folder could not be found: ${folder}.`);
  });

  it("leaves a quick task's folder to the engine", async () => {
    const { runner, runs } = recording();
    const task = runner.create({ projectId: null, brief: "Sum up the quotes", workdir: await gone() });
    expect((await runner.start(task.id)).status).toBe("done");
    expect(runs).toEqual([task.id]);
  });
});

describe("TaskRunner and the program each AI runs through", () => {
  it("marks a task its AI's program is too old for, and clears the mark when the next run starts", async () => {
    const store = new Store(":memory:");
    let updated = false;
    const engine: Engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "low" }),
      choices: async () => ({ ai: "claude", provider: "claude", lists: [] }),
      async *run() {
        if (!updated)
          throw new CliTooOld("claude", "error.claudeFolderSettings", {
            files: "/p/.mcp.json",
            min: "2",
            version: "1",
          });
        yield { type: "message", text: "Done" };
      },
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(store, engine, () => {});
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p", provider: "claude" });
    await runner.start(task.id);
    expect(store.getTask(task.id)).toMatchObject({
      status: "failed",
      error: expect.stringContaining("Settings > AI accounts"),
      updateCli: "claude",
    });

    updated = true;
    await runner.start(task.id, "Try again");
    const after = store.getTask(task.id);
    expect(after?.status).toBe("done");
    expect(after).not.toHaveProperty("updateCli");
  });

  it("keeps the mark on a task Tost Work closed on whose resume finds the program too old", async () => {
    const store = new Store(":memory:");
    const engine: Engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "low" }),
      choices: async () => ({ ai: "claude", provider: "claude", lists: [] }),
      // The check throws before the run's first event, as checkClaudeFolder does.
      async *run() {
        yield* [] as EngineEvent[];
        throw new CliTooOld("claude", "error.claudeFolderSettings", { files: "/p/.mcp.json", min: "2", version: "1" });
      },
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(store, engine, () => {});
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p", provider: "claude" });
    store.saveTask({ ...(store.getTask(task.id) as Task), status: "stopped", interrupted: true, sessionId: "s1" });
    runner.resume(task.id);
    await waitFor(() => store.getTask(task.id)?.error != null && !runner.isRunning(task.id));
    expect(store.getTask(task.id)).toMatchObject({ status: "stopped", interrupted: true, updateCli: "claude" });
  });

  it("says which AIs a working task is using, until its run has ended", async () => {
    const store = new Store(":memory:");
    let finish = () => {};
    const engine: Engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "low" }),
      choices: async () => ({ ai: "claude", provider: "claude", lists: [] }),
      async *run() {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        yield { type: "message", text: "Done" };
      },
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(store, engine, () => {});
    expect(runner.providersInUse()).toEqual([]);
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p", provider: "claude" });
    const run = runner.start(task.id);
    expect(runner.providersInUse()).toEqual(["claude"]);
    await waitFor(() => store.getTask(task.id)?.status === "running");
    finish();
    await run;
    expect(runner.providersInUse()).toEqual([]);
  });
});

describe("TaskRunner when the sandbox can't start", () => {
  it("saves what's missing with the sentence, and clears it when the next run starts", async () => {
    const store = new Store(":memory:");
    const readiness = {
      ready: false,
      missing: ["socat" as const],
      distro: { id: "ubuntu", like: ["debian"], name: "Ubuntu", version: "24.04" },
      appArmorRestrictsUserns: true,
    };
    let fixed = false;
    const engine: Engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "low" }),
      choices: async () => ({ ai: "claude", provider: "claude", lists: [] }),
      async *run() {
        if (!fixed) throw new SandboxNotReady("claude", readiness);
        yield { type: "message", text: "Done" };
      },
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(
      store,
      engine,
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      () => "it",
    );
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    await runner.start(task.id);
    expect(store.getTask(task.id)).toMatchObject({
      status: "failed",
      error: expect.stringMatching(/Claude non può ancora lavorare in sicurezza.*socat non è installato/),
      sandboxNotReady: readiness,
    });

    fixed = true;
    await runner.start(task.id, "Try again");
    const after = store.getTask(task.id);
    expect(after?.status).toBe("done");
    expect(after).not.toHaveProperty("sandboxNotReady");
  });

  it("runs the task again with the prompt that didn't run, from the notice's Check and try again", async () => {
    const store = new Store(":memory:");
    const readiness = {
      ready: false,
      missing: ["socat" as const],
      distro: { id: "ubuntu", like: ["debian"], name: "Ubuntu", version: "24.04" },
      appArmorRestrictsUserns: null,
    };
    const prompts: (string | null)[] = [];
    let fixed = false;
    const engine: Engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "low" }),
      choices: async () => ({ ai: "claude", provider: "claude", lists: [] }),
      async *run({ followUp }) {
        prompts.push(followUp);
        if (!fixed) throw new SandboxNotReady("claude", readiness);
        yield { type: "message", text: "Done" };
      },
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(store, engine, () => {});
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    await runner.start(task.id);
    expect(store.getTask(task.id)?.sandboxNotReady).toEqual(readiness);

    // The first run failed before it reached the AI, so the brief runs: no follow-up prompt.
    fixed = true;
    runner.resume(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts).toEqual([null, null]);

    // A follow-up that failed on the sandbox runs again with the same instruction.
    fixed = false;
    runner.followUp(task.id, "Make it shorter");
    await runner.start(task.id, "Make it shorter");
    expect(store.getTask(task.id)).toMatchObject({ status: "failed", sandboxNotReady: readiness });
    fixed = true;
    runner.resume(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts.slice(2)).toEqual(["Make it shorter", "Make it shorter"]);

    // A task that failed for another reason can't be resumed this way.
    store.saveTask({ ...(store.getTask(task.id) as Task), status: "failed", error: "Offline" });
    expect(() => runner.resume(task.id)).toThrow(/Only a task stopped when Tost Work closed/);
  });
});

describe("TaskRunner when a task mustn't run yet", () => {
  it("fails the run with the reason before the engine starts", async () => {
    const store = new Store(":memory:");
    const runs: string[] = [];
    const engine: Engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "low" }),
      choices: async () => ({ ai: "claude", provider: "claude", lists: [] }),
      async *run({ task }) {
        runs.push(task.id);
        yield { type: "done" };
      },
      answer: () => false,
      decide: () => false,
    };
    let allowed = false;
    const runner = new TaskRunner(
      store,
      engine,
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (task) => {
        if (task.provider === "claude" && !allowed) throw new UserError("error.unconfinedNotOk");
      },
    );
    const task = runner.create({ projectId: null, brief: "Plan the week", workdir: "/w", provider: "claude" });
    await runner.start(task.id);
    expect(runs).toEqual([]);
    expect(store.getTask(task.id)).toMatchObject({ status: "failed", error: expect.stringMatching(/did not start/) });
    allowed = true;
    await runner.start(task.id, "Plan the week");
    expect(runs).toEqual([task.id]);
  });
});

describe("TaskRunner replaying a run the sandbox stopped", () => {
  const readiness = {
    ready: false,
    missing: ["socat" as const],
    distro: { id: "ubuntu", like: ["debian"], name: "Ubuntu", version: "24.04" },
    appArmorRestrictsUserns: null,
  };

  /** An engine that runs each step in turn, and fails at the sandbox check while `blocked` is on. */
  function blockable(steps: (() => EngineEvent[])[]) {
    const state = { blocked: false };
    const prompts: (string | null)[] = [];
    const engine: Engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "low" }),
      choices: async () => ({ ai: "claude", provider: "claude", lists: [] }),
      async *run({ followUp }) {
        prompts.push(followUp);
        if (state.blocked) throw new SandboxNotReady("claude", readiness);
        for (const e of steps.shift()?.() ?? []) yield e;
        yield { type: "done" };
      },
      answer: () => false,
      decide: () => false,
    };
    const store = new Store(":memory:");
    const runner = new TaskRunner(store, engine, () => {}, undefined, {
      keep: async (_t, path) => ({ path, copy: `/k${path}`, at: "", reason: "overwrite" }),
      trash: async () => {},
      restore: async () => {},
      drop: async () => {},
      missing: async () => false,
    });
    const task = runner.create({ projectId: null, brief: "Who pays the transport?", workdir: "/w" });
    /** Fixes the sandbox, resumes, and gives the prompt the replayed run got. */
    const resumeFixed = async () => {
      expect(store.getTask(task.id)?.sandboxNotReady).toEqual(readiness);
      state.blocked = false;
      const before = prompts.length;
      runner.resume(task.id);
      await waitFor(() => prompts.length > before && !runner.isRunning(task.id));
      expect(store.getTask(task.id)?.status).toBe("done");
      expect(store.getTask(task.id)).not.toHaveProperty("sandboxRun");
      return prompts.at(-1);
    };
    return { state, prompts, store, runner, task, resumeFixed };
  }

  it("replays the brief when the first run failed", async () => {
    const { state, runner, task, resumeFixed } = blockable([]);
    state.blocked = true;
    await runner.start(task.id);
    expect(await resumeFixed()).toBeNull();
  });

  it("replays a follow-up", async () => {
    const { state, runner, task, resumeFixed } = blockable([() => [{ type: "message", text: "Done." }]]);
    await runner.start(task.id);
    state.blocked = true;
    runner.followUp(task.id, "Make it shorter");
    await runner.start(task.id, "Make it shorter");
    expect(await resumeFixed()).toBe("Make it shorter");
  });

  it("replays the answer to a question, not the brief", async () => {
    const { state, prompts, store, runner, task, resumeFixed } = blockable([asks]);
    await runner.start(task.id);
    state.blocked = true;
    runner.answer(task.id, ["Client"]);
    await waitFor(() => store.getTask(task.id)?.status === "failed");
    const answer = 'My answer to your question "Which goal?": Client';
    expect(prompts.at(-1)).toBe(answer);
    expect(await resumeFixed()).toBe(answer);
  });

  it("replays a decision on an approval", async () => {
    const approval = { id: "a1", action: "overwrite" as const, paths: ["/w/plan.xlsx"] };
    const { state, prompts, store, runner, task, resumeFixed } = blockable([() => [{ type: "approval", approval }]]);
    await runner.start(task.id);
    state.blocked = true;
    await runner.decide(task.id, "allow");
    await waitFor(() => store.getTask(task.id)?.status === "failed");
    const note = decisionNote(approval, "allow");
    expect(prompts.at(-1)).toBe(note);
    expect(await resumeFixed()).toBe(note);
  });

  it("replays the resume note of a task Tost Work closed on", async () => {
    const { state, store, runner, task, resumeFixed } = blockable([]);
    store.saveTask({
      ...(store.getTask(task.id) as Task),
      status: "stopped",
      interrupted: true,
      sessionId: "s1",
    });
    state.blocked = true;
    runner.resume(task.id);
    await waitFor(() => store.getTask(task.id)?.sandboxNotReady !== undefined && !runner.isRunning(task.id));
    // Still stopped and resumable, with what the notice needs on it.
    expect(store.getTask(task.id)).toMatchObject({ status: "stopped", interrupted: true });
    expect(await resumeFixed()).toBe(RESUME_PROMPT);
  });
});

describe("decisionNote", () => {
  const overwrite = { id: "a", action: "overwrite" as const, paths: ["/w/a.docx"] };
  it("tells the agent where its version goes for each choice on an overwrite", () => {
    expect(decisionNote(overwrite, "allow")).toMatch(/go ahead and replace/);
    expect(decisionNote(overwrite, "refuse")).toMatch(/new name/);
    expect(decisionNote(overwrite, "discard")).toMatch(/Don't save it/);
  });
  it("names the place deleted files went as the system does", () => {
    const remove = { ...overwrite, action: "delete" as const };
    expect(decisionNote(remove, "allow", "darwin")).toContain("moved them to the Trash.");
    expect(decisionNote(remove, "allow", "win32")).toContain("moved them to the Recycle Bin.");
  });
  it("keeps the files when a deletion is refused", () => {
    expect(decisionNote({ ...overwrite, action: "delete" }, "refuse")).toMatch(/keep \/w\/a.docx/);
  });
});

describe("titleFrom", () => {
  it("uses the first line and cuts long ones at a word", () => {
    expect(titleFrom("Fix the typos\nand more")).toBe("Fix the typos");
    // The cut lands on "from", which may be a partial word, so it goes too.
    expect(titleFrom("Write a proposal for Alpi Logistica from yesterday's call notes using our template", 40)).toBe(
      "Write a proposal for Alpi Logistica…",
    );
  });
});

describe("TaskRunner notifications", () => {
  it("finishes the task even when the change callback throws", async () => {
    const store = new Store(":memory:");
    const engine = new FakeEngine({ ...PROPOSAL_SCRIPT, question: undefined }, 0);
    const runner = new TaskRunner(store, engine, () => {
      throw new Error("Object has been destroyed");
    });
    const task = runner.create({
      projectId: null,
      brief: "Write a proposal",
      workdir: "/tmp/p",
      attachments: ["/notes.docx"],
    });
    const final = await runner.start(task.id);
    expect(final.status).toBe("done");
    expect(store.getTask(task.id)?.attachments).toEqual(["/notes.docx"]);
  });
});

describe("TaskRunner with an answer as it's written", () => {
  it("passes the words on without saving them, keeps them as the draft, and drops it with the message", async () => {
    const store = new Store(":memory:");
    const saves: Task[] = [];
    const words: string[] = [];
    let draftBeforeMessage = "";
    let runner: TaskRunner;
    const engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "e" }),
      async *run(ctx: RunContext): AsyncIterable<EngineEvent> {
        yield { type: "text", text: "Both calls " };
        yield { type: "text", text: "went well." };
        draftBeforeMessage = runner.draft(ctx.task.id);
        yield { type: "message", text: "Both calls went well." };
      },
      answer: () => false,
      decide: () => false,
    } as unknown as Engine;
    runner = new TaskRunner(
      store,
      engine,
      (t) => saves.push(t),
      undefined,
      undefined,
      (_id, text) => words.push(text),
    );
    const task = runner.create({ projectId: null, brief: "Sum up", workdir: "/tmp/p", attachments: [] });
    const final = await runner.start(task.id);
    expect(words).toEqual(["Both calls ", "went well."]);
    expect(draftBeforeMessage).toBe("Both calls went well.");
    expect(runner.draft(task.id)).toBe("");
    expect(final.messages.at(-1)?.text).toBe("Both calls went well.");
    // Saved when made, at the start, for the message and at the end: never for a word.
    expect(saves.map((t) => t.status)).toEqual(["draft", "running", "running", "done"]);
  });
});

describe("TaskRunner with a note between steps", () => {
  it("keeps the note in the activity and starts the next words as a new draft, in the window too", async () => {
    const store = new Store(":memory:");
    const heard: [string, boolean | undefined][] = [];
    let draftAfterNote = "";
    let runner: TaskRunner;
    const engine = {
      defaults: async () => ({ provider: "claude", model: "m", effort: "e" }),
      async *run(ctx: RunContext): AsyncIterable<EngineEvent> {
        yield { type: "text", text: "Reading the notes." };
        yield { type: "activity", kind: "note", target: "Reading the notes." };
        yield { type: "text", text: "Done." };
        draftAfterNote = runner.draft(ctx.task.id);
        yield { type: "message", text: "Done." };
      },
      answer: () => false,
      decide: () => false,
    } as unknown as Engine;
    runner = new TaskRunner(
      store,
      engine,
      () => {},
      undefined,
      undefined,
      (_id, text, restart) => heard.push([text, restart]),
    );
    const task = runner.create({ projectId: null, brief: "Sum up", workdir: "/tmp/p", attachments: [] });
    const final = await runner.start(task.id);
    expect(heard).toEqual([
      ["Reading the notes.", undefined],
      ["", true],
      ["Done.", undefined],
    ]);
    expect(draftAfterNote).toBe("Done.");
    expect(final.activity?.map((a) => [a.kind, a.target])).toEqual([["note", "Reading the notes."]]);
  });
});

describe("TaskRunner when passing on words fails", () => {
  it("still finishes the task with the whole answer", async () => {
    const store = new Store(":memory:");
    const runner = new TaskRunner(
      store,
      new FakeEngine({ ...PROPOSAL_SCRIPT, question: undefined }, 0),
      () => {},
      undefined,
      undefined,
      () => {
        throw new Error("Object has been destroyed");
      },
    );
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p", attachments: [] });
    const final = await runner.start(task.id);
    expect(final.status).toBe("done");
    expect(final.messages.at(-1)?.text).toBe(PROPOSAL_SCRIPT.summary);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("TaskRunner when saving fails", () => {
  const brokenSetup = () => {
    const store = new Store(":memory:");
    const runner = new TaskRunner(store, new FakeEngine(PROPOSAL_SCRIPT, 0), () => {});
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    const save = store.saveTask.bind(store);
    return { store, runner, task, save };
  };

  it("doesn't leave the task marked as running when the first save fails", async () => {
    const { store, runner, task, save } = brokenSetup();
    store.saveTask = (t) => {
      if (t.status === "running") throw new Error("disk full");
      save(t);
    };
    const final = await runner.start(task.id);
    expect(final.status).toBe("failed");
    expect(final.error).toBe("disk full");
    expect(runner.isRunning(task.id)).toBe(false);
  });

  it("logs, instead of rejecting, when even the failure can't be saved", async () => {
    const { store, runner, task } = brokenSetup();
    store.saveTask = () => {
      throw new Error("disk gone");
    };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    runner.launch(task.id);
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce());
    expect(String(log.mock.calls[0]?.[1])).toMatch(/disk gone/);
    expect(runner.isRunning(task.id)).toBe(false);
    log.mockRestore();
  });
});

/**
 * An engine like Codex: the agent asks, ends its turn, and the user's reply starts the next run. Each run plays the
 * next step of the script; `hold` keeps a run open until released, as when the agent is still ending its turn.
 */
function turnTaking(
  steps: ((ctx: RunContext) => EngineEvent[])[],
  trash: (path: string) => Promise<void> = async () => {},
) {
  const prompts: (string | null)[] = [];
  let release: (() => void) | null = null;
  const engine: Engine = {
    defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
    choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
    async *run(ctx) {
      prompts.push(ctx.followUp);
      const step = steps.shift();
      for (const e of step?.(ctx) ?? []) yield e;
      if (holding) await new Promise<void>((r) => (release = r));
      // Codex ends every run with done, even one whose agent ended its turn to wait.
      yield { type: "done" };
    },
    answer: () => false,
    decide: () => false,
  };
  let holding = false;
  const store = new Store(":memory:");
  const statuses: string[] = [];
  const runner = new TaskRunner(store, engine, (t) => statuses.push(t.status), undefined, {
    keep: async (_t, path) => ({ path, copy: `/k${path}`, at: "", reason: "overwrite" }),
    trash: async (_t, path) => trash(path),
    restore: async () => {},
    drop: async () => {},
    missing: async () => false,
  });
  const task = runner.create({ projectId: null, brief: "Prepare the call", workdir: "/w" });
  return {
    store,
    runner,
    task,
    prompts,
    statuses,
    hold: () => {
      holding = true;
    },
    release: () => {
      holding = false;
      release?.();
    },
  };
}

const asks = (): EngineEvent[] => [
  { type: "question", question: { id: "q1", text: "Which goal?", options: ["A", "B"] } },
];

describe("TaskRunner when the agent ends its turn to wait", () => {
  it("keeps the task waiting, and the answer starts the next run as a message", async () => {
    const { store, runner, task, prompts } = turnTaking([asks, () => [{ type: "message", text: "Done." }]]);
    const first = await runner.start(task.id);
    expect(first.status).toBe("needs-you");
    expect(first.question?.text).toBe("Which goal?");

    runner.answer(task.id, ["B"]);
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts).toEqual([null, 'My answer to your question "Which goal?": B']);
    expect(store.getTask(task.id)?.messages.map((m) => m.text)).toEqual(["Prepare the call", "B", "Done."]);
  });

  it("sends a late decision to the next run, after keeping the copy", async () => {
    const approval = { id: "a1", action: "overwrite" as const, paths: ["/w/plan.xlsx"] };
    const { store, runner, task, prompts } = turnTaking([() => [{ type: "approval", approval }], () => []]);
    expect((await runner.start(task.id)).status).toBe("needs-you");
    await runner.decide(task.id, "allow");
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts[1]).toMatch(/allowed replacing \/w\/plan\.xlsx.*kept a copy/);
    expect(store.getTask(task.id)?.kept?.[0]?.path).toBe("/w/plan.xlsx");
  });

  it("allows deleting a file that's already gone, and trashes the others", async () => {
    const approval = { id: "a1", action: "delete" as const, paths: ["/w/gone.txt", "/w/old.txt", "/w/made.txt"] };
    const trashed: string[] = [];
    const made = {
      type: "file" as const,
      change: { path: "/w/made.txt", kind: "add" as const, role: "made" as const },
    };
    const { store, runner, task } = turnTaking(
      [() => [made, { type: "approval", approval }], () => []],
      async (path) => {
        if (path.endsWith("gone.txt") || path.endsWith("made.txt"))
          throw Object.assign(new Error(`ENOENT: no such file or directory, realpath '${path}'`), { code: "ENOENT" });
        trashed.push(path);
      },
    );
    await runner.start(task.id);
    await runner.decide(task.id, "allow");
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(trashed).toEqual(["/w/old.txt"]);
    // A file the task made and that's gone now shows as deleted; one it never had isn't added.
    expect(store.getTask(task.id)?.files.map((f) => [f.path, f.kind])).toEqual([
      ["/w/old.txt", "delete"],
      ["/w/made.txt", "delete"],
    ]);
  });

  it("doesn't take a link to a missing file for a missing file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tw-runner-link-"));
    const link = join(dir, "link.txt");
    await symlink(join(dir, "nowhere.txt"), link);
    const approval = { id: "a1", action: "delete" as const, paths: [link] };
    const { runner, task } = turnTaking([() => [{ type: "approval", approval }], () => []], async (path) => {
      throw Object.assign(new Error(`ENOENT: no such file or directory, realpath '${path}'`), { code: "ENOENT" });
    });
    await runner.start(task.id);
    await expect(runner.decide(task.id, "allow")).rejects.toThrow(/ENOENT/);
  });

  it("holds an answer that comes while the turn is still ending, then sends it", async () => {
    const { store, runner, task, prompts, statuses, hold, release } = turnTaking([asks, () => []]);
    hold();
    const first = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.answer(task.id, ["A"]);
    expect(prompts).toHaveLength(1);
    const answered = statuses.length;
    release();
    await first;
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts).toEqual([null, 'My answer to your question "Which goal?": A']);
    // The first run's end doesn't show the task as done while the answer waits for the next run.
    const between = statuses.slice(answered, statuses.lastIndexOf("done"));
    expect(between).not.toContain("done");
  });

  it("sends a round's answers under their questions", async () => {
    const round = (): EngineEvent[] => [
      {
        type: "question",
        question: {
          id: "r1",
          text: "Which goal?",
          options: ["A", "B"],
          more: [{ text: "When?", options: ["Now", "Later"] }],
        },
      },
    ];
    const { store, runner, task, prompts } = turnTaking([round, () => [{ type: "message", text: "Done." }]]);
    runner.launch(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.answer(task.id, ["B", "Later"]);
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts[1]).toBe(
      "My answers to your questions, each under its question:\n\nWhich goal?\n→ B\n\nWhen?\n→ Later",
    );
    // The task keeps each answer with its question, for the line that opens on the task screen.
    expect(store.getTask(task.id)?.messages.at(-2)?.answers).toEqual([
      { question: "Which goal?", answer: "B" },
      { question: "When?", answer: "Later" },
    ]);
  });

  it("sends the answers ticked on a question that takes several, one to a line, with the user's words", async () => {
    const ask = (): EngineEvent[] => [
      {
        type: "question",
        question: { id: "m1", text: "Which activities?", options: ["Hiking", "Museum", "Dinner"], many: true },
      },
    ];
    const { store, runner, task, prompts } = turnTaking([ask, () => [{ type: "message", text: "Done." }]]);
    runner.launch(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    expect(() => runner.answer(task.id, [{ picked: ["Dinner", "Hiking"], own: " A boat trip " }])).not.toThrow();
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts[1]).toBe(
      'My answer to your question "Which activities?", where I could choose more than one:\n- Hiking\n- Dinner\nAlso, in my own words: A boat trip',
    );
    expect(store.getTask(task.id)?.messages.at(-2)?.answers).toEqual([
      { question: "Which activities?", answer: "A boat trip", picked: ["Hiking", "Dinner"] },
    ]);
  });

  it("refuses ticked boxes for a question that takes one answer", async () => {
    const { store, runner, task } = turnTaking([asks]);
    runner.launch(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    expect(() => runner.answer(task.id, [{ picked: ["A"], own: "" }])).toThrow(/fits each question/);
    expect(store.getTask(task.id)?.status).toBe("needs-you");
  });

  it("refuses a round with an answer missing", async () => {
    const round = (): EngineEvent[] => [
      {
        type: "question",
        question: { id: "r1", text: "Which goal?", options: ["A", "B"], more: [{ text: "When?", options: ["Now"] }] },
      },
    ];
    const { store, runner, task } = turnTaking([round]);
    runner.launch(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    expect(() => runner.answer(task.id, ["B"])).toThrow(/one answer per question/);
    expect(store.getTask(task.id)?.question?.id).toBe("r1");
  });

  it("resumes a task Tost Work closed on, in its conversation or from the brief", async () => {
    const { store, runner, task, prompts } = turnTaking([() => [], () => [], () => [], () => []]);
    expect(() => runner.resume(task.id)).toThrow(/Only a task stopped when Tost Work closed/);

    // Closed before the agent's first answer: no conversation yet, so the brief runs again.
    store.saveTask({ ...task, status: "running" });
    store.stopInterrupted("2026-10-27T00:00:00Z");
    expect(store.getTask(task.id)).toMatchObject({ status: "stopped", interrupted: true });
    runner.resume(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(prompts).toEqual([null]);
    expect(store.getTask(task.id)?.interrupted).toBeUndefined();

    // A resume that fails before the run starts, as offline, stays resumable and says why.
    const offline: Engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      // biome-ignore lint/correctness/useYield: it fails before its first event, as the engine does offline.
      async *run() {
        throw new Error("Tost Work can't reach ChatGPT.");
      },
      answer: () => false,
      decide: () => false,
    };
    store.saveTask({ ...(store.getTask(task.id) as Task), status: "running" });
    store.stopInterrupted("2026-10-27T00:00:00Z");
    await new TaskRunner(store, offline, () => {}).start(task.id);
    expect(store.getTask(task.id)).toMatchObject({
      status: "stopped",
      interrupted: true,
      error: "Tost Work can't reach ChatGPT.",
    });
    // Back online, Resume works.
    runner.resume(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(store.getTask(task.id)?.interrupted).toBeUndefined();
    expect(store.getTask(task.id)?.error).toBeNull();

    // Not while a kept copy is being put back: the run could write the same file.
    const gate: { finish: (() => void) | null } = { finish: null };
    const idle: Engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      async *run() {},
      answer: () => false,
      decide: () => false,
    };
    const slow = new TaskRunner(store, idle, () => {}, undefined, {
      keep: async () => null as never,
      trash: async () => {},
      restore: () => new Promise<void>((r) => (gate.finish = r)),
      drop: async () => {},
      missing: async () => false,
    });
    store.saveTask({
      ...(store.getTask(task.id) as Task),
      status: "stopped",
      interrupted: true,
      kept: [{ path: "/w/a.docx", copy: "/k/a.docx", at: "", reason: "overwrite" }],
    });
    const restoring = slow.restore(task.id, "/w/a.docx");
    expect(() => slow.resume(task.id)).toThrow(/Wait for the restore/);
    await waitFor(() => gate.finish !== null);
    gate.finish?.();
    await restoring;

    // Closed mid-conversation: the agent hears why it stopped and carries on.
    store.saveTask({ ...(store.getTask(task.id) as Task), sessionId: "s1", status: "running" });
    store.stopInterrupted("2026-10-27T00:00:01Z");
    runner.resume(task.id);
    await waitFor(() => prompts.length === 3 && store.getTask(task.id)?.status === "done");
    expect(prompts).toEqual([null, null, RESUME_PROMPT]);
  });

  it("stops a task that waits with no run left", async () => {
    const { store, runner, task, prompts } = turnTaking([asks]);
    await runner.start(task.id);
    runner.stop(task.id);
    expect(store.getTask(task.id)).toMatchObject({ status: "stopped", question: null });
    expect(prompts).toHaveLength(1);
  });
});

describe("the skill a task follows", () => {
  /** As the engine: a run that gets the skill chosen says so. */
  const given = (ctx: RunContext): EngineEvent[] => (ctx.task.skill ? [{ type: "chosen", skill: ctx.task.skill }] : []);

  it("runs each run on the skill chosen as it starts, and keeps every choice that ran", async () => {
    const seen: (string | undefined)[] = [];
    const { store, runner, task, hold, release } = turnTaking([
      (ctx) => {
        seen.push(ctx.task.skill);
        return [...given(ctx), ...asks()];
      },
      (ctx) => {
        seen.push(ctx.task.skill);
        return given(ctx);
      },
    ]);
    runner.setSkill(task.id, "proposals");
    hold();
    const first = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.skillRun === "proposals");
    // A change while the run works waits for the next run, and the run under way goes on.
    runner.setSkill(task.id, "price-table");
    expect(runner.isRunning(task.id)).toBe(true);
    expect(store.getTask(task.id)).toMatchObject({ skill: "price-table", skillRun: "proposals" });
    release();
    expect((await first).status).toBe("needs-you");
    runner.answer(task.id, ["B"]);
    await waitFor(() => store.getTask(task.id)?.status === "done");
    expect(seen).toEqual(["proposals", "price-table"]);
    expect(store.getTask(task.id)).toMatchObject({
      skillRun: "price-table",
      skillsChosen: ["proposals", "price-table"],
    });
  });

  it("lets the AI choose again, and a run on its choice keeps no skill of its own", async () => {
    const { store, runner, task } = turnTaking([given, given]);
    runner.setSkill(task.id, "proposals");
    await runner.start(task.id);
    expect(runner.setSkill(task.id, null).skill).toBeUndefined();
    runner.followUp(task.id, "Shorter", []);
    await runner.start(task.id, "Shorter");
    expect(store.getTask(task.id)?.skillRun).toBeUndefined();
    expect(store.getTask(task.id)?.skillsChosen).toEqual(["proposals"]);
  });

  it("keeps a choice the run couldn't follow out of the user's choices, and on the task for the next run", async () => {
    // The engine gives no skill, as when the one chosen was switched off in the project since.
    const { store, runner, task } = turnTaking([() => []]);
    runner.setSkill(task.id, "proposals");
    await runner.start(task.id);
    expect(store.getTask(task.id)).toMatchObject({ skill: "proposals", skillRun: "proposals" });
    expect(store.getTask(task.id)?.skillsChosen).toBeUndefined();
  });

  it("goes back to the AI's choice when the skill chosen is off in the project, keeping the skills followed", async () => {
    // The engine says the skill is off, as when the user switched it off in the project after the first run.
    const { store, runner, task } = turnTaking([given, (ctx) => [{ type: "skillOff", skill: ctx.task.skill ?? "" }]]);
    runner.setSkill(task.id, "proposals");
    await runner.start(task.id);
    runner.followUp(task.id, "Shorter", []);
    await runner.start(task.id, "Shorter");
    const after = store.getTask(task.id);
    expect(after?.skill).toBeUndefined();
    expect(after?.skillRun).toBeUndefined();
    expect(after?.skillsChosen).toEqual(["proposals"]);
  });

  it("keeps the skill of a task saved for later, which its editor can change or clear", () => {
    const { store, runner } = turnTaking([]);
    const saved = runner.create({ projectId: null, brief: "Write it", workdir: "/w", skill: "proposals" });
    expect(saved.skill).toBe("proposals");
    const input = { brief: "Write it", projectId: null, workdir: "/w", attachments: [] };
    expect(runner.updateDraft(saved.id, { ...input, skill: "minutes" }).skill).toBe("minutes");
    expect(runner.updateDraft(saved.id, input).skill).toBeUndefined();
    expect(store.getTask(saved.id)?.skill).toBeUndefined();
  });
});

describe("renaming and deleting tasks", () => {
  it("renames without moving the task in Recent, and refuses an empty name", async () => {
    const { store, runner, task } = turnTaking([]);
    const before = store.getTask(task.id)?.updatedAt;
    expect(runner.rename(task.id, "  Call notes  ").title).toBe("Call notes");
    expect(store.getTask(task.id)?.updatedAt).toBe(before);
    expect(() => runner.rename(task.id, "   ")).toThrow(/name/);
  });

  it("refuses to delete a running task, and deletes it once it's done", async () => {
    const { store, runner, task, hold, release } = turnTaking([() => []]);
    hold();
    const run = runner.start(task.id);
    await waitFor(() => runner.isRunning(task.id));
    expect(() => runner.remove(task.id)).toThrow(/Stop the task/);
    release();
    await run;
    runner.remove(task.id);
    expect(store.getTask(task.id)).toBeUndefined();
  });
});

describe("stopping a project's tasks", () => {
  it("stops the working and the waiting ones and waits for their runs, so none comes back after the delete", async () => {
    const { store, runner } = setup();
    // The project's folder is checked before a run starts, so it has to be there.
    const folder = await mkdtemp(join(tmpdir(), "tw-project-"));
    store.saveProject({ id: "p", name: "P", description: "", folder, instructions: "", createdAt: "2026-10-01" });
    const mine = runner.create({ projectId: "p", brief: "Write a proposal", workdir: folder });
    const other = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/q" });
    const runs = [runner.start(mine.id), runner.start(other.id)];
    await waitFor(() => store.getTask(mine.id)?.status === "needs-you");

    await runner.stopProject("p");
    expect(runner.isRunning(mine.id)).toBe(false);
    expect(store.getTask(mine.id)?.status).toBe("stopped");
    // Another project's task is not touched.
    expect(runner.isRunning(other.id)).toBe(true);

    store.removeProject("p");
    runner.stop(other.id);
    await Promise.all(runs);
    expect(store.getTask(mine.id)).toBeUndefined();
    expect(store.getTask(other.id)).toBeDefined();
    await rm(folder, { recursive: true });
  });
  it("won't remove a project while one of its done tasks puts a file back, and takes tasks again after", async () => {
    const store = new Store(":memory:");
    store.saveProject({ id: "p", name: "P", description: "", folder: "/p", instructions: "", createdAt: "2026-10-01" });
    const gate: { finish: (() => void) | null } = { finish: null };
    const idle: Engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      async *run() {},
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(store, idle, () => {}, undefined, {
      keep: async () => null as never,
      trash: async () => {},
      restore: () => new Promise<void>((r) => (gate.finish = r)),
      drop: async () => {},
      missing: async () => false,
    });
    const task = runner.create({ projectId: "p", brief: "Write a proposal", workdir: "/p" });
    store.saveTask({
      ...(store.getTask(task.id) as Task),
      status: "done",
      kept: [{ path: "/p/a.docx", copy: "/k/a.docx", at: "", reason: "overwrite" }],
    });
    const restoring = runner.restore(task.id, "/p/a.docx");
    await waitFor(() => gate.finish !== null);
    await expect(runner.stopProject("p")).rejects.toThrow(/saving files/);
    // Called off, so the project still takes tasks.
    expect(runner.create({ projectId: "p", brief: "Another", workdir: "/p" }).id).toBeTruthy();
    gate.finish?.();
    await restoring;
  });

  it("takes no new task for a project while it's being removed", async () => {
    const { store, runner } = setup();
    store.saveProject({ id: "p", name: "P", description: "", folder: "/p", instructions: "", createdAt: "2026-10-01" });
    const done = runner.create({ projectId: "p", brief: "Write a proposal", workdir: "/p" });
    store.saveTask({
      ...(store.getTask(done.id) as Task),
      status: "done",
      kept: [{ path: "/p/a.docx", copy: "/k/a.docx", at: "", reason: "overwrite" }],
    });
    await runner.stopProject("p");
    expect(() => runner.create({ projectId: "p", brief: "Write a proposal", workdir: "/p" })).toThrow(/does not exist/);
    // Another project still takes them.
    expect(runner.create({ projectId: null, brief: "Write a proposal", workdir: "/q" }).id).toBeTruthy();

    // Nor a file put back, which would save its task again.
    await expect(runner.restore(done.id, "/p/a.docx")).rejects.toThrow(/being removed/);
    runner.projectStays("p");
    expect(runner.create({ projectId: "p", brief: "Write a proposal", workdir: "/p" }).id).toBeTruthy();
  });
});

describe("stopping every task, before a reset of the app", () => {
  it("stops the working and the waiting tasks of every project and of none, and counts them for a restart first", async () => {
    const { store, runner } = setup();
    const folder = await mkdtemp(join(tmpdir(), "tw-project-"));
    store.saveProject({ id: "p", name: "P", description: "", folder, instructions: "", createdAt: "2026-10-01" });
    const mine = runner.create({ projectId: "p", brief: "Write a proposal", workdir: folder });
    const loose = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/q" });
    // Waiting for an answer with no run left, as after the app restarted.
    const waiting = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/q" });
    store.saveTask({ ...(store.getTask(waiting.id) as Task), status: "needs-you" });
    const runs = [runner.start(mine.id), runner.start(loose.id)];
    await waitFor(() => runner.isRunning(mine.id) && runner.isRunning(loose.id));
    expect(runner.busyCounts()).toEqual({ working: 2, waiting: 1 });

    await runner.stopEverything();
    await Promise.all(runs);
    for (const id of [mine.id, loose.id, waiting.id]) expect(store.getTask(id)?.status).toBe("stopped");
    expect(runner.busyCounts()).toEqual({ working: 0, waiting: 0 });
    await rm(folder, { recursive: true });
  });
});

describe("a rename while the run ends", () => {
  it("keeps the new name when the engine ends without a last event", async () => {
    let release: () => void = () => {};
    const engine: Engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      // Ends without yielding anything, as an engine may.
      async *run() {
        await new Promise<void>((r) => (release = r));
      },
      answer: () => false,
      decide: () => false,
    };
    const store = new Store(":memory:");
    const runner = new TaskRunner(store, engine, () => {});
    const task = runner.create({ projectId: null, brief: "Prepare the call", workdir: "/w" });
    const run = runner.start(task.id);
    await waitFor(() => runner.isRunning(task.id));
    runner.rename(task.id, "Call notes");
    release();
    const final = await run;
    expect(final).toMatchObject({ status: "done", title: "Call notes" });
    expect(store.getTask(task.id)?.title).toBe("Call notes");
  });
});

describe("tasks saved for later", () => {
  type Defaults = Awaited<ReturnType<Engine["defaults"]>>;
  const counting = () => {
    const runs: string[] = [];
    const picks: unknown[] = [];
    let defaults: Defaults = { provider: "claude", auth: "key", model: "sonnet", effort: "high" };
    const engine: Engine = {
      defaults: async (pick) => {
        picks.push(pick);
        return defaults;
      },
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      async *run({ task }: RunContext) {
        runs.push(task.id);
        yield { type: "done" } satisfies EngineEvent;
      },
      answer: () => false,
      decide: () => false,
    };
    const store = new Store(":memory:");
    let tick = 0;
    const runner = new TaskRunner(
      store,
      engine,
      () => {},
      () => new Date(Date.UTC(2026, 9, 26, 9, 0, tick++)).toISOString(),
    );
    return { store, runner, runs, picks, setDefaults: (d: Defaults) => (defaults = d) };
  };

  it("waits as a draft without running, then starts on the engine's defaults of that moment", async () => {
    const { store, runner, runs, setDefaults } = counting();
    const saved = runner.create({
      projectId: null,
      brief: "Sort the invoices in [a.pdf](</a.pdf>)",
      workdir: "/tmp/q",
      attachments: ["/a.pdf"],
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(store.getTask(saved.id)?.status).toBe("draft");
    expect(runs).toEqual([]);

    setDefaults({ provider: "claude", auth: "key", model: "opus", effort: "low" });
    const prepare = vi.fn(async () => ["/tmp/q/a.pdf"]);
    const started = await runner.startSaved(saved.id, prepare);
    expect(prepare).toHaveBeenCalledOnce();
    expect(started).toMatchObject({ status: "running", provider: "claude", auth: "key", model: "opus", effort: "low" });
    // The files are the ones prepared for the run, such as a quick edit's copies.
    expect(started.attachments).toEqual(["/tmp/q/a.pdf"]);
    expect(started.brief).toBe("Sort the invoices in [a.pdf](<./a.pdf>)");
    // The brief counts as sent when it starts.
    expect((started.messages[0]?.at ?? "") > saved.createdAt).toBe(true);
    await waitFor(() => store.getTask(saved.id)?.status === "done");
    expect(runs).toEqual([saved.id]);
  });

  it("starts on the pick it is given, and on the engine's own choice when it gets none", async () => {
    const { store, runner, picks } = counting();
    const keep = async (t: Task) => t.attachments;
    const a = runner.create({ projectId: "p", brief: "Write it", workdir: "/p" });
    await runner.startSaved(a.id, keep, { preset: "thorough" });
    const b = runner.create({ projectId: "p", brief: "Write it too", workdir: "/p" });
    await runner.startSaved(b.id, keep);
    expect(picks).toEqual([{ preset: "thorough" }, undefined]);
    // The task keeps the choice it started on, for its side panel.
    expect(store.getTask(a.id)?.choice).toBe("thorough");
    expect(store.getTask(b.id)?.choice).toBe("balanced");
  });

  it("starts once, however fast the clicks, and not again after it started", async () => {
    const { runner, runs } = counting();
    const folder = await mkdtemp(join(tmpdir(), "tw-project-"));
    const saved = runner.create({ projectId: "p", brief: "Write it", workdir: folder });
    const keep = async (t: Task) => t.attachments;
    const [first, second] = await Promise.allSettled([
      runner.startSaved(saved.id, keep),
      runner.startSaved(saved.id, keep),
    ]);
    expect(first.status).toBe("fulfilled");
    expect(second.status === "rejected" && String(second.reason)).toMatch(/already starting/);
    await waitFor(() => runs.length === 1);
    await expect(runner.startSaved(saved.id, keep)).rejects.toThrow(/already started/);
    expect(runs).toHaveLength(1);
    await rm(folder, { recursive: true });
  });

  it("copies nothing when the engine can't start, and takes no follow-up before it starts", async () => {
    const store = new Store(":memory:");
    const engine: Engine = {
      defaults: () => Promise.reject(new Error("No AI is signed in")),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      async *run() {},
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(store, engine, () => {});
    const saved = runner.create({ projectId: null, brief: "Fix the letter", workdir: "/tmp/q2" });
    const prepare = vi.fn(async () => []);
    await expect(runner.startSaved(saved.id, prepare)).rejects.toThrow(/signed in/);
    expect(prepare).not.toHaveBeenCalled();
    expect(store.getTask(saved.id)?.status).toBe("draft");
    expect(() => runner.followUp(saved.id, "Also the footer")).toThrow(/Start this task first/);
  });
});

describe("marking finished work as reviewed", () => {
  it("marks a done task once, keeps its place in Recent, and a follow-up makes it to review again", async () => {
    const { store, runner } = setup();
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    expect(() => runner.markReviewed(task.id)).toThrow(/finished/);
    const run = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.answer(task.id, ["The client pays it"]);
    const done = await run;

    const reviewed = runner.markReviewed(task.id);
    expect(reviewed.reviewedAt).toBeTruthy();
    expect(reviewed.updatedAt).toBe(done.updatedAt);
    expect(store.getTask(task.id)?.reviewedAt).toBe(reviewed.reviewedAt);
    // A second mark changes nothing.
    expect(runner.markReviewed(task.id).reviewedAt).toBe(reviewed.reviewedAt);

    expect(runner.followUp(task.id, "Round the prices").reviewedAt).toBeUndefined();
  });

  it("puts checked work back among the ones to check, and only for a finished task", async () => {
    const { store, runner } = setup();
    const task = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    expect(() => runner.markUnreviewed(task.id)).toThrow(/finished/);
    const run = runner.start(task.id);
    await waitFor(() => store.getTask(task.id)?.status === "needs-you");
    runner.answer(task.id, ["The client pays it"]);
    const done = await run;
    runner.markReviewed(task.id);

    const back = runner.markUnreviewed(task.id);
    expect(back.reviewedAt).toBeUndefined();
    expect(back.updatedAt).toBe(done.updatedAt);
    expect(store.getTask(task.id)?.reviewedAt).toBeUndefined();
    // Again, it changes nothing.
    expect(runner.markUnreviewed(task.id)).toEqual(back);
  });
});

describe("editing a task saved for later", () => {
  it("changes the brief, project, folder and files, and the title follows the brief", () => {
    const { store, runner } = setup();
    const saved = runner.create({
      projectId: null,
      brief: "Fix the letter",
      workdir: "/tmp/q",
      attachments: ["/a.pdf"],
    });
    const edited = runner.updateDraft(saved.id, {
      brief: "  Fix the letter to the bank\nand sign it  ",
      projectId: "p2",
      workdir: "/home/giulia/Website",
      attachments: ["/b.docx"],
    });
    expect(edited).toMatchObject({
      status: "draft",
      title: "Fix the letter to the bank",
      brief: "Fix the letter to the bank\nand sign it",
      projectId: "p2",
      workdir: "/home/giulia/Website",
      attachments: ["/b.docx"],
    });
    // The first message is the brief the agent gets when it starts.
    expect(edited.messages).toHaveLength(1);
    expect(edited.messages[0]).toMatchObject({ text: edited.brief, attachments: ["/b.docx"] });
    expect(store.getTask(saved.id)).toEqual(edited);

    // With no files left, the message has none either.
    const bare = runner.updateDraft(saved.id, { ...edited, research: false, attachments: [] });
    expect(bare.messages[0]?.attachments).toBeUndefined();
  });

  it("keeps a name the user gave it", () => {
    const { runner } = setup();
    const saved = runner.create({ projectId: null, brief: "Fix the letter", workdir: "/tmp/q" });
    runner.rename(saved.id, "Bank letter");
    const edited = runner.updateDraft(saved.id, {
      brief: "Fix it",
      projectId: null,
      workdir: "/tmp/q",
      attachments: [],
    });
    expect(edited.title).toBe("Bank letter");
  });

  it("refuses an empty brief and a task that has started", async () => {
    const { store, runner } = setup();
    const saved = runner.create({ projectId: null, brief: "Fix the letter", workdir: "/tmp/q" });
    const edit = { brief: "   ", projectId: null, workdir: "/tmp/q", attachments: [] };
    expect(() => runner.updateDraft(saved.id, edit)).toThrow(/Write a request/);
    expect(store.getTask(saved.id)?.brief).toBe("Fix the letter");
    await runner.startSaved(saved.id, async (t) => t.attachments);
    expect(() => runner.updateDraft(saved.id, { ...edit, brief: "Something else" })).toThrow(/already started/);
  });
});

describe("TaskRunner when the user decides while the run is still ending", () => {
  it("keeps the words written before the decision as a note, so the next run's answer is the turn's answer", async () => {
    const store = new Store(":memory:");
    const prompts: (string | null)[] = [];
    let decided = () => {};
    const decision = new Promise<void>((resolve) => (decided = resolve));
    const engine: Engine = {
      defaults: async () => ({ provider: "codex", model: "m", effort: "low" }),
      choices: async () => ({ ai: "chatgpt", provider: "codex", lists: [] }),
      async *run({ followUp }) {
        prompts.push(followUp);
        if (followUp === "Now Friday's date") {
          // As in Tost's log: the agent asks, and its last words land after he has chosen.
          yield { type: "approval", approval: { id: "a1", action: "overwrite", paths: ["/w/Quote.docx"] } };
          await decision;
          yield { type: "message", text: "I need your approval to change the file again, as the Word guide says." };
        } else yield { type: "message", text: "I saved Friday's version as a new file, Quote 13.docx." };
        yield { type: "done" };
      },
      answer: () => false,
      decide: () => false,
    };
    const runner = new TaskRunner(store, engine, () => {});
    const task = runner.create({ projectId: null, brief: "Change the date", workdir: "/w" });
    store.saveTask({ ...task, status: "done" });
    runner.followUp(task.id, "Now Friday's date");
    const first = runner.start(task.id, "Now Friday's date");
    await waitFor(() => store.getTask(task.id)?.approval != null);
    await runner.decide(task.id, "refuse");
    decided();
    await first;
    await waitFor(() => prompts.length === 2 && store.getTask(task.id)?.status === "done");
    const final = store.getTask(task.id) as Task;
    expect(prompts[1]).toMatch(/Save your version under a new name/);
    expect(final.messages.map((m) => [m.from, m.text])).toEqual([
      ["user", "Change the date"],
      ["user", "Now Friday's date"],
      ["agent", "I saved Friday's version as a new file, Quote 13.docx."],
    ]);
    expect(final.activity?.map((a) => [a.kind, a.target])).toEqual([
      ["note", "I need your approval to change the file again, as the Word guide says."],
    ]);
  });
});

describe("changing what a started task runs on", () => {
  const CLAUDE: ModelPick = { ai: "claude", model: "claude-sonnet-5-5", effort: "high" };
  const CHATGPT: ModelPick = { ai: "chatgpt", model: "gpt-6.1-terra", effort: "medium" };
  /** What each run got, and how it should go. */
  type Run = { task: Task; followUp: string | null };

  /**
   * An engine that ends its turn to ask, as the real one does. `script` gives a run's events, after the conversation
   * starts; `hold` keeps a run going until it's called.
   */
  function engineOf(script: (run: Run, n: number) => EngineEvent[] = () => []) {
    const runs: Run[] = [];
    let choices = async () => SAMPLE_CHOICES;
    let gate: Promise<void> | null = null;
    const engine: Engine = {
      defaults: async () => ({ provider: "codex", model: "gpt-6.1-terra", effort: "medium" }),
      choices: () => choices(),
      async *run({ task, followUp }: RunContext) {
        const run = { task, followUp };
        runs.push(run);
        const events = script(run, runs.length);
        if (events[0]?.type !== "failed") yield { type: "session", sessionId: task.sessionId ?? `s${runs.length}` };
        for (const e of events) yield e;
        await gate;
        const over = events.some((e) => e.type === "failed" || e.type === "stopped");
        if (!over) {
          if (!events.some((e) => e.type === "question" || e.type === "approval"))
            yield { type: "message", text: `answer ${runs.length}` };
          yield { type: "done" };
        }
      },
      answer: () => false,
      decide: () => false,
    };
    return {
      engine,
      runs,
      setChoices: (next: typeof choices) => (choices = next),
      hold: () => {
        let release = () => {};
        gate = new Promise((r) => (release = r));
        return () => {
          gate = null;
          release();
        };
      },
    };
  }

  function rig(script?: Parameters<typeof engineOf>[0], store = new Store(":memory:")) {
    const made = engineOf(script);
    const runner = new TaskRunner(store, made.engine, () => {});
    const get = (id: string) => store.getTask(id) as Task;
    const idle = (id: string) => waitFor(() => !runner.isRunning(id) && get(id).status !== "running");
    /** A task that has run once on ChatGPT. */
    const started = async () => {
      const { id } = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
      await runner.start(id);
      return id;
    };
    const say = async (id: string, text: string) => {
      runner.followUp(id, text);
      return runner.start(id, text);
    };
    return { ...made, store, runner, get, idle, started, say };
  }

  it("waits for the next message, then keeps the conversation on the same AI", async () => {
    const { runner, runs, get, started, say } = rig();
    const id = await started();
    await runner.setModel(id, { preset: "thorough" });
    expect(get(id)).toMatchObject({
      ...PRESET_MODELS.balanced.codex,
      next: { provider: "codex", choice: "thorough", ...PRESET_MODELS.thorough.codex },
    });
    await say(id, "Shorter");
    expect(runs[1]?.task).toMatchObject({ ...PRESET_MODELS.thorough.codex, choice: "thorough", sessionId: "s1" });
    expect(get(id).next).toBeUndefined();
    expect(get(id).handover).toBeUndefined();
    expect(get(id).takeovers).toBeUndefined();
  });

  it("moves to the other AI without the first one's conversation, and back again the same way", async () => {
    const { runner, runs, get, started, say } = rig();
    const id = await started();
    await runner.setModel(id, CLAUDE);
    expect(get(id)).toMatchObject({ provider: "codex", sessionId: "s1", next: { provider: "claude" } });
    await say(id, "Shorter");
    expect(runs[1]?.task.sessionId).toBeUndefined();
    expect(runs[1]?.task).toMatchObject({
      provider: "claude",
      model: "claude-sonnet-5-5",
      choice: "custom",
      handover: { provider: "codex", model: "gpt-6.1-terra", sessionId: "s1" },
    });
    expect(get(id)).toMatchObject({ sessionId: "s2", takeovers: [{ provider: "claude", msg: 3 }] });
    expect(get(id).handover).toBeUndefined();

    // The three choices stay on the AI the task is on now.
    await runner.setModel(id, { preset: "fast" });
    expect(get(id).next).toMatchObject({ provider: "claude", ...PRESET_MODELS.fast.claude });

    await runner.setModel(id, CHATGPT);
    await say(id, "Add a table");
    // ChatGPT's first conversation knows nothing of Claude's turn, so it isn't opened again.
    expect(runs[2]?.task.sessionId).toBeUndefined();
    expect(runs[2]?.task.handover).toMatchObject({ provider: "claude", sessionId: "s2" });
    expect(get(id)).toMatchObject({
      sessionId: "s3",
      takeovers: [
        { provider: "claude", msg: 3 },
        { provider: "codex", msg: 5 },
      ],
    });
  });

  it("counts the course key as another AI, since the subscription's conversation isn't its own", async () => {
    const { runner, runs, setChoices, started, say } = rig();
    const id = await started();
    const [chatgpt] = SAMPLE_CHOICES.lists;
    if (!chatgpt) throw new Error("no sample list");
    setChoices(async () => ({ ...SAMPLE_CHOICES, lists: [chatgpt, { ...chatgpt, ai: "key" }] }));
    await runner.setModel(id, { ai: "key", model: "gpt-6.1-terra", effort: "medium" });
    await say(id, "Shorter");
    expect(runs[1]?.task).toMatchObject({ provider: "codex", auth: "key", handover: { provider: "codex" } });
    expect(runs[1]?.task.sessionId).toBeUndefined();
  });

  it("survives a restart, and the change is still there for the next message", async () => {
    const dir = await mkdtemp(join(tmpdir(), "tw-next-"));
    const file = join(dir, "tost.db");
    try {
      const first = rig(undefined, new Store(file));
      const id = await first.started();
      await first.runner.setModel(id, CLAUDE);
      first.store.close();

      const second = rig(undefined, new Store(file));
      expect(second.get(id).next).toMatchObject({ provider: "claude", model: "claude-sonnet-5-5" });
      await second.say(id, "Shorter");
      expect(second.runs[0]?.task).toMatchObject({ provider: "claude", handover: { sessionId: "s1" } });
      second.store.close();
    } finally {
      await rm(dir, { recursive: true });
    }
  });

  it("leaves a run under way on its model, and takes the change with the message after it", async () => {
    const { runner, runs, get, started, say, hold } = rig();
    const id = await started();
    const release = hold();
    runner.followUp(id, "Shorter");
    const run = runner.start(id, "Shorter");
    await waitFor(() => runs.length === 2);
    await runner.setModel(id, CLAUDE);
    expect(get(id)).toMatchObject({ status: "running", provider: "codex", next: { provider: "claude" } });
    release();
    await run;
    expect(get(id)).toMatchObject({ provider: "codex", next: { provider: "claude" } });
    await say(id, "Longer");
    expect(runs.map((r) => r.task.provider)).toEqual(["codex", "codex", "claude"]);
  });

  it("answers a question on the new AI, with the change the answer was sent with", async () => {
    const question = { id: "q", text: "Who pays?", options: ["We do"] };
    const { runner, runs, get, idle, hold } = rig((_run, n) => (n === 1 ? [{ type: "question", question }] : []));
    const { id } = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    const release = hold();
    const first = runner.start(id);
    await waitFor(() => get(id).status === "needs-you");
    await runner.setModel(id, CLAUDE);
    // Sent while the first run still ends its turn, then changed again: that one waits for the message after.
    runner.answer(id, ["We do"]);
    await runner.setModel(id, CHATGPT);
    release();
    await first;
    await waitFor(() => runs.length === 2);
    await idle(id);
    expect(runs[1]?.task).toMatchObject({ provider: "claude", handover: { sessionId: "s1" } });
    expect(runs[1]?.followUp).toBe('My answer to your question "Who pays?": We do');
    expect(get(id)).toMatchObject({ provider: "claude", next: { provider: "codex", model: "gpt-6.1-terra" } });
  });

  it("carries out a decision on the AI that asked, and keeps the change for the next message", async () => {
    const approval = { id: "a", action: "overwrite" as const, paths: ["/tmp/p/a.docx"] };
    const { runner, runs, get, idle, say } = rig((_run, n) => (n === 1 ? [{ type: "approval", approval }] : []));
    const { id } = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    await runner.start(id);
    await runner.setModel(id, CLAUDE);
    await runner.decide(id, "refuse");
    await waitFor(() => runs.length === 2);
    await idle(id);
    expect(runs[1]?.task).toMatchObject({ provider: "codex", sessionId: "s1" });
    expect(get(id).next).toMatchObject({ provider: "claude" });
    await say(id, "Shorter");
    expect(runs[2]?.task.provider).toBe("claude");
  });

  it("goes on with the other AI after a run that failed, such as at a usage limit", async () => {
    const { runner, runs, get, started, say } = rig((_run, n) =>
      n === 2
        ? [
            { type: "activity", kind: "work" },
            { type: "failed", error: "Limit reached" },
          ]
        : [],
    );
    const id = await started();
    await say(id, "Shorter");
    expect(get(id).status).toBe("failed");
    await runner.setModel(id, CLAUDE);
    const after = await say(id, "Go on");
    expect(after.status).toBe("done");
    expect(runs[2]?.task).toMatchObject({ provider: "claude", handover: { provider: "codex", sessionId: "s1" } });
  });

  it("still hands the conversation over when the new AI fails before it starts, whichever AI is tried next", async () => {
    const { runner, runs, get, started, say } = rig((_run, n) =>
      n === 2 || n === 3 ? [{ type: "failed", error: "No connection" }] : [],
    );
    const id = await started();
    await runner.setModel(id, CLAUDE);
    await say(id, "Shorter");
    expect(get(id)).toMatchObject({ status: "failed", provider: "claude", handover: { sessionId: "s1" } });
    await say(id, "Again");
    expect(runs[2]?.task).toMatchObject({ provider: "claude", handover: { provider: "codex", sessionId: "s1" } });
    await runner.setModel(id, CHATGPT);
    await say(id, "Once more");
    expect(runs[3]?.task).toMatchObject({ provider: "codex", handover: { provider: "codex", sessionId: "s1" } });
    expect(runs[3]?.task.sessionId).toBeUndefined();
    // Claude never answered, so nothing in the conversation says it did.
    expect(get(id).takeovers).toBeUndefined();
  });

  it("starts from the brief, with nothing handed over, when no AI had read the task", async () => {
    const { runner, runs, get, started, say } = rig((_run, n) =>
      n === 1 ? [{ type: "failed", error: "No connection" }] : [],
    );
    const id = await started();
    await runner.setModel(id, CLAUDE);
    await say(id, "Try again");
    expect(runs[1]?.task.provider).toBe("claude");
    expect(runs[1]?.task.handover).toBeUndefined();
    expect(get(id).takeovers).toBeUndefined();
  });

  it("resumes a task the app closed on with the change waiting on it", async () => {
    const { runner, runs, store, get, idle, started } = rig();
    const id = await started();
    store.saveTask({ ...get(id), status: "stopped", interrupted: true });
    await runner.setModel(id, CLAUDE);
    runner.resume(id);
    await waitFor(() => runs.length === 2);
    await idle(id);
    expect(runs[1]).toMatchObject({ followUp: RESUME_HANDED, task: { provider: "claude" } });
    // On the same AI its conversation is there to go back to.
    store.saveTask({ ...get(id), status: "stopped", interrupted: true });
    await runner.setModel(id, { preset: "fast" });
    runner.resume(id);
    await waitFor(() => runs.length === 3);
    await idle(id);
    expect(runs[2]).toMatchObject({ followUp: RESUME_PROMPT, task: { provider: "claude", sessionId: "s2" } });
  });

  it("keeps the change when the run isn't let start", async () => {
    const { store, engine, runs } = rig();
    let allowed = true;
    const runner = new TaskRunner(
      store,
      engine,
      () => {},
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      () => {
        if (!allowed) throw new UserError("error.stillWorking");
      },
    );
    const { id } = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    await runner.start(id);
    await runner.setModel(id, CLAUDE);
    allowed = false;
    expect((await runner.start(id, "Shorter")).status).toBe("failed");
    expect(store.getTask(id)).toMatchObject({ provider: "codex", sessionId: "s1", next: { provider: "claude" } });
    expect(runs).toHaveLength(1);
  });

  it("keeps the files the task made, the copies kept, its job and its skill across the move", async () => {
    const { runner, store, runs, get, started, say } = rig();
    const id = await started();
    const kept = [{ path: "/tmp/p/a.docx", copy: "/k/a.docx", at: "", reason: "overwrite" as const }];
    const record = {
      status: "failed" as const,
      own: ["/tmp/p/a.docx"],
      ownSeen: { "/tmp/p/a.docx": { mtimeMs: 1, size: 2 } },
      kept,
      files: [{ path: "/tmp/p/a.docx", kind: "add" as const, role: "made" as const }],
      jobId: "j1",
      skill: "proposals",
    };
    store.saveTask({ ...get(id), ...record });
    await runner.setModel(id, CLAUDE);
    await say(id, "Shorter");
    const { status: _status, ...same } = record;
    expect(runs[1]?.task).toMatchObject({ provider: "claude", ...same });
  });

  it("takes a change back when the user chooses what the task runs on already", async () => {
    const { runner, get, started } = rig();
    const id = await started();
    await runner.setModel(id, CLAUDE);
    await runner.setModel(id, { preset: "balanced" });
    expect(get(id).next).toBeUndefined();
    expect(get(id)).toMatchObject({ provider: "codex", choice: "balanced", sessionId: "s1" });
  });

  it("refuses a model or an AI that isn't on offer, and leaves the task as it was", async () => {
    const { runner, get, started, setChoices } = rig();
    const id = await started();
    const gone: ModelPick = { ai: "claude", model: "claude-opus-4", effort: "high" };
    await expect(runner.setModel(id, gone)).rejects.toMatchObject({ key: "error.modelGone" });
    // Signed out of ChatGPT: its three choices would run on Claude for a new task, but not for this one.
    const lists = SAMPLE_CHOICES.lists.filter((l) => l.ai === "claude");
    setChoices(async () => ({ ai: "claude", provider: "claude", lists }));
    await expect(runner.setModel(id, { preset: "fast" })).rejects.toMatchObject({ key: "error.aiNotConnected" });
    expect(get(id).next).toBeUndefined();
    await runner.setModel(id, CLAUDE);
    expect(get(id).next).toMatchObject({ provider: "claude" });
  });

  it("refuses a task that hasn't started", async () => {
    const { runner } = rig();
    const { id } = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    await expect(runner.setModel(id, CLAUDE)).rejects.toMatchObject({ key: "error.startFirst" });
  });

  it("keeps the later of two quick changes, and settles before a message sent right after", async () => {
    const { runner, get, started, setChoices } = rig();
    const id = await started();
    const waits: (() => void)[] = [];
    setChoices(() => new Promise((r) => waits.push(() => r(SAMPLE_CHOICES))));
    const first = runner.setModel(id, CLAUDE);
    const second = runner.setModel(id, { preset: "fast" });
    let settled = false;
    const sending = runner.modelSettled(id).then(() => (settled = true));
    waits[1]?.();
    await second;
    await sending;
    expect(settled).toBe(true);
    waits[0]?.();
    await first;
    expect(get(id).next).toMatchObject({ choice: "fast" });
  });

  it("runs a message on the choice made before it, when another comes while it waits", async () => {
    const { runner, runs, get, started, setChoices } = rig();
    const id = await started();
    const waits: (() => void)[] = [];
    setChoices(() => new Promise((r) => waits.push(() => r(SAMPLE_CHOICES))));
    const first = runner.setModel(id, CLAUDE);
    const sending = runner.modelSettled(id);
    const second = runner.setModel(id, { preset: "fast" });
    waits[1]?.();
    await second;
    waits[0]?.();
    await first;
    runner.followUp(id, "Shorter");
    await runner.start(id, "Shorter", await sending);
    expect(runs[1]?.task).toMatchObject({ provider: "claude", model: CLAUDE.model });
    expect(get(id).next).toMatchObject({ provider: "codex", choice: "fast" });
  });

  it("leaves a choice made while a message's files are copied for the message after it", async () => {
    const { runner, runs, get, started } = rig();
    const id = await started();
    const change = await runner.modelSettled(id);
    await runner.setModel(id, CLAUDE);
    runner.followUp(id, "Shorter");
    await runner.start(id, "Shorter", change);
    expect(runs[1]?.task).toMatchObject({ provider: "codex" });
    expect(get(id).next).toMatchObject({ provider: "claude" });
  });

  it("doesn't bring back a task removed while the models were read", async () => {
    const { runner, store, started, setChoices } = rig();
    const id = await started();
    let answer = () => {};
    setChoices(() => new Promise((r) => (answer = () => r(SAMPLE_CHOICES))));
    const change = runner.setModel(id, CLAUDE);
    await runner.remove(id);
    answer();
    await expect(change).rejects.toThrow(/No task/);
    expect(store.getTask(id)).toBeUndefined();
  });

  it("runs the fake engine on each AI in turn, each with a conversation of its own", async () => {
    const { runner, store } = setup();
    const { id } = runner.create({ projectId: null, brief: "Write a proposal", workdir: "/tmp/p" });
    const first = runner.start(id);
    await waitFor(() => store.getTask(id)?.status === "needs-you");
    runner.answer(id, ["The client pays it"]);
    await first;
    const sessions = [store.getTask(id)?.sessionId];
    for (const pick of [CLAUDE, CHATGPT]) {
      await runner.setModel(id, pick);
      runner.followUp(id, "Again");
      expect((await runner.start(id, "Again")).status).toBe("done");
      sessions.push(store.getTask(id)?.sessionId);
    }
    expect(new Set(sessions).size).toBe(3);
    expect(store.getTask(id)?.takeovers?.map((x) => x.provider)).toEqual(["claude", "codex"]);
  });
});
