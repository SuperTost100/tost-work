/** @vitest-environment node */
import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type ToolHandler, ToolServer } from "./server";

const calls: { taskId: string; tool: string; args: unknown }[] = [];
const handler: ToolHandler = {
  ask: async (taskId, q) => {
    calls.push({ taskId, tool: "ask", args: q });
    return `asked: ${q.map((x) => x.text).join(" | ")}`;
  },
  approve: async (taskId, action, paths) => {
    calls.push({ taskId, tool: "approve", args: { action, paths } });
    return `requested: ${action}`;
  },
  makePdf: async (taskId, path) => {
    calls.push({ taskId, tool: "pdf", args: path });
    return `made: ${path.replace(/\.docx$/, ".pdf")}`;
  },
  reportFile: async (taskId, change) => {
    calls.push({ taskId, tool: "file", args: change });
    return change.path.includes("wrong numbers") ? "The report cites 9, and no source has that number." : null;
  },
  research: async (taskId, call) => {
    calls.push({ taskId, tool: "research", args: call });
    return `research: ${call.tool}`;
  },
  review: async (taskId, review) => {
    calls.push({ taskId, tool: "review", args: review });
  },
  suggest: (taskId, suggestion) => {
    calls.push({ taskId, tool: "suggest", args: suggestion });
  },
  gate: async (taskId, step) => {
    calls.push({ taskId, tool: "gate", args: step });
    if ((step as { tool_name?: string }).tool_name === "boom") throw new Error("the policy broke");
    return (step as { tool_name?: string }).tool_name === "Bash"
      ? { decision: "allow" }
      : { decision: "deny", reason: "not that" };
  },
};

let server: ToolServer;
beforeEach(async () => {
  calls.length = 0;
  server = new ToolServer(handler);
  await server.start();
});
afterEach(() => server.stop());

async function connect(session: { url: string; token: string }) {
  const client = new Client({ name: "test", version: "1" });
  const transport = new StreamableHTTPClientTransport(new URL(session.url), {
    requestInit: { headers: { Authorization: `Bearer ${session.token}` } },
  });
  await client.connect(transport);
  return client;
}

