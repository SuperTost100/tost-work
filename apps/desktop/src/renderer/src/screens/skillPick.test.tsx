import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { write } from "@/testing";
import type { Level } from "../../../shared/model";

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (target: HTMLElement | Promise<HTMLElement>) => {
  const el = await target;
  await act(async () => {
    fireEvent.click(el);
  });
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const choice = (name: string | RegExp) => screen.findByRole("menuitemradio", { name });
const picker = () => button(/^Skill for this task/);
/** The task panel's "Skill" row, which is one button. */
const row = () => button(/^Skill.*Change$/);

/**
 * Home with a project Alpi, a second project Ferraris, and the user's skills: "Sales proposals" on everywhere, "Meeting
 * minutes" switched off in Alpi, "Alpi terms" only in Alpi and "Ferraris rates" only in Ferraris.
 */
const setup = async (level: Level = "beginner") => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, welcomed: __APP_VERSION__, level });
  const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
  const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
  const proposals = await api.skills.create("Sales proposals");
  const minutes = await api.skills.create("Meeting minutes");
  await api.skills.setOn(minutes.id, alpi.id, false);
  await api.skills.create("Alpi terms", { only: [alpi.id] });
  await api.skills.create("Ferraris rates", { only: [ferraris.id] });
  render(<Root api={api} />);
  return { api, alpi, ferraris, proposals };
};

const start = async (brief: string) => {
  await write(await screen.findByRole("textbox"), brief);
  await click(screen.getByRole("button", { name: "Start task" }));
};

