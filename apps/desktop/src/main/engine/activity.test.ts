/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { activitiesOf, activityOf, commandActivity, NOTE_MAX, noteText } from "./activity";

describe("activity", () => {
  it("words Claude Code's tools, from what a real run sent", () => {
    expect(activityOf("Read", { file_path: "/w/note.txt" })).toEqual({ kind: "read", target: "note.txt" });
    expect(activityOf("Read", { file_path: "/Users/g/Documents/Tost Work/Skills/voce-del-brand/SKILL.md" })).toEqual({
      kind: "skill",
      target: "voce-del-brand",
    });
    expect(activityOf("Write", { file_path: "/w/riassunto.txt", content: "x" })).toEqual({
      kind: "write",
      target: "riassunto.txt",
    });
    expect(activityOf("Edit", { file_path: "/w/riassunto.txt" })).toEqual({ kind: "edit", target: "riassunto.txt" });
    expect(activityOf("WebSearch", { query: "sito ufficiale comune di Biella" })).toEqual({
      kind: "web",
      target: "sito ufficiale comune di Biella",
    });
    expect(activityOf("WebFetch", { url: "https://www.comune.biella.it/x" })).toEqual({
      kind: "page",
      target: "comune.biella.it",
    });
    expect(activityOf("Bash", { command: "ls -la /w", description: "List files" })).toEqual({ kind: "folder" });
  });

  it("says a command's output, not its file, when Claude Code reads the output it saved", () => {
    const home = "/Users/g/Library/Application Support/Tost Work/agents/claude";
    const saved = `${home}/projects/-Users-g-Documents-Tost-Work/0d8c3332/tool-results/bhdoaxdta.txt`;
    expect(activityOf("Read", { file_path: saved })).toEqual({ kind: "output" });
    expect(activityOf("Bash", { command: `sed -n '1,80p' "${saved}"` })).toEqual({ kind: "output" });
    const windows = "C:\\Users\\g\\AppData\\Roaming\\Tost Work\\agents\\claude\\projects\\x\\s\\tool-results\\b1.txt";
    expect(activityOf("Read", { file_path: windows })).toEqual({ kind: "output" });
    expect(activityOf("Bash", { command: `grep -n 'package.json' "${saved}"` })).toEqual({ kind: "output" });
    expect(activityOf("Bash", { command: `awk 'NR<=80' "${saved}"` })).toEqual({ kind: "output" });
    expect(activityOf("Bash", { command: `cat /w/a.txt > "${saved}" && cat "${saved}"` })).toEqual({ kind: "output" });
    expect(activityOf("Bash", { command: `cat "${saved}" | head -40` })).toEqual({ kind: "output" });
    expect(activityOf("Bash", { command: `grep -E 'error|warning' "${saved}"` })).toEqual({ kind: "output" });
    expect(activityOf("Bash", { command: `cat /w/a.txt > "${saved}" && rm "${saved}"` })).toEqual({
      kind: "read",
      target: "a.txt",
    });
    // Doing something else with it, or reading another file into it, isn't reading it.
    expect(activityOf("Bash", { command: `rm "${saved}"` })).toEqual({ kind: "command" });
    expect(activityOf("Bash", { command: `cat /w/report.txt > "${saved}"` })).toEqual({
      kind: "read",
      target: "report.txt",
    });
    // A user's own folders with the same names are still files.
    expect(activityOf("Read", { file_path: "/w/projects/cliente/s/tool-results/esito.txt" })).toEqual({
      kind: "read",
      target: "esito.txt",
    });
    expect(activityOf("Read", { file_path: "/w/tool-results/esito.txt" })).toEqual({
      kind: "read",
      target: "esito.txt",
    });
  });

  it("words Codex's tools, from what a real run sent", () => {
    expect(
      activityOf("file_change", { changes: [{ path: "/w/riassunto.txt", kind: { type: "add" }, diff: "x" }] }),
    ).toEqual({ kind: "write", target: "riassunto.txt" });
    expect(activityOf("file_change", { changes: [{ path: "/w/riassunto.txt", kind: { type: "update" } }] })).toEqual({
      kind: "edit",
      target: "riassunto.txt",
    });
    // Codex starts a search before it has the words.
    expect(activityOf("web_search", { query: "" })).toEqual({ kind: "web", target: undefined });
    expect(activityOf("command", { command: `/bin/bash -lc "sed -n '1,10p' riassunto.txt"` })).toEqual({
      kind: "read",
      target: "riassunto.txt",
    });
  });

  it("tells a built-in guide from a user's skill with the same folder name", () => {
    const guides = "/Applications/Tost Work.app/Contents/Resources/skills";
    expect(activityOf("Read", { file_path: `${guides}/word/SKILL.md` }, guides)).toEqual({
      kind: "skill",
      target: "@word",
    });
    expect(activityOf("Read", { file_path: "/Users/g/Documents/Tost Work/Skills/word/SKILL.md" }, guides)).toEqual({
      kind: "skill",
      target: "word",
    });
    expect(commandActivity(`/bin/bash -lc "sed -n '1,80p' '${guides}/excel/SKILL.md'"`, guides)).toEqual({
      kind: "skill",
      target: "@excel",
    });
  });

  it("records every skill one command reads, each once", () => {
    const guides = "/Applications/Tost Work.app/Contents/Resources/skills";
    expect(
      activitiesOf(
        "command",
        {
          command: `/bin/bash -lc "cat /Users/g/Skills/minutes/SKILL.md '${guides}/pdf/SKILL.md' /Users/g/Skills/minutes/SKILL.md"`,
        },
        guides,
      ),
    ).toEqual([
      { kind: "skill", target: "minutes" },
      { kind: "skill", target: "@pdf" },
    ]);
    expect(activitiesOf("Bash", { command: "head -40 /w/a/SKILL.md && head -40 /w/b/SKILL.md" })).toEqual([
      { kind: "skill", target: "a" },
      { kind: "skill", target: "b" },
    ]);
    expect(activitiesOf("Read", { file_path: "/w/note.txt" })).toEqual([{ kind: "read", target: "note.txt" }]);
    expect(activitiesOf("TodoWrite", {})).toEqual([]);
  });

  it("records only the skills a command reads, not the ones it checks, lists or writes to", () => {
    expect(
      activitiesOf("Bash", { command: "cat /Users/g/Skills/a/SKILL.md && test -f /Users/g/Skills/b/SKILL.md" }),
    ).toEqual([{ kind: "skill", target: "a" }]);
    expect(
      activitiesOf("command", {
        command: `/bin/bash -lc "if [ -f /w/b/SKILL.md ]; then sed -n '1,80p' /w/a/SKILL.md; fi; ls -l /w/c/SKILL.md"`,
      }),
    ).toEqual([{ kind: "skill", target: "a" }]);
    expect(commandActivity("test -f /w/b/SKILL.md && cat /w/a/SKILL.md")).toEqual({ kind: "skill", target: "a" });
    expect(activitiesOf("Bash", { command: "cat 2>/dev/null /w/a/SKILL.md > /w/b/SKILL.md" })).toEqual([
      { kind: "skill", target: "a" },
    ]);
    expect(activitiesOf("command", { command: "Get-Content -Raw 'C:\\Skills\\minutes\\SKILL.md'" })).toEqual([
      { kind: "skill", target: "minutes" },
    ]);
    // A line is a command of its own, a redirection's target ends at the next operator, and a command run inside
    // another's arguments still reads.
    expect(commandActivity("ls /w\ncat /w/a/SKILL.md")).toEqual({ kind: "skill", target: "a" });
    expect(commandActivity("cat >/dev/null</w/a/SKILL.md")).toEqual({ kind: "skill", target: "a" });
    expect(commandActivity(`printf '%s\\n' "$(cat /w/a/SKILL.md)"`)).toEqual({ kind: "skill", target: "a" });
    expect(commandActivity("printf '%s\\n' /w/a/SKILL.md")).toEqual({ kind: "work", target: "SKILL.md" });
  });

  it("says which skill a command reads, and what a command does to a document", () => {
    expect(commandActivity(`/bin/bash -lc "sed -n '1,200p' /Users/g/Skills/brand-voice/SKILL.md"`)).toEqual({
      kind: "skill",
      target: "brand-voice",
    });
    expect(commandActivity("officecli set Proposta.docx /body/p[1] --text Ciao")).toEqual({
      kind: "edit",
      target: "Proposta.docx",
    });
    expect(commandActivity("officecli view Proposta.docx")).toEqual({ kind: "read", target: "Proposta.docx" });
    // A name with spaces is quoted or escaped in the command, and the whole name counts, not its last word.
    const name = "Preventivo 2026-10-28 Ferrari & Figli.docx";
    expect(commandActivity(`officecli set "/w/clienti/${name}" /body/p[1] --text Ciao`)).toEqual({
      kind: "edit",
      target: name,
    });
    expect(commandActivity(`/bin/bash -lc "officecli view '/w/${name}'"`)).toEqual({ kind: "read", target: name });
    expect(commandActivity("cat Note\\ di\\ Giulia.txt")).toEqual({ kind: "read", target: "Note di Giulia.txt" });
    expect(commandActivity(`python3 -c "open('dati.xlsx')"`)).toEqual({ kind: "work", target: "dati.xlsx" });
    expect(commandActivity("cat O\\'Brien.txt")).toEqual({ kind: "read", target: "O'Brien.txt" });
    expect(commandActivity("cd /w&&cat note.txt>out.md")).toEqual({ kind: "read", target: "note.txt" });
    // The first document named is the one the command works on.
    expect(commandActivity(`officecli view a.docx "B c.docx"`)).toEqual({ kind: "read", target: "a.docx" });
    expect(commandActivity(`officecli view "Offerta dell'Acqua.docx"`)).toEqual({
      kind: "read",
      target: "Offerta dell'Acqua.docx",
    });
    expect(commandActivity("python3 make_table.py prezzi.xlsx")).toEqual({ kind: "work", target: "prezzi.xlsx" });
    expect(commandActivity("pwd && ls")).toEqual({ kind: "folder" });
    expect(commandActivity("npm --version")).toEqual({ kind: "command" });
  });

  it("names the work a subagent was handed, under the tool's old name too", () => {
    expect(activityOf("Agent", { description: "Find sources", prompt: "…", subagent_type: "general-purpose" })).toEqual(
      {
        kind: "helper",
        target: "Find sources",
      },
    );
    expect(activityOf("Task", { prompt: "…" })).toEqual({ kind: "helper", target: undefined });
    // Codex 0.166 names only the subagent's thread, an older Codex its whole prompt: neither fits on the line.
    expect(activityOf("agent:spawnAgent", { agent: "worker", threadId: "t1" })).toEqual({ kind: "helper" });
    expect(activityOf("agent:spawnAgent", { prompt: "Run sleep 15", receiverThreadIds: ["t1"] })).toEqual({
      kind: "helper",
    });
    expect(activityOf("agent:wait", { receiverThreadIds: [] })).toEqual({ kind: "helper-wait" });
  });

  it("leaves out the plan and Tost Work's own tools, which show on their own", () => {
    expect(activityOf("TodoWrite", {})).toBeNull();
    expect(activityOf("update_plan", {})).toBeNull();
    expect(activityOf("mcp__tost_work__ask_user", {})).toBeNull();
    expect(activityOf("mcp__tost_work__make_pdf", {})).toEqual({ kind: "pdf" });
  });
});

