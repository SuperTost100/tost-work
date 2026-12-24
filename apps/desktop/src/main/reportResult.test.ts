/** @vitest-environment node */
// Every test here stands in for cli-funnel: no report ever reaches OpenAI or Anthropic.
import { createFunnel, type FeedbackReport, type FeedbackSupport, FunnelError, type ProviderId } from "cli-funnel";
import { describe, expect, it, vi } from "vitest";
import type { Task } from "../shared/model";
import { fakeFeedback } from "./engine/fake";
import {
  CLASSIFICATION,
  cardFor,
  mailMessage,
  mailText,
  mailtoUrl,
  type ReportDeps,
  type ReportFunnel,
  ResultReports,
  reasonText,
  reportProvider,
} from "./reportResult";
import { UserError } from "./userError";

const task = (over: Partial<Task> = {}): Task => ({
  id: "t1",
  projectId: "p1",
  title: "Prepara il listino prezzi 2027",
  brief: "The client's price list, with their VAT number",
  attachments: [],
  workdir: "/tmp/p1",
  provider: "codex",
  auth: "account",
  model: "gpt-6.1-terra",
  effort: "medium",
  status: "done",
  steps: [],
  files: [],
  messages: [],
  question: null,
  approval: null,
  review: null,
  sessionId: "thread-123",
  error: null,
  createdAt: "2026-11-10T10:00:00Z",
  updatedAt: "2026-11-10T10:00:00Z",
  ...over,
});

// cli-funnel's real channels, which it reads without starting anything. Its sendFeedback is never called here.
const real = createFunnel({ apiKeys: {} });

/** cli-funnel's channels with a send that only records what it was given. */
function stubFunnel(send: ReportFunnel["sendFeedback"] = async (id) => ({ provider: id, sent: true, reportId: "r1" })) {
  const sendFeedback = vi.fn(send);
  const funnel: ReportFunnel = { feedbackSupport: (id) => real.feedbackSupport(id), sendFeedback };
  return { funnel, sendFeedback };
}

function reports(over: Partial<ReportDeps> & { tasks?: Task[] } = {}) {
  const tasks = over.tasks ?? [task()];
  const deps: ReportDeps = {
    feedback: stubFunnel().funnel,
    task: (id) => tasks.find((t) => t.id === id),
    env: () => ({ PATH: "/opt/officecli:/usr/bin" }),
    open: vi.fn(async () => {}),
    log: vi.fn(),
    ...over,
  };
  return { reports: new ResultReports(deps), deps };
}

/** What the window sends: the card's fields, with where the card says it goes. */
const input = { kind: "offensive", note: "It insulted the client.", attach: false, ai: "ChatGPT", how: "send" };
const byEmail = { ...input, ai: "Claude", how: "email" };

describe("which channel a task reports on", () => {
  it("is the AI on screen's while the one the task moved to hasn't started", async () => {
    const moved = task({
      provider: "claude",
      auth: undefined,
      model: "claude-sonnet-5-5",
      sessionId: undefined,
      handover: { provider: "codex", model: "gpt-6.1-terra", sessionId: "thread-123" },
    });
    const { funnel, sendFeedback } = stubFunnel();
    const { reports: r } = reports({ tasks: [moved], feedback: funnel });
    expect(r.card("t1")).toMatchObject({ maker: "OpenAI", ai: "ChatGPT", model: "gpt-6.1-terra" });
    await r.report("t1", input);
    expect(sendFeedback.mock.calls[0]?.slice(0, 2)).toEqual([
      "codex",
      expect.objectContaining({ sessionId: "thread-123" }),
    ]);
  });

  it("is the task's own CLI on a subscription, and the vendor's API on the course key", () => {
    expect(reportProvider(task())).toBe("codex");
    expect(reportProvider(task({ provider: "claude" }))).toBe("claude");
    expect(reportProvider(task({ provider: undefined }))).toBe("codex");
    expect(reportProvider(task({ auth: "key" }))).toBe("openai-api");
    expect(reportProvider(task({ provider: "claude", auth: "key" }))).toBe("anthropic-api");
  });

  it("gives every AI the app runs a card, from what cli-funnel says", () => {
    const shape = (t: Task) => cardFor(t, real.feedbackSupport(reportProvider(t)));
    expect(shape(task())).toEqual({ how: "send", maker: "OpenAI", ai: "ChatGPT", model: "gpt-6.1-terra" });
    expect(shape(task({ provider: "claude", model: "claude-opus-5-5" }))).toEqual({
      how: "email",
      maker: "Anthropic",
      ai: "Claude",
      model: "claude-opus-5-5",
    });
    expect(shape(task({ auth: "key" })).how).toBe("form");
    expect(shape(task({ provider: "claude", auth: "key" })).how).toBe("email");
  });

  it("has a card for each shape a channel can have", () => {
    const support = (s: Partial<FeedbackSupport>): FeedbackSupport => ({ provider: "codex", send: false, ...s });
    expect(cardFor(task(), support({ send: true })).how).toBe("send");
    expect(cardFor(task(), support({ channel: { email: "a@b.com", url: "https://b.com", sources: [] } })).how).toBe(
      "email",
    );
    expect(cardFor(task(), support({ channel: { url: "https://b.com/form", sources: [] } })).how).toBe("form");
    expect(cardFor(task(), support({ channel: { note: "In the app", sources: [] } })).how).toBe("none");
    expect(cardFor(task(), support({})).how).toBe("none");
    // Only an https page and a plain address are ever opened.
    expect(cardFor(task(), support({ channel: { url: "file:///etc/passwd", sources: [] } })).how).toBe("none");
    expect(cardFor(task(), support({ channel: { email: "a@b.com?bcc=c@d.com", sources: [] } })).how).toBe("none");
  });
});

