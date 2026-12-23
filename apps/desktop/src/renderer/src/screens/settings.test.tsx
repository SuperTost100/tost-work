import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { write } from "@/testing";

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

  it("keeps Ask fewer questions off until the user turns it on, on its own page", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await click("Settings");
    await click("Tasks and files");
    expect((await api.settings.get()).fewerQuestions).toBe(false);
    await click("Ask fewer questions", "switch");
    expect((await api.settings.get()).fewerQuestions).toBe(true);
    expect(screen.getByRole("switch", { name: "Ask fewer questions" }).getAttribute("aria-checked")).toBe("true");
  });

  it("shows the space earlier versions take, frees it after a card, and saves the two limits", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    // Two tasks with a copy each; the first is checked, so its copy can go.
    for (const [id, name] of [
      ["t1", "Listino.xlsx"],
      ["t2", "Note.docx"],
    ] as const) {
      await act(async () => {
        await api.tasks.start({ projectId: null, brief: "Update the list" });
      });
      act(() => {
        const copy = { path: `/tmp/${name}`, copy: `/k/${id}`, at: "t", reason: "overwrite" as const };
        api.emit(id, { type: "kept", copy, kind: "update" });
        api.emit(id, { type: "withdrawn", id: "" });
        api.emit(id, { type: "stopped" });
        if (id === "t2") api.emit(id, { type: "done" });
      });
    }
    await click("Settings");
    await click("Tasks and files");
    const page = screen.getByRole("region", { name: "Tasks and files" });
    expect(await within(page).findByText("0.2 GB of 5 GB · 2 versions of 2 tasks")).toBeTruthy();
    await click("1 GB", "radio");
    await click("1 year", "radio");
    expect(await api.settings.get()).toMatchObject({ versionsGb: 1, versionsDays: 365 });
    await click("None", "radio");
    await click("Always", "radio");
    expect(await api.settings.get()).toMatchObject({ versionsGb: null, versionsDays: null });
    expect(within(page).getByText("0.2 GB · 2 versions of 2 tasks")).toBeTruthy();

    // A double click counts once, so the card removes what it lists.
    const counts = vi.spyOn(api.files, "versions");
    const freeUp = within(page).getByRole("button", { name: "Free up space…" });
    await act(async () => {
      fireEvent.click(freeUp);
      fireEvent.click(freeUp);
    });
    expect(counts).toHaveBeenCalledTimes(1);
    const card = await screen.findByRole("alertdialog", { name: "Remove the earlier versions?" });
    expect(within(card).getByText(/^This frees 0\.1 GB\./)).toBeTruthy();
    expect(within(card).getByText("1 earlier version of 1 task that isn't open any more")).toBeTruthy();
    expect(within(card).getByText("1 version of 1 task still open, 0.1 GB")).toBeTruthy();
    await click("Remove");
    expect(await within(page).findByText("0.1 GB freed.")).toBeTruthy();
    expect(within(page).getByText("0.1 GB · 1 version of 1 task still open")).toBeTruthy();
    expect(within(page).getByRole("button", { name: "Free up space…" })).toHaveProperty("disabled", true);
    expect((await api.tasks.get("t1"))?.kept?.[0]?.removed).toBe(true);
    expect((await api.tasks.get("t2"))?.kept?.[0]?.removed).toBeUndefined();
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

  it("asks for the sign-in code with a short hint in the app's language, and keeps the page as a link", async () => {
    const url = "https://claude.ai/oauth/authorize?code=true&client_id=abc";
    // Claude Code 2.1.339's prompt, as cli-funnel passes it on.
    const prompt = `If the browser didn't open, visit: ${url}\n\nPaste code here if prompted >`;
    const cases = [
      { language: "en" as const, settings: "Settings", accounts: "AI accounts", signIn: "Sign in to Claude" },
      { language: "it" as const, settings: "Impostazioni", accounts: "Account AI", signIn: "Accedi a Claude" },
    ];
    const hints: string[] = [];
    for (const c of cases) {
      const api = createMemoryApi({ name: "Giulia", setupDone: true, language: c.language });
      const listeners: Parameters<typeof api.account.onSignIn>[0][] = [];
      api.account.onSignIn = (l) => {
        listeners.push(l);
        return () => listeners.splice(listeners.indexOf(l), 1);
      };
      api.account.signIn = async (provider) => {
        for (const l of [...listeners]) {
          l(provider, { type: "link", url });
          l(provider, { type: "code", message: prompt });
        }
      };
      const { unmount } = render(<Root api={api} />);
      await click(c.settings);
      await click(c.accounts);
      await click(c.signIn);
      const field = (await screen.findByRole("textbox", {
        name: c.language === "en" ? "The code from the sign-in page" : "Il codice della pagina di accesso",
      })) as HTMLInputElement;
      expect(field.placeholder).not.toContain("http");
      expect(field.placeholder).not.toContain("Paste code");
      hints.push(field.placeholder);
      const link = screen.getByRole("link", {
        name: c.language === "en" ? "Open the sign-in page" : "Apri la pagina di accesso",
      }) as HTMLAnchorElement;
      expect(link.href).toBe(url);
      unmount();
    }
    expect(hints).toEqual(["Paste the code here", "Incolla qui il codice"]);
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
    await write(await screen.findByLabelText("API key"), "sk-proj-abcdefghijklmnop1234");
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
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await click("Start task");
    const [task] = await api.tasks.list();
    expect(task?.projectId).toBe("p1");
  });

  it("starts the first task in the project made in setup, with quick edit on too", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    render(<Root api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await click("Start task");
    const [task] = await api.tasks.list();
    expect(task?.projectId).toBe("p1");
  });

  it("asks for a project when quick edit is off and there is none", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, sections: { quickEdit: false } });
    render(<Root api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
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
    // The memory API is on Linux, where the icon is in the notification area, not a menu bar.
    expect(
      (within(opens).getByRole("radio", { name: "Only the icon in the notification area" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    await act(async () => {
      fireEvent.click(within(opens).getByText("The window too"));
    });
    expect((await api.settings.get()).loginOpens).toBe("window");
    // The memory API is on Linux, which has a notification area rather than a menu bar.
    await click("Stay in the notification area when you close the window", "switch");
    expect(await api.settings.get()).toMatchObject({ notifications: false, openAtLogin: true, stayInMenuBar: false });
  });

  it("leaves starting at login out of a profile other than the default one, which can't manage it", async () => {
    const api = createMemoryApi();
    api.loginItem = false;
    await api.settings.update({ openAtLogin: true });
    render(<Root api={api} />);
    await click("Settings");
    await click("Notifications and startup");
    expect(await screen.findByRole("switch", { name: "Stay in the notification area when you close the window" }));
    expect(screen.queryByRole("switch", { name: "Open Tost Work when you log in" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "At login, show" })).toBeNull();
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

describe("the Update button of each AI", () => {
  const openAccounts = async () => {
    await click("Settings");
    await click("AI accounts");
  };

  it("shows each AI's program and version, and updates it from one version to the next", async () => {
    const api = createMemoryApi();
    api.setAccount("claude", { version: "2.1.321" });
    let finish = () => {};
    api.updateWith(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ok: true, from: "2.1.321", to: "2.1.325" });
        }),
    );
    render(<Root api={api} />);
    await openAccounts();
    expect(await screen.findByText("Runs through Codex 0.164.0")).toBeTruthy();
    expect(screen.getByText("Runs through Claude Code 2.1.321")).toBeTruthy();

    await click("Update Claude Code");
    expect(await screen.findByText("Updating Claude Code. It takes about a minute.")).toBeTruthy();
    const busy = screen.getByRole("button", { name: "Update Claude Code" });
    expect(busy).toHaveProperty("disabled", true);
    expect(busy.getAttribute("aria-busy")).toBe("true");
    await act(async () => finish());
    expect(await screen.findByText("Claude Code updated from 2.1.321 to 2.1.325")).toBeTruthy();
    expect(api.cliUpdates).toEqual(["claude"]);
    // Codex wasn't touched.
    expect(screen.getByText("Runs through Codex 0.164.0")).toBeTruthy();
  });

  it("says when the program was already the latest version", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await openAccounts();
    await click("Update Codex");
    expect(await screen.findByText("Runs through Codex 0.164.0 · Already the latest version")).toBeTruthy();
  });

  it("doesn't call a version the latest when the version before the update is unknown", async () => {
    const api = createMemoryApi();
    api.updateWith(async () => ({ ok: true, to: "2.1.325" }));
    render(<Root api={api} />);
    await openAccounts();
    await click("Update Claude Code");
    expect(
      await screen.findByText("Claude Code has finished updating · Runs through Claude Code 2.1.325"),
    ).toBeTruthy();
    expect(screen.queryByText(/Already the latest version/)).toBeNull();
  });

  it("says why an update didn't work and what to do, with the command, and tries again", async () => {
    const api = createMemoryApi();
    api.setAccount("claude", { version: "2.1.321" });
    api.updateWith(async () => ({
      ok: false,
      reason: "offline",
      detail: "could not resolve host",
      version: "2.1.321",
    }));
    render(<Root api={api} />);
    await openAccounts();
    await click("Update Claude Code");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "The update didn't work: there's no internet connection. Claude Code stays on 2.1.321. Connect and try again, or update it from Terminal:claude update",
    );
    expect(within(alert).getByText("claude update").tagName).toBe("CODE");

    api.updateWith(async () => ({ ok: true, from: "2.1.321", to: "2.1.325" }));
    await click("Try updating Claude Code again");
    expect(await screen.findByText("Claude Code updated from 2.1.321 to 2.1.325")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the button off while a task is using that AI, and says why", async () => {
    const api = createMemoryApi();
    api.setInUse(["claude"]);
    render(<Root api={api} />);
    await openAccounts();
    expect(
      await screen.findByText(
        "Runs through Claude Code 2.1.310 · A task is using it: you can update it when the task ends.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Update Claude Code" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Update Codex" })).toHaveProperty("disabled", false);

    await act(async () => api.setInUse([]));
    expect(screen.getByRole("button", { name: "Update Claude Code" })).toHaveProperty("disabled", false);
    expect(screen.getByText("Runs through Claude Code 2.1.310")).toBeTruthy();
  });

  it("speaks Italian", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true, language: "it" });
    api.setAccount("claude", { version: "2.1.325" });
    render(<Root api={api} />);
    await click("Impostazioni");
    await click("Account AI");
    expect(await screen.findByText("Tramite Claude Code 2.1.325")).toBeTruthy();
    await click("Aggiorna Claude Code");
    expect(await screen.findByText("Tramite Claude Code 2.1.325 · È già l'ultima versione")).toBeTruthy();
  });
});

