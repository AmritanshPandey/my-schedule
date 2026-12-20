/**
 * The worker's reminders against the app's. `appReminders` runs core the way a
 * device does; the literal expectations are there so that a rule both sides
 * share still has to be right.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { appReminders, everyDay, plan, rawSchedule, task } from "./helpers.mjs";

const { computeDueReminders } = await import("../src/reminders.ts");
const { buildDemoSchedule } = await import("@planr/core/lib/demoData");

const SETTINGS = { enabled: true, tasks: true, rituals: true, streakNudge: true, nudgeTime: "19:00", leadMinutes: 0, endingSoon: true };
const DAY = 24 * 60;
const strip = (due) => due.map(({ tag, title, body }) => ({ tag, title, body }));
const worker = (raw, tz, at, { settings = SETTINGS, window } = {}) => computeDueReminders(raw, settings, tz, new Date(at), window);

/** The worker's answer, checked against the app's. */
function both(raw, tz, at, { settings = SETTINGS, window = 3 } = {}) {
  const before = JSON.stringify(raw);
  const due = strip(worker(raw, tz, at, { settings, window }));
  assert.equal(JSON.stringify(raw), before, "the stored data is left as it was");
  assert.deepEqual(due, appReminders(raw, settings, tz, new Date(at), window));
  return due;
}
const tags = (due) => due.map((r) => r.tag);

// Monday 21 Sep 2026.
const D = "2026-09-21";
const event = (id, at, over = {}) => ({ id, taskId: id, completedAt: at, completionType: "task", ...over });
const mixed = () => rawSchedule({
  preferences: { dayStartTime: "06:00" },
  plans: [plan("p-run"), plan("p-paused", { status: "paused" }), plan("p-done", { status: "completed" }), plan("p-conv", { endDate: undefined, convertedToRoutineId: "rt_p-conv" })],
  routines: [{ id: "rt_water", title: "Morning" }, { id: "rt_p-conv", title: "Old plan" }, { id: "rt_gone", title: "Archived", archived: true }],
  sessions: [{ id: "s1", planId: "p-run", dateISO: D, title: "Easy run", startTime: "05:30", status: "planned", createdAt: `${D}T00:00:00Z`, updatedAt: `${D}T00:00:00Z`,
    tasks: [{ id: "s1-easy", kind: "distance", title: "Easy", plan: { distanceM: 5000 } }] }],
  activities: { monday: [
    task("plain", "7:00 AM", { endTime: "8:00 AM", planId: "p-run" }),
    task("water", "6:30 AM", { routineId: "rt_water" }),
    task("water-done", "6:40 AM", { routineId: "rt_water", completed: true, completedAt: `${D}T05:00:00Z`, completionHistory: [event("water-done", `${D}T05:00:00Z`)] }),
    task("water-archived", "6:45 AM", { routineId: "rt_gone" }),
    task("converted", "7:30 AM", { routineId: "rt_p-conv", reminderLeadMinutes: 10 }),
    task("paused", "9:00 AM", { planId: "p-paused" }),
    task("completed-plan", "9:05 AM", { planId: "p-done" }),
    task("all-day", "6:00 AM", { endTime: "10:00 PM", allDay: true }),
    task("third-day", "10:00 AM", { recurrence: { type: "daily", interval: 3, anchorISO: "2026-09-18" } }),
    task("third-day-off", "10:05 AM", { recurrence: { type: "daily", interval: 3, anchorISO: "2026-09-19" } }),
    task("monthly", "10:10 AM", { recurrence: { type: "monthly", dayOfMonth: 21, anchorISO: "2026-08-01" } }),
    task("monthly-off", "10:15 AM", { recurrence: { type: "monthly", dayOfMonth: 22, anchorISO: "2026-08-01" } }),
    task("fortnight", "10:20 AM", { recurrence: { type: "weekly", interval: 2, anchorISO: "2026-09-07" } }),
    task("fortnight-off", "10:25 AM", { recurrence: { type: "weekly", interval: 2, anchorISO: "2026-09-14" } }),
    task("once", "10:30 AM", { recurrence: { type: "once", dateISO: D } }),
    task("once-off", "10:35 AM", { recurrence: { type: "once", dateISO: "2026-09-28" } }),
    task("skipped", "11:00 AM", { exceptions: { [D]: { skipped: true } } }),
    task("moved", "11:05 AM", { exceptions: { [D]: { startTime: "11:30 AM", endTime: "11:30 AM", title: "Moved today" } } }),
    task("done", "12:00 PM", { completed: true, completedAt: `${D}T05:00:00Z`, completionHistory: [event("done", `${D}T05:00:00Z`)] }),
    task("missed", "12:05 PM", { missed: true, missedAt: `${D}T05:00:00Z`, completionHistory: [event("missed", `${D}T05:00:00Z`, { completionType: "missed" })] }),
    task("done-last-week", "12:10 PM", { completed: true, completedAt: "2026-09-14T12:00:00Z" }),
    task("lead", "1:00 PM", { reminderLeadMinutes: 15 }),
    task("twice", "2:00 PM", { slots: [{ startTime: "2:00 PM", endTime: "2:00 PM" }, { startTime: "4:00 PM", endTime: "4:00 PM" }] }),
    task("held", "5:00 PM", { endTime: "6:00 PM", taskType: "commitment" }),
    task("not-yet", "5:30 PM", { activeFrom: "2026-10-01" }),
  ] },
});