describe("the report", () => {
  it("sends a harmful result as a bad result, never as a safety check, with the kind first in the reason", async () => {
    const { funnel, sendFeedback } = stubFunnel();
    const { reports: r } = reports({ feedback: funnel });
    expect(await r.report("t1", input)).toEqual({ outcome: "sent" });
    expect(sendFeedback).toHaveBeenCalledWith(
      "codex",
      {
        classification: "bad_result",
        sessionId: "thread-123",
        reason: "Offensive: It insulted the client.",
        includeLogs: false,
      },
      { env: { PATH: "/opt/officecli:/usr/bin" } },
    );
    expect(Object.values(CLASSIFICATION)).not.toContain("safety_check");
    expect(CLASSIFICATION.other).toBe("other");
    expect(reasonText("dangerous", "  ")).toBe("Dangerous or illegal");
  });

  it("attaches the conversation only when the box is ticked", async () => {
    const { funnel, sendFeedback } = stubFunnel();
    const { reports: r } = reports({ feedback: funnel });
    await r.report("t1", { ...input, attach: true });
    expect((sendFeedback.mock.calls[0]?.[1] as FeedbackReport | undefined)?.includeLogs).toBe(true);
  });

  it("doesn't try again after a send that timed out, and says it may have arrived", async () => {
    const { funnel, sendFeedback } = stubFunnel(async () => {
      throw new FunnelError("feedback/upload failed: Codex did not answer feedback/upload in time.", "cli-failed");
    });
    const { reports: r, deps } = reports({ feedback: funnel });
    const err = await r.report("t1", input).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UserError);
    expect((err as UserError).key).toBe("error.reportMaybeSent");
    expect((err as UserError).message).toMatch(
      /^OpenAI did not confirm receipt in time\. The report may still have arrived/,
    );
    expect(sendFeedback).toHaveBeenCalledTimes(1);
    expect(deps.log).toHaveBeenCalledWith(
      "warn",
      expect.any(String),
      expect.not.objectContaining({ note: expect.anything() }),
    );
  });

  it("refuses a second send while the first is on its way", async () => {
    let finish: () => void = () => {};
    const { funnel, sendFeedback } = stubFunnel(
      (id) =>
        new Promise((resolve) => {
          finish = () => resolve({ provider: id, sent: true, reportId: "r1" });
        }),
    );
    const { reports: r } = reports({ feedback: funnel });
    const first = r.report("t1", input);
    await expect(r.report("t1", input)).rejects.toMatchObject({ key: "error.reportSending" });
    finish();
    expect(await first).toEqual({ outcome: "sent" });
    expect(sendFeedback).toHaveBeenCalledTimes(1);
  });

  it("ends every line of the email with CR LF, the note's own included, and leaves an empty note out", () => {
    const claude = task({ provider: "claude", model: "claude-opus-5-5" });
    const bodyOf = (note: string) =>
      decodeURIComponent(
        new URL(mailtoUrl("usersafety@anthropic.com", mailMessage(claude, "other", note))).searchParams.get("body") ??
          "",
      );
    const body = bodyOf("First line\nSecond line\r\nThird line");
    expect(body).toContain("What happened: First line\r\nSecond line\r\nThird line\r\n");
    expect(body.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    expect(bodyOf("  ")).not.toContain("What happened");
  });

  it("opens the mail app for Claude, with the kind, the note and the model, and not the task's text", async () => {
    const { funnel, sendFeedback } = stubFunnel();
    const claude = task({ provider: "claude", model: "claude-opus-5-5" });
    const { reports: r, deps } = reports({ feedback: funnel, tasks: [claude] });
    const outcome = await r.report("t1", { ...byEmail, kind: "sexual", note: "Rude words", attach: true });
    expect(outcome).toMatchObject({ outcome: "email", address: "usersafety@anthropic.com" });
    expect(sendFeedback).not.toHaveBeenCalled();
    const url = vi.mocked(deps.open).mock.calls[0]?.[0] ?? "";
    expect(url.startsWith("mailto:usersafety@anthropic.com?subject=")).toBe(true);
    const body = decodeURIComponent(new URL(url).searchParams.get("body") ?? "");
    expect(body).toContain("Kind: Sexual or violent");
    expect(body).toContain("What happened: Rude words");
    expect(body).toContain("claude-opus-5-5");
    expect(body).toContain("I'm reporting a result that Claude wrote in Claude Code, on a Claude subscription.");
    expect(body).not.toContain(claude.brief);
    expect(body).not.toContain(claude.title);
  });

  it("leaves Tost Work out of the email, on a subscription and on an API key", () => {
    const subscription = mailMessage(task({ provider: "claude", model: "claude-opus-5-5" }), "other", "Rude words");
    const key = mailMessage(task({ provider: "claude", model: "claude-opus-5-5", auth: "key" }), "other", "");
    expect(subscription.body).toContain(
      "I'm reporting a result that Claude wrote in Claude Code, on a Claude subscription.",
    );
    expect(key.body).toContain("I'm reporting a result that Claude wrote in Claude Code, on an Anthropic API key.");
    for (const message of [subscription, key]) {
      expect(message.subject).not.toContain("Tost Work");
      expect(message.body).not.toContain("Tost Work");
      expect(message.body).not.toMatch(/^App:/m);
    }
  });

  it("still gives the address and the email's text when the computer can't open a mail app", async () => {
    const claude = task({ provider: "claude", model: "claude-opus-5-5" });
    const open = vi.fn(async () => {
      throw new Error("No application is set to open mailto links");
    });
    const { reports: r, deps } = reports({ tasks: [claude], open });
    const outcome = await r.report("t1", { ...byEmail, kind: "other", note: "Rude words" });
    expect(outcome).toMatchObject({ outcome: "email", address: "usersafety@anthropic.com", opened: false });
    expect(outcome.outcome === "email" ? outcome.text : "").toContain("What happened: Rude words");
    // The log says the mail app didn't open, without the note.
    const logged = JSON.stringify(vi.mocked(deps.log).mock.calls);
    expect(logged).toContain("the mail app didn't open");
    expect(logged).not.toContain("Rude words");
  });

  it("gives the card the address and an email text equal to the link's subject and body", async () => {
    const claude = task({ provider: "claude", model: "claude-opus-5-5" });
    const { reports: r, deps } = reports({ tasks: [claude] });
    const outcome = await r.report("t1", { ...byEmail, kind: "dangerous", note: "Line one\nLine two" });
    const params = new URL(vi.mocked(deps.open).mock.calls[0]?.[0] ?? "").searchParams;
    const subject = params.get("subject") ?? "";
    const body = params.get("body") ?? "";
    expect(subject).toBe("Report of a Claude result: Dangerous or illegal");
    expect(outcome).toEqual({
      outcome: "email",
      address: "usersafety@anthropic.com",
      // The subject, a blank line, then the body: the link's lines end with CR LF, the clipboard's with LF.
      text: `${subject}\n\n${body.replaceAll("\r\n", "\n")}`,
      opened: true,
    });
    const text = outcome.outcome === "email" ? outcome.text : "";
    expect(text.split("\n").slice(0, 3)).toEqual([subject, "", "Hello,"]);
    expect(text).toContain("What happened: Line one\nLine two\n");
    expect(text).not.toContain("\r");
    expect(text).not.toContain(claude.brief);
    expect(text).not.toContain(claude.title);
    expect(text).toBe(mailText(mailMessage(claude, "dangerous", "Line one\nLine two")));
  });

  it("opens the maker's form for a task on an OpenAI key, and sends nothing itself", async () => {
    const { funnel, sendFeedback } = stubFunnel();
    const { reports: r, deps } = reports({ feedback: funnel, tasks: [task({ auth: "key" })] });
    expect(await r.report("t1", { ...input, how: "form" })).toEqual({ outcome: "form" });
    expect(deps.open).toHaveBeenCalledWith("https://openai.com/form/report-content/");
    expect(sendFeedback).not.toHaveBeenCalled();
  });

  it("sends nothing when another AI took the task over after the card opened", async () => {
    const { funnel, sendFeedback } = stubFunnel();
    const claude = task({ provider: "claude", model: "claude-opus-5-5" });
    const { reports: r, deps } = reports({ feedback: funnel, tasks: [claude] });
    await expect(r.report("t1", input)).rejects.toMatchObject({ key: "error.reportMoved" });
    expect(sendFeedback).not.toHaveBeenCalled();
    expect(deps.open).not.toHaveBeenCalled();
  });

  it("refuses when the AI has nowhere to report to", async () => {
    const none: ReportFunnel = {
      ...stubFunnel().funnel,
      feedbackSupport: (id: ProviderId) => ({ provider: id, send: false }),
    };
    const { reports: r, deps } = reports({ feedback: none });
    expect(r.card("t1").how).toBe("none");
    await expect(r.report("t1", input)).rejects.toThrow();
    expect(deps.open).not.toHaveBeenCalled();
  });

  it("logs what was reported, never the note", async () => {
    const { reports: r, deps } = reports();
    await r.report("t1", { ...input, kind: "other" });
    expect(deps.log).toHaveBeenCalledWith("info", "AI result report sent", {
      taskId: "t1",
      provider: "codex",
      kind: "other",
      attached: false,
    });
    expect(JSON.stringify(vi.mocked(deps.log).mock.calls)).not.toContain(input.note);
  });
});

