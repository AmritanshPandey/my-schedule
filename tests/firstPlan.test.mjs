/**
 * A new user's first minute: one question becomes a goal with work in it and
 * one small step they can do today, whatever the hour or the weekday.
 */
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

const { FIRST_PLAN_STARTERS, TIMES_OF_DAY, starterTasks, defaultPlanForNewTask, needsFirstPlan, starterFor, startFirstPlan } = await import("../packages/core/lib/firstPlan.ts");
const { emptySchedule } = await import("../packages/core/lib/scheduleMigrate.ts");
const { validateSchedule } = await import("../packages/core/lib/scheduleSchema.ts");
const { getTaskSubtaskSummary } = await import("../packages/core/lib/taskCompletion.ts");
const { selectNextUp, selectWeekStatus } = await import("../packages/core/lib/overview.ts");
const { selectGoalGroups } = await import("../packages/core/lib/goalGroups.ts");
const { selectTodayTasks } = await import("../packages/core/lib/todayTasks.ts");
const { planEndDateError } = await import("../packages/core/lib/planDates.ts");
const { addDaysToISO, localISODate } = await import("../packages/core/lib/dateUtils.ts");

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const at = (iso, time = "20:30:00") => new Date(`${iso}T${time}`);
const today = (s, now) => selectTodayTasks(s, localISODate(now), DAYS[now.getDay()]).tasks.map((t) => t.title);
const start = (over = {}, now = at("2026-12-26")) =>
  startFirstPlan({ title: "Learn Spanish", firstStep: "Pick an app", starterId: null, now, ...over })(emptySchedule());

test("typing finds the starter that fits, and leaves the rest alone", () => {
  assert.equal(starterFor("Get fit")?.id, "morning-fitness");
  assert.equal(starterFor("more workouts")?.id, "morning-fitness");
  assert.equal(starterFor("learn Spanish")?.id, "study-plan");
  assert.equal(starterFor("Finish my app")?.id, "coding-project");
  assert.equal(starterFor("stress less")?.id, "daily-wellness");
  assert.equal(starterFor("be organised at work")?.id, "work-routine");
  assert.equal(starterFor("Plan the wedding"), null);
  assert.equal(starterFor("  "), null);
  for (const s of FIRST_PLAN_STARTERS) assert.equal(starterFor(s.label)?.id, s.id, s.label);
});

test("every starter gives exactly one thing to do today, on any day at any hour", () => {
  for (const s of FIRST_PLAN_STARTERS) {
    for (const iso of ["2026-12-23", "2026-12-26", "2026-12-27"]) {
      const now = at(iso);
      const out = start({ title: s.label, firstStep: s.firstStep, starterId: s.id }, now);
      assert.deepEqual(today(out, now), [s.firstStep], `${s.id} ${iso}`);
      const next = selectNextUp(out, iso, DAYS[now.getDay()]);
      assert.equal(next.kind, "task");
      assert.equal(next.task.title, s.firstStep);
    }
  }
});

test("the starter's own tasks begin tomorrow, inside the plan's dates and on the plan", () => {
  const now = at("2026-12-23");
  const out = start({ starterId: "morning-fitness" }, now);
  const plan = out.plans[0];
  assert.equal(plan.title, "Learn Spanish");
  assert.equal(planEndDateError(plan.startDate, plan.endDate), null);
  assert.deepEqual(today(out, at("2026-12-24")), []);
  assert.deepEqual(today(out, at("2026-12-25")), ["Short workout"]);
  for (const t of Object.values(out.activities).flat()) assert.equal(t.planId, plan.id);
  const workout = out.activities.monday.find((t) => t.title === "Short workout");
  assert.equal(workout.activeFrom, "2026-12-24");
  assert.equal(workout.activeUntil, plan.endDate);
  assert.ok(out.milestones.length > 0);
});

test("the answer becomes a goal, with its plan inside", () => {
  for (const starterId of [null, ...FIRST_PLAN_STARTERS.map((s) => s.id)]) {
    const out = start({ starterId });
    assert.equal(out.goals.length, 1);
    const [goal] = out.goals;
    // No target date: the user never set one.
    assert.deepEqual([goal.title, goal.status, goal.targetDate], ["Learn Spanish", "active", undefined]);
    assert.equal(out.plans.length, 1);
    assert.equal(out.plans[0].goalId, goal.id);
    const { active, unlinkedPlans } = selectGoalGroups(out, at("2026-12-26"));
    assert.equal(active.length, 1);
    assert.equal(active[0].merged?.id, out.plans[0].id, "goal and plan show as one item");
    assert.equal(unlinkedPlans.length, 0);
  }
});