test("a mixed day rings exactly what the app rings", () => {
  const due = both(mixed(), "UTC", `${D}T23:59:00Z`, { window: DAY });
  assert.deepEqual(due.map((r) => [r.tag.replace("planr-", "").replace(`-${D}`, ""), r.title, r.body]), [
    ["session-s1", "Easy run", "Starts now · 5:30 AM · 5 km easy"],
    ["task-all-day-0", "all-day", "All day"],
    ["ritual-water", "water", "Routine · 6:30 AM"],
    ["task-plain-0", "plain", "Starts now · 7:00 AM"],
    ["task-converted-0", "converted", "In 10 min · 7:30 AM"],
    ["task-end-plain-0", "plain", "Ends in 5 min · 8:00 AM"],
    ["task-third-day-0", "third-day", "Starts now · 10:00 AM"],
    ["task-monthly-0", "monthly", "Starts now · 10:10 AM"],
    ["task-fortnight-0", "fortnight", "Starts now · 10:20 AM"],
    ["task-once-0", "once", "Starts now · 10:30 AM"],
    ["task-moved-0", "Moved today", "Starts now · 11:30 AM"],
    ["task-done-last-week-0", "done-last-week", "Starts now · 12:10 PM"],
    ["task-lead-0", "lead", "In 15 min · 1:00 PM"],
    ["task-twice-0", "twice", "Starts now · 2:00 PM"],
    ["task-twice-1", "twice", "Starts now · 4:00 PM"],
    ["task-held-0", "held", "Starts now · 5:00 PM"],
    ["nudge", "13 tasks still open", "Close the loop before the day ends."],
  ]);
});

test("run every minute, each reminder of the day falls due in its own three minutes", () => {
  const raw = mixed();
  const seen = new Map();
  for (let m = 5 * 60; m < 20 * 60; m++) {
    const at = new Date(Date.UTC(2026, 8, 21, 0, m, 4));
    for (const r of worker(raw, "UTC", at)) seen.set(r.tag, (seen.get(r.tag) ?? 0) + 1);
  }
  assert.deepEqual([...seen.keys()], tags(worker(raw, "UTC", `${D}T23:59:00Z`, { window: DAY })));
  assert.deepEqual(new Set(seen.values()), new Set([3]));
  assert.deepEqual(both(raw, "UTC", `${D}T07:02:59Z`).map((r) => r.tag), [`planr-task-plain-${D}-0`]);
  assert.deepEqual(both(raw, "UTC", `${D}T07:03:00Z`), []);
  assert.deepEqual(both(raw, "UTC", `${D}T06:59:59Z`), []);
});

test("each setting turns off its own reminders, and missing settings take the app's defaults", () => {
  const at = `${D}T23:59:00Z`;
  for (const patch of [{ tasks: false }, { rituals: false }, { streakNudge: false }, { endingSoon: false }, { leadMinutes: 30 }, { nudgeTime: "20:15" }]) {
    both(mixed(), "UTC", at, { settings: { ...SETTINGS, ...patch }, window: DAY });
  }
  const due = both(mixed(), "UTC", at, { settings: { enabled: true }, window: DAY });
  assert.ok(tags(due).includes(`planr-nudge-${D}`));
  assert.deepEqual(worker(mixed(), "UTC", at, { settings: { ...SETTINGS, enabled: false }, window: DAY }), []);
});

test("nothing rings on a vacation day, in the user's own date", () => {
  const raw = mixed();
  raw.preferences.vacations = [{ id: "v", startISO: D, endISO: D }];
  assert.deepEqual(both(raw, "UTC", `${D}T23:59:00Z`, { window: DAY }), []);
  raw.preferences.vacations = [{ id: "v", startISO: "2026-09-14", endISO: "2026-09-20" }];
  // 02:00 UTC on the 21st is still the 20th in Los Angeles: off there, on in UTC.
  raw.activities = everyDay(task("a", "7:00 PM"), task("b", "2:00 AM"));
  assert.deepEqual(both(raw, "America/Los_Angeles", `${D}T02:00:00Z`), []);
  assert.deepEqual(tags(both(raw, "UTC", `${D}T02:00:00Z`)), [`planr-task-b-${D}-0`]);
});

