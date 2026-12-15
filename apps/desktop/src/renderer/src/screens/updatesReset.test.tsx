import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/App";
import { nameMatches } from "@/components/ResetDialog";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { DEFAULT_SETTINGS } from "../../../shared/model";

const settings = {
  ...DEFAULT_SETTINGS,
  name: "Giulia",
  level: "intermediate" as const,
  setupDone: true,
  welcomed: __APP_VERSION__,
};

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (name: string | RegExp) => {
  const target = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(target);
  });
};

const openUpdates = async () => {
  await click("Settings");
  await click("Updates and reset");
};

/** Types in the reset card's field and returns the card and its confirm button. */
const typeInCard = async (text: string, yes: string) => {
  const card = await screen.findByRole("alertdialog");
  const field = within(card).getByRole("textbox");
  fireEvent.change(field, { target: { value: text } });
  return { card, yes: within(card).getByRole("button", { name: yes }) as HTMLButtonElement };
};

describe("nameMatches", () => {
  it("ignores case and the spaces around the name, but not a different name", () => {
    expect(nameMatches("  tost work ", "Tost Work")).toBe(true);
    expect(nameMatches("Tost", "Tost Work")).toBe(false);
    expect(nameMatches("", "Tost Work")).toBe(false);
  });

  it("takes a typographic apostrophe for a straight one, but still wants the accents and inner spaces", () => {
    expect(nameMatches("Prova d’Été", "Prova d'Été")).toBe(true);
    expect(nameMatches("prova d‘été", "Prova d'Été")).toBe(true);
    expect(nameMatches("Prova d'Été", "Prova d’Été")).toBe(true);
    expect(nameMatches("Prova d’Ete", "Prova d'Été")).toBe(false);
    expect(nameMatches("Prova  d’Été", "Prova d'Été")).toBe(false);
  });
});

describe("the Updates page", () => {
  it("shows each state of the updater, with the action that fits it", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} settings={settings} />);
    await openUpdates();
    expect(await screen.findByText(/runs from the source code/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();

    act(() => api.setUpdate({ status: "upToDate", at: new Date().toISOString() }));
    expect(await screen.findByText(/This is the latest version · checked/)).toBeTruthy();
    await click("Check now");
    expect(api.updateCalls.checks).toBe(1);

    act(() => api.setUpdate({ status: "checking" }));
    expect(await screen.findByText("Looking for a new version…")).toBeTruthy();

    act(() => api.setUpdate({ status: "downloading", version: "0.0.40-dev", percent: 42 }));
    expect(await screen.findByText("Downloading 0.0.40 dev · 42%")).toBeTruthy();
    expect((screen.getByRole("progressbar", { name: "Download" }) as HTMLProgressElement).value).toBe(42);

    act(() => api.setUpdate({ status: "failed", reason: "offline" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't connected to the internet/);
    expect(screen.getByRole("link", { name: "Download from GitHub" }).getAttribute("href")).toMatch(/\/releases$/);
    await click("Try again");
    expect(api.updateCalls.checks).toBe(2);

    act(() => api.setUpdate({ status: "unavailable", reason: "store" }));
    expect(await screen.findByText(/Microsoft Store, which keeps it up to date/)).toBeTruthy();

    act(() => api.setUpdate({ status: "ready", version: "0.0.40-dev" }));
    expect(await screen.findByText(/installs when you restart Tost Work/)).toBeTruthy();
    // The sidebar's notice has the same words, followed by the version; this is the page's own button.
    await click("Restart to update");
    expect(api.updateCalls.restarts).toBe(1);
  });

  it("opens from the app menu's Check for Updates and starts a check", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} settings={settings} />);
    await screen.findByRole("button", { name: "Settings" });
    await act(async () => api.pressMenu("updates"));
    expect(await screen.findByRole("heading", { name: "Updates and reset", level: 1 })).toBeTruthy();
    expect(api.updateCalls.checks).toBe(1);
  });
});

describe("the notice in the sidebar", () => {
  it("shows a downloaded update, hides it on Later until a newer one, and restarts on click", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} settings={settings} />);
    await screen.findByRole("button", { name: "Settings" });
    expect(screen.queryByText("0.0.40 dev is ready")).toBeNull();

    act(() => api.setUpdate({ status: "ready", version: "0.0.40-dev" }));
    expect(await screen.findByText("0.0.40 dev is ready")).toBeTruthy();
    await click("Later");
    expect(screen.queryByText("0.0.40 dev is ready")).toBeNull();

    act(() => api.setUpdate({ status: "ready", version: "0.0.41-dev" }));
    expect(await screen.findByText("0.0.41 dev is ready")).toBeTruthy();
    await click(/Restart to update/);
    expect(api.updateCalls.restarts).toBe(1);
  });
});

