import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { acceptDroppedFiles } from "@/components/Composer";
import { versionLabel } from "@/lib/changelog";
import { createMemoryApi } from "@/lib/memoryApi";
import { Root } from "@/Root";
import { textOf, write } from "@/testing";
import { type Answer, DEFAULT_SETTINGS, type Question } from "../../../shared/model";

/** The page's own status line, not the window's message area, which is a status region too. */
const pageStatus = () => within(document.querySelector(".main") as HTMLElement).getByRole("status");

/** Presses a button in the confirmation card. */
const answer = async (name: string) => {
  const card = await screen.findByRole("alertdialog");
  await act(async () => {
    fireEvent.click(within(card).getByRole("button", { name }));
  });
};

describe("starting and finishing a task", () => {
  it("starts a task from the home, answers its question and shows the review", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal for Alpi Logistica");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });

    // The task screen opens on the question, and the sidebar flags the task.
    await screen.findByText("Who pays the insurance?");
    expect(screen.getAllByText("needs you").length).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    expect(screen.getByText("Travel not included")).toBeTruthy();
    // The file shows in the side panel and as the preview's title, and its content is drawn.
    expect(screen.getAllByText("Proposta.docx")).toHaveLength(2);
    expect(await screen.findByText(/ci ha chiesto di ridurre i tempi/)).toBeTruthy();
    expect(screen.queryByText("Who pays the insurance?")).toBeNull();
  });
});

describe("formatting in the task box", () => {
  /** Pastes HTML into the box, as a copy from Word or a web page does. */
  const pasteHtml = (box: HTMLElement, html: string) =>
    act(async () => {
      box.focus();
      fireEvent.paste(box, {
        clipboardData: { types: ["text/html"], files: [], getData: (t: string) => (t === "text/html" ? html : "") },
      });
    });

  it("sends and shows a numbered list from its own first number", async () => {
    const api = createMemoryApi();
    const start = vi.spyOn(api.tasks, "start");
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Ricordati:\n\n3. terzo\n4. quarto");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief: "Ricordati:\n\n3. terzo\n4. quarto" }));
    await waitFor(() => expect(document.querySelector(".you ol")?.getAttribute("start")).toBe("3"));
  });

  it("sends bold and lists as Markdown, shows them in the conversation, and keeps the title plain", async () => {
    const api = createMemoryApi();
    const start = vi.spyOn(api.tasks, "start");
    const followUp = vi.spyOn(api.tasks, "followUp");
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "");
    await pasteHtml(
      await screen.findByRole("textbox"),
      "<p>Prepara <b>l'offerta</b> di gennaio</p><ul><li>usare il modello</li><li>le <i>date</i></li></ul>",
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    const brief = "Prepara **l'offerta** di gennaio\n\n- usare il modello\n- le *date*";
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ brief }));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    const mine = document.querySelector(".you") as HTMLElement;
    expect(mine.querySelector("strong")?.textContent).toBe("l'offerta");
    expect([...mine.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["usare il modello", "le date"]);
    expect(mine.textContent).not.toMatch(/\*/);
    // The title, in the header and in Recent, has no Markdown marks.
    expect(screen.getByRole("heading", { level: 1, name: "Prepara l'offerta di gennaio" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Prepara l'offerta di gennaio/ }).length).toBeGreaterThan(0);

    // The reply in the task is formatted too.
    const reply = (await screen.findAllByRole("textbox")).at(-1) as HTMLElement;
    await pasteHtml(reply, "<p>Aggiungi:</p><ol><li>la <b>validità</b></li><li>il referente</li></ol>");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    const text = "Aggiungi:\n\n1. la **validità**\n2. il referente";
    expect(followUp).toHaveBeenCalledWith(expect.any(String), text, []);
    const sent = [...document.querySelectorAll(".you")].at(-1) as HTMLElement;
    await waitFor(() => expect(sent.querySelector("ol li strong")?.textContent).toBe("validità"));
  });
});

describe("the task's folder row", () => {
  it("shows the whole path where the task saves as a tooltip, since a long one is cut", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Preventivi città" });
    const task = await api.tasks.start({ brief: "Sum up the quotes", projectId: project.id, attachments: [] });
    render(<App userName="Giulia" api={api} />);
    // The task's button on the project page, not the one in the sidebar.
    for (const name of ["Projects", /^Alpi/, /Sum up the quotes/]) {
      const target = (await screen.findAllByRole("button", { name })).at(-1) as HTMLElement;
      await act(async () => {
        fireEvent.click(target);
      });
    }
    const path = await screen.findByText(task.workdir);
    expect(path.closest("[title]")?.getAttribute("title")).toBe(task.workdir);
  });
});

describe("where the page stops when a task finishes", () => {
  it("puts the start of the last answer at the top, not the file under it", async () => {
    // jsdom lays nothing out: the agent's answer says it's 400px down the page, and the page's box starts at 100px.
    const box = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = this.matches(".scroll") ? 100 : this.matches(".msg:not(.mine)") ? 400 : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) };
    });
    const api = createMemoryApi();
    const { container } = render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal for Alpi Logistica");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    const page = container.querySelector(".scroll") as HTMLElement;
    // That run ended on the user's answers, with no answer of its own: the page stays where it was.
    expect(page.scrollTop).toBe(0);
    // The next one ends with an answer, and the page shows its start.
    await write((await screen.findAllByRole("textbox")).at(-1) as HTMLElement, "Shorter");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    await screen.findByText("Done, I made the change.");
    expect(page.scrollTop).toBe(400 - 100 - 16);
    box.mockRestore();
  });
});

describe("where a finished task opens", () => {
  it.each([
    ["scrolls up", (page: HTMLElement) => fireEvent.wheel(page, { deltaY: -200 })],
    ["picks a file in the side panel", () => fireEvent.click(screen.getByRole("button", { name: "a.docx" }))],
  ])("keeps to its end while the preview loads, until the user %s, and shows what they send", async (_what, leave) => {
    // jsdom lays nothing out, so the page's height, and its growing, are told by hand.
    let height = 2000;
    const tall = vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => height);
    const grown = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private told: () => void) {}
        observe() {
          grown.add(this.told);
        }
        unobserve() {}
        disconnect() {
          grown.delete(this.told);
        }
      },
    );
    const grow = (to: number) => {
      height = to;
      return act(async () => [...grown].forEach((told) => void told()));
    };
    try {
      const api = createMemoryApi();
      const folder = "/home/giulia/Proposals";
      const project = await api.projects.create({ name: "Proposals", folder });
      const { id } = await api.tasks.start({ brief: "Write a proposal", projectId: project.id, attachments: [] });
      await api.tasks.answer(id, ["The client"]);
      for (const name of ["a.docx", "b.docx"])
        api.emit(id, { type: "file", change: { path: `${folder}/${name}`, kind: "add", role: "made" } });
      // The window hears that the next message is being worked on, and nothing after it.
      const listen = api.tasks.onChange;
      api.tasks.onChange = (l) => listen((t) => t.messages.at(-1)?.from === "user" && l(t));
      const { container } = render(<App userName="Giulia" api={api} />);
      const [row] = await screen.findAllByRole("button", { name: /^Write a proposal/ });
      await act(async () => void fireEvent.click(row as HTMLElement));
      const page = container.querySelector(".mid > .scroll") as HTMLElement;
      expect(page.scrollTop).toBe(2000);
      // The page gets shorter as the preview loads, which moves it, and the scroll is told once it has grown again.
      height = 2500;
      page.scrollTop = 1971;
      fireEvent.scroll(page);
      await grow(3000);
      expect(page.scrollTop).toBe(3000);
      await act(async () => void leave(page));
      page.scrollTop = 900;
      fireEvent.scroll(page);
      await grow(3400);
      expect(page.scrollTop).toBe(900);
      await write((await screen.findAllByRole("textbox")).at(-1) as HTMLElement, "Shorter");
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Send" })));
      expect(page.scrollTop).toBe(3400);
    } finally {
      vi.unstubAllGlobals();
      tall.mockRestore();
    }
  });
});

