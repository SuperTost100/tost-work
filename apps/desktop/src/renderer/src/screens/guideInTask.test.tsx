import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { textOf, write } from "@/testing";
import type { Settings, Suggestion, Task } from "../../../shared/model";

type Api = ReturnType<typeof createMemoryApi>;
const click = async (name: string | RegExp, role = "button") => {
  const target = await screen.findByRole(role, { name });
  await act(async () => void fireEvent.click(target));
};
const JOBS: Suggestion = { section: "jobs", ask: "Do you do this every month?", how: "With Jobs it starts by itself." };

/** A finished task in a project, open on screen, whose AI read these of the guide for its last answer. */
const opened = async (
  read: string[],
  settings: Partial<Settings> = {},
  more: (api: Api, id: string) => void = () => {},
) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, level: "intermediate", ...settings });
  const { id: projectId } = await api.projects.create({
    name: "Work",
    description: "",
    folder: "/w",
  });
  const { id } = await api.tasks.start({ projectId, brief: "Write a proposal" });
  await api.tasks.answer(id, ["A"]);
  for (const target of read) api.emit(id, { type: "activity", kind: "guide", target });
  if (read.length) api.emit(id, { type: "message", text: "Press Restore beside the file." });
  more(api, id);
  render(<Root api={api} />);
  const [row] = await screen.findAllByRole("button", { name: /^Write a proposal/ });
  await act(async () => void fireEvent.click(row as HTMLElement));
  return { api, id };
};
const kept = (api: Api, id: string) =>
  api.emit(id, {
    type: "kept",
    kind: "update",
    copy: { path: "/w/Quote.docx", copy: "/kept/1", at: "2026-12-23T10:00:00Z", reason: "overwrite" },
  });
const task = async (api: Api, id: string) => (await api.tasks.get(id)) as Task;

