import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (name: string | RegExp, role: "button" | "radio" | "switch" = "button") => {
  const target = await screen.findByRole(role, { name });
  await act(async () => {
    fireEvent.click(target);
  });
};

// A section's button in the sidebar, or null when the sidebar doesn't show it.
const nav = (name: string) =>
  within(screen.getByRole("navigation", { name: "Sections" })).queryByRole("button", { name });

describe("settings", () => {
  it("shows the sections of the chosen level, and keeps a section the user turned off", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Settings");
    expect(nav("Jobs")).toBeNull();

    await click(/Intermediate/, "radio");
    expect(nav("Jobs")).toBeTruthy();
    expect(nav("Board")).toBeTruthy();

    await click("Skills", "switch");
    expect(nav("Skills")).toBeNull();
    expect(screen.getByRole("switch", { name: "Skills" }).getAttribute("aria-checked")).toBe("false");

    // Turning the board off right after keeps Skills off: each switch is saved on its own.
    await click("Board", "switch");
    expect(await api.settings.get()).toMatchObject({
      level: "intermediate",
      sections: { skills: false, board: false },
    });
  });

  it("saves the text size and the theme", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Settings");
    await click("Language and appearance");
    await click("Large", "radio");
    await click("Dark", "radio");
    expect(await api.settings.get()).toMatchObject({ textSize: "large", theme: "dark" });
    expect((screen.getByRole("radio", { name: "Dark" }) as HTMLInputElement).checked).toBe(true);
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("says what a task sends at the top of AI accounts and opens the privacy notice, in both languages", async () => {
    const cases = [
      {
        language: "en" as const,
        sends: /A task sends your request and the files it reads to the AI you connect, OpenAI or Anthropic\./,
        link: "Privacy notice",
        close: "Close",
        accounts: "AI accounts",
      },
      {
        language: "it" as const,
        sends: /Un'attività invia la tua richiesta e i file che legge all'AI che colleghi, OpenAI o Anthropic\./,
        link: "Informativa privacy",
        close: "Chiudi",
        accounts: "Account AI",
      },
    ];
    for (const c of cases) {
      const { unmount } = render(
        <Root api={createMemoryApi({ name: "Giulia", setupDone: true, language: c.language })} />,
      );
      await click(c.language === "en" ? "Settings" : "Impostazioni");
      await click(c.accounts);
      const section = screen.getByRole("region", { name: c.accounts });
      expect(within(section).getByText(c.sends)).toBeTruthy();
      await act(async () => {
        fireEvent.click(within(section).getByRole("button", { name: c.link }));
      });
      const dialog = await screen.findByRole("dialog");
      expect(dialog.querySelector("h1")?.textContent).toBe(c.link);
      expect(dialog.textContent).toMatch(/OpenAI/);
      await click(c.close);
      expect(screen.queryByRole("dialog")).toBeNull();
      unmount();
    }
  });

  it("signs in to ChatGPT and out again", async () => {
    render(<Root api={createMemoryApi()} />);
    await click("Settings");
    await click("AI accounts");
    await click("Sign in to ChatGPT");
    expect(await screen.findByText("Connected as giulia@example.com")).toBeTruthy();
    await click("Sign out of ChatGPT");
    expect(await screen.findByRole("button", { name: "Sign in to ChatGPT" })).toBeTruthy();
  });

  it("makes the account signed in last the default, and offers the choice once both are in", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Settings");
    await click("AI accounts");
    expect(screen.queryByRole("radiogroup", { name: "Default AI" })).toBeNull();

    await click("Sign in to Claude");
    expect((await api.settings.get()).defaultAi).toBe("claude");
    await click("Sign in to ChatGPT");
    expect((await api.settings.get()).defaultAi).toBe("chatgpt");

    await click("Claude", "radio");
    expect((await api.settings.get()).defaultAi).toBe("claude");
    // Signing out of the default leaves the choice to the account still signed in.
    await click("Sign out of Claude");
    expect((await api.settings.get()).defaultAi).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Default AI" })).toBeNull();
  });

  it("saves and removes the course key, which joins the default AI choice", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Settings");
    await click("AI accounts");
    await click("Sign in to ChatGPT");
    fireEvent.change(await screen.findByLabelText("API key"), { target: { value: "sk-proj-abcdefghijklmnop1234" } });
    await click("Use key");
    expect(await screen.findByText("OpenAI key ending in 1234")).toBeTruthy();
    expect((await api.settings.get()).defaultAi).toBe("key");
    expect((screen.getByRole("radio", { name: "Course key" }) as HTMLInputElement).checked).toBe(true);

    await click("Remove the course key");
    expect(await api.key.info()).toBeNull();
    expect((await api.settings.get()).defaultAi).toBeNull();
    expect(screen.getByLabelText("API key")).toBeTruthy();
  });

  it("starts tasks in a project when quick edit is off", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, sections: { quickEdit: false } });
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    render(<Root api={api} />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Write a proposal" } });
    await click("Start task");
    const [task] = await api.tasks.list();
    expect(task?.projectId).toBe("p1");
  });

  it("starts the first task in the project made in setup, with quick edit on too", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    render(<Root api={api} />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Write a proposal" } });
    await click("Start task");
    const [task] = await api.tasks.list();
    expect(task?.projectId).toBe("p1");
  });

  it("asks for a project when quick edit is off and there is none", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, sections: { quickEdit: false } });
    render(<Root api={api} />);
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Write a proposal" } });
    await click("Start task");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(await api.tasks.list()).toEqual([]);
  });

  it("sets each kind of notification on its own, and hides them when notifications are off", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Settings");
    await click("Notifications and startup");
    await act(async () => {
      fireEvent.click(within(screen.getByRole("radiogroup", { name: "Didn't work" })).getByText("Quiet"));
    });
    await act(async () => {
      fireEvent.click(within(screen.getByRole("radiogroup", { name: "Finished" })).getByText("Normal"));
    });
    expect((await api.settings.get()).notify).toEqual({ needsYou: "normal", failed: "quiet", done: "normal" });

    await click("Notifications", "switch");
    expect(screen.queryByRole("radiogroup", { name: "Didn't work" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "At login, show" })).toBeNull();
    await click("Open Tost Work when you log in", "switch");
    // Starting at login offers what to show, the icon alone by default.
    const opens = screen.getByRole("radiogroup", { name: "At login, show" });
    expect((within(opens).getByRole("radio", { name: "Only the menu-bar icon" }) as HTMLInputElement).checked).toBe(
      true,
    );
    await act(async () => {
      fireEvent.click(within(opens).getByText("The window too"));
    });
    expect((await api.settings.get()).loginOpens).toBe("window");
    // The memory API is on Linux, which has a notification area rather than a menu bar.
    await click("Stay in the notification area when you close the window", "switch");
    expect(await api.settings.get()).toMatchObject({ notifications: false, openAtLogin: true, stayInMenuBar: false });
  });
});

