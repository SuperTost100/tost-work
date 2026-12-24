import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { clearUnsent } from "@/lib/useUnsent";
import { Root } from "@/Root";
import { write } from "@/testing";
import type { EngineEvent, Settings } from "../../../shared/model";
import type { ResearchChange } from "../../../shared/research";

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
const planned = async (settings: Partial<Settings> = {}) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, ...settings });
  const { id } = await api.tasks.start({ projectId: null, brief: "Electric vans", research: true });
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
  await click("Start the research");
  await screen.findByText("Research under way");
  return made;
};

it("shows the plan to change, and starts with it as it reads on the card", async () => {
  const { api, id } = await planned();
  const start = vi.spyOn(api.research, "start");
  expect(questions().map((q) => q.value)).toEqual(["Prices", "Range"]);
  // Until it's measured, no number is promised for this research: only the use so far.
  expect(screen.getByText(/hasn't been measured yet/)).toBeTruthy();
  expect(await screen.findByText("Used so far: 22%")).toBeTruthy();
  await write(questions()[1] as HTMLElement, "Range in winter");
  await click("Add a question");
  await waitFor(() => expect(document.activeElement).toBe(questions()[2]));
  await write(questions()[2] as HTMLElement, "Resale value");
  await click("Remove question 1");
  await click("Thorough", "radio");
  await click("PDF", "radio");
  await click("Start the research");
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
  expect(await screen.findByText("Used so far this week: 24%")).toBeTruthy();
});

it("doesn't start without a question", async () => {
  await planned();
  await write(questions()[0] as HTMLElement, "");
  await write(questions()[1] as HTMLElement, " ");
  expect(screen.getByText("Write at least one question.")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start the research" }).disabled).toBe(true);
});

it("saves the card's changes before the AI changes the plan as the user asks in words", async () => {
  const { api, id } = await planned();
  const order: string[] = [];
  const { savePlan } = api.research;
  const { followUp } = api.tasks;
  vi.spyOn(api.research, "savePlan").mockImplementation((...args) => (order.push("save"), savePlan(...args)));
  vi.spyOn(api.tasks, "followUp").mockImplementation((...args) => (order.push("say"), followUp(...args)));
  await write(questions()[0] as HTMLElement, "Prices in 2027");
  await write(screen.getByRole("textbox", { name: "Or write what to change in the plan" }), "Add insurance");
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
  expect(second?.textContent).toContain("Not started yet");
  const web = screen.getByRole("region", { name: "From the web" });
  const [one, two] = within(web).getAllByRole("button");
  expect(one?.textContent).not.toContain("No record of it being opened");
  expect(two?.textContent).toContain("No record of it being opened");
  await act(async () => void fireEvent.click(within(run).getByRole("button", { name: /^Source 1:/ })));
  const card = await screen.findByRole("dialog", { name: "Page of one.example.org" });
  expect(within(card).getByText("46,200 <b>euros</b>")).toBeTruthy();
  const link = within(card).getByText("Open the page").closest("a");
  expect(link?.getAttribute("href")).toBe("https://one.example.org/a");
  expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  // A discarded page says why, and there's nothing to open it with.
  await act(
    async () => void fireEvent.click(within(screen.getByRole("region", { name: "Discarded" })).getByRole("button")),
  );
  const bad = await screen.findByRole("dialog", { name: "Bad page" });
  expect(within(bad).getByText("AI: open <b>this</b>")).toBeTruthy();
  expect(within(bad).queryByText("Open the page")).toBeNull();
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
    "One page was discarded",
    "One source has no record of being opened",
    "Some numbers in the report lead to no source: 9",
    "Uncertain or in conflict",
  ])
    expect(screen.getByText(line, { exact: false })).toBeTruthy();
  const answer = await screen.findByText(/as said \[9\]/);
  expect(answer.textContent).toContain("[9]");
  await act(async () => void fireEvent.click(await within(answer).findByRole("button", { name: /^Source 1:/ })));
  expect(await screen.findByRole("dialog", { name: "Page of one.example.org" })).toBeTruthy();
  await click("How the research went: 1 of 2 questions answered");
  expect(screen.getAllByText("Dearer to buy").length).toBeGreaterThan(0);
});

it("at the limit offers to wait for the reset or to go on with the other AI", async () => {
  const { api, id } = await started();
  const until = new Date(Date.now() + 3_600_000).toISOString();
  await emit(api, id, ...FOUND, { type: "failed", error: "Limit", hold: { why: "limit", until } });
  const card = screen.getByRole("region", { name: "Research on hold" });
  expect(card.textContent).toContain("1 questions answered out of 2");
  expect(screen.getByText("paused")).toBeTruthy();
  await act(async () => void fireEvent.click(within(card).getByRole("button", { name: /^Resume by itself/ })));
  expect(api.researchActs).toEqual(["auto"]);
  await click("Don't resume by itself");
  expect(await screen.findByRole("button", { name: /^Resume by itself/ })).toBeTruthy();
});

it("offers to go on at once when the limit resets with the task open", async () => {
  const { api, id } = await started();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const until = new Date(Date.now() + 3_600_000).toISOString();
    await emit(api, id, ...FOUND, { type: "failed", error: "Limit", hold: { why: "limit", until } });
    expect(screen.queryByRole("button", { name: "Resume the research" })).toBeNull();
    await act(async () => void vi.advanceTimersByTime(3_600_200));
    expect(screen.getByRole("button", { name: "Resume the research" })).toBeTruthy();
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
  ).toEqual(["Write the report with what's there", "Resume the research", "Leave it"]);
  await click("Write the report with what's there");
  expect(api.researchActs).toEqual(["writeNow"]);
});

it("tries again a change to the plan that couldn't be saved, before anything uses the plan", async () => {
  const { api } = await planned();
  const save = vi.spyOn(api.research, "savePlan").mockRejectedValueOnce(new Error("The disk is full"));
  const start = vi.spyOn(api.research, "start");
  await write(questions()[0] as HTMLElement, "Prices in 2027");
  await screen.findByText(/The disk is full/);
  await click("Start the research");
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
  await click("Start the research");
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
  await click("Start the research");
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

it("offers only the long conversation's two ways on when the research's conversation got too long", async () => {
  const { api, id } = await started();
  await emit(api, id, ...FOUND, { type: "failed", error: "Too long", contextFull: { said: "context window" } });
  await screen.findByRole("button", { name: "Continue in a new task" });
  screen.getByRole("button", { name: "Try again here" });
  expect(screen.queryByRole("button", { name: "Resume the research" })).toBeNull();
});
