import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/App";
import { createMemoryApi } from "@/lib/memoryApi";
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

/** A double-click as the browser sends it: two clicks, then the double-click. */
const doubleClick = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el, { detail: 1 });
    fireEvent.click(el, { detail: 2 });
    fireEvent.doubleClick(el, { detail: 2 });
  });
};

const press = async (field: HTMLElement, key: string) => {
  await act(async () => {
    fireEvent.keyDown(field, { key });
  });
};

/** A project named Alpi with one stopped task in it, "Write a proposal". */
const setup = async () => {
  const api = createMemoryApi();
  const project = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
  const task = await api.tasks.start({ projectId: project.id, brief: "Write a proposal", attachments: [] });
  render(<App userName="Giulia" api={api} settings={settings} />);
  await screen.findByRole("button", { name: "Options for Write a proposal" });
  act(() => api.emit(task.id, { type: "stopped" }));
  return { api, project, task };
};

const titleOf = async (api: ReturnType<typeof createMemoryApi>, id: string) => (await api.tasks.get(id))?.title;
const sidebar = () => document.querySelector(".side") as HTMLElement;
const header = () => document.querySelector(".main .top") as HTMLElement;
/** The task's row in Recent, whose name ends with its state. */
const recentRow = () => within(sidebar()).getByRole("button", { name: /^Write a proposal/ });

