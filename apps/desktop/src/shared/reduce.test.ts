import { describe, expect, it } from "vitest";
import { MAX_ACTIVITY, type Task } from "./model";
import { applyEvent, resume } from "./reduce";

const waiting = {
  status: "needs-you",
  question: { id: "q2", text: "Which template?", options: ["A", "B"] },
  approval: null,
} as unknown as Task;

describe("applyEvent withdrawn", () => {
  it("takes the named question off the task and puts it back to running", () => {
    const next = applyEvent(waiting, { type: "withdrawn", id: "q2" }, "t");
    expect(next.question).toBeNull();
    expect(next.status).toBe("running");
  });

  it("leaves a newer question alone", () => {
    expect(applyEvent(waiting, { type: "withdrawn", id: "q1" }, "t")).toBe(waiting);
  });
});

describe("approval cards", () => {
  it("records how long the task waited on the card, from when it showed to the decision", () => {
    const running = { status: "running", question: null, approval: null } as unknown as Task;
    const asked = applyEvent(
      running,
      { type: "approval", approval: { id: "a1", action: "overwrite", paths: ["/w/Quote.docx"] } },
      "2026-12-20T10:00:20.000Z",
    );
    expect(asked.status).toBe("needs-you");
    const decided = resume(asked, "2026-12-20T10:05:20.000Z");
    expect(decided.approval).toBeNull();
    expect(decided.waited).toEqual([{ from: "2026-12-20T10:00:20.000Z", to: "2026-12-20T10:05:20.000Z" }]);
  });

  it("records nothing when a question is answered, whose wait the messages already show", () => {
    expect(resume(waiting, "t").waited).toBeUndefined();
  });
});

describe("applyEvent file", () => {
  it("lists each file once, and a file the task made and then changed still counts as made", () => {
    const base = { status: "running", files: [] } as unknown as Task;
    const file = (path: string, kind: "add" | "update") =>
      ({ type: "file", change: { path, kind, role: "made" } }) as const;
    let task = applyEvent(base, file("/w/a.docx", "add"), "t");
    task = applyEvent(task, file("/w/b.docx", "update"), "t");
    task = applyEvent(task, file("/w/a.docx", "update"), "t");
    expect(task.files).toEqual([
      { path: "/w/b.docx", kind: "update", role: "made" },
      { path: "/w/a.docx", kind: "add", role: "made" },
    ]);
  });

  it("keeps a file with a kept copy listed as changed, whatever the agent reports, until it's deleted", () => {
    const kept = [{ path: "/w/note.txt", copy: "/k/1", at: "t", reason: "overwrite" as const }];
    const base = { status: "running", files: [], kept } as unknown as Task;
    const file = (kind: "add" | "update" | "delete") =>
      ({ type: "file", change: { path: "/w/note.txt", kind, role: "made" } }) as const;
    const changed = [{ path: "/w/note.txt", kind: "update", role: "made" }];
    let task = applyEvent(base, file("add"), "t");
    expect(task.files).toEqual(changed);
    task = applyEvent(task, file("update"), "t");
    expect(task.files).toEqual(changed);
    task = applyEvent(task, file("delete"), "t");
    expect(task.files).toEqual([{ path: "/w/note.txt", kind: "delete", role: "made" }]);
  });
});

describe("applyEvent for a user's file the task changed without a card", () => {
  const made = { path: "/w/Preventivo.txt", kind: "add", role: "made" } as const;

  it("makes a kept copy the file's earlier version and lists it as changed or deleted", () => {
    const copy = { path: made.path, copy: "/k/1", at: "t", reason: "overwrite" as const };
    const base = { status: "running", files: [made], own: [] } as unknown as Task;
    const changed = applyEvent(base, { type: "kept", copy, kind: "update" }, "t");
    expect(changed.kept).toEqual([copy]);
    expect(changed.files).toEqual([{ path: made.path, kind: "update", role: "made" }]);
    const gone = applyEvent(base, { type: "kept", copy, kind: "delete" }, "t");
    expect(gone.files).toEqual([{ path: made.path, kind: "delete", role: "made" }]);
  });

  it("lists a file changed with no copy as changed, not as made, and marks it as having no earlier version", () => {
    // The task made the file in an earlier run; the user saved it since, so it's no longer the task's own.
    const base = { status: "running", files: [made], own: [] } as unknown as Task;
    const unkept = (kind: "update" | "delete") => ({ type: "file", change: { ...made, kind }, unkept: true }) as const;
    const next = applyEvent(base, unkept("update"), "t");
    expect(next.files).toEqual([{ path: made.path, kind: "update", role: "made" }]);
    expect(next.unkept).toEqual([made.path]);
    expect(applyEvent(next, unkept("delete"), "t").unkept).toEqual([made.path]);
    // Without the mark, the same report keeps a file the task made listed as made.
    expect(applyEvent(base, { type: "file", change: { ...made, kind: "update" } }, "t").files).toEqual([made]);
  });
});

