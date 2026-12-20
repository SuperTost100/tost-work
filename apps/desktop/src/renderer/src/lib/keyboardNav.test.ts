import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { keepTabInDialogs, trackKeyboardNav } from "./keyboardNav";

const marked = () => "keys" in document.documentElement.dataset;
const key = (init: KeyboardEventInit) =>
  document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));

describe("focus rings follow keyboard moves", () => {
  let stop = () => {};
  afterEach(() => stop());

  it("turns on with Tab or an arrow key, and off with the next click", () => {
    stop = trackKeyboardNav();
    key({ key: "Tab" });
    expect(marked()).toBe(true);
    document.dispatchEvent(new Event("pointerdown"));
    expect(marked()).toBe(false);
    key({ key: "ArrowDown" });
    expect(marked()).toBe(true);
  });

  it("stays off for Shift on its own, typing and shortcuts", () => {
    stop = trackKeyboardNav();
    for (const init of [
      { key: "Shift" },
      { key: "a" },
      { key: "Enter" },
      { key: "Tab", metaKey: true },
      { key: "ArrowLeft", ctrlKey: true },
    ])
      key(init);
    expect(marked()).toBe(false);
  });
});

describe("Tab inside a dialog", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    document.body.innerHTML = "";
  });

  /** Where Tab and Shift+Tab land from each stop, as `from>to`, when the handler moves focus. */
  const wraps = () => {
    const ids = [...document.querySelectorAll<HTMLElement>("[id]")];
    const moved: string[] = [];
    for (const shiftKey of [false, true])
      for (const el of ids) {
        el.focus();
        if (document.activeElement !== el) continue;
        fireEvent.keyDown(el, { key: "Tab", shiftKey });
        if (document.activeElement !== el) moved.push(`${shiftKey ? "-" : "+"}${el.id}>${document.activeElement?.id}`);
      }
    return moved;
  };

  it("counts an editor as a stop, as Chromium does, but not its inside or a read-only part", () => {
    stop = keepTabInDialogs();
    document.body.innerHTML = `<div role="dialog">
      <div id="editor" contenteditable="true"><p id="line" tabindex="-1">text</p>
        <span contenteditable="false"><span id="island" contenteditable="TRUE">x</span></span></div>
      <div id="plain" contenteditable="plaintext-only">x</div>
      <div contenteditable="false">x</div><div contenteditable="bogus">x</div>
      <div id="blank" contenteditable tabindex="">x</div>
      <div contenteditable tabindex="-1">x</div>
      <button id="last">Done</button></div>`;
    expect(wraps()).toEqual(["+last>editor", "-editor>last"]);
  });

  it("counts a box that scrolls only when nothing inside it is a stop", () => {
    stop = keepTabInDialogs();
    document.body.innerHTML = `<div role="dialog">
      <button id="first">One</button>
      <div id="scroller" style="overflow-y: auto"><p tabindex="-1">long</p><button disabled>Off</button></div>
      <div id="holder" style="overflow: auto"><a id="link" href="#x">link</a></div>
      <div id="clipped" style="overflow: hidden">long</div></div>`;
    for (const id of ["scroller", "holder", "clipped"]) {
      const box = document.getElementById(id);
      if (box) Object.defineProperty(box, "scrollHeight", { value: 500 });
    }
    expect(wraps()).toEqual(["+link>first", "-first>link"]);
    // Without the link, the first box is the last stop. jsdom can't focus a box without a tabindex, so this checks
    // only whether the handler steps in: not on Tab from One, which goes on to the box, but on Shift+Tab.
    document.getElementById("holder")?.remove();
    const first = document.getElementById("first");
    if (!first) throw new Error("no first button");
    first.focus();
    expect(fireEvent.keyDown(first, { key: "Tab" })).toBe(true);
    expect(fireEvent.keyDown(first, { key: "Tab", shiftKey: true })).toBe(false);
  });
});
