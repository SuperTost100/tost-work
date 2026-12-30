import { describe, expect, it } from "vitest";
import { skillText } from "../../../shared/skillChip";
import { createMemoryApi } from "./memoryApi";

describe("the memory API's jobs", () => {
  it("never gives a new job the id of one removed, and tags the task a run starts", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Clients", folder: "/home/giulia/Clients" });
    const draft = {
      projectId: project.id,
      title: "Check",
      brief: "Check.",
      schedule: { repeat: "daily" as const, time: "09:00" },
      missed: "run" as const,
      output: "",
    };
    const first = await api.jobs.create(draft);
    const second = await api.jobs.create(draft);
    await api.jobs.remove(first.id);
    const third = await api.jobs.create(draft);
    expect(new Set([second.id, third.id]).size).toBe(2);
    expect((await api.jobs.list()).map((j) => j.id)).toEqual([second.id, third.id]);

    const seen: string[] = [];
    api.tasks.onChange((task) => task.jobId && seen.push(task.jobId));
    await api.jobs.runNow(second.id);
    expect(seen).toContain(second.id);
  });

  it("doesn't bring back a job removed while its run started", async () => {
    const api = createMemoryApi();
    const project = await api.projects.create({ name: "Clients", folder: "/home/giulia/Clients" });
    const job = await api.jobs.create({
      projectId: project.id,
      title: "Check",
      brief: "Check.",
      schedule: { repeat: "daily", time: "09:00" },
      missed: "run",
      output: "",
    });
    const run = api.jobs.runNow(job.id);
    await api.jobs.remove(job.id);
    await run;
    expect(await api.jobs.list()).toEqual([]);
  });
});

describe("the memory API's skills", () => {
  it("switches off, in another project, a skill whose own project was removed", async () => {
    const api = createMemoryApi();
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
    const terms = await api.skills.create("Alpi terms", { only: [alpi.id] });
    await api.projects.remove(alpi.id);
    expect(await api.skills.setOn(terms.id, ferraris.id, false)).toEqual({ off: [ferraris.id] });
    const rates = await api.skills.create("Ferraris rates", { only: [ferraris.id] });
    const other = await api.projects.create({ name: "Other", folder: "/home/giulia/Other" });
    await expect(api.skills.setOn(rates.id, other.id, false)).rejects.toThrow();
  });

  it("runs a task with a skill whose own project was removed, and not with one kept in another project", async () => {
    const api = createMemoryApi();
    const alpi = await api.projects.create({ name: "Alpi", folder: "/home/giulia/Alpi" });
    const ferraris = await api.projects.create({ name: "Ferraris", folder: "/home/giulia/Ferraris" });
    const terms = await api.skills.create("Alpi terms", { only: [alpi.id] });
    const rates = await api.skills.create("Ferraris rates", { only: [ferraris.id] });
    await api.projects.remove(alpi.id);
    const kept = await api.tasks.start({ projectId: ferraris.id, brief: `Use ${skillText(terms)}` });
    expect([kept.skills, kept.skillsChosen]).toEqual([[terms.id], [terms.id]]);
    const other = await api.projects.create({ name: "Other", folder: "/home/giulia/Other" });
    const refused = await api.tasks.start({ projectId: other.id, brief: `Use ${skillText(rates)}` });
    expect(refused.brief).toBe("Use Ferraris rates");
    expect(refused.skills).toBeUndefined();
  });
});