describe("applyEvent activity", () => {
  const task = { activity: [], messages: [{ from: "user", text: "brief", at: "t0" }] } as unknown as Task;

  it("adds a line per action, and keeps the same action twice in a row as one", () => {
    let next = applyEvent(task, { type: "activity", kind: "edit", target: "a.docx" }, "t1");
    next = applyEvent(next, { type: "activity", kind: "edit", target: "a.docx" }, "t2");
    next = applyEvent(next, { type: "activity", kind: "read", target: "b.txt" }, "t3");
    expect(next.activity).toEqual([
      { kind: "edit", target: "a.docx", at: "t1", msg: 1 },
      { kind: "read", target: "b.txt", at: "t3", msg: 1 },
    ]);
  });

  it("keeps the id of every tool call a line stands for, so the debug view can show each one", () => {
    let next = applyEvent(task, { type: "activity", kind: "edit", target: "a.docx", id: "c1" }, "t1");
    next = applyEvent(next, { type: "activity", kind: "edit", target: "a.docx", id: "c2" }, "t2");
    next = applyEvent(next, { type: "activity", kind: "edit", target: "a.docx" }, "t3");
    next = applyEvent(next, { type: "activity", kind: "read", target: "b.txt", id: "c3" }, "t4");
    expect(next.activity).toEqual([
      { kind: "edit", target: "a.docx", at: "t1", msg: 1, ids: ["c1", "c2"] },
      { kind: "read", target: "b.txt", at: "t4", msg: 1, ids: ["c3"] },
    ]);
  });

  it("notes how many messages came before each line, and repeats a line once a message came in between", () => {
    let next = applyEvent(task, { type: "activity", kind: "read", target: "a.txt" }, "t1");
    next = applyEvent(next, { type: "message", text: "I read it." }, "t2");
    next = applyEvent(next, { type: "activity", kind: "read", target: "a.txt" }, "t3");
    expect(next.activity?.map((a) => a.msg)).toEqual([1, 2]);
  });

  it("keeps only the latest lines", () => {
    let next = task;
    for (let i = 0; i < MAX_ACTIVITY + 5; i++)
      next = applyEvent(next, { type: "activity", kind: "read", target: `${i}` }, "t");
    expect(next.activity).toHaveLength(MAX_ACTIVITY);
    expect(next.activity?.[0]?.target).toBe("5");
  });
});

describe("applyEvent skills", () => {
  it("keeps each skill the agent read on the task, once", () => {
    let next = { activity: [], messages: [] } as unknown as Task;
    next = applyEvent(next, { type: "activity", kind: "skill", target: "brand-voice" }, "t1");
    next = applyEvent(next, { type: "activity", kind: "read", target: "a.txt" }, "t2");
    next = applyEvent(next, { type: "activity", kind: "skill", target: "brand-voice" }, "t3");
    next = applyEvent(next, { type: "activity", kind: "skill", target: "word" }, "t4");
    expect(next.skillsUsed).toEqual(["brand-voice", "word"]);
  });

  it("takes a chosen skill that's off now from the task, and keeps it among the skills followed", () => {
    const task = { skills: ["proposals", "minutes"], skillsChosen: ["proposals"] } as unknown as Task;
    const next = applyEvent(task, { type: "skillOff", skill: "proposals" }, "t1");
    expect(next.skills).toEqual(["minutes"]);
    expect(next.skillsChosen).toEqual(["proposals"]);
  });

  it("keeps what the conversation was told of the chosen skills", () => {
    const told = [{ id: "proposals", updatedAt: "1" }];
    expect(applyEvent({} as Task, { type: "skillsTold", skills: told }, "t1").skillsTold).toEqual(told);
  });
});

