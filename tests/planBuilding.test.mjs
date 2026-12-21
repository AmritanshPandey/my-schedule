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
const Safety = await import("../packages/core/lib/ai/assistantSafety.ts");
const Schemas = await import("../packages/core/lib/ai/assistantSchemas.ts");
const Phases = await import("../packages/core/lib/ai/assistantPhases.ts");
const Build = await import("../packages/core/lib/ai/assistantBuild.ts");
const TODAY = "2026-12-21";

test("deadlines: months, years and festivals", () => {
  const at = (t) => Safety.deadlineISO(t, TODAY);
  assert.equal(at("Lose 5 kg before my wedding in April"), "2027-04-30");
  assert.equal(at("Learn Spanish for a trip in June"), "2027-06-30");
  assert.equal(at("Read 20 books in 2027"), "2027-12-31");
  assert.equal(at("save 2 lakh before 2028"), "2027-12-31");
  assert.equal(at("get fit by Diwali"), "2027-10-29");
  assert.equal(at("save ₹50,000 by Holi"), "2027-03-22");
  assert.equal(at("read 20 books this year"), "2027-12-31");
  assert.equal(Safety.deadlineISO("read 20 books this year", "2026-06-01"), "2026-12-31");
  assert.equal(at("Read 20 books in 2025"), null);
  assert.equal(at("I may run more"), null);
  assert.equal(at("run a 5k in 8 weeks"), "2027-02-15");
});

test("what the request already says", () => {
  const f = (t) => Safety.readGoalFacts(t, TODAY);
  assert.deepEqual(f("Lose 5 kg before my wedding in April, 3 mornings a week"), { weeks: 18, target: "5 kg", level: null, daysPerWeek: 3, partOfDay: "morning" });
  const run = f("I run 3 km now and want to run 10k in 12 weeks");
  assert.equal(run.target, "10k");
  assert.equal(run.level, "i run 3 km now");
  assert.equal(f("save ₹50,000 by Holi").target, "₹50,000");
  assert.equal(f("run twice a week after work").daysPerWeek, 2);
  assert.equal(f("run twice a week after work").partOfDay, "evening");
  assert.equal(f("meditate daily").daysPerWeek, 7);
  assert.deepEqual(f("get fit"), { weeks: null, target: null, level: null, daysPerWeek: null, partOfDay: null });
});

test("intake: questions about what's known are dropped; the app asks days and time", () => {
  const facts = Safety.readGoalFacts("Lose 5 kg before my wedding in April", TODAY);
  const qs = Schemas.checkIntake({ questions: [
    { question: "When is the wedding?", kind: "text" },
    { question: "How much weight are you aiming to lose in total?", kind: "number", unit: "kg" },
    { question: "How much do you currently weigh?", kind: "number", unit: "kg" },
    { question: "Any injuries?", kind: "text" },
  ] }, facts, 3);
  assert.deepEqual(qs.map((q) => q.question), ["How much do you currently weigh?", "Any injuries?"]);
  assert.match(Schemas.intakePrompt("Lose 5 kg before my wedding in April", facts, 1), /Already known[\s\S]*5 kg[\s\S]*up to 1 short/);
  assert.deepEqual(Schemas.scheduleQuestions(facts, null).map((q) => q.key), ["days", "part"]);
  assert.deepEqual(Schemas.scheduleQuestions(facts, "evening").map((q) => q.key), ["days"]);
  assert.deepEqual(Schemas.scheduleQuestions(Safety.readGoalFacts("run 3 mornings a week", TODAY), null), []);
});

test("one name per activity across phases", () => {
  const s = (title) => ({ title, sessionsPerWeek: 2, minutes: 30 });
  const out = Phases.keepSessionNames([{ sessions: [s("Easy run"), s("Strength")] }, { sessions: [s("Easy runs"), s("Strength training")] }, { sessions: [s("Long run"), s("Tempo run")] }]);
  assert.deepEqual(out.map((p) => p.sessions.map((x) => x.title)), [["Easy run", "Strength"], ["Easy run", "Strength"], ["Easy run", "Tempo run"]]);
  // Two sessions in one phase never end up with one name.
  const two = Phases.keepSessionNames([{ sessions: [s("Run")] }, { sessions: [s("Easy run"), s("Hill run")] }]);
  assert.deepEqual(two[1].sessions.map((x) => x.title), ["Run", "Hill run"]);
});

test("a count starts at zero unless they said where they are", () => {
  const books = { label: "Books read", unit: "books", start: 6, goal: 20 };
  assert.equal(Phases.tallyStart(books, false).start, 0);
  assert.equal(Phases.tallyStart(books, true).start, 6);
  assert.equal(Phases.tallyStart({ label: "Body weight", unit: "kg", start: 80, goal: 75 }, false).start, 80);
  assert.equal(Phases.tallyStart({ label: "Longest run", unit: "km", start: 3, goal: 10 }, false).start, 3);
});

test("milestones follow a new length", () => {
  const ms = [{ title: "A", week: 4 }, { title: "B", week: 8 }, { title: "C", week: 12 }];
  assert.deepEqual(Phases.fitMilestonesToWeeks(ms, 12, 6).map((m) => m.week), [2, 4, 6]);
  assert.deepEqual(Phases.fitMilestonesToWeeks(ms, 12, 24).map((m) => m.week), [8, 16, 24]);
  assert.deepEqual(Phases.fitMilestonesToWeeks(ms, 12, 2).map((m) => m.week), [1, 2]);
});

test("steps added after the plan exists, on every day the session repeats", () => {
  const t = (id, title, planId, subtasks) => ({ id, title, planId, startTime: "07:00 AM", endTime: "07:30 AM", ...(subtasks ? { subtasks } : {}) });
  const prev = { activities: { monday: [t("a", "Strength", "p1"), t("x", "Strength", "p2")], thursday: [t("a", "Strength", "p1"), t("b", "Walk", "p1", [{ id: "s", task: "Mine" }])] } };
  const next = Build.applySteps("p1", { Strength: [{ title: "Squats", sets: 3, reps: 10 }], Walk: [{ title: "Warm up", minutes: 5 }] })(prev);
  assert.equal(next.activities.monday[0].subtasks[0].task, "Squats");
  assert.deepEqual(next.activities.monday[0].subtasks[0].targets, { sets: 3, reps: 10, weight: undefined, weightUnit: undefined });
  assert.equal(next.activities.thursday[0].subtasks[0].id, next.activities.monday[0].subtasks[0].id);
  assert.equal(next.activities.monday[1].subtasks, undefined);
  assert.equal(next.activities.thursday[1].subtasks[0].task, "Mine");
});

test("a measure in the wrong kind of unit is dropped", () => {
  assert.equal(Phases.measureFits({ label: "Distance", unit: "km", start: 0, goal: 5 }, "5 kg"), false);
  assert.equal(Phases.measureFits({ label: "Body weight", unit: "kg", start: 82, goal: 77 }, "5 kg"), true);
  assert.equal(Phases.measureFits({ label: "Books", unit: "books", start: 0, goal: 20 }, "20 books"), true);
  assert.equal(Phases.measureFits({ label: "Longest run", unit: "km", start: 8, goal: 21 }, null), true);
});
