import { describe, expect, it } from "vitest";
import { guideRead, guideTitle, maySuggest, NEWS, suggestionShown, suggestionWords } from "./guideAi";
import { DEFAULT_SETTINGS, type EngineEvent, mergeSettings, type Suggestion, type Task } from "./model";
import { applyEvent } from "./reduce";

const at = "2026-12-23T10:00:00.000Z";
const user = (text: string, followUp = false) => ({
  from: "user" as const,
  text,
  at,
  ...(followUp ? { followUp } : {}),
});
const task = (over: Partial<Task> = {}): Task =>
  ({
    status: "running",
    steps: [],
    files: [],
    messages: [user("how do I print?")],
    question: null,
    approval: null,
    review: null,
    ...over,
  }) as unknown as Task;
const run = (start: Task, ...events: EngineEvent[]) => events.reduce((t, e) => applyEvent(t, e, at), start);
const read = (target?: string): EngineEvent => ({ type: "activity", kind: "guide", ...(target ? { target } : {}) });
const say = (text: string): EngineEvent => ({ type: "message", text });
const file: EngineEvent = { type: "file", change: { path: "/w/a.docx", kind: "add", role: "made" } };
const jobs: Suggestion = { section: "jobs", ask: "Do you do this every month?", how: "With Jobs it starts by itself." };

describe("the articles an answer came from", () => {
  it("are the ones that run read, each once, without the list of articles", () => {
    const done = run(task(), read(), read("restore"), read("where"), read("restore"), read(NEWS), say("Like this"));
    expect(done.messages.at(-1)).toMatchObject({ text: "Like this", guide: ["restore", "where", NEWS] });
  });

  it("don't stay for the next answer, and an answer that read none has no field", () => {
    const first = run(task(), read("restore"), say("Like this"), { type: "done" });
    const asked = { ...first, messages: [...first.messages, user("thanks", true)] };
    expect(guideRead(asked)).toEqual([]);
    expect(run(asked, say("You're welcome")).messages.at(-1)).not.toHaveProperty("guide");
  });

  it("have a title in each language, and none when this version doesn't know them", () => {
    expect(guideTitle("restore", "it")).toBe("Ripristinare un file o una cartella");
    expect(guideTitle("restore", "en")).toBe("Restore a file or folder");
    expect(guideTitle("gone", "en")).toBeUndefined();
  });
});

describe("a question about the app", () => {
  it("is reviewed by itself when it's answered, also when no article had the answer", () => {
    expect(run(task(), read("where"), say("Here"), { type: "done" }).reviewedAt).toBe(at);
    expect(run(task(), read(), say("The guide doesn't say"), { type: "done" }).reviewedAt).toBe(at);
  });

  it("leaves any other answer for the user to look at", () => {
    expect(run(task(), say("Here"), { type: "done" }).reviewedAt).toBeUndefined();
  });

  it("leaves the task to review when it made a file, or still had work to look at", () => {
    expect(run(task(), read("where"), file, say("Here"), { type: "done" }).reviewedAt).toBeUndefined();
    const before = task({ files: [{ path: "/w/a.docx", kind: "add", role: "made" }] });
    expect(run(before, read("where"), say("Here"), { type: "done" }).reviewedAt).toBeUndefined();
  });

  it("gives the task back as reviewed when its work was, unless the AI changed a file since", () => {
    const before = task({ files: [{ path: "/w/a.docx", kind: "add", role: "made" }], reviewedBefore: "earlier" });
    expect(run(before, read("where"), say("Here"), { type: "done" }).reviewedAt).toBe(at);
    expect(run(before, file, read("where"), say("Here"), { type: "done" }).reviewedAt).toBeUndefined();
  });

  it("isn't reviewed while a question of the AI's is open", () => {
    const asked = run(task(), read("where"), { type: "question", question: { id: "q", text: "Which?", options: [] } });
    expect(run(asked, { type: "done" })).toMatchObject({ status: "needs-you" });
    expect(run(asked, { type: "done" }).reviewedAt).toBeUndefined();
  });
});

describe("a suggested section", () => {
  const on = { ...DEFAULT_SETTINGS, level: "intermediate" as const };
  const done = task({ status: "done", suggestion: jobs });

  it("is kept once for the whole task, and never on a job's run or while the task waits", () => {
    const skills: Suggestion = { ...jobs, section: "skills" };
    const first = run(task(), { type: "suggestion", suggestion: jobs });
    expect(first.suggestion).toEqual(jobs);
    expect(run(first, { type: "suggestion", suggestion: skills }).suggestion).toEqual(jobs);
    expect(run(task({ jobId: "j" }), { type: "suggestion", suggestion: jobs }).suggestion).toBeUndefined();
    const waiting = task({ question: { id: "q", text: "Which?", options: [] } });
    expect(run(waiting, { type: "suggestion", suggestion: jobs }).suggestion).toBeUndefined();
  });

  it("shows on finished work only", () => {
    expect(suggestionShown(done, on)).toEqual(jobs);
    for (const status of ["running", "needs-you", "failed", "stopped"] as const)
      expect(suggestionShown({ ...done, status }, on)).toBeNull();
    expect(suggestionShown(task({ status: "done" }), on)).toBeNull();
  });

  it("needs the switch, the section on at the user's level, and a line the user never closed", () => {
    expect(maySuggest(on, "jobs")).toBe(true);
    expect(maySuggest({ ...on, suggestions: false }, "jobs")).toBe(false);
    expect(maySuggest({ ...on, level: "beginner" }, "jobs")).toBe(false);
    expect(maySuggest({ ...on, level: "beginner" }, "skills")).toBe(true);
    expect(maySuggest({ ...on, sections: { jobs: false } }, "jobs")).toBe(false);
    const closed = mergeSettings(on, { suggestionsClosed: ["jobs"] });
    expect(maySuggest(closed, "jobs")).toBe(false);
    expect(maySuggest(closed, "skills")).toBe(true);
    expect(suggestionShown(done, closed)).toBeNull();
  });

  it("stays closed through later changes, a new level and the switch included", () => {
    let settings = mergeSettings(on, { suggestionsClosed: ["jobs"] });
    settings = mergeSettings(settings, { suggestions: false });
    settings = mergeSettings(settings, { suggestions: true, level: "expert" });
    settings = mergeSettings(settings, { suggestionsClosed: ["skills"] });
    expect(settings.suggestionsClosed).toEqual(["jobs", "skills"]);
  });

  it("is one short line in plain words that names the section", () => {
    expect(suggestionWords({ ask: " Every  month? ", how: "**Jobs** can\nstart it." }, "Jobs")).toEqual({
      ask: "Every month?",
      how: "Jobs can start it.",
    });
    expect(suggestionWords({ ask: "Every month?", how: "It can start by itself." }, "Jobs")).toEqual({
      ask: "Every month?",
      how: "Jobs: It can start by itself.",
    });
    expect(suggestionWords({ ask: "Every month?", how: " " }, "Jobs")).toBeNull();
    expect(suggestionWords({ ask: "", how: "Jobs can start it." }, "Jobs")).toBeNull();
    expect(suggestionWords({ ask: "Every month?", how: `Jobs ${"a".repeat(200)}` }, "Jobs")).toBeNull();
  });
});
