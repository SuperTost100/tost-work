import { act, fireEvent, waitFor } from "@testing-library/react";

/**
 * For the screen tests: writes `text` in a text field in place of what it holds. A plain field takes it as a change. The
 * task box's formatted text takes it as a paste over all of its text, once its editor has started, as a user would
 * select everything and paste. An empty `text` empties it.
 */
export async function write(field: HTMLElement, text: string): Promise<void> {
  if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
    fireEvent.change(field, { target: { value: text } });
    return;
  }
  await waitFor(() => {
    if (field.getAttribute("contenteditable") !== "true") throw new Error("The task box's editor hasn't started");
  });
  await act(async () => {
    field.focus();
    fireEvent.keyDown(field, { key: "a", ctrlKey: true });
    if (!text) {
      fireEvent.keyDown(field, { key: "Backspace" });
      return;
    }
    fireEvent.paste(field, {
      clipboardData: { types: ["text/plain"], files: [], getData: (t: string) => (t === "text/plain" ? text : "") },
    });
  });
}

/** The text in a field: a plain field's value, or the task box's text as it shows. */
export const textOf = (field: HTMLElement): string =>
  field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement ? field.value : (field.textContent ?? "");