describe("attaching files after the first message", () => {
  it("sends files with the answers and with a follow-up, and shows them under each", async () => {
    const api = createMemoryApi();
    const answer = vi.spyOn(api.tasks, "answer");
    const followUp = vi.spyOn(api.tasks, "followUp");
    const { container } = render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal for Alpi Logistica");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await screen.findByText("Who pays the insurance?");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
    });
    expect(screen.getByText("letter-bank.docx")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /We do/ }));
    });
    expect(answer).toHaveBeenCalledWith(expect.any(String), ["We do"], ["/Users/giulia/Documents/letter-bank.docx"]);
    await screen.findByText("Check it against your brief");
    expect(container.querySelector(".answered .out")?.textContent).toBe("letter-bank.docx");

    await write((await screen.findAllByRole("textbox")).at(-1) as HTMLElement, "Shorter");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(followUp).toHaveBeenCalledWith(expect.any(String), "Shorter", ["/Users/giulia/Documents/letter-bank.docx"]);
    await screen.findByText("Done, I made the change.");
    expect(container.querySelector(".msg.mine:not(:first-child) .out")?.textContent).toBe("letter-bank.docx");
    // The box is empty again, files and all.
    expect(container.querySelector(".foot .attached")).toBeNull();
  });

  it("hides the earlier turn's preview while a follow-up runs, and shows it again when it ends", async () => {
    const api = createMemoryApi();
    await api.projects.create({ name: "Proposals", folder: "/Users/giulia/Proposals" });
    // Hold back the follow-up's end, so the window sees it running.
    const listen = api.tasks.onChange;
    let holding = false;
    const held: Array<() => void> = [];
    api.tasks.onChange = (l) =>
      listen((task) => {
        if (holding && task.status !== "running") held.push(() => l(task));
        else l(task);
      });
    const { container } = render(<App userName="Giulia" api={api} />);
    // Home starts on the project once the list has come in.
    await screen.findByText("Proposals");
    await write(await screen.findByRole("textbox"), "Write a proposal for Alpi Logistica");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    expect(container.querySelector(".artifact")).not.toBeNull();

    holding = true;
    await write((await screen.findAllByRole("textbox")).at(-1) as HTMLElement, "Shorter");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    await screen.findByText("Done, I made the change.");
    expect(container.querySelector(".artifact")).toBeNull();
    // Picking the file in the side panel shows it anyway, for example to look at it before allowing a change.
    const pick = container.querySelector<HTMLElement>(".rp .pick-file");
    expect(pick).not.toBeNull();
    act(() => pick?.click());
    expect(container.querySelector(".artifact")).not.toBeNull();

    holding = false;
    act(() => {
      for (const deliver of held) deliver();
    });
    expect(container.querySelector(".artifact")).not.toBeNull();
  });

  it("lets the user write the next message while it works, and send it once the turn ends", async () => {
    const api = createMemoryApi();
    // Hold back the follow-up's end, so the window sees it running.
    const listen = api.tasks.onChange;
    let holding = false;
    const held: Array<() => void> = [];
    api.tasks.onChange = (l) =>
      listen((task) => {
        if (holding && task.status !== "running") held.push(() => l(task));
        else l(task);
      });
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");

    holding = true;
    const box = () => screen.getAllByRole("textbox").at(-1) as HTMLElement;
    const send = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
    // The reply box's editor mounts after the conversation shows.
    await write((await screen.findAllByRole("textbox")).at(-1) as HTMLElement, "Shorter");
    await act(async () => {
      fireEvent.click(send());
    });
    await screen.findByText("Done, I made the change.");
    // Still working: the box takes the next message, and neither Send nor Enter sends it.
    const followUp = vi.spyOn(api.tasks, "followUp");
    expect(box().getAttribute("contenteditable")).toBe("true");
    expect(box().getAttribute("aria-label")).toBe("Write your next message: you can send it when it stops");
    await write(box(), "Add the travel costs too");
    expect(send().disabled).toBe(true);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(followUp).not.toHaveBeenCalled();

    holding = false;
    act(() => {
      for (const deliver of held) deliver();
    });
    expect(textOf(box())).toBe("Add the travel costs too");
    expect(send().disabled).toBe(false);
    await act(async () => {
      fireEvent.click(send());
    });
    expect(followUp).toHaveBeenCalledWith(expect.any(String), "Add the travel costs too", []);
  });

  it("sends a follow-up once when Send is pressed twice while it's on its way", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    // Held until released, as while the files are copied.
    let release = () => {};
    const sent = vi.fn(() => new Promise<never>((_, reject) => (release = () => reject(new Error("stopped")))));
    api.tasks.followUp = sent;
    await write((await screen.findAllByRole("textbox")).at(-1) as HTMLElement, "Shorter");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(sent).toHaveBeenCalledTimes(1);
    await act(async () => release());
  });

  it("keeps the follow-up's text and files when sending it fails", async () => {
    const api = createMemoryApi();
    const { container } = render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    // As when an attached file was moved before Send.
    api.tasks.followUp = async () => {
      throw new Error("letter-bank.docx isn't there any more");
    };
    const box = (await screen.findAllByRole("textbox")).at(-1) as HTMLElement;
    await write(box, "Shorter");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(screen.getByRole("alert").textContent).toMatch(/isn't there any more/);
    expect(textOf(box)).toBe("Shorter");
    expect(container.querySelector(".foot .attached")?.textContent).toMatch("letter-bank.docx");
  });
});

describe("what was typed in a task", () => {
  it("is still there after opening another task and coming back", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    for (const brief of ["Write a proposal", "Plan the trip"]) {
      await write(await screen.findByRole("textbox"), brief);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Start task" }));
      });
      await act(async () => {
        fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
      });
      await screen.findByText("Check it against your brief");
      if (brief === "Write a proposal") {
        await act(async () => {
          fireEvent.click(screen.getByRole("button", { name: "New task" }));
        });
      }
    }
    // The second task is open: type in its follow-up box, then go to the first and back.
    await write((await screen.findAllByRole("textbox")).at(-1) as HTMLElement, "Shorter");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Write a proposal/ }));
    });
    await waitFor(() => expect(textOf(screen.getAllByRole("textbox").at(-1) as HTMLElement)).toBe(""));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Plan the trip/ }));
    });
    await waitFor(() => expect(textOf(screen.getAllByRole("textbox").at(-1) as HTMLElement)).toBe("Shorter"));
  });
});