describe("resetting Tost Work", () => {
  it("lists what goes and stays, confirms only with the name typed, and starts setup again", async () => {
    const api = createMemoryApi();
    await api.settings.update(settings);
    const project = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    await api.tasks.start({ projectId: project.id, brief: "Write the quote", attachments: [] });
    render(<Root api={api} />);
    await openUpdates();
    await click("Reset…");

    const card = await screen.findByRole("alertdialog");
    expect(within(card).getByText("The project, with its instructions and scheduled jobs")).toBeTruthy();
    expect(within(card).getByText("The Skills folder")).toBeTruthy();
    expect(within(card).getByText(/sign-ins/)).toBeTruthy();

    let typed = await typeInCard("Tost", "Reset Tost Work");
    expect(typed.yes.disabled).toBe(true);
    typed = await typeInCard("tost work", "Reset Tost Work");
    expect(typed.yes.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(typed.yes);
    });

    expect(api.resets).toEqual(["app"]);
    expect(await screen.findByLabelText("Your name")).toBeTruthy();
    expect(await api.projects.list()).toEqual([]);
  });

  it("changes nothing when the card is cancelled", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} settings={settings} />);
    await openUpdates();
    await click("Reset…");
    const card = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Cancel" }));
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.resets).toEqual([]);
  });
});

describe("resetting a project", () => {
  it("clears only that project's tasks, from its ⋯ menu", async () => {
    const api = createMemoryApi();
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const corso = await api.projects.create({ name: "Corso", folder: "/home/giulia/Corso" });
    await api.tasks.start({ projectId: alpi.id, brief: "Write the quote", attachments: [] });
    await api.tasks.start({ projectId: alpi.id, brief: "Write the letter", attachments: [] });
    await api.tasks.start({ projectId: corso.id, brief: "Course outline", attachments: [] });
    render(<App userName="Giulia" api={api} settings={settings} />);
    await click("Projects");
    await click(/^Alpi/);

    api.pickInProjectMenu("reset");
    await click("More for Alpi");
    const card = await screen.findByRole("alertdialog", { name: 'Reset "Alpi"?' });
    expect(
      await within(card).findByText(
        "The project's 2 tasks, with their conversations and history. 2 are still working or waiting for your answer, and stop first.",
      ),
    ).toBeTruthy();
    expect(within(card).getByText("Its scheduled jobs")).toBeTruthy();

    let typed = await typeInCard("Corso", "Reset the project");
    expect(typed.yes.disabled).toBe(true);
    typed = await typeInCard("alpi", "Reset the project");
    await act(async () => {
      fireEvent.click(typed.yes);
    });

    expect(api.resets).toEqual([alpi.id]);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(await api.tasks.listForProject(alpi.id)).toEqual([]);
    expect(await api.tasks.listForProject(corso.id)).toHaveLength(1);
    expect((await api.projects.list()).map((p) => p.name).sort()).toEqual(["Alpi", "Corso"]);
    expect(screen.queryByText("Write the quote")).toBeNull();
  });

  it("says it couldn't read the tasks, and keeps its button off, rather than listing no tasks", async () => {
    const api = createMemoryApi();
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    api.tasks.listForProject = async () => {
      throw new Error("database is locked");
    };
    render(<App userName="Giulia" api={api} settings={settings} />);
    await click("Projects");
    await click(/^Alpi/);
    api.pickInProjectMenu("reset");
    await click("More for Alpi");
    const card = await screen.findByRole("alertdialog", { name: 'Reset "Alpi"?' });
    expect(await within(card).findByText(/couldn't read the tasks/)).toBeTruthy();
    expect(within(card).queryByText(/No tasks/)).toBeNull();
    const typed = await typeInCard("Alpi", "Reset the project");
    expect(typed.yes.disabled).toBe(true);
    expect(api.resets).toEqual([]);
    expect(alpi.name).toBe("Alpi");
  });

  it("names the files it couldn't remove, and drops the project's tasks once the card is closed", async () => {
    const api = createMemoryApi();
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    await api.tasks.start({ projectId: alpi.id, brief: "Write the quote", attachments: [] });
    api.resetLeftOver = ["/home/giulia/.config/Tost Work/kept/t1"];
    render(<App userName="Giulia" api={api} settings={settings} />);
    await click("Projects");
    await click(/^Alpi/);
    expect(await screen.findAllByText("Write the quote")).not.toHaveLength(0);
    api.pickInProjectMenu("reset");
    await click("More for Alpi");
    const card = await screen.findByRole("alertdialog", { name: 'Reset "Alpi"?' });
    expect(within(card).getByText("The task's log")).toBeTruthy();
    const typed = await typeInCard("alpi", "Reset the project");
    await act(async () => {
      fireEvent.click(typed.yes);
    });
    const done = await screen.findByRole("alertdialog", { name: "Reset finished, but some files are left" });
    expect(within(done).getByText("/home/giulia/.config/Tost Work/kept/t1")).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(done).getByRole("button", { name: "Close" }));
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.queryByText("Write the quote")).toBeNull();
  });
});

