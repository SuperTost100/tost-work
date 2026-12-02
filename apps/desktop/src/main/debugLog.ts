import { existsSync } from "node:fs";
import { appendFile, mkdir, open, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { redact } from "cli-funnel";
import { cutOutput, type LogLine } from "../shared/debug";
import type { Settings } from "../shared/model";

const MASK = "[redacted]";
/** The names of fields whose value is a credential, whatever it looks like. */
const SECRET_NAMES =
  "api[-_]?key|x-api-key|authorization|proxy-authorization|cookie|set-cookie|password|passwd|secret|client[-_]?secret|token|(?:access|refresh|id|auth|session|bearer)[-_]?token|course[-_]?key";
const SECRET_FIELD = new RegExp(`^(?:${SECRET_NAMES})$`, "i");
/** Fields holding a set of named values, such as a process's environment, where any value may be a credential. */
const NAMED_VALUES = /^(env|headers)$/i;
/** An environment variable named like a credential, as `env` or a script prints it: OPENAI_API_KEY=… */
const ENV_SECRET =
  /\b([A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)[A-Z0-9_]*)=("[^"]*"|'[^']*'|\S+)/g;
/** A credential header written out as text, with or without its scheme. */
const AUTH_HEADER =
  /\b(authorization|proxy-authorization|x-api-key)(["']?\s*[:=]\s*["']?)(?:(?:bearer|basic|token)\s+)?[^\s"',;}]+/gi;

/**
 * The names of fields that say who is signed in, such as Codex's answer to `account/read`:
 * `{"account":{"email":…,"workspaceName":…},"workspaceRouting":{"chatgptAccountId":…}}`. The plan type, the sign-in
 * method and the rate limits aren't among them: a bug report needs them, and they don't say who the user is.
 */
const ACCOUNT_NAMES =
  "e-?mail(?:[-_]?address)?|full[-_]?name|(?:chatgpt[-_]?)?(?:account|user|org|organi[sz]ation|workspace)[-_]?(?:id|uuid|name)";
const ACCOUNT_FIELD = new RegExp(`^(?:${ACCOUNT_NAMES})$`, "i");
/**
 * A field with one of `names` written as JSON inside a line of text, with a string or a number. When that JSON is
 * stored inside a JSON string, as in a log line whose `data` is what a CLI printed, its quotes are escaped:
 * \"accountId\":\"…\", and a level further down \\\"accountId\\\":… The backslashes before the name's quote (group 2)
 * come back before each quote of the field. Group 3 holds a string value as written, group 4 a number, whole: 1.5e8 is
 * one number. Below the top level, a quote inside the value has backslashes before it too, so the value ends at the
 * first closing quote that a delimiter follows.
 */
function jsonField(names: string): RegExp {
  return new RegExp(
    `((?<!\\\\)(\\\\*)"(?:${names})\\2"\\s*:\\s*)(?:\\2"((?:\\\\.|[^"\\\\\\n])*?)\\2"(?:(?<!\\\\")|(?=\\s*[,}\\]\\\\]|$))|(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?))`,
    "gi",
  );
}
const ACCOUNT_JSON_FIELD = jsonField(ACCOUNT_NAMES);
/** A credential field written as JSON inside a line of text, such as a CLI's stderr: `"password":"…"`, at any depth. */
const SECRET_JSON_FIELD = jsonField(SECRET_NAMES);
/**
 * Anything shaped like an email address. The domain needs a dot and a final part of letters, so a package such as
 * @types/node, a version such as react@19.3.1 or a plugin id such as cc-plugin-privacy@builtin stays readable. A
 * login in a URL, such as git@github.com, is masked too: a pattern can't tell it from a person's address.
 */
const EMAIL =
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(?![\p{L}\p{N}-])/gu;
/**
 * An account value is masked by value too once a field has shown it, so it can't come back elsewhere in the line or
 * in a later one. Shorter ones aren't, since masking them by value would hit unrelated text.
 */
const KNOWN_MIN = 8;

/** A character that is part of a name or a path segment. A match never starts or ends next to one. */
const NAME_CHAR = "\\p{L}\\p{N}_.";

/** Text as a regular expression that matches it literally. */
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * Where a match may start: not inside a word, but after an escape such as \n in JSON or a terminal colour code, which
 * end in a letter.
 */
const AFTER_ESCAPE = "(?<=\\\\[nrt]|\\[[\\d;]*m)";

/**
 * The pattern that finds the home folder in a log and writes it as ~. The home folder's name is usually the user's
 * name on the computer. It is built from the folder's parts, with any run of backslashes or forward slashes between
 * them, so it finds the path as it is, with forward slashes, and inside JSON at any depth, where each level doubles
 * the backslashes. A Windows drive is found as C: and as Git Bash writes it, /c or //c. Claude Code's project folder
 * names, where every character that isn't a letter or a digit is a dash (/home/anna.b/Work becomes
 * -home-anna-b-Work), are found too.
 *
 * A match doesn't start inside a name or a path: with a home of /config, .git/config, src/config and --config stay as
 * they are. It may start after an escape such as \n in JSON or a terminal colour code, which end in a letter. It
 * doesn't end inside a name either, so /home/anna doesn't match /home/annabella.
 */
export function homePattern(home: string): RegExp | null {
  const [root = "", ...rest] = home.split(/[\\/]+/);
  const names = rest.filter(Boolean);
  if (names.length === 0) return null;
  // A run of separators that starts the match doesn't start in the middle of a longer run.
  const leading = "(?<![\\\\/])[\\\\/]+";
  const drive = /^[a-z]:$/i.test(root) ? root[0] : null;
  const start = drive ? `(?:${drive}:|${leading}${drive})[\\\\/]+` : root ? `${literal(root)}[\\\\/]+` : leading;
  const path = start + names.map(literal).join("[\\\\/]+");
  const dashed = literal(home.replace(/[^a-zA-Z0-9]/g, "-"));
  const before = `(?:(?<![${NAME_CHAR}-])|${AFTER_ESCAPE})`;
  return new RegExp(`${before}(?:${path}|${dashed})(?![${NAME_CHAR}])`, "giu");
}

const HOME = homePattern(homedir());

/** A letter, an accent written as a mark of its own, or a digit: the characters a word is made of. */
const WORD_CHAR = "\\p{L}\\p{M}\\p{N}";
/** A name, or a word of one, with fewer letters than this isn't masked: it would hit ordinary words. */
const NAME_MIN = 3;

/**
 * The pattern that finds the name the user typed in setup, so a log can mask it where their own text or an AI's answer
 * repeats it. It matches the name as a whole word, with the same capitals, and, for a name of several words, the whole
 * phrase and each word of three letters or more on its own. Where the name is followed by Work, with a space, a dot, a
 * dash or an underscore between them or nothing, it's the product's name and stays: Tost Work, Tost.Work-0.0.38.dmg.
 * Null for a name too short to mask.
 */
export function namePattern(name: string | undefined): RegExp | null {
  const whole = (name ?? "").trim().replace(/\s+/g, " ");
  const parts = [whole, ...whole.split(" ")].filter((part) => (part.match(/\p{L}/gu)?.length ?? 0) >= NAME_MIN);
  if (parts.length === 0) return null;
  // Longest first, so the whole phrase is masked once rather than word by word. Inside JSON a quote or a backslash in
  // the name is escaped, so each form it takes there is looked for too.
  const forms = withEscaped(parts)
    .sort((a, b) => b.length - a.length)
    .map((form) => literal(form).replace(/ /g, "\\s+"));
  const before = `(?:(?<![${WORD_CHAR}])|${AFTER_ESCAPE})`;
  const after = `(?![${WORD_CHAR}])(?![\\s._-]?Work(?![${WORD_CHAR}]))`;
  return new RegExp(`${before}(?:${forms.join("|")})${after}`, "gu");
}

/**
 * How many levels of JSON inside JSON an account value is followed through: read from a field that deep, and looked
 * for elsewhere in the form it takes that deep. A log goes three deep (the saved line, what the CLI printed in it, a
 * payload inside that), so five leaves room. A field further down still has its own value masked.
 */
const JSON_LEVELS = 5;

/**
 * A string value that ACCOUNT_JSON_FIELD found, decoded once per level of JSON it sits in: no backslash before its
 * quote is one level, one backslash two, three backslashes three. Null when it doesn't decode, or sits deeper than
 * JSON_LEVELS.
 */
function decodeField(written: string, backslashes: number): string | null {
  const levels = Math.log2(backslashes + 1) + 1;
  if (!Number.isInteger(levels) || levels > JSON_LEVELS) return null;
  let value = written;
  try {
    for (let i = 0; i < levels; i++) value = JSON.parse(`"${value}"`) as string;
  } catch {
    // Not valid JSON at that level, so not a value to look for elsewhere. The field itself is still masked.
    return null;
  }
  return value;
}

/**
 * Adds to `found` the account values that `value` shows long enough to mask by value: in fields named like an account
 * field, and in such fields written as JSON inside its strings, at any level of escaping.
 */
export function findAccountValues(value: unknown, found: Set<string>): void {
  const remember = (plain: string | null) => {
    if (plain !== null && plain.length >= KNOWN_MIN) found.add(plain);
  };
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      for (const m of v.matchAll(ACCOUNT_JSON_FIELD)) {
        if (m[4] === undefined) remember(decodeField(m[3] ?? "", m[2]?.length ?? 0));
        // As written, and as the number reads elsewhere: 1.23456789e8 is the id 123456789.
        else for (const n of [m[4], Number.isSafeInteger(Number(m[4])) ? String(Number(m[4])) : null]) remember(n);
      }
    } else if (v instanceof Error) walk([v.message, v.stack]);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) {
      for (const [key, field] of Object.entries(v)) {
        if (ACCOUNT_FIELD.test(key) && (typeof field === "string" || typeof field === "number"))
          remember(String(field));
        else walk(field);
      }
    }
  };
  walk(value);
}