describe("failures and double clicks", () => {
  it("starts one task when Enter is pressed twice", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    const box = await screen.findByRole("textbox");
    await write(box, "Write a proposal");
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
      fireEvent.keyDown(box, { key: "Enter" });
    });
    expect(await api.tasks.list()).toHaveLength(1);
  });

  it("shows an answer that fails instead of dropping it", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    const option = await screen.findByRole("button", { name: /We do/ });
    // As when the task was stopped elsewhere and the answer arrives after the question is gone.
    api.tasks.answer = async () => {
      throw new Error("This task isn't waiting for an answer");
    };
    await act(async () => {
      fireEvent.click(option);
    });
    expect(screen.getByRole("alert").textContent).toMatch(/isn't waiting for an answer/);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("answering twice", () => {
  it("sends one answer when an option is clicked twice", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    const option = await screen.findByRole("button", { name: /We do/ });
    let calls = 0;
    const realAnswer = api.tasks.answer;
    api.tasks.answer = (id, answer) => {
      calls++;
      return realAnswer(id, answer);
    };
    await act(async () => {
      fireEvent.click(option);
      fireEvent.click(option);
    });
    expect(calls).toBe(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the answer draft", () => {
  const startAndWait = async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    const box = (await screen.findByRole("textbox", { name: "Or answer in your own words" })) as HTMLTextAreaElement;
    return { api, box };
  };

  it("goes when an option is picked instead", async () => {
    const { api, box } = await startAndWait();
    await write(box, "Maybe half");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /We do/ }));
    });
    // The next question of the same task starts with an empty box.
    act(() =>
      api.emit("t1", { type: "question", question: { id: "q2", text: "Which template?", options: ["A", "B"] } }),
    );
    expect((screen.getByRole("textbox", { name: "Or answer in your own words" }) as HTMLTextAreaElement).value).toBe(
      "",
    );
  });

  it("is the only way to answer an open question, which has no options", async () => {
    const { api } = await startAndWait();
    act(() => api.emit("t1", { type: "question", question: { id: "q2", text: "Describe the event", options: [] } }));
    const open = screen.getByRole("textbox", { name: "Write your answer" });
    expect(screen.queryByRole("button", { name: /We do/ })).toBeNull();
    let sent: Answer[] = [];
    api.tasks.answer = async (_id, answers) => {
      sent = answers;
      const [task] = await api.tasks.list();
      if (!task) throw new Error("no task");
      return task;
    };
    await write(open, "A dinner for twenty");
    await act(async () => {
      fireEvent.keyDown(open, { key: "Enter" });
    });
    expect(sent).toEqual(["A dinner for twenty"]);
  });

  it("puts the cursor in the box when the round moves on to an open question", async () => {
    const { api } = await startAndWait();
    act(() =>
      api.emit("t1", {
        type: "question",
        question: {
          id: "q2",
          text: "Which venue?",
          options: ["Hall", "Garden"],
          more: [{ text: "Describe the event", options: [] }],
        },
      }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Hall/ }));
    });
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Write your answer" }));
  });

  it("keeps what was typed while the answer was sending", async () => {
    const { api, box } = await startAndWait();
    // The send succeeds later, and the question stays open, so the box stays on screen.
    const [waiting] = await api.tasks.list();
    let finish = () => {};
    let sent: Answer[] = [];
    api.tasks.answer = (_id, answers) => {
      sent = answers;
      return new Promise((resolve) => {
        finish = () => waiting && resolve(waiting);
      });
    };
    await write(box, "Half and half");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(sent).toEqual(["Half and half"]);
    await write(box, "Also add a note");
    await act(async () => finish());
    expect(box.value).toBe("Also add a note");
  });
});

describe("a typed answer", () => {
  it("stays in the box when sending it fails, and goes once it's sent", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    const box = await screen.findByRole("textbox", { name: "Or answer in your own words" });
    const realAnswer = api.tasks.answer;
    api.tasks.answer = async () => {
      throw new Error("The app didn't respond");
    };
    await write(box, "Split it half and half");
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });
    expect(screen.getByRole("alert").textContent).toMatch(/didn't respond/);
    expect((box as HTMLTextAreaElement).value).toBe("Split it half and half");

    api.tasks.answer = realAnswer;
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
    });
    // Sent, it's on the task as the answered line, which opens onto the answer.
    const line = await screen.findByRole("button", { name: "You answered 1 question" });
    // Like every message, it says when it was sent.
    expect(line.parentElement?.querySelector("time.sent")?.textContent).toMatch(/\d\d:\d\d$/);
    fireEvent.click(line);
    expect(screen.getByText("Split it half and half")).toBeTruthy();
  });
});

describe("file actions", () => {
  it("shows why Open did nothing", async () => {
    const api = createMemoryApi();
    api.files.open = async () => {
      throw new Error("The file was moved or deleted");
    };
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    const option = await screen.findByRole("button", { name: /We do/ });
    await act(async () => {
      fireEvent.click(option);
    });
    // A task without a project is a quick edit, so Open is on the preview and in the What changed panel.
    const [open] = await screen.findAllByRole("button", { name: "Open" });
    if (!open) throw new Error("no Open button");
    await act(async () => {
      fireEvent.click(open);
    });
    expect(screen.getByRole("alert").textContent).toMatch(/moved or deleted/);
  });
});

describe("quick edit", () => {
  it("lists the skills it followed in its side panel too", async () => {
    const api = createMemoryApi();
    const task = await api.tasks.start({ projectId: null, brief: "Tidy this letter", attachments: [] });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText(/Tidy this letter/);
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    await act(async () => api.emit(task.id, { type: "activity", kind: "skill", target: "@word" }));
    expect(await screen.findByText("Skills it followed")).toBeTruthy();
    expect(await screen.findByText("Word documents")).toBeTruthy();
    // A skill no longer there shows by its folder name, even one named like an object property.
    await act(async () => api.emit(task.id, { type: "activity", kind: "skill", target: "constructor" }));
    expect(await screen.findByText("constructor")).toBeTruthy();
  });

  it("says the original stays as it is only when there is an original file", async () => {
    const api = createMemoryApi();
    await api.tasks.start({ projectId: null, brief: "Write a greeting", attachments: [] });
    await api.tasks.start({ projectId: null, brief: "Fix the typos", attachments: ["/home/giulia/letter.docx"] });
    render(<App userName="Giulia" api={api} />);
    const open = async (title: RegExp) => {
      const [row] = await screen.findAllByText(title);
      await act(async () => {
        fireEvent.click(row as HTMLElement);
      });
    };
    await open(/Write a greeting/);
    expect(await screen.findByText("What changed")).toBeTruthy();
    expect(pageStatus().textContent).toBe("");
    await open(/Fix the typos/);
    await waitFor(() => expect(pageStatus().textContent).toBe("Your original isn't touched"));
  });

  it("attaches a file, saves a copy and takes another instruction", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
    });
    // The chip can be removed and added again.
    fireEvent.click(screen.getByRole("button", { name: "Remove letter-bank.docx" }));
    expect(screen.queryByText("letter-bank.docx")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
    });
    await write(await screen.findByRole("textbox"), "Fix the typos");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });

    expect(await screen.findByText(/letter-bank.docx, not in a project/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");

    expect(pageStatus().textContent).toBe("Your original isn't touched");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save a copy" }));
    });
    expect(pageStatus().textContent).toBe("Saved in /Users/giulia/Documents");

    await write(await screen.findByRole("textbox", { name: "Ask for another change" }), "Make it shorter");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
    });
    expect(await screen.findByText("Done, I made the change.")).toBeTruthy();
    // The ended run's steps fold into its line, which sits under the instruction that started it.
    expect(screen.queryByText("Make the change")).toBeNull();
    const worked = screen.getAllByRole("button", { name: /^Worked for|^How it got there/ }).at(-1) as HTMLElement;
    fireEvent.click(worked);
    const instruction = screen.getByText("Make it shorter");
    const step = screen.getByText("Make the change");
    expect(instruction.compareDocumentPosition(step) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The old review checked the old brief, so it's gone.
    expect(screen.queryByText("Check it against your brief")).toBeNull();
  });
});

describe("files without a message", () => {
  const png = () => new File([new Uint8Array([1])], "shot.png", { type: "image/png" });

  it("starts a task from files alone, named after the first one, with nothing to copy", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    const start = screen.getByRole("button", { name: "Start task" }) as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
    });
    expect(start.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(start);
    });
    const [task] = await api.tasks.list();
    expect(task).toMatchObject({ brief: "", title: "letter-bank.docx" });
    expect(screen.queryByRole("button", { name: /^Copy/ })).toBeNull();
  });

  it("attaches a file pasted into the box, and one dropped anywhere on the window", async () => {
    acceptDroppedFiles(document);
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    const box = await screen.findByRole("textbox");
    await write(box, "");
    await act(async () => {
      fireEvent.paste(box, { clipboardData: { files: [png()], types: ["Files"], getData: () => "" } });
    });
    expect(await screen.findByText("shot.png")).toBeTruthy();
    const dropped = new File([new Uint8Array([1])], "plan.pdf");
    await act(async () => {
      fireEvent.drop(document.body, { dataTransfer: { files: [dropped], types: ["Files"] } });
    });
    expect(await screen.findByText("plan.pdf")).toBeTruthy();
  });
});

