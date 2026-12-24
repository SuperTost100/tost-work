import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { write } from "@/testing";
import type { EngineEvent, Settings } from "../../../shared/model";

const click = async (target: HTMLElement | Promise<HTMLElement>) => {
  const el = await target;
  await act(async () => {
    fireEvent.click(el);
  });
};
const summary = (over: object = {}): EngineEvent => ({
  type: "summary",
  summary: { trigger: "auto", provider: "codex", words: "all", before: 372_000, after: 41_000, ...over },
});

/** A task in a project, past its first question, with these events after the answer. */
const started = async (settings: Partial<Settings> = {}, ...events: EngineEvent[]) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, ...settings });
  await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
  render(<Root api={api} />);
  await write(await screen.findByRole("textbox"), "Check the contracts");
  await click(screen.getByRole("button", { name: "Start task" }));
  await click(screen.findByRole("button", { name: /We do/ }));
  const [task] = await api.tasks.list();
  const id = task?.id ?? "";
  const emit = (...more: EngineEvent[]) =>
    act(async () => {
      for (const e of more) api.emit(id, e);
    });
  await emit(...events);
  return { api, id, emit };
};
const end: EngineEvent[] = [{ type: "message", text: "Here it is" }, { type: "done" }];
const session: EngineEvent = { type: "session", sessionId: "s1" };

describe("the line where the conversation was summarised", () => {
  it("shows at every level, and opens onto what stayed and what was shortened", async () => {
    await started({ level: "beginner" }, summary());
    const line = await screen.findByRole("button", { name: "Conversation summarised so the work can go on" });
    expect(screen.queryByText("Stays as it was")).toBeNull();
    await click(line);
    expect(screen.getByText("Your request and your messages, word for word")).toBeTruthy();
    expect(screen.getByText("Codex keeps them next to the summary")).toBeTruthy();
    expect(screen.getByText("What it read and in which order")).toBeTruthy();
    // The lengths are for the Expert level.
    expect(document.querySelector(".ctx")?.textContent).not.toMatch(/token|time/);
  });

  it("gives an Expert the lengths, and never compares Claude's two", async () => {
    await started({ level: "expert" }, summary(), summary({ provider: "claude", before: 180_000, after: 9_000 }));
    expect(await screen.findByText("from 372,000 to about 41,000 tokens")).toBeTruthy();
    expect(screen.getByText("it was 180,000 tokens long")).toBeTruthy();
    await click(screen.getByRole("button", { name: /for the second time/ }));
    expect(screen.getByText("after 9,000, counting only the messages")).toBeTruthy();
    expect(screen.getByText("started by itself")).toBeTruthy();
    expect(screen.getByText("2nd time")).toBeTruthy();
  });

  it("promises only the latest messages when that's what stays", async () => {
    await started({}, summary({ words: "some" }));
    await click(screen.findByRole("button", { name: /^Conversation summarised/ }));
    expect(screen.getByText("Your latest messages, word for word")).toBeTruthy();
    expect(screen.queryByText("Your request and your messages, word for word")).toBeNull();
  });

  it("goes inside the folded turn once the work is done", async () => {
    await started({}, summary(), ...end);
    expect(screen.queryByRole("button", { name: /^Conversation summarised/ })).toBeNull();
    await click(screen.findByRole("button", { name: /^Worked/ }));
    expect(screen.getByRole("button", { name: /^Conversation summarised/ })).toBeTruthy();
  });
});

describe("the suggestion of a new task", () => {
  it("comes after the third summary, and stays closed", async () => {
    const { emit } = await started({}, summary(), summary(), ...end);
    expect(screen.queryByText(/has been summarised three times/)).toBeNull();
    await emit(summary());
    await screen.findByText("This conversation has been summarised three times.");
    await click(screen.getByRole("button", { name: "Dismiss the hint" }));
    await waitFor(() => expect(screen.queryByText(/has been summarised three times/)).toBeNull());
    await emit(summary());
    expect(screen.queryByText(/has been summarised/)).toBeNull();
  });

  it("opens the new task, which says where it comes from", async () => {
    await started({}, summary(), summary(), summary(), ...end);
    await click(screen.findByRole("button", { name: "Continue in a new task" }));
    expect(await screen.findByText(/It carries on from “Check the contracts”/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  });
});

describe("a conversation too long to go on", () => {
  const full: EngineEvent = { type: "failed", error: "x", contextFull: { said: "Prompt is too long" } };

  it("says so in the app's words, with the two ways to go on", async () => {
    const { api, id } = await started({ level: "beginner" }, summary(), full);
    expect(await screen.findByText(/got too long even after it was summarised/)).toBeTruthy();
    expect(screen.queryByText(/Prompt is too long|Something went wrong/)).toBeNull();
    expect(screen.getByRole("button", { name: "Continue in a new task" })).toBeTruthy();
    const retry = vi.spyOn(api.tasks, "retryShorter");
    await click(screen.getByRole("button", { name: "Try again here" }));
    expect(retry).toHaveBeenCalledWith(id);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Try again here" })).toBeNull());
  });

  it("doesn't say it was summarised when it never was, and shows an Expert the program's words", async () => {
    await started({ level: "expert" }, full);
    expect(await screen.findByText(/couldn't be summarised, so the AI stopped/)).toBeTruthy();
    expect(screen.getByText("Prompt is too long")).toBeTruthy();
  });
});

describe("the conversation's row", () => {
  const context: EngineEvent = { type: "context", used: 56_000, window: 400_000, model: "gpt-6-sol" };
  const row = () => [...document.querySelectorAll(".rp .setrow")].find((r) => r.textContent?.includes("Conversation"));

  it("is only for the Expert level", async () => {
    await started({ level: "advanced" } as Partial<Settings>, session, ...end);
    await screen.findByText("Here it is");
    expect(row()).toBeUndefined();
  });

  it("says how full it is, and summarises only while the AI isn't working", async () => {
    const { api, id, emit } = await started({ level: "expert" }, session);
    const model = (await api.tasks.get(id))?.model ?? "";
    // Waiting for an answer, the AI is halfway through its work.
    await emit({ ...context, model } as EngineEvent, {
      type: "question",
      question: { id: "q9", text: "Which year?", options: ["2027"] },
    });
    expect(row()?.textContent).toBe("Conversation14% full");
    expect(row()?.tagName).toBe("DIV");
    await emit({ type: "withdrawn", id: "q9" }, ...end);
    await click(row() as HTMLElement);
    await waitFor(() => expect(row()?.textContent).toContain("14% full · summarised once"));
    expect(screen.getByRole("button", { name: /at your request/ })).toBeTruthy();
  });

  it("says it plainly when there's nothing to shorten, and when the AI failed", async () => {
    const { api } = await started({ level: "expert" }, session, ...end);
    const summarise = vi.spyOn(api.tasks, "summarise").mockResolvedValueOnce("nothing");
    await screen.findByText("Here it is");
    await click(row() as HTMLElement);
    expect(await screen.findByText("It's still too short to summarise")).toBeTruthy();
    summarise.mockRejectedValueOnce(new Error("The AI couldn't summarise the conversation"));
    await click(row() as HTMLElement);
    expect((await screen.findByRole("alert")).textContent).toContain("couldn't summarise");
    expect(screen.queryByText("It's still too short to summarise")).toBeNull();
  });
});