test("applying the answer twice makes the same goal, not a second name for it", () => {
  // React may run an updater twice; both runs must agree on the ids.
  const add = startFirstPlan({ title: "Learn Spanish", firstStep: "Pick an app", starterId: "study-plan", now: at("2026-12-26") });
  const [a, b] = [add(emptySchedule()), add(emptySchedule())];
  assert.equal(a.goals[0].id, b.goals[0].id);
  assert.equal(b.plans[0].goalId, a.goals[0].id);
});

test("only the tasks left ticked are added", () => {
  const out = start({ starterId: "morning-fitness", taskIndexes: [1] }, at("2026-12-23"));
  assert.deepEqual(today(out, at("2026-12-24")), ["Brisk walk"]);
});

test("a goal with no starter is a plan with the step you wrote, once or daily", () => {
  const now = at("2026-12-26");
  const once = start({}, now);
  assert.deepEqual(today(once, now), ["Pick an app"]);
  assert.deepEqual(today(once, at("2026-12-27")), []);
  const daily = start({ everyDay: true }, now);
  assert.deepEqual(today(daily, now), ["Pick an app"]);
  assert.deepEqual(today(daily, at("2026-12-27")), ["Pick an app"]);
  assert.equal(new Set(Object.values(daily.activities).flat().map((t) => t.id)).size, 1);
  assert.equal(planEndDateError(once.plans[0].startDate, once.plans[0].endDate), null);
  assert.equal(once.plans[0].endDate, addDaysToISO("2026-12-26", 30));
});

test("what it makes can be saved", () => {
  for (const id of [null, ...FIRST_PLAN_STARTERS.map((s) => s.id)]) {
    const result = validateSchedule(start({ starterId: id }));
    assert.ok(result.success, `${id}: ${JSON.stringify(result.error?.issues?.[0])}`);
  }
});

test("the question is only for someone with nothing yet", () => {
  assert.equal(needsFirstPlan(emptySchedule()), true);
  assert.equal(needsFirstPlan(start()), false);
  assert.equal(needsFirstPlan({ ...emptySchedule(), routines: [{ id: "r", title: "Mornings" }] }), false);
  const s = start();
  assert.equal(needsFirstPlan({ ...s, plans: [] }), false);
});

test("the first task joins the only plan, and nothing is assumed after that", () => {
  const s = start();
  assert.equal(defaultPlanForNewTask(s), null);
  const bare = { ...emptySchedule(), plans: s.plans };
  assert.equal(defaultPlanForNewTask(bare), s.plans[0].id);
  assert.equal(defaultPlanForNewTask({ ...bare, plans: [{ ...s.plans[0], status: "paused" }] }), null);
  assert.equal(defaultPlanForNewTask({ ...bare, plans: [...s.plans, { ...s.plans[0], id: "p2" }] }), null);
});

test("today's step has no checklist, and the week counts only what is due in it", () => {
  const now = at("2026-12-23");
  const out = start({ starterId: "morning-fitness" }, now);
  const step = out.activities.wednesday.find((t) => t.title === "Pick an app");
  assert.equal(getTaskSubtaskSummary(step, out.plans[0]).hasItems, false);
  // One step today, then Friday's workout.
  assert.equal(selectWeekStatus(out, "2026-12-23").tasksTotal, 2);
});

test("a first plan asks for one short task a day, at the time picked", () => {
  for (const s of FIRST_PLAN_STARTERS) {
    const out = start({ starterId: s.id }, at("2027-01-03"));
    for (let d = 4; d <= 10; d++) assert.ok(today(out, at(`2027-01-${String(d).padStart(2, "0")}`)).length <= 1, s.id);
    assert.ok(s.tasks[0].minutes <= 45, s.id);
    for (const t of TIMES_OF_DAY) {
      const [first, second] = starterTasks(s, t.id);
      assert.equal(second.startTime, first.endTime);
    }
  }
  const evening = start({ starterId: "morning-fitness", timeOfDay: "evening" }, at("2027-01-03"));
  assert.equal(evening.activities.monday[0].startTime, "07:00 PM");
});