describe("approvals", () => {
  it("asks before an overwrite, then lets the user restore the old version", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Update the proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");

    act(() =>
      api.emit("t1", {
        type: "approval",
        approval: { id: "a1", action: "overwrite", paths: ["/tmp/Proposta.docx"] },
      }),
    );
    expect(screen.getByText("The task wants to replace Proposta.docx")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Allow overwrite" }));
    });
    expect(screen.queryByRole("button", { name: "Allow overwrite" })).toBeNull();
    expect(screen.getByText("Earlier version")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    });
    expect(screen.getByText("Restored")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    });
    // Undo puts the edited version back, so the row is back to offering Restore.
    expect(screen.getByText("Earlier version")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();
  });
});

describe("a user's file the task changed without a card", () => {
  it("offers its earlier version when Tost Work kept a copy, and says there's none when it couldn't", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Update the proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    const copy = { path: "/tmp/Listino.xlsx", copy: "/k/1", at: "t", reason: "overwrite" as const };
    act(() => {
      api.emit("t1", { type: "kept", copy, kind: "update" });
      api.emit("t1", {
        type: "file",
        change: { path: "/tmp/Note.docx", kind: "update", role: "made" },
        unkept: true,
      });
    });
    expect(screen.getByText("Earlier version")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Restore" })).toBeTruthy();
    expect(screen.getByText("No earlier version")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Restore" })).toHaveLength(1);

    // Once the copy is removed to free space, the row says so and offers nothing to restore.
    act(() => api.emit("t1", { type: "kept", copy: { ...copy, removed: true }, kind: "update" }));
    expect(screen.getByText("Earlier version removed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();
  });
});

describe("turning an overwrite down", () => {
  it("lets the user keep the file and save nothing in its place", async () => {
    const api = createMemoryApi();
    const decide = vi.spyOn(api.tasks, "decide");
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Update the proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    act(() =>
      api.emit("t1", { type: "approval", approval: { id: "a1", action: "overwrite", paths: ["/tmp/Proposta.docx"] } }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Don't save" }));
    });
    expect(decide).toHaveBeenCalledWith("t1", "discard");
    expect(screen.queryByRole("button", { name: "Allow overwrite" })).toBeNull();
    expect(screen.queryByText("Earlier version")).toBeNull();
  });

  it("offers it only for an overwrite, not for a deletion", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Tidy the folder");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /We do/ }));
    });
    await screen.findByText("Check it against your brief");
    act(() => api.emit("t1", { type: "approval", approval: { id: "a1", action: "delete", paths: ["/tmp/old.docx"] } }));
    expect(await screen.findByRole("button", { name: "Move to Trash" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Don't save" })).toBeNull();
  });
});

describe("the preview of a task's files", () => {
  it("never asks to read a file the task deleted", async () => {
    const api = createMemoryApi();
    const read = vi.spyOn(api.files, "read");
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Delete two.txt", attachments: [] });
    // The task's only file is the one it deleted, as after an allowed deletion: the main process refuses to read it.
    act(() =>
      api.emit(task.id, {
        type: "file",
        change: { path: "/home/giulia/Courses/two.txt", kind: "delete", role: "made" },
      }),
    );
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Delete two.txt");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    const panel = document.querySelector("aside.rp") as HTMLElement;
    expect(within(panel).getByText("two.txt")).toBeTruthy();
    // A file made after it is previewed, and the deleted one still isn't read.
    act(() =>
      api.emit(task.id, { type: "file", change: { path: "/home/giulia/Courses/one.txt", kind: "add", role: "made" } }),
    );
    await waitFor(() => expect(read).toHaveBeenCalledWith(task.id, "/home/giulia/Courses/one.txt"));
    act(() =>
      api.emit(task.id, {
        type: "file",
        change: { path: "/home/giulia/Courses/old.txt", kind: "delete", role: "made" },
      }),
    );
    await act(async () => {});
    expect(read.mock.calls.map(([, path]) => path)).not.toContain("/home/giulia/Courses/two.txt");
    expect(read.mock.calls.map(([, path]) => path)).not.toContain("/home/giulia/Courses/old.txt");
  });
});

describe("the side panel's files", () => {
  it("shows the first five of a long list and the rest on request", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Write the modules", attachments: [] });
    act(() => {
      for (let i = 1; i <= 8; i++)
        api.emit(task.id, {
          type: "file",
          change: { path: `/home/giulia/Courses/M0${i}.docx`, kind: "add", role: "made" },
        });
    });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Write the modules");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    const panel = document.querySelector("aside.rp") as HTMLElement;
    expect(within(panel).getByText("M05.docx")).toBeTruthy();
    expect(within(panel).queryByText("M06.docx")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Show all 8 files" }));
    expect(within(panel).getByText("M08.docx")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Show less" }));
    expect(within(panel).queryByText("M06.docx")).toBeNull();
  });
});

describe("what the agent is doing", () => {
  it("shows the latest actions while it works, then folds them into one line", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Write the course outline", attachments: [] });
    act(() => {
      api.emit(task.id, { type: "withdrawn", id: "q1" });
      api.emit(task.id, { type: "activity", kind: "read", target: "note.txt" });
      api.emit(task.id, { type: "activity", kind: "web", target: "corsi AI Biella" });
    });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Write the course outline");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    expect(screen.getByRole("button", { name: "What it's doing" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Reading note.txt")).toBeTruthy();
    // The line above the composer only says it's at work: the log above already says what it's doing.
    expect(pageStatus().textContent).toBe("Working on it");

    // A guide the agent read shows in the side panel by its title.
    await act(async () => api.emit(task.id, { type: "activity", kind: "skill", target: "@word" }));
    expect(await screen.findByText("Skills it followed")).toBeTruthy();
    expect(await screen.findByText("Word documents")).toBeTruthy();

    act(() => api.emit(task.id, { type: "done" }));
    const line = screen.getByRole("button", { name: "What it did (3)" });
    expect(line.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Reading note.txt")).toBeNull();
    fireEvent.click(line);
    expect(screen.getByText("Reading note.txt")).toBeTruthy();
  });

  it("shows each batch of actions above the message that followed it, and only the newest batch as live", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Sum up the calls", attachments: [] });
    act(() => {
      api.emit(task.id, { type: "withdrawn", id: "q1" });
      api.emit(task.id, { type: "activity", kind: "read", target: "call-1.docx" });
      api.emit(task.id, { type: "message", text: "I found the notes from both calls." });
      api.emit(task.id, { type: "activity", kind: "read", target: "plan.md" });
    });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Sum up the calls");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    const done = screen.getByRole("button", { name: "What it did (1)" });
    const live = screen.getByRole("button", { name: "What it's doing" });
    const message = screen.getByText("I found the notes from both calls.");
    // The finished batch sits above the message, folded; the live one comes after it.
    expect(done.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(message.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Reading call-1.docx")).toBeNull();
    expect(screen.getByText("Reading plan.md")).toBeTruthy();
  });

  it("says it's asking a question while one waits, and keeps the check for when the work is over", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Write the quote", attachments: [] });
    const review = { asked: [{ text: "Write the quote" }], decided: [], checkYourself: [] };
    act(() => {
      api.emit(task.id, { type: "withdrawn", id: "q1" });
      api.emit(task.id, { type: "activity", kind: "read", target: "prices.pdf" });
      api.emit(task.id, {
        type: "file",
        change: { path: "/home/giulia/Courses/Quote.docx", kind: "add", role: "made" },
      });
      api.emit(task.id, { type: "review", review });
      api.emit(task.id, { type: "question", question: { id: "q2", text: "Which services?", options: ["A", "B"] } });
    });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Write the quote");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    expect(screen.getByRole("button", { name: "What it's doing" })).toBeTruthy();
    // The log's last line, and the announcement for screen readers.
    const asking = screen.getAllByText("Asking you a question");
    expect(asking.map((el) => Boolean(el.closest(".activity")))).toEqual([true, false]);
    expect(asking[1]?.getAttribute("aria-live")).toBe("polite");
    expect(screen.queryByText("Check it against your brief")).toBeNull();

    act(() => {
      api.emit(task.id, { type: "withdrawn", id: "q2" });
      api.emit(task.id, { type: "done" });
    });
    expect(screen.queryAllByText("Asking you a question")).toHaveLength(0);
    expect(screen.getByText("Check it against your brief")).toBeTruthy();
  });
});

describe("a question that takes several answers", () => {
  const SECTIONS = ["Calendar of the days", "Trainers' profiles", "Payment terms"];
  const open = async (question: Question) => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Write the proposal", attachments: [] });
    act(() => api.emit(task.id, { type: "question", question }));
    render(<App userName="Giulia" api={api} />);
    const [row] = await screen.findAllByText("Write the proposal");
    await act(async () => {
      fireEvent.click(row as HTMLElement);
    });
    return { api, task };
  };
  const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
  const send = () => screen.getByRole("button", { name: "Start task" }) as HTMLButtonElement;

  it("has boxes to tick, sends nothing until Send, and adds the user's own words to the ticked answers", async () => {
    const { api, task } = await open({ id: "m1", text: "Which sections?", options: SECTIONS, many: true });
    expect(screen.getByText("You can choose more than one")).toBeTruthy();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    // No numbers, which mean a click answers at once.
    expect(screen.queryByRole("button", { name: /Payment terms/ })).toBeNull();
    expect(send().disabled).toBe(true);
    fireEvent.click(box("Payment terms"));
    fireEvent.click(box("Calendar of the days"));
    expect((await api.tasks.get(task.id))?.question?.id).toBe("m1");
    expect(send().disabled).toBe(false);
    await write(await screen.findByRole("textbox", { name: "Add more in your own words" }), "A page on travel costs");
    await act(async () => {
      fireEvent.click(send());
    });
    const sent = (await api.tasks.get(task.id))?.messages.at(-1);
    expect(sent?.answers).toEqual([
      { question: "Which sections?", answer: "A page on travel costs", picked: [SECTIONS[0], SECTIONS[2]] },
    ]);
    // Answered: the ticked answers one to a line with a check, the user's words under them, folded until opened.
    const line = await screen.findByRole("button", { name: "You answered 1 question" });
    expect(screen.queryByText("A page on travel costs")).toBeNull();
    fireEvent.click(line);
    const picks = [...document.querySelectorAll(".answered .picks .pick")].map((li) => li.textContent);
    expect(picks).toEqual([SECTIONS[0], SECTIONS[2]]);
    expect(document.querySelector(".answered .picks + .own")?.textContent).toBe("A page on travel costs");
  });

  it("sends the user's own words alone, with nothing ticked", async () => {
    const { api, task } = await open({ id: "m2", text: "Which sections?", options: SECTIONS, many: true });
    await write(await screen.findByRole("textbox"), "Only the prices");
    expect(send().disabled).toBe(false);
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    });
    expect((await api.tasks.get(task.id))?.messages.at(-1)?.text).toBe(
      "None of the options. In my own words: Only the prices",
    );
  });

  it("is one stop for Tab, where the arrows move and Enter sends", async () => {
    const { api, task } = await open({ id: "m3", text: "Which sections?", options: SECTIONS, many: true });
    expect(screen.getAllByRole("checkbox").map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    box(SECTIONS[0] ?? "").focus();
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(box(SECTIONS[1] ?? ""));
    expect(screen.getAllByRole("checkbox").map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(box(SECTIONS[2] ?? ""));
    // Enter with nothing ticked and nothing written sends nothing.
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" });
    expect((await api.tasks.get(task.id))?.question?.id).toBe("m3");
    fireEvent.click(box(SECTIONS[2] ?? ""));
    // The keys are written next to the send button, for the stylesheet to show while the keyboard is on a box.
    expect(document.querySelector(".asking .keys")?.textContent).toBe("Spaceticks·↑↓move·Entersends");
    await act(async () => {
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" });
    });
    expect((await api.tasks.get(task.id))?.messages.at(-1)?.text).toBe("- Payment terms");
  });

  it("mixes with single-answer questions in a round: those still move on at a click, these wait for the button", async () => {
    const { api, task } = await open({
      id: "m4",
      text: "Who pays the insurance?",
      options: ["The client", "We do"],
      more: [
        { text: "Which sections?", options: SECTIONS, many: true },
        { text: "Which formats?", options: ["Word", "PDF"], many: true },
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: /We do/ }));
    expect(screen.getByText("Question 2 of 3")).toBeTruthy();
    fireEvent.click(box("Trainers' profiles"));
    expect(screen.getByText("Question 2 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    expect(screen.getByText("Question 3 of 3")).toBeTruthy();
    // Back, and the boxes are still ticked.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(box("Trainers' profiles").checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    fireEvent.click(box("Word"));
    fireEvent.click(box("PDF"));
    await act(async () => {
      fireEvent.click(send());
    });
    expect((await api.tasks.get(task.id))?.messages.at(-1)?.text).toBe(
      "Who pays the insurance?\n→ We do\n\nWhich sections? (more than one allowed)\n- Trainers' profiles\n\nWhich formats? (more than one allowed)\n- Word\n- PDF",
    );
  });

  it("sends no ticks for a question whose ticks were all taken off after going back to it", async () => {
    const { api, task } = await open({
      id: "m5",
      text: "Which sections?",
      options: SECTIONS,
      many: true,
      more: [{ text: "Who pays the insurance?", options: ["The client", "We do"] }],
    });
    fireEvent.click(box("Payment terms"));
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(box("Payment terms"));
    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /We do/ }));
    });
    expect((await api.tasks.get(task.id))?.messages.at(-1)?.text).toBe(
      "Which sections? (more than one allowed)\nNone of the options.\n\nWho pays the insurance?\n→ We do",
    );
  });
});

