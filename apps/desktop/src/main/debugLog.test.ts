/** @vitest-environment node */
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { afterEach, describe, expect, it } from "vitest";
import { type EventLine, OUTPUT_MAX } from "../shared/debug";
import { DEFAULT_SETTINGS } from "../shared/model";
import {
  DebugLogs,
  findAccountValues,
  homePattern,
  maskAcrossRecords,
  namePattern,
  redactText,
  redactValue,
  settingChanges,
} from "./debugLog";
import { logsZip } from "./exportLogs";

const COURSE_KEY = "sk-ant-api03-Abcdefghijklmnopqrstuvwxyz0123456789";
const OPENAI_KEY = "sk-proj-Zyxwvutsrqponmlkjihgfedcba9876543210";
const PLAIN_KEY = "sk-Qwertyuiopasdfghjkl1234567890";
const SERVER_TOKEN = "f3b1c2d4-mcp-session-token-9a8b7c6d";
// Invented account values, shaped like Codex's.
const ACCOUNT_EMAIL = "someone@example.com";
const ACCOUNT_ID = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
/** Codex's answer to account/read, as cli-funnel sends it in a `raw` event in verbose mode. */
const ACCOUNT_READ = {
  id: 7,
  result: {
    account: { type: "chatgpt", email: ACCOUNT_EMAIL, planType: "plus", workspaceName: null },
    requiresOpenaiAuth: true,
    workspaceRouting: {
      chatgptAccountId: ACCOUNT_ID,
      backendOrigin: "https://chatgpt.com",
      accountRoutingOverride: "personal",
    },
  },
};

/** The folders the tests made, removed after each. */
const made: string[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), "tw-debug-"));
  made.push(dir);
  return dir;
}

async function logs(on = true, limits?: { task: number; app: number }) {
  const dir = await tempDir();
  const state: { on: boolean; name?: string } = { on };
  const debug = new DebugLogs(
    dir,
    () => state.on,
    { secrets: () => [COURSE_KEY], name: () => state.name },
    () => "2026-11-02T10:00:00.000Z",
    limits,
  );
  return { dir, debug, state };
}

describe("redaction", () => {
  it("masks keys, bearer tokens, credential fields and environment values", () => {
    const masked = JSON.stringify(
      redactValue(
        {
          apiKey: "anything at all",
          headers: { Authorization: `Bearer ${SERVER_TOKEN}` },
          env: { PATH: "/usr/bin", CUSTOM: "hunter2" },
          output: `OPENAI_API_KEY=${OPENAI_KEY}\nANTHROPIC_API_KEY=plainvalue123\nHOME=/home/giulia`,
          command: `curl -H "Authorization: Bearer ${SERVER_TOKEN}" -H 'x-api-key: ${PLAIN_KEY}' https://api.example.com`,
          note: `the course key is ${COURSE_KEY}`,
          usage: { inputTokens: 1200, outputTokens: 300 },
          sessionId: "s-123",
        },
        [SERVER_TOKEN],
      ),
    );
    for (const secret of [
      COURSE_KEY,
      OPENAI_KEY,
      PLAIN_KEY,
      SERVER_TOKEN,
      "anything at all",
      "hunter2",
      "plainvalue123",
    ])
      expect(masked).not.toContain(secret);
    // What isn't a secret stays readable.
    expect(masked).toContain("HOME=/home/giulia");
    expect(masked).toContain('"inputTokens":1200');
    expect(masked).toContain('"sessionId":"s-123"');
    expect(masked).toContain('"PATH":"[redacted]"');
  });

  it("masks a credential field written as JSON inside a line of text", () => {
    const line = '{"type":"x","password":"hunter2","access_token":"ab\\"c","api_key" : "k1","sessionId":"s-123"}';
    const masked = redactText(`stderr: ${line}`);
    for (const secret of ["hunter2", 'ab\\"c', "k1"]) expect(masked).not.toContain(secret);
    expect(masked).toContain('"password":"[redacted]"');
    // What isn't a credential stays readable.
    expect(masked).toContain('"sessionId":"s-123"');
    // A header written as JSON is masked whole, past an escaped quote.
    const headers = redactText('{"authorization":"Bearer abc\\"sensitive-tail","x-api-key":"k\\"other-tail"}');
    expect(headers).not.toContain("sensitive-tail");
    expect(headers).not.toContain("other-tail");
    // And before environment values, whose mask would otherwise eat the field's start and leave its end.
    const env = redactText('{"cmd":"API_KEY=abc","password":"correct horse battery"}');
    expect(env).not.toContain("horse battery");
  });

  it("masks a credential field in JSON stored inside a JSON string, at each level, and keeps the JSON valid", () => {
    const inner = JSON.stringify({ password: 'hunter"2', access_token: "tok-123456", sessionId: "s-123", n: 7 });
    const once = JSON.stringify({ type: "raw", data: inner });
    const twice = JSON.stringify({ type: "raw", data: JSON.stringify({ params: inner }) });
    for (const line of [once, twice]) {
      const masked = redactText(line, [], null);
      for (const secret of ["hunter", "tok-123456"]) expect(masked, line).not.toContain(secret);
      expect(masked).toContain("s-123");
      let data: unknown = JSON.parse(masked).data;
      if (line === twice) data = JSON.parse(data as string).params;
      expect(JSON.parse(data as string)).toEqual({
        password: "[redacted]",
        access_token: "[redacted]",
        sessionId: "s-123",
        n: 7,
      });
    }
  });

  it("masks a credential or account field whole at depths 0 to 3, whatever its value holds, and every level parses", () => {
    const values = ['ab",cd', 'ab"}', "ends in \\", "two\nlines", "", 'Ada ",here"}, "x":"'];
    // The value as JSON.stringify writes it `depth` levels down, then read back out of the masked line.
    const wrap = (inner: string, depth: number) =>
      Array.from({ length: depth }).reduce<string>((text) => JSON.stringify({ data: text }), inner);
    const unwrap = (line: string, depth: number) =>
      Array.from({ length: depth }).reduce<string>((text) => (JSON.parse(text) as { data: string }).data, line);
    for (const value of values)
      for (let depth = 0; depth <= 3; depth++) {
        const secret = redactText(wrap(JSON.stringify({ password: value, sessionId: "s-123", after: "x" }), depth));
        expect(JSON.parse(unwrap(secret, depth)), `${value} at ${depth}`).toEqual({
          password: "[redacted]",
          sessionId: "s-123",
          after: "x",
        });
        const line = wrap(JSON.stringify({ full_name: value, org_id: 42, plan: "pro" }), depth);
        expect(JSON.parse(unwrap(redactText(line, [], null), depth)), `${value} at ${depth}`).toEqual({
          full_name: "[redacted]",
          org_id: "[redacted]",
          plan: "pro",
        });
        // The value is learned as it was, so it is masked by value elsewhere.
        const found = new Set<string>();
        findAccountValues(line, found);
        expect([...found], `${value} at ${depth}`).toEqual(value.length >= 8 ? [value] : []);
      }
  });

  it("masks a secret given by value even when it doesn't look like a key", () => {
    expect(redactText("token=abc and opaque-value-42", ["opaque-value-42"])).not.toContain("opaque-value-42");
  });
});