describe("a reset that couldn't compact the database", () => {
  it("says so after an app reset, and starts setup again once the card is closed", async () => {
    const api = createMemoryApi();
    await api.settings.update(settings);
    api.resetCompactFailed = true;
    render(<Root api={api} />);
    await openUpdates();
    await click("Reset…");
    const typed = await typeInCard("Tost Work", "Reset Tost Work");
    await act(async () => {
      fireEvent.click(typed.yes);
    });
    const done = await screen.findByRole("alertdialog", { name: "Reset finished" });
    expect(within(done).getByText(/couldn't compact its database/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(done).getByRole("button", { name: "Close" }));
    });
    expect(await screen.findByLabelText("Your name")).toBeTruthy();
  });

  it("says so after a project reset, and drops the project's tasks once the card is closed", async () => {
    const api = createMemoryApi();
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    await api.tasks.start({ projectId: alpi.id, brief: "Write the quote", attachments: [] });
    api.resetCompactFailed = true;
    render(<App userName="Giulia" api={api} settings={settings} />);
    await click("Projects");
    await click(/^Alpi/);
    expect(await screen.findAllByText("Write the quote")).not.toHaveLength(0);
    api.pickInProjectMenu("reset");
    await click("More for Alpi");
    const typed = await typeInCard("alpi", "Reset the project");
    await act(async () => {
      fireEvent.click(typed.yes);
    });
    const done = await screen.findByRole("alertdialog", { name: "Reset finished" });
    expect(within(done).getByText(/couldn't compact its database/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(done).getByRole("button", { name: "Close" }));
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.queryByText("Write the quote")).toBeNull();
  });
});

describe("the app's reset card", () => {
  it('says a quick edit\'s unsaved results go too, and the copies saved with "Save a copy" stay', async () => {
    const api = createMemoryApi();
    await api.tasks.start({ projectId: null, brief: "Fix the typos", attachments: ["/home/giulia/Lettera.docx"] });
    render(<App userName="Giulia" api={api} settings={settings} />);
    await openUpdates();
    await click("Reset…");
    const card = await screen.findByRole("alertdialog");
    expect(
      await within(card).findByText(
        'The copies quick edits work on, including results you didn\'t keep with "Save a copy"',
      ),
    ).toBeTruthy();
    expect(within(card).getByText("Files pasted into messages, such as screenshots")).toBeTruthy();
    expect(within(card).getByText("The app log and the task's log")).toBeTruthy();
    expect(within(card).getByText('Copies of quick edit results you saved elsewhere with "Save a copy"')).toBeTruthy();
    expect(within(card).getByText("The app's events log, which has no text or file names of yours")).toBeTruthy();
  });

  it("names the tasks' logs in the plural when there are several", async () => {
    const api = createMemoryApi();
    await api.tasks.start({ projectId: null, brief: "Fix the typos", attachments: [] });
    await api.tasks.start({ projectId: null, brief: "Fix the commas", attachments: [] });
    render(<App userName="Giulia" api={api} settings={settings} />);
    await openUpdates();
    await click("Reset…");
    const card = await screen.findByRole("alertdialog");
    expect(await within(card).findByText("The app log and the tasks' logs")).toBeTruthy();
  });
});

describe("the project's reset card", () => {
  it("speaks of one task in the singular, and says the AI for new tasks stays", async () => {
    const api = createMemoryApi();
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    await api.tasks.start({ projectId: alpi.id, brief: "Write the quote", attachments: [] });
    render(<App userName="Giulia" api={api} settings={settings} />);
    await click("Projects");
    await click(/^Alpi/);
    api.pickInProjectMenu("reset");
    await click("More for Alpi");
    const card = await screen.findByRole("alertdialog", { name: 'Reset "Alpi"?' });
    expect(await within(card).findByText(/^The project's task, with its conversation and history/)).toBeTruthy();
    expect(within(card).getByText("The task's log")).toBeTruthy();
    expect(within(card).queryByText("The tasks' logs")).toBeNull();
    expect(within(card).getByText("The AI the project's new tasks start on")).toBeTruthy();
  });
});
