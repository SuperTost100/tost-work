import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { write } from "@/testing";

const press = async (api: ReturnType<typeof createMemoryApi>, action: Parameters<typeof api.pressMenu>[0]) => {
  // Let React finish its effects first: the window subscribes to the menu in one, and on a slow machine a press could
  // otherwise arrive before anyone listens.
  await act(async () => {});
  await act(async () => {
    api.pressMenu(action);
  });
};

describe("the menu bar", () => {
  it("opens Settings, New project and a new task", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await press(api, "settings");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Level and sections");
    await press(api, "new-task");
    expect(await screen.findByRole("button", { name: "Start task" })).toBeTruthy();
    await press(api, "new-project");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("puts the caret in the task box on New task, once its editor has started", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await press(api, "settings");
    // In the app the next frame can come before the new box's editor has started. Here it comes at once, before Home
    // is even on screen.
    const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
      run(0);
      return 0;
    });
    await press(api, "new-task");
    frame.mockRestore();
    const box = await screen.findByRole("textbox", { name: /Describe what you need/ });
    await waitFor(() => expect(box.getAttribute("contenteditable")).toBe("true"));
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it("sends the brief, then stops, renames and shows the open task", async () => {
    const api = createMemoryApi();
    const revealed: string[] = [];
    api.tasks.reveal = async (id) => {
      revealed.push(id);
    };
    render(<Root api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await press(api, "send");
    const [task] = await api.tasks.list();
    expect(task?.title).toBe("Write a proposal");

    await press(api, "rename");
    expect(screen.getByRole("textbox", { name: "Rename" })).toBeTruthy();
    expect(api.menuStateNow()).toEqual({ task: true, running: true });
    await press(api, "reveal");
    expect(revealed).toEqual([task?.id]);
    await press(api, "stop");
    expect((await api.tasks.get(task?.id ?? ""))?.status).toBe("stopped");
  });

  it("selects the newest file the task made when showing it in the folder", async () => {
    const api = createMemoryApi();
    const shown: string[] = [];
    api.files.reveal = async (_id, path) => {
      shown.push(path);
    };
    render(<Root api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await press(api, "send");
    const [task] = await api.tasks.list();
    await act(async () => {
      api.emit(task?.id ?? "", { type: "file", change: { path: "/w/notes.docx", kind: "add", role: "made" } });
      api.emit(task?.id ?? "", { type: "file", change: { path: "/w/brief.pdf", kind: "update", role: "used" } });
    });
    await press(api, "reveal");
    expect(shown).toEqual(["/w/notes.docx"]);
  });

  it("renames a recent task in its own header while the sidebar is hidden", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, sidebarHidden: true });
    render(<Root api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await press(api, "send");
    await press(api, "rename");
    expect(screen.getByRole("textbox", { name: "Rename" })).toBeTruthy();
  });

  it("renames a task Recent doesn't show, in its own header", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    for (let i = 1; i <= 9; i++) await api.tasks.start({ projectId: project.id, brief: `Draft ${i}`, attachments: [] });
    render(<Root api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Projects" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Proposals/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Draft 1(?!\d)/ }));
    await press(api, "rename");
    const field = screen.getByRole("textbox", { name: "Rename" });
    await write(field, "First draft");
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    const tasks = await api.tasks.list();
    expect(tasks.find((t) => t.brief === "Draft 1")?.title).toBe("First draft");
  });

  it("puts a picked file in the task box for a quick edit", async () => {
    const api = createMemoryApi();
    api.files.pick = async () => ["/home/giulia/Contract.docx"];
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await press(api, "quick-edit");
    expect(await screen.findByText("Contract.docx")).toBeTruthy();
  });

  it("puts the task box back on its project once the quick edit has started", async () => {
    const api = createMemoryApi();
    await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
    api.files.pick = async () => ["/home/giulia/Contract.docx"];
    render(<Root api={api} />);
    const picker = async () => (await screen.findByRole("button", { name: "Start task" })).closest("main");
    // The user picks Ferraris, then opens a quick edit from the menu: the box goes to No project for it.
    fireEvent.click(await screen.findByRole("button", { name: "Alpi" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ferraris" }));
    await press(api, "quick-edit");
    expect(await screen.findByText("Contract.docx")).toBeTruthy();
    expect(within((await picker()) as HTMLElement).getByRole("button", { name: "No project" })).toBeTruthy();
    await write(await screen.findByRole("textbox"), "Fix the dates");
    await press(api, "send");
    const quick = (await api.tasks.list()).find((x) => x.title === "Fix the dates");
    expect(quick?.projectId).toBeNull();

    // The next new task starts in Ferraris again, not outside the projects.
    await press(api, "new-task");
    expect(within((await picker()) as HTMLElement).getByRole("button", { name: "Ferraris" })).toBeTruthy();
    await write(await screen.findByRole("textbox"), "Write a greeting");
    await press(api, "send");
    const next = (await api.tasks.list()).find((x) => x.title === "Write a greeting");
    expect(next?.projectId).toBe(ferraris.id);
  });

  it("doesn't put the task box back on a project removed while the file picker was open", async () => {
    const api = createMemoryApi();
    await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
    let pickDone: (paths: string[]) => void = () => {};
    api.files.pick = () => new Promise((done) => (pickDone = done));
    render(<Root api={api} />);
    const picker = async () => (await screen.findByRole("button", { name: "Start task" })).closest("main");
    fireEvent.click(await screen.findByRole("button", { name: "Alpi" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ferraris" }));
    // The user removes Ferraris while the file picker is open, then picks the file.
    await press(api, "quick-edit");
    fireEvent.click(await screen.findByRole("button", { name: "Projects" }));
    api.pickInProjectMenu("remove");
    fireEvent.click(await screen.findByRole("button", { name: "Options for Ferraris" }));
    const card = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Remove" }));
    });
    await waitFor(async () => expect((await api.projects.list()).map((p) => p.name)).toEqual(["Alpi"]));
    await act(async () => pickDone(["/home/giulia/Contract.docx"]));
    expect(await screen.findByText("Contract.docx")).toBeTruthy();
    await write(await screen.findByRole("textbox"), "Fix the dates");
    await press(api, "send");
    await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Fix the dates")).toBe(true));

    // The next task doesn't go to the removed project, which the app would refuse.
    await press(api, "new-task");
    await picker();
    await write(await screen.findByRole("textbox"), "Write a greeting");
    await press(api, "send");
    await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Write a greeting")).toBe(true));
    const next = (await api.tasks.list()).find((x) => x.title === "Write a greeting");
    expect(next?.projectId).not.toBe(ferraris.id);
  });

  it("doesn't put the task box back on a project removed while the quick edit was starting", async () => {
    const api = createMemoryApi();
    await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
    api.files.pick = async () => ["/home/giulia/Contract.docx"];
    const startNow = api.tasks.start;
    let letStart: () => void = () => {};
    api.tasks.start = (input) => new Promise((done) => (letStart = () => done(startNow(input))));
    render(<Root api={api} />);
    const picker = async () => (await screen.findByRole("button", { name: "Start task" })).closest("main");
    fireEvent.click(await screen.findByRole("button", { name: "Alpi" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ferraris" }));
    await press(api, "quick-edit");
    expect(await screen.findByText("Contract.docx")).toBeTruthy();
    await write(await screen.findByRole("textbox"), "Fix the dates");
    await press(api, "send");
    // The user removes Ferraris before the quick edit has finished starting.
    fireEvent.click(await screen.findByRole("button", { name: "Projects" }));
    api.pickInProjectMenu("remove");
    fireEvent.click(await screen.findByRole("button", { name: "Options for Ferraris" }));
    const card = await screen.findByRole("alertdialog");
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "Remove" }));
    });
    await waitFor(async () => expect((await api.projects.list()).map((p) => p.name)).toEqual(["Alpi"]));
    await act(async () => letStart());
    await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Fix the dates")).toBe(true));
    api.tasks.start = startNow;

    await press(api, "new-task");
    await picker();
    await write(await screen.findByRole("textbox"), "Write a greeting");
    await press(api, "send");
    await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Write a greeting")).toBe(true));
    const next = (await api.tasks.list()).find((x) => x.title === "Write a greeting");
    expect(next?.projectId).not.toBe(ferraris.id);
  });

  it("puts the task box back on its project after a second quick edit opened while the first was starting", async () => {
    const api = createMemoryApi();
    await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
    let pickDone: (paths: string[]) => void = () => {};
    api.files.pick = async () => ["/home/giulia/Contract.docx"];
    const startNow = api.tasks.start;
    let letStart: () => void = () => {};
    api.tasks.start = (input) => new Promise((done) => (letStart = () => done(startNow(input))));
    render(<Root api={api} />);
    const picker = async () => (await screen.findByRole("button", { name: "Start task" })).closest("main");
    fireEvent.click(await screen.findByRole("button", { name: "Alpi" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ferraris" }));
    await press(api, "quick-edit");
    expect(await screen.findByText("Contract.docx")).toBeTruthy();
    await write(await screen.findByRole("textbox"), "Fix the dates");
    await press(api, "send");
    // While the first quick edit is still starting, the user opens a second one and picks its file only after the
    // first has started.
    api.files.pick = () => new Promise((done) => (pickDone = done));
    await press(api, "quick-edit");
    await act(async () => letStart());
    await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Fix the dates")).toBe(true));
    api.tasks.start = startNow;
    await act(async () => pickDone(["/home/giulia/Offer.docx"]));
    expect(await screen.findByText("Offer.docx")).toBeTruthy();
    await write(await screen.findByRole("textbox"), "Fix the prices");
    await press(api, "send");
    await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Fix the prices")).toBe(true));

    // The next new task starts in Ferraris again.
    await press(api, "new-task");
    expect(within((await picker()) as HTMLElement).getByRole("button", { name: "Ferraris" })).toBeTruthy();
    await write(await screen.findByRole("textbox"), "Write a greeting");
    await press(api, "send");
    await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Write a greeting")).toBe(true));
    const next = (await api.tasks.list()).find((x) => x.title === "Write a greeting");
    expect(next?.projectId).toBe(ferraris.id);
  });

  for (const how of ["started", "saved for later"] as const)
    it(`keeps a second quick edit on No project when the first one, ${how}, finishes after it opened`, async () => {
      // Save for later is on the box from Intermediate, with the board.
      const api = createMemoryApi({
        name: "Giulia",
        setupDone: true,
        welcomed: __APP_VERSION__,
        level: "intermediate",
      });
      await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
      await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
      api.files.pick = async () => ["/home/giulia/Contract.docx"];
      const startNow = api.tasks.start;
      const saveNow = api.tasks.saveForLater;
      let finish: () => void = () => {};
      if (how === "started") api.tasks.start = (input) => new Promise((done) => (finish = () => done(startNow(input))));
      else api.tasks.saveForLater = (input) => new Promise((done) => (finish = () => done(saveNow(input))));
      render(<Root api={api} />);
      const picker = async () => (await screen.findByRole("button", { name: "Start task" })).closest("main");
      fireEvent.click(await screen.findByRole("button", { name: "Alpi" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "Ferraris" }));
      await press(api, "quick-edit");
      expect(await screen.findByText("Contract.docx")).toBeTruthy();
      await write(await screen.findByRole("textbox"), "Fix the dates");
      if (how === "started") await press(api, "send");
      else fireEvent.click(await screen.findByRole("button", { name: "Save for later" }));
      // The second quick edit has its file before the first has finished.
      api.files.pick = async () => ["/home/giulia/Offer.docx"];
      await press(api, "quick-edit");
      expect(await screen.findByText("Offer.docx")).toBeTruthy();
      await act(async () => finish());
      await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Fix the dates")).toBe(true));
      api.tasks.start = startNow;
      api.tasks.saveForLater = saveNow;
      // A started task opens, so the user goes back to the box.
      await press(api, "new-task");
      expect(within((await picker()) as HTMLElement).getByRole("button", { name: "No project" })).toBeTruthy();
      await write(await screen.findByRole("textbox"), "Fix the prices");
      await press(api, "send");
      await waitFor(async () => expect((await api.tasks.list()).some((x) => x.title === "Fix the prices")).toBe(true));
      expect((await api.tasks.list()).find((x) => x.title === "Fix the prices")?.projectId).toBeNull();

      // Then the box goes back to Ferraris.
      await press(api, "new-task");
      expect(within((await picker()) as HTMLElement).getByRole("button", { name: "Ferraris" })).toBeTruthy();
    });

  it("keeps No project when the user picks it in the task box", async () => {
    const api = createMemoryApi();
    await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    render(<Root api={api} />);
    fireEvent.click(await screen.findByRole("button", { name: "Alpi" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "No project" }));
    await write(await screen.findByRole("textbox"), "Fix the dates");
    await press(api, "send");
    await press(api, "new-task");
    expect(await screen.findByRole("button", { name: "No project" })).toBeTruthy();
  });

  it("follows settings changed from the menu, such as the theme", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await act(async () => api.changeSettings({ theme: "dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
