import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { write } from "@/testing";
import type { Settings } from "../../../shared/model";

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (target: HTMLElement | Promise<HTMLElement>) => {
  const el = await target;
  await act(async () => {
    fireEvent.click(el);
  });
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const choice = (name: string | RegExp) => screen.findByRole("menuitemradio", { name });
const row = () => button(/·.*Change$/);

/** A task started from the home on ChatGPT, which waits for the answer to its question. */
const started = async (settings: Partial<Settings> = {}) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, ...settings });
  // A task in a project: a quick edit's panel has no settings.
  await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
  render(<Root api={api} />);
  await write(await screen.findByRole("textbox"), "Write a proposal for Alpi Logistica");
  await click(screen.getByRole("button", { name: "Start task" }));
  await screen.findByText("Who pays the insurance?");
  return api;
};
const toClaude = async () => {
  await click(row());
  await click(screen.findByRole("menuitem", { name: "Choose model…" }));
  await click(choice("Claude Sonnet 5.5"));
  // The full list stays open for the reasoning level.
  await act(async () => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  });
  await waitFor(async () => expect((await row()).textContent).toContain("applies from your next message"));
};
const LINE = /^(Claude|ChatGPT) now handles this task, with the conversation so far and the files in the folder\.$/;

describe("changing the model of a started task", () => {
  it("counts from the next message, and the conversation says where the other AI took over", async () => {
    const api = await started();
    await toClaude();
    expect(screen.queryByText(LINE)).toBeNull();
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({ provider: "codex", next: { provider: "claude", choice: "custom" } });

    await click(button(/We do/));
    expect((await screen.findByText(LINE)).textContent).toContain("Claude");
    expect((await row()).textContent).toBe("CustomClaude Sonnet 5.5 · mediumChange");
  });

  it("puts each line under the message that brought the other AI", async () => {
    const api = await started();
    await click(button(/We do/));
    const [task] = await api.tasks.list();
    const id = task?.id ?? "";
    for (const [ai, model, text] of [
      ["claude", "claude-sonnet-5-5", "Shorter"],
      ["chatgpt", "gpt-6.2-sol", "Add a table"],
    ] as const) {
      await act(async () => {
        await api.tasks.setModel(id, { ai, model, effort: "high" });
        await api.tasks.followUp(id, text);
      });
    }
    await waitFor(() => expect(screen.getAllByText(LINE)).toHaveLength(2));
    const seen = [...document.querySelectorAll(".col > :is(.msg.mine, .turn-note)")].map((el) => el.textContent ?? "");
    const at = (text: string) => seen.findIndex((x) => x.includes(text));
    expect(at("Claude now handles")).toBe(at("Shorter") + 1);
    expect(at("ChatGPT now handles")).toBe(at("Add a table") + 1);
    // It stands above the folded steps, so it's read without opening them.
    const last = [...document.querySelectorAll(".turn-note")].at(-1);
    expect(last?.nextElementSibling?.className).toContain("worked");
  });

  it("puts the line of an AI that took over halfway after the question it didn't ask", async () => {
    const api = await started();
    await toClaude();
    await click(button(/We do/));
    await screen.findByText(LINE);
    const [task] = await api.tasks.list();
    await act(async () => {
      api.emit(task?.id ?? "", { type: "message", text: "Here it is" });
      api.emit(task?.id ?? "", { type: "done" });
    });
    const fold = await waitFor(() => {
      const found = document.querySelector(".worked");
      if (!found) throw new Error("the turn isn't folded yet");
      return found;
    });
    expect(fold.nextElementSibling?.textContent).toMatch(LINE);
  });

  it("asks about Claude's missing sandbox on Windows before the message that moves the task to it", async () => {
    const api = await started();
    await toClaude();
    api.claudeUnconfined = true;
    const answer = vi.spyOn(api.tasks, "answer");
    await click(button(/We do/));
    const card = await screen.findByRole("alertdialog");
    expect(answer).not.toHaveBeenCalled();
    await click(within(card).getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(answer).toHaveBeenCalled());
  });
});