/**
 * Each learned account value as it is, and as it reads inside a JSON string at each of JSON_LEVELS, where a quote or a
 * backslash in it is escaped: a workspace named Studio "Uno" is Studio \"Uno\" in a string a CLI printed, and one
 * level further down in the file that line is saved to. Values without such characters read the same at every level.
 */
function withEscaped(values: Iterable<string>): string[] {
  const forms = new Set<string>();
  for (const value of values) {
    let form = value;
    for (let level = 0; level <= JSON_LEVELS; level++) {
      forms.add(form);
      form = JSON.stringify(form).slice(1, -1);
    }
  }
  return [...forms];
}

/**
 * Text with credentials and the signed-in account masked: the secrets given, and what cli-funnel's redact finds (keys
 * shaped like sk-…, Bearer values, credentials and query strings in URLs), plus credential-named variables and headers,
 * account fields, email addresses, the user's home folder, which names them, written as ~, and the user's name, found
 * by `name` from namePattern.
 */
export function redactText(
  text: string,
  secrets: Iterable<string | undefined> = [],
  home: RegExp | null = HOME,
  name: RegExp | null = null,
): string {
  // JSON fields before anything else. A number would lose its place as a JSON value once the values are masked one
  // by one, {"accountId":[redacted]}, and the line would no longer parse. And the patterns for environment values and
  // headers stop at a space or an escaped quote, so run first they would mask a field's start and leave its end.
  const field = (_all: string, start: string, backslashes: string) => `${start}${backslashes}"${MASK}${backslashes}"`;
  const fields = text.replace(ACCOUNT_JSON_FIELD, field).replace(SECRET_JSON_FIELD, field);
  const masked = redact(fields, [...secrets])
    .replace(ENV_SECRET, `$1=${MASK}`)
    .replace(AUTH_HEADER, `$1$2${MASK}`)
    .replace(EMAIL, MASK);
  // The name after the home folder, whose path may hold it.
  const local = home ? masked.replace(home, "~") : masked;
  return name ? local.replace(name, MASK) : local;
}

