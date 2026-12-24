import { askedAboutApp, guideRead } from "./guideAi";
import { type EngineEvent, MAX_ACTIVITY, MAX_LINE_IDS, type Task } from "./model";
import { aiOf } from "./modelChoice";
import { applyResearch, endedResearch, heldResearch } from "./research";
import { laterThan, summarisedSince, withContext, withSummary } from "./summaries";

/** Applies one engine event to a task. Pure, so the main process and the tests share it. */
export function applyEvent(given: Task, event: EngineEvent, at: string): Task {
  // The AI wrote something or took a step, so the message that said where the task's files moved to reached it.
  const heard = event.type === "message" || (event.type === "activity" && event.id !== undefined);
  const task: Task =
    heard && given.moved && !given.moved.told ? { ...given, moved: { ...given.moved, told: true } } : given;
  const next: Task = { ...task, updatedAt: at };
  // The task has new work to look at, whatever was reviewed before it.
  if (event.type === "file" || event.type === "kept") delete next.reviewedBefore;
  switch (event.type) {
    case "session":
      return startedOn(next, event.sessionId);
    case "research":
      return task.research ? { ...next, research: applyResearch(task.research, event.change, at) } : task;
    case "plan":
      return { ...next, steps: event.steps };
    case "fewerQuestions":
      return { ...next, fewerQuestions: event.on };
    case "guideTold":
      return { ...next, guideTold: true };
    case "suggestion":
      // One for the whole task, and never while it waits for the user or on a job's run, whatever the engine sends.
      return task.suggestion || task.question || task.approval || task.jobId
        ? task
        : { ...next, suggestion: event.suggestion };
    case "skillTold": {
      const { skillTold: _before, ...rest } = next;
      return event.skill ? { ...rest, skillTold: event.skill } : rest;
    }
    case "projectTold":
      return { ...next, projectTold: event.hash };
    case "context":
      return withContext(next, event);
    case "summary":
      return withSummary(next, event.summary, at);
    case "wordsTold": {
      const { wordsDue: _told, ...rest } = next;
      return rest;
    }
    case "chosen":
      return { ...next, skillsChosen: [...new Set([...(task.skillsChosen ?? []), event.skill])] };
    case "skillOff": {
      // A skill the user chose while the run worked is a new choice, which stays for the next run.
      const { skill, skillRun, ...rest } = next;
      return {
        ...rest,
        ...(skill !== undefined && skill !== event.skill ? { skill } : {}),
        ...(skillRun !== undefined && skillRun !== event.skill ? { skillRun } : {}),
      };
    }
    case "activity": {
      const used = task.skillsUsed ?? [];
      // A skill read is kept on the task for good, so the task can say which skills it followed.
      if (event.kind === "skill" && event.target && !used.includes(event.target))
        return applyEvent({ ...task, skillsUsed: [...used, event.target] }, event, at);
      const log = task.activity ?? [];
      const last = log.at(-1);
      const msg = task.messages.length;
      // The same thing again, such as three edits to one file, stays one line, unless a message or a summary came in
      // between. The line keeps each call's id, so the debug view shows all of them.
      if (
        last?.kind === event.kind &&
        last.target === event.target &&
        last.msg === msg &&
        !summarisedSince(task, last.at)
      ) {
        const ids = last.ids ?? [];
        if (!event.id || ids.includes(event.id) || ids.length >= MAX_LINE_IDS) return task;
        return { ...next, activity: [...log.slice(0, -1), { ...last, ids: [...ids, event.id] }] };
      }
      const line = {
        kind: event.kind,
        ...(event.target ? { target: event.target } : {}),
        at: laterThan(at, task.summaries?.at(-1)?.at),
        msg,
        ...(event.id ? { ids: [event.id] } : {}),
      };
      return { ...next, activity: [...log, line].slice(-MAX_ACTIVITY) };
    }
    case "message": {
      const guide = guideRead(task);
      const message = { from: "agent" as const, text: event.text, at, ...(guide.length ? { guide } : {}) };
      return { ...next, messages: [...task.messages, message] };
    }
    case "text":
    case "command":
      // Live words and the times of commands aren't part of the saved task.
      return task;
    case "file": {
      // A later change to the same path replaces the earlier one, so each file is listed once. A file the task made
      // and then edited still counts as made. A file Tost Work kept a copy of was there before the task, so it stays
      // listed as changed, with its earlier version, whatever the agent reports. A file Tost Work saw the task make
      // stays listed as made, even when the agent reports it as changed.
      const { change } = event;
      const others = task.files.filter((f) => f.path !== change.path);
      if (change.kind !== "delete" && task.kept?.some((k) => k.path === change.path))
        return { ...next, files: [...others, { path: change.path, kind: "update", role: "made" }] };
      // A file that was the user's when it changed is listed as changed, even when an earlier run made it, and as one
      // with no earlier version.
      if (event.unkept)
        return {
          ...next,
          files: [...others, { ...change, kind: change.kind === "delete" ? "delete" : "update" }],
          unkept: [...new Set([...(task.unkept ?? []), change.path])],
        };
      const before = task.files.find((f) => f.path === change.path);
      const made =
        change.kind === "update" &&
        ((before?.kind === "add" && before.role === "made") ||
          (change.role === "made" && task.own?.includes(change.path)));
      return { ...next, files: [...others, made ? { ...change, kind: "add" as const } : change] };
    }
    case "kept": {
      const { path } = event.copy;
      const others = task.files.filter((f) => f.path !== path);
      return {
        ...next,
        kept: [...(task.kept ?? []), event.copy],
        files: [...others, { path, kind: event.kind, role: "made" }],
      };
    }
    case "own": {
      // A file the task made that the agent reported as changed is listed as made from now on.
      const own = new Set(event.paths);
      const kept = new Set(task.kept?.map((k) => k.path));
      const files = task.files.map((f) =>
        f.role === "made" && f.kind === "update" && own.has(f.path) && !kept.has(f.path)
          ? { ...f, kind: "add" as const }
          : f,
      );
      return { ...next, own: event.paths, ownSeen: event.seen, files };
    }
    case "question":
      return { ...next, status: "needs-you", question: event.question };
    case "withdrawn":
      // Only the question or approval it names: a newer one may already be on the task.
      if (task.question?.id === event.id || task.approval?.id === event.id) return resume(task, at);
      return task;
    case "approval":
      return { ...next, status: "needs-you", approval: { ...event.approval, at } };
    case "review":
      return { ...next, review: event.review };
    case "done":
      // A run that ends with a question or approval still open is waiting for the user, not finished.
      if (task.question || task.approval) return { ...next, status: "needs-you" };
      // So is a research whose plan the user hasn't started.
      if (task.research?.phase === "plan" && task.research.plan) return { ...next, status: "needs-you" };
      return {
        ...next,
        ...(task.research ? { research: endedResearch(task.research, at) } : {}),
        status: "done",
        question: null,
        approval: null,
        steps: task.steps.map((s) => ({ ...s, status: "done" })),
        ...(nothingToReview(task) ? { reviewedAt: at } : {}),
      };
    case "failed": {
      // The way to the Update button belongs to the failure that asked for it, not to a later one.
      const { updateCli: _earlier, ...rest } = next;
      return {
        ...rest,
        status: "failed",
        error: event.error,
        question: null,
        approval: null,
        ...(event.sandboxNotReady ? { sandboxNotReady: event.sandboxNotReady } : {}),
        ...(event.signIn ? { signIn: event.signIn } : {}),
        ...(event.updateCli ? { updateCli: event.updateCli } : {}),
        ...(event.contextFull ? { contextFull: event.contextFull } : {}),
        ...(event.hold && task.research ? { research: heldResearch(task.research, event.hold, at) } : {}),
      };
    }
    case "stopped":
      return { ...next, status: "stopped", question: null, approval: null };
  }
}

