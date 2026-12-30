import { describe, expect, it } from "vitest";
import { messageHtml, messagePlain, typingRate, userMessageHtml } from "./AgentMessage";

describe("userMessageHtml", () => {
  it("shows HTML the user typed as text, a line of it and a whole block alike, and still reads Markdown", () => {
    expect(userMessageHtml("Replace <name> with **the account**")).toBe(
      "<p>Replace &lt;name&gt; with <strong>the account</strong></p>\n",
    );
    expect(userMessageHtml("<div>ciao</div>\n<script>x</script>")).toBe(
      "<p>&lt;div&gt;ciao&lt;/div&gt;<br>&lt;script&gt;x&lt;/script&gt;</p>\n",
    );
    expect(userMessageHtml("- uno <i>\n- *due*")).toBe("<ul>\n<li>uno &lt;i&gt;</li>\n<li><em>due</em></li>\n</ul>\n");
  });
});

describe("messageHtml", () => {
  it("keeps paragraphs, line breaks, lists and bold", () => {
    const html = messageHtml("Ecco la scaletta.\nPrima riga\n\n1. **Perché** il corso\n2. Chi partecipa");
    expect(html).toContain("<p>Ecco la scaletta.<br>Prima riga</p>");
    expect(html).toContain("<ol>");
    expect(html).toContain("<strong>Perché</strong>");
  });

  it("keeps the first number of a numbered list that doesn't start at 1, and no other attribute", () => {
    expect(messageHtml("3. terzo\n4. quarto")).toContain('<ol start="3">');
    expect(messageHtml("1. primo")).toContain("<ol>");
    expect(messageHtml('<ul start="2"><li>a</li></ul><ol start="2x" class="c"><li>b</li></ol>')).not.toMatch(
      /start|class/,
    );
  });

  it("drops scripts, images and link targets", () => {
    const html = messageHtml("<script>alert(1)</script>Vedi [qui](https://example.com) ![x](https://e.com/a.png)");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("href");
    expect(html).not.toContain("<img");
    expect(html).toContain("qui");
  });

  describe("shows a link to a file as its text", () => {
    const shows = (text: string, words: string) => {
      const html = messageHtml(text);
      expect(html).toContain(`<a>${words}</a>`);
      expect(html).not.toMatch(/\]\(|href/);
    };

    it("for a plain path", () =>
      shows("Ho scritto [totale-a.txt](/home/anna/Preventivi/totale-a.txt).", "totale-a.txt"));

    it("for a path with a space and an accent", () =>
      shows("Ho scritto [totale-a.txt](/home/anna/Preventivi città/totale-a.txt).", "totale-a.txt"));

    it("for a Windows path with spaces and brackets", () =>
      shows("Vedi [nota.md](C:\\Users\\Anna\\My Documents\\Program Files (x86)\\nota.md) qui.", "nota.md"));

    it("for a path in angle brackets", () =>
      shows("Ho scritto [totale-a.txt](</home/anna/Preventivi città/totale-a.txt>).", "totale-a.txt"));

    it("for an encoded path", () =>
      shows("Ho scritto [totale-a.txt](/home/anna/Preventivi%20citt%C3%A0/totale-a.txt).", "totale-a.txt"));

    it("with bold text and a title", () =>
      shows('Vedi [**il riepilogo**](/home/anna/Due parole/r.md "Riepilogo").', "<strong>il riepilogo</strong>"));

    it("and reads a bracket left open before a long run of spaces quickly", () => {
      // Marked alone is slow past this length; the old regex took tens of seconds here.
      const text = `[a](b${" ".repeat(5_000)}x and more`;
      const start = performance.now();
      expect(messageHtml(text)).toContain("[a](b");
      expect(performance.now() - start).toBeLessThan(500);
    });

    it("but leaves text that only looks like a link, such as code in a sentence", () => {
      const html = messageHtml("Call callbacks[i](first, second).");
      expect(html).toContain("callbacks[i](first, second)");
    });

    it("for a path with a bracketed folder after a space", () =>
      shows("Vedi [a.txt](/home/anna/Documenti (2024)/a.txt).", "a.txt"));

    it("and leaves a normal link with a bracket in its title to Markdown", () => {
      shows("Vedi [Report](/reports/q4.pdf '1) Summary').", "Report");
      expect(messageHtml("Vedi [Report](/reports/q4.pdf '1) Summary').")).not.toContain("Summary");
    });

    it("but leaves a link whose text holds code with a bracket to Markdown", () => {
      const html = messageHtml("Vedi [prima `x](/y z)` dopo](/vero) qui.");
      expect(html).toContain("<code>x](/y z)</code> dopo");
    });

    it("but leaves a link whose text holds code in double backticks with a bracket to Markdown", () => {
      const html = messageHtml("Vedi [prima ``x](/y z)`` dopo](/vero) qui.");
      expect(html).toContain("<code>x](/y z)</code> dopo");
    });

    it("with an escaped or unmatched backtick in its text", () => {
      shows("Vedi [a \\`b](/home/anna/Due parole/a.txt).", "a `b");
      shows("Vedi [a `b](/home/anna/Due parole/a.txt).", "a `b");
    });

    it("but leaves code alone", () => {
      const html = messageHtml("Scrivi `[a](/x y/a.txt)` così.");
      expect(html).toContain("<code>[a](/x y/a.txt)</code>");
    });
  });

  it("keeps no data- or aria- attribute, on a tag it keeps or one it drops", () => {
    const html = messageHtml(
      '<span data-x="1" aria-label="y">Uno</span> <strong data-x="1" aria-label="y">due</strong>',
    );
    expect(html).not.toMatch(/data-|aria-/);
    expect(html).toContain("Uno <strong>due</strong>");
  });

  it("keeps out every tag that could load something, such as a video poster", () => {
    const html = messageHtml(
      '<video poster="https://e.com/p.png" src="https://e.com/v.mp4"></video><audio src="x"></audio>Testo',
    );
    expect(html).not.toMatch(/video|audio|poster|src=/);
    expect(html).toContain("Testo");
  });
});

