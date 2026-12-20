/**
 * The one suggestion at the top of Today (lib/todaySuggestion.ts): when each
 * kind appears and doesn't, one a day, accept, Undo, dismiss, and staying true.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/assistantSchedule.mjs"; // the .ts resolver
const T = await import("../packages/core/lib/todaySuggestion.ts");
const { revertChange } = await import("../packages/core/lib/revertChange.ts");
const { pickNotice } = await import("../packages/core/lib/ai/assistantNotice.ts");
const { buildDemoSchedule } = await import("../packages/core/lib/demoData.ts");
const { isTaskScheduledOn, resolveOccurrence } = await import("../packages/core/lib/taskOccurrence.ts");
const { applySuggestion } = await import("../packages/core/lib/intelligence/suggestions.ts");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const TODAY = "2026-09-19"; // a Saturday
const at = (hhmm) => new Date(`${TODAY}T${hhmm}:00`);
const NOON = at("12:05");
const weekday = (iso) => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const ago = (n) => {
  const d = new Date(`${TODAY}T12:00:00`);
  d.setDate(d.getDate() - n);
  return d.toISOString().slice(0, 10);
};
const ev = (id, iso, type) => ({ id: `${id}-${iso}-${type}`, taskId: id, completedAt: new Date(`${iso}T12:00:00`).toISOString(), completionType: type });

/** A task on `days`, with each past day's outcome from `outcome(daysAgo)`. */
function task(id, startTime, endTime, outcome = () => null, { days = DAYS, back = 28, ...rest } = {}) {
  const completionHistory = [];
  for (let n = 1; n <= back; n++) {
    const type = days.includes(weekday(ago(n))) ? outcome(n) : null;
    if (type) completionHistory.push(ev(id, ago(n), type));
  }
  return { id, title: id, startTime, endTime, planId: "p1", completionHistory, days, ...rest };
}
const plan = (id, title) => ({ id, title, category: "fitness", emoji: "run", color: "emerald", items: [] });
function sched(tasks, preferences = {}, extra = {}) {
  const activities = Object.fromEntries(DAYS.map((d) => [d, []]));
  for (const { days, ...t } of tasks) for (const d of days) activities[d].push({ ...t });
  return {
    goals: [], goalConnections: [], categories: [], activities, plans: [plan("p1", "Fitness"), plan("p2", "Spanish")],
    progressTrackers: [], metricEntries: [], milestones: [], rituals: [], ritualCompletions: [], routines: [], notes: [], events: [],
    preferences: { dayStartTime: "5:00 AM", ...preferences }, ...extra,
  };
}
const todays = (s) => (s.activities.saturday ?? []).filter((t) => isTaskScheduledOn(t, TODAY, true)).map((t) => resolveOccurrence(t, TODAY));
const timeToday = (s, id) => todays(s).find((t) => t.id === id)?.startTime;

/** Accepting changes something, leaves the original alone, and Undo puts it all back. */
function accept(s, now = NOON) {
  const copy = structuredClone(s);
  const pick = T.pickTodaySuggestion(s, now);
  assert.ok(pick, "has a suggestion");
  assert.ok(T.isSuggestionCurrent(s, pick, now));
  const next = T.acceptSuggestion(s, pick, now);
  assert.notEqual(next, s);
  assert.deepEqual(s, copy);
  assert.equal(T.pickTodaySuggestion(next, now), null, "one a day");
  assert.equal(T.isSuggestionCurrent(next, pick, now), false);
  const back = revertChange(next, s, next);
  assert.deepEqual(back, s);
  assert.equal(T.pickTodaySuggestion(back, now)?.id, pick.id, "Undo brings it back");
  return { pick, next };
}

// ── 1. A bad time today ──────────────────────────────────────────────────────

// Evenings about 1 in 4, afternoons every time. No task is bad enough alone to be "slipping".
const evening = (n) => (n % 2 ? "missed" : "task");
const badEvenings = () => sched([
  task("Walk", "2:00 PM", "2:30 PM", () => "task"),
  task("Deep work", "7:00 PM", "8:00 PM", evening),
]);