test("the demo schedule rings the same all week", () => {
  const now = new Date("2026-09-21T09:00:00Z");
  const raw = JSON.parse(JSON.stringify(buildDemoSchedule(now)));
  let total = 0;
  for (let d = 0; d < 7; d++) {
    for (const tz of ["UTC", "Asia/Kolkata", "America/New_York"]) {
      total += both(raw, tz, new Date(Date.UTC(2026, 8, 21 + d, 23, 59)), { window: DAY }).length;
    }
  }
  assert.ok(total > 50, `only ${total} reminders in a demo week`);
});

// ── Time zones ───────────────────────────────────────────────────────────────

test("zones ahead of and behind UTC ring at local time, on the local date", () => {
  const raw = rawSchedule({ activities: everyDay(task("a", "7:00 AM")) });
  for (const [tz, at, date] of [
    ["Asia/Kolkata", "2026-09-21T01:30:00Z", "2026-09-21"],
    ["Asia/Kathmandu", "2026-09-21T01:15:00Z", "2026-09-21"],
    ["America/Los_Angeles", "2026-09-21T14:00:00Z", "2026-09-21"],
    ["Pacific/Kiritimati", "2026-09-20T17:00:00Z", "2026-09-21"],
    ["Pacific/Pago_Pago", "2026-09-21T18:00:00Z", "2026-09-21"],
    ["Pacific/Auckland", "2026-09-20T19:00:00Z", "2026-09-21"],
  ]) {
    assert.deepEqual(tags(both(raw, tz, at)), [`planr-task-a-${date}-0`], tz);
  }
});

test("the weekday is the user's, not UTC's", () => {
  const raw = rawSchedule({ activities: { sunday: [task("sun", "8:00 PM")], monday: [task("mon", "8:00 PM")] } });
  // 03:00 UTC Monday is 8 PM Sunday in Los Angeles.
  assert.deepEqual(tags(both(raw, "America/Los_Angeles", "2026-09-21T03:00:00Z")), ["planr-task-sun-2026-09-20-0"]);
});

test("midnight belongs to the new day", () => {
  const raw = rawSchedule({ activities: everyDay(task("first", "12:00 AM"), task("last", "11:59 PM")) });
  assert.deepEqual(tags(both(raw, "Asia/Kolkata", "2026-09-20T18:29:00Z")), ["planr-task-last-2026-09-20-0"]);
  assert.deepEqual(tags(both(raw, "Asia/Kolkata", "2026-09-20T18:30:00Z")), ["planr-task-first-2026-09-21-0"]);
  assert.deepEqual(tags(both(raw, "Asia/Kolkata", "2026-09-20T18:32:00Z")), ["planr-task-first-2026-09-21-0"]);
});

test("clocks going forward: a skipped time rings once, later times stay right", () => {
  // New York, 8 Mar 2026: 2:00 AM becomes 3:00 AM.
  const raw = rawSchedule({ activities: everyDay(task("skipped", "2:30 AM"), task("nine", "9:00 AM")) });
  const ny = (at) => tags(both(raw, "America/New_York", at));
  assert.deepEqual(ny("2026-03-08T07:30:00Z"), ["planr-task-skipped-2026-03-08-0"]);
  assert.deepEqual(ny("2026-03-08T06:30:00Z"), []);
  assert.deepEqual(ny("2026-03-08T13:00:00Z"), ["planr-task-nine-2026-03-08-0"]);
  assert.deepEqual(ny("2026-03-07T14:00:00Z"), ["planr-task-nine-2026-03-07-0"]);
});

test("clocks going back: a repeated time rings once", () => {
  // New York, 1 Nov 2026: 1:30 AM happens at 05:30 and again at 06:30 UTC.
  const raw = rawSchedule({ activities: everyDay(task("twice", "1:30 AM"), task("nine", "9:00 AM")) });
  const ny = (at) => tags(both(raw, "America/New_York", at));
  assert.deepEqual(ny("2026-11-01T05:30:00Z"), ["planr-task-twice-2026-11-01-0"]);
  assert.deepEqual(ny("2026-11-01T06:30:00Z"), []);
  assert.deepEqual(ny("2026-11-01T14:00:00Z"), ["planr-task-nine-2026-11-01-0"]);
});

test("odd clock changes match the app: half an hour, and at midnight", () => {
  const raw = rawSchedule({ activities: everyDay(task("a", "12:00 AM"), task("b", "2:10 AM"), task("c", "9:00 AM")) });
  both(raw, "Australia/Lord_Howe", "2026-10-04T12:59:00Z", { window: DAY });
  both(raw, "Australia/Lord_Howe", "2026-04-05T13:00:00Z", { window: DAY });
  both(raw, "America/Santiago", "2026-09-07T02:59:00Z", { window: DAY });
});