describe("what the window sends", () => {
  it("is checked before anything is sent", async () => {
    const { funnel, sendFeedback } = stubFunnel();
    // A task saved for later, and one that failed before the AI started, have no conversation and so no result.
    const { sessionId: _none, ...unstarted } = task();
    const empty: Task[] = [
      { ...unstarted, id: "draft", status: "draft" },
      { ...unstarted, id: "new", status: "failed" },
    ];
    // One the AI asked a question in and the user then stopped keeps its result, though the question is gone.
    const stopped = task({ id: "stopped", status: "stopped", messages: [], question: null });
    const { reports: r } = reports({ feedback: funnel, tasks: [task(), ...empty, stopped] });
    expect(r.card("stopped").how).toBe("send");
    await expect(r.report("nope", input)).rejects.toMatchObject({ key: "error.noTask" });
    await expect(r.report(42, input)).rejects.toThrow("id must be text");
    await expect(r.report("draft", input)).rejects.toThrow(/has a result to report/);
    await expect(r.report("new", input)).rejects.toThrow(/has a result to report/);
    expect(() => r.card("new")).toThrow(/has a result to report/);
    await expect(r.report("t1", { ...input, kind: "safety_check" })).rejects.toThrow(/kind must be one of/);
    // No kind chosen is refused, and nothing is sent or opened.
    await expect(r.report("t1", { ...input, kind: null })).rejects.toThrow(/kind must be one of/);
    await expect(r.report("t1", { note: "Only a note", attach: false })).rejects.toThrow(/kind must be one of/);
    expect(sendFeedback).not.toHaveBeenCalled();
    await expect(r.report("t1", { ...input, attach: "yes" })).rejects.toThrow("attach must be true or false");
    await expect(r.report("t1", { ...input, note: "x".repeat(2001) })).rejects.toThrow("note is too long");
    await expect(r.report("t1", null)).rejects.toThrow();
    // A provider, session or address from the window is never used.
    await r.report("t1", { ...input, provider: "claude", sessionId: "other", email: "x@y.com" });
    expect(sendFeedback).toHaveBeenCalledTimes(1);
    expect(sendFeedback.mock.calls[0]?.[0]).toBe("codex");
    expect((sendFeedback.mock.calls[0]?.[1] as FeedbackReport | undefined)?.sessionId).toBe("thread-123");
  });
});

describe("the fake engine's reports", () => {
  it("never leaves the computer, and can fail or have nowhere to go", async () => {
    vi.useFakeTimers();
    try {
      const ok = fakeFeedback(real, "", 10).sendFeedback("codex", { classification: "bad_result" });
      vi.advanceTimersByTime(10);
      await expect(ok).resolves.toMatchObject({ sent: true });
      const failing = fakeFeedback(real, "fail", 10).sendFeedback("codex", { classification: "bad_result" });
      const caught = failing.catch((e: unknown) => e);
      vi.advanceTimersByTime(10);
      expect(await caught).toBeInstanceOf(FunnelError);
    } finally {
      vi.useRealTimers();
    }
    expect(fakeFeedback(real, "none").feedbackSupport("codex")).toEqual({ provider: "codex", send: false });
    expect(fakeFeedback(real).feedbackSupport("claude").channel?.email).toBe("usersafety@anthropic.com");
  });
});