describe("a file's chip in a message", () => {
  it("shows its name and carries its whole path, on Windows too, and copies as the name", () => {
    const html = userMessageHtml("Leggi [a \\[1\\].pdf](<./Clienti/a [1].pdf>)", "C:\\Lavoro\\Alpi");
    expect(html).toBe('<p>Leggi <span data-tw-file="C:/Lavoro/Alpi/Clienti/a [1].pdf">a [1].pdf</span></p>\n');
    expect(messagePlain(html)).toBe("Leggi a [1].pdf");
  });

  it("is only a file's own link in a user's message: any other link, and the AI's, stay text", () => {
    expect(userMessageHtml("[listino](<./a.pdf>)", "/w")).not.toContain("data-tw-file");
    expect(messageHtml("[a.pdf](<./a.pdf>)")).not.toContain("data-tw-file");
    expect(messageHtml('<span data-tw-file="/a.pdf">a.pdf</span>')).toBe("<p>a.pdf</p>\n");
    expect(userMessageHtml('[a"b.pdf](<./a"b.pdf>)', "/w")).toContain('data-tw-file="/w/a&quot;b.pdf"');
  });
});

describe("a skill's chip in a message", () => {
  it("shows its title and copies as the title, in the user's messages only", () => {
    const html = userMessageHtml("Usa [Offerte \\[v2\\]](<skill:offerte>) e [altro](<skill:@word>)", "/w");
    expect(html).toContain('Usa <span data-tw-skill="offerte">Offerte [v2]</span> e ');
    expect(html.match(/data-tw-skill/g)).toHaveLength(1);
    expect(messagePlain(userMessageHtml("Usa [Offerte](<skill:offerte>)", "/w"))).toBe("Usa Offerte");
    expect(messageHtml("[Offerte](<skill:offerte>)")).not.toContain("data-tw-skill");
    expect(messageHtml('<span data-tw-skill="offerte">Offerte</span>')).toBe("<p>Offerte</p>\n");
  });

  it("leaves HTML typed in a message as text, also when it looks like a chip", () => {
    expect(userMessageHtml('<span data-tw-skill="offerte">Offerte</span>', "/w")).not.toContain("<span data-tw-skill");
  });
});

describe("messagePlain", () => {
  it("keeps paragraphs apart and list items on their lines, without Markdown marks", () => {
    const html = messageHtml(
      "Ecco la scaletta.\nPrima riga\n\n1. **Perché** il corso\n2. Chi partecipa\n\n- uno\n- due",
    );
    expect(messagePlain(html)).toBe(
      "Ecco la scaletta.\nPrima riga\n\n1. Perché il corso\n2. Chi partecipa\n\n- uno\n- due",
    );
  });

  it("numbers a list from its first number", () => {
    expect(messagePlain(messageHtml("3. terzo\n4. quarto"))).toBe("3. terzo\n4. quarto");
  });

  it("keeps nested lists, quoted paragraphs, code indentation and loose text apart", () => {
    const nested = messageHtml("- Prezzi\n  - manodopera\n  - materiali\n- Date");
    expect(messagePlain(nested)).toBe("- Prezzi\n   - manodopera\n   - materiali\n- Date");
    expect(messagePlain(messageHtml("> Prima.\n>\n> Seconda."))).toBe("Prima.\n\nSeconda.");
    expect(messagePlain(messageHtml("```\n  indented\nnot\n```"))).toBe("  indented\nnot");
    expect(messagePlain("loose <strong>text</strong><p>Then a paragraph.</p>")).toBe("loose text\n\nThen a paragraph.");
  });
});

describe("typingRate", () => {
  it("types an answer that came all at once at about the pace an AI writes, not in a flash", () => {
    // Shows a 1,500-character recap the way the window does, a tenth of a second at a time.
    let shown = 0;
    let seconds = 0;
    while (shown < 1500) {
      shown += typingRate(1500 - shown) / 10;
      seconds += 0.1;
    }
    expect(seconds).toBeGreaterThan(5);
    expect(typingRate(20)).toBe(120);
    expect(typingRate(100_000)).toBe(300);
  });
});
