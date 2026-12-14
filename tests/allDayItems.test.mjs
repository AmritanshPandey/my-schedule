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

const { splitAllDay, groupAllDay, formatAmountProgress } = await import("@/lib/allDayItems.ts");

const DATE = "2026-12-15";

function task(overrides = {}) {
  return { id: "t1", title: "Task", startTime: "", endTime: "", planId: "", allDay: true, ...overrides };
}

function logEvent(value, date = DATE, id = `e-${value}-${date}`) {
  return { id, taskId: "t1", completedAt: `${date}T12:00:00`, completionType: "log", value };
}

const noPlans = new Map();
const noCategories = new Map();

test("splitAllDay gives an amount task its logged total and target for the day", () => {
  const water = task({ id: "w", title: "Water", amount: { target: 2000, unit: "ml" }, completionHistory: [logEvent(500), logEvent(250, DATE, "e2"), logEvent(900, "2026-12-14")] });
  const { allDay } = splitAllDay([water], noPlans, noCategories, DATE);
  assert.deepEqual(allDay[0].amount, { logged: 750, target: 2000, unit: "ml" });
});

test("splitAllDay leaves amount unset without a date or without an amount", () => {
  const water = task({ amount: { target: 2000, unit: "ml" } });
  assert.equal(splitAllDay([water], noPlans, noCategories).allDay[0].amount, undefined);
  assert.equal(splitAllDay([task()], noPlans, noCategories, DATE).allDay[0].amount, undefined);
});

test("splitAllDay keeps an amount with no target", () => {
  const pages = task({ amount: { unit: "pages" }, completionHistory: [logEvent(12)] });
  assert.deepEqual(splitAllDay([pages], noPlans, noCategories, DATE).allDay[0].amount, { logged: 12, target: null, unit: "pages" });
});

test("groupAllDay puts routine items first in routine order, loose items last", () => {
  const items = [
    { task: task({ id: "loose" }), category: null, state: "pending" },
    { task: task({ id: "stretch", routineId: "r-morning" }), category: null, state: "pending" },
    { task: task({ id: "water", routineId: "r-health" }), category: null, state: "pending" },
    { task: task({ id: "journal", routineId: "r-morning" }), category: null, state: "pending" },
  ];
  const routines = [
    { id: "r-health", title: "Health", sortOrder: 2 },
    { id: "r-morning", title: "Morning routine", sortOrder: 1 },
  ];
  const groups = groupAllDay(items, routines);
  assert.deepEqual(groups.map((g) => [g.routineId, g.title, g.items.map((i) => i.task.id)]), [
    ["r-morning", "Morning routine", ["stretch", "journal"]],
    ["r-health", "Health", ["water"]],
    [null, null, ["loose"]],
  ]);
});

test("groupAllDay treats an unknown or archived routine id as loose", () => {
  const items = [
    { task: task({ id: "a", routineId: "gone" }), category: null, state: "pending" },
    { task: task({ id: "b", routineId: "r-old" }), category: null, state: "pending" },
  ];
  const groups = groupAllDay(items, [{ id: "r-old", title: "Old", archived: true }]);
  assert.deepEqual(groups.map((g) => [g.routineId, g.items.map((i) => i.task.id)]), [[null, ["a", "b"]]]);
});

test("groupAllDay with no items returns no groups", () => {
  assert.deepEqual(groupAllDay([], []), []);
});

test("formatAmountProgress", () => {
  assert.equal(formatAmountProgress({ logged: 750, target: 2000, unit: "ml" }), "750/2000 ml");
  assert.equal(formatAmountProgress({ logged: 0.5, target: 2, unit: "L" }), "0.5/2 L");
  assert.equal(formatAmountProgress({ logged: 1.25, target: 2, unit: "L" }), "1.3/2 L");
  assert.equal(formatAmountProgress({ logged: 12, target: null, unit: "pages" }), "12 pages");
  assert.equal(formatAmountProgress({ logged: 3, target: 5, unit: "" }), "3/5");
});

test("groupAllDay files a one-task routine named like its task with the loose items", () => {
  const items = [
    { task: task({ id: "w", title: "Hydrate", routineId: "r-water" }), category: null, state: "pending" },
    { task: task({ id: "s", title: "Stretch", routineId: "r-am" }), category: null, state: "pending" },
    { task: task({ id: "j", title: "Journal", routineId: "r-am" }), category: null, state: "pending" },
  ];
  const groups = groupAllDay(items, [
    { id: "r-water", title: "Hydrate", sortOrder: 0 },
    { id: "r-am", title: "Morning routine", sortOrder: 1 },
  ]);
  assert.deepEqual(groups.map((g) => [g.routineId, g.title, g.items.map((i) => i.task.id)]), [
    ["r-am", "Morning routine", ["s", "j"]],
    [null, null, ["w"]],
  ]);
});