describe("DebugLogs", () => {
  it("writes a task's events as JSON lines with the time, and no key or token reaches a line", async () => {
    const { dir, debug } = await logs();
    const log = debug.forTask("t1", [SERVER_TOKEN]);
    log.write({ type: "run", provider: "claude", model: "m", effort: "medium", access: "supervised", cwd: "/w" });
    log.write({ type: "tool.start", id: "c1", name: "Bash", input: { command: `echo ${COURSE_KEY}` } });
    log.write({ type: "tool.end", id: "c1", output: `Authorization: Bearer ${SERVER_TOKEN}\n${OPENAI_KEY}` });
    debug.app("error", `Task t1 failed: bad key ${PLAIN_KEY}`, new Error(`401 for ${COURSE_KEY}`));
    await debug.flush();
    const task = await readFile(join(dir, "tasks", "t1.jsonl"), "utf8");
    const app = await readFile(join(dir, "app.log"), "utf8");
    expect(task.trim().split("\n")).toHaveLength(3);
    expect(JSON.parse(task.split("\n")[0] ?? "")).toMatchObject({ type: "run", at: "2026-11-02T10:00:00.000Z" });
    for (const text of [task, app])
      for (const secret of [COURSE_KEY, OPENAI_KEY, PLAIN_KEY, SERVER_TOKEN]) expect(text).not.toContain(secret);
    expect(app).toContain("[error] Task t1 failed");
  });

  it("writes nothing while debug is off", async () => {
    const { dir, debug, state } = await logs(false);
    debug.forTask("t1").write({ type: "text.delta", text: "hi" });
    debug.app("info", "started");
    await debug.flush();
    expect(await readdir(dir)).toEqual([]);
    state.on = true;
    debug.forTask("t1").write({ type: "text.delta", text: "hi" });
    await debug.flush();
    expect(debug.hasTask("t1")).toBe(true);
  });

  it("stops a task's log at its cap with one line saying so, even after a restart", async () => {
    const { dir, debug } = await logs(true, { task: 300, app: 1000 });
    const log = debug.forTask("t1");
    for (let i = 0; i < 20; i++) log.write({ type: "text.delta", text: `word ${i}` });
    await debug.flush();
    const lines = (await readFile(join(dir, "tasks", "t1.jsonl"), "utf8")).trim().split("\n");
    expect(lines.filter((l) => l.includes("log.capped"))).toHaveLength(1);
    expect(lines.at(-1)).toContain("log.capped");
    // Another start of the app sees the cap and adds nothing.
    const again = new DebugLogs(dir, () => true, undefined, undefined, { task: 300, app: 1000 });
    again.forTask("t1").write({ type: "text.delta", text: "more" });
    await again.flush();
    expect((await readFile(join(dir, "tasks", "t1.jsonl"), "utf8")).trim().split("\n")).toEqual(lines);
  });

  it("moves app.log to app.1.log when it grows past its limit", async () => {
    const { dir, debug } = await logs(true, { task: 1000, app: 200 });
    for (let i = 0; i < 10; i++) debug.app("info", `line ${i} ${"x".repeat(30)}`);
    await debug.flush();
    expect((await readdir(dir)).sort()).toEqual(["app.1.log", "app.log"]);
    expect(await readFile(join(dir, "app.log"), "utf8")).toContain("line 9");
  });

  it("reads a task's log with long output cut, skipping a broken line, and deletes it with the task", async () => {
    const { dir, debug } = await logs();
    const log = debug.forTask("t1");
    log.write({ type: "tool.start", id: "c1", name: "Bash", input: { command: "cat big.txt" } });
    log.write({ type: "tool.end", id: "c1", output: "y".repeat(OUTPUT_MAX + 5) });
    await debug.flush();
    await writeFile(join(dir, "tasks", "t1.jsonl"), '{"type":"text.del', { flag: "a" });
    const lines = await debug.readTask("t1");
    expect(lines).toHaveLength(2);
    expect(lines?.[1]).toMatchObject({ type: "tool.end", cut: OUTPUT_MAX + 5 });
    expect((lines?.[1] as EventLine | undefined)?.output).toHaveLength(OUTPUT_MAX);
    await debug.removeTask("t1");
    expect(await debug.readTask("t1")).toBeNull();
    expect(debug.hasTask("t1")).toBe(false);
  });

  it("keeps what the CLI printed in a file of its own, masked, and deletes it with the task", async () => {
    const { dir, debug } = await logs(true, { task: 400, app: 1000 });
    const log = debug.forTask("t1", [SERVER_TOKEN]);
    log.write({ type: "run" });
    log.write({
      type: "raw",
      provider: "claude",
      source: "stdout",
      data: { token: SERVER_TOKEN, text: "x".repeat(600) },
    });
    log.write({ type: "raw", provider: "claude", source: "stderr", data: `key ${COURSE_KEY}` });
    log.write({ type: "tool.start", id: "c1", name: "Read" });
    await debug.flush();
    // The raw lines filled their own file to its cap, and the events kept going in theirs.
    const events = (await readFile(join(dir, "tasks", "t1.jsonl"), "utf8")).trim().split("\n");
    expect(events.map((l) => JSON.parse(l).type)).toEqual(["run", "tool.start"]);
    const raw = await readFile(join(dir, "tasks", "t1.raw.jsonl"), "utf8");
    expect(raw).not.toContain(SERVER_TOKEN);
    expect(raw).not.toContain(COURSE_KEY);
    expect(raw).toContain("log.capped");
    await debug.removeTask("t1");
    expect(await readdir(join(dir, "tasks"))).toEqual([]);
  });

  it("deletes every trial's logs, and no task's", async () => {
    const { dir, debug } = await logs();
    await debug.removeTrials();
    debug.forTask("trial-1").write({ type: "run" });
    debug.forTask("trial-1").write({ type: "raw", provider: "codex", source: "stdout", data: "x" });
    debug.forTask("t1").write({ type: "run" });
    await debug.flush();
    expect(await debug.removeTrials()).toEqual([]);
    expect(await readdir(join(dir, "tasks"))).toEqual(["t1.jsonl"]);
  });

  it("refuses a task id that could reach outside the logs folder", async () => {
    const { debug } = await logs();
    expect(() => debug.taskFile("../app")).toThrow();
    expect(debug.hasTask("../../etc/passwd")).toBe(false);
  });

  it("names the log files it couldn't delete, never the folder other tasks' logs share", async () => {
    const { dir, debug } = await logs();
    debug.forTask("t1").write({ type: "run" });
    debug.forTask("t2").write({ type: "run" });
    await debug.flush();
    await writeFile(join(dir, "app.log"), "app");
    const original = console.error;
    console.error = () => {};
    // A folder that can't be written to, as when another program holds it, keeps the files in it.
    await chmod(join(dir, "tasks"), 0o500);
    try {
      expect(await debug.removeTask("t1")).toEqual([join(dir, "tasks", "t1.jsonl")]);
      await chmod(join(dir, "tasks"), 0o700);
      await chmod(dir, 0o500);
      expect(await debug.removeAll()).toEqual([join(dir, "tasks"), join(dir, "app.log")]);
    } finally {
      console.error = original;
      await chmod(dir, 0o700);
      await chmod(join(dir, "tasks"), 0o700);
    }
    expect(await debug.removeAll()).toEqual([]);
  });

  it("keeps the run going when a line can't be written", async () => {
    const { dir, debug } = await logs();
    // A file where the tasks folder should be makes every task line fail.
    await writeFile(join(dir, "tasks"), "not a folder");
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      debug.forTask("t1").write({ type: "text.delta", text: "a" });
      debug.forTask("t1").write({ type: "text.delta", text: "b" });
      await debug.flush();
    } finally {
      console.error = original;
    }
    expect(errors).toHaveLength(1);
  });
});