describe("a round of questions", () => {
  it("refuses a round with an answer missing, as the app does", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Plan it", attachments: [] });
    act(() =>
      api.emit(task.id, {
        type: "question",
        question: { id: "r9", text: "Who?", options: ["A", "B"], more: [{ text: "When?", options: ["Now", "Later"] }] },
      }),
    );
    await expect(api.tasks.answer(task.id, ["A"])).rejects.toThrow(/one answer per question/);
    expect((await api.tasks.get(task.id))?.question?.id).toBe("r9");
  });

  it("asks them one at a time, lets the user step back, and sends all the answers together", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Plan the training day", attachments: [] });
    act(() =>
      api.emit(task.id, {
        type: "question",
        question: {
          id: "r1",
          text: "Who is it for?",
          options: ["Everyone", "Engineers"],
          more: [
            { text: "How long?", options: ["Half a day", "A full day"] },
            { text: "Where?", options: ["On site", "Online"] },
          ],
        },
      }),
    );
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Plan the training day");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    expect(screen.getByText("Question 1 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Engineers/ }));
    fireEvent.click(screen.getByRole("button", { name: /Half a day/ }));
    // Back to the second, and the first answer in the user's own words this time.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: /Half a day/ }).getAttribute("aria-pressed")).toBe("true");
    // Forward steps over answered questions only: the third is still open, so it stops there.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByRole("button", { name: "Back" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    expect(screen.getByText("Question 3 of 3")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Forward" }) as HTMLButtonElement).disabled).toBe(true);
    // New words for the first question, then Forward: they become its answer.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await write(await screen.findByRole("textbox"), "Engineers and managers");
    fireEvent.click(screen.getByRole("button", { name: "Forward" }));
    await write(await screen.findByRole("textbox"), "Two hours");
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    expect(screen.getByText("Question 3 of 3")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Online/ }));
    });
    const sent = (await api.tasks.get(task.id))?.messages.at(-1)?.text;
    expect(sent).toBe("Who is it for?\n→ Engineers and managers\n\nHow long?\n→ Two hours\n\nWhere?\n→ Online");

    // The answered round is one folded line that opens onto each question and its answer.
    const line = await screen.findByRole("button", { name: "You answered 3 questions" });
    expect(line.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Two hours")).toBeNull();
    fireEvent.click(line);
    expect(screen.getByText("How long?")).toBeTruthy();
    expect(screen.getByText("Two hours")).toBeTruthy();
  });

  it("is still on the same question, with its text, after opening another task and coming back", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Plan the visit", attachments: [] });
    await api.tasks.start({ projectId: project.id, brief: "Book the room", attachments: [] });
    act(() =>
      api.emit(task.id, {
        type: "question",
        question: { id: "r5", text: "Day?", options: ["Mon", "Fri"], more: [{ text: "Room?", options: ["A", "B"] }] },
      }),
    );
    render(<App userName="Giulia" api={api} />);
    const openTask = async (title: string) => {
      const [row] = await screen.findAllByText(title);
      await act(async () => {
        fireEvent.click(row as HTMLElement);
      });
    };
    await openTask("Plan the visit");
    fireEvent.click(screen.getByRole("button", { name: /^1Mon$/ }));
    await write(await screen.findByRole("textbox"), "The big one");
    await openTask("Book the room");
    await openTask("Plan the visit");
    // The text typed for the second question comes back on the second question, not on the first.
    expect(screen.getByText("Room?")).toBeTruthy();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("The big one");
  });

  it("clears the box when the last answer is an option, even if sending it fails", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Plan the visit", attachments: [] });
    act(() =>
      api.emit(task.id, {
        type: "question",
        question: { id: "r3", text: "Day?", options: ["Mon", "Fri"], more: [{ text: "Room?", options: ["A", "B"] }] },
      }),
    );
    api.tasks.answer = async () => {
      throw new Error("offline");
    };
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Plan the visit");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    fireEvent.click(screen.getByRole("button", { name: /^1Mon$/ }));
    await write(await screen.findByRole("textbox"), "stale text");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^2B$/ }));
    });
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  });

  it("keeps what was typed when stepping back, and won't send a round too long for one message", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Plan the course", attachments: [] });
    act(() =>
      api.emit(task.id, {
        type: "question",
        question: {
          id: "r2",
          text: "Who?",
          options: ["A", "B"],
          more: [{ text: "Notes?", options: ["None", "Some"] }],
        },
      }),
    );
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Plan the course");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    fireEvent.click(screen.getByRole("button", { name: /^1A$/ }));
    await write(await screen.findByRole("textbox"), "half typed");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: /^1A$/ }));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("half typed");

    // Focus follows the question, so the keyboard carries on from there.
    expect(document.activeElement?.textContent).toMatch(/Notes\?/);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(document.activeElement?.textContent).toMatch(/Who\?/);
    // Typing there keeps the focus in the box, keystroke after keystroke.
    const box = screen.getByRole("textbox");
    box.focus();
    for (const text of ["t", "ty", "typ"]) {
      await write(box, text);
      expect(document.activeElement).toBe(box);
    }
    // Text typed and then replaced by an option doesn't come back.
    await write(await screen.findByRole("textbox"), "typed first");
    fireEvent.click(screen.getByRole("button", { name: /^1A$/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
    expect(screen.getByRole("button", { name: /^1A$/ }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /^1A$/ }));

    // Two answers that each fit, but not together.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await write(await screen.findByRole("textbox"), "x".repeat(60_000));
    fireEvent.click(screen.getByRole("button", { name: "Next question" }));
    await write(await screen.findByRole("textbox"), "y".repeat(60_000));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    expect(screen.getByRole("alert").textContent).toMatch(/answers together are longer/);
    expect((await api.tasks.get(task.id))?.status).toBe("needs-you");
  });
});

