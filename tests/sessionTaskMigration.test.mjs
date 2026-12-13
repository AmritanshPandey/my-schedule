import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

function resolveWithTsFallback(url, context, nextResolve) {
  try {
    return nextResolve(url, context);
  } catch {
    try {
      return nextResolve(`${url}.ts`, context);
    } catch {
      return nextResolve(`${url}.tsx`, context);
    }
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      return resolveWithTsFallback(url, context, nextResolve);
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        const url = new URL(specifier, context.parentURL).href;
        try {
          return nextResolve(`${url}.ts`, context);
        } catch {
          return nextResolve(`${url}.tsx`, context);
        }
      }
      throw error;
    }
  },
});

const { normalizeTasks } = await import("@/packages/core/lib/scheduleNormalize.ts");
const { getTaskCheckableItems, getTaskSubtaskSummary } = await import("@/packages/core/lib/taskCompletion.ts");
const { subtaskModeOf } = await import("@/packages/core/lib/subtaskMode.ts");

const base = { id: "t1", title: "Strength", startTime: "07:00 AM", endTime: "08:00 AM", planId: "p1", categoryId: "c1" };
const plan = { id: "p1", items: [{ id: "tmpl", time: "", task: "Template item" }] };

test("an old session becomes a task with the same steps, buffer and fresh-each-time list", () => {
  const steps = [{ id: "s1", time: "", task: "Squats" }, { id: "s2", time: "", task: "Push-ups" }];
  const [t] = normalizeTasks([{ ...base, taskType: "session", subtasks: steps, stepBufferMinutes: 2 }], "p1");
  assert.equal(t.taskType, "task");
  assert.equal(t.subtaskMode, "checklist");
  assert.deepEqual(t.subtasks.map((s) => s.id), ["s1", "s2"]);
  assert.equal(t.stepBufferMinutes, 2);
  assert.equal(subtaskModeOf(t), "checklist");
});

test("the legacy 'routine' spelling converts the same way", () => {
  const [t] = normalizeTasks([{ ...base, taskType: "routine", subtasks: [{ id: "s1", time: "", task: "Stretch" }] }], "p1");
  assert.equal(t.taskType, "task");
  assert.equal(t.subtaskMode, "checklist");
});

test("an old session with no steps never picks up the plan's template items", () => {
  const [t] = normalizeTasks([{ ...base, taskType: "session" }], "p1");
  assert.deepEqual(t.subtasks, []);
  assert.deepEqual(getTaskCheckableItems(t, plan), []);
  assert.equal(getTaskSubtaskSummary(t, plan).hasItems, false);
});

test("a plain task without its own list still uses the plan's template", () => {
  const [t] = normalizeTasks([{ ...base }], "p1");
  assert.deepEqual(getTaskCheckableItems(t, plan).map((i) => i.id), ["tmpl"]);
});

test("a commitment is unchanged", () => {
  const [t] = normalizeTasks([{ ...base, planId: "", taskType: "commitment" }], "p1");
  assert.equal(t.taskType, "commitment");
  assert.equal(t.subtaskMode, undefined);
  assert.equal(t.planId, "");
});
