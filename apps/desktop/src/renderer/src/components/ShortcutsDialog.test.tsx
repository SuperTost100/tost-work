import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "@/App";
import { createMemoryApi } from "@/lib/memoryApi";
import { textOf, write } from "@/testing";

const slash = { key: "/", code: "Slash", ctrlKey: true };
const italianSlash = { key: "/", code: "Digit7", ctrlKey: true, shiftKey: true };
const card = () => screen.queryByRole("dialog", { name: "Keyboard shortcuts" });

describe("ShortcutsDialog", () => {
  it("opens and closes with Ctrl+/ from the task box, on an Italian keyboard too, and leaves the text and the focus", async () => {
    render(<App api={createMemoryApi()} />);
    const box = await screen.findByRole("textbox");
    await write(box, "Summarise the");
    fireEvent.keyDown(box, slash);
    const open = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    await waitFor(() => expect(open.contains(document.activeElement)).toBe(true));
    fireEvent.keyDown(document.activeElement ?? open, italianSlash);
    await waitFor(() => expect(card()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(textOf(box)).toBe("Summarise the");

    fireEvent.keyDown(box, italianSlash);
    const again = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    fireEvent.keyDown(again, { key: "Escape" });
    await waitFor(() => expect(card()).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  it("opens from Settings, with the keys written for the computer in use", async () => {
    render(<App api={createMemoryApi()} />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(await screen.findByRole("button", { name: "Keyboard shortcuts" }));
    const open = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(open).getByText("New project").closest("div")?.querySelector("dd")?.textContent).toBe("CtrlShiftN");
    expect(within(open).getAllByRole("heading", { level: 3 })).toHaveLength(5);
  });

  it("doesn't open over a question or another dialog", async () => {
    const api = createMemoryApi();
    render(<App api={api} />);
    act(() => void api.askFromMain({ message: "Quit while a task works?", yes: "Quit" }));
    fireEvent.keyDown(await screen.findByRole("alertdialog"), slash);
    expect(card()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(await screen.findByRole("button", { name: "Report a problem" }));
    fireEvent.keyDown(await screen.findByRole("dialog", { name: "Report a problem" }), slash);
    expect(card()).toBeNull();
  });

  it("takes the place of the search, and gives its place to it", async () => {
    render(<App api={createMemoryApi()} />);
    fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
    fireEvent.keyDown(await screen.findByRole("dialog", { name: "Search" }), slash);
    const open = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Search" })).toBeNull());
    fireEvent.keyDown(open, { key: "k", ctrlKey: true });
    await screen.findByRole("dialog", { name: "Search" });
    await waitFor(() => expect(card()).toBeNull());
  });

  it("closes when Ctrl+B hides the sidebar, so the change is seen", async () => {
    render(<App api={createMemoryApi()} />);
    fireEvent.keyDown(document.body, slash);
    const open = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    fireEvent.keyDown(open, { key: "b", ctrlKey: true });
    await waitFor(() => expect(card()).toBeNull());
  });
});
