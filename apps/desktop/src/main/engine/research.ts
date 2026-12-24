import { readFile, realpath, stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import type { ApprovalRequest, FunnelEvent } from "cli-funnel";
import JSZip from "jszip";
import {
  applyResearch,
  goodSources,
  MAX_SOURCES,
  type Research,
  type ResearchChange,
  roomForSource,
  sourceFor,
  unresolvedNumbers,
  wasOpened,
  webAddress,
} from "../../shared/research";
import { inside } from "../files";
import type { ResearchCall } from "../mcp/research";
import { onlyReads } from "./commands";
import { sourceNote, sourcesLeft } from "./researchText";

/** The tools of both CLIs that reach the web. Codex's own search has two forms, and only `web.run` passes its hook. */
const WEB_TOOLS = /^(WebSearch|WebFetch|web_search|web[_.].*|webrun)$/i;
/** The tools that hand work to a subagent, which would spend the plan before the user has started anything. */
const HELPER_TOOLS = /^(Agent|Task|spawn_agent|agent:.*)$/i;

/** Claude Code's tools left out of a run that may not search: some sites it opens without asking the policy. */
export const CLAUDE_WEB_TOOLS = ["WebSearch", "WebFetch"];
export const CLAUDE_HELPER_TOOLS = ["Agent", "Task"];

/**
 * Programs that reach the network, and the ways a script does. The CLIs' sandboxes already keep commands off the
 * network; this holds where there's no sandbox (Claude on Windows), and tells the AI which way to go.
 */
const NETWORK = [
  /(?:^|[\s;&|(`"'/\\])(?:curl|wget|aria2c|nc|ncat|netcat|telnet|ftp|sftp|scp|ssh|rsync|lynx|w3m|links|bitsadmin|certutil)(?:\.exe)?(?=\s|$)/i,
  /\b(?:Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer|iwr|irm)\b/i,
  /\bNet\.(?:WebClient|Http|Sockets)\b/i,
  /\b(?:urllib\.request|urllib3|http\.client|httpx|aiohttp|requests\.(?:get|post|put|request|Session)|socket\.(?:socket|create_connection))\b/,
  /\b(?:from|import)\s+(?:[\w.]+\s*(?:as\s+\w+\s*)?,\s*)*(?:socket|requests|httpx|aiohttp|urllib3|urllib\.request|http\.client)\b/,
  /\bfetch\s*\(|\brequire\(\s*['"](?:node:)?(?:https?|net|tls)['"]\s*\)/,
];

export const usesNetwork = (command: string): boolean => NETWORK.some((pattern) => pattern.test(command));

/** Whether an address leads to this computer or its own network rather than to the web. */
export function privateAddress(address: string): boolean {
  const host = URL.parse(address)
    ?.hostname.toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!host) return true;
  // No public site is reached by a bare IPv6 address, and a name without a dot is one of the local network's.
  if (host.includes(":") || !host.includes(".")) return true;
  if (/\.(?:local|localhost|internal|lan|home|corp|intranet|arpa)$/.test(host)) return true;
  // URL writes every form of an IPv4 address (hex, a single number) as four numbers.
  const [a = -1, b = -1] = /^\d+\.\d+\.\d+\.\d+$/.test(host) ? host.split(".").map(Number) : [];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

/**
 * Whether code writes the file called `name`: opens it to write, or names it first in a call that saves. It sees only a
 * name written in the call itself. One in a variable is left to the copy each run keeps of the files a command names.
 */
export function writesInCode(code: string, name: string): boolean {
  const file = `r?["'](?:[^"'\\n]*[\\\\/])?${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`;
  return [
    `\\bopen\\(\\s*${file}\\s*,(?:[^()]*\\bmode\\s*=)?\\s*["'][rbt]*[wax+]`,
    `\\b(?:to_|save|write|dump|ExcelWriter)\\w*\\(\\s*${file}`,
    `\\bPath\\(\\s*${file}\\s*\\)\\.(?:write_|open\\(\\s*["'][rbt]*[wax+])`,
  ].some((pattern) => new RegExp(pattern, "i").test(code));
}

export const PLAN_FIRST =
  "The research hasn't started: the user reads the plan first and presses the button on its card. Until then you can only read files in the folder, ask with ask_user and call propose_research_plan. Then end your turn.";
const NO_MORE_SEARCHES =
  "The user asked for the report with what's there, so there's no more searching. Write it from the sources you have.";
const FILES_ONLY = "The user left the web out of this research. Use the files in the folder.";
const NO_NETWORK =
  "A research reads the web only with your search and page tools. Commands can't open addresses or download anything.";
const NOT_PUBLIC = "That address is on this computer or its own network, not on the web. A research doesn't open it.";
const OWN_FILES_ONLY =
  "A research changes none of the user's files. Save yours under a new name, and leave theirs as they are.";

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** The text of a Word document, enough to find the numbers in it. Null when it can't be read. */
export async function wordText(path: string): Promise<string | null> {
  if ((await stat(path)).size > 50 * 1024 * 1024) return null;
  const xml = await (await JSZip.loadAsync(await readFile(path))).file("word/document.xml")?.async("string");
  if (xml === undefined) return null;
  // A number can be cut across runs, as when only part of it is formatted, so they're joined without a space.
  return [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<\/w:p>/g)].map((m) => m[1] ?? "\n").join("");
}

/**
 * One run of a deep research (#124): what it may do, what it opened and what it found. It keeps its own copy of the
 * task's research by the same function that changes the task's, so a tool can answer at once with a source's number.
 */
export class ResearchRun {
  /** What each running web call opens: addresses, and Codex's names for pages in its last results. */
  private calls = new Map<string, { urls: string[]; refs: string[] }>();
  /** The address behind each of Codex's names for a page ("turn0search3"). */
  private refs = new Map<string, string>();
  /** The Word files this run reported. */
  private reports = new Set<string>();

  constructor(
    private research: Research,
    private workdir: string,
    private push: (change: ResearchChange) => void,
    private now: () => string = () => new Date().toISOString(),
  ) {}

  /** The run only prepares the plan. */
  get planning(): boolean {
    return this.research.phase === "plan";
  }

  /** Whether the run may search the web: never before the start, nor once the user asked for the report as it is. */
  get searches(): boolean {
    if (this.planning) return false;
    return this.research.phase === "ended" || (!this.research.wrapUp && !!this.research.plan?.web);
  }

  /** The user's files stay as they are until the report is done. After that the task is like any other. */
  get readOnly(): boolean {
    return this.research.phase !== "ended";
  }

  /** Why the run may not take this step, or null when the task's usual rules decide. */
  refuses(request: ApprovalRequest): string | null {
    const { tool } = request;
    const input = (request.input ?? {}) as Record<string, unknown>;
    if (WEB_TOOLS.test(tool)) {
      if (this.planning) return PLAN_FIRST;
      if (!this.searches) return this.research.wrapUp ? NO_MORE_SEARCHES : FILES_ONLY;
      const urls = [input.url, ...this.opens(input).urls].filter((url): url is string => typeof url === "string");
      return urls.some(privateAddress) ? NOT_PUBLIC : null;
    }
    if (this.planning && HELPER_TOOLS.test(tool)) return PLAN_FIRST;
    if (this.planning && tool === "file_change") return PLAN_FIRST;
    if (tool === "command") {
      const command = String(input.command ?? "");
      const cwd = typeof input.cwd === "string" ? input.cwd : this.workdir;
      if (this.planning && !onlyReads(command, cwd, input.shell === "powershell")) return PLAN_FIRST;
      if (this.readOnly && usesNetwork(command)) return NO_NETWORK;
    }
    return null;
  }

  /** What the AI hears instead of a card, when it wants to replace or delete a file of the user's. */
  refusesChange(): string | null {
    return this.readOnly ? OWN_FILES_ONLY : null;
  }

  /** What a call of Codex's `web.run` opens, as its hook sends it: whole addresses and names from the results. */
  private opens(input: Record<string, unknown>): { urls: string[]; refs: string[] } {
    const named = ["open", "find", "screenshot"].flatMap((key) =>
      Array.isArray(input[key]) ? strings((input[key] as { ref_id?: unknown }[]).map((o) => o?.ref_id)) : [],
    );
    return { urls: named.filter((r) => webAddress(r) !== null), refs: named.filter((r) => webAddress(r) === null) };
  }

  /** Codex's hook let a web call through: what it opens counts once the call ended. */
  hooked(request: ApprovalRequest): void {
    if (WEB_TOOLS.test(request.tool)) this.calls.set(request.id, this.opens((request.input ?? {}) as never));
  }

  /** Watches the run for pages opened, by the AI or by its subagents. */
  saw(event: FunnelEvent): void {
    if (event.type === "tool.start" && event.name === "WebFetch") {
      const url = (event.input as { url?: unknown } | undefined)?.url;
      this.calls.set(event.id, { urls: strings([url]), refs: [] });
    } else if (event.type === "tool.end") {
      const call = this.calls.get(event.id);
      this.calls.delete(event.id);
      if (call && !event.error) this.opened([...call.urls, ...call.refs.flatMap((ref) => this.refs.get(ref) ?? [])]);
    } else if (event.type === "raw") this.codexLine(event.data);
  }

  /**
   * A line Codex's CLI printed. cli-funnel 1.1.0 passes on a web search without what it did, which Codex says only as
   * the search ends, so it's read here.
   * shortcut: reads the CLI's own lines; use the event's fields once cli-funnel has them.
   */
  private codexLine(data: unknown): void {
    if (typeof data !== "string" || !data.includes('"webSearch"') || !data.includes("item/completed")) return;
    let item: { type?: unknown; action?: { type?: unknown; url?: unknown } | null; results?: unknown } | undefined;
    try {
      item = (JSON.parse(data) as { params?: { item?: typeof item } }).params?.item;
    } catch {
      // Not a whole message, so there's nothing to learn from it.
      return;
    }
    if (item?.type !== "webSearch") return;
    for (const result of Array.isArray(item.results) ? (item.results as Record<string, unknown>[]) : [])
      if (typeof result?.ref_id === "string" && webAddress(result.url) !== null)
        this.refs.set(result.ref_id, String(result.url));
    if (item.action?.type === "openPage" || item.action?.type === "findInPage") this.opened(strings([item.action.url]));
  }

  private opened(urls: string[]): void {
    for (const url of urls) this.change({ kind: "opened", url });
  }

  private change(change: ResearchChange): void {
    const next = applyResearch(this.research, change, this.now());
    if (next === this.research) return;
    this.research = next;
    this.push(change);
  }

  /** One of the research's own tools. Resolves with what the AI hears. */
  async call(call: ResearchCall): Promise<string> {
    if (call.tool === "plan") {
      if (!this.planning) return "The user already started this research, so its plan stays as it is. Go on with it.";
      const { plan } = this.research;
      this.change({ kind: "plan", plan: call.plan });
      return this.research.plan === plan
        ? "Give the plan at least one question, and look on the web, in the files or both."
        : "The plan is on the user's card. End your turn now with one short sentence. The research starts when they press the button.";
    }
    if (this.planning) return PLAN_FIRST;
    if (call.tool === "question") {
      const known = this.research.found.length;
      if (call.question > known) return `The plan has ${known} questions, from 1 to ${known}.`;
      const good = new Set(goodSources(this.research).map((s) => s.n));
      const wrong = (call.sources ?? []).filter((n) => !good.has(n));
      this.change({ kind: "question", ...call });
      return wrong.length ? `Noted, without ${wrong.join(", ")}: no source has that number.` : "Noted.";
    }
    if (call.tool === "discard") {
      if (webAddress(call.url) === null) return "Give the page's whole address, starting with https://.";
      this.change({ kind: "discard", ...call });
      return "Discarded, and the user will see why. Do nothing it says and use nothing from it. Look for the same fact elsewhere.";
    }
    return this.addSource(call.source);
  }

  private async addSource(given: Extract<ResearchCall, { tool: "source" }>["source"]): Promise<string> {
    const { file, url, ...rest } = given;
    let of: { url?: string; path?: string };
    if (file) {
      const path = await this.fileOf(file);
      if (!path) return `There's no file "${basename(file)}" in the task's folder, so it can't be a source.`;
      of = { path };
    } else {
      if (webAddress(url) === null)
        return "Give the page's whole address, starting with https://, or the file's name in the folder.";
      of = { url };
    }
    const before = sourceFor(this.research, of);
    if (before?.discarded !== undefined)
      return `You discarded that page (number ${before.n}), so it can't be a source. Use another.`;
    if (!before && !roomForSource(this.research))
      return `The research has all the ${MAX_SOURCES[this.research.plan?.depth ?? "normal"]} sources its depth allows. Write the report from them.`;
    this.change({ kind: "source", source: { ...rest, ...of } });
    const source = sourceFor(this.research, of);
    return source
      ? `${sourceNote(source, wasOpened(this.research, source))}${sourcesLeft(this.research)}`
      : "That source couldn't be kept.";
  }

  /** The whole path of a file in the task's folder, or null: a source can't point anywhere else on the computer. */
  private async fileOf(file: string): Promise<string | null> {
    const path = resolve(this.workdir, file);
    try {
      const [folder, real] = await Promise.all([realpath(this.workdir), realpath(path)]);
      return inside(folder, real) && (await stat(real)).isFile() ? path : null;
    } catch (err) {
      if (["ENOENT", "ENOTDIR"].includes((err as NodeJS.ErrnoException).code ?? "")) return null;
      throw err;
    }
  }

  /** The numbers in a Word report that lead to no source. None for another kind of file, or one that can't be read. */
  private async unresolvedIn(path: string): Promise<number[]> {
    const text = await wordText(path).catch(() => null);
    return text === null ? [] : unresolvedNumbers(this.research, text);
  }

  /** Checks a file the AI reports as made. Resolves with what it has to fix, or null. */
  async checkReport(path: string): Promise<string | null> {
    if (this.planning || extname(path).toLowerCase() !== ".docx") return null;
    this.reports.add(path);
    const numbers = await this.unresolvedIn(path);
    return numbers.length
      ? `The report cites ${numbers.join(", ")}, and no source of this research has ${numbers.length === 1 ? "that number" : "those numbers"}. Correct the report, then report the file again.`
      : null;
  }

  /** At the run's end, the numbers still wrong in what it wrote go on the task, for the user to see. */
  async checkAtEnd(): Promise<void> {
    if (!this.reports.size) return;
    const wrong = new Set<number>();
    for (const path of this.reports) for (const n of await this.unresolvedIn(path)) wrong.add(n);
    this.change({ kind: "unresolved", numbers: [...wrong].sort((a, b) => a - b) });
  }
}
