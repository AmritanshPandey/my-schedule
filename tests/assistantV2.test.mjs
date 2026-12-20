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

const P = await import("../packages/core/lib/ai/assistantPhases.ts");
const B = await import("../packages/core/lib/ai/assistantBuild.ts");
const I = await import("../packages/core/lib/ai/assistantIntents.ts");
const S = await import("../packages/core/lib/ai/assistantSchemas.ts");
const C = await import("../packages/core/lib/ai/assistantContext.ts");

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
function schedule(tasksByDay = {}, extra = {}) {
  const activities = Object.fromEntries(ALL_DAYS.map((d) => [d, tasksByDay[d] ?? []]));
  return { goals: [], goalConnections: [], plans: [], categories: [{ id: "c-run", title: "Running", icon: "run", color: "amber" }], activities,
    progressTrackers: [], metricEntries: [], milestones: [], rituals: [], ritualCompletions: [], notes: [], events: [], setLogs: [], sessions: [], sessionLogs: [],
    preferences: { dayStartTime: "6:00 AM" }, ...extra };
}
const prefs = { daysPerWeek: 3, partOfDay: "morning" };

test("measure: needs a label, unit and two different numbers", () => {
  assert.deepEqual(P.checkMeasure({ label: "longest run", unit: "KM", start: "8", goal: 21.1 }), { label: "Longest run", unit: "km", start: 8, goal: 21.1 });
  assert.equal(P.checkMeasure({ label: "x", unit: "km", start: 5, goal: 5 }), null);
  assert.equal(P.checkMeasure({ label: "x", unit: "km", start: -1, goal: 5 }), null);
});

test("milestone targets move toward the goal and end on it", () => {
  const ms = [{ title: "a", week: 4 }, { title: "b", week: 8 }, { title: "c", week: 12 }];
  const m = { label: "Longest run", unit: "km", start: 8, goal: 21 };
  assert.deepEqual(P.checkMilestoneTargets(ms, [12, 10, 30], m, 12), [12, 16.7, 21]);
  // Going down (weight): a target above the start is replaced.
  assert.deepEqual(P.checkMilestoneTargets(ms, [90, 78, 75], { label: "Weight", unit: "kg", start: 85, goal: 75 }, 12), [81.7, 78, 75]);
});

test("phases: a missing phase repeats the last; weekly minutes never jump more than 30%", () => {
  const raw = [
    { sessions: [{ title: "Easy run", sessionsPerWeek: 3, minutes: 30 }] },
    { sessions: [{ title: "Easy run", sessionsPerWeek: 3, minutes: 60 }] },
  ];
  const ph = P.checkPhaseSessions(raw, 3, prefs);
  assert.equal(ph.length, 3);
  assert.equal(P.weeklyMinutes(ph[0].sessions), 90);
  assert.ok(P.weeklyMinutes(ph[1].sessions) <= 120, `phase 2 is ${P.weeklyMinutes(ph[1].sessions)} min`);
  assert.deepEqual(ph[2].sessions.map((s) => s.title), ["Easy run"]);
  assert.deepEqual(P.checkPhaseSessions([], 3, prefs), []);
});

test("phase dates run back to back and end on each milestone", () => {
  assert.deepEqual(P.phaseDates([{ title: "a", week: 4 }, { title: "b", week: 12 }], "2026-12-14"), [
    { from: "2026-12-14", until: "2027-01-10" },
    { from: "2027-01-11", until: "2027-03-07" },
  ]);
});

