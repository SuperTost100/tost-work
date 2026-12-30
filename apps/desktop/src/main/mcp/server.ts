import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { SuggestedSection } from "../../shared/guideAi";
import { MAX_MANY_OPTIONS, MAX_QUESTIONS, type QuestionItem, type Review } from "../../shared/model";
import { type ResearchCall, researchTools } from "./research";

/** The answer to Codex's hook before one step: run it, or refuse it with the reason the agent reads. */
export type HookAnswer = { decision: "allow" } | { decision: "deny"; reason: string };

/** What the tools do for a task. The engine that runs the task implements it. */
export interface ToolHandler {
  /** Puts the question on the task and resolves at once with what the agent does next: end its turn and wait. */
  ask(taskId: string, questions: QuestionItem[]): Promise<string>;
  /** Puts the approval on the task and resolves at once, like `ask`. */
  approve(taskId: string, action: "overwrite" | "delete", paths: string[]): Promise<string>;
  /** Resolves with what the agent has to fix in the file, if anything. */
  reportFile(taskId: string, change: { path: string; kind: "add" | "update" | "delete" }): Promise<string | null>;
  /** Makes a PDF of a Word, Excel or PowerPoint file and resolves with what to tell the agent. */
  makePdf(taskId: string, path: string): Promise<string>;
  review(taskId: string, review: Review): Promise<void>;
  /** The section the agent names with its review. Never fails the review: words that don't fit are only left out. */
  suggest(taskId: string, suggestion: { section: SuggestedSection; ask: string; how: string }): void;
  /** Something the agent says about its deep research (#124). Resolves with what to tell it. */
  research(taskId: string, call: ResearchCall): Promise<string>;
  /** Decides one step Codex is about to take, sent by its hook as Codex's own JSON. May wait for the user. */
  gate(taskId: string, step: unknown): Promise<HookAnswer>;
}

// GPT models often give a path relative to the task's folder, so the engine takes it from there.
const filePath = z.string().min(1).max(4096).describe("The file's absolute path, or its path in the task's folder");
const item = z.object({ text: z.string().min(1).max(300), detail: z.string().max(300).optional() });
const text = (value: string) => ({ content: [{ type: "text" as const, text: value }] });

/** A section the agent may suggest in this session, and its name on the user's screen. */
export interface SectionToSuggest {
  section: SuggestedSection;
  name: string;
}

/** What each section does for the user, and what in a task calls for it. */
const FITS: Record<SuggestedSection, (name: string) => string> = {
  jobs: (name) =>
    `"jobs" is "${name}", which starts the same work by itself at set times. Choose it when the user says they do this work at set times: "as every month", "every Monday I…".`,
  skills: (name) =>
    `"skills" is "${name}", where the user writes once how they want a kind of work done and every task follows it. Choose it when the user says they do this kind of work often, or always the same way: "I write a lot of these", "always like this".`,
};

/**
 * The review's field for a section that fits the work (#222). It's there only in a session that may suggest one, so the
 * agent never hears of it otherwise, and it adds nothing to the instructions. It's in the review because the agent
 * sends that once the work is done. The agent has to answer it, with "none" when nothing fits: as a field it could
 * leave out, Claude left it out 15 times of 16 where a section fitted. A value that isn't as described is dropped, and
 * the review still counts.
 */
function suggestionField(sections: SectionToSuggest[]) {
  const names = sections.map((s) => s.section) as [SuggestedSection, ...SuggestedSection[]];
  return z
    .object({
      section: z.enum(["none", ...names]),
      ask: z
        .string()
        .optional()
        .describe("Not with none. Why it fits, as a question of 3 to 8 words: Do you do this every month?"),
      how: z
        .string()
        .optional()
        .describe(
          `Not with none. One sentence of up to 25 words on what the section would do for this very work. It has the section's name in it, letter for letter: ${sections.map((s) => `"${s.name}"`).join(" or ")}.`,
        ),
    })
    .catch({ section: "none" })
    .meta({
      // What a bad value becomes isn't for the agent: read as the usual answer, it would invite "none".
      default: undefined,
      description: `Whether the user said this work comes back, and the section of Tost Work for it. Look for it in their messages before you answer: they often say it in passing. ${sections.map((s) => FITS[s.section](s.name)).join(" ")} Otherwise it's "none": don't guess that work comes back when they didn't say so, and a repeated day that is only part of what the file says doesn't count. Tost Work shows a section as one line under your work, so write it in the language you write to the user in, with the section's name exactly as it is here, and say nothing about it in your message. Don't open the guide for it.`,
    });
}