/**
 * Whether a run leaves nothing to review: it answered a question about Tost Work from the guide (#222), it changed no
 * file, the ones only the folder's copy tells of included, and any work the task did before was reviewed already. Other
 * answers still wait for the user's look.
 */
const nothingToReview = (task: Task): boolean =>
  askedAboutApp(task) && !task.folder?.changed && (!!task.reviewedBefore || !task.files.some((f) => f.role === "made"));

/**
 * A task without its review, as the user's next message leaves it. What had been reviewed stays noted, also through a
 * run that failed or was stopped before it changed anything.
 */
export function unreviewed({ reviewedAt, reviewedBefore, ...task }: Task): Task {
  const cutShort = task.status === "failed" || task.status === "stopped";
  const before = reviewedAt ?? (cutShort ? reviewedBefore : undefined);
  return { ...task, ...(before ? { reviewedBefore: before } : {}) };
}

/**
 * The AI's conversation started. When it took the task over, the conversation gets a line there, unless the task only
 * came back to the AI that answered last, because the one it moved to never started.
 */
function startedOn({ handover, ...task }: Task, sessionId: string): Task {
  const provider = task.provider ?? "codex";
  const auth = task.auth === "key" ? { auth: "key" as const } : {};
  if (!handover || task.sessionId || aiOf(handover) === aiOf(task)) return { ...task, sessionId };
  const takeovers = [...(task.takeovers ?? []), { provider, ...auth, msg: task.messages.length }];
  // How full the other AI's conversation was, and what that one had to be told again, end with it.
  const { context: _full, wordsDue: _due, ...rest } = task;
  if (!rest.research) return { ...rest, sessionId, takeovers };
  // What a research had used at its start was the first AI's plan.
  const { usedAtStart: _other, ...research } = rest.research;
  return { ...rest, sessionId, takeovers, research };
}

/**
 * Clears a question or approval once the user has answered, and puts the task back to running. The time an approval
 * card waited is kept, so it doesn't count as work.
 */
export function resume(task: Task, at: string): Task {
  const since = task.approval?.at;
  const waited = since ? [...(task.waited ?? []), { from: since, to: at }] : task.waited;
  return { ...task, status: "running", question: null, approval: null, ...(waited ? { waited } : {}), updatedAt: at };
}
