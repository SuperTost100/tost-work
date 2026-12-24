import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CHANGELOG, stageOf, versionLabel } from "@/lib/changelog";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";

const click = async (name: string | RegExp) => {
  const target = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(target);
  });
};

const aboutPage = async (api = createMemoryApi()) => {
  render(<Root api={api} />);
  await click("Settings");
  // The last item in Settings' own list, as in the mockup.
  const nav = screen.getByRole("navigation", { name: "Settings" });
  expect(within(nav).getAllByRole("button").at(-1)?.textContent).toBe("About");
  await act(async () => {
    fireEvent.click(within(nav).getByRole("button", { name: "About" }));
  });
};

describe("About", () => {
  it("is reached from Settings, under the crumb Settings / About", async () => {
    await aboutPage();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Tost WorkAI that works on your files");
    const crumb = screen.getByRole("navigation", { name: "About" });
    expect(crumb.textContent).toBe("Settings/About");
    expect(within(crumb).getByText("About").getAttribute("aria-current")).toBe("page");
    expect(screen.getByText(`${versionLabel(__APP_VERSION__)} · build ${__APP_BUILD__}`)).toBeTruthy();
    // Back to Settings through the crumb.
    await act(async () => {
      fireEvent.click(within(crumb).getByRole("button", { name: "Settings" }));
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Level and sections");
  });

  it("has What's new in Settings' list, just above About", async () => {
    render(<Root api={createMemoryApi()} />);
    await click("Settings");
    const nav = screen.getByRole("navigation", { name: "Settings" });
    expect(within(nav).getAllByRole("button").at(-2)?.textContent).toBe("What's new");
    await act(async () => {
      fireEvent.click(within(nav).getByRole("button", { name: "What's new" }));
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("What's new");
  });

  it("opens from the app menu", async () => {
    const api = createMemoryApi();
    render(<Root api={api} />);
    await screen.findByRole("button", { name: "Start task" });
    await act(async () => {});
    await act(async () => {
      api.pressMenu("about");
    });
    expect(screen.getByRole("link", { name: /tost\.one/ })).toBeTruthy();
  });

  it("links out to the site, the code and a prefilled GitHub issue, which open in the browser", async () => {
    await aboutPage();
    const link = (name: RegExp) => screen.getByRole("link", { name }) as HTMLAnchorElement;
    expect(link(/tost\.one/).href).toBe("https://tost.one/");
    expect(link(/Source code on GitHub · MIT licence/).href).toBe("https://github.com/SuperTost100/tost-work");
    const feedback = new URL(link(/Send feedback/).href);
    expect(`${feedback.origin}${feedback.pathname}`).toBe("https://github.com/SuperTost100/tost-work/issues/new");
    expect(feedback.searchParams.get("title")).toBe("");
    expect(feedback.searchParams.get("body")).toBe(
      `Tost Work ${__APP_VERSION__} (build ${__APP_BUILD__})\nOS: Linux\nLanguage: English\n\n`,
    );
    for (const name of [/tost\.one/, /Source code/, /Send feedback/]) {
      expect(link(name).target).toBe("_blank");
      expect(link(name).rel).toContain("noreferrer");
    }
  });

  it("shows what's new for each version up to this one, in the interface's language", async () => {
    await aboutPage();
    await click(`What's new in ${versionLabel(__APP_VERSION__)}`);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("What's new");
    // This version first, then only versions of its stage, with its own changes. Hiding a newer entry or another
    // stage is checked in changelog.test.ts, so this test doesn't change with every release.
    const versions = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(versions[0]).toBe(versionLabel(__APP_VERSION__));
    const stage = stageOf(__APP_VERSION__);
    for (const v of versions) expect(stageOf((v ?? "").replace(" ", "-"))).toBe(stage);
    const first = CHANGELOG.find((e) => e.version === __APP_VERSION__)?.items.en[0] ?? "";
    expect(screen.getByText(/^\*\*(.+?)\*\*/.exec(first)?.[1] ?? first)).toBeTruthy();
    // Back to About through the crumb.
    await act(async () => {
      fireEvent.click(within(screen.getByRole("navigation", { name: "About" })).getByRole("button", { name: "About" }));
    });
    expect(screen.getByRole("link", { name: /tost\.one/ })).toBeTruthy();
  });

  it("speaks Italian when the app does", async () => {
    const api = createMemoryApi();
    await api.settings.update({ language: "it" });
    render(<Root api={api} />);
    await click("Impostazioni");
    await click("Informazioni");
    expect(screen.getByText(/Un'app gratuita e open source di Tommaso Barbera/)).toBeTruthy();
    const feedback = new URL((screen.getByRole("link", { name: /Invia feedback/ }) as HTMLAnchorElement).href);
    expect(feedback.searchParams.get("body")).toContain("Language: Italian");
    await click(/Novità della versione/);
    // This version's first change, in Italian, so the test doesn't change with every release.
    const first = CHANGELOG.find((e) => e.version === __APP_VERSION__)?.items.it[0] ?? "";
    expect(screen.getByText(/^\*\*(.+?)\*\*/.exec(first)?.[1] ?? first)).toBeTruthy();
  });

  it("lists the fonts, the icons and the npm packages with their licences", async () => {
    await aboutPage();
    await click("Credits and licences");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Credits and licences");
    const row = (name: string) => screen.getByText(name).closest(".srow") as HTMLElement;
    expect(within(row("Schibsted Grotesk")).getByText("SIL OFL 1.1")).toBeTruthy();
    expect(within(row("IBM Plex Mono")).getByText("SIL OFL 1.1")).toBeTruthy();
    expect(within(row("MingCute icons")).getByText("Apache-2.0")).toBeTruthy();
    // Generated from the app's package.json, not typed in.
    expect(within(row("zod")).getByText("MIT")).toBeTruthy();
    expect(within(row("jszip")).getByText(/MIT/)).toBeTruthy();
  });

  it("opens the file with the licence texts, and says so when it can't", async () => {
    const api = createMemoryApi();
    await aboutPage(api);
    await click("Credits and licences");
    await click("Open");
    expect(api.licensesOpened).toBe(1);

    api.openLicenses = async () => {
      throw new Error("ENOENT: no such file");
    };
    await click("Open");
    expect((await screen.findByRole("alert")).textContent).toContain("ENOENT");
  });

  it("shows the terms of use and the privacy notice in the app's language, with links that leave the app", async () => {
    await aboutPage();
    await click("Terms of use");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Terms of use");
    expect(screen.getByRole("navigation", { name: "About" }).textContent).toBe("Settings/About/Terms of use");
    const repo = screen.getByRole("link", { name: "github.com/SuperTost100/tost-work" });
    expect(repo.getAttribute("target")).toBe("_blank");
    await act(async () => {
      fireEvent.click(within(screen.getByRole("navigation", { name: "About" })).getByRole("button", { name: "About" }));
    });
    await click("Privacy notice");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Privacy notice");
    expect(screen.getByRole("link", { name: "Anthropic privacy policy" }).getAttribute("target")).toBe("_blank");
  });

  it("shows the Italian terms when the app speaks Italian", async () => {
    const api = createMemoryApi();
    await api.settings.update({ language: "it" });
    render(<Root api={api} />);
    await click("Impostazioni");
    await click("Informazioni");
    await click("Termini d'uso");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Termini d'uso");
    expect(screen.getByText(/In caso di difformità prevale la versione italiana/)).toBeTruthy();
  });
});
