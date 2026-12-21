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

const { buildCategoryAnalysis, categorySummaries, summaryText, analysisKindFor, weekStartOf, formatMinutes } = await import("../lib/categoryAnalysis.ts");

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
// Wednesday. Weeks run Monday–Sunday, so a 4-week period starts Mon 2026-11-16.
const NOW = new Date("2026-12-09T12:00:00");

function iso(daysAgo) {
  const d = new Date("2026-12-09T12:00:00");
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}
function event(taskId, dateISO, type) {
  return { id: `${taskId}-${dateISO}-${type}`, taskId, completedAt: new Date(`${dateISO}T12:00:00`).toISOString(), completionType: type };
}
function schedule({ categories, tasks, setLogs = [], sessions = [], sessionLogs = [], plans = [] }) {
  const activities = Object.fromEntries(ALL_DAYS.map((d) => [d, []]));
  for (const t of tasks) for (const d of ALL_DAYS) activities[d].push({ startTime: "6:00 AM", endTime: "6:30 AM", ...t });
  return { goals: [], goalConnections: [], plans, categories, activities, progressTrackers: [], metricEntries: [], milestones: [],
    rituals: [], ritualCompletions: [], notes: [], events: [], setLogs, sessions, sessionLogs, preferences: { dayStartTime: "5:00 AM" } };
}
const strength = { id: "c-str", title: "Strength", icon: "barbell", color: "red", fieldKind: "fitness" };
const cardio = { id: "c-run", title: "Running", icon: "run", color: "orange", fieldKind: "fitness" };
const reading = { id: "c-read", title: "Reading", icon: "book", color: "green" };

function log(dateISO, weight, reps = 8) {
  return { id: `push~bench~${dateISO}`, taskId: "push", subtaskId: "bench", dateISO, weightUnit: "kg",
    sets: [{ done: true, weight, reps }, { done: true, weight, reps }, { done: false, weight, reps }] };
}

test("kinds follow the category: weights, cardio, everything else", () => {
  assert.equal(analysisKindFor(strength), "strength");
  assert.equal(analysisKindFor(cardio), "cardio");
  assert.equal(analysisKindFor(reading), "general");
});

test("week buckets start on Monday; minutes read as hours", () => {
  assert.equal(weekStartOf("2026-12-09"), "2026-12-07");
  assert.equal(weekStartOf("2026-12-07"), "2026-12-07");
  assert.equal(weekStartOf("2026-12-13"), "2026-12-07");
  assert.equal(formatMinutes(45), "45m");
  assert.equal(formatMinutes(200), "3h 20m");
});

test("strength: volume per week, workouts, sets and records against all earlier history", () => {
  const s = schedule({
    categories: [strength],
    tasks: [{ id: "push", title: "Push day", categoryId: "c-str", subtasks: [{ id: "bench", task: "Bench press" }] }],
    // 40 days ago is before the period: it sets the bar the first in-period session must beat.
    setLogs: [log(iso(40), 60), log(iso(14), 55), log(iso(7), 62.5), log(iso(1), 62.5)],
  });
  const a = buildCategoryAnalysis({ schedule: s, categoryId: "c-str", now: NOW, weeks: 4 });
  assert.equal(a.kind, "strength");
  assert.equal(a.stats.find((x) => x.label === "Workouts").value, "3");
  assert.equal(a.stats.find((x) => x.label === "Sets").value, "6");
  // 55×8×2 + 62.5×8×2 + 62.5×8×2 = 880 + 1000 + 1000
  assert.equal(a.stats.find((x) => x.label === "Volume").value, "2,880 kg");
  // 62.5 beats 60 once; the second 62.5 only equals it.
  assert.equal(a.stats.find((x) => x.label === "Records").value, "1");
  assert.equal(a.weekly.length, 4);
  assert.equal(a.weekly.reduce((n, w) => n + w.value, 0), 2880);
  const [bench] = a.exercises;
  assert.equal(bench.name, "Bench press");
  assert.deepEqual([bench.start, bench.latest, bench.best, bench.records], [55, 62.5, 62.5, 1]);
  assert.equal(a.empty, false);
});

