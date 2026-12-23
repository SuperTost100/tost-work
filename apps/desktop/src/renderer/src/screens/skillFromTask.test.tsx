import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { marksAt } from "../../../shared/draftMarks";
import type { Settings } from "../../../shared/model";
import type { SkillFromTask, SkillUpdate } from "../../../shared/skillFromTask";

type Api = ReturnType<typeof createMemoryApi>;

const click = async (name: string | RegExp, within_: HTMLElement = document.body) => {
  const target = await within(within_).findByRole("button", { name });
  await act(async () => {
    fireEvent.click(target);
  });
};
const FILE = "/home/giulia/call-notes.txt";

/** A finished task with an answered question (message 1) and a correction, open on screen. */
const finished = async (more: { skills?: boolean; settings?: Partial<Settings> } = {}) => {
  const api = createMemoryApi({ name: "Giulia", setupDone: true, ...more.settings });
  if (more.skills)
    await api.skills.create("Sales proposals", {
      description: "A client asks for a proposal.",
      steps: "- Follow the template.\n- No VAT.",
    });
  const { id } = await api.tasks.start({ projectId: null, brief: "Write a proposal", attachments: [FILE] });
  await api.tasks.answer(id, ["The client"]);
  await api.tasks.followUp(id, "Offer three options");
  render(<Root api={api} />);
  await openTask();
  return { api, id };
};
const openTask = async () => {
  const [row] = await screen.findAllByRole("button", { name: /^Write a proposal/ }, { timeout: 5000 });
  await act(async () => void fireEvent.click(row as HTMLElement));
};
const nth = (api: Api, n: number) => {
  const write = api.taskWrites[n];
  if (!write) throw new Error(`No write number ${n}`);
  return write;
};
const box = () => screen.findByRole("dialog", { name: "Make a skill from this task" });
const writeIt = async (keep = "") => {
  await click(/^New skill/);
  const card = await box();
  if (keep) fireEvent.change(within(card).getByRole("textbox"), { target: { value: keep } });
  await click("Write the skill", card);
};

const at = "2026-12-20T14:40:00Z";
const DRAFT: SkillFromTask = {
  provider: "codex",
  title: "Proposals from notes",
  description: "When the user asks for a proposal from notes.",
  steps: "- Read the notes.\n- The client pays the insurance.\n- Offer three options.",
  marks: marksAt(
    ["readthenotes", "theclientpaystheinsurance", "offerthreeoptions"],
    new Map([
      [1, "m1"],
      [2, "m2"],
    ]),
  ),
  sources: [
    { id: "m1", message: 1, at, question: "Who pays the insurance?", text: "The client" },
    { id: "m2", message: 2, at, text: "Offer three options" },
  ],
  decided: ["30 days"],
  leftOut: ["the client's name"],
  stillIn: [],
  similar: null,
  files: [FILE],
};
const UPDATE: SkillUpdate = {
  provider: "codex",
  steps: "- Follow the template.\n- Offer three options.\n- No VAT.",
  marks: marksAt(["followthetemplate", "offerthreeoptions", "novat"], new Map([[1, "m2"]])),
  against: [],
};
const marked = () => [...document.querySelectorAll(".md-editor .yours")].map((el) => el.textContent);
const own = async (api: Api) => (await api.skills.list()).filter((s) => !s.builtIn);

afterEach(() => vi.restoreAllMocks());

