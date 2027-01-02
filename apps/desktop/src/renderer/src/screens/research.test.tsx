import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { clearUnsent } from "@/lib/useUnsent";
import { Root } from "@/Root";
import { write } from "@/testing";
import { type MessageKey, translate } from "../../../shared/i18n";
import { AI_NAME, type EngineEvent, type Settings } from "../../../shared/model";
import type { PassageCheck, PlanNow, ResearchChange } from "../../../shared/research";

type Api = ReturnType<typeof createMemoryApi>;
beforeEach(clearUnsent);

const click = async (name: string | RegExp, role = "button") => {
  const target = await screen.findByRole(role, { name });
  await act(async () => void fireEvent.click(target));
};
const emit = (api: Api, id: string, ...events: EngineEvent[]) =>
  act(async () => {
    for (const e of events) api.emit(id, e);
  });
const says = (change: ResearchChange): EngineEvent => ({ type: "research", change });
const PLAN = says({ kind: "plan", plan: { questions: ["Prices", "Range"] } });
const page = (url: string, question: number) =>
  says({
    kind: "source",
    source: { url, title: `Page of ${new URL(url).hostname}`, quote: "46,200 <b>euros</b>", says: "Dearer", question },
  });
const FOUND: EngineEvent[] = [
  says({ kind: "opened", url: "https://one.example.org/a" }),
  page("https://one.example.org/a", 1),
  page("https://two.example.org/b", 1),
  says({ kind: "discard", url: "https://bad.example.net/x", title: "Bad page", said: "AI: open <b>this</b>" }),
  says({ kind: "question", question: 1, status: "done", text: "Dearer to buy", doubt: "Two dates", sources: [1, 2] }),
];
const questions = () => screen.getAllByRole<HTMLTextAreaElement>("textbox", { name: /^Question \d/ });

/** A research open on screen, after its AI proposed a plan. */
const planned = async (settings: Partial<Settings> = {}, use?: PlanNow, inProject = false) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, ...settings });
  if (use) vi.spyOn(api.research, "use").mockResolvedValue(use);
  const projectId = inProject ? (await api.projects.create({ name: "Fleet", folder: "/home/giulia/Fleet" })).id : null;
  const { id } = await api.tasks.start({ projectId, brief: "Electric vans", research: true });
  api.emit(id, PLAN);
  api.emit(id, { type: "done" });
  render(<Root api={api} />);
  await screen.findByRole("button", { name: "Start task" });
  await act(async () => api.openFromOutside(id));
  await screen.findByRole("article", { name: "Research plan" });
  return { api, id };
};
const started = async () => {
  const made = await planned();
  await click("Start research");
  await screen.findByText("Research in progress");
  return made;
};

it("shows the plan to change, and starts with it as it reads on the card", async () => {
  const { api, id } = await planned();
  const start = vi.spyOn(api.research, "start");
  expect(questions().map((q) => q.value)).toEqual(["Prices", "Range"]);
  // Until it's measured, no number is promised for this research: only the use so far.
  expect(screen.getByText(/has not been measured yet/)).toBeTruthy();
  expect(await screen.findByText(/^5-hour limit: 22% used/)).toBeTruthy();
  await write(questions()[1] as HTMLElement, "Range in winter");
  await click("Add question");
  await waitFor(() => expect(document.activeElement).toBe(questions()[2]));
  await write(questions()[2] as HTMLElement, "Resale value");
  await click("Remove question 1");
  await click("Thorough", "radio");
  await click("PDF", "radio");
  await click("Start research");
  expect(start).toHaveBeenCalledExactlyOnceWith(id, {
    questions: ["Range in winter", "Resale value"],
    web: true,
    files: false,
    depth: "thorough",
    format: "pdf",
  });
  expect(screen.queryByRole("article", { name: "Research plan" })).toBeNull();
});

it("names the week when the plan has no five-hour limit", async () => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true });
  vi.spyOn(api.research, "use").mockResolvedValue({ percent: 24, minutes: 10_080 });
  const { id } = await api.tasks.start({ projectId: null, brief: "Electric vans", research: true });
  api.emit(id, PLAN);
  api.emit(id, { type: "done" });
  render(<Root api={api} />);
  await screen.findByRole("button", { name: "Start task" });
  await act(async () => api.openFromOutside(id));
  expect(await screen.findByText("Used this week: 24%")).toBeTruthy();
});

