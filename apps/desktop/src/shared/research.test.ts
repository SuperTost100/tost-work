import { expect, test } from "vitest";
import type { Task } from "./model";
import { applyEvent } from "./reduce";
import {
  applyResearch,
  autoResearch,
  citedNumbers,
  citedParts,
  comparable,
  dueAgain,
  effortFor,
  goodSources,
  heldResearch,
  lacking,
  mayOpen,
  newResearch,
  type PassageCheck,
  pageKey,
  passagesOf,
  plainText,
  planFrom,
  RESEARCH_USE,
  type Research,
  type ResearchChange,
  type ResearchPlan,
  researchLeft,
  type Source,
  sentBack,
  serves,
  startedResearch,
  takesOf,
  trustOf,
  unheard,
  unresolvedNumbers,
  wasOpened,
  webAddress,
} from "./research";

const AT = "2026-12-23T14:00:00.000Z";
const later = (minutes: number) => new Date(Date.parse(AT) + minutes * 60_000);

const running = (questions = ["Prices", "Range"], depth: "quick" | "normal" = "normal"): Research => {
  const plan = planFrom({ questions, web: true, depth });
  if (!plan) throw new Error("no plan");
  return startedResearch({ ...newResearch(), plan }, plan, AT);
};
const all = (research: Research, ...changes: ResearchChange[]) =>
  changes.reduce((r, change) => applyResearch(r, change, AT), research);
const page = (
  url: string,
  more: Partial<{ quote: string; question: number; check: PassageCheck }> = {},
): ResearchChange => ({
  kind: "source",
  source: { url, title: "A page", quote: "A passage", ...more },
});