describe("an answer from the app's guide", () => {
  it("names the articles under it, and the steps say which were read", async () => {
    await opened(["restore", "where", "@news"]);
    const line = (await screen.findByText("From the guide:")).parentElement as HTMLElement;
    expect(within(line).getByRole("button", { name: "Put a file back as it was" })).toBeTruthy();
    expect(within(line).getByRole("button", { name: "Where the files the AI makes go" })).toBeTruthy();
    await click(/^Worked/);
    for (const steps of screen.queryAllByRole("button", { name: /^What it did/ })) fireEvent.click(steps);
    expect(screen.getByText("Reading the guide: Put a file back as it was")).toBeTruthy();
    expect(screen.getByText("Reading What's new")).toBeTruthy();
    // What's new opens its own page.
    fireEvent.click(within(line).getByRole("button", { name: "What's new" }));
    expect(await screen.findByRole("heading", { name: "What's new" })).toBeTruthy();
  });

  it("opens the article in the guide, with a way back to the task", async () => {
    await opened(["restore"]);
    await click("Put a file back as it was");
    expect(await screen.findByRole("heading", { level: 1, name: "Put a file back as it was" })).toBeTruthy();
    await click("Write a proposal", "button");
    expect(await screen.findByText("From the guide:")).toBeTruthy();
  });

  it("has no line when nothing of it was read, or this version doesn't have the article", async () => {
    await opened(["gone"]);
    expect(await screen.findByText(/Press Restore/)).toBeTruthy();
    expect(screen.queryByText("From the guide:")).toBeNull();
  });

  it("points at the place only while it's on this screen, and rings it", async () => {
    const { api, id } = await opened(["restore"]);
    await screen.findByText("From the guide:");
    expect(screen.queryByRole("button", { name: "Show me where" })).toBeNull();
    await act(async () => kept(api, id));
    await click("Show me where");
    const row = screen.getByText("Quote.docx", { selector: ".fileline .nm" }).closest(".fileline");
    expect(row?.classList.contains("spot")).toBe(true);
    expect(document.activeElement).toBe(row);
  });

  it("brings a place in the conversation to the middle, clear of the message box", async () => {
    const moved = vi.fn();
    Element.prototype.scrollIntoView = moved;
    try {
      await opened(["review"], {}, (api, id) =>
        api.emit(id, { type: "review", review: { asked: [{ text: "A proposal" }], decided: [], checkYourself: [] } }),
      );
      await click("Show me where");
      expect(moved).toHaveBeenCalledWith(expect.objectContaining({ block: "center" }));
    } finally {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("offers no place for an article about another screen", async () => {
    await opened(["jobs"], {}, kept);
    await screen.findByText("From the guide:");
    expect(screen.queryByRole("button", { name: "Show me where" })).toBeNull();
  });
});

describe("a suggested section", () => {
  const suggest = (api: Api, id: string) => {
    api.emit(id, { type: "suggestion", suggestion: JOBS });
  };

  it("is one line under finished work, which closing hides for good", async () => {
    const { api } = await opened([], {}, suggest);
    const line = await screen.findByRole("note");
    expect(line.textContent).toContain("Do you do this every month? With Jobs it starts by itself.");
    expect(within(line).getByRole("button", { name: "How it works" })).toBeTruthy();
    await click("Don't suggest Jobs again");
    await waitFor(() => expect(screen.queryByRole("note")).toBeNull());
    expect((await api.settings.get()).suggestionsClosed).toEqual(["jobs"]);
  });

  it("opens the section's article from How it works", async () => {
    await opened([], {}, suggest);
    await click("How it works");
    expect(await screen.findByRole("heading", { level: 1, name: "Have a job start by itself" })).toBeTruthy();
  });

  it("goes while the task works again", async () => {
    const { api, id } = await opened([], {}, suggest);
    await screen.findByRole("note");
    const now = await task(api, id);
    api.emit(id, { type: "question", question: { id: "q9", text: "Which one?", options: [] } });
    await waitFor(() => expect(screen.queryByRole("note")).toBeNull());
    expect((await task(api, id)).suggestion).toEqual(now.suggestion);
  });

  it.each([
    ["the switch is off", { suggestions: false }],
    ["the section is off at this level", { level: "beginner" as const }],
    ["the user closed it before", { suggestionsClosed: ["jobs" as const] }],
  ])("doesn't show when %s", async (_why, settings) => {
    await opened([], settings, suggest);
    expect(await screen.findByText(/Check it against your brief/)).toBeTruthy();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("has a switch in Settings, on from the start", async () => {
    const { api } = await opened([]);
    await click("Settings");
    await click("Tasks and files");
    expect(screen.getByRole("switch", { name: "Suggest sections that fit" }).getAttribute("aria-checked")).toBe("true");
    await click("Suggest sections that fit", "switch");
    expect((await api.settings.get()).suggestions).toBe(false);
  });
});

describe("a question about the app from the guide", () => {
  it("opens New task with the words and no project, also with the quick edit off, and gives the box back", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, sections: { quickEdit: false } });
    await api.projects.create({ name: "Work", description: "", folder: "/w" });
    render(<Root api={api} />);
    const box = async () => (await screen.findAllByRole("textbox", {}, { timeout: 5000 })).at(-1) as HTMLElement;
    const typed = async () => textOf(await box());
    await write(await box(), "My draft");
    await act(async () => api.pressMenu("guide"));
    fireEvent.change(await screen.findByRole("searchbox", { name: "Search the guide" }), {
      target: { value: "how do I yodel?" },
    });
    await click("Ask the AI");
    expect(await typed()).toBe("how do I yodel?");
    await click(/^Start/);
    const [asked] = await api.tasks.list();
    expect(asked).toMatchObject({ projectId: null, brief: "how do I yodel?" });
    await click(/^New task/);
    expect(await typed()).toBe("My draft");
  });
});

describe("what waits in New task's box while a question from the guide is in it", () => {
  const box = async () => (await screen.findAllByRole("textbox", {}, { timeout: 5000 })).at(-1) as HTMLElement;
  const typed = async () => textOf(await box());
  const ask = async (api: Api) => {
    await act(async () => api.pressMenu("guide"));
    await click("Ask the AI, which reads the guide");
    expect(await typed()).toBe("How do I");
  };
  /** Work and Home, with Home picked in the box. `finish` lets a start or a save that waits go on. */
  const withDraft = async (how: "started" | "saved for later" = "started") => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, level: "intermediate" });
    for (const name of ["Work", "House"]) await api.projects.create({ name, description: "", folder: `/${name}` });
    let finish: () => void = () => {};
    const { start, saveForLater } = api.tasks;
    if (how === "started") api.tasks.start = (input) => new Promise((ok) => (finish = () => ok(start(input))));
    else api.tasks.saveForLater = (input) => new Promise((ok) => (finish = () => ok(saveForLater(input))));
    render(<Root api={api} />);
    await click("Work");
    await click("House", "menuitem");
    const send = () => click(how === "started" ? /^Start/ : "Save for later");
    const done = async () => act(async () => finish());
    return { api, send, done };
  };

  for (const how of ["started", "saved for later"] as const)
    it(`stays when the question, ${how}, finishes after the user left`, async () => {
      const { api, send, done } = await withDraft(how);
      await write(await box(), "My draft");
      await ask(api);
      await send();
      await click("Skills");
      await click(/^New task/);
      expect(await typed()).toBe("My draft");
      await done();
      await waitFor(async () => expect(await api.tasks.list()).toHaveLength(1));
      await click(/^New task/);
      expect(await typed()).toBe("My draft");
      expect(screen.getByRole("button", { name: "House" })).toBeTruthy();
    });

  it("goes when it was already on its way, and the question stays", async () => {
    const { api, send, done } = await withDraft();
    await write(await box(), "My draft");
    await send();
    await ask(api);
    await write(await box(), "How do I print?");
    await done();
    await waitFor(async () => expect(await api.tasks.list()).toHaveLength(1));
    await click(/^New task/);
    expect(await typed()).toBe("How do I print?");
    await write(await box(), "");
    await click("Skills");
    await click(/^New task/);
    expect(await typed()).toBe("");
  });

  for (const left of [true, false])
    it(`is still a quick edit once the question ${left ? "is left" : "has started"}`, async () => {
      const { api, send, done } = await withDraft();
      api.files.pick = async () => ["/home/giulia/Contract.docx"];
      await act(async () => api.pressMenu("quick-edit"));
      expect(await screen.findByText("Contract.docx")).toBeTruthy();
      await ask(api);
      if (left) await click("Skills");
      else {
        await send();
        await done();
        await waitFor(async () => expect(await api.tasks.list()).toHaveLength(1));
      }
      await click(/^New task/);
      expect(await screen.findByText("Contract.docx")).toBeTruthy();
      expect(screen.getByRole("button", { name: "No project" })).toBeTruthy();
      // Once the quick edit itself starts, the box goes back to the project picked before it.
      await write(await box(), "Fix the dates");
      await send();
      await done();
      await waitFor(async () =>
        expect((await api.tasks.list()).find((x) => x.brief === "Fix the dates")).toMatchObject({ projectId: null }),
      );
      await click(/^New task/);
      expect(await screen.findByRole("button", { name: "House" })).toBeTruthy();
    });
});

