import { existsSync } from "node:fs";
import { appendFile, mkdir, open, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { redact } from "cli-funnel";
import { cutOutput, type LogLine } from "../shared/debug";
import type { Settings } from "../shared/model";
import { TRIAL_ID_PREFIX } from "../shared/skillAi";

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
 * How many levels of JSON inside JSON a field or an account value is followed through: a field is found that deep,
 * and a value it shows is looked for elsewhere in the form it takes that deep. A log goes three deep (the saved line,
 * what the CLI printed in it, a payload inside that), so five leaves room.
 */
const JSON_LEVELS = 5;

/** A quote as JSON writes it `depth` levels inside JSON strings: 2^depth - 1 backslashes before it. */
const quoteAt = (depth: number) => `${"\\".repeat(2 ** depth - 1)}"`;
/** A pattern for exactly `count` backslashes. */
const backslashes = (count: number) => "\\\\".repeat(count);

/**
 * A field with one of `names` written as JSON inside a line of text, with a string or a number: one pattern for each
 * depth, from 0 for JSON in the line itself up to JSON_LEVELS. When that JSON is stored inside a JSON string, as in a
 * log line whose `data` is what a CLI printed, every character that JSON escapes gets more backslashes. With u = 2^depth,
 * a quote of the field has u - 1 backslashes before it, a quote inside the value 2u - 1, a backslash inside the value
 * is 2u backslashes, and any other escape, such as a line break, is u backslashes and a letter. So the value is read
 * piece by piece at its depth and ends at its own closing quote, whatever it holds. Group 1 is the field up to its
 * value, group 2 a string value as written, group 3 a number, whole: 1.5e8 is one number.
 */
function jsonField(names: string): RegExp[] {
  return Array.from({ length: JSON_LEVELS + 1 }, (_, depth) => {
    const u = 2 ** depth;
    const quote = `${backslashes(u - 1)}"`;
    const piece = `[^"\\\\\\n]|${backslashes(2 * u)}|${backslashes(2 * u - 1)}"|${backslashes(u)}[^"\\\\\\n]`;
    return new RegExp(
      `((?<!\\\\)${quote}(?:${names})${quote}\\s*:\\s*)(?:${quote}((?:${piece})*)${quote}|(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?))`,
      "gi",
    );
  });
}
const ACCOUNT_JSON_FIELD = jsonField(ACCOUNT_NAMES);
/** A credential field written as JSON inside a line of text, such as a CLI's stderr: `"password":"…"`, at each depth. */
const SECRET_JSON_FIELD = jsonField(SECRET_NAMES);

/** Text with the value of each field that `fields` finds masked, at the same depth, so the JSON still parses. */
function maskFields(text: string, fields: RegExp[]): string {
  return fields.reduce(
    (out, field, depth) =>
      out.replace(field, (_all, start: string) => `${start}${quoteAt(depth)}${MASK}${quoteAt(depth)}`),
    text,
  );
}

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

/** The product's name starts with this word. */
const PRODUCT_WORD = "Tost";

/**
 * The pattern that finds the name the user typed in setup, so a log can mask it where their own text or an AI's answer
 * repeats it. It matches the name as a whole word, with the same capitals, and, for a name of several words, the whole
 * phrase and each word of three letters or more on its own. Words are split on anything that isn't a letter, a mark or
 * a digit, so no word holds a quote or a bracket that JSON uses; a word joined by an apostrophe or a hyphen, as in
 * D'Angelo or Anna-Maria, is looked for whole and each part of it too. Where the word Tost is followed by Work, with a
 * space, a dot, a dash or an underscore between them or nothing, it's the product's name and stays: Tost Work,
 * Tost.Work-0.0.38.dmg. Null for a name too short to mask.
 */
export function namePattern(name: string | undefined): RegExp | null {
  const edges = new RegExp(`^[^${WORD_CHAR}]+|[^${WORD_CHAR}]+$`, "gu");
  const whole = (name ?? "").replace(/\s+/g, " ").replace(edges, "");
  const words = whole.split(new RegExp(`[^${WORD_CHAR}'’-]+`, "u")).map((word) => word.replace(edges, ""));
  const pieces = words.flatMap((word) => word.split(/['’-]/));
  const parts = [whole, ...words, ...pieces].filter((part) => (part.match(/\p{L}/gu)?.length ?? 0) >= NAME_MIN);
  if (parts.length === 0) return null;
  // Longest first, so the whole phrase is masked once rather than word by word. Inside JSON a quote or a backslash in
  // the phrase is escaped, so each form it takes there is looked for too.
  const product = `(?![\\s._-]?Work(?![${WORD_CHAR}]))`;
  const forms = withEscaped(parts)
    .sort((a, b) => b.length - a.length)
    .map((form) => literal(form).replace(/ /g, "\\s+") + (form === PRODUCT_WORD ? product : ""));
  const before = `(?:(?<![${WORD_CHAR}])|${AFTER_ESCAPE})`;
  return new RegExp(`${before}(?:${forms.join("|")})(?![${WORD_CHAR}])`, "gu");
}

/**
 * A string value that ACCOUNT_JSON_FIELD found at `depth`, decoded once per level of JSON it sits in. Null when it
 * doesn't decode.
 */
function decodeField(written: string, depth: number): string | null {
  let value = written;
  try {
    for (let i = 0; i <= depth; i++) value = JSON.parse(`"${value}"`) as string;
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
      for (const [depth, field] of ACCOUNT_JSON_FIELD.entries())
        for (const m of v.matchAll(field)) {
          if (m[3] === undefined) remember(decodeField(m[2] ?? "", depth));
          // As written, and as the number reads elsewhere: 1.23456789e8 is the id 123456789.
          else for (const n of [m[3], Number.isSafeInteger(Number(m[3])) ? String(Number(m[3])) : null]) remember(n);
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
  const fields = maskFields(maskFields(text, ACCOUNT_JSON_FIELD), SECRET_JSON_FIELD);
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

/** A string in a record of a JSONL file, with the object that holds it, so it can be changed in place. */
interface Piece {
  line: number;
  holder: Record<string, unknown>;
  key: string;
  text: string;
}

/**
 * A JSONL file's text with what `patterns` find masked where it spans the strings at the same place in consecutive
 * records, each pattern with its mask. An answer is logged a few letters at a time, as text.delta events in the task
 * log and as the CLI's own stream lines in the raw log, so "Hi A" and "da!" in two records make a name that neither
 * shows alone. The first piece of a match gets the mask and the rest of the match is cut from the pieces after it.
 * A match inside one string is left for redactText, so only the lines holding a piece of a longer match are written
 * again. A line that isn't JSON ends every run of pieces.
 */
export function maskAcrossRecords(text: string, patterns: [RegExp, string][]): string {
  const lines = text.split("\n");
  const records = lines.map((line): unknown => {
    try {
      return JSON.parse(line);
    } catch {
      // A line that isn't JSON, such as the end of one cut by a crash, holds no pieces.
      return undefined;
    }
  });
  const changed = new Set<number>();
  // The runs still growing, by where their strings sit in a record.
  const runs = new Map<string, Piece[]>();
  const end = (path: string) => {
    const run = runs.get(path);
    runs.delete(path);
    if (run && run.length > 1) for (const line of maskRun(run, patterns)) changed.add(line);
  };
  records.forEach((record, line) => {
    const strings = new Map<string, Piece>();
    const walk = (value: unknown, path: string) => {
      if (typeof value !== "object" || value === null) return;
      const holder = value as Record<string, unknown>;
      for (const [key, field] of Object.entries(holder)) {
        const at = `${path}\u0000${key}`;
        if (typeof field === "string") strings.set(at, { line, holder, key, text: field });
        else walk(field, at);
      }
    };
    // Under the record's type, so a user's message and the answer after it, which both hold a `text`, aren't joined.
    const type = (record as { type?: unknown } | null | undefined)?.type;
    walk(record, typeof type === "string" ? type : "");
    for (const path of [...runs.keys()]) if (!strings.has(path)) end(path);
    for (const [path, piece] of strings) {
      const run = runs.get(path);
      if (run) run.push(piece);
      else runs.set(path, [piece]);
    }
  });
  for (const path of [...runs.keys()]) end(path);
  if (changed.size === 0) return text;
  return lines.map((line, i) => (changed.has(i) ? JSON.stringify(records[i]) : line)).join("\n");
}

/** Masks the matches that span more than one piece of `run`, and returns the lines it changed. */
function maskRun(run: Piece[], patterns: [RegExp, string][]): number[] {
  const starts: number[] = [];
  let length = 0;
  for (const piece of run) {
    starts.push(length);
    length += piece.text.length;
  }
  const joined = run.map((piece) => piece.text).join("");
  // The pieces that hold text, in order. A long answer has thousands and every one can hold a match, so the piece at
  // an offset is found by halving, not by going through them all.
  const held = run.flatMap((piece, i) => (piece.text.length > 0 ? [i] : []));
  // The piece that holds the character at `offset`.
  const pieceAt = (offset: number) => {
    let low = 0;
    let high = held.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((starts[held[middle] ?? 0] ?? 0) <= offset) low = middle;
      else high = middle - 1;
    }
    return held[low] ?? -1;
  };
  const matches = patterns
    .flatMap(([pattern, mask]) =>
      [...joined.matchAll(pattern)].map((m) => ({ from: m.index, to: m.index + m[0].length, mask })),
    )
    .filter((m) => m.to > m.from)
    .sort((a, b) => a.from - b.from || b.to - a.to);
  const cuts = new Map<number, { from: number; to: number; mask: string }[]>();
  let reached = 0;
  for (const match of matches) {
    // Where two patterns find overlapping text, the one that starts first masks it.
    if (match.from < reached) continue;
    reached = match.to;
    const first = pieceAt(match.from);
    const last = pieceAt(match.to - 1);
    if (first === last) continue;
    for (let i = first; i <= last; i++) {
      const start = starts[i] ?? 0;
      const cut = {
        from: Math.max(match.from - start, 0),
        to: Math.min(match.to - start, run[i]?.text.length ?? 0),
        mask: i === first ? match.mask : "",
      };
      cuts.set(i, [...(cuts.get(i) ?? []), cut]);
    }
  }
  const lines: number[] = [];
  for (const [i, list] of cuts) {
    const piece = run[i];
    if (!piece) continue;
    // From the end, so each cut's offsets still hold.
    let text = piece.text;
    for (const cut of list.sort((a, b) => b.from - a.from))
      text = text.slice(0, cut.from) + cut.mask + text.slice(cut.to);
    piece.holder[piece.key] = text;
    lines.push(piece.line);
  }
  return lines;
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

/** What the user gave that every line is masked of, read again so a new course key or name is covered. */
export interface UserText {
  /** Secrets such as the course key. Reading the course key decrypts it, so a task's run reads them once. */
  secrets: () => (string | undefined)[];
  /** The name the user typed in setup, read for every line, since it can change in Settings while a task runs. */
  name: () => string | undefined;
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
  /** The name last read and its pattern, built again only when the name changes. */
  private named: { name: string | undefined; pattern: RegExp | null } | null = null;

  constructor(
    readonly dir: string,
    private on: () => boolean,
    private user: UserText = { secrets: () => [], name: () => undefined },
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
    // The secrets are read once per run rather than per line, since reading the course key decrypts it.
    let all: (string | undefined)[] | null = null;
    return {
      write: (line) => {
        if (!this.on()) return;
        const at = this.now();
        this.enqueue(async () => {
          const file = line.type === "raw" ? this.rawFile(taskId) : this.taskFile(taskId);
          all ??= [...secrets, ...this.user.secrets()];
          const masked = redactValue({ ...line, at }, all, this.known, this.home, this.nameNow());
          // The type is the app's own word, which the debug view reads the line by, so a name that happens to be a
          // word of it, such as "tool", doesn't change it.
          const kept = { ...(masked as object), type: line.type };
          await this.appendCapped(file, `${JSON.stringify(kept)}\n`, at);
        });
      },
    };
  }

  /** A line in app.log, with what went wrong or what happened in `detail`. */
  app(level: "info" | "warn" | "error", message: string, detail?: unknown): void {
    if (!this.on()) return;
    const at = this.now();
    this.enqueue(async () => {
      const secrets = this.user.secrets();
      const name = this.nameNow();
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
   * In a task log, a name, an address or the home folder that an answer streamed in pieces is masked too.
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
    const secrets = [...this.user.secrets(), ...withEscaped(known)];
    const typed = this.nameNow();
    // What a task log streamed in pieces, for the patterns that look at the text around a match.
    const across: [RegExp, string][] = [[EMAIL, MASK]];
    if (this.home) across.push([this.home, "~"]);
    if (typed) across.push([typed, MASK]);
    const files = read.map(({ name, text }) => {
      const joined = name.endsWith(".jsonl") ? maskAcrossRecords(text, across) : text;
      return { name, data: Buffer.from(redactText(joined, secrets, this.home, typed)) };
    });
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

  /**
   * Deletes the task's logs, with the task. Gives the files it couldn't delete, after trying each, so the window can
   * name them: never the shared tasks folder, which holds other tasks' logs.
   */
  async removeTask(taskId: string): Promise<string[]> {
    await this.flush();
    return this.removePaths([this.taskFile(taskId), this.rawFile(taskId)]);
  }

  /**
   * Deletes the logs of every trial of a skill (#162), which go with their trials, and gives what it couldn't delete.
   * A trial's id starts with TRIAL_ID_PREFIX, and a task's never does.
   */
  async removeTrials(): Promise<string[]> {
    await this.flush();
    const dir = join(this.dir, "tasks");
    const names = await readdir(dir).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") return [];
      throw err;
    });
    return this.removePaths(
      names.filter((n) => n.startsWith(TRIAL_ID_PREFIX) && TASK_LOG.test(n)).map((n) => join(dir, n)),
    );
  }

  /**
   * Deletes every task log and the app log, for a reset of the app, and gives what it couldn't delete. The events log
   * stays: it names no task, file or text of the user's, and a problem report after the reset still needs it.
   */
  async removeAll(): Promise<string[]> {
    await this.flush();
    this.sizes.clear();
    this.capped.clear();
    this.reported = false;
    return this.removePaths([join(this.dir, "tasks"), join(this.dir, "app.log"), join(this.dir, "app.1.log")]);
  }

  /** Removes each path, going on past one that fails, which is logged. Gives the paths it couldn't remove. */
  private async removePaths(paths: string[]): Promise<string[]> {
    const failed: string[] = [];
    for (const path of paths) {
      this.sizes.delete(path);
      this.capped.delete(path);
      try {
        await rm(path, { recursive: true, force: true });
      } catch (err) {
        console.error(`Couldn't delete ${path}`, err);
        failed.push(path);
      }
    }
    return failed;
  }

  /** Resolves once every line asked for so far is written. */
  flush(): Promise<void> {
    return this.queue;
  }

  /** The pattern for the name in the settings now. */
  private nameNow(): RegExp | null {
    const name = this.user.name();
    if (this.named === null || this.named.name !== name) this.named = { name, pattern: namePattern(name) };
    return this.named.pattern;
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
