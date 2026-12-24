/** @vitest-environment node */
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, mergeSettings, PASTED_MAX_BYTES, type Project } from "../shared/model";
import { UserError } from "./userError";
import {
  absolutePath,
  answerInput,
  droppedInput,
  movedFolder,
  oneLine,
  paths,
  pickInput,
  placedTask,
  projectPickInput,
  settingsPatch,
  taskInput,
  text,
} from "./validate";

describe("taskInput", () => {
  it("takes a brief, a project or none, and files, the same for starting now or later", () => {
    expect(taskInput({ brief: "  Sum up  ", projectId: "p1", attachments: ["/a.docx"] })).toEqual({
      brief: "Sum up",
      projectId: "p1",
      attachments: ["/a.docx"],
    });
    expect(taskInput({ brief: "Sum up" })).toEqual({ brief: "Sum up", projectId: null, attachments: [] });
  });

  it("takes the skill chosen for the task, one of the user's by folder name", () => {
    expect(taskInput({ brief: "Sum up", skill: "proposals" }).skill).toBe("proposals");
    expect(taskInput({ brief: "Sum up", skill: null })).not.toHaveProperty("skill");
    expect(taskInput({ brief: "Sum up", research: true }).research).toBe(true);
    expect(taskInput({ brief: "Sum up", research: "yes" })).not.toHaveProperty("research");
    for (const skill of ["@word", "../proposals", "a/b", ".hidden", "", 3])
      expect(() => taskInput({ brief: "Sum up", skill })).toThrow();
    // Any name a folder can have, up to 255 characters.
    expect(taskInput({ brief: "Sum up", skill: "p".repeat(255) }).skill).toHaveLength(255);
    expect(() => taskInput({ brief: "Sum up", skill: "p".repeat(256) })).toThrow();
  });

  it("keeps the line breaks and blank lines inside a brief", () => {
    expect(taskInput({ brief: "\nDear Anna,\n\nPlease sum up:\n- the offer\n- the price\n" }).brief).toBe(
      "Dear Anna,\n\nPlease sum up:\n- the offer\n- the price",
    );
  });

  it("takes files without a brief, as a chat app does, but not neither", () => {
    expect(taskInput({ brief: " ", attachments: ["/shot.png"] })).toEqual({
      brief: "",
      projectId: null,
      attachments: ["/shot.png"],
    });
    expect(() => taskInput({ brief: "", attachments: [] })).toThrow(/Write a request/);
  });

  it("refuses an empty brief, odd projects and relative files", () => {
    expect(() => taskInput({ brief: "   " })).toThrow(/Write a request/);
    expect(() => taskInput(null)).toThrow(/brief must be text/);
    expect(() => taskInput({ brief: "x", projectId: 3 })).toThrow(/projectId/);
    expect(() => taskInput({ brief: "x", attachments: ["notes.txt"] })).toThrow(/absolute/);
  });
});

describe("droppedInput", () => {
  it("takes paths and pasted files, with names that can only land in the folder they're written to", () => {
    const bytes = new Uint8Array([1, 2]);
    expect(
      droppedInput([
        { path: "/Users/g/a.docx" },
        { name: "../../etc/passwd", bytes },
        { name: "..", bytes },
        { name: "shot\u0007:1.png", bytes },
      ]),
    ).toEqual([
      { path: "/Users/g/a.docx" },
      { name: ".._.._etc_passwd", bytes },
      { name: "pasted", bytes },
      { name: "shot__1.png", bytes },
    ]);
  });

  it("refuses relative paths, missing bytes, too many files and a paste too big", () => {
    expect(() => droppedInput([{ path: "a.docx" }])).toThrow(/absolute/);
    expect(() => droppedInput([{ name: "a.png", bytes: "AAAA" }])).toThrow(/bytes/);
    expect(() => droppedInput(Array.from({ length: 21 }, () => ({ path: "/a" })))).toThrow(/at most/);
    expect(() => droppedInput([{ name: "a.png", bytes: new Uint8Array(PASTED_MAX_BYTES + 1) }])).toThrow(/too large/i);
    expect(() => droppedInput([{ name: "a.png", size: PASTED_MAX_BYTES + 1 }])).toThrow(/too large/i);
  });
});

describe("pickInput", () => {
  it("reads the AI a new task asked for, and leaves the remembered one when it asked for none", () => {
    expect(pickInput({ brief: "x" })).toBeUndefined();
    expect(pickInput({ brief: "x", pick: null })).toBeUndefined();
    expect(pickInput({ pick: { preset: "thorough" } })).toEqual({ preset: "thorough" });
    expect(pickInput(null)).toBeUndefined();
  });

  it("refuses a pick the app couldn't have made", () => {
    expect(() => pickInput({ pick: { preset: "slow" } })).toThrow(/pick/);
    expect(() => pickInput({ pick: { ai: "claude", model: "x" } })).toThrow(/pick/);
    expect(() => pickInput({ pick: "balanced" })).toThrow(/pick/);
  });
});

