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

const {
  startFocus, focusReducer, stepElapsedMs, totalElapsedMs, restRemainingSeconds, currentStepId, isLastStep,
  allStepsDone, isFocusResumable, formatClock,
  stepTarget, stepCountdown, discardEdits, migrateDrafts, focusRecap, workoutTotals, formatVolume,
} = await import("../lib/focusSession.ts");

const T = 1_800_000_000_000;
const S = 1000;
const start = (over = {}) => startFocus({ taskId: "t1", day: "monday", dateISO: "2026-11-09", stepIds: ["a", "b", "c"], now: T, ...over });

test("the clock is derived from timestamps, so a long background is just a jump in now", () => {
  const s = start();
  assert.equal(stepElapsedMs(s, T + 90 * S), 90 * S);
  assert.equal(totalElapsedMs(s, T + 3600 * S), 3600 * S, "an hour suspended in the background still counts");
});

test("pause freezes both clocks; resume continues from the banked time", () => {
  let s = focusReducer(start(), { type: "pause", now: T + 30 * S });
  assert.equal(stepElapsedMs(s, T + 500 * S), 30 * S, "time while paused never counts");
  s = focusReducer(s, { type: "resume", now: T + 500 * S });
  assert.equal(stepElapsedMs(s, T + 510 * S), 40 * S);
  assert.equal(focusReducer(s, { type: "resume", now: T + 600 * S }), s, "resuming a running clock is a no-op");
});

test("changing step resets the step clock but not the session clock", () => {
  const s = focusReducer(start(), { type: "goTo", index: 1, now: T + 60 * S });
  assert.equal(currentStepId(s), "b");
  assert.equal(stepElapsedMs(s, T + 70 * S), 10 * S);
  assert.equal(totalElapsedMs(s, T + 70 * S), 70 * S);
});

test("completing a step ticks it and moves to the next undone one, wrapping back to skipped steps", () => {
  let s = focusReducer(start(), { type: "goTo", index: 1, now: T });        // skip a
  s = focusReducer(s, { type: "completeStep", now: T + S });                 // b done → c
  assert.equal(currentStepId(s), "c");
  s = focusReducer(s, { type: "completeStep", now: T + 2 * S });             // c done → wraps to a
  assert.equal(currentStepId(s), "a");
  assert.equal(allStepsDone(s), false);
  s = focusReducer(s, { type: "completeStep", now: T + 3 * S });
  assert.equal(allStepsDone(s), true);
});

test("a session opens on the first step not already done today", () => {
  const s = start({ alreadyDone: ["a"] });
  assert.equal(currentStepId(s), "b");
  assert.deepEqual(s.doneStepIds, ["a"]);
});

test("rest counts down, survives a pause, and can be skipped", () => {
  let s = focusReducer(start(), { type: "startRest", seconds: 90, now: T + 10 * S });
  assert.equal(restRemainingSeconds(s, T + 40 * S), 60);
  s = focusReducer(s, { type: "pause", now: T + 40 * S });
  assert.equal(restRemainingSeconds(s, T + 400 * S), 60, "paused rest is frozen");
  s = focusReducer(s, { type: "resume", now: T + 400 * S });
  assert.equal(restRemainingSeconds(s, T + 430 * S), 30);
  assert.equal(restRemainingSeconds(s, T + 999 * S), 0, "never negative");
  assert.equal(focusReducer(s, { type: "skipRest" }).restEndsAt, null);
  assert.equal(focusReducer(s, { type: "goTo", index: 2, now: T + 431 * S }).restEndsAt, null, "moving on ends the rest");
});

test("draft sets are kept per step", () => {
  const sets = [{ weight: 60, reps: 10, done: true }];
  const s = focusReducer(start(), { type: "setSets", stepId: "a", sets });
  assert.deepEqual(s.draftSets.a, sets);
});

