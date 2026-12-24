/**
 * A task split into multiple time blocks is worked through one phase at a time.
 * These pin the rule every surface now shares: a tap on a whole-task control
 * advances ONE phase, never all of them.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      try { return nextResolve(url, context); } catch { return nextResolve(`${url}.ts`, context); }
    }
    try { return nextResolve(specifier, context); }
    catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        return nextResolve(`${new URL(specifier, context.parentURL).href}.ts`, context);
      }
      throw error;
    }
  },
});

const { phaseProgress, resolveSlotState, toggleSlotComplete, isTaskCompleted, primarySlotIndex, getTaskSubtaskSummary } = await import("@/lib/taskCompletion.ts");

function task(overrides = {}) {
  return {
    id: "t1", title: "Study", planId: "p1",
    startTime: "09:00", endTime: "11:00",
    slots: [{ startTime: "09:00", endTime: "11:00" }, { startTime: "16:00", endTime: "18:00" }],
    ...overrides,
  };
}

test("a single-block task is not multi-phase", () => {
  const t = task({ slots: undefined });
  const p = phaseProgress(t);
  assert.equal(p.isMultiPhase, false);
  assert.equal(p.total, 1);
});

test("nothing done: a tap targets the first phase", () => {
  const p = phaseProgress(task());
  assert.equal(p.done, 0);
  assert.equal(p.nextIndex, 0);
  assert.equal(p.allDone, false);
});

test("first phase done: a tap targets the second, not the whole task", () => {
  const p = phaseProgress(task({ completedSlotIndices: [0] }));
  assert.equal(p.done, 1);
  assert.equal(p.nextIndex, 1);
  assert.equal(p.allDone, false);
});

test("completing the morning block leaves the afternoon block incomplete", () => {
  const t = task({ completedSlotIndices: [0] });
  assert.equal(resolveSlotState(t, 0), "completed");
  assert.equal(resolveSlotState(t, 1), "incomplete");
});

test("out-of-order completion still targets the earliest unfinished phase", () => {
  const p = phaseProgress(task({ completedSlotIndices: [1] }));
  assert.equal(p.done, 1);
  assert.equal(p.nextIndex, 0);
});

test("all phases done: the control stays reversible on the last phase", () => {
  const p = phaseProgress(task({ completedSlotIndices: [0, 1] }));
  assert.equal(p.allDone, true);
  assert.equal(p.nextIndex, 1, "tapping again should undo the most recent phase");
});

test("a stale index from a task edited down to fewer phases doesn't inflate progress", () => {
  // Was 3 phases, edited to 2 — index 2 no longer exists.
  const p = phaseProgress(task({ completedSlotIndices: [0, 2] }));
  assert.equal(p.total, 2);
  assert.equal(p.done, 1, "the vanished phase must not count");
  assert.equal(p.allDone, false, "and must not make the task look finished");
  assert.equal(p.nextIndex, 1);
});

// ── Open steps don't hold a finished split task open ─────────────────────────

const steps = [{ id: "s1", time: "", task: "Outline" }, { id: "s2", time: "", task: "Draft" }];
const tick = (t, slot) => ({ ...t, ...toggleSlotComplete(t, slot, (t.subtasks ?? []).map((x) => x.id)) });

test("ticking the last block finishes the task, open steps or not", () => {
  const start = task({ subtasks: steps, subtaskMode: "checklist", completedSubtaskIds: ["s1"], completionHistory: [{ id: "e", taskId: "t1", completionType: "subtask", subtaskId: "s1", completedAt: new Date().toISOString() }] });
  const first = tick(start, 0);
  assert.equal(first.completed, false);
  const both = tick(first, 1);
  assert.equal(isTaskCompleted(both, 2), true);
  assert.deepEqual(both.completedSubtaskIds, ["s1", "s2"]);
  assert.equal(both.completionHistory.filter((e) => e.completionType === "task").length, 1);
});

test("undoing a block reopens the task and leaves its steps as they were", () => {
  const both = tick(tick(task({ subtasks: steps, subtaskMode: "checklist", completedSubtaskIds: ["s1"], completionHistory: [{ id: "e", taskId: "t1", completionType: "subtask", subtaskId: "s1", completedAt: new Date().toISOString() }] }), 0), 1);
  const undone = tick(both, 1);
  assert.equal(isTaskCompleted(undone, 2), false);
  assert.deepEqual(undone.completedSlotIndices, [0]);
  assert.equal(getTaskSubtaskSummary(undone, null).completedCount, 1);
  assert.equal(undone.completionHistory.some((e) => e.completionType === "task"), false);
});

test("a stale block index can't finish a task early", () => {
  const t = tick(task({ completedSlotIndices: [5] }), 0);
  assert.equal(t.completed, false);
});

test("Done acts on the next block, on the last one to undo, and never un-ticks an open task", () => {
  assert.equal(primarySlotIndex(task({ slots: undefined })), undefined);
  assert.equal(primarySlotIndex(task({ completedSlotIndices: [0] })), 1);
  assert.equal(primarySlotIndex(task({ completedSlotIndices: [0, 1], completed: true })), 1);
  assert.equal(primarySlotIndex(task({ completedSlotIndices: [0, 1], completed: false })), undefined);
});

test("a one-off Steps task finishes with its last block, and its steps keep their own marks", () => {
  const t = task({ subtasks: steps, subtaskMode: "steps", recurrence: { type: "once", dateISO: "2026-12-23" } });
  const both = tick(tick(t, 0), 1);
  assert.equal(both.completed, true);
  assert.equal(both.completedSubtaskIds, undefined);
});