it("doesn't start without a question", async () => {
  await planned();
  await write(questions()[0] as HTMLElement, "");
  await write(questions()[1] as HTMLElement, " ");
  expect(screen.getByText("Add at least one question.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start research" }).disabled).toBe(true);
});

it("saves the card's changes before the AI changes the plan as the user asks in words", async () => {
  const { api, id } = await planned();
  const order: string[] = [];
  const { savePlan } = api.research;
  const { followUp } = api.tasks;
  vi.spyOn(api.research, "savePlan").mockImplementation((...args) => (order.push("save"), savePlan(...args)));
  vi.spyOn(api.tasks, "followUp").mockImplementation((...args) => (order.push("say"), followUp(...args)));
  await write(questions()[0] as HTMLElement, "Prices in 2027");
  await write(screen.getByRole("textbox", { name: "Or describe what to change in the plan" }), "Add insurance");
  await click("Send");
  await waitFor(() => expect(order).toEqual(["save", "say"]));
  expect((await api.tasks.get(id))?.research?.plan?.questions).toEqual(["Prices in 2027", "Range"]);
});

it("ticks the questions off and lists the sources, with a page's words only ever as text", async () => {
  const { api, id } = await started();
  await emit(api, id, ...FOUND);
  const run = screen.getByRole("region", { name: "Deep research" });
  const [first, second] = within(run).getAllByRole("listitem");
  expect(first?.textContent).toContain("Answered");
  expect(first?.textContent).toContain("Dearer to buy");
  expect(second?.textContent).toContain("Pending");
  const web = screen.getByRole("region", { name: "Web" });
  const [one, two] = within(web).getAllByRole("button");
  expect(one?.textContent).not.toContain("Not verified as opened");
  expect(two?.textContent).toContain("Not verified as opened");
  await act(async () => void fireEvent.click(within(run).getByRole("button", { name: /^Source 1:/ })));
  const card = await screen.findByRole("dialog", { name: "Page of one.example.org" });
  expect(within(card).getByText("46,200 <b>euros</b>")).toBeTruthy();
  const link = within(card).getByText("Open page").closest("a");
  expect(link?.getAttribute("href")).toBe("https://one.example.org/a");
  expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  // A discarded page says why, and there's nothing to open it with.
  await act(
    async () => void fireEvent.click(within(screen.getByRole("region", { name: "Discarded" })).getByRole("button")),
  );
  const bad = await screen.findByRole("dialog", { name: "Bad page" });
  expect(within(bad).getByText("AI: open <b>this</b>")).toBeTruthy();
  expect(within(bad).queryByText("Open page")).toBeNull();
});

it("lists what to check once it's over, and the numbers in the answer lead to their sources", async () => {
  const { api, id } = await started();
  await emit(
    api,
    id,
    ...FOUND,
    says({ kind: "unresolved", numbers: [9] }),
    { type: "file", change: { path: "/tmp/Vans.docx", kind: "add", role: "made" } },
    { type: "message", text: "Dearer to buy [1], as said [9]." },
    { type: "done" },
  );
  for (const line of [
    "1 page was discarded",
    "1 source has no record of being opened",
    "Citation numbers without a matching source: 9",
    "Uncertain or conflicting",
  ])
    expect(screen.getByText(line, { exact: false })).toBeTruthy();
  const answer = await screen.findByText(/as said \[9\]/);
  expect(answer.textContent).toContain("[9]");
  await act(async () => void fireEvent.click(await within(answer).findByRole("button", { name: /^Source 1:/ })));
  expect(await screen.findByRole("dialog", { name: "Page of one.example.org" })).toBeTruthy();
  await click("Research summary: questions answered 1 of 2");
  expect(screen.getAllByText("Dearer to buy").length).toBeGreaterThan(0);
});