test("a task with no subtasks is one timer", () => {
  const s = start({ stepIds: [] });
  assert.equal(currentStepId(s), null);
  assert.equal(isLastStep(s), true);
  assert.equal(focusReducer(s, { type: "goTo", index: 1, now: T }), s);
});

test("only today's session resumes", () => {
  assert.equal(isFocusResumable(start(), "2026-11-09"), true);
  assert.equal(isFocusResumable(start(), "2026-11-10"), false);
  assert.equal(isFocusResumable(null, "2026-11-09"), false);
});

test("the display clock", () => {
  assert.equal(formatClock(65 * S), "1:05");
  assert.equal(formatClock(760 * S), "12:40");
  assert.equal(formatClock(3723 * S), "1:02:03");
  assert.equal(formatClock(-5), "0:00");
});

// ── Focus mode improvements ─────────────────────────────────────────────────

test("an exercise's pre-session sets are noted once, on its first change", () => {
  let s = start();
  s = focusReducer(s, { type: "noteBaseline", stepId: "a", sets: [{ done: true, reps: 5 }] });
  s = focusReducer(s, { type: "noteBaseline", stepId: "a", sets: [{ done: false }] });
  s = focusReducer(s, { type: "noteBaseline", stepId: "b", sets: null });
  assert.deepEqual(s.setBaseline, { a: [{ done: true, reps: 5 }], b: null });
});

test("rest can be lengthened or shortened while running, never below zero", () => {
  let s = focusReducer(start(), { type: "startRest", seconds: 60, now: T });
  s = focusReducer(s, { type: "adjustRest", seconds: 15, now: T });
  assert.equal(s.restEndsAt, T + 75 * S);
  s = focusReducer(s, { type: "adjustRest", seconds: -90, now: T });
  assert.equal(s.restEndsAt, T);
  assert.equal(restRemainingSeconds(s, T), 0);
});

test("rest adjusts its remaining time while paused", () => {
  let s = focusReducer(start(), { type: "startRest", seconds: 30, now: T });
  s = focusReducer(s, { type: "pause", now: T });
  assert.equal(s.restEndsAt, 30 * S);
  s = focusReducer(s, { type: "adjustRest", seconds: -15, now: T + 5 * S });
  assert.equal(s.restEndsAt, 15 * S);
  s = focusReducer(s, { type: "adjustRest", seconds: -60, now: T + 5 * S });
  assert.equal(s.restEndsAt, 0);
  const noRest = start();
  assert.equal(focusReducer(noRest, { type: "adjustRest", seconds: 15, now: T }), noRest);
});

test("a timed step counts down to time's up", () => {
  const s = start();
  assert.deepEqual(stepCountdown(s, 120 * S, T + 30 * S), { leftMs: 90 * S, done: false });
  assert.deepEqual(stepCountdown(s, 120 * S, T + 130 * S), { leftMs: 0, done: true });
});

test("a step's target comes from its minutes, else its duration text", () => {
  assert.equal(stepTarget({ id: "x", task: "Plank" }, { minutes: 2 }), 2);
  assert.equal(stepTarget({ id: "x", task: "Review", duration: "15m" }, {}), 15);
  assert.equal(stepTarget({ id: "x", task: "Read" }, {}), null);
});

test("discarding restores each exercise's pre-session row", () => {
  const s = { ...start(), setBaseline: { a: [{ done: true, reps: 5 }], b: null } };
  assert.deepEqual(discardEdits(s), [
    { subtaskId: "a", sets: [{ done: true, reps: 5 }] },
    { subtaskId: "b", sets: null },
  ]);
  assert.deepEqual(discardEdits(start()), []);
});

test("an older build's drafts with a ticked set are handed over once", () => {
  const s = { ...start(), draftSets: { a: [{ done: true, reps: 5 }], b: [{ done: false }] } };
  const { state, drafts } = migrateDrafts(s);
  assert.deepEqual(drafts, [{ subtaskId: "a", sets: [{ done: true, reps: 5 }] }]);
  assert.deepEqual(state.draftSets, {});
  const clean = start();
  assert.equal(migrateDrafts(clean).state, clean);
});

