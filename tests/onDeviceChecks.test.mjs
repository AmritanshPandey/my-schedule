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

const { checkSteps, checkTaskDraft, buildTaskDraftContext, buildStepsRequest } = await import("../packages/core/lib/ai/onDeviceChecks.ts");
const { buildCategoryAnalysis } = await import("../packages/core/lib/categoryAnalysis.ts");
const { categoryFacts, templateCategoryNote, weeklyReviewFacts, templateWeeklyReview } = await import("../packages/core/lib/intelligence/categoryFacts.ts");
const { validateSummary } = await import("../packages/core/lib/intelligence/progressFacts.ts");

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const NOW = new Date("2026-12-09T12:00:00"); // a Wednesday
function iso(daysAgo) {
  const d = new Date("2026-12-09T12:00:00");
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}
function schedule({ categories, tasks, setLogs = [] }) {
  const activities = Object.fromEntries(ALL_DAYS.map((d) => [d, []]));
  for (const t of tasks) for (const d of ALL_DAYS) activities[d].push({ startTime: "6:00 AM", endTime: "6:30 AM", ...t });
  return { goals: [], goalConnections: [], plans: [], categories, activities, progressTrackers: [], metricEntries: [], milestones: [],
    rituals: [], ritualCompletions: [], notes: [], events: [], setLogs, sessions: [], sessionLogs: [], preferences: { dayStartTime: "5:00 AM" } };
}

test("steps: strength keeps sane sets, reps and weights; drops nonsense and repeats", () => {
  const steps = checkSteps(
    [
      { title: "1. Bench press.", sets: 3, reps: 8, weightKg: 52.3 },
      { title: "Squat", sets: 40, reps: "10", weightKg: 9999 },
      { title: "bench press", sets: 3 },
      { title: "  ", sets: 3 },
      { title: "Plank", minutes: 2 },
    ],
    { kind: "strength", existing: ["Plank"] },
  );
  assert.deepEqual(steps, [
    { title: "Bench press", sets: 3, reps: 8, weight: 52.5 },
    { title: "Squat", reps: 10 },
  ]);
});

test("steps: other kinds keep only a time; fewer than two good steps is no breakdown", () => {
  assert.deepEqual(
    checkSteps([{ title: "Warm up", minutes: 10, sets: 3 }, { title: "Easy run", minutes: 600 }], { kind: "cardio" }),
    [{ title: "Warm up", minutes: 10 }, { title: "Easy run" }],
  );
  assert.deepEqual(checkSteps([{ title: "Only one" }], { kind: "general" }), []);
  assert.deepEqual(checkSteps("not a list", { kind: "general" }), []);
  assert.equal(checkSteps(Array.from({ length: 12 }, (_, i) => ({ title: `Step ${i}` })), { kind: "general" }).length, 8);
  assert.match(buildStepsRequest({ title: "Push day", kind: "strength", existing: ["Bench"] }), /sets, reps.*\n.*do not repeat\): Bench/s);
});

test("task draft: only the user's categories, real times and near dates", () => {
  const ctx = { todayISO: "2026-12-09", categoryIds: ["c-run", "c-read"] };
  assert.deepEqual(
    checkTaskDraft({ title: "run 5k", dateOffsetDays: 1, startTime: "7:00", durationMinutes: 45, categoryId: "c-run" }, ctx),
    { title: "Run 5k", dateISO: "2026-12-10", day: "thursday", startTime: "07:00", durationMinutes: 45, categoryId: "c-run" },
  );
  // A weekday alone is its next occurrence; Monday after a Wednesday is 5 days on.
  assert.deepEqual(
    checkTaskDraft({ title: "Read", weekday: "Mon", startTime: "25:00", durationMinutes: 2, categoryId: "c-made-up" }, ctx),
    { title: "Read", dateISO: "2026-12-14", day: "monday" },
  );
  // "0 days" plus a different weekday: the weekday is what was said.
  assert.equal(checkTaskDraft({ title: "Swim", dateOffsetDays: 0, weekday: "friday" }, ctx).dateISO, "2026-12-11");
  assert.equal(checkTaskDraft({ title: "Swim", dateOffsetDays: 40 }, ctx).dateISO, undefined);
  assert.equal(checkTaskDraft({ title: "" }, ctx), null);
  assert.equal(checkTaskDraft(null, ctx), null);
  assert.match(buildTaskDraftContext("2026-12-09", [{ id: "c-run", title: "Running" }]), /Today is wednesday 2026-12-09[\s\S]*c-run = Running/);
});

