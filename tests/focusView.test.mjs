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

const { focusView, clockTime } = await import("@/lib/focusView.ts");
const { startFocus, focusReducer } = await import("@/lib/focusSession.ts");
const { currentSetIndex, completeCurrentSet, adjustCurrentSet, weightStep, setLogId } = await import("@/lib/setLogs.ts");

// ── Fixtures ─────────────────────────────────────────────────────────────────

const DATE = "2026-12-21";
/** 6:00 PM local on DATE: the session starts here. */
const T0 = new Date(`${DATE}T18:00:00`).getTime();
const MIN = 60_000;

const strengthCat = { id: "c1", title: "Workout", icon: "barbell", color: "orange", fieldKind: "fitness" };
const cardioCat = { id: "c2", title: "Cardio", icon: "run", color: "rose", fieldKind: "fitness" };
const cookingCat = { id: "c3", title: "Cooking", icon: "chefhat", color: "amber", fieldKind: "cooking" };
const studyCat = { id: "c4", title: "Study", icon: "book", color: "sky", fieldKind: "study" };

const task = (over = {}) => ({ id: "t1", title: "Lower body power", startTime: "6:00 PM", endTime: "7:00 PM", planId: "", ...over });
const targetsOf = (item) => ({ ...(item.targets ?? {}), ...(item.timeMinutes ? { minutes: item.timeMinutes } : {}) });

function view({ items = [], category = null, setLogs = [], now = T0, focus, t = task(), restTotalSeconds } = {}) {
  const f = focus ?? startFocus({ taskId: t.id, day: "Monday", dateISO: DATE, stepIds: items.map((i) => i.id), now: T0 });
  return focusView({ focus: f, task: t, items, valuesFor: targetsOf, setLogs, category, now, restTotalSeconds });
}

const squat = { id: "s1", task: "Back Squat", targets: { sets: 4, reps: 8, weight: 62.5, weightUnit: "kg" }, restSeconds: 90 };
const split = { id: "s2", task: "Split Squat", targets: { sets: 3, reps: 10, weight: 20, weightUnit: "kg" } };
const log = (subtaskId, sets, dateISO = DATE) => ({ id: setLogId("t1", subtaskId, dateISO), taskId: "t1", subtaskId, dateISO, weightUnit: "kg", sets, completedAt: `${dateISO}T10:00:00.000Z` });

// ── Current-set helpers ──────────────────────────────────────────────────────

test("the current set is the first one not done; none left gives -1", () => {
  assert.equal(currentSetIndex([{ done: true }, { done: false }, { done: false }]), 1);
  assert.equal(currentSetIndex([{ done: true }, { done: true }]), -1);
  assert.equal(currentSetIndex([]), -1);
});

test("completing the current set marks only that set done", () => {
  const sets = [{ done: true, reps: 8, weight: 60 }, { done: false, reps: 8, weight: 62.5 }, { done: false, reps: 8, weight: 62.5 }];
  const next = completeCurrentSet(sets, null);
  assert.deepEqual(next.map((s) => s.done), [true, true, false]);
  assert.equal(next[1].weight, 62.5);
  assert.notEqual(next, sets);
});

test("an untouched set takes last time's figures when completed", () => {
  const previous = log("s1", [{ done: true, reps: 6, weight: 60 }, { done: true, reps: 5, weight: 60 }], "2026-12-18");
  const next = completeCurrentSet([{ done: false }, { done: false }], previous);
  assert.deepEqual(next[0], { done: true, reps: 6, weight: 60 });
});

test("completing when every set is done changes nothing", () => {
  const sets = [{ done: true, reps: 8 }];
  assert.equal(completeCurrentSet(sets, null), sets);
});

test("the adjusters change the current set's reps and weight, never below zero", () => {
  const sets = [{ done: true, reps: 8, weight: 60 }, { done: false, reps: 8, weight: 62.5 }];
  assert.equal(adjustCurrentSet(sets, "reps", 1)[1].reps, 9);
  assert.equal(adjustCurrentSet(sets, "weight", 2.5)[1].weight, 65);
  assert.equal(adjustCurrentSet([{ done: false, reps: 0 }], "reps", -1)[0].reps, 0);
  assert.equal(adjustCurrentSet([{ done: false }], "weight", 2.5)[0].weight, 2.5);
  assert.equal(adjustCurrentSet(sets, "reps", 1)[0].reps, 8, "a done set is left alone");
  // Repeated taps of 2.5 stay clean decimals.
  let s = [{ done: false, weight: 0.1 }];
  for (let i = 0; i < 3; i++) s = adjustCurrentSet(s, "weight", 0.2);
  assert.equal(s[0].weight, 0.7);
});