test("the recap sums today's working sets and compares with last time", () => {
  let s = start();
  s = focusReducer(s, { type: "completeStep", now: T + 60 * S });
  const items = [{ id: "a", task: "Bench press" }, { id: "b", task: "Dips" }, { id: "c", task: "Plank" }];
  const log = (dateISO, sets) => ({ id: `t1~a~${dateISO}`, taskId: "t1", subtaskId: "a", dateISO, weightUnit: "kg", completedAt: "", sets });
  const setLogs = [
    log("2026-11-02", [{ done: true, weight: 67.5, reps: 6 }, { done: true, weight: 67.5, reps: 5 }]),
    log("2026-11-09", [
      { done: true, warmup: true, weight: 40, reps: 10 },
      { done: true, weight: 70, reps: 6 }, { done: true, weight: 70, reps: 6 }, { done: true, weight: 70, reps: 5 },
      { done: false, weight: 70, reps: 6 },
    ]),
  ];
  const recap = focusRecap({ state: s, now: T + 90 * S, taskId: "t1", items, setLogs });
  assert.equal(recap.totalMs, 90 * S);
  assert.equal(recap.stepsDone, 1);
  assert.equal(recap.stepsTotal, 3);
  assert.deepEqual(recap.lifts, [
    { subtaskId: "a", name: "Bench press", sets: 3, reps: 17, topWeight: 70, weightUnit: "kg", prevTopWeight: 67.5, prevReps: 11, volume: 70 * 17, record: true },
  ]);
  assert.equal(recap.volume, 70 * 17, "warm-ups and unticked sets don't count");
  assert.equal(recap.weightUnit, "kg");
});

test("a lift is a record only when it beats every earlier session, and only if there was one", () => {
  const s = start();
  const items = [{ id: "a", task: "Squat" }];
  const log = (dateISO, weight) => ({ id: `t1~a~${dateISO}`, taskId: "t1", subtaskId: "a", dateISO, weightUnit: "kg", completedAt: "", sets: [{ done: true, weight, reps: 5 }] });
  const recapWith = (setLogs) => focusRecap({ state: s, now: T, taskId: "t1", items, setLogs }).lifts[0].record;
  // An older heavier session still stands: 95 doesn't beat 100.
  assert.equal(recapWith([log("2026-10-01", 100), log("2026-11-02", 90), log("2026-11-09", 95)]), false);
  assert.equal(recapWith([log("2026-10-01", 90), log("2026-11-09", 100)]), true);
  // A first session has nothing to beat.
  assert.equal(recapWith([log("2026-11-09", 100)]), false);
});

test("workout totals add volume and sets across strength exercises only", () => {
  const items = [{ id: "a", task: "Bench" }, { id: "b", task: "Row" }, { id: "c", task: "Stretch" }];
  const values = { a: { sets: 3, reps: 8, weight: 60 }, b: { sets: 2, reps: 10, weight: 40 }, c: {} };
  const setLogs = [{ id: "t1~a~2026-11-09", taskId: "t1", subtaskId: "a", dateISO: "2026-11-09", weightUnit: "kg", completedAt: "", sets: [
    { done: true, weight: 60, reps: 8 }, { done: true, weight: 60, reps: 7 }, { done: false, weight: 60, reps: 8 },
  ] }];
  const totals = workoutTotals({ taskId: "t1", dateISO: "2026-11-09", items, setLogs, valuesFor: (i) => values[i.id], category: { title: "Gym", icon: "barbell", fieldKind: "fitness" } });
  assert.deepEqual(totals, { volume: 60 * 15, setsDone: 2, setsTotal: 5, weightUnit: "kg" });
  assert.equal(formatVolume(4250, "kg"), "4,250 kg");
  assert.equal(formatVolume(125_400, "lb"), "125k lb");
});