/**
 * A value with every credential and account detail masked, in its strings and in fields named like one, and the
 * user's name masked where `name` finds it. The account values the whole value shows are collected first, so a string
 * that repeats one is masked even when the field showing it comes later. Those long enough to mask by value stay in `found`, for the lines after it.
 */
export function redactValue(
  value: unknown,
  secrets: Iterable<string | undefined> = [],
  found = new Set<string>(),
  home: RegExp | null = HOME,
  name: RegExp | null = null,
): unknown {
  findAccountValues(value, found);
  const all = [...secrets, ...withEscaped(found)];
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return redactText(v, all, home, name);
    // An account id can be a number, and a field not named like one can repeat it.
    if (typeof v === "number") return found.has(String(v)) ? MASK : v;
    if (v instanceof Error) return walk({ name: v.name, message: v.message, stack: v.stack });
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v !== "object" || v === null) return v;
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(v)) {
      // A property's name can be an account value too, as in a list keyed by account id.
      const masked = redactText(key, all, home, name);
      if (SECRET_FIELD.test(key)) out[masked] = MASK;
      else if (ACCOUNT_FIELD.test(key) && (typeof field === "string" || typeof field === "number")) out[masked] = MASK;
      else if (NAMED_VALUES.test(key) && typeof field === "object" && field !== null)
        out[masked] = Object.fromEntries(Object.keys(field).map((inner) => [redactText(inner, all, home, name), MASK]));
      else out[masked] = walk(field);
    }
    return out;
  };
  return walk(value);
}