/** One agent session: its task, and the MCP server and transport that live as long as it. */
interface Session {
  taskId: string;
  sections: SectionToSuggest[];
  /** The run is one of a deep research, so it has that one's tools too. */
  research: boolean;
  mcp?: { server: McpServer; transport: StreamableHTTPServerTransport };
}

function toolsFor(session: Session, handler: ToolHandler): McpServer {
  const { taskId } = session;
  const server = new McpServer({ name: "tost-work", version: "0.0.1" });
  server.registerTool(
    "ask_user",
    {
      description: `Ask the user every question you need answered now, up to ${MAX_QUESTIONS}. Give a question 2 to 4 short options, each a complete answer on its own, or none when the answer needs the user's own words. When the user may want several of the options at once (which activities, which sections, which days), set multi_select and give 2 to ${MAX_MANY_OPTIONS} options: the user ticks any number of them and may add their own words. The card already says that several can be ticked and has a box for the user's own words, so don't write either in the question, and don't add an option for "other" or "something else". Then end your turn: the answers arrive together as your next message.`,

      inputSchema: {
        questions: z
          .array(
            z
              .object({
                question: z.string().min(1).max(500),
                // No options makes an open question, answered only in the user's own words.
                options: z
                  .array(z.string().min(1).max(120))
                  .max(MAX_MANY_OPTIONS)
                  .refine((o) => o.length !== 1, { message: "Give 2 or more options, or none" })
                  .optional()
                  .describe(
                    `2 to 4 options, or 2 to ${MAX_MANY_OPTIONS} with multi_select. None for an open question.`,
                  ),
                multi_select: z
                  .boolean()
                  .optional()
                  .describe(
                    "true when the user may choose more than one option. Leave it out when one answer is enough.",
                  ),
              })
              .refine((q) => (q.options?.length ?? 0) <= (q.multi_select ? MAX_MANY_OPTIONS : 4), {
                message: `Give 2 to 4 options, or up to ${MAX_MANY_OPTIONS} with multi_select`,
              })
              .refine((q) => !q.multi_select || (q.options?.length ?? 0) >= 2, {
                message: "A multi_select question needs 2 or more options",
              }),
          )
          .min(1)
          .max(MAX_QUESTIONS),
      },
    },
    async ({ questions }) =>
      text(
        await handler.ask(
          taskId,
          questions.map((q) => ({
            text: q.question,
            options: q.options ?? [],
            ...(q.multi_select ? { many: true } : {}),
          })),
        ),
      ),
  );
  server.registerTool(
    "request_approval",
    {
      description:
        "Ask before replacing or deleting existing files. Then end your turn: the decision arrives as your next message.",
      inputSchema: { action: z.enum(["overwrite", "delete"]), paths: z.array(filePath).min(1).max(50) },
    },
    async ({ action, paths }) => text(await handler.approve(taskId, action, paths)),
  );
  server.registerTool(
    "report_file",
    {
      description: "Report each file you made, changed or deleted, so the user sees it in the task.",
      inputSchema: { path: filePath, kind: z.enum(["add", "update", "delete"]) },
    },
    async ({ path, kind }) => text((await handler.reportFile(taskId, { path, kind })) ?? "noted"),
  );
  server.registerTool(
    "make_pdf",
    {
      description:
        "Make a PDF of a Word, Excel or PowerPoint file in the task's folder. Tost Work saves it next to the file, with the same name, adds it to the task and returns its path. Made again after a change to the file, it takes the place of the one you made before, unless the user changed that one.",
      inputSchema: { path: filePath },
    },
    async ({ path }) => text(await handler.makePdf(taskId, path)),
  );
  server.registerTool(
    "submit_review",
    {
      description:
        "At the end, check the work against the brief: `asked` is what the user asked and whether it's done, `decided` what you decided on your own, `check_yourself` what the user should check themselves.",
      inputSchema: {
        asked: z.array(item).max(20),
        decided: z.array(item).max(20),
        check_yourself: z.array(item).max(20),
        ...(session.sections.length ? { suggestion: suggestionField(session.sections) } : {}),
      },
    },
    async ({ asked, decided, check_yourself, suggestion }) => {
      await handler.review(taskId, { asked, decided, checkYourself: check_yourself });
      if (suggestion && suggestion.section !== "none")
        handler.suggest(taskId, {
          section: suggestion.section,
          ask: suggestion.ask ?? "",
          how: suggestion.how ?? "",
        });
      return text("noted");
    },
  );
  if (session.research) researchTools(server, (call) => handler.research(taskId, call));
  return server;
}