describe("noteText", () => {
  it("puts what the agent wrote between steps on one line, and cuts a long one short", () => {
    expect(noteText("  \n ")).toBeUndefined();
    expect(noteText("Il preventivo è quasi pronto:\n\nsistemo la tabella.")).toBe(
      "Il preventivo è quasi pronto: sistemo la tabella.",
    );
    const long = noteText("parola ".repeat(200)) ?? "";
    expect(long.length).toBeLessThanOrEqual(NOTE_MAX);
    expect(long.length).toBeGreaterThan(NOTE_MAX - 10);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("reading the app's guide", () => {
  const articles = "/Applications/Tost Work.app/Contents/Resources/guide";
  const list = "/Users/g/Library/Application Support/Tost Work/guide";
  const folders = [articles, list];
  const targets = (name: string, input: unknown, at = folders) =>
    activitiesOf(name, input, undefined, at).map((line) => (line.kind === "guide" ? (line.target ?? "list") : null));
  const bash = (command: string) => targets("command", { command: `/bin/bash -lc "${command}"` });

  it("names the article Claude Code opens, What's new, and the list of articles", () => {
    expect(targets("Read", { file_path: `${articles}/it/restore.md` })).toEqual(["restore"]);
    expect(targets("Read", { file_path: `${list}/news.md` })).toEqual(["@news"]);
    expect(targets("Read", { file_path: `${list}/guide.md` })).toEqual(["list"]);
    expect(targets("Grep", { pattern: "print", path: articles })).toEqual(["list"]);
  });

  it("names every article a command reads, however it writes the path", () => {
    expect(bash(`cat '${articles}/en/restore.md' '${articles}/en/where.md'`)).toEqual(["restore", "where"]);
    expect(bash(`cat ${list.replace(/[\\ ]/g, "\\$&")}/guide.md`)).toEqual(["list"]);
    expect(bash(`cd '${articles}/en' && sed -n '1,80p' jobs.md`)).toEqual(["jobs"]);
    expect(bash(`cat '${articles}/en/'{jobs,missed}.md`)).toEqual(["jobs", "missed"]);
    expect(bash(`rg -n print '${articles}/en'`)).toEqual(["list"]);
    const windows = ["C:\\Program Files\\Tost Work\\resources\\guide"];
    expect(
      targets(
        "command",
        { command: "Get-Content 'c:\\Program Files\\Tost Work\\resources\\guide\\en\\skill.md'" },
        windows,
      ),
    ).toEqual(["skill"]);
  });

  it("doesn't count an article a command only names", () => {
    expect(bash(`test -f '${articles}/en/jobs.md' && cat '${articles}/en/restore.md'`)).toEqual(["restore"]);
    expect(bash(`test -f '${articles}/en/jobs.md' && cat /w/notes.txt`)).toEqual([null]);
    expect(bash(`cat '${articles}/en/restore.md'; cat /w/jobs.md`)).toEqual(["restore"]);
  });

  it("follows a command into the guide's folder", () => {
    expect(bash(`cd '${articles}/en' && rg -n print`)).toEqual(["list"]);
    expect(bash(`G='${articles}/en'; cat $G/restore.md`)).toEqual(["restore"]);
    expect(targets("command", { command: "cat restore.md", cwd: `${articles}/en` })).toEqual(["restore"]);
  });

  it("keeps the skills a command reads beside the guide", () => {
    const command = `cat '${articles}/en/restore.md' /docs/Skills/voice/SKILL.md`;
    expect(activitiesOf("Bash", { command }, undefined, folders)).toEqual([
      { kind: "guide", target: "restore" },
      { kind: "skill", target: "voice" },
    ]);
  });

  it("leaves the user's own files and the other guides alone", () => {
    expect(targets("Read", { file_path: "/w/guide/en/restore.md" })).toEqual([null]);
    expect(targets("Read", { file_path: `${articles}-old/en/restore.md` })).toEqual([null]);
    expect(bash("cat jobs.md")).toEqual([null]);
    expect(targets("Read", { file_path: `${articles}/en/restore.md` }, [])).toEqual([null]);
    expect(targets("mcp:tost_work/submit_review", { how: `${articles}/en/jobs.md` })).toEqual([]);
  });
});