test("weight moves in 2.5 kg or 5 lb steps", () => {
  assert.equal(weightStep("kg"), 2.5);
  assert.equal(weightStep("lb"), 5);
});

// ── Strength ─────────────────────────────────────────────────────────────────

test("a strength exercise: the dial counts the current set's reps against the target", () => {
  const sets = [{ done: true, reps: 8, weight: 62.5 }, { done: false, reps: 5, weight: 62.5 }, { done: false, reps: 8, weight: 62.5 }, { done: false, reps: 8, weight: 62.5 }];
  const v = view({ items: [squat, split], category: strengthCat, setLogs: [log("s1", sets)] });
  assert.equal(v.kind, "strength");
  assert.equal(v.workout, true);
  assert.equal(v.subtitle, "Exercise 1 of 2");
  assert.equal(v.dial.segments, 8);
  assert.equal(v.dial.filled, 5);
  assert.equal(v.dial.label, "Reps");
  assert.equal(v.dial.value, "5");
  assert.equal(v.dial.of, "/8");
  assert.equal(v.dial.sub, "3 to go");
  assert.equal(v.dial.a11y, "5 of 8 reps, set 2 of 4, 3 to go");
  assert.equal(v.currentSet, 1);
  assert.equal(v.setLabel, "Set 2 of 4");
  assert.equal(v.primary.action, "completeSet");
  assert.equal(v.primary.label, "Complete set");
  assert.equal(v.restSeconds, 90);
  assert.equal(v.targetLine, "4 × 8 · 62.5 kg");
  assert.deepEqual(v.strip, ["current", "todo"]);
  assert.equal(v.currentTitle, "Back Squat");
  assert.equal(v.nextTitle, "Split Squat");
});

test("reps on target read as the set number; more than the target reads as over", () => {
  const at = view({ items: [squat], category: strengthCat });
  assert.equal(at.dial.value, "8");
  assert.equal(at.dial.filled, 8);
  assert.equal(at.dial.sub, "Set 1 of 4");
  const over = view({ items: [squat], category: strengthCat, setLogs: [log("s1", [{ done: false, reps: 10 }])] });
  assert.equal(over.dial.filled, 8);
  assert.equal(over.dial.sub, "2 over");
});

test("a lift with no rep target counts sets instead", () => {
  const item = { id: "s1", task: "Carry", targets: { sets: 3, weight: 24 } };
  const v = view({ items: [item], category: strengthCat, setLogs: [log("s1", [{ done: true, weight: 24 }, { done: false, weight: 24 }, { done: false, weight: 24 }])] });
  assert.equal(v.dial.label, "Sets");
  assert.equal(v.dial.segments, 3);
  assert.equal(v.dial.filled, 1);
  assert.equal(v.dial.sub, "Set 2 of 3");
});

test("more reps than the dial can show become a smooth arc", () => {
  const item = { id: "s1", task: "Skips", targets: { sets: 2, reps: 50 } };
  const v = view({ items: [item], category: strengthCat, setLogs: [log("s1", [{ done: false, reps: 25 }, { done: false, reps: 50 }])] });
  assert.equal(v.dial.segments, null);
  assert.equal(v.dial.fraction, 0.5);
});

test("a strength workout's figures: sets, volume and time on this exercise", () => {
  const v = view({
    items: [squat, split], category: strengthCat, now: T0 + 2 * MIN,
    setLogs: [log("s1", [{ done: true, reps: 8, weight: 60 }, { done: false, reps: 8, weight: 62.5 }])],
  });
  assert.deepEqual(v.figures.map((f) => f.key), ["sets", "volume", "time"]);
  assert.equal(v.figures[0].value, "1/5", "2 logged here and 3 planned for the next exercise");
  assert.equal(v.figures[1].value, "480 kg");
  assert.equal(v.figures[2].value, "2:00");
});

test("an untouched exercise starts from its target sets", () => {
  const v = view({ items: [squat], category: strengthCat });
  assert.equal(v.sets.length, 4);
  assert.equal(v.currentSet, 0);
  assert.equal(v.sets[0].reps, 8);
  assert.equal(v.dial.filled, 8);
});

test("all sets done on an exercise that isn't last: Next exercise", () => {
  const done = [1, 2, 3, 4].map(() => ({ done: true, reps: 8, weight: 62.5 }));
  const v = view({ items: [squat, split], category: strengthCat, setLogs: [log("s1", done)] });
  assert.equal(v.currentSet, -1);
  assert.equal(v.dial.label, "Sets");
  assert.equal(v.dial.value, "4");
  assert.equal(v.dial.sub, "All sets done");
  assert.equal(v.primary.action, "completeStep");
  assert.equal(v.primary.label, "Next exercise");
});