/** Settings the user types in. A change to one is logged, but what it says is not: it's about the user, not the app. */
const FREE_TEXT: (keyof Settings)[] = ["name", "work", "notes"];

/**
 * The settings that differ between two versions, each with its new value. Free text such as the user's name is marked
 * as changed without its value.
 */
export function settingChanges(before: Settings, after: Settings): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof Settings)[]) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    changes[key] = FREE_TEXT.includes(key) ? "(text changed)" : after[key];
  }
  return changes;
}

/** One file of the export: its name in the zip and its content. */
export interface LogFile {
  name: string;
  data: Buffer;
}

/** The app log and the ones it rotated to: app.log, app.1.log. */
const APP_LOG = /^app(\.\d+)?\.log$/;
/** A task's events, and next to them what its CLI printed: t1.jsonl, t1.raw.jsonl. */
const TASK_LOG = /^[\w-]{1,100}(\.raw)?\.jsonl$/;

/** Task ids are UUIDs: anything else could reach outside the logs folder. */
const SAFE_ID = /^[\w-]{1,100}$/;
/** A cap line is short, so the end of a capped file holds it whole. */
const TAIL = 300;

export interface TaskLog {
  /** Adds a line with the time, masked, while debug is on. Never throws: a log that can't be written leaves the run alone. */
  write<L extends { type: string }>(line: L): void;
}

/** What the user gave that every line is masked of, read each time so a new course key or name is covered. */
export interface UserText {
  /** Secrets such as the course key. */
  secrets: (string | undefined)[];
  /** The name the user typed in setup. */
  name?: string;
}

export interface LogLimits {
  /** Past this, a task's log gets one line saying so and nothing more. */
  task: number;
  /** Past this, app.log moves to app.1.log and starts again. */
  app: number;
}

const LIMITS: LogLimits = { task: 20 * 1024 * 1024, app: 5 * 1024 * 1024 };
/** The most log data one export reads: the app logs and about the ten newest task logs at their largest. */
const EXPORT_BUDGET = 200 * 1024 * 1024;

/**
 * The debug logs: one JSONL file per task in `<dir>/tasks`, and the app's own log, `<dir>/app.log`. They're written
 * only while `on()` says debug is on, they stay on this computer, and every line is masked first.
 */
export class DebugLogs {
  readonly appFile: string;
  private queue: Promise<void> = Promise.resolve();
  /** Each file's size, read once from disk, then counted. */
  private sizes = new Map<string, number>();
  private capped = new Set<string>();
  private reported = false;
  /** Account values an account field showed, masked by value in every line after it. */
  private known = new Set<string>();

  constructor(
    private dir: string,
    private on: () => boolean,
    private user: () => UserText = () => ({ secrets: [] }),
    private now: () => string = () => new Date().toISOString(),
    private limits: LogLimits = LIMITS,
    /** The home folder to write as ~, from homePattern. */
    private home: RegExp | null = HOME,
  ) {
    this.appFile = join(dir, "app.log");
  }

  taskFile(taskId: string): string {
    if (!SAFE_ID.test(taskId)) throw new Error("That isn't a task id");
    return join(this.dir, "tasks", `${taskId}.jsonl`);
  }

  /**
   * What the task's CLI printed, line by line, which cli-funnel sends as `raw` events in verbose mode. It has a file and
   * a cap of its own, so a chatty CLI can't stop the events, which the task screen reads, at their cap.
   */
  rawFile(taskId: string): string {
    if (!SAFE_ID.test(taskId)) throw new Error("That isn't a task id");
    return join(this.dir, "tasks", `${taskId}.raw.jsonl`);
  }