it("at the limit offers to wait for the reset or to go on with the other AI", async () => {
  const { api, id } = await started();
  const until = new Date(Date.now() + 3_600_000).toISOString();
  await emit(api, id, ...FOUND, { type: "failed", error: "Limit", hold: { why: "limit", until } });
  const card = screen.getByRole("region", { name: "Research on hold" });
  expect(card.textContent).toContain("questions answered: 1 of 2");
  expect(screen.getByText("paused")).toBeTruthy();
  await act(async () => void fireEvent.click(within(card).getByRole("button", { name: /^Resume automatically/ })));
  expect(api.researchActs).toEqual(["auto"]);
  await click("Do not resume automatically");
  expect(await screen.findByRole("button", { name: /^Resume automatically/ })).toBeTruthy();
});

it("offers to go on at once when the limit resets with the task open", async () => {
  const { api, id } = await started();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    await emit(api, id, ...FOUND, { type: "failed", error: "Limit", hold: { why: "limit", until } });
    expect(screen.queryByRole("button", { name: "Resume research" })).toBeNull();
    await act(async () => void vi.advanceTimersByTime(3_600_200));
    expect(screen.getByRole("button", { name: "Resume research" })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("after a stop writes the report from what's there, resumes or leaves it", async () => {
  const { api, id } = await started();
  await emit(api, id, ...FOUND, { type: "stopped" });
  const card = screen.getByRole("region", { name: "Research stopped" });
  expect(
    within(card)
      .getAllByRole("button")
      .map((b) => b.textContent),
  ).toEqual(["Write report with findings so far", "Resume research", "Leave as is"]);
  await click("Write report with findings so far");
  expect(api.researchActs).toEqual(["writeNow"]);
});

it("tries again a change to the plan that couldn't be saved, before anything uses the plan", async () => {
  const { api } = await planned();
  const save = vi.spyOn(api.research, "savePlan").mockRejectedValueOnce(new Error("The disk is full"));
  const start = vi.spyOn(api.research, "start");
  await write(questions()[0] as HTMLElement, "Prices in 2027");
  await screen.findByText(/The disk is full/);
  await click("Start research");
  await waitFor(() => expect(start).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledTimes(2);
});

it("waits for a save on its way before it starts, and doesn't start when that one fails", async () => {
  const { api } = await planned();
  let fail = (_: Error) => {};
  const save = vi.spyOn(api.research, "savePlan").mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  const start = vi.spyOn(api.research, "start");
  await write(questions()[0] as HTMLElement, "Prices in 2027");
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  await click("Start research");
  expect(start).not.toHaveBeenCalled();
  await act(async () => fail(new Error("The disk is full")));
  await screen.findByText(/The disk is full/);
  expect(start).not.toHaveBeenCalled();
});

it("waits for every save on its way, also one that starts while it waits", async () => {
  const { api } = await planned();
  const ends: { done: () => void; fail: (err: Error) => void }[] = [];
  const save = vi.spyOn(api.research, "savePlan").mockImplementation(
    (id) =>
      new Promise((resolve, reject) => {
        ends.push({ done: () => void api.tasks.get(id).then((task) => task && resolve(task)), fail: reject });
      }),
  );
  const start = vi.spyOn(api.research, "start");
  await write(questions()[0] as HTMLElement, "Prices in 2027");
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  await write(questions()[1] as HTMLElement, "Range in winter");
  // Long enough for the second change to be waiting for the first one's save too.
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  await click("Start research");
  await act(async () => ends[0]?.done());
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect(start).not.toHaveBeenCalled();
  await act(async () => ends[1]?.fail(new Error("The disk is full")));
  await screen.findByText(/The disk is full/);
  expect(start).not.toHaveBeenCalled();
});

it("doesn't save a change to a plan the user has just given up", async () => {
  const { api } = await planned();
  const save = vi.spyOn(api.research, "savePlan");
  await write(questions()[0] as HTMLElement, "Prices in 2027");
  await click("Cancel");
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  expect(save).not.toHaveBeenCalled();
});

it("gives up the plan, and the box is an ordinary one again", async () => {
  const { api, id } = await planned();
  await click("Cancel");
  expect(api.researchActs).toEqual(["cancel"]);
  expect(screen.queryByRole("article", { name: "Research plan" })).toBeNull();
  expect(screen.queryByText("Research stopped")).toBeNull();
  expect((await api.tasks.get(id))?.research?.phase).toBe("cancelled");
});

it("says its name beside the globe in the boxes that start a task, on Home and in a project", async () => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true });
  await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
  render(<Root api={api} />);
  const shownAsNamed = async () => {
    const button = await screen.findByRole("button", { name: "Deep research" });
    expect(button.textContent).toBe("Deep research");
    await act(async () => void fireEvent.click(button));
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(button.textContent).toBe("Deep research");
    await act(async () => void fireEvent.click(button));
  };
  await shownAsNamed();
  await click("Projects");
  await click(/^Alpi/);
  await screen.findByRole("heading", { name: "Alpi" });
  await shownAsNamed();
});

it("offers a research beside + in a task, not while the AI works, and shows it pressed while its plan waits", async () => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true });
  const { id } = await api.tasks.start({ projectId: null, brief: "Say hello" });
  await api.tasks.answer(id, ["We do"]);
  // Runs again, and stays running until the test ends it.
  await api.tasks.retryShorter(id);
  render(<Root api={api} />);
  await screen.findByRole("button", { name: "Start task" });
  await act(async () => api.openFromOutside(id));
  await screen.findByRole("button", { name: "Send" });
  const button = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Deep research" });
  expect(button()?.disabled).toBe(true);
  // Inside a task there's the globe alone.
  expect(button()?.textContent).toBe("");
  await emit(api, id, { type: "done" });
  expect(button()?.disabled).toBe(false);
  const followUp = vi.spyOn(api.tasks, "followUp");
  // The box keeps room for both its hints, on and off, so the button doesn't move away from under the mouse.
  const hints = () => [...document.querySelectorAll(".composer .md-placeholder > span")].map((s) => s.textContent);
  const off = hints();
  expect(off).toHaveLength(2);
  await click("Deep research");
  expect(hints()).toEqual(off.toReversed());
  await write(screen.getByRole("textbox"), "Electric vans");
  await click("Prepare research plan");
  await waitFor(() => expect(followUp).toHaveBeenCalledOnce());
  expect(followUp.mock.calls[0]).toContain(true);
  await emit(api, id, PLAN, { type: "done" });
  await screen.findByRole("article", { name: "Research plan" });
  // The plan's own Cancel gives it up, not a click here.
  expect(button()?.getAttribute("aria-pressed")).toBe("true");
  expect(button()?.disabled).toBe(true);
});