describe("applyEvent failed", () => {
  it("keeps the way to the Update button only when the latest failure asks for it", () => {
    const old = { status: "failed", updateCli: "claude", question: null, approval: null } as unknown as Task;
    const other = applyEvent(old, { type: "failed", error: "Claude Code is being updated." }, "t");
    expect(other).not.toHaveProperty("updateCli");
    const again = applyEvent(old, { type: "failed", error: "Too old", updateCli: "codex" }, "t");
    expect(again.updateCli).toBe("codex");
  });
});

describe("applyEvent session", () => {
  const moved = {
    status: "running",
    provider: "claude",
    messages: [{}, {}, {}],
    handover: { provider: "codex", model: "gpt-6.1-terra", sessionId: "s1" },
  } as unknown as Task;
  const session = { type: "session", sessionId: "s2" } as const;

  it("marks where another AI took the task over, and ends the handover", () => {
    const next = applyEvent({ ...moved, takeovers: [{ provider: "codex", msg: 1 }] }, session, "t");
    expect(next.sessionId).toBe("s2");
    expect(next).not.toHaveProperty("handover");
    expect(next.takeovers).toEqual([
      { provider: "codex", msg: 1 },
      { provider: "claude", msg: 3 },
    ]);
  });

  it("marks nothing when the task came back to the AI that answered last", () => {
    const next = applyEvent({ ...moved, provider: "codex" }, session, "t");
    expect(next).toMatchObject({ sessionId: "s2" });
    expect(next).not.toHaveProperty("handover");
    expect(next).not.toHaveProperty("takeovers");
  });

  it("forgets what the first AI's plan had used when a research goes on with another", () => {
    const research = { phase: "running", usedAtStart: { percent: 24, minutes: 300 } } as unknown as Task["research"];
    expect(applyEvent({ ...moved, research }, session, "t").research).toEqual({ phase: "running" });
    const back = applyEvent({ ...moved, provider: "codex", research }, session, "t");
    expect(back.research).toEqual(research);
  });

  it("tells the course key from the subscription", () => {
    const next = applyEvent({ ...moved, provider: "codex", auth: "key" }, session, "t");
    expect(next.takeovers).toEqual([{ provider: "codex", auth: "key", msg: 3 }]);
  });
});

describe("a quick edit moved into a project", () => {
  const moved = { from: "/tmp/q1", files: [] };
  const task = { status: "running", messages: [], moved } as unknown as Task;

  it("counts as told once the AI answers or takes a step, not when its conversation only opens", () => {
    expect(applyEvent(task, { type: "session", sessionId: "s1" }, "t").moved).toEqual(moved);
    // Tost Work's own line, while it lists a slow folder before the AI starts.
    expect(applyEvent(task, { type: "activity", kind: "folder" }, "t").moved).toEqual(moved);
    expect(applyEvent(task, { type: "failed", error: "limit" }, "t").moved).toEqual(moved);
    const told = { ...moved, told: true };
    expect(applyEvent(task, { type: "activity", kind: "read", target: "a.docx", id: "c1" }, "t").moved).toEqual(told);
    expect(applyEvent(task, { type: "message", text: "Done" }, "t").moved).toEqual(told);
    expect(applyEvent({ ...task, moved: undefined }, { type: "message", text: "Done" }, "t").moved).toBeUndefined();
  });
});

describe("the PDFs a task made", () => {
  it("remembers the file each one came from, and gives a name used again to its new file", () => {
    const made = (path: string) => ({ path, stamp: { mtimeMs: 1, size: 2 } });
    const pdf = (source: string, path: string) => ({ type: "pdf", source, pdf: made(path) }) as const;
    const first = applyEvent({} as Task, pdf("/w/Costs.xlsx", "/w/Costs.pdf"), "t");
    const both = applyEvent(first, pdf("/w/Offer.docx", "/w/Offer.pdf"), "t");
    expect(both.pdfs).toEqual({ "/w/Costs.xlsx": made("/w/Costs.pdf"), "/w/Offer.docx": made("/w/Offer.pdf") });
    const again = applyEvent(both, pdf("/w/Costs.docx", "/w/Costs.pdf"), "t");
    expect(again.pdfs).toEqual({ "/w/Costs.docx": made("/w/Costs.pdf"), "/w/Offer.docx": made("/w/Offer.pdf") });
  });
});
