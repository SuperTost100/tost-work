import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";

const FOLDER = "/home/giulia/Alpi";
const RENAMED = "/home/giulia/Alpi 2026";

// Find first, then act: waiting inside act holds back the updates the wait is for.
const click = async (name: string | RegExp) => {
  const target = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(target);
  });
};

/** The page of a project named Alpi, with its folder renamed on disk when `gone`. */
const setup = async ({ gone = false, language = "en" as "en" | "it" } = {}) => {
  const api = createMemoryApi({ name: "Giulia", level: "intermediate", setupDone: true, welcomed: __APP_VERSION__ });
  const project = await api.projects.create({ name: "Alpi", folder: FOLDER });
  if (gone) api.missingFolders.add(FOLDER);
  await api.settings.update({ language });
  // Root reads the settings, language included, as the app does.
  render(<Root api={api} />);
  await click(language === "it" ? "Progetti" : "Projects");
  await click(/^Alpi/);
  return { api, project };
};

/** The folder row's live region, which holds the warning while the folder is gone. */
const status = () => {
  const row = screen.getByText(/^(Folder|Cartella)$/, { selector: ".k" }).closest(".setrow");
  if (!(row instanceof HTMLElement)) throw new Error("No folder row");
  return within(row).getByRole("status");
};

afterEach(() => vi.restoreAllMocks());

describe("the project page's folder row", () => {
  it("shows the folder as it always did while it's there, with no warning and no button", async () => {
    await setup();
    expect(await screen.findByText(FOLDER)).toBeTruthy();
    // The check has answered by now: a settled promise later the row is the same.
    await act(async () => {});
    expect(status().textContent).toBe("");
    expect(screen.queryByRole("button", { name: "Choose the folder" })).toBeNull();
  });

  it("says the folder isn't found, keeps its path and offers to choose it again", async () => {
    await setup({ gone: true });
    expect(await screen.findByRole("button", { name: "Choose the folder" })).toBeTruthy();
    expect(status().textContent).toBe("Folder not found");
    expect(screen.getByText(FOLDER)).toBeTruthy();
  });

  it("says it in Italian", async () => {
    await setup({ gone: true, language: "it" });
    expect(await screen.findByRole("button", { name: "Scegli la cartella" })).toBeTruthy();
    expect(status().textContent).toBe("Cartella non trovata");
  });

  it("points the project at the folder the user picks, and the row goes back to normal", async () => {
    const { api, project } = await setup({ gone: true });
    const pick = vi.spyOn(api.projects, "pickFolder").mockResolvedValue(RENAMED);
    await click("Choose the folder");
    expect(pick).toHaveBeenCalledOnce();
    expect(await screen.findByText(RENAMED)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Choose the folder" })).toBeNull();
    expect(status().textContent).toBe("");
    // The project is the same one, with only its folder changed.
    expect(await api.projects.list()).toEqual([{ ...project, folder: RENAMED }]);
    // The button the focus was on is gone, so the focus goes to the task box.
    // The box's editor may still be mounting, and takes the focus once it is.
    await waitFor(() => {
      expect(document.activeElement?.closest(".composer")).toBeTruthy();
      expect(document.activeElement?.getAttribute("role")).toBe("textbox");
    });
  });

  it("opens one picker for a double click, and another once it closed", async () => {
    const { api } = await setup({ gone: true });
    let answer: (folder: string | null) => void = () => {};
    const pick = vi.spyOn(api.projects, "pickFolder").mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const button = await screen.findByRole("button", { name: "Choose the folder" });
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(pick).toHaveBeenCalledOnce();
    await act(async () => answer(null));
    await click("Choose the folder");
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it("shows the whole path as a tooltip, since a long one is cut", async () => {
    await setup({ gone: true });
    expect((await screen.findByText(FOLDER)).closest("[title]")?.getAttribute("title")).toBe(FOLDER);
  });

  it("changes nothing when the user cancels the picker", async () => {
    const { api, project } = await setup({ gone: true });
    vi.spyOn(api.projects, "pickFolder").mockResolvedValue(null);
    const update = vi.spyOn(api.projects, "update");
    await click("Choose the folder");
    expect(update).not.toHaveBeenCalled();
    expect(await api.projects.list()).toEqual([project]);
    expect(screen.getByRole("button", { name: "Choose the folder" })).toBeTruthy();
    expect(status().textContent).toBe("Folder not found");
  });

  it("looks again when the window gets the focus back", async () => {
    const { api } = await setup();
    await screen.findByText(FOLDER);
    await act(async () => {});
    expect(screen.queryByRole("button", { name: "Choose the folder" })).toBeNull();
    // Renamed in the file manager while the app was in the background.
    api.missingFolders.add(FOLDER);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findByRole("button", { name: "Choose the folder" })).toBeTruthy();
    // Put back where it was.
    api.missingFolders.delete(FOLDER);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(screen.queryByRole("button", { name: "Choose the folder" })).toBeNull();
    expect(status().textContent).toBe("");
  });

  it("shows the app's sentence when the folder came back before the user picked another", async () => {
    const { api } = await setup({ gone: true });
    vi.spyOn(api.projects, "pickFolder").mockResolvedValue(RENAMED);
    await screen.findByRole("button", { name: "Choose the folder" });
    // The drive was connected again while the picker was open.
    api.missingFolders.delete(FOLDER);
    await click("Choose the folder");
    expect(await screen.findByText(`This project's folder is there again: ${FOLDER}. Nothing changed.`)).toBeTruthy();
    expect((await api.projects.list())[0]?.folder).toBe(FOLDER);
  });
});
