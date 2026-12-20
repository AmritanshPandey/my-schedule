/**
 * The drafted week (lib/weekDraft.ts): what each group offers and never
 * offers, and that any mix of ticks applies cleanly and undoes exactly.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/assistantSchedule.mjs"; // the .ts resolver
const W = await import("../packages/core/lib/weekDraft.ts");
const T = await import("../packages/core/lib/todaySuggestion.ts");
const { revertChange } = await import("../packages/core/lib/revertChange.ts");
const { analyzeExecution } = await import("../packages/core/lib/intelligence/patterns.ts");
const { selectWeekStatus } = await import("../packages/core/lib/overview.ts");
const { isTaskScheduledOn, resolveOccurrence } = await import("../packages/core/lib/taskOccurrence.ts");
const { parseTimeToMinutes, toScheduleDayMinutes } = await import("../packages/core/lib/timeUtils.ts");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const TODAY = "2026-09-19"; // a Saturday, so the draft is for Monday the 21st
const NOW = new Date(`${TODAY}T12:05:00`);
const MONDAY = "2026-09-21";
const plus = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekday = (iso) => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const ev = (id, iso, type) => ({ id: `${id}-${iso}`, taskId: id, completedAt: new Date(`${iso}T12:00:00`).toISOString(), completionType: type });
const clock = (m) => `${((Math.floor(m / 60) + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")} ${m % 1440 < 720 ? "AM" : "PM"}`;

function task(id, start, minutes, outcome, { days = DAYS, back = 70, ...rest } = {}) {
  const completionHistory = [];
  for (let n = 1; n <= back; n++) {
    const iso = plus(TODAY, -n);
    const type = days.includes(weekday(iso)) ? outcome(n, iso) : null;
    if (type) completionHistory.push(ev(id, iso, type));
  }
  return { id, title: id, startTime: clock(start), endTime: clock(start + minutes), planId: "p1", completionHistory, days, ...rest };
}
const once = (id, iso, start, minutes, rest = {}) => task(id, start, minutes, (_n, d) => (d === iso ? "missed" : null), { days: [weekday(iso)], recurrence: { type: "once", dateISO: iso }, ...rest });
const plan = (id) => ({ id, title: id, category: "fitness", emoji: "run", color: "emerald", items: [] });
function sched(tasks, preferences = {}, extra = {}) {
  const activities = Object.fromEntries(DAYS.map((d) => [d, []]));
  for (const { days, ...t } of tasks) for (const d of days) activities[d].push({ ...t });
  return {
    goals: [], goalConnections: [], categories: [], activities, plans: [plan("p1"), plan("p2")], progressTrackers: [], metricEntries: [], milestones: [],
    rituals: [], ritualCompletions: [], routines: [], notes: [], events: [], preferences: { dayStartTime: "5:00 AM", ...preferences }, ...extra,
  };
}
const week = (s, now = NOW) => total(W.dayMinutes(s, W.draftWeekFor(now).weekStart, now));
const total = (xs) => xs.reduce((a, b) => a + b, 0);
const ids = (d) => d.changes.map((c) => c.id);
const yes = () => "task", no = () => "missed";
const sometimes = (k) => (n) => (n % 10 < k ? "task" : "missed");

// 7h a week always done, and 7h asked for on top that mostly isn't.
const overfull = (extra = [], prefs, more) => sched([
  task("Walk", 480, 60, yes),
  task("Vocab", 600, 60, sometimes(5), { planId: "p2" }),
  ...extra,
], prefs, more);

test("which week: the next one from Friday, the rest of this one before that", () => {
  const on = (iso) => W.draftWeekFor(new Date(`${iso}T09:00:00`));
  for (const d of ["18", "19", "20"]) assert.deepEqual(on(`2026-09-${d}`), { weekStart: MONDAY, isNextWeek: true });
  for (const d of ["21", "24"]) assert.deepEqual(on(`2026-09-${d}`), { weekStart: MONDAY, isNextWeek: false });
});

test("left over: one-offs only, on the lightest day, in free time", () => {
  const s = sched([
    once("Book dentist", "2026-09-17", 1020, 30),
    task("Gym", 420, 60, no, { days: ["thursday"], back: 3 }),
    task("Shift", 480, 120, () => null, { days: DAYS.filter((d) => d !== "tuesday"), activeFrom: TODAY }),
  ]);
  const d = W.draftWeek(s, NOW);
  assert.deepEqual(ids(d), ["left:Book dentist|2026-09-17"]);
  assert.equal(W.sayPlacement(d.changes[0]), "Tue 5:00–5:30 PM");
  assert.equal(d.changes[0].reason, "Not done on Thursday");
  const after = W.acceptWeek(s, d, d.changes, NOW);
  const t = after.activities.tuesday.at(-1);
  assert.deepEqual([t.title, t.startTime, t.recurrence.dateISO], ["Book dentist", "05:00 PM", "2026-09-22"]);
});
test("left over: any-time tasks go to a day; one already put back is left alone; three at most", () => {
  const one = once("Buy paint", "2026-09-18", 480, 60, { allDay: true });
  const d = W.draftWeek(sched([one]), NOW);
  assert.equal(W.sayPlacement(d.changes[0]), "Mon, any time");
  const again = { ...once("Buy paint", "2026-09-18", 480, 60), id: "copy", days: ["wednesday"], recurrence: { type: "once", dateISO: "2026-09-23" }, completionHistory: [] };
  assert.equal(W.draftWeek(sched([one, again]), NOW).changes.length, 0);
  const many = W.draftWeek(sched([1, 2, 3, 4, 5].map((n) => once(`Job ${n}`, "2026-09-18", 480 + n * 60, 30))), NOW);
  assert.equal(many.changes.length, W.MAX_LEFT_OVER);
});
test("left over: a planned run's time counts as taken", () => {
  const run = { id: "r", planId: "p1", title: "Run", dateISO: MONDAY, startTime: "17:00", estimatedMinutes: 45, tasks: [], status: "planned", createdAt: "", updatedAt: "" };
  const s = sched([once("Call bank", "2026-09-18", 1020, 30)], {}, { sessions: [run] });
  assert.notEqual(W.draftWeek(s, NOW).changes[0].start, 1020);
});

test("lighter: skips what's finished least, down to the usual week, once", () => {
  const s = overfull();
  const d = W.draftWeek(s, NOW);
  assert.equal(d.planned, 14 * 60);
  assert.ok(d.usual < d.planned / 1.15);
  const cut = d.changes.find((c) => c.kind === "skip");
  assert.equal(cut.taskId, "Vocab");
  assert.match(cut.title, /^Skip Vocab, \w{3}/);
  assert.equal(cut.reason, "Done 14 of the last 28");
  const on = d.changes.filter((c) => c.on);
  const after = W.acceptWeek(s, d, on, NOW);
  assert.ok(week(after) <= d.usual * W.LIGHT_RATIO);
  assert.ok(week(after) > d.usual * W.LIGHT_RATIO - 60, "and no further");
  const nextWeek = (iso) => isTaskScheduledOn(after.activities[weekday(iso)].find((t) => t.id === "Vocab"), iso, true);
  assert.ok(cut.dates.every((iso) => !nextWeek(iso)));
  assert.ok(cut.dates.every((iso) => nextWeek(plus(iso, 7))), "back the week after");
});
test("lighter: never kept work, the only session, a near milestone, an already fine week, or with little history", () => {
  const cuts = (s) => W.draftWeek(s, NOW).changes.filter((c) => c.kind === "skip").map((c) => c.taskId);
  const full = (t) => [task("Walk", 480, 60, yes), task("New project", 900, 240, () => null, { days: DAYS.slice(0, 5), activeFrom: TODAY }), t];
  assert.deepEqual(cuts(sched(full(task("Read", 600, 60, sometimes(8))))), [], "kept 80% of the time");
  assert.deepEqual(cuts(sched(full(task("Class", 600, 60, sometimes(4), { days: ["monday"] })))), [], "the only session");
  assert.deepEqual(cuts(sched(full(task("Commute", 600, 60, sometimes(4), { taskType: "commitment" })))), [], "held time");
  const ms = { id: "m", planId: "p2", title: "Level 1", startDate: "2026-09-01", plannedDurationDays: 25, plannedEndDate: "2026-09-26", status: "active", linkedActivities: [], linkedTrackers: [] };
  assert.deepEqual(cuts(overfull([], {}, { milestones: [ms] })), []);
  assert.deepEqual(cuts(overfull([], {}, { milestones: [{ ...ms, plannedEndDate: "2026-11-30" }] })), ["Vocab"]);
  assert.deepEqual(cuts(sched([task("Walk", 480, 60, yes), task("Read", 600, 60, sometimes(8))])), []);
  const fresh = W.draftWeek(sched([task("Walk", 480, 60, yes, { back: 10 }), task("Vocab", 600, 60, sometimes(3), { back: 10 })]), NOW);
  assert.equal(fresh.usual, null);
  assert.ok(!fresh.changes.some((c) => c.kind === "skip"));
});

const slipping = (n) => (n > 22 ? "task" : "missed");
test("better times and pause: what Insights would suggest, said for the week", () => {
  const s = sched([task("Walk", 840, 30, yes), task("Gym", 420, 60, slipping)]);
  const gym = W.draftWeek(s, NOW).changes.find((c) => c.group === "better_times");
  assert.match(gym.title, /^Gym (to|down to) .*, every time it repeats$/);
  const q = sched([task("Walk", 840, 30, yes), task("Vocab", 900, 20, (n) => (n > 14 ? "task" : "missed"), { planId: "p2" })]);
  const d = W.draftWeek(q, NOW);
  const pause = d.changes.find((c) => c.group === "pause");
  assert.equal(pause.title, "Pause p2");
  assert.ok(!d.changes.some((c) => c.kind === "skip" && c.taskId === "Vocab"), "one change per subject");
  assert.equal(W.acceptWeek(q, d, [pause], NOW).plans[1].status, "paused");
});

test("time off: nothing placed or cut there; a whole week off has no draft", () => {
  const s = overfull([once("Book dentist", "2026-09-17", 1020, 30)], { vacations: [{ id: "v", startISO: MONDAY, endISO: "2026-09-23" }] });
  const d = W.draftWeek(s, NOW);
  assert.ok(d.dates.every((iso) => iso > "2026-09-23"));
  assert.ok(d.changes.every((c) => (c.kind === "place" ? d.dates.includes(c.dateISO) : c.kind !== "skip" || c.dates.every((x) => d.dates.includes(x)))));
  const off = overfull([], { vacations: [{ id: "v", startISO: MONDAY, endISO: "2026-09-27" }] });
  assert.deepEqual(W.draftWeek(off, NOW).changes, []);
});
test("midweek: only days ahead change, and what's done counts", () => {
  const now = new Date("2026-09-23T10:00:00");
  const s = overfull();
  for (const d of ["monday", "tuesday"]) for (const t of s.activities[d]) if (t.id === "Walk") t.completionHistory = [...t.completionHistory, ev("Walk", d === "monday" ? MONDAY : "2026-09-22", "task")];
  const d = W.draftWeek(s, now);
  assert.equal(d.isNextWeek, false);
  assert.deepEqual(d.dates, ["2026-09-24", "2026-09-25", "2026-09-26", "2026-09-27"]);
  assert.equal(d.planned, 2 * 60 + 5 * 120);
});

test("answered: hidden for that week only, and what's unticked stays quiet", () => {
  const s = sched([task("Walk", 840, 30, yes), task("Gym", 420, 60, slipping), once("Book dentist", "2026-09-18", 1020, 30)]);
  const d = W.draftWeek(s, NOW);
  const after = W.acceptWeek(s, d, [], NOW);
  assert.deepEqual(after.activities, s.activities);
  assert.ok(W.isWeekAnswered(after, MONDAY) && !W.isWeekAnswered(after, "2026-09-28"));
  for (const day of [TODAY, "2026-09-22"]) {
    const now = new Date(`${day}T12:05:00`);
    assert.equal(T.pickTodaySuggestion(after, now), null, `quiet on Today, ${day}`);
    assert.ok(!analyzeExecution(after, now).insights.some((i) => i.subjectId === "Gym"), `quiet in Insights, ${day}`);
  }
  assert.deepEqual(T.noticesOnToday(sched([]), NOW), []);
  const lone = sched([once("Book dentist", "2026-09-18", 1020, 30)]);
  assert.deepEqual(T.noticesOnToday(W.acceptWeek(lone, W.draftWeek(lone, NOW), [], NOW), NOW), [`catchup:${TODAY}`]);
  assert.ok(W.isWeekAnswered(W.declineWeek(s, MONDAY, NOW), MONDAY));
});
test("a chosen time says what it runs into", () => {
  const s = sched([once("Book dentist", "2026-09-17", 1020, 30), task("Dinner", 1080, 60, () => null, { activeFrom: TODAY })]);
  const c = W.draftWeek(s, NOW).changes[0];
  assert.equal(W.placementClash(s, c), null);
  assert.equal(W.placementClash(s, { ...c, start: 1095 }), "Overlaps Dinner");
});

test("plan my week, and only that", () => {
  for (const t of ["plan my week", "Plan next week", "can you plan my week?", "please draft my next week", "organise the week", "Help me plan my week.", "let's plan the week ahead", "sort out my week", "plan the rest of my week", "look over next week"]) assert.ok(W.asksForWeekPlan(t), t);
  for (const t of ["plan next week's trip", "plan my week of meals", "gym next week", "how was my week", "plan a marathon", "move gym to next week", "plan my weekend", "run every week"]) assert.ok(!W.asksForWeekPlan(t), t);
});
test("nothing to change says so plainly", () => {
  assert.equal(W.weekIsFine(W.draftWeek(sched([task("Walk", 480, 60, yes)]), NOW)), "Next week looks fine as it is: 7h planned, about what you usually finish.");
  assert.match(W.weekIsFine(W.draftWeek(sched([]), NOW)), /^Next week has nothing planned yet/);
});

test("this week's count ignores next week's one-offs and skipped sessions", () => {
  const s = overfull([once("Book dentist", "2026-09-17", 1020, 30)]);
  const counts = (x, today) => selectWeekStatus(x, today).days.map((d) => d.total);
  const d = W.draftWeek(s, NOW);
  const after = W.acceptWeek(s, d, d.changes.filter((c) => c.on), NOW);
  assert.deepEqual(counts(after, TODAY), counts(s, TODAY));
  const cut = d.changes.find((c) => c.kind === "skip"), put = d.changes.find((c) => c.kind === "place");
  const next = counts(after, MONDAY);
  DAYS.forEach((_, i) => {
    const iso = plus(MONDAY, i);
    assert.equal(next[i], 2 - (cut.dates.includes(iso) ? 1 : 0) + (put.dateISO === iso ? 1 : 0), iso);
  });
});

// ── Any week, any ticks ──────────────────────────────────────────────────────

function rng(seed) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}
/** Pairs of tasks that overlap on each date of the fortnight ahead. */
function overlaps(s) {
  const out = new Set();
  for (let n = 0; n < 16; n++) {
    const iso = plus(TODAY, n);
    const on = s.activities[weekday(iso)].filter((t) => isTaskScheduledOn(t, iso, true, s.preferences?.startDate)).map((t) => resolveOccurrence(t, iso)).filter((t) => !t.allDay)
      .map((t) => ({ k: `${t.title}`, a: toScheduleDayMinutes(parseTimeToMinutes(t.startTime)), m: (parseTimeToMinutes(t.endTime) - parseTimeToMinutes(t.startTime) + 1440) % 1440 }));
    on.forEach((x, i) => on.slice(i + 1).forEach((y) => { if (x.a < y.a + y.m && y.a < x.a + x.m) out.add(`${iso} ${[x.k, y.k].sort()}`); }));
  }
  return out;
}
test("generated weeks: no new overlap, nothing in the past touched, honest totals, exact Undo", () => {
  const seen = {};
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed);
    const pick = (xs) => xs[Math.floor(r() * xs.length)];
    const tasks = Array.from({ length: 3 + Math.floor(r() * 10) }, (_, k) => {
      const start = 360 + Math.floor(r() * 56) * 15, minutes = pick([15, 30, 45, 60, 90, 120]);
      if (r() < 0.3) return once(`Once ${k}`, plus(TODAY, -1 - Math.floor(r() * 6)), start, minutes, r() < 0.2 ? { allDay: true } : {});
      const rate = r(), late = r() < 0.4;
      return task(`Task ${k}`, start, minutes, (n) => ((n * 7919 + k * 31 + seed) % 100 < (late && n < 20 ? 10 : rate * 100) ? "task" : "missed"), { days: DAYS.filter(() => r() < 0.7).concat("monday").filter((d, i, a) => a.indexOf(d) === i), planId: pick(["p1", "p2", ""]) });
    });
    const s = sched(tasks, r() < 0.2 ? { vacations: [{ id: "v", startISO: "2026-09-22", endISO: "2026-09-23" }] } : {});
    const copy = structuredClone(s);
    const d = W.draftWeek(s, NOW);
    for (const c of d.changes) seen[c.group] = (seen[c.group] ?? 0) + 1;
    assert.ok(d.changes.length <= W.MAX_CHANGES, `seed ${seed}`);
    assert.equal(new Set(ids(d)).size, d.changes.length);
    const before = overlaps(s);
    for (const ticked of [d.changes.filter((c) => c.on), d.changes, d.changes.filter(() => r() < 0.5), ...d.changes.map((c) => [c])]) {
      const after = W.acceptWeek(s, d, ticked, NOW);
      for (const o of overlaps(after)) assert.ok(before.has(o), `seed ${seed}: new overlap ${o} from ${ticked.map((c) => c.title)}`);
      assert.equal(week(after), week(W.applyWeek(s, ticked, NOW)));
      for (const day of DAYS) for (const t of s.activities[day]) assert.deepEqual(after.activities[day].find((x) => x.id === t.id).completionHistory, t.completionHistory);
      for (const c of ticked) if (c.kind === "skip") assert.ok(c.dates.every((iso) => iso > TODAY && d.dates.includes(iso)));
      assert.deepEqual(revertChange(after, s, after), s, `seed ${seed}: undo`);
    }
    assert.deepEqual(s, copy);
  }
  console.log("# generated:", JSON.stringify(seen));
  assert.ok(["left_over", "lighter", "better_times"].every((g) => seen[g] > 20));
});
test("a year of history drafts quickly", () => {
  const runs = [1, 2, 3].map(() => {
    const s = sched(Array.from({ length: 25 }, (_, k) => task(`T${k}`, 300 + k * 30, 20, (n) => ((n * 7 + k) % 5 > k % 4 ? "task" : "missed"), { back: 365 })));
    const t0 = performance.now();
    W.draftWeek(s, NOW);
    return performance.now() - t0;
  });
  console.log(`# a year: ${runs.map((x) => x.toFixed(0)).join(", ")} ms`);
  // Looser on GitHub, whose machines are about 6x slower than a Mac.
  const best = Math.min(...runs);
  assert.ok(best < (process.env.CI ? 900 : 150), `${best.toFixed(0)} ms`);
});