test("cardio: distance, time and pace from logged runs; falls back to time from rounds", () => {
  const plans = [{ id: "pl", title: "10k", category: "fitness", emoji: "run", color: "orange", items: [] }];
  const run = (id, dateISO) => ({ id, planId: "pl", title: "Easy run", dateISO, tasks: [], status: "done", createdAt: "x", updatedAt: "x" });
  const s = schedule({
    categories: [cardio],
    plans,
    tasks: [{ id: "run", title: "Run", categoryId: "c-run", planId: "pl" }],
    sessions: [run("r1", iso(3)), run("r2", iso(10))],
    sessionLogs: [
      { id: "l1", sessionId: "r1", source: "manual", actual: { distanceM: 5000, durationSec: 1500 }, loggedAt: "2026-12-06T08:00:00Z" },
      { id: "l2", sessionId: "r2", source: "manual", actual: { distanceM: 10000, durationSec: 3300 }, loggedAt: "2026-11-29T08:00:00Z" },
    ],
  });
  const a = buildCategoryAnalysis({ schedule: s, categoryId: "c-run", now: NOW, weeks: 4 });
  const stat = (l) => a.stats.find((x) => x.label === l).value;
  assert.equal(stat("Sessions"), "2");
  assert.equal(stat("Distance"), "15 km");
  assert.equal(stat("Time"), "1h 20m");
  assert.equal(stat("Avg pace"), "5:20/km");
  assert.deepEqual(a.chart, { label: "Distance", unit: "km" });
  assert.equal(a.weekly.reduce((n, w) => n + w.value, 0), 15);

  const rounds = schedule({
    categories: [cardio],
    tasks: [{ id: "hiit", title: "Intervals", categoryId: "c-run", subtasks: [{ id: "r", task: "Rounds" }] }],
    setLogs: [{ id: "hiit~r~x", taskId: "hiit", subtaskId: "r", dateISO: iso(2), sets: [{ done: true, minutes: 4 }, { done: true, minutes: 4 }] }],
  });
  const b = buildCategoryAnalysis({ schedule: rounds, categoryId: "c-run", now: NOW, weeks: 4 });
  assert.deepEqual(b.chart, { label: "Time", unit: "min" });
  assert.equal(b.stats.find((x) => x.label === "Time").value, "8m");
  // No distance logged: the stats say what is known instead of a row of dashes.
  assert.deepEqual(b.stats.map((x) => x.label), ["Sessions", "Time", "Done rate", "Streak"]);
});

test("general: done rate, day streaks and the most reliable weekday", () => {
  // Done every day for the last 5 days, missed the 3 before that.
  const history = [];
  for (let i = 1; i <= 8; i++) history.push(event("read", iso(i), i <= 5 ? "task" : "missed"));
  const s = schedule({ categories: [reading], tasks: [{ id: "read", title: "Read 20 pages", categoryId: "c-read", completionHistory: history }] });
  const a = buildCategoryAnalysis({ schedule: s, categoryId: "c-read", now: NOW, weeks: 4 });
  const stat = (l) => a.stats.find((x) => x.label === l).value;
  assert.equal(stat("Done rate"), "63%");
  assert.equal(stat("Streak"), "5d");
  assert.equal(stat("Best streak"), "5d");
  assert.equal(stat("Time"), "2h 30m");
  assert.deepEqual(a.chart, { label: "Done", unit: "%" });
  const [row] = a.tasks;
  assert.deepEqual([row.completed, row.resolved, row.currentRun], [5, 8, 5]);
  const weekTotals = a.weekly.reduce((n, w) => n + w.done + w.missed, 0);
  assert.equal(weekTotals, 8);
});

test("a category with nothing logged is empty, not a row of zeros", () => {
  const s = schedule({ categories: [reading, strength], tasks: [{ id: "read", title: "Read", categoryId: "c-read" }] });
  const a = buildCategoryAnalysis({ schedule: s, categoryId: "c-read", now: NOW, weeks: 4 });
  assert.equal(a.empty, true);
  assert.equal(a.stats[0].value, "–");
  // Categories without tasks don't get a row at all.
  const rows = categorySummaries(s, NOW);
  assert.deepEqual(rows.map((r) => r.category.id), ["c-read"]);
  assert.equal(rows[0].empty, true);
});

test("summaries lead with each kind's headline", () => {
  const history = [event("read", iso(1), "task")];
  const s = schedule({
    categories: [strength, reading],
    tasks: [
      { id: "push", title: "Push day", categoryId: "c-str", subtasks: [{ id: "bench", task: "Bench" }] },
      { id: "read", title: "Read", categoryId: "c-read", completionHistory: history },
    ],
    setLogs: [log(iso(2), 50)],
  });
  const rows = Object.fromEntries(categorySummaries(s, NOW).map((r) => [r.category.id, r]));
  assert.equal(rows["c-str"].headline, "800 kg");
  assert.equal(rows["c-str"].label, "Volume · 4 weeks");
  assert.equal(rows["c-read"].headline, "100%");
});

test("strength without logged weights says how often it got done, not 0 kg", () => {
  const s = schedule({ categories: [strength], tasks: [{ id: "push", title: "Push day", categoryId: "c-str", completionHistory: [event("push", iso(1), "task")] }] });
  const [row] = categorySummaries(s, NOW);
  assert.equal(row.empty, false);
  assert.equal(summaryText(row), "100% done");
});

test("a summary reads as a few words", () => {
  assert.equal(summaryText({ headline: "15h", label: "Time · 4 weeks" }), "15h");
  assert.equal(summaryText({ headline: "1", label: "Workouts · 4 weeks" }), "1 workout");
  assert.equal(summaryText({ headline: "5", label: "Sessions · 4 weeks" }), "5 sessions");
});
