import type { Editor } from "@milkdown/kit/core";
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { briefPlain } from "../../../shared/briefText";
import { skillText } from "../../../shared/skillChip";
import { MarkdownEditor } from "./MarkdownEditor";
import { wordLists } from "./wordLists";

/** The task box's editor, with what it last sent out and each Enter. */
async function box(value = "") {
  const editor = createRef<Editor>();
  const seen: string[] = [];
  const onEnter = vi.fn();
  const onFiles = vi.fn();
  render(
    <MarkdownEditor
      brief
      value={value}
      label="What should get done?"
      placeholder="What should get done?"
      editorRef={editor}
      onChange={(m) => seen.push(m)}
      onEnter={onEnter}
      onFiles={onFiles}
    />,
  );
  const el = await screen.findByRole("textbox", { name: "What should get done?" });
  await waitFor(() => expect(el.getAttribute("contenteditable")).toBe("true"));
  return { el, editor: () => editor.current, last: () => seen.at(-1), onEnter, onFiles };
}

/** Types the text a key at a time, through the editor's own input handling first, as the keyboard does. */
const type = (editor: Editor | null, text: string) =>
  act(async () => {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.focus();
      for (const key of text) {
        const { from, to } = view.state.selection;
        const typed = () => view.state.tr.insertText(key, from, to);
        if (!view.someProp("handleTextInput", (f) => f(view, from, to, key, typed))) view.dispatch(typed());
      }
    });
  });

/** Selects the words, as a drag over them does, with the text focused. */
const select = (editor: Editor | null, words: string) =>
  act(async () => {
    editor?.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.focus();
      let from = -1;
      view.state.doc.descendants((node, pos) => {
        const at = node.isText ? (node.text ?? "").indexOf(words) : -1;
        if (from < 0 && at >= 0) from = pos + at;
      });
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, from + words.length)));
    });
  });

const key = (el: HTMLElement, init: KeyboardEventInit) =>
  act(async () => {
    fireEvent.keyDown(el, init);
  });

const paste = (el: HTMLElement, data: Record<string, string>, files: File[] = []) =>
  act(async () => {
    fireEvent.paste(el, {
      clipboardData: { types: Object.keys(data), files, getData: (t: string) => data[t] ?? "" },
    });
  });

