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
 * A plan whose every task repeats with no end becomes a routine (model v3). The
 * plan record stays, so old items still find its name, but it is hidden: no
 * list, count, search or prompt offers it, and what it held is reached through
 * its routine, its goal and Tracking.
 */
const { migrateTargetsToGoals } = await import("@/packages/core/lib/goalTargetMigration.ts");
const { isListedPlan, listedPlans, offeredPlans } = await import("@/packages/core/lib/goalTarget.ts");
const { planForNoteTask, routinesForGoal } = await import("@/packages/core/lib/planTasks.ts");
const { calculateGoalProgress, goalWorkLabel, showsGoalHealth } = await import("@/packages/core/lib/goalProgress.ts");
const { weeklyLoadMinutes } = await import("@/packages/core/lib/goalConnections.ts");
const { plansForGoal } = await import("@/packages/core/lib/goalMutations.ts");
const { pausePlan } = await import("@/packages/core/lib/planLifecycle.ts");
const { resolvePlanTarget } = await import("@/packages/core/lib/ai/targets.ts");
const { cantDo, triage } = await import("@/packages/core/lib/ai/assistantTriage.ts");
const { standaloneRoutines } = await import("@/packages/core/lib/planTasks.ts");
const { buildAssistantSnapshot } = await import("@/packages/core/lib/ai/assistantContext.ts");
const { pickNotice } = await import("@/packages/core/lib/ai/assistantNotice.ts");
const { selectGoalPace, selectTodayRoutines } = await import("@/packages/core/lib/overview.ts");
const { analyzeExecution } = await import("@/packages/core/lib/intelligence/patterns.ts");
const { guessTaskDefaults } = await import("@/packages/core/lib/taskGuess.ts");
const { milestonesByTask } = await import("@/packages/core/lib/milestoneAutoLinks.ts");
const { dueCheckIns } = await import("@/packages/core/lib/trackerCadence.ts");
const { buildTrackerStat, groupTrackerStatsByPlan } = await import("@/packages/core/lib/trackerStats.ts");
const { buildDemoSchedule } = await import("@/packages/core/lib/demoData.ts");
const { buildCoachContext } = await import("@/lib/ai.ts");
const { emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { DAYS } = await import("@/packages/core/lib/scheduleConstants.ts");
const { todayISO, addDaysToISO } = await import("@/packages/core/lib/dateUtils.ts");

const TODAY = todayISO();
const NOON = new Date(`${TODAY}T12:00:00`);
const ago = (n) => addDaysToISO(TODAY, -n);
const dayOf = (iso) => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const OLD = "2026-01-01T00:00:00.000Z";

const missedHistory = (id, day) =>
  Array.from({ length: 14 }, (_, i) => ago(i + 1))
    .filter((d) => dayOf(d) === day)
    .map((d) => ({ id: `${id}-${d}`, taskId: id, completedAt: new Date(`${d}T12:00:00`).toISOString(), completionType: "missed" }));

const daily = (id, over = {}) =>
  Object.fromEntries(DAYS.map((d) => [d, {
    id, title: id, startTime: "6:00 PM", endTime: "7:00 PM", planId: "p1", activeFrom: ago(30), completionHistory: missedHistory(id, d), ...over,
  }]));

/** "Diet" is hidden after the migration; "Reading" has an end date and is left alone. */
function build(over = {}) {
  const tasks = [daily("Cook"), daily("Read", { planId: "p2", activeUntil: addDaysToISO(TODAY, 60), completionHistory: [] })];
  return migrateTargetsToGoals({
    ...emptySchedule(),
    goals: [{ id: "g1", title: "Eat well", status: "active", createdAt: OLD, updatedAt: OLD, schemaVersion: 1 }],
    plans: [
      { id: "p1", title: "Diet", category: "fitness", emoji: "salad", color: "emerald", items: [], goalId: "g1", startDate: ago(30) },
      { id: "p2", title: "Reading", category: "learning", emoji: "book", color: "sky", items: [], endDate: addDaysToISO(TODAY, 60) },
    ],
    activities: Object.fromEntries(DAYS.map((d) => [d, tasks.map((t) => t[d])])),
    progressTrackers: [{ id: "weight", planId: "p1", title: "Weight", unit: "kg", entryMode: "latest", cadence: "weekly" }],
    ...over,
  });
}
const s = build();
const hidden = s.plans.find((p) => p.id === "p1");
const goal = (x) => x.goals.find((g) => g.id === "g1");

test("the fixture's Diet plan is hidden", () => {
  assert.equal(isListedPlan(hidden), false);
  assert.equal(s.plans.length, 2);
});

// ── Lists, pickers and prompts ───────────────────────────────────────────────

test("a list leaves hidden plans out, and is the same array each time", () => {
  assert.deepEqual(listedPlans(s.plans).map((p) => p.id), ["p2"]);
  assert.equal(listedPlans(s.plans), listedPlans(s.plans));
  const plain = [s.plans[1]];
  assert.equal(listedPlans(plain), plain);
});

test("a picker offers a hidden plan only while it is the one chosen", () => {
  assert.deepEqual(offeredPlans(s.plans).map((p) => p.id), ["p2"]);
  assert.deepEqual(offeredPlans(s.plans, "p2").map((p) => p.id), ["p2"]);
  assert.deepEqual(offeredPlans(s.plans, "p1").map((p) => p.id), ["p2", "p1"]);
  assert.deepEqual(offeredPlans(s.plans, "gone").map((p) => p.id), ["p2"]);
});

test("the AI can neither name nor fall back to a hidden plan", () => {
  assert.equal(resolvePlanTarget(s.plans, "Diet").status, "not-found");
  assert.equal(resolvePlanTarget(s.plans).value.id, "p2", "the only listed plan needs no name");
  assert.doesNotMatch(buildAssistantSnapshot(s, NOON).plans, /Plan: Diet/);
  assert.match(buildAssistantSnapshot(s, NOON).plans, /Plan: Reading/);
});

test("the assistant knows a hidden plan as the routine it became", () => {
  const routines = standaloneRoutines(s, TODAY);
  assert.deepEqual(routines.map((r) => r.title), ["Diet"]);
  assert.match(buildAssistantSnapshot(s, NOON).plans, /^Routine: Diet, \d+ sessions a week$/m);
  const sort = (text) => triage(text, { plans: listedPlans(s.plans), routines });
  for (const text of ["cancel my diet", "quit my diet", "please delete Diet", "make Diet lighter", "move my diet to evenings", "I don't want my diet anymore"]) {
    assert.deepEqual(sort(text), { kind: "cant", what: "routine", routineId: routines[0].id }, text);
  }
  assert.match(cantDo("routine", "Diet"), /Diet is a routine/);
  // A listed plan is still the one meant, and a goal that shares a word is still a goal.
  assert.deepEqual(sort("make Reading lighter"), { kind: "intent", intent: "adjustPlan", planId: "p2" });
  assert.equal(sort("lose 5 kg with a better diet by June").kind, "goal");
  const reading = { plans: [], routines: [{ id: "r", title: "Reading" }, { id: "w", title: "Weight training" }] };
  for (const text of ["read more books", "drop 5 kg of weight", "Read 12 books this year"]) assert.equal(triage(text, reading).kind, "goal", text);
});

test("Overview and the stalled-plan insight leave it out", () => {
  assert.deepEqual(selectGoalPace(s, { now: NOON }).rows.map((r) => r.plan.id), ["p2"]);
  const done = { id: "x", taskId: "Read", completedAt: new Date(`${ago(1)}T12:00:00`).toISOString(), completionType: "task" };
  const day = dayOf(ago(1));
  const busy = { ...s, activities: { ...s.activities, [day]: s.activities[day].map((t) => (t.id === "Read" ? { ...t, completionHistory: [done] } : t)) } };
  assert.deepEqual(analyzeExecution(busy, NOON).all.filter((i) => i.id.startsWith("stalled")), []);
});

test("a new task is never guessed or filed into a hidden plan", () => {
  const stray = { ...s, activities: { ...s.activities, monday: [...s.activities.monday, { ...daily("Shop").monday }] } };
  assert.equal(stray.activities.monday.at(-1).planId, "p1");
  assert.equal(guessTaskDefaults(stray, "Shop", TODAY).planId, undefined);
  assert.equal(guessTaskDefaults(s, "Read", TODAY).planId, "p2");

  assert.equal(planForNoteTask(s, []).id, "p2");
  assert.equal(planForNoteTask(s, ["Cook"]).id, "p2");
  assert.equal(planForNoteTask({ ...s, plans: [hidden] }, ["Cook"]), null);
});

test("a note linked to a kept plan's routine task still makes its task in that plan", () => {
  const kept = { ...s, plans: [s.plans[1], { ...hidden, convertedToRoutineId: undefined }] };
  assert.equal(planForNoteTask(kept, ["Cook"]).id, "p1");
  assert.equal(planForNoteTask(kept, ["Cook"], "p2").id, "p2");
});

// ── Goals ────────────────────────────────────────────────────────────────────

test("a goal whose only plan is hidden counts its routine, not a plan, and doesn't read as empty", () => {
  const state = calculateGoalProgress(s, goal(s), NOON);
  assert.equal(state.planCount, 0);
  assert.equal(state.routineCount, 1);
  assert.deepEqual(plansForGoal(s, "g1"), []);
  assert.deepEqual(routinesForGoal(s, "g1", TODAY).map((r) => r.title), ["Diet"]);
  assert.equal(state.health, "off_track", "its routine's work is judged like a plan's");
  assert.equal(state.statusMessage, "0 of 13 done in the last 2 weeks.");
  assert.equal(goalWorkLabel(state), "1 routine");
  assert.equal(showsGoalHealth(state), true);
  // With nothing recorded or due yet there is no verdict, and it must not say Not set up.
  const fresh = { ...s, activities: Object.fromEntries(DAYS.map((d) => [d, s.activities[d].map((t) => ({ ...t, activeFrom: undefined, completionHistory: [] }))])) };
  const unjudged = calculateGoalProgress(fresh, goal(fresh), NOON);
  assert.equal(unjudged.statusMessage, "1 ongoing routine working toward this goal. Link a plan with milestones to measure progress.");
  assert.equal(showsGoalHealth(unjudged), false);
  assert.equal(weeklyLoadMinutes(s, "g1"), 7 * 60);
});

test("a goal with nothing under it still asks for a plan", () => {
  const bare = { ...s, goals: [...s.goals, { ...goal(s), id: "g2" }] };
  const state = calculateGoalProgress(bare, bare.goals.at(-1), NOON);
  assert.deepEqual([state.planCount, state.routineCount], [0, 0]);
  assert.match(state.statusMessage, /^No plans linked yet/);
  assert.equal(goalWorkLabel(state), "0 plans");
  assert.equal(showsGoalHealth(state), true);
});

test("a kept plan's routine isn't counted on top of the plan", () => {
  const kept = { ...s, plans: s.plans.map((p) => (p.id === "p1" ? { ...p, convertedToRoutineId: undefined } : p)) };
  const state = calculateGoalProgress(kept, goal(kept), NOON);
  assert.deepEqual([state.planCount, state.routineCount], [1, 0]);
  assert.equal(goalWorkLabel(state), "1 plan");
});

test("a routine beside a paused plan still counts as work", () => {
  const both = pausePlan({ ...s, plans: s.plans.map((p) => (p.id === "p2" ? { ...p, goalId: "g1" } : p)) }, "p2");
  const state = calculateGoalProgress(both, goal(both), NOON);
  assert.equal(state.statusMessage, "0 of 13 done in the last 2 weeks.");
  assert.equal(goalWorkLabel(state), "1 plan · 1 routine");
});

test("a routine whose tasks have all ended is not ongoing work", () => {
  const ended = { ...s, activities: Object.fromEntries(DAYS.map((d) => [d, s.activities[d].map((t) => (t.routineId ? { ...t, activeUntil: ago(1) } : t))])) };
  assert.equal(calculateGoalProgress(ended, goal(ended), NOON).routineCount, 0);
});

// ── Trackers ─────────────────────────────────────────────────────────────────

test("a hidden plan's tracker is still listed under its name, and still asks for its check-in", () => {
  const tracker = s.progressTrackers[0];
  const groups = groupTrackerStatsByPlan([buildTrackerStat(tracker, s.goals, [], TODAY)], new Map(s.plans.map((p) => [p.id, p])), s.goals);
  assert.deepEqual(groups.map((g) => [g.plan?.title, g.stats.length]), [["Diet", 1]]);
  assert.deepEqual(dueCheckIns(s.progressTrackers, [], TODAY, undefined, s.plans).map((d) => d.tracker.id), ["weight"]);
});

test("the assistant's check-in prompt doesn't send you to a hidden plan's page", () => {
  const quiet = (x) => ({ ...x, activities: Object.fromEntries(DAYS.map((d) => [d, []])) });
  const action = (x) => pickNotice(quiet(x), NOON)?.action;
  assert.deepEqual(action(s), { kind: "checkIn", label: "Log it", planId: "" });
  const listed = { ...s, progressTrackers: s.progressTrackers.map((t) => ({ ...t, planId: "p2" })) };
  assert.deepEqual(action(listed), { kind: "checkIn", label: "Log it", planId: "p2" });
});

// ── What a milestone counts ──────────────────────────────────────────────────

const milestone = (over = {}) => ({
  id: "m1", planId: "p1", title: "Base", startDate: ago(20), plannedDurationDays: 41, plannedEndDate: addDaysToISO(TODAY, 20),
  status: "active", linkedActivities: [], linkedTrackers: [], createdAt: OLD, updatedAt: OLD, sortOrder: 0, ...over,
});

test("a task is marked with the milestone that counts it, linked by hand or not", () => {
  const kept = build({ milestones: [milestone()] });
  const bare = kept.milestones.map((m) => ({ ...m, linkedActivities: ["gone"] }));
  const map = milestonesByTask([...bare, milestone({ id: "m2", startDate: addDaysToISO(TODAY, 21), plannedEndDate: addDaysToISO(TODAY, 40), sortOrder: 1 })], kept.activities, TODAY);
  assert.equal(map.get("Cook").id, "m1");
  assert.equal(map.get("Read"), undefined);
  assert.equal(map.get("gone"), undefined);
});

test("the plan coach is told how many tasks a milestone counts, not how many links it stores", () => {
  const kept = build({ milestones: [milestone()] });
  const plan = kept.plans.find((p) => p.id === "p1");
  const text = buildCoachContext(plan, {
    goals: kept.goals, activities: kept.activities, trackers: kept.progressTrackers,
    milestones: kept.milestones.map((m) => ({ ...m, linkedActivities: [] })),
  });
  assert.match(text, /Base.*1 task linked, 1 tracker linked/);
});

// ── Demo data ────────────────────────────────────────────────────────────────

test("demo data is what the migration would make of it", () => {
  const demo = buildDemoSchedule(NOON);
  assert.ok(demo.modelVersion >= 3);
  assert.equal(migrateTargetsToGoals(demo), demo, "nothing left to migrate");
  assert.ok(demo.goals.length > 0);
  for (const t of demo.progressTrackers) if (t.planId && t.goalValue !== undefined) assert.ok(t.goalId, `${t.title} has no goal`);
  for (const p of demo.plans) {
    const own = DAYS.flatMap((d) => demo.activities[d]).filter((t) => t.planId === p.id && t.taskType !== "commitment" && t.recurrence?.type !== "once");
    assert.ok(p.endDate || own.length === 0, `${p.title} repeats with no end`);
  }
  assert.ok(selectTodayRoutines(demo, TODAY).total > 0);
});