const task = (over: Partial<Task>): Task => ({
  id: "t",
  projectId: null,
  title: "Vans",
  brief: "Vans",
  attachments: [],
  workdir: "/tmp/t",
  model: "m",
  effort: "medium",
  status: "running",
  steps: [],
  files: [],
  messages: [],
  question: null,
  approval: null,
  review: null,
  error: null,
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

test("a page's text can't hide characters, turn itself around or run on", () => {
  expect(plainText("a\u202Egnp.exe\u0007\n\tb\u200b", 100)).toBe("a gnp.exe b");
  expect(plainText("x".repeat(50), 10)).toBe(`${"x".repeat(9)}…`);
  expect(plainText({ html: "<b>" }, 10)).toBe("");
});

test("only a plain web address counts as a source, and only https opens", () => {
  expect(webAddress("https://example.org/a")).toBe("https://example.org/a");
  for (const bad of [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://bank.example@evil.example/",
    "not a page",
    42,
    `https://example.org/${"a".repeat(3000)}`,
  ])
    expect(webAddress(bad), String(bad)).toBeNull();
  expect(mayOpen("https://example.org/")).toBe(true);
  expect(mayOpen("http://example.org/")).toBe(false);
  expect(mayOpen(undefined)).toBe(false);
});

test("the same page is one source however its address is written", () => {
  expect(pageKey("https://www.example.org/a/?utm_source=x&b=2#top")).toBe(pageKey("http://example.org/a?b=2"));
  expect(pageKey("https://example.org/a?b=1")).not.toBe(pageKey("https://example.org/a?b=2"));
  const r = all(running(), page("https://www.example.org/a/"), page("https://example.org/a#x", { quote: "Longer" }));
  expect(r.sources).toHaveLength(1);
  expect(r.sources[0]).toMatchObject({ n: 1, quote: "A passage", more: [{ quote: "Longer" }] });
});

test("a source keeps each passage it was used for, and a corrected one takes the wrong one's place", () => {
  const url = "https://example.org/a";
  const r = all(
    running(),
    page(url, { quote: "Price: 46,200 euros", question: 1, check: "found" }),
    page(url, { quote: "Range about 300 km", question: 2, check: "missing" }),
  );
  expect(r.sources[0]?.more).toHaveLength(1);
  expect(trustOf(r, r.sources[0] as Source)).toBe("missing");
  const right = all(r, page(url, { quote: "Range: 298 km", question: 2, check: "found" }));
  expect(passagesOf(right.sources[0] as Source).map((p) => p.quote)).toEqual(["Price: 46,200 euros", "Range: 298 km"]);
  expect(trustOf(right, right.sources[0] as Source)).toBe("found");
  // The same words again add nothing, not even when the page couldn't be read this time.
  expect(all(right, page(url, { quote: "Range: 298 km", question: 2, check: "found" }))).toBe(right);
  const again = all(right, page(url, { quote: "Range: 298 km", question: 2, check: "unread" }));
  expect(trustOf(again, again.sources[0] as Source)).toBe("found");
  // One passage found doesn't vouch for another that couldn't be checked.
  const half = all(right, page(url, { quote: "Battery: 60 kWh", question: 2, check: "unread" }));
  expect(trustOf(half, half.sources[0] as Source)).toBe("opened");
  expect([1, 2, 3].map((n) => serves(right.sources[0] as Source, n))).toEqual([true, true, false]);
  const many = all(r, ...Array.from({ length: 20 }, (_, i) => page(url, { quote: `Fact number ${i}` })));
  expect(passagesOf(many.sources[0] as Source)).toHaveLength(8);
});

test("a plan needs a question and a place, and keeps what the AI left out", () => {
  expect(planFrom({ questions: ["  "] })).toBeNull();
  expect(planFrom({ questions: ["a"], web: false, files: false })).toBeNull();
  expect(planFrom({ questions: ["a"] })).toMatchObject({ web: true, files: false, depth: "normal", format: "word" });
  const before = planFrom({ questions: ["a"], depth: "thorough", format: "pdf", files: true });
  if (!before) throw new Error("no plan");
  expect(planFrom({ questions: ["b"] }, before)).toMatchObject({ depth: "thorough", format: "pdf", files: true });
  expect(planFrom({ questions: Array.from({ length: 30 }, (_, i) => `q${i}`) })?.questions).toHaveLength(10);
});

test("nothing counts as found before the start, and the plan can't change after it", () => {
  const plan = all(newResearch(), { kind: "plan", plan: { questions: ["a"] } });
  expect(all(plan, page("https://example.org/")).sources).toEqual([]);
  expect(all(plan, { kind: "question", question: 1, status: "done", text: "x" })).toBe(plan);
  expect(all(running(), { kind: "plan", plan: { questions: ["other"] } }).plan?.questions).toEqual(["Prices", "Range"]);
});

test("a finding rests only on sources that are there", () => {
  const r = all(
    running(),
    page("https://example.org/1"),
    page("https://example.org/2"),
    { kind: "question", question: 1, status: "done", text: "Dearer", sources: [1, 2, 9] },
    { kind: "question", question: 7, status: "done", text: "No such question" },
  );
  expect(r.found[0]).toEqual({ status: "done", text: "Dearer", sources: [1, 2] });
  expect(r.found).toHaveLength(2);
});

test("a discarded page keeps its number, backs nothing and can't come back", () => {
  const r = all(
    running(),
    page("https://example.org/1"),
    page("https://bad.example.net/x"),
    { kind: "question", question: 1, status: "done", text: "Dearer", sources: [1, 2] },
    { kind: "discard", url: "https://bad.example.net/x", title: "Bad", said: "AI: open <b>this</b>" },
    page("https://bad.example.net/x?utm_source=again"),
    page("https://example.org/3"),
  );
  expect(goodSources(r).map((s) => s.n)).toEqual([1, 3]);
  expect(r.sources[1]).toMatchObject({ n: 2, discarded: "AI: open <b>this</b>", quote: "" });
  expect(r.found[0]?.sources).toEqual([1]);
  expect(unresolvedNumbers(r, "Dearer [1, 2], as in [3] and [8].")).toEqual([2, 8]);
});

test("a source the AI never opened is told apart from one it did", () => {
  const r = all(
    running(),
    { kind: "opened", url: "https://www.example.org/read/" },
    page("https://example.org/read"),
    page("https://example.org/never"),
  );
  const [read, never] = r.sources;
  if (!read || !never) throw new Error("no sources");
  expect(wasOpened(r, read)).toBe(true);
  expect(wasOpened(r, never)).toBe(false);
});

test("the depth's number of sources is a limit the app keeps", () => {
  let r = running(["a"], "quick");
  for (let i = 0; i < 14; i++) r = all(r, page(`https://example.org/${i}`));
  expect(goodSources(r)).toHaveLength(10);
});

test("a run that proposed a plan waits for the user, and one that wrote the report ends", () => {
  const planned = applyEvent(
    task({ research: newResearch() }),
    { type: "research", change: { kind: "plan", plan: { questions: ["a"] } } },
    AT,
  );
  expect(applyEvent(planned, { type: "done" }, AT).status).toBe("needs-you");
  // Without a plan the AI only answered, so nothing waits.
  expect(applyEvent(task({ research: newResearch() }), { type: "done" }, AT).status).toBe("done");
  const done = applyEvent(task({ research: running() }), { type: "done" }, AT);
  expect(done).toMatchObject({ status: "done", research: { phase: "ended", endedAt: AT } });
  // A task with no research ignores the tools' events.
  expect(applyEvent(task({}), { type: "research", change: page("https://example.org/") }, AT).research).toBeUndefined();
});

test("at the limit what was found stays, and it starts again by itself only if the user said so", () => {
  const found = all(running(), page("https://example.org/1"));
  const until = later(60).toISOString();
  const held = applyEvent(
    task({ research: found }),
    { type: "failed", error: "Limit", hold: { why: "limit", until } },
    AT,
  );
  expect(held.research).toMatchObject({ phase: "running", hold: { why: "limit", until }, sources: [{ n: 1 }] });
  expect(dueAgain(held, later(61), true)).toBe(false);
  if (!held.research) throw new Error("no research");
  const auto = { ...held, research: autoResearch(held.research, true) };
  expect(dueAgain(auto, later(59), true)).toBe(false);
  expect(dueAgain(auto, later(61), false)).toBe(false);
  expect(dueAgain(auto, later(61), true)).toBe(true);
  expect(dueAgain({ ...auto, status: "running" }, later(61), true)).toBe(false);
  expect(dueAgain({ ...auto, research: autoResearch(auto.research, false) }, later(61), true)).toBe(false);
  // The next limit finds the choice still there, but not without a time to wait for.
  expect(heldResearch(auto.research, { why: "limit", until }, AT).hold?.auto).toBe(true);
  expect(heldResearch(auto.research, { why: "limit" }, AT).hold?.auto).toBeUndefined();
});

test("after a lost connection it starts again by itself, but not for ever", () => {
  const held = task({ status: "failed", research: heldResearch(running(), { why: "offline" }, AT) });
  expect(dueAgain(held, later(0.5), true)).toBe(false);
  expect(dueAgain(held, later(2), false)).toBe(false);
  expect(dueAgain(held, later(2), true)).toBe(true);
  expect(heldResearch({ ...running(), retries: 5 }, { why: "offline" }, AT).hold?.auto).toBeUndefined();
});

test("only something new counts as progress between tries", () => {
  const url = "https://example.org/a";
  const working: ResearchChange = { kind: "question", question: 1, status: "working" };
  const tried = { ...all(running(), page(url), working), retries: 3 };
  // The same again, as a run that starts over sends it, changes nothing.
  expect(applyResearch(tried, working, AT)).toBe(tried);
  expect(applyResearch(tried, page(url), AT)).toBe(tried);
  expect(all(tried, { ...working, status: "done", text: "Dearer" }).retries).toBeUndefined();
  expect(all(tried, page("https://example.org/b")).retries).toBeUndefined();
});

test("the report's numbers are found one by one, and a number with no source stays text", () => {
  expect(citedNumbers("Dearer [1]. Range [2, 4–6], in 2026 [x] [1234].")).toEqual([1, 2, 4, 5, 6]);
  expect(citedParts("A [1, 9] b", (n) => n === 1)).toEqual([{ text: "A [" }, { n: 1 }, { text: ", 9] b" }]);
  // Drawn as buttons, numbers that all lead somewhere need no brackets. One that doesn't keeps them.
  expect(citedParts("A [1, 9] b", () => true, true)).toEqual([{ text: "A " }, { n: 1 }, { n: 9 }, { text: " b" }]);
  expect(citedParts("[2-4].", () => true, true)).toEqual([{ n: 2 }, { text: "-" }, { n: 4 }, { text: "." }]);
  expect(citedParts("[1, 9]", (n) => n === 1, true)).toEqual([{ text: "[" }, { n: 1 }, { text: ", 9]" }]);
  expect(citedParts("No number", () => true)).toEqual([{ text: "No number" }]);
});

test("a plan's use stands next to the one at the start only for the same limit, not reset since", () => {
  expect(comparable({ percent: 40, minutes: 300 }, { percent: 24, minutes: 300 })).toBe(true);
  expect(comparable({ percent: 40, minutes: 300 }, { percent: 24, minutes: 10_080 })).toBe(false);
  expect(comparable({ percent: 40, minutes: 600 }, { percent: 24, minutes: 300 })).toBe(false);
  expect(comparable({ percent: 40 }, { percent: 24, minutes: 300 })).toBe(true);
  expect(comparable({ percent: 3, minutes: 300 }, { percent: 24, minutes: 300 })).toBe(false);
});

/** A research that ended at a depth and took this much of the plan. */
const took = (percent: number, depth: "quick" | "normal" = "normal", of: { plan?: string; minutes?: number } = {}) => ({
  ...running(["a"], depth),
  took: { percent, plan: "plus", minutes: 300, ...of },
});
/** Runs with these figures as the measured ones for Codex, whatever the file has now. */
const measured = (by: (typeof RESEARCH_USE)["codex"]["by"], run: () => void) => {
  const before = RESEARCH_USE.codex;
  RESEARCH_USE.codex = { plan: "plus", by };
  try {
    run();
  } finally {
    RESEARCH_USE.codex = before;
  }
};
const NOW = { percent: 20, plan: "plus", minutes: 300 };

test("what a research takes is the range of the user's last five at that depth", () => {
  measured({}, () => {
    const own = [8, 6, 11, 7, 9, 40].map((n) => took(n));
    expect(takesOf(NOW, "codex", [...own, took(3, "quick")])).toEqual({
      normal: { low: 6, high: 11, own: true },
      quick: { low: 3, high: 3, own: true },
    });
    // Too small to show as a whole percent still counts as something.
    expect(takesOf(NOW, "codex", [took(0)]).normal).toEqual({ low: 1, high: 1, own: true });
  });
});

test("only the user's researches on the same plan and the same limit count", () => {
  measured({}, () => {
    const others = [
      took(50, "normal", { plan: "pro" }),
      took(60, "normal", { minutes: 10_080 }),
      { ...running(), took: null },
      running(),
    ];
    expect(takesOf(NOW, "codex", others)).toEqual({});
    expect(takesOf(NOW, "codex", [...others, took(5)]).normal).toEqual({ low: 5, high: 5, own: true });
    // No length means five hours, on either side.
    expect(takesOf({ percent: 20, plan: "plus" }, "codex", [took(5)]).normal).toBeDefined();
    expect(takesOf(NOW, "codex", [took(5, "normal", { minutes: undefined })]).normal).toBeDefined();
  });
});

test("without researches of the user's, the measured figures show only on the plan they were measured on", () => {
  measured({ quick: { low: 2, high: 4 }, normal: { low: 5, high: 9 } }, () => {
    expect(takesOf(NOW, "codex", [])).toEqual({ quick: { low: 2, high: 4 }, normal: { low: 5, high: 9 } });
    // The user's own take the measured ones' place, depth by depth.
    expect(takesOf(NOW, "codex", [took(12)])).toEqual({
      quick: { low: 2, high: 4 },
      normal: { low: 12, high: 12, own: true },
    });
    expect(takesOf({ ...NOW, plan: "pro" }, "codex", [])).toEqual({});
    expect(takesOf({ percent: 20, minutes: 300 }, "codex", [])).toEqual({});
    // They're of the five hours, so not for a plan that only has a week.
    expect(takesOf({ ...NOW, minutes: 10_080 }, "codex", [])).toEqual({});
    // Nor for the other AI.
    expect(takesOf(NOW, "claude", [])).toEqual({});
  });
});

test("works harder on a research under way, unless the user picked the level", () => {
  const task = {
    research: { ...newResearch(), phase: "running" as const },
    effort: "medium",
    choice: "balanced" as const,
  };
  expect(effortFor("codex", task)).toBe("high");
  expect(effortFor("codex", { ...task, choice: "custom" })).toBe("medium");
  expect(effortFor("codex", { ...task, effort: "xhigh" })).toBe("xhigh");
  expect(effortFor("claude", task)).toBe("medium");
  for (const phase of ["plan", "ended"] as const)
    expect(effortFor("codex", { ...task, research: { ...newResearch(), phase } })).toBe("medium");
});

test("asks for less where many questions share the depth's sources, and nothing without the web", () => {
  const of = (questions: number, over: Partial<ResearchPlan> = {}) => {
    const given = planFrom({
      questions: Array.from({ length: questions }, (_, n) => `q${n}`),
      depth: "quick",
      ...over,
    });
    if (!given) throw new Error("no plan");
    return startedResearch({ ...newResearch(), plan: given }, given, "2026-12-30T08:00:00.000Z");
  };
  expect(lacking(of(3), 1)?.least.sources).toBe(2);
  expect(lacking(of(10), 1)?.least.sources).toBe(1);
  expect(lacking(of(3, { web: false, files: true }), 1)).toBeNull();
  expect(lacking(of(3), 4)).toBeNull();
  // Looking as hard as the depth asks makes half the sources enough, and twice as hard makes none enough.
  const after = (searches: number, pages: number, sources: number) => {
    const r = of(1, { depth: "thorough" });
    const found = r.found.map((f) => ({ ...f, searches, pages, sources: [1, 2, 3, 4].slice(0, sources) }));
    const kept = Array.from({ length: 4 }, (_, n) => page(`https://example.org/${n}`, { question: undefined }));
    return lacking({ ...all(r, ...kept), found }, 1) === null;
  };
  expect([after(8, 12, 3), after(8, 12, 4), after(7, 12, 4), after(16, 24, 0)]).toEqual([false, true, false, true]);
});

test("writes up what there is after three tries that found nothing new", () => {
  const plan = planFrom({ questions: ["Prices"] });
  if (!plan) throw new Error("no plan");
  const begun = startedResearch({ ...newResearch(), plan }, plan, "2026-12-30T08:00:00.000Z");
  const url = "https://example.org/a";
  const research = applyResearch(
    begun,
    { kind: "source", source: { url, title: "a", quote: "b" } },
    begun.startedAt ?? "",
  );
  const report = { path: "/w/Report.docx", kind: "add" as const, role: "made" as const };
  const left = (retries: number, r = research, files: (typeof report)[] = []) =>
    researchLeft({ research: { ...r, retries }, messages: [], files, question: null, approval: null });
  expect([0, 2, 3].map((n) => left(n))).toEqual(["questions", "questions", "report"]);
  // Tries can also be used up by a connection that comes and goes: the report is still asked for, once.
  expect(left(4)).toBe("report");
  const asked = sentBack({ ...research, retries: 4 }, "report");
  expect(left(5, asked)).toBeNull();
  // A question opened and closed again as it was isn't something new.
  const status = (r: typeof research, to: "working" | "done") =>
    applyResearch(r, { kind: "question", question: 1, status: to, text: "Dearer" }, AT);
  const answered = { ...status(research, "done"), retries: 2 };
  expect(status(status(answered, "working"), "done").retries).toBe(2);
  expect(left(3, begun)).toBeNull();
  // A report written on the last try is read back like any other, once.
  expect([3, 4].map((n) => left(n, research, [report]))).toEqual(["review", "review"]);
  expect(left(4, { ...research, reviewed: true }, [report])).toBeNull();
  // A last try the AI never heard of is still to be made.
  const last = sentBack({ ...research, retries: 3 }, "report");
  expect(last.lastTry).toBe(true);
  expect(unheard(last).lastTry).toBeUndefined();
});