describe("settings changes", () => {
  const before = { ...DEFAULT_SETTINGS, name: "Giulia", work: "Accountant", notes: "Be brief" };

  it("lists what changed with its new value, and the free text without it", () => {
    const after = {
      ...before,
      name: "Giulia Rossi",
      work: "Accountant at Alpi Logistica",
      notes: "Write to giulia@example.com",
      theme: "dark" as const,
      sections: { board: false },
    };
    const changes = settingChanges(before, after);
    expect(changes).toEqual({
      name: "(text changed)",
      work: "(text changed)",
      notes: "(text changed)",
      theme: "dark",
      sections: { board: false },
    });
    expect(JSON.stringify(changes)).not.toMatch(/Rossi|Alpi|example\.com|brief/i);
  });

  it("is empty when nothing changed", () => {
    expect(settingChanges(before, { ...before })).toEqual({});
  });

  it("writes a line for a model pick and one for the other settings, only while debug is on", async () => {
    const { dir, debug, state } = await logs(false);
    const after = { ...before, name: "Marco", textSize: "large" as const, modelPick: { preset: "fast" as const } };
    debug.settingsChanged(before, after);
    await debug.flush();
    expect(await readdir(dir)).toEqual([]);

    state.on = true;
    debug.settingsChanged(before, after);
    await debug.flush();
    const text = await readFile(debug.appFile, "utf8");
    expect(text).toContain('[info] Model pick changed {"preset":"fast"}');
    expect(text).toContain('[info] Settings changed {"name":"(text changed)","textSize":"large"}');
    expect(text).not.toContain("Marco");
  });
});

describe("snapshot", () => {
  it("holds the app logs and every task log, and nothing else", async () => {
    const { dir, debug } = await logs(true, { task: 1000, app: 120 });
    debug.app("info", "first line of the app log");
    debug.app("info", "second line, which moves the first to app.1.log");
    debug.forTask("task-1").write({ type: "run" });
    debug.forTask("task-2").write({ type: "run" });
    debug.forTask("task-2").write({ type: "raw", source: "stdout", data: "x" });
    await debug.flush();
    await writeFile(join(dir, "tasks", "notes.txt"), "not a log");
    const names = (await debug.snapshot()).files.map((f) => f.name);
    expect(names.slice(0, 2)).toEqual(["app.1.log", "app.log"]);
    expect(names.slice(2).sort()).toEqual(["tasks/task-1.jsonl", "tasks/task-2.jsonl", "tasks/task-2.raw.jsonl"]);
  });

  it("stops at its size budget, keeping the app log and the newest task logs", async () => {
    const { dir, debug } = await logs(true);
    debug.app("info", "the app log");
    debug.forTask("old").write({ type: "run", text: "x".repeat(400) });
    debug.forTask("new").write({ type: "run", text: "y".repeat(400) });
    await debug.flush();
    await utimes(join(dir, "tasks", "old.jsonl"), new Date(2026, 0, 1), new Date(2026, 0, 1));
    const appSize = (await stat(join(dir, "app.log"))).size;
    const { files, leftOut } = await debug.snapshot(appSize + 600);
    expect(files.map((f) => f.name)).toEqual(["app.log", "tasks/new.jsonl"]);
    expect(leftOut).toBe(1);
  });

  it("masks the home folder in a file on disk where JSON doubled its backslashes twice", async () => {
    const dir = await tempDir();
    const debug = new DebugLogs(dir, () => true, undefined, undefined, undefined, homePattern("C:\\Users\\anna"));
    await mkdir(join(dir, "tasks"), { recursive: true });
    // What a CLI printed holds a command with the path in it, so on disk each separator has four backslashes.
    const printed = JSON.stringify({ command: 'cmd /c "dir C:\\Users\\anna\\Documents"' });
    await writeFile(join(dir, "tasks", "t1.raw.jsonl"), `${JSON.stringify({ type: "raw", data: printed })}\n`);
    expect(await readFile(join(dir, "tasks", "t1.raw.jsonl"), "utf8")).toContain("C:\\\\\\\\Users\\\\\\\\anna");
    const { files } = await debug.snapshot();
    const text = files[0]?.data.toString("utf8") ?? "";
    expect(text).not.toMatch(/anna/i);
    expect(text).toContain("~\\\\\\\\Documents");
  });

  it("is empty when nothing was ever logged", async () => {
    const { debug } = await logs(false);
    expect(await debug.snapshot()).toEqual({ files: [], leftOut: 0 });
  });
});

