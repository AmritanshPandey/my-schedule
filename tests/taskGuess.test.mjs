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

const { normalizeTitle, findMatchingBlock, guessTaskDefaults } = await import("@/packages/core/lib/taskGuess.ts");
const { migrate } = await import("@/packages/core/lib/scheduleMigrate.ts");

const TODAY = "2026-11-28";
const days = () => ({ monday: [], tuesday: [], wednesday: [], thursday: [], friday: [], saturday: [], sunday: [] });
const t = (over) => ({ id: "gym", title: "Gym", planId: "p2", categoryId: "c-str", startTime: "06:00 AM", endTime: "07:00 AM", ...over });
function sched(placements, over = {}) {
  const activities = days();
  for (const [day, task] of placements) activities[day].push(task);
  return {
    plans: [{ id: "p1", title: "Marathon", emoji: "run" }, { id: "p2", title: "Strength", emoji: "barbell" }],
    categories: [{ id: "c-run", title: "Cardio", icon: "run", color: "orange" }, { id: "c-str", title: "Strength", icon: "barbell", color: "rose" }],
    activities,
    preferences: {},
    ...over,
  };
}

test("titles compare trimmed, spaced and case-folded", () => {
  assert.equal(normalizeTitle("  Morning   GYM "), "morning gym");
});

test("a weekly block matches its title and reports its days and times", () => {
  const s = sched([["monday", t()], ["wednesday", t({ startTime: "07:00 AM", endTime: "08:00 AM" })]]);
  const m = findMatchingBlock(s.activities, "  gym ", TODAY);
  assert.equal(m.task.id, "gym");
  assert.deepEqual(m.days, ["monday", "wednesday"]);
  assert.deepEqual(m.perDaySlots.wednesday, [{ startTime: "07:00 AM", endTime: "08:00 AM" }]);
});

test("one-offs, every-other-week, ended, not-yet-started blocks and commitments never match", () => {
  const cases = [
    t({ recurrence: { type: "once", dateISO: "2026-11-30" } }),
    t({ recurrence: { type: "weekly", interval: 2, anchorISO: "2026-11-02" } }),
    t({ activeUntil: "2026-11-01" }),
    t({ activeFrom: "2026-12-10" }),
    t({ taskType: "commitment", planId: "" }),
  ];
  for (const c of cases) assert.equal(findMatchingBlock(sched([["monday", c]]).activities, "Gym", TODAY), null, JSON.stringify(c));
});

test("with two matching blocks, more days wins, then the newer one", () => {
  const a = t({ id: "a1" });
  const b = t({ id: "b1" });
  const more = sched([["monday", a], ["tuesday", b], ["thursday", b]]);
  assert.equal(findMatchingBlock(more.activities, "Gym", TODAY).task.id, "b1");
  const even = sched([["monday", a], ["tuesday", b]]);
  assert.equal(findMatchingBlock(even.activities, "Gym", TODAY).task.id, "b1");
});

test("a matching block lends its plan, category, days, time and list", () => {
  const subtasks = [{ id: "s1", title: "Bench" }];
  const s = sched([["monday", t({ subtasks })], ["friday", t({ subtasks })]]);
  const g = guessTaskDefaults(s, "gym", TODAY);
  assert.equal(g.source, "match");
  assert.equal(g.planId, "p2");
  assert.equal(g.categoryId, "c-str");
  assert.deepEqual(g.days, ["monday", "friday"]);
  assert.deepEqual(g.slots, [{ startTime: "06:00 AM", endTime: "07:00 AM" }]);
  assert.deepEqual(g.subtasks, subtasks);
});

test("a similar title lends only plan and category", () => {
  const g = guessTaskDefaults(sched([["monday", t()]]), "Gym legs", TODAY);
  assert.equal(g.source, "similar");
  assert.equal(g.planId, "p2");
  assert.equal(g.categoryId, "c-str");
  assert.equal(g.days, undefined);
  assert.equal(g.slots, undefined);
});

test("otherwise the plan you last added to, unless it's gone", () => {
  const g = guessTaskDefaults(sched([], { preferences: { lastTaskPlanId: "p2" } }), "Call mum", TODAY);
  assert.equal(g.source, "last-plan");
  assert.equal(g.planId, "p2");
  const gone = guessTaskDefaults(sched([], { preferences: { lastTaskPlanId: "deleted" } }), "Call mum", TODAY);
  assert.equal(gone.source, "default");
  assert.equal(gone.planId, "p1");
});

test("the default plan brings the category that matches its icon", () => {
  const g = guessTaskDefaults(sched([]), "Call mum", TODAY);
  assert.equal(g.source, "default");
  assert.equal(g.planId, "p1");
  assert.equal(g.categoryId, "c-run");
});

test("the last plan added to survives loading; junk doesn't", () => {
  const base = { plans: [], activities: {}, progressTrackers: [], metricEntries: [], categories: [] };
  assert.equal(migrate({ ...base, preferences: { lastTaskPlanId: "p1" } }).preferences.lastTaskPlanId, "p1");
  assert.equal(migrate({ ...base, preferences: { lastTaskPlanId: 5 } }).preferences.lastTaskPlanId, undefined);
});

test("a block with different times on different days lends each day its own time", () => {
  const s = sched([["monday", t()], ["wednesday", t({ startTime: "07:00 AM", endTime: "08:00 AM" })]]);
  const g = guessTaskDefaults(s, "Gym", TODAY);
  assert.deepEqual(g.perDaySlots, {
    monday: [{ startTime: "06:00 AM", endTime: "07:00 AM" }],
    wednesday: [{ startTime: "07:00 AM", endTime: "08:00 AM" }],
  });
  assert.equal(g.uniform, false);
  assert.equal(guessTaskDefaults(sched([["monday", t()], ["friday", t()]]), "Gym", TODAY).uniform, true);
});