test("the last set of the last exercise done: Finish workout", () => {
  const done = [1, 2, 3].map(() => ({ done: true, reps: 10, weight: 20 }));
  let f = startFocus({ taskId: "t1", day: "Monday", dateISO: DATE, stepIds: ["s1", "s2"], alreadyDone: ["s1"], now: T0 });
  const v = view({ items: [squat, split], category: strengthCat, setLogs: [log("s2", done)], focus: f });
  assert.equal(v.primary.action, "finish");
  assert.equal(v.primary.label, "Finish workout");
  assert.deepEqual(v.strip, ["done", "current"]);
  assert.equal(v.nextTitle, null);
});

test("a step with both sets and minutes is still counted by its sets", () => {
  const v = view({ items: [{ id: "s1", task: "Squat", targets: { sets: 3, reps: 5 }, timeMinutes: 10 }], category: strengthCat });
  assert.equal(v.kind, "strength");
  assert.equal(v.targetLine, "10m · 3 × 5");
});

test("a lift with a saved row but no targets is still a lift", () => {
  const v = view({ items: [{ id: "s1", task: "Deadlift" }], category: strengthCat, setLogs: [log("s1", [{ done: false, reps: 5, weight: 100 }])] });
  assert.equal(v.kind, "strength");
  assert.equal(v.showWeight, true);
});

// ── Cardio repeats ───────────────────────────────────────────────────────────

test("cardio repeats: the dial counts rounds", () => {
  const item = { id: "r1", task: "400 m repeats", targets: { sets: 6 }, restSeconds: 60 };
  const v = view({ items: [item], category: cardioCat, now: T0 + 95_000, setLogs: [log("r1", [1, 2, 3, 4, 5, 6].map((n) => ({ done: n <= 2 })))] });
  assert.equal(v.kind, "rounds");
  assert.equal(v.workout, false);
  assert.equal(v.dial.label, "Rounds");
  assert.equal(v.dial.segments, 6);
  assert.equal(v.dial.value, "2");
  assert.equal(v.dial.of, "/6");
  assert.equal(v.primary.label, "Complete round");
  assert.equal(v.primary.action, "completeRound");
  assert.deepEqual(v.figures.map((f) => [f.key, f.value]), [["rounds", "2/6"], ["time", "1:35"], ["rest", "1:00"]]);
  assert.equal(v.showWeight, false);
});

// ── Timed steps ──────────────────────────────────────────────────────────────

const read = { id: "a", task: "Read chapter 4", timeMinutes: 20 };
const notes = { id: "b", task: "Write notes", timeMinutes: 15 };

test("a timed step counts down, with the planned length under it", () => {
  const v = view({ items: [read, notes], category: studyCat, now: T0 + 5 * MIN });
  assert.equal(v.kind, "timed");
  assert.equal(v.subtitle, "Step 1 of 2");
  assert.equal(v.dial.segments, null);
  assert.equal(v.dial.fraction, 0.25);
  assert.equal(v.dial.label, "Left");
  assert.equal(v.dial.value, "15:00");
  assert.equal(v.dial.sub, "of 20:00");
  assert.equal(v.primary.label, "Done · next");
  assert.match(v.dial.a11y, /15 minutes left/);
});

test("steps' figures: steps done, total time and the estimated finish", () => {
  const v = view({ items: [read, notes], category: studyCat, now: T0 + 5 * MIN });
  assert.deepEqual(v.figures.map((f) => [f.key, f.value]), [["steps", "0/2"], ["total", "5:00"], ["finish", clockTime(T0 + 35 * MIN)]]);
  assert.equal(clockTime(T0 + 35 * MIN), "6:35 PM");
});

test("a paused timed step says so, and time's up at zero", () => {
  let f = startFocus({ taskId: "t1", day: "Monday", dateISO: DATE, stepIds: ["a", "b"], now: T0 });
  f = focusReducer(f, { type: "pause", now: T0 + MIN });
  const paused = view({ items: [read, notes], focus: f, now: T0 + 9 * MIN });
  assert.equal(paused.dial.label, "Paused");
  assert.equal(paused.dial.a11y, "Paused, 19 minutes left");
  assert.equal(view({ items: [read, notes], now: T0 + 25 * MIN }).dial.label, "Time's up");
});

test("a paused counting dial says Paused and keeps its numbers", () => {
  let f = startFocus({ taskId: "t1", day: "Monday", dateISO: DATE, stepIds: ["s1"], now: T0 });
  f = focusReducer(f, { type: "pause", now: T0 });
  const v = view({ items: [squat], category: strengthCat, focus: f });
  assert.equal(v.running, false);
  assert.equal(v.dial.label, "Paused");
  assert.equal(v.dial.value, "8");
  assert.match(v.dial.a11y, /^Paused, 8 of 8 reps/);
});

