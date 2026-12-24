import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { LanguageContext } from "@/lib/useT";
import type { Level } from "../../../shared/model";
import { type ModelPick, SAMPLE_CHOICES } from "../../../shared/modelChoice";
import { TaskModel } from "./ModelPicker";

type OnTask = Parameters<typeof TaskModel>[0]["task"];

const row = () => document.querySelector(".model-row") as HTMLElement;
const lines = () => [...row().querySelectorAll(".k, .v")].map((el) => el.textContent);

const shown = (task: OnTask, lang: "en" | "it" = "it") => {
  const { unmount } = render(
    <LanguageContext.Provider value={lang}>
      <TaskModel api={createMemoryApi()} task={task} level="beginner" onChange={async () => {}} />
    </LanguageContext.Provider>,
  );
  const read = lines();
  unmount();
  return read;
};

describe("what a started task runs on, in its side panel", () => {
  it("titles the row with the choice, and says the model and level behind it", () => {
    expect(shown({ choice: "balanced", model: "gpt-6.1-terra", effort: "medium" })).toEqual([
      "Equilibrato",
      "GPT-6.1 Terra · medio",
    ]);
    expect(shown({ choice: "thorough", model: "claude-opus-5-5", effort: "high" }, "en")).toEqual([
      "Thorough",
      "Claude Opus 5.5 · high",
    ]);
  });

  it("titles it Personalizzato for a model picked from the list", () => {
    expect(shown({ choice: "custom", model: "claude-sonnet-5-5", effort: "max" })).toEqual([
      "Personalizzato",
      "Claude Sonnet 5.5 · massimo",
    ]);
  });

  it("works out the choice on a task from before choices were kept", () => {
    expect(shown({ model: "gpt-6.1-terra", effort: "medium" })).toEqual(["Equilibrato", "GPT-6.1 Terra · medio"]);
    expect(shown({ model: "claude-opus-5-5", effort: "high" })).toEqual(["Approfondito", "Claude Opus 5.5 · alto"]);
    // Thorough on ChatGPT ran on GPT-6.1 Sol up to 0.0.36-dev.
    expect(shown({ model: "gpt-6.1-sol", effort: "high" })).toEqual(["Approfondito", "GPT-6.1 Sol · alto"]);
    // A model or level no choice runs on was picked from the list.
    expect(shown({ model: "gpt-6.1-sol", effort: "low" })).toEqual(["Personalizzato", "GPT-6.1 Sol · basso"]);
  });
});

describe("changing it from the row", () => {
  const TERRA: OnTask = { provider: "codex", choice: "balanced", model: "gpt-6.1-terra", effort: "medium" };
  const click = (el: HTMLElement) =>
    act(async () => {
      fireEvent.click(el);
    });
  const choice = (name: string | RegExp) => screen.findByRole("menuitemradio", { name });

  const open = async (task: OnTask, level: Level = "beginner", lists = SAMPLE_CHOICES.lists) => {
    const api = createMemoryApi({ level });
    api.models.choices = async () => ({ ...SAMPLE_CHOICES, lists });
    let saved = () => {};
    const onChange = vi.fn((_pick: ModelPick) => new Promise<void>((r) => (saved = r)));
    render(<TaskModel api={api} task={task} level={level} onChange={onChange} />);
    await click(row());
    return { onChange, saved: () => act(async () => saved()) };
  };

  it("says a change waiting on the task counts from the next message", () => {
    const next = { provider: "claude", model: "claude-sonnet-5-5", effort: "high", choice: "custom" } as const;
    expect(shown({ ...TERRA, next })).toEqual([
      "Personalizzato",
      "Claude Sonnet 5.5 · alto",
      "vale dal prossimo messaggio",
    ]);
  });

  it("shows the change at once, and only until the task answers for it", async () => {
    const { onChange, saved } = await open(TERRA);
    expect((await choice(/Balanced/)).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Applies from your next message.")).toBeTruthy();
    await click(await choice(/Thorough/));
    expect(onChange).toHaveBeenCalledWith({ preset: "thorough" });
    expect(lines()).toEqual(["Thorough", "GPT-6.2 Sol · high", "applies from your next message"]);
    // Refused, or saved: from here the row says what the task says.
    await saved();
    expect(lines()).toEqual(["Balanced", "GPT-6.1 Terra · medium"]);
  });

  it("keeps the three choices on the task's own AI, and lists both AIs' models", async () => {
    const { onChange } = await open({
      provider: "claude",
      choice: "balanced",
      model: "claude-sonnet-5-5",
      effort: "high",
    });
    expect((await choice(/Fast/)).textContent).toContain("Claude Haiku 5.5 · medium");
    expect((await choice(/Thorough/)).textContent).toContain("Claude Opus 5.5 · high");
    await click(screen.getByRole("menuitem", { name: "Choose model…" }));
    expect((await choice("Claude Sonnet 5.5")).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Switching AI passes along the conversation and files/)).toBeTruthy();
    await click(await choice("GPT-6.2 Sol"));
    expect(onChange).toHaveBeenLastCalledWith({ ai: "chatgpt", model: "gpt-6.2-sol", effort: "high" });
    // The level is chosen on the model just picked, before it's saved.
    await click(await choice("Low"));
    expect(onChange).toHaveBeenLastCalledWith({ ai: "chatgpt", model: "gpt-6.2-sol", effort: "low" });
  });

  it.each([
    ["intermediate", false],
    ["expert", true],
  ] as const)("at %s, offers the Maximum reasoning level: %s", async (level, max) => {
    await open(TERRA, level);
    await click(await screen.findByRole("menuitem", { name: "Choose model…" }));
    await choice("Very high");
    expect(within(screen.getByRole("menu")).queryByRole("menuitemradio", { name: "Maximum" }) !== null).toBe(max);
  });

  it("marks no model when the task's own is no longer listed", async () => {
    await open({ provider: "codex", choice: "custom", model: "gpt-5.6-terra", effort: "medium" });
    await click(await screen.findByRole("menuitem", { name: "Choose model…" }));
    await choice("GPT-6.1 Terra");
    for (const item of screen.getAllByRole("menuitemradio")) expect(item.getAttribute("aria-checked")).toBe("false");
  });

  it("offers only the other AI's models when the task's own isn't connected", async () => {
    const { onChange } = await open(
      TERRA,
      "beginner",
      SAMPLE_CHOICES.lists.filter((l) => l.ai === "claude"),
    );
    const fast = await choice(/Fast/);
    expect(fast.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(/The AI for this task is not connected/)).toBeTruthy();
    await click(fast);
    expect(onChange).not.toHaveBeenCalled();
    await click(screen.getByRole("menuitem", { name: "Choose model…" }));
    await click(await choice("Claude Sonnet 5.5"));
    expect(onChange).toHaveBeenCalledWith({ ai: "claude", model: "claude-sonnet-5-5", effort: "medium" });
  });
});