  /** A writer for one run of a task. `secrets` are the run's own, such as its tool server token. */
  forTask(taskId: string, secrets: (string | undefined)[] = []): TaskLog {
    // Read once per run rather than per line: reading the course key decrypts it.
    let mask: { all: (string | undefined)[]; name: RegExp | null } | null = null;
    return {
      write: (line) => {
        if (!this.on()) return;
        const at = this.now();
        this.enqueue(async () => {
          const file = line.type === "raw" ? this.rawFile(taskId) : this.taskFile(taskId);
          if (!mask) {
            const user = this.user();
            mask = { all: [...secrets, ...user.secrets], name: namePattern(user.name) };
          }
          const masked = redactValue({ ...line, at }, mask.all, this.known, this.home, mask.name);
          await this.appendCapped(file, `${JSON.stringify(masked)}\n`, at);
        });
      },
    };
  }

  /** A line in app.log, with what went wrong or what happened in `detail`. */
  app(level: "info" | "warn" | "error", message: string, detail?: unknown): void {
    if (!this.on()) return;
    const at = this.now();
    this.enqueue(async () => {
      const { secrets, name: typed } = this.user();
      const name = namePattern(typed);
      // The message is masked with what the detail shows, and the detail with what the message shows.
      findAccountValues(message, this.known);
      const extra =
        detail === undefined ? "" : ` ${JSON.stringify(redactValue(detail, secrets, this.known, this.home, name))}`;
      const text = redactText(message, [...secrets, ...withEscaped(this.known)], this.home, name);
      const line = `${at} [${level}] ${text}${extra}\n`;
      await mkdir(this.dir, { recursive: true });
      const size = await this.sizeOf(this.appFile);
      const bytes = Buffer.byteLength(line);
      if (size > 0 && size + bytes > this.limits.app) {
        await rename(this.appFile, join(this.dir, "app.1.log"));
        this.sizes.set(this.appFile, 0);
      }
      await appendFile(this.appFile, line, { mode: 0o600 });
      this.sizes.set(this.appFile, (this.sizes.get(this.appFile) ?? 0) + bytes);
    });
  }

  /**
   * A line for each setting that changed, and one for a new model pick. Nothing while debug is off. The caller says
   * where it came from, since settings change from the Settings screen, the model picker and the View menu.
   */
  settingsChanged(before: Settings, after: Settings): void {
    const { modelPick, ...changes } = settingChanges(before, after);
    if (modelPick !== undefined) this.app("info", "Model pick changed", modelPick);
    if (Object.keys(changes).length > 0) this.app("info", "Settings changed", changes);
  }

  /**
   * The log files for the export: the app logs, then the task logs newest first, up to `budget` bytes in all, since
   * each is read into memory and zipped there. `leftOut` counts the older task logs past it. Each file is masked again
   * as it is read, since builds before 0.0.37 wrote the signed-in account into the raw logs and earlier builds didn't
   * mask the user's name; the files on disk stay as they are. An account value any file shows is masked in all of them.
   */
  async snapshot(budget = EXPORT_BUDGET): Promise<{ files: LogFile[]; leftOut: number }> {
    await this.flush();
    const list = async (dir: string, pattern: RegExp, prefix: string) => {
      let names: string[];
      try {
        names = await readdir(dir);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw err;
      }
      const found: { name: string; path: string; size: number; at: number }[] = [];
      for (const name of names.filter((n) => pattern.test(n)).sort()) {
        try {
          const info = await stat(join(dir, name));
          found.push({ name: `${prefix}${name}`, path: join(dir, name), size: info.size, at: info.mtimeMs });
        } catch (err) {
          // A task deleted since the listing has no log to export.
          if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        }
      }
      return found;
    };
    const apps = await list(this.dir, APP_LOG, "");
    const tasks = (await list(join(this.dir, "tasks"), TASK_LOG, "tasks/")).sort((a, b) => b.at - a.at);
    const read: { name: string; text: string }[] = [];
    let total = 0;
    let leftOut = 0;
    for (const file of [...apps, ...tasks]) {
      if (total + file.size > budget) {
        leftOut++;
        continue;
      }
      try {
        const data = await readFile(file.path);
        total += data.length;
        read.push({ name: file.name, text: data.toString("utf8") });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      }
    }
    const known = new Set(this.known);
    for (const file of read) findAccountValues(file.text, known);
    const user = this.user();
    const secrets = [...user.secrets, ...withEscaped(known)];
    const typed = namePattern(user.name);
    const files = read.map(({ name, text }) => ({
      name,
      data: Buffer.from(redactText(text, secrets, this.home, typed)),
    }));
    return { files, leftOut };
  }