it("offers only the long conversation's two ways on when the research's conversation got too long", async () => {
  const { api, id } = await started();
  await emit(api, id, ...FOUND, { type: "failed", error: "Too long", contextFull: { said: "context window" } });
  await screen.findByRole("button", { name: "Continue in a new task" });
  screen.getByRole("button", { name: "Try again here" });
  expect(screen.queryByRole("button", { name: "Resume research" })).toBeNull();
});

const t = (key: MessageKey, vars?: Record<string, string>) => translate("en", key, vars);
/** The card with the plan's use as given, once it has read it. */
const cardWith = async (use: PlanNow) => {
  await planned({}, use);
  const key = (use.minutes ?? 300) > 1440 ? "research.use.nowWeek" : "research.use.now";
  const said = t(key, { hours: "5", n: String(use.percent) });
  await screen.findByText((text) => text.startsWith(said));
};
const vars = (part: string) => ({ part, hours: "5", ai: AI_NAME.codex });

it("says what a research takes from the user's own past ones, from the plan's figures, or that it can't", async () => {
  await cardWith({
    percent: 20,
    minutes: 300,
    takes: { quick: { low: 3, high: 3 }, normal: { low: 6, high: 11, own: true } },
  });
  expect(screen.getByText(t("research.use.own", vars("6–11%")))).toBeTruthy();
  expect(screen.getByText(t("research.use.this", { part: "6–11%" }))).toBeTruthy();
  await click(t("research.depth.quick"), "radio");
  expect(screen.getByText(t("research.use.range", vars("3%")))).toBeTruthy();
  expect(screen.getByText(t("research.use.this", { part: "3%" }))).toBeTruthy();
  await click(t("research.depth.thorough"), "radio");
  expect(screen.getByText(t("research.use.unknown", { ai: AI_NAME.codex }))).toBeTruthy();
  expect(screen.queryByText(t("research.use.this", { part: "3%" }))).toBeNull();
});