test("bad time: moves today only, to a free time in the better band", () => {
  const { pick, next } = accept(badEvenings());
  assert.equal(pick.id, "slot:Deep work");
  assert.equal(pick.title, "Deep work is at 7:00 PM");
  assert.equal(pick.change, "Move it to 1:00–2:00 PM, today only");
  assert.equal(pick.reason, "You finish 50% of what you plan in the evening, 100% in the afternoon");
  assert.equal(pick.label, "Move to 1:00 PM");
  assert.equal(timeToday(next, "Deep work"), "01:00 PM");
  assert.ok(DAYS.every((d) => next.activities[d].find((t) => t.id === "Deep work").startTime === "7:00 PM"), "the repeat keeps its time");
});
test("bad time: never a time that's taken", () => {
  const s = sched([
    task("Walk", "12:00 PM", "2:30 PM", () => "task"),
    task("Deep work", "7:00 PM", "8:00 PM", evening),
  ]);
  assert.equal(T.pickTodaySuggestion(s, NOON).label, "Move to 2:30 PM");
});
test("bad time: nothing once the better part of the day has gone, or the task has started", () => {
  assert.equal(T.pickTodaySuggestion(badEvenings(), at("16:30")), null);
  assert.equal(T.pickTodaySuggestion(badEvenings(), at("19:10")), null);
});
test("bad time: a time set just for today is left alone", () => {
  const s = badEvenings();
  const t = s.activities.saturday.find((x) => x.id === "Deep work");
  t.exceptions = { [TODAY]: { startTime: "8:00 PM", endTime: "9:00 PM" } };
  assert.equal(T.pickTodaySuggestion(s, NOON), null);
});

// ── 2. Something missed ──────────────────────────────────────────────────────

const friday = { days: ["friday"], back: 1 };
const missed = (extra = {}) => sched([task("Easy run", "5:00 PM", "5:45 PM", () => "missed", { ...friday, ...extra })]);

test("missed: offered today at its usual time, as one extra session", () => {
  const { pick, next } = accept(missed());
  assert.deepEqual([pick.title, pick.change, pick.reason, pick.label], ["Easy run slipped yesterday", "Do it today, 5:00–5:45 PM", "You're free then", "Do it today"]);
  assert.equal(pick.edit.kind, "missed");
  assert.equal(todays(next).length, 1);
  assert.equal(todays(next)[0].endTime, "05:45 PM");
});
test("missed: the first free time when the usual one is taken or past", () => {
  const s = missed();
  s.activities.saturday.push(resolveOccurrence({ id: "x", title: "Dinner", startTime: "4:30 PM", endTime: "6:00 PM", planId: "p1" }, TODAY));
  assert.equal(T.pickTodaySuggestion(s, NOON).change, "Do it today, 12:30–1:15 PM");
  assert.equal(T.pickTodaySuggestion(missed(), at("18:00")).change, "Do it today, 6:15–7:00 PM");
  assert.equal(T.pickTodaySuggestion(missed(), at("21:00")), null, "too late today");
});
test("missed: not if it's already on today, long ago, any-time, or paused", () => {
  assert.equal(T.pickTodaySuggestion(sched([task("Easy run", "5:00 PM", "5:45 PM", () => "missed", { days: ["friday", "saturday"], back: 1 })]), NOON), null);
  assert.equal(T.pickTodaySuggestion(sched([task("Easy run", "5:00 PM", "5:45 PM", () => "missed", { days: ["tuesday"], back: 4 })]), NOON), null);
  assert.equal(T.pickTodaySuggestion(missed({ allDay: true }), NOON), null);
  const s = missed();
  s.plans[0].status = "paused";
  assert.equal(T.pickTodaySuggestion(s, NOON), null);
});
test("missed: not on a day already fuller than usual", () => {
  // Saturdays usually finish 30 minutes; this one already asks for two hours.
  const s = sched([
    task("Easy run", "5:00 PM", "5:45 PM", () => "missed", friday),
    task("Stretch", "8:00 AM", "8:30 AM", () => "task", { days: ["saturday"], back: 60 }),
    task("Paint", "9:00 AM", "10:30 AM", () => null, { days: ["saturday"], activeFrom: TODAY }),
  ]);
  assert.equal(T.pickTodaySuggestion(s, NOON), null);
});
test("missed: ✕ hides that miss for good, and only from Today", () => {
  const s = missed();
  const next = T.dismissSuggestion(s, T.pickTodaySuggestion(s, NOON), NOON);
  assert.deepEqual(next.activities, s.activities);
  assert.equal(next.preferences.acknowledgedMisses, undefined, "still in Needs attention");
  assert.equal(T.pickTodaySuggestion(next, NOON), null);
  assert.equal(T.pickTodaySuggestion(next, new Date("2026-09-20T12:05:00")), null, "nor tomorrow");
  assert.ok(T.pickTodaySuggestion(s, new Date("2026-09-20T12:05:00")), "which would have offered it");
});