describe("the skill a task follows", () => {
  it("shows the button only once the user has a skill of their own, from Beginner", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, welcomed: __APP_VERSION__, level: "beginner" });
    await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const { unmount } = render(<Root api={api} />);
    await screen.findByRole("button", { name: /^AI for this task/ });
    expect(screen.queryByRole("button", { name: /^Skill for this task/ })).toBeNull();
    unmount();
    await api.skills.create("Sales proposals");
    render(<Root api={api} />);
    expect((await picker()).textContent).toContain("Automatic skill");
  });

  it("lists Automatic, then the user's skills on in the project, the project's own marked", async () => {
    await setup();
    await click(picker());
    const auto = await choice(/^Automatic/);
    expect(auto.textContent).toContain("The AI picks the skills that match your request.");
    expect(auto.getAttribute("aria-checked")).toBe("true");
    const names = screen.getAllByRole("menuitemradio").map((item) => item.textContent);
    // Meeting minutes is off in Alpi, Ferraris rates belongs to the other project, and the built-in guides stay the AI's.
    expect(names.slice(1)).toEqual(["Sales proposals", "Alpi termsonly in this project"]);
  });

  it("follows the project picked: another project lists its own skills", async () => {
    await setup();
    await click(screen.findByRole("button", { name: "Alpi" }));
    await click(screen.findByRole("menuitem", { name: "Ferraris" }));
    await click(picker());
    await choice(/^Automatic/);
    const names = screen.getAllByRole("menuitemradio").map((item) => item.textContent);
    expect(names.slice(1)).toEqual(["Meeting minutes", "Sales proposals", "Ferraris ratesonly in this project"]);
  });

  it("starts the task with the skill chosen, marks it in the task and lets the next task choose again", async () => {
    const { api, proposals } = await setup();
    const started = vi.spyOn(api.tasks, "start");
    await click(picker());
    await click(choice("Sales proposals"));
    expect((await picker()).textContent).toContain("Sales proposals");
    await start("Write the proposal for Ferraris Trasporti");
    expect(started).toHaveBeenCalledWith(expect.objectContaining({ skill: proposals.id }));
    const skillRow = await row();
    expect(skillRow.textContent).toContain("Sales proposals");
    expect(skillRow.textContent).not.toContain("applies from your next message");
    expect(await screen.findByText("Selected by you")).toBeTruthy();
    await click(button("New task"));
    expect((await picker()).textContent).toContain("Automatic skill");
  });

  it("leaves a skill chosen for one project out of a task started in another", async () => {
    const { api, ferraris } = await setup();
    const started = vi.spyOn(api.tasks, "start");
    await click(picker());
    await click(choice(/^Alpi terms/));
    await click(screen.findByRole("button", { name: "Alpi" }));
    await click(screen.findByRole("menuitem", { name: "Ferraris" }));
    expect((await picker()).textContent).toContain("Automatic skill");
    await start("Check the rates");
    expect(started).toHaveBeenCalledWith(expect.objectContaining({ projectId: ferraris.id }));
    expect(started.mock.calls[0]?.[0]).not.toHaveProperty("skill");
  });

  it("changes the skill in a started task from the next message, without stopping the work", async () => {
    const { api, proposals } = await setup();
    await start("Write the proposal for Ferraris Trasporti");
    const stop = vi.spyOn(api.tasks, "stop");
    expect((await row()).textContent).toContain("Automatic (chosen by the AI)");
    await click(row());
    expect(await screen.findByText("Applies from your next message.")).toBeTruthy();
    await click(choice("Sales proposals"));
    await waitFor(async () => expect((await row()).textContent).toContain("applies from your next message"));
    expect((await row()).textContent).toContain("Sales proposals");
    const [task] = await api.tasks.list();
    expect(task?.skill).toBe(proposals.id);
    expect(stop).not.toHaveBeenCalled();
    // The answer to the task's question is its next message: the run it starts follows the skill.
    await click(button(/We do/));
    await waitFor(async () => expect((await row()).textContent).not.toContain("applies from your next message"));
    expect(screen.getByText("Selected by you")).toBeTruthy();
    expect((await api.tasks.get(task?.id ?? ""))?.skillRun).toBe(proposals.id);
  });

  it("goes back to Automatic when the skill chosen is switched off in the project, keeping it among those followed", async () => {
    const { api, alpi, proposals } = await setup();
    await click(picker());
    await click(choice("Sales proposals"));
    await start("Write the proposal for Ferraris Trasporti");
    expect((await row()).textContent).toContain("Sales proposals");
    // Switched off elsewhere, as in the project's skills card: the task reads the skills again when it opens.
    await act(async () => {
      await api.skills.setOn(proposals.id, alpi.id, false);
    });
    await click(button("Skills"));
    await click(button(/^Write the proposal for Ferraris Trasporti/));
    // The run under way followed it, so the row says the change counts from the next message, and the menu ticks it.
    await waitFor(async () => expect((await row()).textContent).toContain("Automaticapplies from your next message"));
    await click(row());
    expect((await choice(/^Automatic/)).getAttribute("aria-checked")).toBe("true");
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    });
    // The next message runs without it, and the task gives the choice back to the AI.
    await click(button(/We do/));
    await waitFor(async () => expect((await row()).textContent).toContain("Automatic (chosen by the AI)"));
    expect(screen.getByText("Selected by you")).toBeTruthy();
    const [task] = await api.tasks.list();
    expect(task?.skill).toBeUndefined();
    expect(task?.skillsChosen).toEqual([proposals.id]);
  });

  it("keeps a skill chosen while the task was still being sent, for the next task", async () => {
    const { api } = await setup("intermediate");
    for (const send of ["start", "saveForLater"] as const) {
      const real = api.tasks[send].bind(api.tasks);
      let go = () => {};
      const held = new Promise<void>((resolve) => (go = resolve));
      vi.spyOn(api.tasks, send).mockImplementationOnce(async (input) => {
        await held;
        return real(input);
      });
      await click(picker());
      await click(choice("Sales proposals"));
      await write(await screen.findByRole("textbox"), "Write the proposal");
      await click(button(send === "start" ? "Start task" : "Save for later"));
      await click(picker());
      await click(choice(/^Alpi terms/));
      await act(async () => go());
      if (send === "start") await click(button("New task"));
      expect((await picker()).textContent).toContain("Alpi terms");
      // Back to Automatic for the next round.
      await click(picker());
      await click(choice(/^Automatic/));
    }
  });

  it("saves the skill with a task saved for later, and its editor can change it", async () => {
    const { api, proposals } = await setup("intermediate");
    await click(picker());
    await click(choice("Sales proposals"));
    await write(await screen.findByRole("textbox"), "Write the proposal");
    await click(button("Save for later"));
    const [saved] = await api.tasks.list();
    expect(saved?.skill).toBe(proposals.id);
    // The row in Drafts on the home, which opens the task's editor.
    const [draftRow] = await screen.findAllByRole("button", { name: /^Write the proposalAlpi$/ });
    await click(draftRow as HTMLElement);
    await click(picker());
    await click(choice(/^Automatic/));
    await click(button("Save changes"));
    await waitFor(async () => expect((await api.tasks.get(saved?.id ?? ""))?.skill).toBeUndefined());
  });
});