describe("long messages", () => {
  it("won't send a text longer than a message holds, and says to attach it", async () => {
    render(<App userName="Giulia" api={createMemoryApi()} />);
    await write(await screen.findByRole("textbox"), "x".repeat(100_001));
    expect(screen.getByRole("button", { name: "Start task" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/Attach it as a file/);
  });

  it("folds a long brief behind Show all", async () => {
    const api = createMemoryApi();
    const brief = `Summarise this email. ${"Lorem ipsum dolor sit amet. ".repeat(80)}THE END`;
    await api.tasks.start({ projectId: null, brief, attachments: [] });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText(/^Summarise this email/);
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    expect(document.querySelector(".you")?.textContent).not.toMatch(/THE END/);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    });
    expect(document.querySelector(".you")?.textContent).toMatch(/THE END/);
  });
});

describe("the files of a task", () => {
  it("shows a file picked in the side panel, and lists the attached files as used", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Proposals", folder: "/home/giulia/Proposals" });
    const task = await api.tasks.start({
      projectId: project.id,
      brief: "Compare the offers",
      attachments: ["/home/giulia/offer.pdf"],
    });
    act(() => {
      api.emit(task.id, { type: "file", change: { path: "/home/giulia/Proposals/a.docx", kind: "add", role: "made" } });
      api.emit(task.id, { type: "file", change: { path: "/home/giulia/Proposals/b.xlsx", kind: "add", role: "made" } });
      api.emit(task.id, {
        type: "file",
        change: { path: "/home/giulia/Proposals/prices.xlsx", kind: "update", role: "used" },
      });
    });
    render(<App userName="Giulia" api={api} />);
    // Find first, then act: waiting inside act holds back the updates the wait is for.
    const [open] = await screen.findAllByText("Compare the offers");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    // The newest file shows first; picking the other one in the side panel switches the card to it.
    expect(screen.getByRole("tab", { name: "b.xlsx" }).getAttribute("aria-selected")).toBe("true");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "a.docx" }));
    });
    expect(screen.getByRole("tab", { name: "a.docx" }).getAttribute("aria-selected")).toBe("true");
    const panel = within(document.querySelector(".rp") as HTMLElement);
    expect(panel.getByText("Used")).toBeTruthy();
    expect(panel.getByText("offer.pdf")).toBeTruthy();
    // The attachment says it was attached; a file the task only read doesn't.
    expect(panel.getAllByText("Attached")).toHaveLength(1);
    expect(panel.getByText("prices.xlsx")).toBeTruthy();
  });
});

