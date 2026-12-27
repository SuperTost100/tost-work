import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { write } from "@/testing";
import type { Settings } from "../../../shared/model";
import type { ModelPick } from "../../../shared/modelChoice";

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (target: HTMLElement | Promise<HTMLElement>) => {
  const el = await target;
  await act(async () => {
    fireEvent.click(el);
  });
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const choice = (name: string | RegExp) => screen.findByRole("menuitemradio", { name });

/** The project's row "AI for new tasks", which is one button. */
const row = () => button(/^(AI for new tasks|AI per le nuove attività)/);
const rowText = async () => {
  const el = await row();
  return [...el.querySelectorAll(".v")].map((v) => v.textContent);
};

/** The page of a project named Alpi, with its own AI when `pick` is given; settings as the user left them. */
const setup = async ({ pick, settings = {} }: { pick?: ModelPick; settings?: Partial<Settings> } = {}) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, welcomed: __APP_VERSION__, ...settings });
  // A project as older versions made it, without an AI of its own.
  const project = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
  if (pick) await api.projects.update(project.id, { modelPick: pick });
  render(<Root api={api} />);
  await click(button(/^(Projects|Progetti)$/));
  await click(button(/^Alpi/));
  return { api, project };
};

const start = async (brief: string) => {
  await write(await screen.findByRole("textbox"), brief);
  await click(screen.getByRole("button", { name: "Start task" }));
};
const projectPick = async (api: ReturnType<typeof createMemoryApi>, id: string) =>
  (await api.projects.list()).find((p) => p.id === id)?.modelPick;