describe("projectPickInput", () => {
  it("takes a project's AI, or null to follow the rest of the app", () => {
    expect(projectPickInput(null)).toBeNull();
    expect(projectPickInput({ preset: "fast" })).toEqual({ preset: "fast" });
    expect(projectPickInput({ ai: "key", model: "gpt-6.2-sol", effort: "high" })).toEqual({
      ai: "key",
      model: "gpt-6.2-sol",
      effort: "high",
    });
  });

  it("refuses anything else, missing included", () => {
    for (const bad of [undefined, "fast", { preset: "slow" }, { ai: "gemini", model: "x", effort: "high" }, {}])
      expect(() => projectPickInput(bad)).toThrow(/modelPick/);
  });
});

describe("placedTask", () => {
  const projects: Record<string, Project> = {
    p1: {
      id: "p1",
      name: "Proposals",
      description: "",
      folder: "/home/giulia/Proposals",
      instructions: "",
      createdAt: "",
    },
    p2: { id: "p2", name: "Website", description: "", folder: "/home/giulia/Website", instructions: "", createdAt: "" },
  };
  const place = (input: unknown) =>
    placedTask(
      input,
      (id) => projects[id],
      () => "/tmp/tost-work/quick/new",
    );

  it("works in its project's folder, so moving a saved task to another project moves its folder too", () => {
    expect(place({ brief: "Rewrite About", projectId: "p1" }).workdir).toBe("/home/giulia/Proposals");
    expect(place({ brief: "Rewrite About", projectId: "p2" })).toEqual({
      brief: "Rewrite About",
      projectId: "p2",
      attachments: [],
      workdir: "/home/giulia/Website",
    });
    // Without a project it gets a temporary folder of its own, as a quick edit does.
    expect(place({ brief: "Fix the letter", projectId: null, attachments: ["/a.docx"] }).workdir).toBe(
      "/tmp/tost-work/quick/new",
    );
  });

  it("refuses an empty brief and a project that isn't there", () => {
    expect(() => place({ brief: "  ", projectId: "p1" })).toThrow(/Write a request/);
    expect(() => place({ brief: "Rewrite About", projectId: "gone" })).toThrow(/does not exist/);
  });
});

describe("the board's settings", () => {
  it("keeps the view and the grouping, and refuses anything else", () => {
    expect(settingsPatch({ boardView: "columns", boardGroup: "project" })).toEqual({
      boardView: "columns",
      boardGroup: "project",
    });
    expect(() => settingsPatch({ boardView: "grid" })).toThrow(/boardView/);
    expect(() => settingsPatch({ boardGroup: "date" })).toThrow(/boardGroup/);
  });
});

describe("the skill editor's view", () => {
  it("keeps formatted or Markdown, and refuses anything else", () => {
    expect(settingsPatch({ skillView: "markdown" })).toEqual({ skillView: "markdown" });
    expect(() => settingsPatch({ skillView: "html" })).toThrow(/skillView/);
  });
});

describe("IPC validation", () => {
  it("accepts absolute paths and rejects empty or relative ones", () => {
    expect(absolutePath("/Users/giulia/Proposals", "folder")).toBe("/Users/giulia/Proposals");
    expect(() => absolutePath("", "folder")).toThrow(/absolute/);
    expect(() => absolutePath("Proposals", "folder")).toThrow(/absolute/);
    expect(() => absolutePath(42, "folder")).toThrow(/text/);
  });

  it("checks attachment lists", () => {
    expect(paths(undefined, "attachments")).toEqual([]);
    expect(paths(["/a.docx"], "attachments")).toEqual(["/a.docx"]);
    expect(() => paths("/a.docx", "attachments")).toThrow(/list/);
    expect(() => paths(["notes.docx"], "attachments")).toThrow(/absolute/);
    expect(() =>
      paths(
        Array.from({ length: 21 }, (_, i) => `/f${i}`),
        "attachments",
      ),
    ).toThrow(/at most 20/);
  });

  it("limits text length", () => {
    expect(() => text("x".repeat(11), "name", 10)).toThrow(/too long/);
  });
});

describe("oneLine", () => {
  it("puts a description's lines on one line, so editing it in a field changes nothing by itself", () => {
    expect(oneLine("  Quotes for\n\nthe Alpine   clients \t")).toBe("Quotes for the Alpine clients");
    expect(oneLine("   ")).toBe("");
  });
});