describe("the signed-in account", () => {
  it("masks the account fields of a value and keeps the plan and the rest", () => {
    const found = new Set<string>();
    const masked = redactValue(ACCOUNT_READ, [], found, null) as typeof ACCOUNT_READ;
    expect(masked.result.account).toEqual({
      type: "chatgpt",
      email: "[redacted]",
      planType: "plus",
      workspaceName: null,
    });
    expect(masked.result.workspaceRouting).toEqual({
      chatgptAccountId: "[redacted]",
      backendOrigin: "https://chatgpt.com",
      accountRoutingOverride: "personal",
    });
    expect([...found].sort()).toEqual([ACCOUNT_ID, ACCOUNT_EMAIL].sort());
  });

  it("masks an address inside a longer string, and account fields written as JSON in a line of text", () => {
    expect(redactText(`Signed in as ${ACCOUNT_EMAIL} (plus).`, [], null)).toBe("Signed in as [redacted] (plus).");
    expect(redactText("Contact Giulia.Rossi+work@mail.example.co.uk, thanks", [], null)).toBe(
      "Contact [redacted], thanks",
    );
    const line = `stderr: {"user_id":"u-12345678","org_id":42,"accountId":"${ACCOUNT_ID}","plan":"pro"}`;
    const found = new Set<string>();
    findAccountValues(line, found);
    expect([...found].sort()).toEqual([ACCOUNT_ID, "u-12345678"].sort());
    expect(redactText(line, [], null)).toBe(
      'stderr: {"user_id":"[redacted]","org_id":"[redacted]","accountId":"[redacted]","plan":"pro"}',
    );
  });

  it("masks the account values it was given wherever they appear", () => {
    expect(redactText(`GET /accounts/${ACCOUNT_ID}/usage`, [ACCOUNT_ID], null)).toBe("GET /accounts/[redacted]/usage");
  });

  it("leaves packages, versions, plugin ids and logins without a domain alone, and masks a login with one", () => {
    const kept = "npm i @types/node react@19.3.1; plugin cc-plugin-privacy@builtin; ssh admin@nas; see @anna";
    expect(redactText(kept, [], null)).toBe(kept);
    // A pattern can't tell git's login from a person's address, so the safe side is to mask it.
    expect(redactText("remote git@github.com:owner/repo.git", [], null)).toBe("remote [redacted]:owner/repo.git");
  });

  it("writes the home folder as ~ in each form it takes, and only that folder", () => {
    const linux = homePattern("/home/anna");
    expect(redactText("cwd /home/anna/Documents/Report and /home/annabella/x", [], linux)).toBe(
      "cwd ~/Documents/Report and /home/annabella/x",
    );
    expect(redactText("projects/-home-anna-Documents-Report/x.jsonl", [], linux)).toBe(
      "projects/~-Documents-Report/x.jsonl",
    );
    const windows = homePattern("C:\\Users\\Anna");
    expect(redactText("C:\\Users\\Anna\\Documents", [], windows)).toBe("~\\Documents");
    // In a JSON file the backslashes are doubled; some tools write forward slashes; the case can differ.
    expect(redactText('{"cwd":"C:\\\\Users\\\\Anna\\\\Documents"}', [], windows)).toBe('{"cwd":"~\\\\Documents"}');
    expect(redactText("c:/users/anna/Documents", [], windows)).toBe("~/Documents");
    expect(homePattern("/")).toBeNull();
  });

  it("masks a Windows home however deep in JSON it sits, and as Git Bash writes it", () => {
    const windows = homePattern("C:\\Users\\anna");
    const cases: [string, string][] = [
      ["C:\\Users\\anna\\x", "~\\x"],
      ['"C:\\\\Users\\\\anna\\\\x"', '"~\\\\x"'],
      // A path inside a command inside JSON inside the saved line.
      ['\\"cd C:\\\\\\\\Users\\\\\\\\anna\\\\\\\\x\\"', '\\"cd ~\\\\\\\\x\\"'],
      ["C:\\\\\\\\\\\\\\\\Users\\\\\\\\\\\\\\\\anna", "~"],
      ["C:/Users/anna/x", "~/x"],
      ["cd /c/Users/anna/x", "cd ~/x"],
      ["cd //c/Users/anna/x", "cd ~/x"],
      ["cd /C/users/Anna", "cd ~"],
      ["file:///C:/Users/anna/x", "file:///~/x"],
      ["projects/C--Users-anna-Work/x.jsonl", "projects/~-Work/x.jsonl"],
      ["line one\\nC:\\\\Users\\\\anna\\\\x", "line one\\n~\\\\x"],
    ];
    for (const [text, masked] of cases) expect(redactText(text, [], windows), text).toBe(masked);
    // Another user's folder, and the same names in the middle of another path, stay.
    for (const kept of ["C:\\Users\\annabella", "D:\\backup\\C\\Users\\anna", "/mnt/c/Users/anna"])
      expect(redactText(kept, [], windows), kept).toBe(kept);
  });

  it("masks a POSIX home in each spelling", () => {
    const linux = homePattern("/home/anna");
    const cases: [string, string][] = [
      ["file:///home/anna/x", "file:~/x"],
      ['"/home/anna/x"', '"~/x"'],
      ["cd /home/anna", "cd ~"],
      ["HOME=/home/anna", "HOME=~"],
      ['"/home//anna/x"', '"~/x"'],
      ["\\\\/home\\\\/anna", "~"],
      ["out\\n/home/anna/x", "out\\n~/x"],
      ["\u001b[32m/home/anna/x", "\u001b[32m~/x"],
      ["projects/-home-anna-Work/x.jsonl", "projects/~-Work/x.jsonl"],
    ];
    for (const [text, masked] of cases) expect(redactText(text, [], linux), text).toBe(masked);
    for (const kept of ["/srv/home/anna", "x/home/anna", "/home/anna.bak", "/home/annabella"])
      expect(redactText(kept, [], linux), kept).toBe(kept);
  });

  it("finds Claude Code's folder name for a home with a dot, an underscore or a space in it", () => {
    // Claude Code turns every character that isn't a letter or a digit into a dash.
    const dotted = homePattern("/home/anna.smith_b");
    expect(redactText("projects/-home-anna-smith-b-Work/log", [], dotted)).toBe("projects/~-Work/log");
    const spaced = homePattern("C:\\Users\\Anna Smith");
    expect(redactText('"C--Users-Anna-Smith-Work"', [], spaced)).toBe('"~-Work"');
  });

  it("leaves a path or a name that ends like a short home alone", () => {
    const short = homePattern("/config");
    for (const kept of [".git/config", "src/config/index.ts", "/etc/app/config", "--config", "C:\\\\proj\\\\config"])
      expect(redactText(kept, [], short), kept).toBe(kept);
    expect(redactText('{"cwd":"/config/project"}', [], short)).toBe('{"cwd":"~/project"}');
  });

  it("leaves text with none of these unchanged", () => {
    const line = JSON.stringify({
      type: "raw",
      data: {
        method: "account/rateLimits/updated",
        params: { rateLimits: { planType: "plus", primary: { usedPercent: 4 } } },
      },
      at: "2026-12-01T10:00:00.000Z",
    });
    expect(redactText(line, [], homePattern("/home/anna"))).toBe(line);
    expect(redactValue(JSON.parse(line), [], new Set(), homePattern("/home/anna"))).toEqual(JSON.parse(line));
  });

  it("never reaches a task's raw log, and later lines don't show its id either", async () => {
    const { dir, debug } = await logs();
    const log = debug.forTask("t1");
    log.write({ type: "raw", provider: "codex", source: "stdout", data: ACCOUNT_READ });
    log.write({
      type: "raw",
      provider: "codex",
      source: "stderr",
      data: `GET /backend-api/accounts/${ACCOUNT_ID}/usage`,
    });
    debug.app("info", `Signed in as ${ACCOUNT_EMAIL}`);
    await debug.flush();
    const raw = await readFile(join(dir, "tasks", "t1.raw.jsonl"), "utf8");
    const app = await readFile(join(dir, "app.log"), "utf8");
    for (const text of [raw, app]) for (const value of [ACCOUNT_EMAIL, ACCOUNT_ID]) expect(text).not.toContain(value);
    // What a bug report needs stays.
    expect(raw).toContain('"planType":"plus"');
    expect(raw).toContain('"backendOrigin":"https://chatgpt.com"');
  });

  it("masks a value an account field shows in the rest of the same entry", async () => {
    const masked = JSON.stringify(
      redactValue({ text: `id ${ACCOUNT_ID}`, accountId: ACCOUNT_ID }, [], new Set(), null),
    );
    expect(masked).not.toContain(ACCOUNT_ID);
    const { dir, debug } = await logs();
    debug.app("info", `Account ${ACCOUNT_ID} read`, { accountId: ACCOUNT_ID });
    await debug.flush();
    expect(await readFile(join(dir, "app.log"), "utf8")).not.toContain(ACCOUNT_ID);
  });

  it("remembers an account value from a JSON field inside a string for the lines after it", async () => {
    const { dir, debug } = await logs();
    const log = debug.forTask("t1");
    log.write({ type: "raw", provider: "codex", source: "stdout", data: JSON.stringify({ accountId: ACCOUNT_ID }) });
    log.write({ type: "raw", provider: "codex", source: "stderr", data: `GET /accounts/${ACCOUNT_ID}/usage` });
    await debug.flush();
    const raw = await readFile(join(dir, "tasks", "t1.raw.jsonl"), "utf8");
    expect(raw).not.toContain(ACCOUNT_ID);
    expect(raw).toContain("/accounts/[redacted]/usage");
  });

  it("masks a number an account field showed, and leaves other numbers alone", () => {
    const found = new Set<string>();
    redactValue({ accountId: 123456789 }, [], found, null);
    expect(redactValue({ value: 123456789, count: 12345678, small: 42 }, [], found, null)).toEqual({
      value: "[redacted]",
      count: 12345678,
      small: 42,
    });
  });

  it("masks a whole JSON number in an account field, and remembers the id it stands for", () => {
    const found = new Set<string>();
    const line = '{"accountId":1.23456789e8,"count":3}';
    findAccountValues(line, found);
    expect(found.has("123456789")).toBe(true);
    expect(redactText(line, [], null)).toBe('{"accountId":"[redacted]","count":3}');
  });

  it("keeps the JSON in a string valid when an account field holds a number seen before", () => {
    const found = new Set<string>();
    const entry = { accountId: 1.23456789e8, data: '{"accountId":1.23456789e8,"count":3,"again":"id 123456789"}' };
    const masked = redactValue(entry, [], found, null) as { data: string };
    expect(JSON.parse(masked.data)).toEqual({ accountId: "[redacted]", count: 3, again: "id [redacted]" });
  });

  it("masks an account value used as a name under env or headers", () => {
    const masked = redactValue({ accountId: ACCOUNT_ID, headers: { [ACCOUNT_ID]: "x" } }, [], undefined, null);
    expect(masked).toEqual({ accountId: "[redacted]", headers: { "[redacted]": "[redacted]" } });
  });

  it("masks a learned name four levels of JSON down, when written and in the zip", async () => {
    const name = 'Private "Q" Person';
    const deep = [1, 2, 3].reduce((text) => JSON.stringify({ wrapped: text }), JSON.stringify({ note: `by ${name}` }));
    expect(JSON.stringify(redactValue({ workspaceName: name, data: deep }, [], undefined, null))).not.toContain(
      "Private",
    );
    const { dir, debug } = await logs();
    await mkdir(join(dir, "tasks"), { recursive: true });
    const old = [
      { type: "raw", data: { workspaceName: name } },
      { type: "raw", data: deep },
    ];
    await writeFile(join(dir, "tasks", "t1.raw.jsonl"), old.map((l) => `${JSON.stringify(l)}\n`).join(""));
    const { files } = await debug.snapshot();
    for (const file of files) expect(file.data.toString("utf8")).not.toContain("Private");
  });

  it("masks an account value used as a property name", () => {
    const masked = redactValue(
      { accountId: ACCOUNT_ID, accounts: { [ACCOUNT_ID]: { planType: "plus" } } },
      [],
      undefined,
      null,
    );
    expect(JSON.stringify(masked)).not.toContain(ACCOUNT_ID);
    expect(masked).toEqual({ accountId: "[redacted]", accounts: { "[redacted]": { planType: "plus" } } });
  });

  it("masks a learned name where JSON escapes its quotes, when written and in the zip", async () => {
    const name = 'Private "Q" Person';
    // Written now: the field shows the name, and a string holds JSON that repeats it with its quotes escaped.
    const entry = { workspaceName: name, data: JSON.stringify({ note: `signed in as ${name}` }) };
    expect(JSON.stringify(redactValue(entry, [], undefined, null))).not.toContain("Private");
    // Written by an earlier build: the same, in a file, where each string is one level further down.
    const { dir, debug } = await logs();
    await mkdir(join(dir, "tasks"), { recursive: true });
    const old = [
      { type: "raw", data: { workspaceName: name }, at: "2026-11-10T09:00:00.000Z" },
      {
        type: "raw",
        data: JSON.stringify({ params: JSON.stringify({ note: `signed in as ${name}` }) }),
        at: "2026-11-10T09:00:01.000Z",
      },
    ];
    await writeFile(join(dir, "tasks", "t1.raw.jsonl"), old.map((l) => `${JSON.stringify(l)}\n`).join(""));
    const { files } = await debug.snapshot();
    for (const file of files) expect(file.data.toString("utf8")).not.toContain("Private");
  });

  it("masks account fields in JSON stored inside a JSON string, at one and two levels", () => {
    const name = 'Test "Q" Person\\';
    const inner = JSON.stringify({
      accountId: ACCOUNT_ID,
      full_name: name,
      workspaceName: "Acme",
      planType: "plus",
      org_id: 42,
    });
    const once = JSON.stringify({ type: "raw", data: inner });
    const twice = JSON.stringify({ type: "raw", data: JSON.stringify({ params: inner }) });
    for (const line of [once, twice]) {
      const found = new Set<string>();
      findAccountValues(line, found);
      // A quote and a backslash inside a value don't end it early, and the value is found as it was.
      expect([...found]).toEqual([ACCOUNT_ID, name]);
      const masked = redactText(line, [], null);
      for (const value of [ACCOUNT_ID, "Acme", ":42", "Person"]) expect(masked).not.toContain(value);
      expect(masked).toContain("plus");
      // Still JSON, with the mask at the same level of escaping as the value it replaced.
      const data = JSON.parse(masked).data as string;
      expect(data).toContain('"workspaceName');
      expect(() => JSON.parse(data)).not.toThrow();
    }
  });

  it("masks in the zip an account id that only an escaped JSON string showed", async () => {
    const { dir, debug } = await logs();
    await mkdir(join(dir, "tasks"), { recursive: true });
    const old = [
      { type: "raw", source: "stdout", data: JSON.stringify(ACCOUNT_READ), at: "2026-11-10T09:00:00.000Z" },
      { type: "raw", source: "stderr", data: `account ${ACCOUNT_ID} ok`, at: "2026-11-10T09:00:01.000Z" },
    ];
    await writeFile(join(dir, "tasks", "t1.raw.jsonl"), old.map((l) => `${JSON.stringify(l)}\n`).join(""));
    await writeFile(
      join(dir, "app.log"),
      `2026-11-10T09:00:00.000Z [info] Read ${JSON.stringify({ body: JSON.stringify({ chatgptAccountId: ACCOUNT_ID }) })}\n`,
    );
    const { files } = await debug.snapshot();
    for (const file of files) {
      const text = file.data.toString("utf8");
      for (const value of [ACCOUNT_EMAIL, ACCOUNT_ID]) expect(text).not.toContain(value);
    }
    expect(await readFile(join(dir, "tasks", "t1.raw.jsonl"), "utf8")).toContain(ACCOUNT_ID);
  });

  it("is masked in the zip when an earlier build wrote it to disk", async () => {
    const { dir, debug } = await logs();
    await mkdir(join(dir, "tasks"), { recursive: true });
    const old = [
      { type: "raw", provider: "codex", source: "stdout", data: ACCOUNT_READ, at: "2026-11-10T09:00:00.000Z" },
      {
        type: "raw",
        provider: "codex",
        source: "stderr",
        data: `account ${ACCOUNT_ID} ok`,
        at: "2026-11-10T09:00:01.000Z",
      },
    ];
    await writeFile(join(dir, "tasks", "t1.raw.jsonl"), old.map((l) => `${JSON.stringify(l)}\n`).join(""));
    await writeFile(join(dir, "app.log"), `2026-11-10T09:00:00.000Z [info] Signed in as ${ACCOUNT_EMAIL}\n`);
    const { files } = await debug.snapshot();
    const zip = await JSZip.loadAsync(await logsZip(files, {}));
    for (const name of ["app.log", "tasks/t1.raw.jsonl"]) {
      const text = (await zip.file(name)?.async("string")) ?? "";
      expect(text.length).toBeGreaterThan(0);
      for (const value of [ACCOUNT_EMAIL, ACCOUNT_ID]) expect(text).not.toContain(value);
    }
    // The file on disk is left as it was.
    expect(await readFile(join(dir, "tasks", "t1.raw.jsonl"), "utf8")).toContain(ACCOUNT_EMAIL);
  });
});