describe("a skill from a finished task", () => {
  it("asks what to keep, writes a draft with its lines marked, and saves it without the marks", {
    timeout: 20_000,
  }, async () => {
    const { api, id } = await finished();
    const before = structuredClone((await api.tasks.get(id))?.messages);
    await writeIt("The options");
    expect(nth(api, 0)).toMatchObject({ taskId: id, keep: "The options" });
    // Skills is open, with the task and what was asked for.
    expect(await screen.findByText("The options")).toBeTruthy();
    await act(async () => nth(api, 0).done(DRAFT));

    expect(await screen.findByText("Draft written by ChatGPT")).toBeTruthy();
    expect(screen.getByText(/^The 2 marked lines come from your corrections and your answers/)).toBeTruthy();
    expect(screen.getByText("Left out, because it belonged to that one job: the client's name.")).toBeTruthy();
    await waitFor(() => expect(marked()).toEqual(["The client pays the insurance.", "Offer three options."]));
    expect(await own(api)).toEqual([]);

    // The marks are still there after a look somewhere else.
    await click("New task");
    await click("Skills");
    await waitFor(() => expect(marked()).toHaveLength(2));

    await click("Save");
    const [saved] = await own(api);
    expect(saved).toMatchObject({ title: DRAFT.title, steps: DRAFT.steps, madeFrom: id });
    expect(marked()).toEqual([]);
    expect(screen.queryByText("Draft written by ChatGPT")).toBeNull();
    expect((await api.tasks.get(id))?.messages).toEqual(before);

    // The task's row leads to it from now on.
    await openTask();
    await click(/^Proposals from notes\s*Skill made from this task/);
    expect(((await screen.findByLabelText("Skill name")) as HTMLInputElement).value).toBe(DRAFT.title);
  });

  it("says nothing of marks to click in the Markdown view, which has none", async () => {
    const { api } = await finished({ settings: { level: "intermediate", skillView: "markdown" } });
    await writeIt();
    await act(async () => nth(api, 0).done(DRAFT));
    expect(await screen.findByText("Draft written by ChatGPT")).toBeTruthy();
    expect(screen.queryByText(/click the mark/)).toBeNull();
    await act(async () => void fireEvent.click(await screen.findByRole("radio", { name: "Formatted" })));
    expect(await screen.findByText(/^The 2 marked lines come from/)).toBeTruthy();
  });

  it("shows the message behind a mark, and opens the task there", async () => {
    const { api } = await finished();
    await writeIt();
    await act(async () => nth(api, 0).done(DRAFT));
    await waitFor(() => expect(marked()).toHaveLength(2));
    const [answer, message] = await screen.findAllByRole("button", { name: "Where this line comes from" });
    await act(async () => void fireEvent.click(answer as HTMLElement));
    expect(await screen.findByText("Who pays the insurance?")).toBeTruthy();
    await act(async () => void fireEvent.click(message as HTMLElement));
    expect(await screen.findByText('"Offer three options"')).toBeTruthy();
    expect(screen.queryByText("Who pays the insurance?")).toBeNull();
    // jsdom lays nothing out, so the page growing, as when the preview loads, is told by hand.
    const grown = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private told: () => void) {}
        observe() {
          grown.add(this.told);
        }
        unobserve() {}
        disconnect() {
          grown.delete(this.told);
        }
      },
    );
    const shownIt = vi.fn();
    Object.assign(Element.prototype, { scrollIntoView: shownIt });
    try {
      await click("Open the task at that point");
      await waitFor(() =>
        expect(document.querySelector("[data-opened]")?.textContent).toContain("Offer three options"),
      );
      const grow = () => act(async () => [...grown].forEach((told) => void told()));
      shownIt.mockClear();
      await grow();
      expect(shownIt).toHaveBeenCalledWith({ block: "center" });
      // Once the user scrolls, the page stays where they are.
      fireEvent.wheel(document.querySelector(".scroll") as HTMLElement);
      shownIt.mockClear();
      await grow();
      expect(shownIt).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("starts a trial with the task's files", async () => {
    const { api } = await finished();
    await writeIt();
    await act(async () => nth(api, 0).done(DRAFT));
    await click("Try it");
    expect(await screen.findByText("From the task the draft came from")).toBeTruthy();
    await click("Start the trial");
    await waitFor(() => expect(api.trialRuns).toHaveLength(1));
    expect(api.trialRuns[0]?.input.files).toEqual([FILE]);
  });

  it("says why it failed and tries again, and Stop goes back to the box", async () => {
    const { api } = await finished();
    await writeIt("The options");
    await act(async () => nth(api, 0).fail("Sign in to ChatGPT again"));
    expect(await screen.findByText(/The skill wasn't written\. Sign in to ChatGPT again/)).toBeTruthy();
    await click("Try again");
    expect(nth(api, 1)).toMatchObject({ keep: "The options" });
    await click("Stop");
    expect(nth(api, 1).stopped).toBe(true);
    expect(
      ((await screen.findByRole("textbox", { name: /^What should the skill keep/ })) as HTMLTextAreaElement).value,
    ).toBe("The options");
  });

  it("keeps the draft when the task is deleted meanwhile, without the ways back to it", async () => {
    const { api } = await finished();
    await writeIt();
    await act(async () => nth(api, 0).done(DRAFT));
    await screen.findByText("Draft written by ChatGPT");
    api.pickInMenu("delete");
    const [row] = await screen.findAllByRole("button", { name: /^Write a proposal/ });
    await act(async () => void fireEvent.contextMenu(row as HTMLElement));
    await click(/^Delete/, await screen.findByRole("alertdialog"));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Write a proposal/ })).toBeNull());
    const [mark] = await screen.findAllByRole("button", { name: "Where this line comes from" });
    await act(async () => void fireEvent.click(mark as HTMLElement));
    expect(await screen.findByText("Who pays the insurance?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open the task at that point" })).toBeNull();
    await click("Save");
    expect(await own(api)).toHaveLength(1);
  });

  it("doesn't start over a new skill that isn't saved, and opens that one", async () => {
    const { api } = await finished();
    await writeIt();
    await act(async () => nth(api, 0).done(DRAFT));
    await screen.findByText("Draft written by ChatGPT");
    await openTask();
    await click(/^New skill/);
    const card = await box();
    expect(within(card).queryByRole("textbox")).toBeNull();
    await click("Open the draft", card);
    expect(await screen.findByText("Draft written by ChatGPT")).toBeTruthy();
    expect(api.taskWrites).toHaveLength(1);
  });

  it("opens from the task's menu too, and Cancel starts nothing", async () => {
    const { api } = await finished();
    api.pickInMenu("make-skill");
    const [row] = await screen.findAllByRole("button", { name: /^Write a proposal/ });
    await act(async () => void fireEvent.contextMenu(row as HTMLElement));
    await click("Cancel", await box());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(api.taskWrites).toEqual([]);
  });

  it("isn't offered while the task works", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.tasks.start({ projectId: null, brief: "Write a proposal" });
    render(<Root api={api} />);
    await openTask();
    expect(await screen.findByText("You can make it when the task stops")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^New skill/ })).toBeNull();
  });
});

