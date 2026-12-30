/** @vitest-environment node */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type Job, type Task } from "../../shared/model";
import type { Research } from "../../shared/research";
import { Store } from "./store";

const task = (id: string, status: Task["status"], updatedAt: string): Task => ({
  id,
  projectId: null,
  title: id,
  brief: id,
  attachments: [],
  workdir: "/tmp",
  model: "m",
  effort: "medium",
  status,
  steps: [],
  files: [],
  messages: [],
  question: null,
  approval: null,
  review: null,
  error: null,
  createdAt: updatedAt,
  updatedAt,
});

describe("Store", () => {
  it("keeps the app's own small values apart from the settings", () => {
    const s = new Store(":memory:");
    expect(s.value("attachFolder")).toBeNull();
    s.saveValue("attachFolder", "/Users/g/Documents");
    s.saveValue("attachFolder", "/Users/g/Desktop");
    expect(s.value("attachFolder")).toBe("/Users/g/Desktop");
    expect(s.getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it("saves projects and lists them in creation order", () => {
    const s = new Store(":memory:");
    s.saveProject({ id: "b", name: "B", description: "", folder: "/b", instructions: "", createdAt: "2026-10-02" });
    s.saveProject({ id: "a", name: "A", description: "", folder: "/a", instructions: "", createdAt: "2026-10-01" });
    s.saveProject({
      id: "a",
      name: "A renamed",
      description: "",
      folder: "/a",
      instructions: "",
      createdAt: "2026-10-01",
    });
    expect(s.listProjects().map((p) => p.name)).toEqual(["A renamed", "B"]);
  });

  it("reads the one skill of a task saved before 0.3 as a list, and what its conversation was told of it", () => {
    const s = new Store(":memory:");
    const told = { id: "proposals", updatedAt: "2026-10-01T00:00:00Z" };
    const old = { skill: "proposals", skillRun: "proposals", skillTold: told, skillsChosen: ["proposals"] };
    s.saveTask({ ...task("a", "done", "2026-10-01T00:00:00Z"), ...old });
    s.saveTask(task("b", "done", "2026-10-02T00:00:00Z"));
    const read = s.getTask("a");
    expect(read).toMatchObject({ skills: ["proposals"], skillsTold: [told], skillsChosen: ["proposals"] });
    for (const key of ["skill", "skillRun", "skillTold"]) expect(read).not.toHaveProperty(key);
    expect(s.getTask("b")).not.toHaveProperty("skills");
    // Saved again, it's the list that counts: a skill taken off stays off.
    if (read) s.saveTask({ ...read, skills: [] });
    expect(s.getTask("a")?.skills).toEqual([]);
  });

  it("lists tasks most recent first and updates in place", () => {
    const s = new Store(":memory:");
    s.saveTask(task("old", "done", "2026-10-01T00:00:00Z"));
    s.saveTask(task("new", "draft", "2026-10-02T00:00:00Z"));
    s.saveTask({ ...task("old", "done", "2026-10-03T00:00:00Z"), title: "touched" });
    expect(s.listTasks().map((t) => t.title)).toEqual(["touched", "new"]);
  });

  it("marks tasks left working by a quit as interrupted, and leaves one waiting for the user as it was", () => {
    const s = new Store(":memory:");
    s.saveTask(task("r", "running", "2026-10-01T00:00:00Z"));
    s.saveTask({ ...task("q", "needs-you", "2026-10-01T00:00:00Z"), question: { id: "x", text: "?", options: [] } });
    s.saveTask(task("d", "done", "2026-10-01T00:00:00Z"));
    expect(s.stopInterrupted("2026-10-02T00:00:00Z")).toBe(1);
    expect(s.getTask("r")).toMatchObject({ status: "stopped", interrupted: true });
    // Its agent ended its turn to ask, so the answer still starts the next one after a restart.
    expect(s.getTask("q")).toMatchObject({ status: "needs-you", question: { id: "x" } });
    expect(s.getTask("d")?.status).toBe("done");
  });

  it("stops interrupted tasks however old they are", () => {
    const s = new Store(":memory:");
    s.saveTask(task("old-running", "running", "2026-01-01T00:00:00Z"));
    for (let i = 0; i < 1100; i++)
      s.saveTask(task(`d${i}`, "done", `2026-10-01T00:00:${String(i % 60).padStart(2, "0")}Z`));
    expect(s.stopInterrupted("2026-10-02T00:00:00Z")).toBe(1);
    expect(s.getTask("old-running")?.status).toBe("stopped");
  });

  it("lists a project's whole history, past the 50 recent tasks, and counts tasks per project", () => {
    const s = new Store(":memory:");
    s.saveTask({ ...task("first", "done", "2026-01-01T00:00:00Z"), projectId: "p1" });
    for (let i = 0; i < 60; i++) {
      const at = new Date(Date.UTC(2026, 5, 1, 0, i)).toISOString();
      s.saveTask({ ...task(`n${i}`, "done", at), projectId: i % 2 ? "p2" : null });
    }
    expect(s.listTasks().some((t) => t.id === "first")).toBe(false);
    expect(s.listProjectTasks("p1").map((t) => t.id)).toEqual(["first"]);
    // The board's list has every task, newest first.
    const all = s.listAllTasks();
    expect(all).toHaveLength(61);
    expect(all[0]?.id).toBe("n59");
    expect(all.at(-1)?.id).toBe("first");
    expect(s.projectOverviews()).toEqual({
      p1: { tasks: 1, working: 0, needsYou: 0, lastResult: null },
      p2: { tasks: 30, working: 0, needsYou: 0, lastResult: null },
    });
  });

  it("searches every task's title and brief, past the 50 recent ones, newest first", () => {
    const s = new Store(":memory:");
    s.saveTask({ ...task("old", "done", "2026-01-01T00:00:00Z"), title: "Preventivo Rossi", brief: "Perché costa" });
    s.saveTask({ ...task("brief", "done", "2026-01-02T00:00:00Z"), title: "Offerta", brief: "per Rossi srl" });
    for (let i = 0; i < 60; i++) s.saveTask(task(`n${i}`, "done", new Date(Date.UTC(2026, 5, 1, 0, i)).toISOString()));
    expect(s.searchTasks("rossi").map((t) => t.id)).toEqual(["brief", "old"]);
    expect(s.searchTasks("PERCHE rossi").map((t) => t.id)).toEqual(["old"]);
    expect(s.searchTasks("  ")).toEqual([]);
    expect(s.searchTasks("n", 5)).toHaveLength(5);
  });

  it("finds words in a brief written with bold and lists, across their marks", () => {
    const s = new Store(":memory:");
    s.saveTask({
      ...task("md", "done", "2026-01-01T00:00:00Z"),
      title: "Offerta",
      brief: "Pre**para** l'offerta\n\n- prezzi",
    });
    expect(s.searchTasks("prepara").map((t) => t.id)).toEqual(["md"]);
    expect(s.searchTasks("- prezzi")).toEqual([]);
  });

  it("finds a path typed with backslashes, in a brief whose plain text has lost them and in one that kept them", () => {
    const s = new Store(":memory:");
    // A brief in plain text, as a job's request, where briefPlain reads "\[" as an escaped "[".
    s.saveTask({
      ...task("plain", "done", "2026-01-01T00:00:00Z"),
      title: "A",
      brief: "Apri C:\\[client]\\report.txt",
    });
    // The same path as the task box writes it in Markdown, its backslashes escaped.
    s.saveTask({
      ...task("md", "done", "2026-01-02T00:00:00Z"),
      title: "B",
      brief: "Apri C:\\\\\\[client\\]\\\\report.txt",
    });
    expect(s.searchTasks("C:\\[client]\\report.txt").map((t) => t.id)).toEqual(["md", "plain"]);
  });

  it("gives each project what's working, what needs the user, and the newest file made", () => {
    const s = new Store(":memory:");
    const made = (path: string, kind: "add" | "delete" = "add") => ({ path, kind, role: "made" as const });
    s.saveTask({ ...task("a", "done", "2026-10-01T00:00:00Z"), projectId: "p1", files: [made("/p1/Old.docx")] });
    s.saveTask({
      ...task("b", "done", "2026-10-02T00:00:00Z"),
      projectId: "p1",
      files: [made("/p1/Bozza.docx"), made("/p1/Preventivo Ferrari & Figli.docx")],
    });
    // A newer task that only read files, or deleted the one it made, has no result.
    s.saveTask({
      ...task("c", "running", "2026-10-03T00:00:00Z"),
      projectId: "p1",
      files: [{ path: "/p1/note.txt", kind: "add", role: "used" }],
    });
    s.saveTask({
      ...task("d", "needs-you", "2026-10-04T00:00:00Z"),
      projectId: "p1",
      files: [made("/p1/x.md", "delete")],
    });
    s.saveTask({ ...task("e", "running", "2026-10-05T00:00:00Z"), projectId: "p2" });
    expect(s.projectOverviews()).toEqual({
      p1: {
        tasks: 4,
        working: 1,
        needsYou: 1,
        lastResult: { name: "Preventivo Ferrari & Figli.docx", at: "2026-10-02T00:00:00Z" },
      },
      p2: { tasks: 1, working: 1, needsYou: 0, lastResult: null },
    });
  });

  it("lists the ended researches, noted or still to be looked at, the last to end first", () => {
    const s = new Store(":memory:");
    const research = (id: string, endedAt: string, more: Partial<Research> = {}) =>
      s.saveTask({
        ...task(id, "done", "2026-10-01T00:00:00Z"),
        research: { phase: "ended", found: [], sources: [], opened: [], endedAt, ...more },
      });
    research("noted-old", "2026-10-02T00:00:00Z", { took: { percent: 4 } });
    research("noted-new", "2026-10-03T00:00:00Z", { took: { percent: 7 } });
    research("new", "2026-10-05T00:00:00Z");
    research("old", "2026-10-04T00:00:00Z");
    // Looked at, and it couldn't be told: not to be looked at again, and nothing to estimate from.
    research("untold", "2026-10-06T00:00:00Z", { took: null });
    research("running", "2026-10-07T00:00:00Z", { phase: "running" });
    research("cancelled", "2026-10-07T00:00:00Z", { phase: "cancelled", took: { percent: 9 } });
    s.saveTask(task("plain", "done", "2026-10-08T00:00:00Z"));
    expect(s.listEndedResearch(true).map((t) => t.id)).toEqual(["noted-new", "noted-old"]);
    expect(s.listEndedResearch(false).map((t) => t.id)).toEqual(["new", "old"]);
    for (let i = 0; i < 55; i++)
      research(`n${i}`, new Date(Date.UTC(2026, 10, 1, 0, i)).toISOString(), { took: { percent: i } });
    const last = s.listEndedResearch(true);
    expect(last).toHaveLength(50);
    expect([last[0]?.id, last.at(-1)?.id]).toEqual(["n54", "n5"]);
  });

  it("lists the tasks an AI is working on now", () => {
    const s = new Store(":memory:");
    const statuses = ["draft", "running", "needs-you", "done", "failed", "stopped"] as const;
    for (const status of statuses) s.saveTask(task(status, status, "2026-10-01T00:00:00Z"));
    s.saveTask({
      ...task("second", "running", "2026-10-02T00:00:00Z"),
      messages: [{ from: "user", text: "Go", at: "" }],
    });
    const working = s.listWorking();
    expect(working.map((t) => t.id).sort()).toEqual(["running", "second"]);
    // Whole tasks, as the rest of the app reads them.
    expect(working.find((t) => t.id === "second")?.messages).toHaveLength(1);
  });

  it("returns default settings until some are saved, and keeps defaults for new fields", () => {
    const store = new Store(":memory:");
    expect(store.getSettings()).toEqual({
      name: "",
      work: "",
      notes: "",
      level: "beginner",
      language: null,
      sections: {},
      textSize: "normal",
      theme: "system",
      defaultAi: null,
      modelPick: { preset: "balanced" },
      notifications: true,
      notify: { needsYou: "normal", failed: "normal", done: "off" },
      openAtLogin: false,
      loginOpens: "menuBar",
      stayInMenuBar: true,
      sidebarHidden: false,
      boardView: "list",
      boardGroup: "status",
      skillView: "formatted",
      debug: false,
      setupDone: false,
      unconfinedAcknowledged: false,
      welcomed: null,
      fewerQuestions: false,
      suggestions: true,
      suggestionsClosed: [],
      versionsDays: 90,
      versionsGb: 5,
    });
    store.saveSettings({ ...DEFAULT_SETTINGS, name: "Giulia", level: "advanced", language: "it", setupDone: true });
    expect(store.getSettings().name).toBe("Giulia");
    expect(store.getSettings().level).toBe("advanced");
  });

  it("keeps jobs, oldest first, and forgets a deleted one", () => {
    const store = new Store(":memory:");
    const job = (id: string, createdAt: string) =>
      ({ id, projectId: "p", title: id, createdAt, schedule: { repeat: "daily", time: "09:00" } }) as Job;
    store.saveJob(job("b", "2026-10-28T10:00:00Z"));
    store.saveJob(job("a", "2026-10-27T10:00:00Z"));
    store.saveJob({ ...job("b", "2026-10-28T10:00:00Z"), title: "Renamed" });
    expect(store.listJobs().map((j) => [j.id, j.title])).toEqual([
      ["a", "a"],
      ["b", "Renamed"],
    ]);
    store.deleteJob("a");
    expect(store.getJob("a")).toBeUndefined();
    expect(store.listJobs()).toHaveLength(1);
  });

  it("removes a project with its tasks and jobs, and leaves the other projects alone", () => {
    const store = new Store(":memory:");
    const project = (id: string) => ({
      id,
      name: id,
      description: "",
      folder: `/${id}`,
      instructions: "",
      createdAt: "2026-10-01",
    });
    const job = (id: string, projectId: string) =>
      ({
        id,
        projectId,
        title: id,
        createdAt: "2026-10-28T10:00:00Z",
        schedule: { repeat: "daily", time: "09:00" },
      }) as Job;
    store.saveProject(project("a"));
    store.saveProject(project("b"));
    store.saveTask({ ...task("a1", "done", "2026-10-01T00:00:00Z"), projectId: "a" });
    store.saveTask({ ...task("a2", "running", "2026-10-02T00:00:00Z"), projectId: "a" });
    store.saveTask({ ...task("b1", "done", "2026-10-03T00:00:00Z"), projectId: "b" });
    store.saveTask(task("quick", "done", "2026-10-04T00:00:00Z"));
    store.saveJob(job("ja", "a"));
    store.saveJob(job("jb", "b"));

    expect(store.projectUsage("a")).toEqual({ tasks: 2, jobs: 1 });
    expect(store.removeProject("a")).toEqual(["ja"]);

    expect(store.getProject("a")).toBeUndefined();
    expect(store.listProjectTasks("a")).toEqual([]);
    expect(store.getJob("ja")).toBeUndefined();
    expect(store.listProjects().map((p) => p.id)).toEqual(["b"]);
    expect(
      store
        .listTasks()
        .map((t) => t.id)
        .sort(),
    ).toEqual(["b1", "quick"]);
    expect(store.listJobs().map((j) => j.id)).toEqual(["jb"]);
  });

  it("says whether any run of a job still needs the user or is working", () => {
    const store = new Store(":memory:");
    store.saveTask({ ...task("a", "needs-you", "2026-10-28T09:00:00Z"), jobId: "j" });
    store.saveTask({ ...task("b", "done", "2026-10-29T09:00:00Z"), jobId: "j" });
    store.saveTask({ ...task("c", "running", "2026-10-29T09:00:00Z"), jobId: "other" });
    expect(store.jobBusy("j")).toBe(true);
    store.saveTask({ ...task("a", "done", "2026-10-29T10:00:00Z"), jobId: "j" });
    expect(store.jobBusy("j")).toBe(false);
  });

  it("lists every task still working or waiting, however many newer ones finished", () => {
    const store = new Store(":memory:");
    store.saveTask(task("old", "needs-you", "2026-01-01T09:00:00Z"));
    for (let i = 0; i < 60; i++)
      store.saveTask(task(`d${i}`, "done", `2026-10-28T09:${String(i).padStart(2, "0")}:00Z`));
    store.saveTask(task("now", "running", "2026-10-28T11:00:00Z"));
    expect(store.listActiveTasks().map((t) => t.id)).toEqual(["now", "old"]);
  });

  it("keeps a task's steps, files and messages in their own tables, in order, and replaces them on save", () => {
    const store = new Store(":memory:");
    const full: Task = {
      ...task("t", "done", "2026-11-07T09:00:00Z"),
      projectId: "p",
      steps: [
        { text: "Read the notes", status: "done" },
        { text: "Write the proposal", status: "in_progress" },
      ],
      files: [
        { path: "/p/notes.txt", kind: "update", role: "used" },
        { path: "/p/Proposta.docx", kind: "add", role: "made" },
      ],
      messages: [
        { from: "user", text: "Write it", at: "2026-11-07T08:00:00Z", attachments: ["/p/notes.txt"] },
        { from: "agent", text: "Done", at: "2026-11-07T08:30:00Z" },
        { from: "user", text: "Shorter", at: "2026-11-07T08:40:00Z", followUp: true },
      ],
    };
    store.saveTask(full);
    expect(store.getTask("t")).toEqual(full);
    expect(store.listTasks()).toEqual([full]);
    expect(store.listAllTasks()).toEqual([full]);
    expect(store.listProjectTasks("p")).toEqual([full]);
    expect(store.projectOverviews().p?.lastResult).toMatchObject({ name: "Proposta.docx" });

    const fewer = { ...full, files: [full.files[1] as Task["files"][number]], steps: [] };
    store.saveTask(fewer);
    expect(store.getTask("t")).toEqual(fewer);
  });

  it("removes a task's steps, files and messages with it", () => {
    const path = join(mkdtempSync(join(tmpdir(), "tw-store-")), "tost-work.db");
    try {
      const store = new Store(path);
      store.saveTask({ ...task("t", "done", "2026-11-07T09:00:00Z"), steps: [{ text: "s", status: "done" }] });
      store.deleteTask("t");
      store.close();
      const db = new DatabaseSync(path);
      expect(db.prepare("select count(*) as n from task_steps").get()).toEqual({ n: 0 });
      db.close();
    } finally {
      rmSync(join(path, ".."), { recursive: true, force: true });
    }
  });

  it("moves a draft's tasks row with it to another project, so resetting either project finds it where it is", () => {
    const s = new Store(":memory:");
    const draft = { ...task("d", "draft", "2026-12-15T09:00:00Z"), projectId: "p" };
    s.saveTask(draft);
    s.saveTask({ ...draft, projectId: "q", updatedAt: "2026-12-15T09:05:00Z" });
    expect(s.listProjectTasks("p")).toEqual([]);
    expect(s.listProjectTasks("q").map((t) => t.id)).toEqual(["d"]);
    expect(s.resetProject("p").tasks).toEqual([]);
    expect(s.getTask("d")).toBeDefined();
    expect(s.resetProject("q").tasks.map((t) => t.id)).toEqual(["d"]);
    expect(s.getTask("d")).toBeUndefined();
  });

  it("puts a draft moved before this fix back under the project it was moved to, when it opens", () => {
    const dir = mkdtempSync(join(tmpdir(), "tw-store-"));
    const path = join(dir, "tost-work.db");
    try {
      const first = new Store(path);
      first.saveTask({ ...task("d", "draft", "2026-12-15T09:00:00Z"), projectId: "q" });
      first.saveTask({ ...task("n", "done", "2026-12-15T09:00:00Z"), projectId: null });
      first.close();
      // As an older version left a draft moved from p to q: the task says q, its row still p.
      const db = new DatabaseSync(path);
      db.prepare("update tasks set project_id = 'p' where id = 'd'").run();
      db.close();

      const store = new Store(path);
      expect(store.listProjectTasks("p")).toEqual([]);
      expect(store.listProjectTasks("q").map((t) => t.id)).toEqual(["d"]);
      expect(store.getTask("n")?.projectId).toBeNull();
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("moves tasks saved before 0.1 into the new tables, after copying the database", () => {
    const dir = mkdtempSync(join(tmpdir(), "tw-store-"));
    const path = join(dir, "tost-work.db");
    try {
      // The database as 0.0.25 left it: each task whole in one JSON column.
      const old: Task = {
        ...task("old", "done", "2026-11-01T09:00:00Z"),
        steps: [{ text: "Read", status: "done" }],
        files: [{ path: "/tmp/out.docx", kind: "add", role: "made" }],
        messages: [{ from: "user", text: "Fix the typos", at: "2026-11-01T08:00:00Z" }],
      };
      const db = new DatabaseSync(path);
      db.exec(`create table tasks (id text primary key, project_id text, status text not null, data text not null,
        updated_at text not null)`);
      db.prepare("insert into tasks values (?, ?, ?, ?, ?)").run(
        "old",
        null,
        "done",
        JSON.stringify(old),
        old.updatedAt,
      );
      db.close();

      const store = new Store(path);
      expect(store.getTask("old")).toEqual(old);
      store.close();
      expect(existsSync(`${path}.before-0.1`)).toBe(true);

      const after = new DatabaseSync(path);
      const row = after.prepare("select data from tasks").get() as { data: string };
      expect(JSON.parse(row.data).steps).toBeUndefined();
      expect(after.prepare("pragma user_version").get()).toEqual({ user_version: 1 });
      after.close();
      const copy = new DatabaseSync(`${path}.before-0.1`);
      const kept = copy.prepare("select data from tasks").get() as { data: string };
      expect(JSON.parse(kept.data).steps).toEqual(old.steps);
      copy.close();

      // Opened again, nothing moves twice.
      const again = new Store(path);
      expect(again.getTask("old")).toEqual(old);
      again.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