describe("a task Claude Code is too old for", () => {
  it("opens AI accounts at Claude's Update button", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const task = await api.tasks.start({
      projectId: null,
      brief: "Write a proposal",
      attachments: [],
      pick: { ai: "claude", model: "claude-sonnet-5-5", effort: "high" },
    });
    api.emit(task.id, {
      type: "failed",
      error: "Claude can't work in this folder yet. Update it with the “Update” button in Settings > AI accounts.",
      updateCli: "claude",
    });
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await act(async () => {
      api.openFromOutside(task.id);
    });
    await screen.findByText(/Claude can't work in this folder yet/);
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
    await click("Open AI accounts");
    expect(await screen.findByRole("heading", { name: "AI accounts" })).toBeTruthy();
    const update = await screen.findByRole("button", { name: "Update Claude Code" });
    expect(document.activeElement).toBe(update);
  });

  it("offers the accounts beside Resume when a task Tost Work closed on can't resume for that reason", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const task = await api.tasks.start({
      projectId: null,
      brief: "Write a proposal",
      attachments: [],
      pick: { ai: "claude", model: "claude-sonnet-5-5", effort: "high" },
    });
    api.emit(task.id, { type: "stopped" });
    // As the runner saves it: still stopped and resumable, with the way to the Update button.
    Object.assign((await api.tasks.get(task.id)) as object, {
      interrupted: true,
      error: "Claude can't work in this folder yet. Update it with the “Update” button in Settings > AI accounts.",
      updateCli: "claude",
    });
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await act(async () => {
      api.openFromOutside(task.id);
    });
    await screen.findByText(/Claude can't work in this folder yet/);
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
    await click("Open AI accounts");
    expect(await screen.findByRole("button", { name: "Update Claude Code" })).toBeTruthy();
  });
});