describe("an AI whose sign-in expired", () => {
  it("fails the task in plain words, and its button opens Settings at the AI, which asks for a new sign-in", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const task = await api.tasks.start({
      projectId: null,
      brief: "Write a proposal",
      attachments: [],
      pick: { ai: "claude", model: "claude-sonnet-5-5", effort: "high" },
    });
    api.emit(task.id, {
      type: "failed",
      error: "Your sign-in to Claude has expired. Sign in again in Settings, then send the task again.",
      signIn: "claude",
    });
    api.account.status = async (provider) =>
      provider === "claude"
        ? { installed: true, version: "2.1.339", loggedIn: false, needsSignIn: true }
        : { installed: true, loggedIn: false };
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await act(async () => {
      api.openFromOutside(task.id);
    });
    await screen.findByText(/Your sign-in to Claude has expired/);
    await click("Open Settings");
    // Settings opens on the AI accounts, where Claude's row says why it asks to sign in.
    expect(await screen.findByRole("heading", { name: "AI accounts" })).toBeTruthy();
    expect(await screen.findByText("Your sign-in has expired. Sign in again to use it in tasks.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign in to Claude" })).toBeTruthy();
  });

  it("keeps any other failure as it was, with no way to Settings", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const task = await api.tasks.start({
      projectId: null,
      brief: "Write a proposal",
      attachments: [],
      pick: undefined,
    });
    api.emit(task.id, { type: "failed", error: "model not found" });
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await act(async () => {
      api.openFromOutside(task.id);
    });
    await screen.findByText("Something went wrong: model not found");
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
  });
});