describe("the project's AI for new tasks", () => {
  it("follows the rest of the app in a project without one, and says what that runs on now", async () => {
    await setup({ settings: { modelPick: { preset: "fast" } } });
    expect(await rowText()).toEqual(["Follow the app"]);
    expect((await row()).textContent).toContain("Change");
    await click(row());
    const items = screen.getAllByRole("menuitemradio");
    expect(items.map((i) => i.querySelector("b")?.textContent)).toEqual([
      "Follow the app",
      "Fast",
      "Balanced",
      "Thorough",
    ]);
    const app = items[0];
    expect(app?.getAttribute("aria-checked")).toBe("true");
    expect(app?.textContent).toContain("Uses the AI and model you picked last, just like tasks outside a project.");
    expect(app?.textContent).toContain("Currently: Fast · GPT-6 Luna");
    expect((await choice(/^Fast/)).getAttribute("aria-checked")).toBe("false");
    // The box under the task starts from the last pick, as before.
    expect((await button(/AI for this task/)).textContent).toContain("Fast");
  });

  it("starts the project's new tasks on the AI chosen for it, and leaves the app's last pick alone", async () => {
    const { api, project } = await setup();
    await click(row());
    await click(choice(/Thorough/));
    await waitFor(async () => expect(await projectPick(api, project.id)).toEqual({ preset: "thorough" }));
    expect(await rowText()).toEqual(["Thorough · GPT-6.2 Sol · high"]);
    expect((await button(/AI for this task/)).textContent).toContain("Thorough");
    await start("Prepare the 2027 price list");
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({ projectId: project.id, model: "gpt-6.2-sol", effort: "high", choice: "thorough" });
    expect((await api.settings.get()).modelPick).toEqual({ preset: "balanced" });
  });

  it("lets the picker under the task box change only the next task, never the project's AI", async () => {
    const { api, project } = await setup({ pick: { preset: "thorough" } });
    await click(button(/AI for this task: Thorough/));
    await click(choice(/Fast/));
    expect((await button(/AI for this task/)).textContent).toContain("Fast");
    // Neither the project nor the rest of the app take the one-off pick.
    expect(await rowText()).toEqual(["Thorough · GPT-6.2 Sol · high"]);
    expect(await projectPick(api, project.id)).toEqual({ preset: "thorough" });
    expect((await api.settings.get()).modelPick).toEqual({ preset: "balanced" });
    await start("Compare the rates of the three couriers");
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({ model: "gpt-6-luna", choice: "fast" });
    // Back on the project's page, the next task starts on the project's AI again.
    await click(button(/^Alpi$/));
    expect((await button(/AI for this task/)).textContent).toContain("Thorough");
  });

  it("starts a task from Home on the AI of the project picked there", async () => {
    const { api, project } = await setup({ pick: { ai: "claude", model: "claude-opus-5-6", effort: "high" } });
    await click(button(/^(New task|Nuova attività)$/));
    expect((await button(/AI for this task/)).textContent).toBe("Claude Opus 5.6 · High");
    await start("Write the 2027 transport contract");
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({
      projectId: project.id,
      provider: "claude",
      model: "claude-opus-5-6",
      choice: "custom",
    });
  });

  it("starts a draft moved to another project on that project's AI", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, welcomed: __APP_VERSION__ });
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const brenta = await api.projects.create({ name: "Brenta", folder: "/home/giulia/Brenta" });
    await api.projects.update(alpi.id, { modelPick: { preset: "fast" } });
    await api.projects.update(brenta.id, { modelPick: { preset: "thorough" } });
    const draft = await api.tasks.saveForLater({ projectId: alpi.id, brief: "Prepare the 2027 price list" });
    render(<Root api={api} />);
    const todo = await screen.findByRole("region", { name: "Drafts" });
    await click(within(todo).getByRole("button", { name: /^Prepare the 2027 price list/ }));
    expect((await button(/AI for this task/)).textContent).toContain("Fast");
    const projectPicker = document.querySelector(".draft-col .pick") as HTMLElement;
    expect(projectPicker.textContent).toBe("Alpi");
    await click(projectPicker);
    await click(screen.findByRole("menuitem", { name: "Brenta" }));
    expect((await button(/AI for this task/)).textContent).toContain("Thorough");
    await click(button("Start"));
    await waitFor(async () =>
      expect(await api.tasks.get(draft.id)).toMatchObject({
        projectId: brenta.id,
        model: "gpt-6.2-sol",
        choice: "thorough",
      }),
    );
  });

  it("keeps a one-off pick made while the start before it was on its way", async () => {
    const { api } = await setup({ pick: { preset: "thorough" } });
    await click(button(/AI for this task: Thorough/));
    await click(choice(/Fast/));
    let release = () => {};
    const held = new Promise<void>((done) => {
      release = done;
    });
    const startNow = api.tasks.start.bind(api.tasks);
    api.tasks.start = async (input) => {
      await held;
      return startNow(input);
    };
    await start("Compare the rates of the three couriers");
    // The start waits; meanwhile the picker changes again, for the task after it.
    await click(button(/AI for this task: Fast/));
    await click(choice(/Balanced/));
    await act(async () => release());
    await waitFor(async () => expect(await api.tasks.list()).toHaveLength(1));
    expect((await api.tasks.list())[0]).toMatchObject({ choice: "fast" });
    await click(button(/^Alpi$/));
    expect((await button(/AI for this task/)).textContent).toContain("Balanced");
  });

  it("takes a model from the full list, and goes back to the rest of the app", async () => {
    const { api, project } = await setup({ settings: { level: "expert" } });
    await click(row());
    await click(screen.getByRole("menuitem", { name: "Choose model…" }));
    expect(await screen.findByRole("menuitem", { name: "Back to choices" })).toBeTruthy();
    await click(choice("Claude Sonnet 5.6"));
    await click(choice("Very high"));
    await waitFor(async () =>
      expect(await projectPick(api, project.id)).toEqual({ ai: "claude", model: "claude-sonnet-5-6", effort: "xhigh" }),
    );
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(await rowText()).toEqual(["Claude Sonnet 5.6 · very high"]);
    await click(row());
    await click(choice(/Follow the app/));
    await waitFor(async () => expect(await projectPick(api, project.id)).toBeUndefined());
    expect(await rowText()).toEqual(["Follow the app"]);
  });

  it("shows an AI that isn't on offer any more, and starts on the middle choice instead", async () => {
    // The course key's models, with no key saved: the sample lists have only ChatGPT and Claude.
    const { api } = await setup({ pick: { ai: "key", model: "gpt-6.2-sol", effort: "high" } });
    expect(await rowText()).toEqual(["GPT-6.2 Sol · high", "Unavailable right now: new tasks will use Balanced"]);
    expect((await button(/AI for this task/)).textContent).toContain("Balanced");
    await start("Prepare the 2027 price list");
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({ model: "gpt-6.1-terra", choice: "balanced" });
  });

  it("stays on the project's AI when only its model is gone", async () => {
    const { api } = await setup({ pick: { ai: "claude", model: "claude-opus-4-1", effort: "high" } });
    expect(await rowText()).toEqual([
      "Claude Opus 4.1 · high",
      "Unavailable right now: new tasks will use Claude Sonnet 5.6",
    ]);
    await start("Prepare the 2027 price list");
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({ provider: "claude", model: "claude-sonnet-5-6" });
  });

  it("names what stands in for the app's own pick when that model is gone", async () => {
    await setup({ settings: { modelPick: { ai: "claude", model: "claude-opus-4-1", effort: "high" } } });
    await click(row());
    expect((await choice(/Follow the app/)).textContent).toContain("Currently: Claude Sonnet 5.6 · high");
  });

  it("reads in Italian", async () => {
    await setup({ settings: { language: "it" }, pick: { preset: "fast" } });
    const el = await row();
    expect(within(el).getByText("AI per le nuove attività")).toBeTruthy();
    expect(await rowText()).toEqual(["Veloce · GPT-6 Luna · medio"]);
    expect(el.textContent).toContain("Cambia");
    await click(el);
    const app = await choice(/Usa la scelta dell'app/);
    expect(app.textContent).toContain("Usa l'ultima AI e l'ultimo modello scelti, come le attività senza progetto.");
    expect(app.textContent).toContain("Attuale: Equilibrato · GPT-6.1 Terra");
  });
});
