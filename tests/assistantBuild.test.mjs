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

const A = await import("../packages/core/lib/ai/assistantBuild.ts");

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
function schedule(tasksByDay = {}) {
  const activities = Object.fromEntries(ALL_DAYS.map((d) => [d, tasksByDay[d] ?? []]));
  return { goals: [], goalConnections: [], plans: [], categories: [{ id: "c-run", title: "Running", icon: "run", color: "amber" }], activities,
    progressTrackers: [], metricEntries: [], milestones: [], rituals: [], ritualCompletions: [], notes: [], events: [], setLogs: [], sessions: [], sessionLogs: [],
    preferences: { dayStartTime: "6:00 AM" } };
}

test("goal draft: titles cleaned, weeks clamped, only the user's categories, a known icon", () => {
  const g = A.checkGoalDraft({ goalTitle: "run a half marathon.", planTitle: "", summary: "Build up to 21 km", weeks: 90, categoryId: "c-other", icon: "rocket" }, { categoryIds: ["c-run"] });
  assert.deepEqual(g, { goalTitle: "Run a half marathon", planTitle: "Run a half marathon", summary: "Build up to 21 km", weeks: 52, icon: "star" });
  assert.equal(A.checkGoalDraft({ goalTitle: "Read more", weeks: 8, categoryId: "c-run", icon: "book" }, { categoryIds: ["c-run"] }).categoryId, "c-run");
  assert.equal(A.checkGoalDraft({ goalTitle: "  " }, { categoryIds: [] }), null);
});

test("milestones: in order, inside the plan, one a week, the last one at the end", () => {
  const ms = A.checkMilestones(
    [{ title: "Run 10 km", week: 6 }, { title: "Run 5 km", week: 3 }, { title: "Run 5 km", week: 4 }, { title: "Long run 15 km", week: 6 }, { title: "Race day", week: 40 }],
    12,
  );
  assert.deepEqual(ms, [{ title: "Run 5 km", week: 3 }, { title: "Run 10 km", week: 6 }, { title: "Long run 15 km", week: 7 }, { title: "Race day", week: 12 }]);
  assert.deepEqual(A.checkMilestones([{ title: "Only one", week: 2 }], 8), []);
});

test("task plans: never more sessions than days offered; minutes rounded and clamped", () => {
  const ts = A.checkTaskPlans([{ title: "easy run", sessionsPerWeek: 5, minutes: 47 }, { title: "Long run", sessionsPerWeek: 1, minutes: 400 }, { title: "Easy run" }], { daysPerWeek: 3, partOfDay: "morning" });
  assert.deepEqual(ts, [{ title: "Easy run", sessionsPerWeek: 3, minutes: 45 }, { title: "Long run", sessionsPerWeek: 1, minutes: 180 }]);
});

test("days spread through the week", () => {
  assert.deepEqual(A.spreadDays(3), ["monday", "wednesday", "friday"]);
  assert.deepEqual(A.spreadDays(2, 1), ["tuesday", "friday"]);
  assert.equal(A.spreadDays(7).length, 7);
});

test("times land in free gaps of the chosen part of the day, and tasks don't overlap each other", () => {
  // Monday 6:00–7:00 is taken; the first morning start free on Mon, Wed and Fri is 7:00.
  const busy = { id: "x", title: "Gym", startTime: "06:00 AM", endTime: "07:00 AM", planId: "" };
  const s = schedule({ monday: [busy] });
  const placed = A.placeTasks(s, [{ title: "Easy run", sessionsPerWeek: 3, minutes: 45 }, { title: "Stretch", sessionsPerWeek: 3, minutes: 30 }], { daysPerWeek: 3, partOfDay: "morning" }, "2026-12-14");
  assert.deepEqual(placed[0].days, ["monday", "wednesday", "friday"]);
  assert.equal(placed[0].startTime, "07:00 AM");
  assert.equal(placed[0].endTime, "07:45 AM");
  // Same days, so the second task goes after the first.
  assert.equal(placed[1].startTime, "07:45 AM");
  assert.equal(A.describeTime(placed[0]), "Mon Wed Fri · 7:00 AM–7:45 AM");
});

test("applying a build creates the goal, the plan, its roadmap and the tasks with steps", () => {
  const build = {
    goal: { goalTitle: "Run a half marathon", planTitle: "Half marathon training", summary: "Build up to 21 km", weeks: 12, categoryId: "c-run", icon: "run" },
    prefs: { daysPerWeek: 3, partOfDay: "morning" },
    milestones: [{ title: "Run 10 km", week: 6 }, { title: "Race day", week: 12 }],
    tasks: [{ title: "Easy run", sessionsPerWeek: 2, minutes: 45, days: ["monday", "thursday"], startTime: "07:00 AM", endTime: "07:45 AM",
      steps: [{ title: "Warm up", minutes: 10 }, { title: "Run easy", minutes: 30 }] }],
    startISO: "2026-12-14",
  };
  const next = A.applyAssistantBuild(build)(schedule());
  assert.equal(next.goals.length, 1);
  assert.equal(next.goals[0].targetDate, "2027-03-08");
  const [plan] = next.plans;
  assert.equal(plan.goalId, next.goals[0].id);
  assert.equal(plan.emoji, "run");
  assert.equal(next.milestones.length, 2);
  assert.equal(next.milestones[0].plannedEndDate, "2027-01-24");
  const mon = next.activities.monday[0];
  assert.equal(mon.title, "Easy run");
  assert.equal(mon.categoryId, "c-run");
  assert.equal(mon.planId, plan.id);
  assert.deepEqual(mon.subtasks.map((x) => [x.task, x.timeMinutes]), [["Warm up", 10], ["Run easy", 30]]);
  assert.equal(next.activities.thursday[0].id, mon.id);
  assert.deepEqual(next.milestones[0].linkedActivities, [mon.id]);
  assert.equal(next.categories.length, 1, "reuses the user's category");
});
