import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Resolves a bare URL by trying it as-is, then with a .ts extension, then
// .tsx — some imports we transitively pull in (e.g. useScheduleDB's
// `@/contexts/AuthProvider`) are .tsx files, and only ever reached via
// `import type`, but Node's module resolution still has to find *a* URL for
// them before the type-only statement is erased.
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

const R = await import("../lib/routines.ts");
const { migrateRitualsToRoutines } = await import("../lib/routineMigration.ts");
const { buildDemoSchedule } = await import("../lib/demoData.ts");
const { calculateRitualStats } = await import("../lib/consistency/calculateRitualStreak.ts");
const { ritualDayProgress } = await import("../lib/consistency/ritualDayStatus.ts");
const { completionForDate } = await import("../lib/taskCompletion.ts");
const { DAYS, dayKeyOfISO } = await import("../lib/scheduleConstants.ts");
const { localISODate } = await import("../lib/dateUtils.ts");

const NOW = new Date("2026-12-14T10:00:00"); // Monday
const TODAY = localISODate(NOW);
const emptyDays = () => Object.fromEntries(DAYS.map((d) => [d, []]));
const base = () => ({ goals: [], plans: [], categories: [], activities: emptyDays(), progressTrackers: [], metricEntries: [], milestones: [], routines: [], rituals: [], ritualCompletions: [], notes: [], events: [], preferences: {} });
const dayOf = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return localISODate(d); };
const doneOn = (s, id, iso) => {
  const c = s.activities[dayKeyOfISO(iso)].find((t) => t.id === id);
  return c ? completionForDate(c, iso).completed : false;
};

test("the demo's routines read the same through the new view as from the old store", () => {
  const s = buildDemoSchedule(NOW);
  assert.ok(s.rituals.length > 0);
  const view = R.routineView(s);
  assert.equal(view.rituals.length, s.rituals.length);
  for (const old of s.rituals) {
    const now = view.rituals.find((r) => r.id === old.id);
    assert.ok(now, old.id);
    assert.equal(now.title, old.title);
    assert.equal(now.anyTime ?? false, old.anyTime ?? false, old.id);
    assert.equal(now.target, old.target);
    assert.equal(now.unit, old.unit);
    for (const upto of [TODAY, dayOf(TODAY, -1), dayOf(TODAY, -9)]) {
      const before = calculateRitualStats(old, s.ritualCompletions, upto);
      const after = calculateRitualStats(now, view.ritualCompletions, upto);
      assert.equal(after.streak, before.streak, `${old.id} streak @${upto}`);
      assert.equal(after.adherencePct, before.adherencePct, `${old.id} adherence @${upto}`);
      assert.deepEqual(after.dots, before.dots, `${old.id} dots @${upto}`);
    }
    for (let i = 0; i < 20; i++) {
      const iso = dayOf(TODAY, -i);
      const b = ritualDayProgress(old, s.ritualCompletions.filter((c) => c.ritualId === old.id && c.date === iso));
      const a = ritualDayProgress(now, view.ritualCompletions.filter((c) => c.ritualId === old.id && c.date === iso));
      assert.equal(a.complete, b.complete, `${old.id} complete ${iso}`);
      assert.equal(a.value, b.value, `${old.id} value ${iso}`);
    }
  }
});

function withRoutine(ritual) {
  const s = base();
  const out = migrateRitualsToRoutines({ rituals: [ritual], ritualCompletions: [], routines: [], activities: s.activities, milestones: [] }, TODAY, { startTime: "06:00 AM", endTime: "10:00 PM" });
  return { ...s, ...out };
}

test("logging up to the target makes the day done; undoing takes it back", () => {
  let s = withRoutine({ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 1000, unit: "ml" });
  s = R.logRoutineAmount("w", TODAY, 500, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), false);
  s = R.logRoutineAmount("w", TODAY, 500, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), true);
  const mon = s.activities.monday.find((t) => t.id === "w");
  assert.equal(mon.completed, true, "today's live flag follows");
  s = R.undoLastRoutineLog("w", TODAY, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), false);
  assert.equal(s.activities.monday.find((t) => t.id === "w").completed, undefined);
});

test("a past day's log lands on that weekday's copy", () => {
  let s = withRoutine({ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 300 });
  const fri = "2026-12-11";
  s = R.logRoutineAmount("w", fri, 300, NOW)(s);
  assert.equal(doneOn(s, "w", fri), true);
  assert.equal(s.activities.friday.find((t) => t.id === "w").completed, undefined, "a past day never sets live flags");
});