describe("renaming a task in its header", () => {
  const opened = async () => {
    const ctx = await setup();
    await act(async () => {
      fireEvent.click(recentRow());
    });
    return { ...ctx, title: await screen.findByRole("heading", { level: 1, name: "Write a proposal" }) };
  };

  it("turns the title into a field on a double-click, and Enter saves", async () => {
    const { api, task, title } = await opened();
    expect(within(title).getByText("Double-click to rename")).toBeTruthy();
    await doubleClick(title);
    const field = within(header()).getByRole("textbox", { name: "Rename" }) as HTMLInputElement;
    expect(field.value).toBe("Write a proposal");
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "Alpi proposal" } });
    await press(field, "Enter");
    expect(await screen.findByRole("heading", { level: 1, name: "Alpi proposal" })).toBeTruthy();
    expect(await titleOf(api, task.id)).toBe("Alpi proposal");
    // The header renames on its own: Recent keeps its row as it was.
    expect(within(sidebar()).queryByRole("textbox")).toBeNull();
    // The focus goes back to the title, not to the page.
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "Alpi proposal" })),
    );
  });

  it("keeps the old title on Escape", async () => {
    const { api, task, title } = await opened();
    await doubleClick(title);
    const field = within(header()).getByRole("textbox", { name: "Rename" });
    fireEvent.change(field, { target: { value: "Something else" } });
    await press(field, "Escape");
    expect(within(header()).queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Write a proposal" })).toBeTruthy();
    expect(await titleOf(api, task.id)).toBe("Write a proposal");
  });

  it("saves when the field loses the focus", async () => {
    const { api, task, title } = await opened();
    await doubleClick(title);
    const field = within(header()).getByRole("textbox", { name: "Rename" });
    fireEvent.change(field, { target: { value: "Proposal for Alpi" } });
    await act(async () => {
      fireEvent.blur(field);
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Proposal for Alpi" })).toBeTruthy();
    expect(await titleOf(api, task.id)).toBe("Proposal for Alpi");
  });
});

describe("a long title in the task's header", () => {
  it("gives the whole title in a tooltip only when the header cuts it, and the project's name in its own", async () => {
    const { task } = await setup();
    await act(async () => {
      fireEvent.click(recentRow());
    });
    const title = await screen.findByRole("heading", { level: 1, name: "Write a proposal" });
    expect(within(header()).getByRole("button", { name: "Alpi" }).getAttribute("title")).toBe("Alpi");
    fireEvent.pointerEnter(title);
    expect(title.getAttribute("title")).toBeNull();
    // jsdom lays nothing out: the text is made wider than its box, as a 200-character title is in the window.
    const text = title.firstElementChild as HTMLElement;
    Object.defineProperty(text, "scrollWidth", { configurable: true, value: 1400 });
    Object.defineProperty(text, "clientWidth", { configurable: true, value: 600 });
    fireEvent.pointerEnter(title);
    expect(title.getAttribute("title")).toBe(task.title);
  });
});

describe("renaming a quick edit in its header", () => {
  const quick = async (attachments: string[]) => {
    const api = createMemoryApi();
    const task = await api.tasks.start({ projectId: null, brief: "Sort the invoices", attachments });
    render(<App userName="Giulia" api={api} settings={settings} />);
    await screen.findByRole("button", { name: "Options for Sort the invoices" });
    act(() => api.emit(task.id, { type: "stopped" }));
    await act(async () => {
      fireEvent.click(within(sidebar()).getByRole("button", { name: /^Sort the invoices/ }));
    });
    return { api, task };
  };

  it("renames the title that its breadcrumb shows", async () => {
    const { api, task } = await quick([]);
    const title = await screen.findByRole("heading", { level: 1, name: "Sort the invoices" });
    expect(header().textContent).toContain(", outside any project");
    await doubleClick(title);
    const field = within(header()).getByRole("textbox", { name: "Rename" });
    fireEvent.change(field, { target: { value: "March invoices" } });
    await press(field, "Enter");
    expect(await screen.findByRole("heading", { level: 1, name: "March invoices" })).toBeTruthy();
    expect(await titleOf(api, task.id)).toBe("March invoices");
  });

  it("leaves an attachment's file name in the breadcrumb alone", async () => {
    await quick(["/home/giulia/Documents/invoices.pdf"]);
    await within(header()).findByText(/invoices\.pdf, outside any project/);
    expect(within(header()).queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("puts the focus back on the file name after a rename from the menu bar", async () => {
    const api = createMemoryApi();
    const task = await api.tasks.start({
      projectId: null,
      brief: "Sort the invoices",
      attachments: ["/home/giulia/Documents/invoices.pdf"],
    });
    const { rerender } = render(<App userName="Giulia" api={api} settings={settings} />);
    act(() => api.emit(task.id, { type: "stopped" }));
    await click(/^Sort the invoices/);
    // With the sidebar hidden, the menu bar's Rename opens the field in the header.
    rerender(<App userName="Giulia" api={api} settings={{ ...settings, sidebarHidden: true }} />);
    await act(async () => {
      api.pressMenu("rename");
    });
    const field = await within(header()).findByRole("textbox", { name: "Rename" });
    fireEvent.change(field, { target: { value: "March invoices" } });
    await press(field, "Enter");
    expect(await titleOf(api, task.id)).toBe("March invoices");
    await waitFor(() =>
      expect(document.activeElement).toBe(within(header()).getByText(/invoices\.pdf, outside any project/)),
    );
  });
});

describe("renaming a task in Recent", () => {
  it("opens the task on the first click and renames the row in place on the double-click", async () => {
    const { api, task } = await setup();
    const row = recentRow();
    await doubleClick(row);
    // The task is open, as a single click leaves it, and only the sidebar's row is a field.
    expect(await screen.findByRole("heading", { level: 1, name: "Write a proposal" })).toBeTruthy();
    expect(within(header()).queryByRole("textbox")).toBeNull();
    const field = within(sidebar()).getByRole("textbox", { name: "Rename" });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: "Alpi proposal" } });
    await press(field, "Enter");
    expect(await within(sidebar()).findByRole("button", { name: "Options for Alpi proposal" })).toBeTruthy();
    expect(await titleOf(api, task.id)).toBe("Alpi proposal");
    await waitFor(() =>
      expect(document.activeElement).toBe(within(sidebar()).getByRole("button", { name: /^Alpi proposal/ })),
    );
  });

  it("keeps the old title on Escape", async () => {
    const { api, task } = await setup();
    await doubleClick(recentRow());
    const field = within(sidebar()).getByRole("textbox", { name: "Rename" });
    fireEvent.change(field, { target: { value: "Something else" } });
    await press(field, "Escape");
    expect(within(sidebar()).queryByRole("textbox")).toBeNull();
    expect(await titleOf(api, task.id)).toBe("Write a proposal");
    await waitFor(() => expect(document.activeElement).toBe(recentRow()));
  });

  it("puts the focus back on the row after Rename in its menu", async () => {
    const { api, task } = await setup();
    api.pickInMenu("rename");
    await click("Options for Write a proposal");
    const field = await within(sidebar()).findByRole("textbox", { name: "Rename" });
    fireEvent.change(field, { target: { value: "Alpi proposal" } });
    await press(field, "Enter");
    expect(await titleOf(api, task.id)).toBe("Alpi proposal");
    await waitFor(() =>
      expect(document.activeElement).toBe(within(sidebar()).getByRole("button", { name: /^Alpi proposal/ })),
    );
  });
});

describe("renaming a title made from a long brief", () => {
  // The title the main process makes from a brief longer than 60 characters: cut at a word, with "…" after it.
  const cut = "Replace the file letter.txt with a new version: one that…";

  it("starts the field without the …, and keeps the title as it was when nothing is edited", async () => {
    const { api, task } = await setup();
    await api.tasks.rename(task.id, cut);
    const row = await within(sidebar()).findByRole("button", { name: /^Replace the file/ });
    await doubleClick(row);
    const field = within(sidebar()).getByRole("textbox", { name: "Rename" }) as HTMLInputElement;
    expect(field.value).toBe("Replace the file letter.txt with a new version: one that");
    await press(field, "Enter");
    expect(await titleOf(api, task.id)).toBe(cut);
  });

  it("saves an edit to part of it without the …", async () => {
    const { api, task } = await setup();
    await api.tasks.rename(task.id, cut);
    await doubleClick(await within(sidebar()).findByRole("button", { name: /^Replace the file/ }));
    const field = within(sidebar()).getByRole("textbox", { name: "Rename" }) as HTMLInputElement;
    fireEvent.change(field, { target: { value: field.value.replace("letter.txt", "lettera.txt") } });
    await press(field, "Enter");
    expect(await titleOf(api, task.id)).toBe("Replace the file lettera.txt with a new version: one that");
  });
});

describe("the task menu in a project's list", () => {
  const onProject = async () => {
    const ctx = await setup();
    await click("Projects");
    await click(/^Alpi/);
    await screen.findByRole("heading", { level: 1, name: "Alpi" });
    const row = document.querySelector(".proj .item") as HTMLElement;
    return { ...ctx, row };
  };

  it("opens on right-click, and Rename turns the row's title into a field", async () => {
    const { api, task, row } = await onProject();
    api.pickInMenu("rename");
    await act(async () => {
      fireEvent.contextMenu(row);
    });
    const field = (await screen.findByRole("textbox", { name: "Rename" })) as HTMLInputElement;
    expect(field.closest(".proj .item")).toBeTruthy();
    expect(field.value).toBe("Write a proposal");
    fireEvent.change(field, { target: { value: "Alpi proposal" } });
    await press(field, "Enter");
    expect(await titleOf(api, task.id)).toBe("Alpi proposal");
    expect(within(document.querySelector(".proj") as HTMLElement).getByText("Alpi proposal")).toBeTruthy();
    // Still on the project's page: the menu doesn't open the task.
    expect(screen.getByRole("heading", { level: 1, name: "Alpi" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector(".proj .item")));
  });

  it("carries out the menu's other items, such as Show in folder", async () => {
    const { api, task, row } = await onProject();
    const revealed: string[] = [];
    api.tasks.reveal = async (id) => {
      revealed.push(id);
    };
    api.pickInMenu("reveal");
    await act(async () => {
      fireEvent.contextMenu(row);
    });
    expect(revealed).toEqual([task.id]);
  });

  it("keeps opening the task on a double-click, without renaming it", async () => {
    const { row } = await onProject();
    await doubleClick(row);
    expect(await screen.findByRole("heading", { level: 1, name: "Write a proposal" })).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "Rename" })).toBeNull();
  });
});
