import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { keepTabInDialogs } from "@/lib/keyboardNav";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import type { Level } from "../../../shared/model";

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (target: HTMLElement | Promise<HTMLElement>) => {
  const el = await target;
  await act(async () => {
    fireEvent.click(el);
  });
};
const button = (name: string | RegExp) => screen.findByRole("button", { name });

/** The project's row "Skills", which is one button. */
const row = () => button(/^Skills.*Manage$/);
const rowValue = async () => (await row()).querySelector(".v")?.textContent;

/** The page of a project named Alpi, with two skills of the user's and a second project, at `level`. */
const setup = async (level: Level = "intermediate") => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, welcomed: __APP_VERSION__, level });
  const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
  const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
  const proposals = await api.skills.create("Sales proposals");
  await api.skills.save(proposals.id, { title: "Sales proposals", description: "When a client asks", steps: "" });
  await api.skills.create("Meeting minutes");
  render(<Root api={api} />);
  await click(button(/^Projects$/));
  await click(button(/^Alpi/));
  return { api, alpi, ferraris };
};

const card = () => screen.findByRole("dialog", { name: "Skills in Alpi" });

describe("a project's skills", () => {
  it("switches a skill off in the project, and the row and the next task follow", async () => {
    const { api, alpi, ferraris } = await setup();
    await waitFor(async () => expect(await rowValue()).toBe("All yours"));
    await click(row());
    const dialog = await card();
    expect(within(dialog).getByText("When a client asks")).toBeTruthy();
    const minutes = within(dialog).getByRole("switch", { name: "Meeting minutes: use in this project" });
    expect(minutes.getAttribute("aria-checked")).toBe("true");
    await click(minutes);
    await waitFor(() => expect(minutes.getAttribute("aria-checked")).toBe("false"));
    const listed = (await api.skills.list()).find((s) => s.title === "Meeting minutes");
    expect(listed?.off).toEqual([alpi.id]);
    expect(listed?.off).not.toContain(ferraris.id);
    await click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(async () => expect(await rowValue()).toBe("1 of your 2"));
  });

  it("keeps Tab inside the card: from Done to the first switch, and back with Shift+Tab", async () => {
    const stop = keepTabInDialogs();
    try {
      await setup();
      await click(row());
      const dialog = await card();
      const done = within(dialog).getByRole("button", { name: "Done" });
      const [first] = within(dialog).getAllByRole("switch");
      if (!first) throw new Error("the card has no switch");
      done.focus();
      fireEvent.keyDown(done, { key: "Tab" });
      expect(document.activeElement).toBe(first);
      fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
      expect(document.activeElement).toBe(done);
      // In between, Tab is the browser's own.
      first.focus();
      expect(fireEvent.keyDown(first, { key: "Tab" })).toBe(true);
      expect(document.activeElement).toBe(first);
    } finally {
      stop();
    }
  });

  it("shows only the user's own skills at Beginner, with no headings and no project-only skills to make", async () => {
    await setup("beginner");
    await click(row());
    const dialog = await card();
    expect(within(dialog).queryByRole("heading")).toBeNull();
    expect(within(dialog).queryByText("New skill for this project only")).toBeNull();
    expect(within(dialog).getAllByRole("switch")).toHaveLength(2);
  });

  it("lets Advanced switch off a built-in guide in the project", async () => {
    const { api, alpi } = await setup("advanced");
    await click(row());
    const dialog = await card();
    expect(within(dialog).getByText("Included in Tost Work")).toBeTruthy();
    await click(within(dialog).getByRole("switch", { name: "Word documents: use in this project" }));
    await waitFor(async () => expect((await api.skills.list()).find((s) => s.id === "@word")?.off).toEqual([alpi.id]));
  });

  it("makes a skill for this project only and opens it in Skills, in the project's own group", async () => {
    const { api, alpi } = await setup();
    await click(row());
    await click(within(await card()).getByRole("button", { name: "New skill for this project only" }));
    expect((await button(/^New skill\s*Draft/)).getAttribute("aria-current")).toBe("true");
    expect(
      await screen.findByText('Only in the project Alpi. A task reads it when the work matches "When to use it".'),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Skill name"), { target: { value: "Alpi terms" } });
    await click(button("Save"));
    const group = await screen.findByRole("region", { name: "Only in Alpi" });
    expect(within(group).getByRole("button", { name: "Alpi terms" }).getAttribute("aria-current")).toBe("true");
    expect((await api.skills.list()).find((s) => s.title === "Alpi terms")?.only).toEqual([alpi.id]);
    // The page's row counts it.
    await click(button(/^Projects$/));
    await click(button(/^Alpi/));
    await waitFor(async () => expect(await rowValue()).toBe("All yours · 1 only here"));
  });
});

describe("a project's skills card, when saving goes wrong or late", () => {
  /** Projects in the sidebar: the project's page has a second way back to them. */
  const toProjects = () =>
    within(screen.getAllByRole("navigation", { name: "Sections" })[0] as HTMLElement).getByRole("button", {
      name: /^Projects$/,
    });

  it("puts a switch back to what was saved when two quick saves both fail", async () => {
    const { api } = await setup();
    const fails: (() => void)[] = [];
    api.skills.setOn = () => new Promise((_, reject) => fails.push(() => reject(new Error("Disk full"))));
    await click(row());
    const minutes = within(await card()).getByRole("switch", { name: "Meeting minutes: use in this project" });
    await click(minutes);
    await click(minutes);
    await act(async () => {
      for (const fail of fails) fail();
    });
    expect(fails).toHaveLength(2);
    expect(minutes.getAttribute("aria-checked")).toBe("true");
  });

  it("shows a skill named like an object's own field as switched off", async () => {
    const { api, alpi } = await setup();
    const odd = await api.skills.create("constructor");
    await api.skills.setOn(odd.id, alpi.id, false);
    await click(toProjects());
    await click(button(/^Alpi/));
    await click(row());
    const dialog = await card();
    const toggle = await within(dialog).findByRole("switch", { name: "constructor: use in this project" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
  });

  it("keeps a switch saved while an older list of the skills was on its way", async () => {
    const { api } = await setup();
    await click(toProjects());
    const list = api.skills.list;
    let release = () => {};
    // The list read on the way into the project is what the skills were then, and arrives after the switch.
    api.skills.list = () => {
      const then = list();
      return new Promise((resolve) => {
        release = () => resolve(then);
      });
    };
    await click(button(/^Alpi/));
    await click(row());
    const dialog = await card();
    const minutes = within(dialog).getByRole("switch", { name: "Meeting minutes: use in this project" });
    await click(minutes);
    await waitFor(() => expect(minutes.getAttribute("aria-checked")).toBe("false"));
    await act(async () => release());
    await click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(async () => expect(await rowValue()).toBe("1 of your 2"));
  });

  it("keeps a switch saved while a list read during the save was on its way", async () => {
    const { api } = await setup();
    await click(toProjects());
    await click(button(/^Alpi/));
    await click(row());
    const setOn = api.skills.setOn;
    let saved = () => {};
    api.skills.setOn = (...args) =>
      new Promise((resolve, reject) => {
        saved = () => setOn(...args).then(resolve, reject);
      });
    await click(within(await card()).getByRole("switch", { name: "Meeting minutes: use in this project" }));
    await click(within(await card()).getByRole("button", { name: "Done" }));
    // Going out and back in reads the skills while the switch is still saving: that list doesn't have it.
    const list = api.skills.list;
    let release = () => {};
    api.skills.list = () => {
      const then = list();
      return new Promise((resolve) => {
        release = () => resolve(then);
      });
    };
    await click(toProjects());
    await click(button(/^Alpi/));
    await act(async () => saved());
    await act(async () => release());
    await waitFor(async () => expect(await rowValue()).toBe("1 of your 2"));
  });
});

describe("where a skill is on, in Skills", () => {
  it("keeps a skill in one project, then uses it in every project again", async () => {
    const { api, ferraris } = await setup();
    await click(button(/^Skills$/));
    await click(button(/^Meeting minutes/));
    expect(await screen.findByText(/Available in every project/)).toBeTruthy();
    await click(button("Choose the projects…"));
    await click(screen.findByRole("menuitemcheckbox", { name: "Ferraris" }));
    const group = await screen.findByRole("region", { name: "Only in Ferraris" });
    expect(within(group).getByRole("button", { name: /^Meeting minutes/ })).toBeTruthy();
    expect((await api.skills.list()).find((s) => s.title === "Meeting minutes")?.only).toEqual([ferraris.id]);
    // The menu stays open. The last project can't be unticked: "Every project" is the way back.
    expect(screen.getByRole("menuitemcheckbox", { name: "Ferraris" }).getAttribute("aria-disabled")).toBe("true");
    await click(screen.findByRole("menuitemcheckbox", { name: "Every project" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Only in Ferraris" })).toBeNull());
    expect((await api.skills.list()).find((s) => s.title === "Meeting minutes")?.only).toBeUndefined();
  });

  it("keeps a skill in several projects ticked one after the other, and shows it on each one's page", async () => {
    const { api, alpi, ferraris } = await setup();
    await api.projects.create({ name: "Marittime", folder: "/home/giulia/Marittime" });
    const minutes = async () => (await api.skills.list()).find((s) => s.title === "Meeting minutes");
    await click(button(/^Skills$/));
    await click(button(/^Meeting minutes/));
    await click(button("Choose the projects…"));
    // The second tick comes before the first is saved.
    const [first, second] = await Promise.all(
      ["Ferraris", "Alpi"].map((name) => screen.findByRole("menuitemcheckbox", { name })),
    );
    fireEvent.click(first as HTMLElement);
    await click(second as HTMLElement);
    await waitFor(async () => expect((await minutes())?.only).toEqual([ferraris.id, alpi.id]));
    const group = await screen.findByRole("region", { name: "In some projects" });
    expect(within(group).getByRole("button", { name: /^Meeting minutes/ })).toBeTruthy();
    expect(screen.getByText(/^Only in the projects Alpi and Ferraris/, { selector: ".smeta p" })).toBeTruthy();
    fireEvent.keyDown(first as HTMLElement, { key: "Escape" });
    await click(button(/^Projects$/));
    await click(button(/^Alpi/));
    // It's in Ferraris too, so the row doesn't call it "only here".
    expect(await rowValue()).toBe("All yours");
    await click(row());
    const dialog = await card();
    expect(within(dialog).getByText("This project's own")).toBeTruthy();
    expect(within(dialog).getByRole("switch", { name: "Meeting minutes: use in this project" })).toBeTruthy();
  });

  it("asks for each choice at once, and keeps the switch of a project it already belonged to in view", async () => {
    const { api, alpi, ferraris } = await setup();
    const minutes = (await api.skills.list()).find((s) => s.title === "Meeting minutes");
    await api.skills.keepIn(minutes?.id ?? "", [alpi.id]);
    await api.skills.setOn(minutes?.id ?? "", alpi.id, false);
    await click(button(/^Skills$/));
    await click(button(/^Meeting minutes/));
    await click(button("Choose the projects…"));
    // No save ever answers: what's on screen is what was chosen, and the order is the main process's to keep.
    const asked: (string[] | null)[] = [];
    api.skills.keepIn = (_id, projectIds) => {
      asked.push(projectIds);
      return new Promise(() => {});
    };
    const ferrarisItem = await screen.findByRole("menuitemcheckbox", { name: "Ferraris" });
    await click(ferrarisItem);
    const where = () => document.querySelector(".smeta p")?.textContent;
    expect(where()).toMatch(/Alpi and Ferraris/);
    expect(where()).toMatch(/off in Alpi/i);
    await click(screen.findByRole("menuitemcheckbox", { name: "Alpi" }));
    expect(asked).toEqual([[alpi.id, ferraris.id], [ferraris.id]]);
  });

  it("puts a skill back where it was when keeping it in a project fails", async () => {
    const { api } = await setup();
    api.skills.keepIn = () => Promise.reject(new Error("The disk is full"));
    await click(button(/^Skills$/));
    await click(button(/^Meeting minutes/));
    await click(button("Choose the projects…"));
    await click(screen.findByRole("menuitemcheckbox", { name: "Ferraris" }));
    expect(await screen.findByText(/The disk is full/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("region", { name: "Only in Ferraris" })).toBeNull());
  });

  it("names the projects a skill is off in", async () => {
    const { api, alpi } = await setup();
    const minutes = (await api.skills.list()).find((s) => s.title === "Meeting minutes");
    await api.skills.setOn(minutes?.id ?? "", alpi.id, false);
    await click(button(/^Skills$/));
    await click(button(/^Meeting minutes/));
    expect(await screen.findByText(/Available in 1 of 2 projects/)).toBeTruthy();
    expect(
      screen.getByText("Every project except Alpi. It's switched on and off from each project's page."),
    ).toBeTruthy();
  });

  it("offers no choice of projects at Beginner", async () => {
    await setup("beginner");
    await click(button(/^Skills$/));
    await click(button(/^Meeting minutes/));
    expect(await screen.findByText(/Available in every project/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose the projects…" })).toBeNull();
  });

  it("only lets a skill kept in some projects back to every project at Beginner", async () => {
    const { api, alpi } = await setup("beginner");
    const minutes = (await api.skills.list()).find((s) => s.title === "Meeting minutes");
    await api.skills.keepIn(minutes?.id ?? "", [alpi.id]);
    await click(button(/^Skills$/));
    await click(button(/^Meeting minutes/));
    await click(button("Choose the projects…"));
    const every = await screen.findByRole("menuitemcheckbox", { name: "Every project" });
    expect(screen.getAllByRole("menuitemcheckbox")).toEqual([every]);
    await click(every);
    await waitFor(async () =>
      expect((await api.skills.list()).find((s) => s.title === "Meeting minutes")?.only).toBeUndefined(),
    );
  });
});