test("mark done records the rating, ticks every item, and unmark takes both back", () => {
  let s = withRoutine({ id: "am", title: "Morning", time: "06:00", trackingType: "checklist", steps: [{ id: "a", label: "Stretch" }, { id: "b", label: "Journal" }] });
  s = R.toggleRoutineStep("am", "a", TODAY, NOW)(s);
  s = R.markRoutineDone("am", TODAY, 70, NOW)(s);
  const view = R.routineView(s);
  const rows = view.ritualCompletions.filter((c) => c.date === TODAY);
  assert.equal(rows.find((c) => c.stepId === undefined && c.value === undefined).followed, 70);
  assert.deepEqual(s.activities.monday.find((t) => t.id === "am").completedSubtaskIds, ["a", "b"]);
  s = R.markRoutineDone("am", TODAY, 100, NOW)(s);
  assert.equal(R.routineView(s).ritualCompletions.filter((c) => c.date === TODAY && c.stepId === undefined).length, 1, "re-marking updates, never adds");
  s = R.unmarkRoutineDone("am", TODAY, NOW)(s);
  assert.equal(doneOn(s, "am", TODAY), false);
  assert.deepEqual(s.activities.monday.find((t) => t.id === "am").completedSubtaskIds, ["a"], "the item ticked by hand stays");
});

test("ticking every item makes the day done", () => {
  let s = withRoutine({ id: "am", title: "Morning", time: "06:00", trackingType: "checklist", steps: [{ id: "a", label: "x" }, { id: "b", label: "y" }] });
  s = R.toggleRoutineStep("am", "a", TODAY, NOW)(s);
  s = R.toggleRoutineStep("am", "b", TODAY, NOW)(s);
  assert.equal(doneOn(s, "am", TODAY), true);
  s = R.toggleRoutineStep("am", "b", TODAY, NOW)(s);
  assert.equal(doneOn(s, "am", TODAY), false);
});

test("the plain toggle marks a day and clears it", () => {
  let s = withRoutine({ id: "g", title: "Gym", time: "07:00" });
  s = R.toggleRoutineDay("g", TODAY, NOW)(s);
  assert.equal(doneOn(s, "g", TODAY), true);
  s = R.toggleRoutineDay("g", TODAY, NOW)(s);
  assert.equal(doneOn(s, "g", TODAY), false);
});

test("add, edit and delete a routine", () => {
  let id;
  let s = R.addRoutine({ title: "Read", time: "21:00", duration: 30, repeatDays: ["monday", "tuesday"], trackingType: "count", target: 20, unit: "pages", color: "sky" }, (x) => (id = x))(base());
  assert.deepEqual(R.daysOfTask(s, id), ["monday", "tuesday"]);
  assert.equal(s.routines.length, 1);
  assert.deepEqual(s.activities.monday[0].amount, { kind: "count", target: 20, unit: "pages" });
  s = R.logRoutineAmount(id, TODAY, 5, NOW)(s);

  s = R.updateRoutine(id, { title: "Read more", time: "21:00", repeatDays: ["tuesday", "wednesday"], color: "rose" })(s);
  assert.deepEqual(R.daysOfTask(s, id), ["tuesday", "wednesday"]);
  const tue = s.activities.tuesday.find((t) => t.id === id);
  assert.equal(tue.title, "Read more");
  assert.equal(tue.amount, undefined, "turning tracking off removes the amount");
  assert.equal(s.routines[0].title, "Read more");
  assert.equal(s.routines[0].color, "rose");
  assert.equal(R.taskHistory(s, id).filter((e) => e.completionType === "log").length, 1, "the dropped Monday's history moved, not lost");

  s = R.deleteRoutineTask(id)(s);
  assert.equal(R.daysOfTask(s, id).length, 0);
  assert.equal(s.routines.length, 0);
});

test("removing one logged entry by id", () => {
  let s = withRoutine({ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 500 });
  s = R.logRoutineAmount("w", TODAY, 500, NOW)(s);
  const id = R.taskHistory(s, "w").find((e) => e.completionType === "log").id;
  s = R.removeRoutineLog(id, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), false);
});

test("routineTitles maps live routines to their names and leaves archived ones out", async () => {
  const { routineTitles } = await import("@/lib/routines.ts");
  const titles = routineTitles([
    { id: "r1", title: "Morning routine" },
    { id: "r2", title: "Old", archived: true },
  ]);
  assert.equal(titles.get("r1"), "Morning routine");
  assert.equal(titles.has("r2"), false);
  assert.equal(routineTitles(undefined).size, 0);
});