it.each([
  ["own", "research.use.ownWeek"],
  ["measured", "research.use.rangeWeek"],
] as const)("speaks of the week for %s figures on a plan that only has one", async (from, key) => {
  const own = from === "own" ? ({ own: true } as const) : {};
  await cardWith({ percent: 20, minutes: 10_080, takes: { normal: { low: 2, high: 4, ...own } } });
  expect(screen.getByText(t(key, vars("2–4%")))).toBeTruthy();
});

it("shows the week's use beside the five hours'", async () => {
  await cardWith({ percent: 20, minutes: 300, week: { percent: 47 } });
  expect(screen.getByText(t("research.use.nowWeek", { n: "47" }))).toBeTruthy();
  expect(screen.queryByText(t("research.use.tight"))).toBeNull();
});

it("warns when the week's use is nearly over, though there's room in the five hours", async () => {
  await cardWith({ percent: 20, minutes: 300, week: { percent: 96 }, takes: { normal: { low: 6, high: 11 } } });
  expect(screen.getByText(t("research.use.tight"))).toBeTruthy();
});

it.each([
  ["no other task", undefined, ""],
  ["one other task", 1, t("research.use.others.one")],
  ["several other tasks", 3, t("research.use.others", { n: "3" })],
])("says it when %s is using the plan", async (_who, others, line) => {
  await cardWith({ percent: 20, others });
  expect(screen.getByText(`${t("research.use.all", { ai: AI_NAME.codex })} ${line}`.trim())).toBeTruthy();
});

it.each([
  ["at 85% used, when nobody knows what a research takes", 85, undefined, true],
  ["below 85% used", 84, undefined, false],
  ["when the most it may take reaches the limit", 90, { low: 4, high: 10 }, true],
  ["when even the most it may take still fits", 89, { low: 4, high: 10 }, false],
])("warns of a plan that may run out only if it may: %s", async (_when, percent, range, warns) => {
  await cardWith({ percent, minutes: 300, takes: range ? { normal: range } : {} });
  expect(screen.queryByText(t("research.use.tight")) !== null).toBe(warns);
});

/** A source from a site of its own, with what Tost Work found when it looked for the passage. */
const checked = (site: string, check?: PassageCheck, quote = `Words of ${site}`) =>
  says({
    kind: "source",
    source: { url: `https://${site}.example.org/`, title: site, quote, says: `From ${site}`, question: 1, check },
  });
const over = (api: Api, id: string, ...events: EngineEvent[]) =>
  emit(
    api,
    id,
    ...events,
    { type: "file", change: { path: "/tmp/Vans.docx", kind: "add", role: "made" } },
    { type: "message", text: "Dearer to buy." },
    { type: "done" },
  );
const openSource = async (n: number, title: string) => {
  const row = within(screen.getByRole("region", { name: t("research.fromWeb") })).getAllByRole("button")[n - 1];
  await act(async () => void fireEvent.click(row as HTMLElement));
  return screen.findByRole("dialog", { name: title });
};

it("marks in the list whether a source's excerpt was found, is missing, or its page was opened", async () => {
  const { api, id } = await started();
  await emit(
    api,
    id,
    says({ kind: "opened", url: "https://unread.example.org/" }),
    checked("found", "found"),
    checked("missing", "missing"),
    checked("unread", "unread"),
    checked("never"),
  );
  const rows = within(screen.getByRole("region", { name: t("research.fromWeb") })).getAllByRole("button");
  const marks = [t("research.found"), t("research.notFound"), t("research.notOpened")];
  expect(rows.map((row) => marks.filter((mark) => row.textContent?.includes(mark)))).toEqual([
    [t("research.found")],
    [t("research.notFound")],
    [],
    [t("research.notOpened")],
  ]);
  const never = await openSource(4, "never");
  expect(within(never).getByText(t("research.source.unopened"))).toBeTruthy();
});