test("applying a phased build: tasks per phase window, milestones link their phase, tracker with targets", () => {
  const ms = [{ title: "Run 12 km", week: 4, target: 12 }, { title: "Run 21 km", week: 8, target: 21 }];
  const phases = P.placePhases(schedule(), [
    { sessions: [{ title: "Easy run", sessionsPerWeek: 3, minutes: 30 }] },
    { sessions: [{ title: "Easy run", sessionsPerWeek: 3, minutes: 35 }, { title: "Long run", sessionsPerWeek: 1, minutes: 60 }] },
  ], ms, prefs, "2026-12-14");
  const next = B.applyAssistantBuild({
    goal: { goalTitle: "Run a half", planTitle: "Half training", summary: "", weeks: 8, categoryId: "c-run", icon: "run" },
    prefs, milestones: ms, tasks: [], phases, measure: { label: "Longest run", unit: "km", start: 8, goal: 21 }, startISO: "2026-12-14",
  })(schedule());
  const all = ALL_DAYS.flatMap((d) => next.activities[d]);
  const ids = [...new Set(all.map((t) => t.id))];
  assert.equal(ids.length, 3);
  const first = all.find((t) => t.activeUntil === "2027-01-10");
  assert.equal(first.activeFrom, "2026-12-14");
  assert.ok(all.some((t) => t.title === "Long run" && t.activeFrom === "2027-01-11" && t.activeUntil === "2027-02-07"));
  const [tracker] = next.progressTrackers;
  assert.equal(tracker.startingValue, 8);
  assert.equal(tracker.goalValue, 21);
  assert.equal(tracker.goalDirection, "increase_good");
  assert.deepEqual(next.milestones[0].trackerTargets, { [tracker.id]: 12 });
  assert.deepEqual(next.milestones[0].linkedActivities, [first.id]);
  assert.equal(next.milestones[1].linkedActivities.length, 2);
});

test("intake: drops questions about days or times, fixes kinds, keeps units clean", () => {
  const qs = S.checkIntake({ questions: [
    { question: "Longest run in the last month", kind: "number", unit: "km" },
    { question: "How many days a week can you train?", kind: "number" },
    { question: "Any injuries?", kind: "choice", choices: ["None"] },
    { question: "Longest run in the last month?", kind: "number", unit: "km" },
  ] });
  assert.deepEqual(qs, [
    { question: "Longest run in the last month?", kind: "number", unit: "km" },
    { question: "Any injuries?", kind: "text" },
  ]);
  assert.equal(S.profileLine(qs[0], "8"), "Longest run in the last month: 8 km");
});

test("intent: unknown kinds become unclear; plan ids must be the user's", () => {
  assert.deepEqual(I.checkIntent({ kind: "adjustPlan", planId: "p1" }, ["p1"]), { kind: "adjustPlan", planId: "p1" });
  assert.deepEqual(I.checkIntent({ kind: "adjustPlan", planId: "nope" }, ["p1"]), { kind: "adjustPlan", planId: undefined });
  assert.deepEqual(I.checkIntent({ kind: "delete everything" }, []), { kind: "unclear" });
});

test("adjust: only the plan's tasks, only real changes; days shrink evenly and times stay free", () => {
  const run = { id: "t1", title: "Easy run", startTime: "07:00 AM", endTime: "07:45 AM", planId: "p1" };
  const gym = { id: "x", title: "Gym", startTime: "06:00 PM", endTime: "07:00 PM", planId: "" };
  const s = schedule({ monday: [run, gym], wednesday: [run], friday: [run], sunday: [run] });
  const tasks = I.planTasks(s, "p1", "2026-12-14");
  assert.deepEqual(tasks.map((t) => [t.taskId, t.days.length, t.minutes, t.part]), [["t1", 4, 45, "morning"]]);
  const changes = I.checkChanges([{ taskId: "t1", sessionsPerWeek: 2, minutes: 45, partOfDay: "evening" }, { taskId: "ghost", minutes: 10 }], tasks);
  assert.deepEqual(changes, [{ taskId: "t1", sessionsPerWeek: 2, partOfDay: "evening" }]);
  assert.deepEqual(I.resizeDays(["monday", "wednesday", "friday", "sunday"], 2), ["monday", "friday"]);
  assert.deepEqual(I.resizeDays(["monday", "friday"], 3), ["monday", "wednesday", "friday"]);
  const [adj] = I.proposeAdjustments(s, tasks, changes, "2026-12-14");
  assert.deepEqual(adj.after.days, ["monday", "friday"]);
  // Monday 6-7 PM is the gym; 5:00-5:45 still fits before it.
  assert.equal(adj.after.startMinutes, 17 * 60);
  const next = I.applyAdjustments([adj])(s);
  assert.equal(next.activities.wednesday.some((t) => t.id === "t1"), false);
  assert.equal(next.activities.monday.find((t) => t.id === "t1").startTime, "05:00 PM");
});