describe("projects", () => {
  it("creates a project from a folder and names it after the folder", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    expect(screen.getByText(/No projects yet/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Choose folder" }));
    });
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Proposals");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create project" }));
    });
    await waitFor(() => expect(screen.getByRole("heading", { name: "Proposals" })).toBeTruthy());
  });

  it("says so when a project's history fails to load", async () => {
    const api = createMemoryApi();
    api.tasks.listForProject = async () => {
      throw new Error("Couldn't read the tasks");
    };
    render(<App userName="Giulia" api={api} />);
    fireEvent.click(screen.getByRole("button", { name: "Projects" }));
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: "Choose folder" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Create project" }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole("button", { name: /^Proposals/ }));
    });
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't read the tasks/);
  });

  it("shows the version and build in About, the last item in Settings", () => {
    render(<App userName="Giulia" api={createMemoryApi()} />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByText(`${versionLabel(__APP_VERSION__)} · build ${__APP_BUILD__}`)).toBeTruthy();
  });

  it("shows a placeholder for a section that can't work without the main process", () => {
    const settings = { ...DEFAULT_SETTINGS, name: "Giulia", level: "intermediate" as const, setupDone: true };
    // Every section is built now; without the main process, as in a plain browser, the board has nothing to list.
    render(<App userName="Giulia" settings={settings} />);
    fireEvent.click(screen.getByRole("button", { name: "Board" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toMatch(/arrives in a later version/);
  });
});

describe("an answer as it's written", () => {
  const started = async (brief: string) => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief, attachments: [] });
    act(() => api.emit(task.id, { type: "withdrawn", id: "q1" }));
    return { api, task };
  };
  const open = async (title: string) => {
    const [row] = await screen.findAllByText(title);
    await act(async () => {
      fireEvent.click(row as HTMLElement);
    });
  };

  it("shows the words as they come, from the start even when the task opens halfway, then the whole answer", async () => {
    const { api, task } = await started("Sum up the calls");
    act(() => api.emit(task.id, { type: "text", text: "Both calls " }));
    render(<App userName="Giulia" api={api} />);
    await open("Sum up the calls");
    act(() => api.emit(task.id, { type: "text", text: "went well. " }));
    expect(await screen.findByText("Both calls went well.")).toBeTruthy();

    act(() => {
      api.emit(task.id, { type: "message", text: "Both calls went well. Mark wants a proposal by Friday." });
      api.emit(task.id, { type: "done" });
    });
    expect(await screen.findByText("Both calls went well. Mark wants a proposal by Friday.")).toBeTruthy();
    // The draft went with the message: the text shows once.
    expect(screen.queryByText("Both calls went well.")).toBeNull();
  });

  it("moves the words written before a step into the activity as a note, and starts the answer afresh", async () => {
    const { api, task } = await started("Write the quote");
    render(<App userName="Giulia" api={api} />);
    await open("Write the quote");
    act(() => api.emit(task.id, { type: "text", text: "The table rows came out of order, I'm fixing them." }));
    expect(await screen.findByText("The table rows came out of order, I'm fixing them.")).toBeTruthy();
    act(() => {
      api.emit(task.id, {
        type: "activity",
        kind: "note",
        target: "The table rows came out of order, I'm fixing them.",
      });
      api.emit(task.id, { type: "activity", kind: "edit", target: "Quote.docx" });
      api.emit(task.id, { type: "text", text: "The quote is ready." });
    });
    expect(await screen.findByText("The quote is ready.")).toBeTruthy();
    // Once, in the activity, and no longer as the start of the answer.
    const note = screen.getByText("The table rows came out of order, I'm fixing them.");
    expect(note.closest(".activity")).toBeTruthy();

    act(() => {
      api.emit(task.id, { type: "message", text: "The quote is ready." });
      api.emit(task.id, { type: "done" });
    });
    // The note stays in what it did, folded with the rest of the turn after the end.
    fireEvent.click(await screen.findByRole("button", { name: /^Worked for|^How it got there/ }));
    const folded = await screen.findByRole("button", { name: /What it did \(2\)/ });
    await act(async () => {
      fireEvent.click(folded);
    });
    expect(screen.getByText("The table rows came out of order, I'm fixing them.").closest(".activity")).toBeTruthy();
  });

  it("leaves out the brief check when the answer stayed in the chat", async () => {
    const { api, task } = await started("Take stock of the calls");
    act(() => {
      api.emit(task.id, {
        type: "review",
        review: { asked: [{ text: "Take stock" }], decided: [], checkYourself: [] },
      });
      api.emit(task.id, { type: "message", text: "Here's where things stand." });
      api.emit(task.id, { type: "done" });
    });
    render(<App userName="Giulia" api={api} />);
    await open("Take stock of the calls");
    expect(await screen.findByText("Here's where things stand.")).toBeTruthy();
    expect(screen.queryByText("Check it against your brief")).toBeNull();
  });
});

describe("a running task", () => {
  it("says it's working until it stops", async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await screen.findByText("Who pays the insurance?");
    // While it waits for the user, the question is the status, not the working line.
    expect(screen.queryByText("Working on it")).toBeNull();

    const [task] = await api.tasks.list();
    act(() => api.emit(task?.id ?? "", { type: "withdrawn", id: "q1" }));
    expect((await screen.findByText("Working on it")).closest(".working")?.textContent).toBe("Working on it");
    // Two signs while it works: the line above the composer and the icon in Recent. The header shows none.
    expect(screen.queryByText("working")).toBeNull();
    expect(screen.getAllByRole("img", { name: "working" })).toHaveLength(1);
    expect(screen.queryByText("writing · 1 of 2")).toBeNull();
    // On hover the … covers the icon, so the row itself says the state in its tooltip.
    expect(screen.getByRole("button", { name: /Write a proposal.*working/ }).getAttribute("title")).toBe("working");

    act(() => api.emit(task?.id ?? "", { type: "stopped" }));
    expect(screen.queryByText("Working on it")).toBeNull();
  });
});

describe("the account row", () => {
  it("opens Settings from the gear", () => {
    render(<App userName="Giulia" api={createMemoryApi()} />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("button", { name: "Settings" }).getAttribute("aria-current")).toBe("page");
  });

  it("opens the profile from the name, and saves what the AI should know", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const saved: unknown[] = [];
    const settings = await api.settings.get();
    render(<App userName="Giulia" api={api} settings={settings} onSettings={(s) => saved.push(s)} />);
    fireEvent.click(screen.getByRole("button", { name: "Giulia, About you" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("About you");
    fireEvent.change(screen.getByRole("textbox", { name: "What you do" }), {
      target: { value: "I run AI courses for companies" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "What else the AI should know" }), {
      target: { value: "Short documents, please." },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(await api.settings.get()).toMatchObject({
      work: "I run AI courses for companies",
      notes: "Short documents, please.",
    });
    expect(saved).toHaveLength(1);
  });

  it("reads as saved after saving text with spaces around it", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const initial = await api.settings.get();
    const { rerender } = render(<App userName="Giulia" api={api} settings={initial} />);
    fireEvent.click(screen.getByRole("button", { name: "Giulia, About you" }));
    fireEvent.change(screen.getByRole("textbox", { name: "What you do" }), { target: { value: "  Writer  " } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    rerender(<App userName="Giulia" api={api} settings={await api.settings.get()} />);
    expect((screen.getByRole("textbox", { name: "What you do" }) as HTMLInputElement).value).toBe("Writer");
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Saved. The next tasks will use it.")).toBeTruthy();
  });

  it("keeps what the user typed while the profile was saving", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const update = api.settings.update;
    let finish: () => void = () => {};
    api.settings.update = (patch) => new Promise((resolve) => (finish = () => resolve(update(patch))));
    render(<App userName="Giulia" api={api} settings={await api.settings.get()} />);
    fireEvent.click(screen.getByRole("button", { name: "Giulia, About you" }));
    const work = screen.getByRole("textbox", { name: "What you do" }) as HTMLInputElement;
    await write(work, "Writer");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await write(work, "Writer and trainer");
    await act(async () => finish());
    expect(work.value).toBe("Writer and trainer");
  });
});

describe("the task menu in Recent", () => {
  const started = async () => {
    const api = createMemoryApi();
    render(<App userName="Giulia" api={api} />);
    await write(await screen.findByRole("textbox"), "Write a proposal");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    });
    await screen.findByText("Who pays the insurance?");
    const [task] = await api.tasks.list();
    act(() => api.emit(task?.id ?? "", { type: "stopped" }));
    return api;
  };

  it("renames a task in place", async () => {
    const api = await started();
    api.pickInMenu("rename");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "More for Write a proposal" }));
    });
    const field = screen.getByRole("textbox", { name: "Rename" });
    await write(field, "Alpi proposal");
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(await screen.findByRole("button", { name: "More for Alpi proposal" })).toBeTruthy();
    expect((await api.tasks.list())[0]?.title).toBe("Alpi proposal");
  });

  it("keeps the old name on Escape", async () => {
    const api = await started();
    api.pickInMenu("rename");
    await act(async () => {
      fireEvent.contextMenu(screen.getByRole("button", { name: "More for Write a proposal" }));
    });
    const field = screen.getByRole("textbox", { name: "Rename" });
    await write(field, "Something else");
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Rename" })).toBeNull();
    expect((await api.tasks.list())[0]?.title).toBe("Write a proposal");
  });

  it("deletes a task from a right-click and leaves its screen", async () => {
    const api = await started();
    api.pickInMenu("delete");
    const row = screen.getAllByRole("button", { name: /Write a proposal/ })[0];
    await act(async () => {
      if (row) fireEvent.contextMenu(row);
    });
    const card = await screen.findByRole("alertdialog");
    expect(within(card).getByText('Delete "Write a proposal"?')).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Delete" }).classList.contains("danger")).toBe(true);
    // Cancel keeps the task and its screen.
    await answer("Cancel");
    expect(await api.tasks.list()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "More for Write a proposal" })).toBeTruthy();
    await act(async () => {
      if (row) fireEvent.contextMenu(row);
    });
    await answer("Delete");
    await waitFor(() => expect(screen.queryByRole("button", { name: "More for Write a proposal" })).toBeNull());
    expect(await api.tasks.list()).toEqual([]);
    expect(screen.queryByText("Who pays the insurance?")).toBeNull();
  });
});