// ── 3 and 4. Lasting fixes ───────────────────────────────────────────────────

const slipping = (n) => (n > 22 ? "task" : "missed");

test("slipping: shorter every time it repeats, ✕ lasts the week", () => {
  const s = sched([task("Gym", "7:00 AM", "8:30 AM", slipping)]);
  const { pick, next } = accept(s);
  assert.match(pick.title, /Gym keeps slipping/);
  assert.match(pick.change, /^Shorten it to .*, every time it repeats$/);
  assert.ok(DAYS.every((d) => next.activities[d][0].endTime !== "8:30 AM"));
  const no = T.dismissSuggestion(s, pick, NOON);
  assert.equal(T.pickTodaySuggestion(no, new Date("2026-09-20T12:05:00")), null);
});
test("slipping beats moving today only, for the same task", () => {
  const s = sched([task("Walk", "2:00 PM", "2:30 PM", () => "task"), task("Deep work", "7:00 PM", "8:00 PM", slipping)]);
  const { pick } = accept(s);
  assert.equal(pick.apply.kind, "insight");
  assert.match(pick.change, /every time it repeats/);
});
test("quiet plan: pause it, nothing deleted", () => {
  const quiet = (n) => (n > 14 ? "task" : "missed");
  const s = sched([task("Walk", "2:00 PM", "2:30 PM", () => "task"), task("Vocab", "3:00 PM", "3:20 PM", quiet, { planId: "p2" })]);
  const { pick, next } = accept(s);
  assert.deepEqual([pick.label, pick.edit], ["Pause plan", { kind: "plan", planId: "p2" }]);
  assert.equal(next.plans[1].status, "paused");
  assert.deepEqual(next.activities, s.activities);
});

// ── Rules ────────────────────────────────────────────────────────────────────