test("catch up: missed sessions move to free time from now on, never on top of each other", () => {
  const now = new Date(2026, 11, 14, 20, 0); // Monday 8 PM
  const missedAt = new Date(2026, 11, 12, 8, 0).toISOString(); // Saturday
  const a = { id: "a", title: "Long run", startTime: "07:00 AM", endTime: "08:00 AM", planId: "", completionHistory: [{ completedAt: missedAt, completionType: "missed" }] };
  const b = { id: "b", title: "Stretch", startTime: "08:00 AM", endTime: "08:30 AM", planId: "", completionHistory: [{ completedAt: missedAt, completionType: "missed" }] };
  const busy = { id: "c", title: "Work", startTime: "07:00 AM", endTime: "09:00 AM", planId: "" };
  const s = schedule({ saturday: [a, b], tuesday: [busy] });
  const moves = I.catchUpMoves(s, now);
  assert.equal(moves.length, 2);
  for (const m of moves) {
    assert.ok(m.toDateISO > "2026-12-14" || m.startMinutes >= 20 * 60 + 15, "not in the past");
    if (m.toDateISO === "2026-12-15") assert.ok(m.startMinutes >= 9 * 60, "not during work");
  }
  const [x, y] = moves;
  assert.ok(x.toDateISO !== y.toDateISO || x.startMinutes + x.minutes <= y.startMinutes || y.startMinutes + y.minutes <= x.startMinutes);
  const next = I.applyCatchUp(moves)(s);
  assert.equal(next.preferences.acknowledgedMisses.length, 2);
});

test("snapshot: free time per part of day and active plans; summary stays short", () => {
  const busy = { id: "c", title: "Work", startTime: "06:00 AM", endTime: "11:00 AM", planId: "p1" };
  const snap = C.buildAssistantSnapshot(schedule({ monday: [busy] }, { plans: [{ id: "p1", title: "Job", items: [], endDate: "2027-12-31" }] }), new Date(2026, 11, 13, 9));
  assert.match(snap.freeTime.morning, /^Mon none, Tue 5h/);
  assert.match(snap.plans, /Plan: Job, \d+ weeks left, 1 session a week/);
  const sum = C.summarizeConvo({ request: "Run a half", profile: ["Longest run: 8 km"], goal: { goalTitle: "Run a half", planTitle: "Half", weeks: 12 }, stage: "milestones" });
  assert.ok(sum.split(/\s+/).length < 120);
});

test("days are shared out: a third session goes to the empty offered day, not a busy one", () => {
  const placed = B.placeTasks(schedule(), [{ title: "Easy run", sessionsPerWeek: 2, minutes: 30 }, { title: "Long run", sessionsPerWeek: 1, minutes: 60 }], prefs, "2026-12-14");
  // Every offered day used once: no day doubled while another sits empty.
  assert.deepEqual(placed.flatMap((t) => t.days).sort(), ["friday", "monday", "wednesday"]);
  assert.equal(placed[0].days.length, 2);
  const five = B.pickDays(["monday", "tuesday", "wednesday", "thursday", "friday"], new Map(), 2);
  assert.deepEqual(five, ["monday", "thursday"]);
});

test("turns that hold all their facts aren't told to look anything up", () => {
  for (const text of [S.FACTS_INSTRUCTIONS, I.INTENT_INSTRUCTIONS]) assert.doesNotMatch(text, /tools|freeTime|currentPlans|trackRecord/);
  assert.match(S.ASSISTANT_INSTRUCTIONS, /freeTime.*currentPlans.*trackRecord/);
  assert.equal(S.routePrompt("ease off", [{ id: "p1", title: "Couch to 5K" }, { id: "p2", title: "Site" }]), "Their plans: p1 = Couch to 5K; p2 = Site\nThey said: ease off");
  assert.equal(S.routePrompt("hello", []), "Their plans: none\nThey said: hello");
});