describe("copying a message", () => {
  it("copies the agent's message and the user's with their formatting", async () => {
    const writes: ClipboardItem[][] = [];
    const texts: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        write: async (items: ClipboardItem[]) => void writes.push(items),
        writeText: async (text: string) => void texts.push(text),
      },
    });
    class Item {
      constructor(readonly parts: Record<string, Blob>) {}
    }
    vi.stubGlobal("ClipboardItem", Item);
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "**Sum up** the calls", attachments: [] });
    act(() => {
      api.emit(task.id, { type: "withdrawn", id: "q1" });
      api.emit(task.id, { type: "message", text: "Two **calls** done." });
    });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText("Sum up the calls");
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    const [brief, message] = screen.getAllByRole("button", { name: "Copy" });
    await act(async () => fireEvent.click(brief as HTMLElement));
    const mine = (writes[0]?.[0] as unknown as Item | undefined)?.parts ?? {};
    expect(await mine["text/plain"]?.text()).toBe("Sum up the calls");
    expect(await mine["text/html"]?.text()).toContain("<strong>Sum up</strong>");
    await act(async () => fireEvent.click(message as HTMLElement));
    expect(texts).toEqual([]);
    expect(writes).toHaveLength(2);
    const parts = (writes[1]?.[0] as unknown as Item | undefined)?.parts ?? {};
    expect(await parts["text/plain"]?.text()).toBe("Two calls done.");
    expect(await parts["text/html"]?.text()).toContain("<strong>calls</strong>");
    expect(screen.getAllByRole("button", { name: "Copied" })).toHaveLength(2);
    vi.unstubAllGlobals();
  });
});

describe("a message with text that looks like HTML", () => {
  it("shows and copies the user's text as written, with its bold, while the AI's answer reads as before", async () => {
    const writes: ClipboardItem[][] = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { write: async (items: ClipboardItem[]) => void writes.push(items), writeText: async () => {} },
    });
    class Item {
      constructor(readonly parts: Record<string, Blob>) {}
    }
    vi.stubGlobal("ClipboardItem", Item);
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    // A brief from before the task box wrote Markdown, or a job's request: plain text.
    const brief = "**Replace** <name> with the account name\n\n- keep <b>the title</b>";
    const task = await api.tasks.start({ projectId: project.id, brief, attachments: [] });
    act(() => {
      api.emit(task.id, { type: "withdrawn", id: "q1" });
      api.emit(task.id, { type: "message", text: "Done: <b>bold</b> and <em>gone</em>." });
    });
    render(<App userName="Giulia" api={api} />);
    const [open] = await screen.findAllByText(/^Replace/);
    await act(async () => {
      fireEvent.click(open as HTMLElement);
    });
    const mine = document.querySelector(".you") as HTMLElement;
    expect(mine.querySelector("strong")?.textContent).toBe("Replace");
    expect(mine.textContent).toContain("Replace <name> with the account name");
    expect(mine.querySelector("li")?.textContent).toBe("keep <b>the title</b>");
    expect(mine.querySelector("b")).toBeNull();
    const [copy] = screen.getAllByRole("button", { name: "Copy" });
    await act(async () => fireEvent.click(copy as HTMLElement));
    const parts = (writes[0]?.[0] as unknown as Item | undefined)?.parts ?? {};
    expect(await parts["text/plain"]?.text()).toBe("Replace <name> with the account name\n\n- keep <b>the title</b>");
    expect(await parts["text/html"]?.text()).toContain("<strong>Replace</strong> &lt;name&gt;");
    // The AI's answer keeps reading its HTML as before.
    expect(screen.getByText("bold").tagName).toBe("B");
    vi.unstubAllGlobals();
  });
});

describe("a notification click", () => {
  it("opens the task it was about, even one older than the recent list", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const task = await api.tasks.start({ projectId: project.id, brief: "Write the course outline", attachments: [] });
    // The recent list leaves it out, as it would with 50 newer tasks.
    vi.spyOn(api.tasks, "list").mockResolvedValue([]);
    render(<App userName="Giulia" api={api} />);
    await screen.findAllByText(/Giulia/);
    expect(screen.queryByText("Write the course outline")).toBeNull();
    await act(async () => api.openFromOutside(task.id));
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("opens the task when the click came before the window was listening, as the main process keeps it", async () => {
    const api = createMemoryApi({ name: "Giulia", setupDone: true });
    const task = await api.tasks.start({ projectId: null, brief: "Write the course outline", attachments: [] });
    // Root hasn't loaded the settings yet, so the app that listens for clicks isn't there.
    render(<Root api={api} />);
    await act(async () => api.openFromOutside(task.id));
    expect(await screen.findByRole("button", { name: "Stop" })).toBeTruthy();
  });

  it("says a deleted task is gone, and only the latest click opens", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Courses", folder: "/home/giulia/Courses" });
    const first = await api.tasks.start({ projectId: project.id, brief: "First outline", attachments: [] });
    const second = await api.tasks.start({ projectId: project.id, brief: "Second outline", attachments: [] });
    render(<App userName="Giulia" api={api} />);
    await screen.findAllByText("Second outline");
    await act(async () => api.openFromOutside("deleted"));
    expect(await screen.findByText("That task isn't there any more.")).toBeTruthy();
    // The first lookup answers last, but the second click is the one that counts.
    const get = api.tasks.get;
    vi.spyOn(api.tasks, "get").mockImplementation(async (id) => {
      if (id === first.id) await new Promise((r) => setTimeout(r, 30));
      return get(id);
    });
    await act(async () => {
      api.openFromOutside(first.id);
      api.openFromOutside(second.id);
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.getAllByText("Second outline").length).toBeGreaterThan(1);
  });
});