describe("a skill picked for the draft that waits", () => {
  it("doesn't go with the question, and comes back with the draft", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.projects.create({ name: "Work", description: "", folder: "/w" });
    const skill = await api.skills.create("Brand voice");
    render(<Root api={api} />);
    const box = async () => (await screen.findAllByRole("textbox", {}, { timeout: 5000 })).at(-1) as HTMLElement;
    await click(/^Skill for this task/);
    await click(/^Brand voice/, "menuitemradio");
    await write(await box(), "My draft");
    await act(async () => api.pressMenu("guide"));
    await click("Ask the AI, which reads the guide");
    await click(/^Start/);
    await waitFor(async () => expect(await api.tasks.list()).toHaveLength(1));
    expect((await api.tasks.list())[0]).not.toHaveProperty("skill");
    await click(/^New task/);
    expect(textOf(await box())).toBe("My draft");
    await click(/^Start/);
    await waitFor(async () => expect(await api.tasks.list()).toHaveLength(2));
    expect((await api.tasks.list()).find((t) => t.brief === "My draft")).toMatchObject({ skill: skill.id });
  });
});

describe("a question from the guide that isn't sent", () => {
  it("leaves the box empty when it was empty before", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.projects.create({ name: "Work", description: "", folder: "/w" });
    render(<Root api={api} />);
    const box = async () => (await screen.findAllByRole("textbox", {}, { timeout: 5000 })).at(-1) as HTMLElement;
    await box();
    await act(async () => api.pressMenu("guide"));
    await click("Ask the AI, which reads the guide");
    expect(textOf(await box())).toBe("How do I");
    await click("Skills");
    await click(/^New task/);
    expect(textOf(await box())).toBe("");
  });
});