test("time left is given for a planned length, for the time's-up alert", () => {
  assert.equal(view({ items: [read, notes], now: T0 + 5 * MIN }).leftMs, 15 * MIN);
  assert.equal(view({ now: T0 }).leftMs, 60 * MIN);
  assert.equal(view({ items: [squat], category: strengthCat }).leftMs, null);
  assert.equal(view({ items: [read, notes] }).finalStep, false);
});

test("the final undone step offers Finish", () => {
  const f = startFocus({ taskId: "t1", day: "Monday", dateISO: DATE, stepIds: ["a", "b"], alreadyDone: ["a"], now: T0 });
  const v = view({ items: [read, notes], focus: f });
  assert.equal(v.primary.action, "finish");
  assert.equal(v.primary.label, "Finish");
});

// ── Steps with no time ───────────────────────────────────────────────────────

test("a cooking step with only a quantity: steps counted, the amount shown", () => {
  const items = [{ id: "f", task: "Flour", quantity: "200 g" }, { id: "e", task: "Eggs", quantity: "2" }, { id: "m", task: "Mix" }];
  const v = view({ items, category: cookingCat });
  assert.equal(v.kind, "checklist");
  assert.equal(v.dial.label, "Steps");
  assert.equal(v.dial.segments, 3);
  assert.equal(v.dial.value, "0");
  assert.equal(v.dial.of, "/3");
  assert.equal(v.dial.sub, "200 g");
  assert.equal(v.primary.label, "Done · next");
  assert.equal(v.figures[2].key, "finish");
  assert.equal(v.figures[2].value, "7:00 PM", "no step times: the task's own end");
});

test("a category whose step fields were changed follows the step, not the category", () => {
  // A study category whose step has sets and reps (the person switched them on).
  const v = view({ items: [{ id: "s", task: "Flashcards", targets: { sets: 3, reps: 20 } }], category: studyCat });
  assert.equal(v.kind, "strength");
  assert.equal(v.workout, false, "not a strength category: no workout header");
  assert.equal(v.subtitle, "Step 1 of 1");
});

// ── No steps ─────────────────────────────────────────────────────────────────

test("a task with no steps counts down its planned length", () => {
  const v = view({ now: T0 + 15 * MIN });
  assert.equal(v.kind, "single");
  assert.equal(v.subtitle, "Focus");
  assert.equal(v.strip.length, 0);
  assert.equal(v.dial.value, "45:00");
  assert.equal(v.dial.sub, "of 1:00:00");
  assert.equal(v.dial.fraction, 0.25);
  assert.equal(v.primary.action, "finish");
  assert.deepEqual(v.figures.map((f) => [f.key, f.value]), [["elapsed", "15:00"], ["planned", "1h"], ["finish", "7:00 PM"]]);
});

test("an all-day task counts up and laps the dial each minute", () => {
  const v = view({ t: task({ allDay: true }), now: T0 + 90_000 });
  assert.equal(v.dial.label, "Elapsed");
  assert.equal(v.dial.value, "1:30");
  assert.equal(v.dial.fraction, 0.5);
  assert.equal(v.figures[1].value, "Open");
});

test("a task running past midnight still has its full length", () => {
  const v = view({ t: task({ startTime: "11:00 PM", endTime: "1:00 AM" }) });
  assert.equal(v.dial.sub, "of 2:00:00");
});

// ── Rest ─────────────────────────────────────────────────────────────────────

test("rest takes over the dial in ink, counting down", () => {
  let f = startFocus({ taskId: "t1", day: "Monday", dateISO: DATE, stepIds: ["s1"], now: T0 });
  f = focusReducer(f, { type: "startRest", seconds: 90, now: T0 });
  const v = view({ items: [squat], category: strengthCat, focus: f, now: T0 + 30_000, restTotalSeconds: 90 });
  assert.equal(v.resting, true);
  assert.equal(v.dial.tone, "rest");
  assert.equal(v.dial.label, "Rest");
  assert.equal(v.dial.value, "1:00");
  assert.equal(v.dial.segments, null);
  assert.ok(Math.abs(v.dial.fraction - 2 / 3) < 1e-9);
  assert.match(v.dial.a11y, /Rest, 1:00 left/);
});

test("after a relaunch the rest's start length is gone: the dial counts from what's left", () => {
  let f = startFocus({ taskId: "t1", day: "Monday", dateISO: DATE, stepIds: ["s1"], now: T0 });
  f = focusReducer(f, { type: "startRest", seconds: 90, now: T0 });
  assert.equal(view({ items: [squat], category: strengthCat, focus: f, now: T0 + 30_000 }).dial.fraction, 1);
});

test("the header clock is the whole session's time", () => {
  assert.equal(view({ items: [read, notes], now: T0 + 8 * MIN + 24_000 }).totalClock, "8:24");
});