test("nothing to change, time off, or before tracking starts: no card", () => {
  assert.equal(T.pickTodaySuggestion(sched([]), NOON), null);
  assert.equal(T.pickTodaySuggestion(sched([task("Walk", "2:00 PM", "2:30 PM", () => "task")]), NOON), null);
  const off = missed();
  off.preferences.vacations = [{ id: "v", startISO: TODAY, endISO: TODAY }];
  assert.equal(T.pickTodaySuggestion(off, NOON), null);
});
test("one a day, then the next one", () => {
  const s = missed();
  s.activities.friday.push({ id: "Read", title: "Read", startTime: "8:00 PM", endTime: "8:30 PM", planId: "p1", completionHistory: [ev("Read", ago(1), "missed")] });
  const first = T.pickTodaySuggestion(s, NOON);
  const next = T.dismissSuggestion(s, first, NOON);
  assert.equal(T.pickTodaySuggestion(next, NOON), null);
  const second = T.pickTodaySuggestion(next, new Date("2026-09-20T12:05:00"));
  assert.ok(second && second.id !== first.id);
});
test("a suggestion that no longer holds isn't applied", () => {
  const s = missed();
  const pick = T.pickTodaySuggestion(s, NOON);
  const taken = structuredClone(s);
  taken.activities.saturday.push({ id: "x", title: "Dinner", startTime: "5:30 PM", endTime: "6:00 PM", planId: "p1" });
  assert.equal(T.acceptSuggestion(taken, pick, NOON), taken);
  const gone = structuredClone(s);
  gone.activities.friday = [];
  assert.equal(T.acceptSuggestion(gone, pick, NOON), gone);
  assert.equal(T.acceptSuggestion(s, pick, at("17:01")), s, "the time has passed");

  const slot = badEvenings();
  const move = T.pickTodaySuggestion(slot, NOON);
  const done = structuredClone(slot);
  done.activities.saturday.find((t) => t.id === "Deep work").completed = true;
  assert.equal(T.acceptSuggestion(done, move, NOON), done);

  const gym = sched([task("Gym", "7:00 AM", "8:30 AM", slipping)]);
  const fix = T.pickTodaySuggestion(gym, NOON);
  const fixed = applySuggestion(gym, fix.apply.insight, TODAY);
  assert.equal(T.isSuggestionCurrent(fixed, fix, NOON), false);
});
test("Undo keeps what was changed elsewhere since", () => {
  const s = sched([task("Walk", "2:00 PM", "2:30 PM", () => "task"), task("Deep work", "7:00 PM", "8:00 PM", evening)]);
  const after = T.acceptSuggestion(s, T.pickTodaySuggestion(s, NOON), NOON);
  const later = structuredClone(after);
  later.activities.saturday = after.activities.saturday.map((t) => (t.id === "Walk" ? { ...t, completed: true } : t));
  later.activities.saturday.push({ id: "new", title: "New", startTime: "9:00 PM", endTime: "9:30 PM" });
  later.notes = [{ id: "n" }];
  const back = revertChange(later, s, after);
  assert.equal(timeToday(back, "Deep work"), "7:00 PM");
  assert.equal(back.activities.saturday.find((t) => t.id === "Walk").completed, true);
  assert.ok(back.activities.saturday.some((t) => t.id === "new"));
  assert.equal(back.notes.length, 1);
});
test("the Assistant doesn't open with what Today shows or had answered", () => {
  const s = sched([task("Gym", "7:00 AM", "8:30 AM", slipping)]);
  assert.match(pickNotice(s, NOON).id, /^insight:chronic_miss/);
  assert.doesNotMatch(pickNotice(s, NOON, T.noticesOnToday(s, NOON))?.id ?? "", /chronic_miss/);
  const quiet = sched([task("Walk", "2:00 PM", "2:30 PM", () => "task"), task("Vocab", "3:00 PM", "3:20 PM", (n) => (n > 14 ? "task" : "missed"), { planId: "p2" })]);
  assert.deepEqual(T.noticesOnToday(quiet, NOON), ["insight:stalled_plan:p2", `catchup:${TODAY}`], "not 'make it up' beside 'pause it'");
  quiet.activities.friday.push({ id: "Read", title: "Read", startTime: "8:00 PM", endTime: "8:30 PM", planId: "p1", completionHistory: [ev("Read", ago(1), "missed")] });
  assert.ok(!T.noticesOnToday(quiet, NOON).includes(`catchup:${TODAY}`), "something else was missed too");
  const m = missed();
  assert.deepEqual(T.noticesOnToday(m, NOON), [`catchup:${TODAY}`]);
  assert.deepEqual(T.noticesOnToday(T.dismissSuggestion(m, T.pickTodaySuggestion(m, NOON), NOON), NOON), [`catchup:${TODAY}`]);
  assert.deepEqual(T.noticesOnToday(sched([]), NOON), []);
});
// GitHub's machines are about 6x slower than a Mac. A lost date index costs 8x or more, so both limits still catch it.
const limit = (ms) => (process.env.CI ? ms * 6 : ms);
test("a year of history on 25 daily tasks stays quick", () => {
  const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${m < 720 ? "AM" : "PM"}`;
  const build = () => sched(Array.from({ length: 25 }, (_, k) => task(`T${k}`, clock(300 + k * 30), clock(320 + k * 30), (n) => ((n * 7 + k) % 5 ? "task" : "missed"), { back: 365 })));
  const runs = [1, 2, 3].map(() => {
    const s = build();
    const t0 = performance.now();
    T.pickTodaySuggestion(s, NOON);
    return performance.now() - t0;
  });
  console.log(`# a year: ${runs.map((r) => r.toFixed(0)).join(", ")} ms`);
  const best = Math.min(...runs);
  assert.ok(best < limit(150), `${best.toFixed(0)} ms`); // it was ~300 on a Mac before dates were indexed
});
test("demo data at any hour: whatever is offered can be accepted and undone, quickly", () => {
  let slowest = 0;
  const kinds = new Set();
  for (let day = 0; day < 7; day++) for (const hour of [0, 6, 9, 13, 17, 20, 23]) {
    const now = new Date(2026, 8, 14 + day, hour, 10);
    const s = buildDemoSchedule(now);
    const t0 = performance.now();
    const pick = T.pickTodaySuggestion(s, now);
    if (day || hour > 6) slowest = Math.max(slowest, performance.now() - t0);
    if (!pick) continue;
    kinds.add(pick.id.split(":")[0]);
    accept(s, now);
  }
  console.log(`# demo: slowest pick ${slowest.toFixed(1)} ms, kinds: ${[...kinds].join(", ")}`);
  assert.ok(slowest < limit(250), `${slowest.toFixed(0)} ms`);
});