describe("the task box's editor", () => {
  // jsdom lays nothing out, and the editor measures the selection to scroll it into view.
  beforeAll(() => {
    const none = () =>
      ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    Object.assign(Range.prototype, { getClientRects: none, getBoundingClientRect: () => new DOMRect() });
    Object.assign(Element.prototype, { getClientRects: none });
  });

  it("starts a bulleted list from '- ' at the start of a line", async () => {
    const b = await box();
    await type(b.editor(), "- usare il modello");
    expect(b.el.querySelector("ul li")?.textContent).toBe("usare il modello");
    expect(b.last()).toBe("- usare il modello");
  });

  it("starts a numbered list from '1. '", async () => {
    const n = await box();
    await type(n.editor(), "1. la validità");
    expect(n.el.querySelector("ol li")?.textContent).toBe("la validità");
    expect(n.last()).toBe("1. la validità");
  });

  it("keeps the first number of a list typed from past 1", async () => {
    const n = await box();
    await type(n.editor(), "3. terzo");
    await key(n.el, { key: "Enter", shiftKey: true });
    await type(n.editor(), "quarto");
    expect(n.el.querySelector("ol")?.getAttribute("start")).toBe("3");
    expect(n.last()).toBe("3. terzo\n4. quarto");
  });

  it("keeps the first number of a Word list pasted from past 1", async () => {
    const p = await box();
    const word = (mark: string, text: string) =>
      `<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><span style='mso-list:Ignore'>${mark}<span>&nbsp; </span></span>${text}</p>`;
    await paste(p.el, {
      "text/html": `${word("3.", "terzo")}${word("4.", "quarto")}`,
      "text/plain": "3. terzo\n4. quarto",
    });
    expect(p.last()).toBe("3. terzo\n4. quarto");
  });

  it("starts a list after a Shift+Enter line break, with the line before it left as it is", async () => {
    const b = await box();
    await type(b.editor(), "Ricordati di:");
    await key(b.el, { key: "Enter", shiftKey: true });
    await type(b.editor(), "- usare il modello");
    await key(b.el, { key: "Enter", shiftKey: true });
    await type(b.editor(), "le date");
    expect(b.last()).toBe("Ricordati di:\n\n- usare il modello\n- le date");
    expect(b.el.querySelector("p")?.textContent).toBe("Ricordati di:");
  });

  it("sends on Enter, inside a list too, without splitting the line", async () => {
    const b = await box();
    await type(b.editor(), "- usare il modello");
    await key(b.el, { key: "Enter" });
    expect(b.onEnter).toHaveBeenCalledTimes(1);
    expect(b.el.querySelectorAll("li")).toHaveLength(1);
    // Enter while a word is being composed, as with an accent on a Mac, finishes the word and sends nothing.
    await key(b.el, { key: "Enter", isComposing: true });
    expect(b.onEnter).toHaveBeenCalledTimes(1);
  });

  it("sends on Ctrl+Enter and ⌘+Enter too, which the send button and the Task menu name", async () => {
    const b = await box();
    await type(b.editor(), "Riassumi il verbale");
    await key(b.el, { key: "Enter", ctrlKey: true });
    await key(b.el, { key: "Enter", metaKey: true });
    expect(b.onEnter).toHaveBeenCalledTimes(2);
    expect(b.last()).toBe("Riassumi il verbale");
  });

  it("sends once while the keys are held down", async () => {
    const b = await box();
    await type(b.editor(), "Riassumi il verbale");
    await key(b.el, { key: "Enter", ctrlKey: true });
    await key(b.el, { key: "Enter", ctrlKey: true, repeat: true });
    await key(b.el, { key: "Enter", repeat: true });
    expect(b.onEnter).toHaveBeenCalledTimes(1);
    expect(b.last()).toBe("Riassumi il verbale");
  });

  it("starts a new line on Shift+Enter, written as a plain newline", async () => {
    const b = await box();
    await type(b.editor(), "Prima riga");
    await key(b.el, { key: "Enter", shiftKey: true });
    await type(b.editor(), "seconda");
    expect(b.el.querySelectorAll("br").length).toBeGreaterThan(0);
    expect(b.last()).toBe("Prima riga\nseconda");
    expect(b.onEnter).not.toHaveBeenCalled();
  });

  it("takes an empty item out of the list on Shift+Enter", async () => {
    const b = await box();
    await type(b.editor(), "- uno");
    await key(b.el, { key: "Enter", shiftKey: true });
    await key(b.el, { key: "Enter", shiftKey: true });
    await type(b.editor(), "dopo");
    expect(b.last()).toBe("- uno\n\ndopo");
  });

  it("shows a plain text's line breaks as lines and leaves its text as it was", async () => {
    const b = await box("Riga uno\nRiga due\n\nAltro paragrafo");
    expect(b.el.querySelectorAll("br")).toHaveLength(1);
    expect(b.el.querySelectorAll("p")).toHaveLength(2);
    await act(async () => {
      b.editor()?.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr.insertText("!", view.state.doc.content.size - 1));
      });
    });
    expect(b.last()).toBe("Riga uno\nRiga due\n\nAltro paragrafo!");
  });

  it("has a bubble with bold, italic and the two lists, and nothing else", async () => {
    const b = await box("Prepara l'offerta con i prezzi nuovi");
    await select(b.editor(), "con i prezzi nuovi");
    const bubble = await screen.findByRole("toolbar");
    expect(
      within(bubble)
        .getAllByRole("button")
        .map((x) => x.getAttribute("aria-label")),
    ).toEqual(["Bold", "Italic", "Bulleted list", "Numbered list"]);
    fireEvent.click(within(bubble).getByRole("button", { name: "Bold" }));
    expect(b.last()).toBe("Prepara l'offerta **con i prezzi nuovi**");
    fireEvent.click(within(bubble).getByRole("button", { name: "Bulleted list" }));
    expect(b.last()).toBe("- Prepara l'offerta **con i prezzi nuovi**");
    // Pressed again, the list goes and the line stays.
    await select(b.editor(), "con i prezzi nuovi");
    fireEvent.click(within(await screen.findByRole("toolbar")).getByRole("button", { name: "Bulleted list" }));
    expect(b.last()).toBe("Prepara l'offerta **con i prezzi nuovi**");
  });

  it("makes text bold with Ctrl+B and italic with Ctrl+I", async () => {
    const b = await box("prezzi nuovi");
    await select(b.editor(), "prezzi");
    await key(b.el, { key: "b", ctrlKey: true });
    await select(b.editor(), "nuovi");
    await key(b.el, { key: "i", ctrlKey: true });
    expect(b.last()).toBe("**prezzi** *nuovi*");
  });

  it("writes a reference typed as text with its '&' escaped, so its plain text shows it as typed", async () => {
    const b = await box();
    await type(b.editor(), "Scrivi &#32; così");
    expect(b.last()).toBe("Scrivi \\&#32; così");
    expect(briefPlain(b.last() ?? "")).toBe("Scrivi &#32; così");
  });

  it("keeps the underscores of Markdown pasted as text, which its plain text leaves out as the box shows", async () => {
    const b = await box();
    await paste(b.el, { "text/plain": "Un _corsivo_ e __grassetto__ in spese_ottobre.xlsx" });
    expect(b.el.querySelector("em")?.textContent).toBe("corsivo");
    expect(b.last()).toBe("Un _corsivo_ e __grassetto__ in spese_ottobre.xlsx");
    expect(briefPlain(b.last() ?? "")).toBe("Un corsivo e grassetto in spese_ottobre.xlsx");
  });

  it("has no '/' menu and no hint about one", async () => {
    const b = await box();
    expect(b.el.parentElement?.parentElement?.parentElement?.textContent).not.toMatch(/\//);
    await type(b.editor(), "/");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(b.last()).toBe("/");
  });

  it("keeps bold, italic and lists from a web page and drops headings, links and pictures", async () => {
    const b = await box();
    await paste(b.el, {
      "text/html":
        '<h1>Offerta</h1><p>Con <b>prezzi</b> e <a href="https://x.it">un <i>link</i></a><img src="x.png"></p><ul><li>uno</li><li>due</li></ul>',
      "text/plain": "Offerta\nCon prezzi e un link\nuno\ndue",
    });
    expect(b.last()).toBe("Offerta\n\nCon **prezzi** e un *link*\n\n- uno\n- due");
  });

  it("reads Markdown pasted as text, such as an AI's answer, with its lists and bold", async () => {
    const b = await box();
    await paste(b.el, { "text/plain": "Fai così:\n\n1. **leggi** il file\n2. riassumi\n\n## Note\n`codice`" });
    expect(b.el.querySelector("ol")).not.toBeNull();
    expect(b.el.querySelector("strong")?.textContent).toBe("leggi");
    expect(b.el.querySelector("h2, code")).toBeNull();
    expect(b.last()).toContain("1. **leggi** il file\n2. riassumi");
  });

  it("attaches a pasted file, but takes the text when Word also sends a picture of it", async () => {
    const b = await box();
    const shot = new File(["png"], "shot.png", { type: "image/png" });
    await paste(b.el, { Files: "" }, [shot]);
    expect(b.onFiles).toHaveBeenCalledWith([shot]);
    await paste(b.el, { "text/html": "<p><b>Testo</b> da Word</p>", "text/plain": "Testo da Word" }, [shot]);
    expect(b.onFiles).toHaveBeenCalledTimes(1);
    expect(b.last()).toBe("**Testo** da Word");
  });
});

