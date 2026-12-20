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

/**
 * What a day holds when a plan is paused or completed: from today on its
 * unfinished tasks are held back, its own and its converted routine's, on every
 * screen that lists or counts a day. What was done stays; past days don't move.
 */
const { selectDayTasks, selectCarryIn, expectedTasks } = await import("@/packages/core/lib/dayTasks.ts");
const { selectTodayTasks } = await import("@/packages/core/lib/todayTasks.ts");
const { selectDayShape } = await import("@/packages/core/lib/dayShape.ts");
const { selectWeekStatus } = await import("@/packages/core/lib/overview.ts");
const { computeExecutionTrend } = await import("@/packages/core/lib/executionAnalytics.ts");
const { buildWeeklyHeatmap } = await import("@/packages/core/lib/analytics/weeklyHeatmap.ts");
const { sessionsForDate } = await import("@/packages/core/lib/sessions.ts");
const { pausePlan, completePlan, resumePlan } = await import("@/packages/core/lib/planLifecycle.ts");
const { emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { DAYS } = await import("@/packages/core/lib/scheduleConstants.ts");
const { addDaysToISO } = await import("@/packages/core/lib/dateUtils.ts");

const TODAY = "2026-09-16"; // a Wednesday
const NOON = new Date(`${TODAY}T12:00:00`);
const on = (n) => addDaysToISO(TODAY, n);
const dayOf = (iso) => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const event = (taskId, dateISO, completionType = "task") => ({
  id: `${taskId}-${dateISO}`, taskId, completedAt: new Date(`${dateISO}T12:00:00`).toISOString(), completionType,
});
const task = (id, startTime, endTime, over = {}) => ({ id, title: id, startTime, endTime, planId: "", completionHistory: [], ...over });

/** p1 has a task of its own, one in its routine, an all-day one, a commitment and a late one; "water" is nobody's. */
const TASKS = [
  task("own", "8:00 AM", "9:00 AM", { planId: "p1" }),
  task("routine", "10:00 AM", "11:00 AM", { routineId: "rt_p1" }),
  task("allday", "12:00 AM", "12:00 AM", { planId: "p1", allDay: true }),
  task("class", "1:00 PM", "2:00 PM", { planId: "p1", taskType: "commitment" }),
  task("late", "11:00 PM", "5:00 AM", { routineId: "rt_p1" }),
  task("water", "3:00 PM", "4:00 PM", { routineId: "rt_water" }),
];
const PLANS_OWN = ["own", "routine", "allday", "class", "late"];

function build({ tasks = TASKS, patch = {} } = {}) {
  return {
    ...emptySchedule(),
    plans: [
      { id: "p1", title: "Fitness", category: "fitness", emoji: "barbell", color: "emerald", items: [] },
      { id: "p2", title: "Reading", category: "learning", emoji: "book", color: "sky", items: [] },
    ],
    activities: Object.fromEntries(DAYS.map((d) => [d, tasks.map((t) => ({ ...t, ...(patch[`${d}:${t.id}`] ?? {}) }))])),
  };
}
const list = (s, iso) => selectDayTasks(s, iso, dayOf(iso), TODAY).map((t) => t.id).sort();
const all = TASKS.map((t) => t.id).sort();
const minutes = (hm, iso) => hm.grid[DAYS.indexOf(dayOf(iso))].reduce((a, b) => a + b, 0);

for (const [word, stop] of Object.entries({ paused: pausePlan, completed: completePlan })) {
  test(`a ${word} plan: today and later hold back its tasks, its routine's, all-day ones and commitments`, () => {
    for (const n of [0, 1, 7]) {
      assert.deepEqual(list(build(), on(n)), all);
      assert.deepEqual(list(stop(build(), "p1"), on(n)), ["water"], `${n} days on`);
    }
    assert.deepEqual(list(stop(build({ tasks: TASKS.filter((t) => PLANS_OWN.includes(t.id)) }), "p1"), TODAY), [], "an all-held day is empty");
  });

  test(`a ${word} plan: past days are unchanged`, () => {
    const s = build({ patch: { [`${dayOf(on(-1))}:own`]: { completionHistory: [event("own", on(-1))] } } });
    for (const n of [-1, -2, -7]) {
      assert.deepEqual(selectDayTasks(stop(s, "p1"), on(n), dayOf(on(n)), TODAY), selectDayTasks(s, on(n), dayOf(on(n)), TODAY));
    }
    assert.equal(selectDayTasks(stop(s, "p1"), on(-1), dayOf(on(-1)), TODAY).find((t) => t.id === "own").completed, true);
  });

  test(`a ${word} plan: what was done today stays, and counts as done`, () => {
    const key = dayOf(TODAY);
    const s = stop(build({ patch: {
      [`${key}:own`]: { completed: true, completionHistory: [event("own", TODAY)] },
      [`${key}:routine`]: { completed: true, completionHistory: [event("routine", TODAY)] },
      [`${key}:late`]: { missed: true, completionHistory: [event("late", TODAY, "missed")] },
    } }), "p1");
    assert.deepEqual(list(s, TODAY), ["own", "routine", "water"], "a miss isn't done");
    const today = selectTodayTasks(s, TODAY, key);
    assert.deepEqual([today.done, today.total], [2, 3], "Overview agrees with Today");
    const cell = selectWeekStatus(s, TODAY).days.find((d) => d.isToday);
    assert.deepEqual([cell.done, cell.missed, cell.total], [2, 0, 3]);
    assert.deepEqual(selectDayShape(s, TODAY, key).blocks.map((b) => b.title), ["own", "routine", "water"]);
  });

  test(`a ${word} plan: the week's days count nothing of it from today on`, () => {
    const s = build();
    const totals = (x) => selectWeekStatus(x, TODAY).days.map((d) => d.total);
    const [was, now] = [totals(s), totals(stop(s, "p1"))];
    assert.deepEqual(now.slice(0, 2), was.slice(0, 2), "Monday and Tuesday are past");
    assert.deepEqual(now.slice(2), [1, 1, 1, 1, 1]);
  });

  test(`a ${word} plan: the trend and the heatmap leave it out from today on, as the week status does`, () => {
    const s = build();
    const due = (x) => computeExecutionTrend(x, 2, NOON).weeks.map((w) => w.scheduled);
    const [was, now] = [due(s), due(stop(s, "p1"))];
    assert.equal(was.at(-1) - now.at(-1), 20, "its four tracked tasks, Wednesday to Sunday");
    assert.equal(now.at(-1), selectWeekStatus(stop(s, "p1"), TODAY).tasksTotal);
    assert.deepEqual(now.slice(0, -1), was.slice(0, -1));
    const heat = (x) => buildWeeklyHeatmap(x.activities, TODAY, dayOf(TODAY), x.plans);
    for (let n = 0; n <= 4; n++) assert.equal(minutes(heat(stop(s, "p1")), on(n)), 60, `${n} days on`);
    for (const n of [-1, -2]) assert.equal(minutes(heat(stop(s, "p1")), on(n)), minutes(heat(s), on(n)));
  });
}

test("an overnight tail follows the day it lands on", () => {
  const s = build();
  const held = pausePlan(s, "p1");
  const tails = (x, iso) => selectCarryIn(x, iso, dayOf(iso), TODAY).map((t) => t.id).filter((id) => id === "late");
  assert.deepEqual(tails(s, TODAY), ["late"]);
  assert.deepEqual(tails(held, TODAY), [], "last night's unfinished one isn't drawn on today");
  assert.deepEqual(tails(held, on(1)), []);
  assert.deepEqual(tails(held, on(-1)), ["late"], "past days as they were");
  const slept = pausePlan(build({ patch: { [`${dayOf(on(-1))}:late`]: { completionHistory: [event("late", on(-1))] } } }), "p1");
  assert.deepEqual(tails(slept, TODAY), ["late"], "done last night, so it happened");
});

test("sessions follow the same rule: held from today on, kept when done", () => {
  const session = (id, dateISO, status) => ({ id, planId: "p1", dateISO, status, title: id, startTime: "", tasks: [] });
  const s = { ...build(), sessions: [session("a", TODAY, "planned"), session("b", TODAY, "done"), session("c", on(1), "planned")] };
  const ids = (x, iso) => sessionsForDate(x, iso).map((r) => r.id).sort();
  assert.deepEqual(ids(s, TODAY), ["a", "b"]);
  assert.deepEqual(ids(pausePlan(s, "p1"), TODAY), ["b"]);
  assert.deepEqual(ids(pausePlan(s, "p1"), on(1)), []);
});

test("resuming brings it all back; pausing another plan touches nothing", () => {
  const s = build();
  assert.deepEqual(list(resumePlan(pausePlan(s, "p1"), "p1"), TODAY), all);
  assert.deepEqual(list(pausePlan(s, "p2"), TODAY), all);
});

test("a day's list applies skips, per-date edits and that date's completion", () => {
  const s = build({ patch: {
    [`${dayOf(on(1))}:own`]: { completed: true, exceptions: { [on(1)]: { title: "Long run" } } },
    [`${dayOf(on(1))}:water`]: { exceptions: { [on(1)]: { skipped: true } } },
  } });
  const tomorrow = selectDayTasks(s, on(1), dayOf(on(1)), TODAY);
  assert.equal(tomorrow.some((t) => t.id === "water"), false);
  const own = tomorrow.find((t) => t.id === "own");
  assert.deepEqual([own.title, own.completed], ["Long run", false], "the live flag is today's");
  assert.equal(expectedTasks(s, on(1), dayOf(on(1)), TODAY).length, TASKS.length, "stored tasks, skips not applied");
});

test("a task that has ended isn't expected on any day after its end, past ones included", () => {
  const ended = build({ tasks: [task("gone", "8:00 AM", "9:00 AM", { activeUntil: on(-20) }), task("water", "3:00 PM", "4:00 PM")] });
  const without = build({ tasks: [task("water", "3:00 PM", "4:00 PM")] });
  const ids = (s, n) => expectedTasks(s, on(n), dayOf(on(n)), TODAY).map((t) => t.id);
  for (const n of [-19, -2, -1, 0, 1]) assert.deepEqual(ids(ended, n), ["water"], `${n}`);
  assert.deepEqual(ids(ended, -20), ["gone", "water"], "its last day counts");
  const week = (s) => { const { title: _t, ...rest } = selectWeekStatus(s, TODAY); return rest; };
  assert.deepEqual(week(ended), week(without));
});

test("work done after a task's end stays on its day, and a stopped plan still keeps its past days", () => {
  const yesterday = dayOf(on(-1));
  const s = build({
    tasks: [task("gone", "8:00 AM", "9:00 AM", { activeUntil: on(-20) }), task("own", "8:00 AM", "9:00 AM", { planId: "p1" })],
    patch: { [`${yesterday}:gone`]: { completionHistory: [event("gone", on(-1))] } },
  });
  assert.deepEqual(expectedTasks(pausePlan(s, "p1"), on(-1), yesterday, TODAY).map((t) => t.id), ["gone", "own"]);
});