it("shows each passage of a source with its own check, and copies them all", async () => {
  const writeText = vi.fn(async () => {});
  const before = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  try {
    const { api, id } = await started();
    const quotes = ["Price: 46,200 euros", "Range: 298 km", "Warranty: 8 years"] as const;
    await emit(
      api,
      id,
      checked("maker", "found", quotes[0]),
      checked("maker", "missing", quotes[1]),
      // A third for another question, so it doesn't take the missing one's place.
      says({
        kind: "source",
        source: {
          url: "https://maker.example.org/",
          title: "maker",
          quote: quotes[2],
          question: 2,
          check: "unread",
        },
      }),
    );
    const card = await openSource(1, "maker");
    const verdicts = [t("research.passage.found"), t("research.passage.missing"), t("research.passage.unread")];
    const shown = quotes.map((quote) => {
      const passage = within(card).getByText(quote).closest("section")?.textContent;
      return verdicts.filter((v) => passage?.includes(v));
    });
    expect(shown).toEqual(verdicts.map((v) => [v]));
    expect(within(card).queryByText(t("research.source.unopened"))).toBeNull();
    await act(async () => void fireEvent.click(within(card).getByRole("button", { name: t("research.source.copy") })));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(quotes.join("\n\n"));
  } finally {
    if (before) Object.defineProperty(navigator, "clipboard", before);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});

it.each([
  [["one"], t("research.check.missing.one")],
  [["one", "two"], t("research.check.missing", { n: "2" })],
])("lists among the things to check the sources whose excerpt is missing: %s", async (sites, line) => {
  const { api, id } = await started();
  await over(api, id, checked("fine", "found"), ...sites.map((site) => checked(site, "missing")));
  const row = screen.getByText(line);
  expect(within(row).getByText(t("research.check.missing.sub"))).toBeTruthy();
  // The numbers of those sources only, each leading to its own.
  expect(
    within(row)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label")),
  ).toEqual(sites.map((site, i) => t("research.cite", { n: String(i + 2), title: site })));
});

it("offers what a finished report is often used for, as a request in the box that isn't sent", async () => {
  const { api, id } = await started();
  const send = vi.spyOn(api.tasks, "followUp");
  const next = () => screen.queryByRole("region", { name: t("research.next") });
  await emit(api, id, checked("found", "found"));
  expect(next()).toBeNull();
  await over(api, id);
  const later = vi.spyOn(Date, "now");
  const { endedAt = "" } = (await api.tasks.get(id))?.research ?? {};
  // An hour later there's nothing to bring up to date yet.
  later.mockReturnValue(Date.parse(endedAt) + 60 * 60_000);
  await emit(api, id, { type: "message", text: "Any questions?" }, { type: "done" });
  const names = () =>
    within(next() as HTMLElement)
      .getAllByRole("button")
      .map((button) => button.textContent);
  expect(names()).toEqual([t("research.next.sheet"), t("research.next.slides")]);
  later.mockReturnValue(Date.parse(endedAt) + 25 * 60 * 60_000);
  await emit(api, id, { type: "message", text: "Still here." }, { type: "done" });
  expect(names()[0]).toBe(t("research.next.update"));
  later.mockRestore();
  await click(t("research.next.sheet"));
  const box = document.querySelector<HTMLElement>(".composer .md-editor.brief [contenteditable]");
  expect(box?.textContent).toBe(t("research.next.sheet.ask"));
  await click(t("research.next.slides"));
  expect(box?.textContent).toContain(t("research.next.sheet.ask"));
  expect(box?.textContent).toContain(t("research.next.slides.ask"));
  expect(send).not.toHaveBeenCalled();
});

it("shows the level a research works at while it runs, and the task's own before and after", async () => {
  // A quick edit's panel has no settings.
  const { api, id } = await planned({}, undefined, true);
  const level = () => document.querySelector(".model-row .v")?.textContent;
  expect(level()).toMatch(/medium$/);
  await click("Start research");
  await screen.findByText("Research in progress");
  expect(level()).toMatch(/high$/);
  await emit(api, id, checked("found", "found"));
  await over(api, id);
  expect(level()).toMatch(/medium$/);
});