test("category facts carry the numbers the page shows; the guard rejects invented ones", () => {
  const strength = { id: "c-str", title: "Strength", icon: "barbell", color: "red", fieldKind: "fitness" };
  const log = (dateISO, weight) => ({ id: `p~b~${dateISO}`, taskId: "push", subtaskId: "bench", dateISO, weightUnit: "kg",
    sets: [{ done: true, weight, reps: 8 }, { done: true, weight, reps: 8 }] });
  const s = schedule({
    categories: [strength],
    tasks: [{ id: "push", title: "Push day", categoryId: "c-str", subtasks: [{ id: "bench", task: "Bench press" }] }],
    setLogs: [log(iso(40), 60), log(iso(14), 55), log(iso(7), 62.5)],
  });
  const a = buildCategoryAnalysis({ schedule: s, categoryId: "c-str", now: NOW, weeks: 4 });
  const facts = categoryFacts(a);
  assert.equal(facts.hasSignal, true);
  assert.ok(facts.lines.some((l) => /Bench press: top weight 62.5 kg, up 7.5 kg from 55 kg, 1 new record/.test(l)), facts.lines.join("\n"));
  assert.match(templateCategoryNote(a, facts), /Volume: 1,880 kg over 4 weeks.*Bench press is up to 62.5 kg/);
  assert.equal(validateSummary("Your bench press climbed to 62.5 kg, a new record. Keep the same two sessions a week going.", facts).ok, true);
  assert.equal(validateSummary("Your bench press climbed to 70 kg, a new record. Keep the same two sessions a week going.", facts).ok, false);
});

test("an empty category has nothing to say; the weekly review adds each category's headline", () => {
  const reading = { id: "c-read", title: "Reading", icon: "book", color: "green" };
  const empty = buildCategoryAnalysis({ schedule: schedule({ categories: [reading], tasks: [{ id: "r", title: "Read", categoryId: "c-read" }] }), categoryId: "c-read", now: NOW });
  assert.deepEqual(categoryFacts(empty), { lines: [], nextSteps: [], hasSignal: false });
  assert.equal(templateCategoryNote(empty, categoryFacts(empty)), "");

  const progress = { lines: ["last week 80% of planned work done"], nextSteps: ["Move to 7:00 AM for \"Run\"", "Pause \"Piano\""], hasSignal: true };
  const summaries = [
    { category: { title: "Running" }, kind: "cardio", headline: "12.5 km", label: "Distance · 4 weeks", delta: 0.2, empty: false },
    { category: { title: "Reading" }, kind: "general", headline: "50%", label: "Done rate · 4 weeks", delta: -0.25, empty: false },
    { category: { title: "Sleep" }, kind: "general", headline: "–", label: "Done rate · 4 weeks", delta: null, empty: true },
  ];
  const review = weeklyReviewFacts(summaries, progress);
  assert.deepEqual(review.lines, [
    "last week 80% of planned work done",
    "Running: distance 12.5 km (+20%) over 4 weeks",
    "Reading: done rate 50% (−25 pts) over 4 weeks",
  ]);
  assert.equal(review.nextSteps.length, 1);
  assert.equal(
    templateWeeklyReview(summaries, progress, "Last week you finished 80% of what you planned."),
    "Last week you finished 80% of what you planned. Moving up: Running. Worth a look: Reading. Next: Move to 7:00 AM for \"Run\".",
  );
});