describe("settingsPatch", () => {
  it("takes the OK to Claude running unconfined only as true or false", () => {
    expect(settingsPatch({ unconfinedAcknowledged: true })).toEqual({ unconfinedAcknowledged: true });
    expect(() => settingsPatch({ unconfinedAcknowledged: "yes" })).toThrow(/unconfinedAcknowledged/);
  });

  it("keeps known settings and trims the name", () => {
    expect(settingsPatch({ name: " Giulia ", level: "expert", language: null, setupDone: true })).toEqual({
      name: "Giulia",
      level: "expert",
      language: null,
      setupDone: true,
    });
  });

  it("takes notifications and starting at login, and refuses unknown kinds or levels", () => {
    expect(
      settingsPatch({
        notifications: false,
        openAtLogin: true,
        stayInMenuBar: false,
        sidebarHidden: true,
        fewerQuestions: true,
        notify: { failed: "quiet" },
      }),
    ).toEqual({
      notifications: false,
      openAtLogin: true,
      stayInMenuBar: false,
      sidebarHidden: true,
      fewerQuestions: true,
      notify: { failed: "quiet" },
    });
    expect(() => settingsPatch({ notify: { email: "normal" } })).toThrow(/Unknown notification/);
    expect(() => settingsPatch({ notify: { done: "loud" } })).toThrow(/off, quiet or normal/);
    expect(() => settingsPatch({ openAtLogin: "yes" })).toThrow(/true or false/);
    expect(() => settingsPatch({ sidebarHidden: 1 })).toThrow(/true or false/);
    expect(() => settingsPatch({ fewerQuestions: "on" })).toThrow(/true or false/);
    expect(settingsPatch({ suggestions: false, suggestionsClosed: ["jobs"] })).toEqual({
      suggestions: false,
      suggestionsClosed: ["jobs"],
    });
    expect(() => settingsPatch({ suggestions: 1 })).toThrow(/true or false/);
    expect(() => settingsPatch({ suggestionsClosed: ["board"] })).toThrow(/can be suggested/);
    expect(() => settingsPatch({ suggestionsClosed: "jobs" })).toThrow(/can be suggested/);
  });

  it("takes the limits on earlier versions, only the ones Settings offers", () => {
    expect(settingsPatch({ versionsDays: 365, versionsGb: null })).toEqual({ versionsDays: 365, versionsGb: null });
    expect(settingsPatch({ versionsDays: null, versionsGb: 20 })).toEqual({ versionsDays: null, versionsGb: 20 });
    for (const bad of [0, -1, 45, "90", undefined]) {
      expect(() => settingsPatch({ versionsDays: bad })).toThrow(/versionsDays must be/);
      expect(() => settingsPatch({ versionsGb: bad })).toThrow(/versionsGb must be/);
    }
  });

  it("takes the debug switch, on or off only, and keeps it on through a change of level", () => {
    expect(settingsPatch({ debug: true })).toEqual({ debug: true });
    expect(() => settingsPatch({ debug: "on" })).toThrow(/true or false/);
    const on = mergeSettings({ ...DEFAULT_SETTINGS, level: "expert" }, { debug: true });
    expect(mergeSettings(on, { level: "intermediate" }).debug).toBe(true);
  });

  it("takes the profile's work and notes, trimmed", () => {
    expect(settingsPatch({ work: " Formatrice ", notes: " Documenti brevi. " })).toEqual({
      work: "Formatrice",
      notes: "Documenti brevi.",
    });
    expect(() => settingsPatch({ notes: "x".repeat(4001) })).toThrow();
  });

  it("takes sections, text size and theme, and refuses anything else in them", () => {
    expect(settingsPatch({ sections: { jobs: false, board: true }, textSize: "large", theme: "dark" })).toEqual({
      sections: { jobs: false, board: true },
      textSize: "large",
      theme: "dark",
    });
    expect(() => settingsPatch({ sections: { code: true } })).toThrow(/Unknown section/);
    expect(() => settingsPatch({ sections: { toString: true } })).toThrow(/Unknown section/);
    expect(() => settingsPatch({ sections: { jobs: "on" } })).toThrow(/on or off/);
    expect(() => settingsPatch({ sections: null })).toThrow(/object/);
    expect(() => settingsPatch({ textSize: "huge" })).toThrow(/small, normal or large/);
    expect(() => settingsPatch({ theme: "blue" })).toThrow(/light, dark or system/);
  });

  it("takes the default AI, or null for the first one signed in", () => {
    expect(settingsPatch({ defaultAi: "claude" })).toEqual({ defaultAi: "claude" });
    expect(settingsPatch({ defaultAi: null })).toEqual({ defaultAi: null });
    expect(() => settingsPatch({ defaultAi: "gemini" })).toThrow(/chatgpt, claude, key or null/);
    expect(settingsPatch({ modelPick: { preset: "fast" } })).toEqual({ modelPick: { preset: "fast" } });
    const model = { ai: "claude", model: "claude-opus-5-5", effort: "high" };
    expect(settingsPatch({ modelPick: model })).toEqual({ modelPick: model });
    expect(() => settingsPatch({ modelPick: { preset: "slow" } })).toThrow(/modelPick/);
    expect(() => settingsPatch({ modelPick: { ai: "gemini", model: "x", effort: "low" } })).toThrow(/modelPick/);
    expect(() => settingsPatch({ modelPick: "balanced" })).toThrow(/modelPick/);
  });

  it("refuses unknown keys and wrong values", () => {
    expect(() => settingsPatch({ admin: true })).toThrow(/Unknown setting/);
    expect(() => settingsPatch({ level: "guru" })).toThrow(/four levels/);
    expect(() => settingsPatch({ language: "fr" })).toThrow(/en, it or null/);
    expect(() => settingsPatch({ setupDone: "yes" })).toThrow(/true or false/);
    expect(() => settingsPatch(["name"])).toThrow(/object/);
  });
});