describe("a similar skill", () => {
  const similar = async () => {
    const { api, id } = await finished({ skills: true });
    const [skill] = await own(api);
    if (!skill) throw new Error("No skill");
    await writeIt();
    await act(async () => nth(api, 0).done({ ...DRAFT, similar: skill.id }));
    expect(await screen.findByText("You already have a similar skill: Sales proposals.")).toBeTruthy();
    return { api, id, skill };
  };

  it("gets the new rules, marked, and Save makes a version of it", async () => {
    const { api, id, skill } = await similar();
    await click('Update "Sales proposals"');
    expect(nth(api, 1).input).toMatchObject({
      skill: { steps: skill.steps },
      draft: { steps: "- Read the notes.\n- The client pays the insurance. [[m1]]\n- Offer three options. [[m2]]" },
      ids: ["m1", "m2"],
    });
    await act(async () => nth(api, 1).done(UPDATE));
    expect(await screen.findByText("Changes proposed by ChatGPT")).toBeTruthy();
    await waitFor(() => expect(marked()).toEqual(["Offer three options."]));
    // Nothing is saved yet.
    expect((await own(api))[0]?.steps).toBe(skill.steps);
    await click("Save");
    expect(await own(api)).toMatchObject([{ steps: UPDATE.steps, updatedFrom: [id] }]);
    expect((await api.skills.history(skill.id)).map((v) => v.n)).toEqual([2, 1]);
  });

  it("says which version Save makes after going back to an earlier one, and names that job's words", async () => {
    const { api, id } = await finished({ skills: true });
    const [skill] = await own(api);
    if (!skill) throw new Error("No skill");
    const { title, description, steps } = skill;
    await api.skills.save(skill.id, { title, description, steps: `${steps}\n- More` });
    await api.skills.restore(skill.id, 1);
    await writeIt();
    await act(async () => nth(api, 0).done({ ...DRAFT, similar: skill.id, stillIn: ["three options"] }));
    await click('Update "Sales proposals"');
    await act(async () => nth(api, 1).done(UPDATE));
    const versions = (await api.skills.history(skill.id)).map((v) => v.n);
    expect(await screen.findByText(new RegExp(`version ${Math.max(...versions) + 1}\\b`))).toBeTruthy();
    expect(screen.getByText(/Check these words.*three options/)).toBeTruthy();
    expect(id).toBeTruthy();
  });

  it("doesn't start the update once the user keeps the draft as new", async () => {
    const { api } = await similar();
    const list = api.skills.list;
    const waiting: (() => void)[] = [];
    api.skills.list = async () => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return list();
    };
    await click('Update "Sales proposals"');
    await click("Keep it as a new skill");
    expect(waiting.length).toBeGreaterThan(0);
    await act(async () => {
      for (const go of waiting) go();
    });
    // Only the draft's own writing.
    expect(api.taskWrites).toHaveLength(1);
  });

  it("goes back to the draft when the changes are discarded", async () => {
    const { api, skill } = await similar();
    await click('Update "Sales proposals"');
    await act(async () => nth(api, 1).done(UPDATE));
    await click("Discard the changes");
    expect(await screen.findByText("You already have a similar skill: Sales proposals.")).toBeTruthy();
    expect((screen.getByLabelText("Skill name") as HTMLInputElement).value).toBe(DRAFT.title);
    expect((await own(api))[0]?.steps).toBe(skill.steps);
  });

  it("isn't overwritten when it changed before Save", async () => {
    const { api, skill } = await similar();
    await click('Update "Sales proposals"');
    await act(async () => nth(api, 1).done(UPDATE));
    await screen.findByText("Changes proposed by ChatGPT");
    await api.skills.save(skill.id, { title: skill.title, description: skill.description, steps: "- Changed" });
    await click("Save");
    expect((await own(api))[0]?.steps).toBe("- Changed");
    expect(marked()).toEqual(["Offer three options."]);
  });

  it("is left alone when it has all the rules, or when the user keeps the draft as a new skill", async () => {
    const { api } = await similar();
    await click('Update "Sales proposals"');
    await act(async () => nth(api, 1).done({ ...UPDATE, marks: [] }));
    expect(await screen.findByText(/already has these rules/)).toBeTruthy();
    await click("Keep it as a new skill");
    expect(screen.queryByText("You already have a similar skill: Sales proposals.")).toBeNull();
    await click("Save");
    expect((await own(api)).map((s) => s.title).sort()).toEqual(["Proposals from notes", "Sales proposals"]);
  });
});