test("a completion late in the evening counts for the local day it was made on", () => {
  // Done at 8 PM Monday in Los Angeles, already Tuesday in UTC.
  const at = "2026-09-22T03:00:00Z";
  const done = { completed: true, completedAt: at, completionHistory: [event("late", at)] };
  const raw = rawSchedule({
    routines: [{ id: "rt_x", title: "Evening" }],
    activities: {
      monday: [task("late", "11:00 PM", done), task("stretch", "11:00 PM", { routineId: "rt_x", completionHistory: [event("stretch", at)] })],
      tuesday: [task("late", "11:00 PM"), task("stretch", "11:00 PM", { routineId: "rt_x" })],
    },
  });
  assert.deepEqual(both(raw, "America/Los_Angeles", "2026-09-22T06:00:00Z"), []);
  assert.deepEqual(tags(both(raw, "America/Los_Angeles", "2026-09-23T06:00:00Z")), ["planr-task-late-2026-09-22-0", "planr-ritual-stretch-2026-09-22"]);
});

// ── Model versions ───────────────────────────────────────────────────────────

const ritual = { id: "r1", title: "Read", time: "07:00", repeatDays: ["monday"] };
const ongoing = plan("p1", { endDate: undefined });

test("v1 data: rituals ring as routines, except one done today", () => {
  const raw = rawSchedule({ modelVersion: undefined, rituals: [ritual, { ...ritual, id: "r2" }], ritualCompletions: [{ ritualId: "r2", date: D }] });
  assert.deepEqual(both(raw, "Asia/Kolkata", `${D}T01:30:00Z`), [{ tag: `planr-ritual-r1-${D}`, title: "Read", body: "Routine · 7:00 AM" }]);
});

test("v2 data: routine tasks ring, frozen rituals don't, an ongoing plan becomes a routine", () => {
  const raw = rawSchedule({
    modelVersion: 2, plans: [ongoing], rituals: [{ ...ritual, title: "Old name", time: "07:01" }],
    routines: [{ id: "rt_r1", title: "Read" }],
    activities: { monday: [task("r1", "7:00 AM", { routineId: "rt_r1" }), task("lift", "7:00 AM", { planId: "p1" })] },
  });
  assert.deepEqual(tags(both(raw, "UTC", `${D}T07:02:00Z`)), [`planr-task-lift-${D}-0`, `planr-ritual-r1-${D}`]);
});

test("a converted plan's tasks ring as they did before it was converted", () => {
  const tasks = [
    task("split", "7:00 AM", { endTime: "8:00 AM", planId: "p1", slots: [{ startTime: "7:00 AM", endTime: "8:00 AM" }, { startTime: "6:00 PM", endTime: "7:00 PM" }] }),
    task("day", "6:00 AM", { endTime: "10:00 PM", planId: "p1", allDay: true }),
    task("led", "1:00 PM", { endTime: "2:00 PM", planId: "p1", reminderLeadMinutes: 30 }),
  ];
  // The same plan as v3 data is left on its plan; as v2 data it is converted on load.
  const raw = (modelVersion) => rawSchedule({ modelVersion, plans: [ongoing], activities: { monday: tasks } });
  for (const patch of [{}, { leadMinutes: 10 }, { rituals: false }, { tasks: false }]) {
    const run = (v) => both(raw(v), "UTC", `${D}T23:59:00Z`, { settings: { ...SETTINGS, ...patch }, window: DAY });
    assert.deepEqual(run(2), run(3), JSON.stringify(patch));
    if (patch.tasks !== false) assert.equal(run(2).length, 8, "five starts and ends, the all-day one, the led pair and the nudge");
  }
});

test("v3 data is read as it stands", () => {
  const raw = rawSchedule({ plans: [ongoing], rituals: [ritual], activities: { monday: [task("lift", "7:00 AM", { planId: "p1" })] } });
  assert.deepEqual(tags(both(raw, "UTC", `${D}T07:00:00Z`)), [`planr-task-lift-${D}-0`]);
});

test("data from a newer app, or that can't be read, rings nothing and says why without content", () => {
  const log = [];
  const run = (raw) => computeDueReminders(raw, SETTINGS, "UTC", new Date(`${D}T07:00:00Z`), 3, (reason) => log.push(reason));
  const secret = { ...mixed(), modelVersion: 4 };
  secret.activities.monday[0].title = "Secret appointment";
  assert.deepEqual(run(secret), []);
  for (const bad of ["garbage", { hello: 1 }, rawSchedule({ activities: { monday: [task("x", "7:00 AM", { completionHistory: [{ completedAt: "Secret appointment" }] })] } })]) {
    assert.deepEqual(run(bad), []);
  }
  assert.equal(log.length, 4);
  assert.match(log[0], /model 4/);
  assert.doesNotMatch(log.join(), /Secret/);
});