describe("movedFolder", () => {
  const roots: string[] = [];
  afterAll(() => Promise.all(roots.map((r) => rm(r, { recursive: true }))));
  /** A project on "Quotes" in a fresh temporary folder, with that folder renamed to "Quotes 2026" when `renamed`. */
  const place = async (renamed = true) => {
    const root = await mkdtemp(join(tmpdir(), "tw-moved-"));
    roots.push(root);
    const before = join(root, "Quotes");
    const after = join(root, "Quotes 2026");
    await mkdir(before);
    if (renamed) await rename(before, after);
    const project: Project = {
      id: "p1",
      name: "Quotes",
      description: "",
      folder: before,
      instructions: "",
      createdAt: "2026-12-01T09:00:00.000Z",
    };
    return { root, project, after };
  };

  it("takes the folder the user chose when the project's own is gone", async () => {
    const { project, after } = await place();
    expect(await movedFolder(project, after)).toBe(after);
  });

  it("refuses while the project's folder is still there, and says so", async () => {
    const { project, root } = await place(false);
    const other = join(root, "Other");
    await mkdir(other);
    await expect(movedFolder(project, other)).rejects.toThrow(
      `This project's folder is available again: ${project.folder}. Nothing was changed.`,
    );
  });

  /** The refusal for a chosen folder that can't be used, in the user's words in both languages. */
  const refusesChosen = async (project: Project, folder: unknown) => {
    const refusal = await movedFolder(project, folder).then(
      () => null,
      (err: unknown) => err,
    );
    expect(refusal).toBeInstanceOf(UserError);
    const said = refusal as UserError;
    expect(said.say("en")).toBe(`The selected folder could not be found: ${String(folder)}. Choose it again.`);
    expect(said.say("it")).toBe(`Impossibile trovare la cartella selezionata: ${String(folder)}. Sceglila di nuovo.`);
  };

  it("refuses a folder that isn't there", async () => {
    const { project, root } = await place();
    await refusesChosen(project, join(root, "Nowhere"));
  });

  it("refuses a file", async () => {
    const { project, root } = await place();
    const file = join(root, "notes.txt");
    await writeFile(file, "");
    await refusesChosen(project, file);
  });

  it("refuses the gone folder itself", async () => {
    const { project } = await place();
    await refusesChosen(project, project.folder);
  });

  it("refuses what isn't an absolute path", async () => {
    const { project } = await place();
    await refusesChosen(project, "Quotes 2026");
    await refusesChosen(project, "");
    await expect(movedFolder(project, 42)).rejects.toThrow("folder must be text");
    await expect(movedFolder(project, null)).rejects.toThrow("folder must be text");
    await expect(movedFolder(project, `/${"a".repeat(5000)}`)).rejects.toThrow("folder is too long");
  });
});

describe("answerInput", () => {
  it("takes text, or the ticked options and the user's own words", () => {
    expect(answerInput("Us")).toBe("Us");
    expect(answerInput({ picked: ["Hiking", "Museum"], own: "And a dinner" })).toEqual({
      picked: ["Hiking", "Museum"],
      own: "And a dinner",
    });
  });

  it("refuses anything else", () => {
    expect(() => answerInput(3)).toThrow(/text or ticked options/);
    expect(() => answerInput(null)).toThrow(/text or ticked options/);
    expect(() => answerInput({ picked: "Hiking", own: "" })).toThrow(/ticked options/);
    expect(() => answerInput({ picked: [1], own: "" })).toThrow(/option must be text/);
    expect(() => answerInput({ picked: [], own: 5 })).toThrow(/answer must be text/);
    expect(() => answerInput({ picked: Array.from({ length: 9 }, (_, i) => `O${i}`), own: "" })).toThrow();
  });
});