/** The largest request body the server reads. Tool calls are small; this only stops a runaway client. */
const MAX_BODY = 4 * 1024 * 1024;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error("Request too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Tost Work's tools for agents, as an MCP server over HTTP on 127.0.0.1. Each agent session gets its own bearer token,
 * which says which task a call belongs to. A session keeps one MCP server and transport for its whole life. Every tool
 * returns at once: nothing holds a request open waiting for the user.
 *
 * Codex's hook asks at /hook, with the same token, before each step Codex takes. That request does wait, as long as a
 * card is open, and its answer is always 200 with the decision as JSON: any other answer makes the hook refuse.
 */
export class ToolServer {
  private http: Server | null = null;
  private port = 0;
  private sessions = new Map<string, Session>();

  constructor(private handler: ToolHandler) {}

  async start(): Promise<void> {
    // A second listener would be left open when stop() closes the one it knows about.
    if (this.http) throw new Error("The tool server is already running");
    const http = createServer((req, res) => void this.serve(req, res));
    await new Promise<void>((resolve, reject) => {
      http.once("error", reject);
      http.listen(0, "127.0.0.1", () => resolve());
    });
    this.http = http;
    this.port = (http.address() as AddressInfo).port;
  }

  /**
   * A URL and token for one agent session of a task. Close it when the session ends. `sections` are the ones the agent
   * may suggest with its review, none when not given. `research` adds the deep research's tools.
   */
  open(taskId: string, sections: SectionToSuggest[] = [], research = false): { url: string; token: string } {
    if (!this.http) throw new Error("The tool server isn't running");
    const token = randomBytes(32).toString("base64url");
    this.sessions.set(token, { taskId, sections, research });
    return { url: `http://127.0.0.1:${this.port}/mcp`, token };
  }

  close(token: string): void {
    const session = this.sessions.get(token);
    this.sessions.delete(token);
    if (!session) return;
    void session.mcp?.transport.close();
    void session.mcp?.server.close();
  }

  async stop(): Promise<void> {
    for (const token of [...this.sessions.keys()]) this.close(token);
    const http = this.http;
    this.http = null;
    if (!http) return;
    http.closeAllConnections();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  }

  private async serve(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const deny = (status: number, message: string) => {
      if (!res.headersSent) res.writeHead(status, { "content-type": "text/plain" }).end(message);
    };
    // A web page can't reach the server: browsers send an Origin, and a rebound DNS name fails the Host check.
    const host = req.headers.host ?? "";
    if (req.headers.origin || (host !== `127.0.0.1:${this.port}` && host !== `localhost:${this.port}`))
      return deny(403, "Forbidden");
    // Node accepts targets such as "//", which URL can't parse; those get a 404 rather than an unhandled error.
    let pathname = "";
    try {
      pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    } catch {
      return deny(404, "Not found");
    }
    if (pathname !== "/mcp" && pathname !== "/hook") return deny(404, "Not found");
    const auth = req.headers.authorization ?? "";
    const session = auth.startsWith("Bearer ") ? this.sessions.get(auth.slice(7)) : undefined;
    if (!session) return deny(401, "Unauthorized");
    if (pathname === "/hook") return this.hook(session, req, res);

    try {
      let body: unknown;
      if (req.method === "POST") {
        try {
          body = JSON.parse(await readBody(req));
        } catch {
          return deny(400, "Bad request");
        }
      }
      if (!session.mcp) {
        const server = toolsFor(session, this.handler);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() });
        await server.connect(transport);
        session.mcp = { server, transport };
      }
      await session.mcp.transport.handleRequest(req, res, body);
    } catch (err) {
      deny(500, err instanceof Error ? err.message : "Internal error");
    }
  }

  private async hook(session: Session, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== "POST") {
      res.writeHead(405, { "content-type": "text/plain" }).end("Method not allowed");
      return;
    }
    let answer: HookAnswer;
    try {
      answer = await this.handler.gate(session.taskId, JSON.parse(await readBody(req)));
    } catch (err) {
      answer = {
        decision: "deny",
        reason: `Tost Work couldn't check this step: ${err instanceof Error ? err.message : err}`,
      };
    }
    // The hook may have gone meanwhile, as when Codex stopped the turn: the step can't run without its answer.
    if (!res.destroyed) res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
  }
}