const raw = (url: string, headers: Record<string, string>) =>
  new Promise<number>((resolve, reject) => {
    const req = request(url, { method: "POST", headers: { "content-type": "application/json", ...headers } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end("{}");
  });

/** A POST to the hook's address, with its status and body. */
const post = (url: string, headers: Record<string, string>, body: string, method = "POST") =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request(url, { method, headers: { "content-type": "application/json", ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end(body);
  });

const textOf = (result: unknown) => (result as { content: { text: string }[] }).content[0]?.text;

describe("ToolServer", () => {
  it("gives the deep research's tools only to a run of one, and passes on what they say", async () => {
    const names = async (client: Client) => (await client.listTools()).tools.map((t) => t.name);
    const own = ["propose_research_plan", "update_question", "add_source", "discard_page"];
    expect((await names(await connect(server.open("task-1")))).filter((n) => own.includes(n))).toEqual([]);
    const client = await connect(server.open("task-2", [], true));
    expect(await names(client)).toEqual(expect.arrayContaining(own));
    const said = async (name: string, args: Record<string, unknown>) =>
      textOf(await client.callTool({ name, arguments: args }));
    expect(await said("propose_research_plan", { questions: ["Prices"], file_names: ["costs.csv"] })).toBe(
      "research: plan",
    );
    await said("update_question", { question: 1, status: "done", found: "Dearer", sources: [1] });
    expect(calls).toEqual([
      {
        taskId: "task-2",
        tool: "research",
        args: { tool: "plan", plan: { questions: ["Prices"], fileNames: ["costs.csv"] } },
      },
      {
        taskId: "task-2",
        tool: "research",
        args: { tool: "question", question: 1, status: "done", text: "Dearer", sources: [1] },
      },
    ]);
  });

  it("tells the agent what to fix in a report whose numbers lead nowhere", async () => {
    const client = await connect(server.open("task-1", [], true));
    const report = (path: string) => client.callTool({ name: "report_file", arguments: { path, kind: "add" } });
    expect(textOf(await report("/w/wrong numbers.docx"))).toContain("cites 9");
    expect(textOf(await report("/w/fine.docx"))).toBe("noted");
  });

  it("lists the five Tost Work tools", async () => {
    const client = await connect(server.open("task-1"));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "ask_user",
      "make_pdf",
      "report_file",
      "request_approval",
      "submit_review",
    ]);
    await client.close();
  });

  it("passes make_pdf to the handler and returns what it says", async () => {
    const client = await connect(server.open("task-p"));
    const made = await client.callTool({ name: "make_pdf", arguments: { path: "/w/Proposta.docx" } });
    expect(textOf(made)).toBe("made: /w/Proposta.pdf");
    expect(calls.at(-1)).toEqual({ taskId: "task-p", tool: "pdf", args: "/w/Proposta.docx" });
    await client.close();
  });

  it("routes each call to the task its token belongs to", async () => {
    const a = await connect(server.open("task-a"));
    const b = await connect(server.open("task-b"));
    const answer = await a.callTool({
      name: "ask_user",
      arguments: {
        questions: [
          { question: "Who pays?", options: ["Us", "Them"] },
          { question: "Which date?", options: ["Monday", "Friday"] },
        ],
      },
    });
    expect(textOf(answer)).toBe("asked: Who pays? | Which date?");
    const decision = await b.callTool({
      name: "request_approval",
      arguments: { action: "delete", paths: ["/w/a.txt"] },
    });
    expect(textOf(decision)).toBe("requested: delete");
    await b.callTool({
      name: "submit_review",
      arguments: { asked: [{ text: "A proposal" }], decided: [], check_yourself: [] },
    });
    expect(calls.map((c) => `${c.taskId}:${c.tool}`)).toEqual(["task-a:ask", "task-b:approve", "task-b:review"]);
    expect(calls[2]?.args).toEqual({ asked: [{ text: "A proposal" }], decided: [], checkYourself: [] });
    await Promise.all([a.close(), b.close()]);
  });

  it("lets the agent suggest a section only in a session that may, and only one of its own", async () => {
    const review = { asked: [], decided: [], check_yourself: [] };
    const schemaOf = async (client: Client) =>
      (await client.listTools()).tools.find((x) => x.name === "submit_review")?.inputSchema.properties;
    const none = await connect(server.open("task-n"));
    expect(await schemaOf(none)).not.toHaveProperty("suggestion");
    const some = await connect(server.open("task-s", [{ section: "jobs", name: "Lavori pianificati" }]));
    const field = JSON.stringify((await schemaOf(some))?.suggestion);
    // The agent has to choose, because a field it could leave out was left out where a section fitted.
    const tool = (await some.listTools()).tools.find((x) => x.name === "submit_review");
    expect(tool?.inputSchema.required).toContain("suggestion");
    expect(field).toContain('"enum":["none","jobs"]');
    expect(field).toContain("Lavori pianificati");
    expect(field).not.toContain('"default"');
    const suggestion = { section: "jobs", ask: "Lo fai ogni mese?", how: "Con Lavori pianificati parte da solo." };
    // Sent where it isn't offered, or with a section that isn't, it's dropped and the review still counts.
    await none.callTool({ name: "submit_review", arguments: { ...review, suggestion } });
    const odd = { name: "submit_review", arguments: { ...review, suggestion: { ...suggestion, section: "board" } } };
    expect((await some.callTool(odd)).isError).toBeFalsy();
    const nothing = { ...review, suggestion: { section: "none" } };
    for (const args of [nothing, review])
      expect((await some.callTool({ name: "submit_review", arguments: args })).isError).toBeFalsy();
    await some.callTool({ name: "submit_review", arguments: { ...review, suggestion } });
    expect(calls.map((c) => `${c.taskId}:${c.tool}`)).toEqual([
      "task-n:review",
      "task-s:review",
      "task-s:review",
      "task-s:review",
      "task-s:review",
      "task-s:suggest",
    ]);
    expect(calls.at(-1)?.args).toEqual(suggestion);
    await Promise.all([none.close(), some.close()]);
  });

  it("takes open questions, without options or with an empty list", async () => {
    const client = await connect(server.open("task-o"));
    const asked = await client.callTool({
      name: "ask_user",
      arguments: {
        questions: [
          { question: "Describe the event" },
          { question: "List the guests", options: [] },
          { question: "Who pays?", options: ["Us", "Them"] },
        ],
      },
    });
    expect(asked.isError).toBeFalsy();
    expect(calls.at(-1)?.args).toEqual([
      { text: "Describe the event", options: [] },
      { text: "List the guests", options: [] },
      { text: "Who pays?", options: ["Us", "Them"] },
    ]);
    await client.close();
  });

  it("marks a question that takes several answers, and tells the agent when to", async () => {
    const client = await connect(server.open("task-m"));
    const { tools } = await client.listTools();
    const ask = tools.find((t) => t.name === "ask_user");
    expect(ask?.description).toContain("multi_select");
    expect(JSON.stringify(ask?.inputSchema)).toContain("multi_select");
    const options = ["Hiking", "Cooking class", "Wine tasting", "Boat trip", "Museum", "Escape room"];
    const asked = await client.callTool({
      name: "ask_user",
      arguments: {
        questions: [
          { question: "Which activities?", options, multi_select: true },
          { question: "Who pays?", options: ["Us", "Them"], multi_select: false },
        ],
      },
    });
    expect(asked.isError).toBeFalsy();
    expect(calls.at(-1)?.args).toEqual([
      { text: "Which activities?", options, many: true },
      { text: "Who pays?", options: ["Us", "Them"] },
    ]);
    await client.close();
  });

  it("keeps a single-answer question to 4 options, and a multi_select one to 2 or more", async () => {
    const client = await connect(server.open("task-m2"));
    const five = ["A", "B", "C", "D", "E"];
    const single = await client.callTool({
      name: "ask_user",
      arguments: { questions: [{ question: "Which?", options: five }] },
    });
    expect(single.isError).toBe(true);
    const open = await client.callTool({
      name: "ask_user",
      arguments: { questions: [{ question: "Which?", multi_select: true }] },
    });
    expect(open.isError).toBe(true);
    const nine = await client.callTool({
      name: "ask_user",
      arguments: { questions: [{ question: "Which?", options: [...five, "F", "G", "H", "I"], multi_select: true }] },
    });
    expect(nine.isError).toBe(true);
    expect(calls).toEqual([]);
    await client.close();
  });

  it("rejects bad input before it reaches the handler", async () => {
    const client = await connect(server.open("task-1"));
    const oneOption = await client.callTool({
      name: "ask_user",
      arguments: { questions: [{ question: "Ok?", options: ["Yes"] }] },
    });
    expect(oneOption.isError).toBe(true);
    // Sixteen questions a round at most: more wait for the next round.
    const many = Array.from({ length: 17 }, (_, i) => ({ question: `Q${i}?`, options: ["Yes", "No"] }));
    const tooMany = await client.callTool({ name: "ask_user", arguments: { questions: many } });
    expect(tooMany.isError).toBe(true);
    const sixteen = await client.callTool({ name: "ask_user", arguments: { questions: many.slice(0, 16) } });
    expect(sixteen.isError).toBeFalsy();
    const empty = await client.callTool({ name: "report_file", arguments: { path: "", kind: "add" } });
    expect(empty.isError).toBe(true);
    // A relative path reaches the engine as given, which takes it from the task's folder.
    const relative = await client.callTool({ name: "report_file", arguments: { path: "notes.txt", kind: "add" } });
    expect(relative.isError).toBeFalsy();
    // Only the round of sixteen and the relative path got through.
    expect(calls.map((c) => c.tool)).toEqual(["ask", "file"]);
    expect(calls[0]?.args).toHaveLength(16);
    expect(calls[1]?.args).toEqual({ path: "notes.txt", kind: "add" });
    await client.close();
  });

  it("refuses a missing, unknown or closed token", async () => {
    const session = server.open("task-1");
    const host = new URL(session.url).host;
    expect(await raw(session.url, { host })).toBe(401);
    expect(await raw(session.url, { host, authorization: "Bearer nope" })).toBe(401);
    server.close(session.token);
    expect(await raw(session.url, { host, authorization: `Bearer ${session.token}` })).toBe(401);
  });

  it("refuses requests from a web page or through another host name", async () => {
    const session = server.open("task-1");
    const auth = { authorization: `Bearer ${session.token}` };
    const port = new URL(session.url).port;
    expect(await raw(session.url, { ...auth, origin: "https://evil.example" })).toBe(403);
    expect(await raw(session.url, { ...auth, host: `evil.example:${port}` })).toBe(403);
  });

  it("answers a request target URL can't parse, instead of failing", async () => {
    const session = server.open("task-1");
    const port = new URL(session.url).port;
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port, path: "//", method: "POST", headers: { host: `127.0.0.1:${port}` } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(status).toBe(404);
  });

  it("passes Codex's hook to the gate of the task its token belongs to, and answers every step with a decision", async () => {
    const one = server.open("task-1");
    const two = server.open("task-2");
    const hook = new URL("/hook", one.url).toString();
    const step = (tool: string) => JSON.stringify({ tool_name: tool, tool_input: { command: "ls" } });
    const ask = (token: string, body: string) => post(hook, { authorization: `Bearer ${token}` }, body);

    expect(await ask(one.token, step("Bash"))).toEqual({ status: 200, body: '{"decision":"allow"}' });
    expect(JSON.parse((await ask(two.token, step("apply_patch"))).body)).toEqual({
      decision: "deny",
      reason: "not that",
    });
    expect(calls.map((c) => [c.taskId, (c.args as { tool_name: string }).tool_name])).toEqual([
      ["task-1", "Bash"],
      ["task-2", "apply_patch"],
    ]);
    // A body that isn't JSON, or a policy that fails, is a refusal: the hook lets a step run only on an allow.
    expect(JSON.parse((await ask(one.token, "not json")).body)).toMatchObject({ decision: "deny" });
    expect(JSON.parse((await ask(one.token, step("boom"))).body)).toEqual({
      decision: "deny",
      reason: "Tost Work couldn't check this step: the policy broke",
    });
    // The token is checked as for the tools, and only a POST is a step.
    expect((await post(hook, {}, step("Bash"))).status).toBe(401);
    expect((await post(hook, { authorization: "Bearer nope" }, step("Bash"))).status).toBe(401);
    expect((await post(hook, { authorization: `Bearer ${one.token}` }, "", "GET")).status).toBe(405);
    server.close(one.token);
    expect((await ask(one.token, step("Bash"))).status).toBe(401);
  });

  it("refuses to start twice", async () => {
    await expect(server.start()).rejects.toThrow(/already running/);
  });
});