describe("the user's name", () => {
  it("masks the name as a whole word in the user's text and in an AI's answer", () => {
    const ada = namePattern("Ada");
    expect(redactText("Write a letter signed Ada, and call me Ada.", [], null, ada)).toBe(
      "Write a letter signed [redacted], and call me [redacted].",
    );
    expect(redactText("Here's the draft, Ada! (Ada's version)", [], null, ada)).toBe(
      "Here's the draft, [redacted]! ([redacted]'s version)",
    );
    // Inside another word, or with other capitals, it isn't the name.
    for (const kept of ["Adagio", "Canada", "ada", "ADA", "Adaline", "CanAda"])
      expect(redactText(kept, [], null, ada), kept).toBe(kept);
  });

  it("leaves the product's name readable when the name is Tost", () => {
    const tost = namePattern("Tost");
    const kept = [
      "Tost Work 0.0.37-dev started",
      "/Applications/Tost Work.app/Contents",
      "/home/x/.config/tost-work/logs",
      "Tost.Work-0.0.38-dev.dmg",
      "Tost-Work-Setup.exe",
      "Tostapane",
      "TostWork",
    ];
    for (const text of kept) expect(redactText(text, [], null, tost), text).toBe(text);
    expect(redactText("Tost asked for a Workshop", [], null, tost)).toBe("[redacted] asked for a Workshop");
    expect(redactText("Hi Tost, Tost Work is ready", [], null, tost)).toBe("Hi [redacted], Tost Work is ready");
  });

  it("finds a name with accents as a whole word", () => {
    const noe = namePattern("Noè");
    expect(redactText("Caro Noè, ecco il testo per Noè.", [], null, noe)).toBe(
      "Caro [redacted], ecco il testo per [redacted].",
    );
    for (const kept of ["Noèmi", "SNoè"]) expect(redactText(kept, [], null, noe), kept).toBe(kept);
  });

  it("masks a name of several words as a phrase and word by word, and skips short ones", () => {
    const full = namePattern("  Ada   Tost ");
    expect(redactText("Signed: Ada Tost. Ada wrote it, Tost read it.", [], null, full)).toBe(
      "Signed: [redacted]. [redacted] wrote it, [redacted] read it.",
    );
    // A word under three letters is masked only as part of the phrase.
    const short = namePattern("Al Tost");
    expect(redactText("Al Tost, Al and Tost", [], null, short)).toBe("[redacted], Al and [redacted]");
    expect(namePattern("Al")).toBeNull();
    expect(namePattern("")).toBeNull();
    expect(namePattern(undefined)).toBeNull();
    expect(redactText("Al wrote to Al", [], null, namePattern("Al"))).toBe("Al wrote to Al");
  });

  it("masks the name in values at any depth, in property names and in JSON inside a string", () => {
    const ada = namePattern("Ada");
    const deep = [1, 2].reduce((text) => JSON.stringify({ wrapped: text }), JSON.stringify({ note: "line\nAda" }));
    const masked = redactValue(
      { text: "for Ada", nested: { list: ["Ada", { Ada: 1 }] }, data: deep, Adagio: "Adagio" },
      [],
      new Set(),
      null,
      ada,
    );
    const text = JSON.stringify(masked);
    expect(text).not.toMatch(/\bAda\b/);
    expect(masked).toMatchObject({ text: "for [redacted]", nested: { list: ["[redacted]", { "[redacted]": 1 }] } });
    // Still JSON, and another word that starts like the name stays.
    expect(() => JSON.parse(JSON.parse(JSON.parse((masked as { data: string }).data).wrapped).wrapped)).not.toThrow();
    expect(text).toContain('"Adagio":"Adagio"');
  });

  it("masks the name in every line written, read from the settings each time", async () => {
    const { dir, debug, state } = await logs();
    state.name = "Ada";
    debug.forTask("t1").write({ type: "user", text: "Ada needs a summary" });
    debug.forTask("t1").write({ type: "text.delta", text: "Sure, Ada. Here it is." });
    debug.app("info", "Task for Ada started", { title: "Ada's report" });
    await debug.flush();
    const task = await readFile(join(dir, "tasks", "t1.jsonl"), "utf8");
    const app = await readFile(join(dir, "app.log"), "utf8");
    for (const text of [task, app]) expect(text).not.toMatch(/\bAda\b/);
    expect(task).toContain("Sure, [redacted]. Here it is.");
    expect(app).toContain('Task for [redacted] started {"title":"[redacted]\'s report"}');
  });

  it("is masked in the zip when an earlier build wrote it to disk, and the product's name stays", async () => {
    const { dir, debug, state } = await logs();
    await mkdir(join(dir, "tasks"), { recursive: true });
    const old = [
      { type: "user", text: "Hi, I'm Tost.\nTost here again", at: "2026-11-10T09:00:00.000Z" },
      { type: "raw", data: JSON.stringify({ text: "Ciao Tost!" }), at: "2026-11-10T09:00:01.000Z" },
    ];
    await writeFile(join(dir, "tasks", "t1.jsonl"), old.map((l) => `${JSON.stringify(l)}\n`).join(""));
    await writeFile(join(dir, "app.log"), "2026-11-10T09:00:00.000Z [info] Tost Work 0.0.37-dev started for Tost\n");
    state.name = "Tost";
    const { files } = await debug.snapshot();
    const zip = await JSZip.loadAsync(await logsZip(files, {}));
    const task = (await zip.file("tasks/t1.jsonl")?.async("string")) ?? "";
    const app = (await zip.file("app.log")?.async("string")) ?? "";
    expect(task).not.toContain("Tost");
    expect(task).toContain("I'm [redacted].\\n[redacted] here again");
    expect(task).toContain("Ciao [redacted]!");
    expect(app).toBe("2026-11-10T09:00:00.000Z [info] Tost Work 0.0.37-dev started for [redacted]\n");
    // The file on disk is left as it was.
    expect(await readFile(join(dir, "app.log"), "utf8")).toContain("for Tost");
  });

  it("masks a name changed in Settings while a task runs", async () => {
    const { dir, debug, state } = await logs();
    state.name = "Ada";
    const log = debug.forTask("t1");
    log.write({ type: "text.delta", text: "Hi Ada" });
    await debug.flush();
    state.name = "Bea";
    log.write({ type: "text.delta", text: "Hi Bea, not Ada" });
    await debug.flush();
    const task = await readFile(join(dir, "tasks", "t1.jsonl"), "utf8");
    expect(task).not.toContain("Bea");
    expect(task).toContain("Hi [redacted], not Ada");
  });

  it("splits a name into words on anything but letters, marks and digits", () => {
    const quoted = namePattern('Ada "Ace" Smith');
    expect(redactText('{"text":"Ace","said":"Ada \\"Ace\\" Smith"}', [], null, quoted)).toBe(
      '{"text":"[redacted]","said":"[redacted]"}',
    );
    const joined = namePattern("Anna-Maria D'Angelo");
    expect(redactText("Anna-Maria D'Angelo, Anna, Maria and Angelo", [], null, joined)).toBe(
      "[redacted], [redacted], [redacted] and [redacted]",
    );
    expect(redactText("D'Angelo and Anna-Maria", [], null, joined)).toBe("[redacted] and [redacted]");
  });

  it("keeps a record whole in the zip when the name has quotes in it", async () => {
    const { dir, debug, state } = await logs();
    await mkdir(join(dir, "tasks"), { recursive: true });
    const old = [
      { type: "text.delta", text: "Ace" },
      { type: "user", said: 'Ada "Ace" Smith' },
    ];
    await writeFile(join(dir, "tasks", "t1.jsonl"), old.map((l) => `${JSON.stringify(l)}\n`).join(""));
    state.name = 'Ada "Ace" Smith';
    const { files } = await debug.snapshot();
    const lines = (files[0]?.data.toString("utf8") ?? "").trim().split("\n");
    expect(lines.map((l) => JSON.parse(l))).toEqual([
      { type: "text.delta", text: "[redacted]" },
      { type: "user", said: "[redacted]" },
    ]);
  });

  it("leaves Work after the name alone only when the name is Tost", () => {
    const ada = namePattern("Ada");
    expect(redactText("Ada-Work/report.md, Ada Work, AdaWork", [], null, ada)).toBe(
      "[redacted]-Work/report.md, [redacted] Work, AdaWork",
    );
    const full = namePattern("Ada Tost");
    expect(redactText("Ada Tost Work, Tost Work, Ada.Work", [], null, full)).toBe(
      "[redacted] Work, Tost Work, [redacted].Work",
    );
  });

  it("masks a name, an address and the home folder streamed in pieces, in the task log and the raw log", async () => {
    const dir = await tempDir();
    const state = { name: "Ada" };
    const debug = new DebugLogs(
      dir,
      () => true,
      { secrets: () => [], name: () => state.name },
      undefined,
      undefined,
      homePattern("/home/adab"),
    );
    const pieces = ["Hi A", "da, mail ada.b@exa", "mple.com or open /ho", "me/adab/notes.md"];
    const log = debug.forTask("t1");
    log.write({ type: "run", provider: "codex" });
    for (const text of pieces) {
      log.write({ type: "text.delta", text });
      // Claude Code's stream line, then Codex's, as cli-funnel sends them in verbose mode.
      const claude = {
        type: "stream_event",
        event: { type: "content_block_delta", delta: { type: "text_delta", text } },
      };
      log.write({ type: "raw", provider: "claude", source: "stdout", data: claude });
    }
    for (const delta of pieces) {
      const codex = { method: "item/agentMessage/delta", params: { threadId: "th-1", itemId: "i-1", delta } };
      log.write({ type: "raw", provider: "codex", source: "stdout", data: codex });
    }
    log.write({ type: "run.end", finishReason: "stop" });
    const { files } = await debug.snapshot();
    const zip = await JSZip.loadAsync(await logsZip(files, {}));
    const masked = "Hi [redacted], mail [redacted] or open ~/notes.md";
    const read = async (name: string) =>
      ((await zip.file(name)?.async("string")) ?? "")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    const task = await read("tasks/t1.jsonl");
    expect(task.flatMap((l) => (l.type === "text.delta" ? [l.text] : [])).join("")).toBe(masked);
    const raw = await read("tasks/t1.raw.jsonl");
    expect(raw.flatMap((l) => (l.provider === "claude" ? [l.data.event.delta.text] : [])).join("")).toBe(masked);
    expect(raw.flatMap((l) => (l.provider === "codex" ? [l.data.params.delta] : [])).join("")).toBe(masked);
    // What isn't a piece of a match stays as written.
    expect(raw.find((l) => l.provider === "codex")?.data.params).toMatchObject({ threadId: "th-1", itemId: "i-1" });
    expect(task[0]).toMatchObject({ type: "run", provider: "codex" });
  });

  it("joins the pieces of one answer only, not a user's message and the answer after it", async () => {
    const { dir, debug, state } = await logs();
    await mkdir(join(dir, "tasks"), { recursive: true });
    const lines = [
      { type: "user", text: "A" },
      { type: "text.delta", text: "da!" },
      { type: "text.delta", text: " Hi A" },
      { type: "text.delta", text: "da" },
    ];
    await writeFile(join(dir, "tasks", "t1.jsonl"), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
    state.name = "Ada";
    const { files } = await debug.snapshot();
    const read = (files[0]?.data.toString("utf8") ?? "").trim().split("\n");
    expect(read.map((l) => JSON.parse(l).text)).toEqual(["A", "da!", " Hi [redacted]", ""]);
  });

  it("goes through a long answer whose every piece holds a match without slowing down", () => {
    const name = namePattern("Ada");
    if (!name) throw new Error("no pattern");
    const text = `${Array.from({ length: 60_000 }, () => '{"type":"text.delta","text":"Ada "}').join("\n")}\n`;
    // Each match sits inside one piece, so nothing changes here: redactText masks those.
    expect(maskAcrossRecords(text, [[name, "[redacted]"]])).toBe(text);
  });

  it("keeps a line's type as the app wrote it when the name is a word of it", async () => {
    const { dir, debug, state } = await logs();
    state.name = "tool";
    const log = debug.forTask("t1");
    log.write({ type: "tool.end", id: "c1", output: "the tool ran" });
    await debug.flush();
    const line = JSON.parse((await readFile(join(dir, "tasks", "t1.jsonl"), "utf8")).trim());
    expect(line).toMatchObject({ type: "tool.end", output: "the [redacted] ran" });
  });

  it("leaves a two-letter name alone in the logs", async () => {
    const { dir, debug, state } = await logs();
    state.name = "Al";
    debug.app("info", "Al asked for help");
    await debug.flush();
    expect(await readFile(join(dir, "app.log"), "utf8")).toContain("[info] Al asked for help");
  });
});