describe("wordLists", () => {
  const item = (level: number, mark: string, text: string) =>
    `<p class=MsoListParagraph style='margin-left:36pt;text-indent:-18pt;mso-list:l0 level${level} lfo1'><!--[if !supportLists]--><span style='font-family:Symbol;mso-list:Ignore'>${mark}<span style='font:7pt "Times New Roman"'>&nbsp;&nbsp; </span></span><!--[endif]-->${text}<o:p></o:p></p>`;

  it("turns Word's list paragraphs into lists, nested by level, without their bullet text", () => {
    const html = `<p>Ricordati di:</p>${item(1, "·", "usare il <b>modello</b>")}${item(2, "o", "di ottobre")}${item(1, "·", "le date")}<p>Poi</p>${item(1, "1.", "la validità")}${item(1, "2.", "il referente")}`;
    const out = new DOMParser().parseFromString(wordLists(html), "text/html").body;
    const [bullets, numbers] = [...out.children].filter((e) => e.tagName === "UL" || e.tagName === "OL");
    expect(bullets?.tagName).toBe("UL");
    expect([...(bullets?.children ?? [])].map((li) => li.firstChild?.textContent)).toEqual(["usare il ", "le date"]);
    expect(bullets?.querySelector("li ul li")?.textContent).toBe("di ottobre");
    expect(numbers?.tagName).toBe("OL");
    expect(numbers?.textContent).toBe("la validitàil referente");
    expect(out.textContent).not.toMatch(/·|1\./);
  });

  it("keeps the first number of a list that starts past 1", () => {
    const out = new DOMParser().parseFromString(
      wordLists(`${item(1, "3.", "terzo")}${item(1, "4.", "quarto")}`),
      "text/html",
    );
    expect(out.querySelector("ol")?.getAttribute("start")).toBe("3");
    expect(out.querySelectorAll("ol li")).toHaveLength(2);
    expect(wordLists(item(1, "1.", "primo"))).not.toContain("start");
  });

  it("keeps two lists Word put one after the other apart, each with its first number", () => {
    const second = (mark: string, text: string) => item(1, mark, text).replace("lfo1", "lfo2");
    const out = new DOMParser().parseFromString(
      wordLists(`${item(1, "1.", "uno")}${item(1, "2.", "due")}${second("3.", "tre")}${second("4.", "quattro")}`),
      "text/html",
    );
    const lists = [...out.querySelectorAll("ol")];
    expect(lists.map((ol) => [ol.getAttribute("start"), ol.children.length])).toEqual([
      [null, 2],
      ["3", 2],
    ]);
  });

  it("nests an item under the one before in an older copy of Word, which names the list without lfo", () => {
    const first = item(1, "·", "uno").replace("mso-list:l0 level1 lfo1", "mso-list:l0 level1");
    const second = item(2, "o", "due").replace("mso-list:l0 level2 lfo1", "mso-list: l0 level2");
    const out = new DOMParser().parseFromString(wordLists(`${first}${second}`), "text/html");
    expect(out.querySelectorAll("body > ul")).toHaveLength(1);
    expect(out.querySelector("ul li ul li")?.textContent).toBe("due");
  });

  it("nests no deeper than Word's nine levels, whatever level the pasted style says", () => {
    for (const level of ["40", "9".repeat(400)]) {
      const html = item(1, "·", "uno").replace("level1", `level${level}`);
      const out = new DOMParser().parseFromString(wordLists(html), "text/html");
      expect(out.querySelectorAll("ul")).toHaveLength(9);
      expect(out.querySelector("li")?.textContent).toBe("uno");
    }
  });

  it("leaves HTML that isn't from Word as it is", () => {
    const html = "<p>Ciao <b>Tost</b></p><ul><li>uno</li></ul>";
    expect(wordLists(html)).toBe(html);
  });

  describe("a file's chip", () => {
    const chip = "[prezzi [a] `b` & c@d.xlsx](</home/ada/Clienti città/prezzi [a] `b` & c@d.xlsx>)".replace(
      "[prezzi [a] `b` & c@d.xlsx]",
      "[prezzi \\[a\\] \\`b\\` \\& c@d.xlsx]",
    );
    const name = "prezzi [a] `b` & c@d.xlsx";

    it("comes back from a draft as it was saved, with any name, in a list and after a '!'", async () => {
      const b = await box(`Leggi\\!${chip}\n\n- ${chip} e poi`);
      const chips = [...b.el.querySelectorAll(".mention")];
      expect(chips.map((c) => c.textContent)).toEqual([name, name]);
      await type(b.editor(), " x");
      expect(b.last()?.split(chip)).toHaveLength(3);
    });

    it("leaves any other link as its text", async () => {
      const b = await box("[il listino](<./prezzi.xlsx>) e [x](https://example.com)");
      expect(b.el.querySelector(".mention")).toBeNull();
      expect(b.el.textContent).toBe("[il listino](<./prezzi.xlsx>) e [x](https://example.com)");
    });

    it("pastes from the box and from a sent message, never with a name that isn't the file's", async () => {
      const b = await box();
      await paste(b.el, {
        "text/html":
          '<p>Leggi <span data-tw-file="/home/ada/a.pdf">altro.pdf</span> e <span data-tw-file="a.pdf">b.pdf</span></p>',
        "text/plain": "Leggi altro.pdf e b.pdf",
      });
      expect(b.last()).toBe("Leggi [a.pdf](</home/ada/a.pdf>) e b.pdf");
    });

    it("stays out of the bold around it, which would break its Markdown", async () => {
      const b = await box("uno [a.pdf](</a.pdf>)due");
      await select(b.editor(), "uno ");
      await act(async () => {
        b.editor()?.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          view.dispatch(
            view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, view.state.doc.content.size - 1)),
          );
        });
      });
      await key(b.el, { key: "b", ctrlKey: true });
      expect(b.last()).toBe("**uno** [a.pdf](</a.pdf>)**due**");
    });
  });

  describe("a skill's chip", () => {
    const title = "Offerte [v2] *nuove* & `x`";
    const chip = skillText({ id: "offerte 2027", title });

    it("comes back from a draft as it was saved, with any title, in a list and after a '!'", async () => {
      const b = await box(`Usa\\!${chip}\n\n- ${chip} e poi`);
      const chips = [...b.el.querySelectorAll(".mention.skill")];
      expect(chips.map((c) => c.textContent)).toEqual([title, title]);
      expect(chips[0]?.getAttribute("aria-label")).toBe(`Skill: ${title}`);
      await type(b.editor(), " x");
      expect(b.last()?.split(chip)).toHaveLength(3);
    });

    it("pastes from the box and from a sent message, only for a name one of the user's skills can have", async () => {
      const b = await box();
      await paste(b.el, {
        "text/html":
          '<p>Usa <span data-tw-skill="offerte">Offerte</span> e <span data-tw-skill="@word">Word</span></p>',
        "text/plain": "Usa Offerte e Word",
      });
      expect(b.last()).toBe("Usa [Offerte](<skill:offerte>) e Word");
    });

    it("copies as its title in plain text", async () => {
      const b = await box(`Usa ${chip} qui`);
      const text = b.editor()?.action((ctx) => {
        const { doc } = ctx.get(editorViewCtx).state;
        return doc.textBetween(0, doc.content.size);
      });
      expect(text).toBe(`Usa ${title} qui`);
    });
  });
});