  /** Makes sure app.log exists, so it can be shown in its folder. */
  async touchApp(): Promise<string> {
    await this.flush();
    await mkdir(this.dir, { recursive: true });
    await appendFile(this.appFile, "", { mode: 0o600 });
    return this.appFile;
  }

  hasTask(taskId: string): boolean {
    return SAFE_ID.test(taskId) && existsSync(this.taskFile(taskId));
  }

  /** The task's log as written, or null when it has none. */
  async taskText(taskId: string): Promise<string | null> {
    await this.flush();
    try {
      return await readFile(this.taskFile(taskId), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  /**
   * The task's log, a line per event, for the task screen. Long tool output is cut, with its length, since the
   * screen shows only the start of it. A line that isn't JSON, such as the end of one cut by a crash, is left out.
   */
  async readTask(taskId: string): Promise<LogLine[] | null> {
    const text = await this.taskText(taskId);
    if (text === null) return null;
    return text.split("\n").flatMap((raw): LogLine[] => {
      if (!raw.trim()) return [];
      let line: LogLine;
      try {
        line = JSON.parse(raw) as LogLine;
      } catch {
        return [];
      }
      if (line.type !== "tool.end") return [line];
      const out = line as { output?: unknown; error?: unknown };
      const cutField = (v: unknown) => (typeof v === "string" ? cutOutput(v) : null);
      const output = cutField(out.output);
      const error = cutField(out.error);
      const cut = output?.cut ?? error?.cut;
      return [
        {
          ...line,
          ...(output ? { output: output.text } : {}),
          ...(error ? { error: error.text } : {}),
          ...(cut ? { cut } : {}),
        },
      ];
    });
  }

  /** Deletes the task's logs, with the task. */
  async removeTask(taskId: string): Promise<void> {
    await this.flush();
    for (const file of [this.taskFile(taskId), this.rawFile(taskId)]) {
      this.sizes.delete(file);
      this.capped.delete(file);
      await rm(file, { force: true });
    }
  }

  /** Resolves once every line asked for so far is written. */
  flush(): Promise<void> {
    return this.queue;
  }

  private enqueue(work: () => Promise<void>): void {
    this.queue = this.queue.then(work).catch((err: unknown) => {
      // Once is enough: a disk that is full or read-only would fail every line.
      if (this.reported) return;
      this.reported = true;
      console.error("Couldn't write the debug log", err);
    });
  }

  private async sizeOf(file: string): Promise<number> {
    const known = this.sizes.get(file);
    if (known !== undefined) return known;
    const size = await stat(file).then(
      (s) => s.size,
      (err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return 0;
        throw err;
      },
    );
    this.sizes.set(file, size);
    return size;
  }

  /** Whether a file from an earlier start of the app already ends with the cap line. */
  private async endsCapped(file: string, size: number): Promise<boolean> {
    if (size === 0) return false;
    const handle = await open(file, "r");
    try {
      const length = Math.min(TAIL, size);
      const { buffer } = await handle.read(Buffer.alloc(length), 0, length, size - length);
      return buffer.toString("utf8").includes('"type":"log.capped"');
    } finally {
      await handle.close();
    }
  }

  private async appendCapped(file: string, line: string, at: string): Promise<void> {
    if (this.capped.has(file)) return;
    const fresh = !this.sizes.has(file);
    const size = await this.sizeOf(file);
    if (fresh && (await this.endsCapped(file, size))) {
      this.capped.add(file);
      return;
    }
    const bytes = Buffer.byteLength(line);
    await mkdir(dirname(file), { recursive: true });
    if (size + bytes > this.limits.task) {
      this.capped.add(file);
      await appendFile(file, `${JSON.stringify({ type: "log.capped", at, bytes: size })}\n`, { mode: 0o600 });
      return;
    }
    await appendFile(file, line, { mode: 0o600 });
    this.sizes.set(file, size + bytes);
  }
}
