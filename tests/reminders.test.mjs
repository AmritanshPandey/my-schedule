/**
 * Coverage for lib/reminders.ts's scheduling decisions.
 *
 * These pin the three failures that presented to the user as "reminders
 * sometimes just don't arrive":
 *
 *  1. only today's reminders were ever collected, so an app left open past
 *     midnight fired nothing the next day;
 *  2. anything whose moment had passed was dropped silently, so a throttled
 *     tab woke up and lost the reminder entirely;
 *  3. a single long timeout was the only thing standing between the user and
 *     silence, in an environment that throttles and freezes timers.
 *
 * The fix is a wall-clock ticker plus a bounded catch-up window, so the tests
 * are about `collectReminders`/`dueNow` under a moving `now` — the part that
 * decides, rather than the interval that asks.
 */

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
        return resolveWithTsFallback(url, context, nextResolve);
      }
      throw error;
    }
  },
});

// lib/reminders.ts reads localStorage and Notification at module scope through
// helpers; a minimal DOM shim is enough to exercise the pure decisions.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window = { dispatchEvent: () => {}, Notification: {} };
globalThis.Notification = { permission: "granted" };

const { collectReminders, dueNow, CATCH_UP_GRACE_MS, TICK_MS } =
  await import("@/lib/reminders.ts");

function enableReminders(patch = {}) {
  store.set(
    "planr-reminders",
    JSON.stringify({ enabled: true, tasks: true, rituals: true, streakNudge: false, nudgeTime: "19:00", ...patch }),
  );
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

function emptyActivities() {
  return Object.fromEntries(ALL_DAYS.map((d) => [d, []]));
}

function task(overrides = {}) {
  return { id: "t1", title: "Long run", startTime: "7:00 AM", endTime: "8:00 AM", planId: "p1", completionHistory: [], ...overrides };
}

function schedule(overrides = {}) {
  return {
    goals: [],
    goalConnections: [],
    plans: [{ id: "p1", title: "Plan", category: "fitness", emoji: "🏃", color: "emerald", items: [] }],
    categories: [],
    activities: emptyActivities(),
    progressTrackers: [],
    metricEntries: [],
    milestones: [],
    rituals: [],
    ritualCompletions: [],
    notes: [],
    events: [],
    preferences: {},
    ...overrides,
  };
}

/** A daily 7am task, present in every weekday bucket. */
function dailySevenAm() {
  const activities = emptyActivities();
  for (const d of ALL_DAYS) activities[d].push(task());
  return schedule({ activities });
}

const at = (iso, clock) => new Date(`${iso}T${clock}`);

// ── Settings gate ────────────────────────────────────────────────────────────

test("nothing is collected while reminders are off", () => {
  store.set("planr-reminders", JSON.stringify({ enabled: false }));
  assert.deepEqual(collectReminders(dailySevenAm(), at("2026-09-21", "06:00:00")), []);
});

// ── 1. The day-rollover failure ──────────────────────────────────────────────

test("a new day's reminders are collected without anything re-arming", () => {
  enableReminders();
  const s = dailySevenAm();

  // Monday, after the reminder has gone by: nothing left today.
  assert.equal(collectReminders(s, at("2026-09-21", "09:00:00")).length, 0);

  // Tuesday morning, same schedule object, nothing re-armed in between.
  // The old chain had no timer pending at this point and fired nothing.
  const tuesday = collectReminders(s, at("2026-09-22", "06:00:00"));
  assert.equal(tuesday.length, 1);
  assert.match(tuesday[0].tag, /2026-09-22/, "tags are keyed to the day they fire");
});

test("tags are per-day, so a fired Monday tag can never suppress Tuesday", () => {
  enableReminders();
  const s = dailySevenAm();
  const mon = collectReminders(s, at("2026-09-21", "06:00:00"))[0];
  const tue = collectReminders(s, at("2026-09-22", "06:00:00"))[0];
  assert.notEqual(mon.tag, tue.tag);
});

// ── 2. The silently-dropped-late failure ─────────────────────────────────────

test("a reminder just missed is still returned inside the grace window", () => {
  enableReminders();
  const s = dailySevenAm();
  // 90 seconds late — the common case when a tick was throttled.
  const late = dueNow(s, at("2026-09-21", "07:01:30"));
  assert.equal(late.length, 1);
  assert.equal(late[0].title, "Long run");
});

test("a reminder long past stays silent — 'Starts now' hours late is worse than nothing", () => {
  enableReminders();
  const s = dailySevenAm();
  const stale = new Date(at("2026-09-21", "07:00:00").getTime() + CATCH_UP_GRACE_MS + 60_000);
  assert.deepEqual(dueNow(s, stale), []);
});

test("the grace window is bounded and shorter than a tick is long", () => {
  assert.ok(CATCH_UP_GRACE_MS > TICK_MS, "a single throttled tick must fit inside the window");
  assert.ok(CATCH_UP_GRACE_MS <= 15 * 60_000, "far enough past and the copy stops being true");
});

test("grace defaults to zero, so a plain collect still means 'strictly upcoming'", () => {
  enableReminders();
  const s = dailySevenAm();
  assert.equal(collectReminders(s, at("2026-09-21", "07:01:00")).length, 0);
  assert.equal(collectReminders(s, at("2026-09-21", "07:01:00"), CATCH_UP_GRACE_MS).length, 1);
});

// ── dueNow's own boundary ────────────────────────────────────────────────────

test("dueNow returns only what has actually come due, not everything upcoming", () => {
  enableReminders();
  const s = dailySevenAm();
  // An hour before: collected as upcoming, but not due.
  assert.equal(collectReminders(s, at("2026-09-21", "06:00:00"), CATCH_UP_GRACE_MS).length, 1);
  assert.deepEqual(dueNow(s, at("2026-09-21", "06:00:00")), []);
  // On the minute: due.
  assert.equal(dueNow(s, at("2026-09-21", "07:00:00")).length, 1);
});

// ── Resolution still cancels ─────────────────────────────────────────────────

test("a completed task stops reminding", () => {
  enableReminders();
  const activities = emptyActivities();
  for (const d of ALL_DAYS) activities[d].push(task({ completed: true }));
  assert.deepEqual(dueNow(schedule({ activities }), at("2026-09-21", "07:00:00")), []);
});

test("a missed task stops reminding too", () => {
  enableReminders();
  const activities = emptyActivities();
  for (const d of ALL_DAYS) activities[d].push(task({ missed: true }));
  assert.deepEqual(dueNow(schedule({ activities }), at("2026-09-21", "07:00:00")), []);
});

test("task reminders can be switched off independently", () => {
  enableReminders({ tasks: false });
  assert.deepEqual(dueNow(dailySevenAm(), at("2026-09-21", "07:00:00")), []);
});

// ── Ordering ─────────────────────────────────────────────────────────────────

test("reminders come back in time order", () => {
  enableReminders();
  const activities = emptyActivities();
  for (const d of ALL_DAYS) {
    activities[d].push(task({ id: "late", title: "Evening", startTime: "8:00 PM", endTime: "9:00 PM" }));
    activities[d].push(task({ id: "early", title: "Morning", startTime: "7:00 AM", endTime: "8:00 AM" }));
  }
  const out = collectReminders(schedule({ activities }), at("2026-09-21", "05:00:00"));
  assert.deepEqual(out.map((r) => r.title), ["Morning", "Evening"]);
});

// ── Arm → tick → show, end to end ────────────────────────────────────────────
//
// The decision tests above cover WHICH reminders are due. This covers the part
// that actually reaches the user: arming runs an immediate catch-up pass, so a
// tab returning from the background does not sit silent for a whole tick, and
// what it hands the platform is an alert rather than a toast.

/** Captures registration.showNotification calls. */
function installNotificationCapture() {
  const shown = [];
  const reg = {
    showNotification: async (title, options) => { shown.push({ title, options }); },
  };
  Object.defineProperty(globalThis, "navigator", {
    value: { serviceWorker: { getRegistration: async () => reg } },
    configurable: true,
    writable: true,
  });
  return shown;
}

/**
 * A task scheduled for right now, so arming's catch-up pass finds it due.
 *
 * Each caller passes its own id: the module remembers fired tags so a reminder
 * never repeats, which is correct in production and would otherwise make every
 * test after the first see nothing.
 */
function taskDueNow(id) {
  const now = new Date();
  const h24 = now.getHours();
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const clock = `${hour12}:${String(now.getMinutes()).padStart(2, "0")} ${h24 < 12 ? "AM" : "PM"}`;
  const activities = emptyActivities();
  for (const d of ALL_DAYS) activities[d].push(task({ id, startTime: clock, endTime: clock }));
  return schedule({ activities });
}

test("arming fires what is already due immediately, not a tick later", async () => {
  enableReminders();
  const shown = installNotificationCapture();
  const { armReminders } = await import("@/lib/reminders.ts");

  const cancel = armReminders(taskDueNow("arm-immediate"));
  await new Promise((r) => setTimeout(r, 50)); // show() is async
  cancel();

  assert.equal(shown.length, 1, "a reminder due at arm time must not wait for the next tick");
  assert.equal(shown[0].title, "Long run");
});

test("what reaches the platform is an alert, not a toast", async () => {
  enableReminders();
  const shown = installNotificationCapture();
  const { armReminders } = await import("@/lib/reminders.ts");

  const cancel = armReminders(taskDueNow("alert-options"));
  await new Promise((r) => setTimeout(r, 50));
  cancel();

  const { options } = shown[0];
  // Without this a desktop notification auto-dismisses in a few seconds, and a
  // reminder missed while looking elsewhere is indistinguishable from one that
  // never fired — the complaint this whole change exists to fix.
  assert.equal(options.requireInteraction, true);
  // Re-alerts rather than silently replacing an existing notification on the tag.
  assert.equal(options.renotify, true);
  assert.ok(Array.isArray(options.vibrate), "mobile gets a haptic too");
  assert.equal(options.data.url, "/", "clicking focuses the app");
  assert.match(options.tag, /^planr-task-/, "tag is shared with the push path so the two collapse");
});

test("cancelling stops the ticker", async () => {
  enableReminders();
  const shown = installNotificationCapture();
  const { armReminders } = await import("@/lib/reminders.ts");

  const cancel = armReminders(taskDueNow("cancel-stops"));
  await new Promise((r) => setTimeout(r, 50));
  const afterArm = shown.length;
  cancel();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(shown.length, afterArm, "no further notifications after cancel");
});

test("nothing fires without permission", async () => {
  enableReminders();
  const shown = installNotificationCapture();
  const previous = globalThis.Notification.permission;
  globalThis.Notification = { permission: "denied" };
  const { armReminders } = await import("@/lib/reminders.ts");

  const cancel = armReminders(taskDueNow("no-permission"));
  await new Promise((r) => setTimeout(r, 50));
  cancel();
  globalThis.Notification = { permission: previous };

  assert.equal(shown.length, 0);
});

test("the same reminder never fires twice", async () => {
  enableReminders();
  const shown = installNotificationCapture();
  const { armReminders } = await import("@/lib/reminders.ts");

  const sched = taskDueNow("dedupe");
  const first = armReminders(sched);
  await new Promise((r) => setTimeout(r, 50));
  first();
  assert.equal(shown.length, 1);

  // Re-arming — as every schedule change and visibility flip does — must not
  // replay what the user has already been shown.
  const second = armReminders(sched);
  await new Promise((r) => setTimeout(r, 50));
  second();
  assert.equal(shown.length, 1, "a re-arm must not repeat an already-shown reminder");
});

// ── Lead time and "ending soon" ──────────────────────────────────────────────

const hm = (ms) => new Date(ms).toTimeString().slice(0, 5);

test("with no lead time set, a task still reminds at its start (older settings unchanged)", () => {
  enableReminders();
  const [r] = collectReminders(dailySevenAm(), at("2026-09-21", "06:00:00"));
  assert.equal(hm(r.atMs), "07:00");
  assert.match(r.body, /^Starts now · 7:00 AM/);
});

test("the default lead time moves the reminder earlier and says how long until it starts", () => {
  enableReminders({ leadMinutes: 10 });
  const [r] = collectReminders(dailySevenAm(), at("2026-09-21", "06:00:00"));
  assert.equal(hm(r.atMs), "06:50");
  assert.match(r.body, /^In 10 min · 7:00 AM/);
  assert.equal(r.tag, "planr-task-t1-2026-09-21-0", "the tag is unchanged, so device and server still dedupe");
});

test("a task's own lead time overrides the default, including back to 'at start'", () => {
  enableReminders({ leadMinutes: 10 });
  const activities = emptyActivities();
  activities.monday.push(task({ id: "a", reminderLeadMinutes: 30 }), task({ id: "b", startTime: "9:00 AM", endTime: "9:30 AM", reminderLeadMinutes: 0 }));
  const rs = collectReminders(schedule({ activities }), at("2026-09-21", "06:00:00"));
  assert.deepEqual(rs.map((r) => hm(r.atMs)), ["06:30", "09:00"]);
});

test("'ending soon' comes 5 minutes before a block ends, only when it's turned on", () => {
  enableReminders({ endingSoon: true });
  const rs = collectReminders(dailySevenAm(), at("2026-09-21", "06:00:00"));
  const end = rs.find((r) => r.tag.startsWith("planr-task-end-"));
  assert.equal(hm(end.atMs), "07:55");
  assert.match(end.body, /^Ends in 5 min · 8:00 AM/);
  enableReminders();
  assert.ok(!collectReminders(dailySevenAm(), at("2026-09-21", "06:00:00")).some((r) => r.tag.startsWith("planr-task-end-")));
});

test("'ending soon' still fires after the start reminder has passed, but not for short blocks or held time", () => {
  enableReminders({ endingSoon: true });
  const activities = emptyActivities();
  activities.monday.push(
    task({ id: "short", startTime: "7:00 AM", endTime: "7:10 AM" }),
    task({ id: "commute", startTime: "7:00 AM", endTime: "8:00 AM", taskType: "commitment" }),
    task({ id: "run" }),
  );
  const rs = collectReminders(schedule({ activities }), at("2026-09-21", "07:30:00"));
  assert.deepEqual(rs.map((r) => r.tag), ["planr-task-end-run-2026-09-21-0"]);
});

// ── Routine tasks keep their own dates and lead time ─────────────────────────

const { collectRemindersFor } = await import("@/packages/core/lib/reminders.ts");
const { migrateTargetsToGoals } = await import("@/packages/core/lib/goalTargetMigration.ts");
const { emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");

const MONDAY_9 = new Date("2026-09-14T09:00:00");
const ALL_ON = { enabled: true, tasks: true, rituals: true, streakNudge: false, nudgeTime: "19:00", leadMinutes: 10 };
const at20 = (id, over = {}) => ({ id, title: id, planId: "", startTime: "08:00 PM", endTime: "09:00 PM", ...over });
const routineWith = (...monday) => {
  const s = emptySchedule();
  return { ...s, routines: [{ id: "rt", title: "R" }], activities: { ...s.activities, monday: monday.map((t) => ({ ...t, routineId: "rt" })) } };
};
const heard = (s) => collectRemindersFor(s, ALL_ON, MONDAY_9).map((r) => [r.title, new Date(r.atMs).getHours() * 60 + new Date(r.atMs).getMinutes(), r.body]);

test("a converted plan's ended task and past one-off send no reminders", () => {
  const empty = emptySchedule();
  const s = migrateTargetsToGoals({
    ...empty,
    plans: [{ id: "p", title: "P", category: "health", emoji: "star", color: "cyan", items: [] }],
    activities: { ...empty.activities, monday: [
      at20("ended", { planId: "p", activeUntil: "2026-01-31" }),
      at20("oneoff", { planId: "p", recurrence: { type: "once", dateISO: "2026-01-05" } }),
      at20("live", { planId: "p", reminderLeadMinutes: 30 }),
    ] },
  });
  assert.equal(s.activities.monday[2].routineId, "rt_p");
  assert.deepEqual(heard(s), [["live", 19 * 60 + 30, "In 30 min · 8:00 PM"]]);
});

test("a routine reminder uses the task's own lead time, else fires at the start", () => {
  assert.deepEqual(heard(routineWith(at20("own", { reminderLeadMinutes: 15 }), at20("none"), at20("zero", { reminderLeadMinutes: 0 }))), [
    ["own", 19 * 60 + 45, "In 15 min · 8:00 PM"],
    ["none", 20 * 60, "Routine · 8:00 PM"],
    ["zero", 20 * 60, "Routine · 8:00 PM"],
  ]);
});

test("a routine reminder follows that day's skip and moved time", () => {
  assert.deepEqual(heard(routineWith(
    at20("skipped", { exceptions: { "2026-09-14": { skipped: true } } }),
    at20("moved", { exceptions: { "2026-09-14": { startTime: "06:00 PM", endTime: "07:00 PM" } } }),
  )), [["moved", 18 * 60, "Routine · 6:00 PM"]]);
});

// ── Plans converted to routines ──────────────────────────────────────────────
// Converting a plan with no end date moves its tasks into a routine
// (goalTargetMigration.ts). They keep ringing as the plan's tasks they were.

const { logRoutineAmount, toggleRoutineStep, markRoutineDone } = await import("@/packages/core/lib/routines.ts");
const { mergeSchedules } = await import("@/packages/core/lib/mergeSchedule.ts");

// The routine actions settle "today" by the clock they are given.
const DAY = "2026-09-21";
const MORNING = at(DAY, "04:00:00");
const block = (startTime, endTime) => ({ startTime, endTime });

function ongoing(tasks) {
  return schedule({
    preferences: { dayStartTime: "06:00" },
    routines: [],
    activities: Object.fromEntries(ALL_DAYS.map((d) => [d, structuredClone(tasks)])),
  });
}

const PLAN_TASKS = [
  task({ id: "run", title: "Run", description: "Easy" }),
  task({ id: "split", title: "Study", startTime: "9:00 AM", endTime: "10:00 AM", slots: [block("9:00 AM", "10:00 AM"), block("6:00 PM", "7:00 PM")] }),
  task({ id: "day", title: "Walk more", startTime: "6:00 AM", endTime: "10:00 PM", allDay: true }),
  task({ id: "led", title: "Swim", startTime: "1:00 PM", endTime: "2:00 PM", reminderLeadMinutes: 30 }),
];

test("a converted plan's tasks remind exactly as they did before, whatever the settings", () => {
  const before = ongoing(PLAN_TASKS);
  const after = migrateTargetsToGoals(before);
  assert.ok(after.activities.monday.every((t) => t.routineId === "rt_p1" && t.planId === ""), "the fixture is converted");

  for (const [patch, count] of [
    [{}, 5],
    [{ leadMinutes: 10, endingSoon: true }, 9],
    [{ rituals: false }, 5],
    [{ tasks: false }, 0],
    [{ leadMinutes: 15, rituals: false, streakNudge: true }, 6],
  ]) {
    enableReminders(patch);
    const was = collectReminders(before, MORNING);
    assert.equal(was.length, count, JSON.stringify(patch));
    assert.deepEqual(collectReminders(after, MORNING), was, JSON.stringify(patch));
  }
});

test("a converted plan's task never rings twice", () => {
  enableReminders({ leadMinutes: 10, endingSoon: true });
  const due = collectReminders(migrateTargetsToGoals(ongoing(PLAN_TASKS)), MORNING);
  assert.equal(new Set(due.map((r) => r.tag)).size, due.length);
  assert.equal(new Set(due.map((r) => `${r.title} ${r.atMs}`)).size, due.length);
  assert.ok(due.every((r) => !r.tag.startsWith("planr-ritual-")));
});

test("a converted plan's task done for the day is silent, however it was recorded", () => {
  enableReminders({ endingSoon: true });
  const s = migrateTargetsToGoals(ongoing([
    task({ id: "water", title: "Water", amount: { target: 2, unit: "l" } }),
    task({ id: "list", title: "Pack", subtasks: [{ id: "a", task: "Shoes" }, { id: "b", task: "Towel" }], subtaskMode: "checklist" }),
    task({ id: "plain", title: "Run" }),
  ]));
  const titles = (x) => [...new Set(collectReminders(x, MORNING).map((r) => r.title))];
  const apply = (x, ...steps) => steps.reduce((acc, step) => step(acc), x);
  assert.deepEqual(titles(s), ["Water", "Pack", "Run"]);

  const part = apply(s, logRoutineAmount("water", DAY, 1, MORNING), toggleRoutineStep("list", "a", DAY, MORNING));
  assert.deepEqual(titles(part), ["Water", "Pack", "Run"], "part of a day isn't a done one");

  const done = apply(part, logRoutineAmount("water", DAY, 1, MORNING), toggleRoutineStep("list", "b", DAY, MORNING), markRoutineDone("plain", DAY, 80, MORNING));
  assert.deepEqual(titles(done), []);

  // The record is what counts: the live flags may not have reached this copy,
  // and two devices that each logged half only add up once merged.
  const bare = (x) => ({ ...x, activities: Object.fromEntries(Object.entries(x.activities).map(([d, tasks]) => [d, tasks.map(({ completed: _c, completedAt: _a, ...t }) => t)])) });
  assert.deepEqual(titles(bare(done)), []);
  const half = (step, log) => apply(s, logRoutineAmount("water", DAY, log, MORNING), toggleRoutineStep("list", step, DAY, MORNING));
  const merged = mergeSchedules({ schedule: half("a", 1), lastUpdated: 1 }, { schedule: half("b", 1.5), lastUpdated: 2 });
  assert.deepEqual(titles(merged), ["Run"]);
});

test("a split in a converted plan rings its later time while only the items are ticked", () => {
  enableReminders();
  const split = ongoing([task({ id: "s", title: "Study", subtasks: [{ id: "a", task: "Read" }], subtaskMode: "checklist", slots: [block("7:00 AM", "8:00 AM"), block("6:00 PM", "7:00 PM")] })]);
  const ticked = { completedSubtaskIds: ["a"], completionHistory: [{ id: "e", taskId: "s", completedAt: at(DAY, "03:00:00").toISOString(), completionType: "subtask", subtaskId: "a" }] };
  split.activities.monday = split.activities.monday.map((t) => ({ ...t, ...ticked }));
  assert.equal(collectReminders(split, MORNING).length, 2);
  assert.deepEqual(collectReminders(migrateTargetsToGoals(split), MORNING), collectReminders(split, MORNING));
});

test("a real routine still rings once, under Routine times, and an archived one not at all", () => {
  const s = schedule({
    routines: [{ id: "rt_water", title: "Morning" }, { id: "rt_p1", title: "Plan", archived: true }],
    activities: { ...emptyActivities(), monday: [
      task({ id: "water", title: "Water", planId: "", routineId: "rt_water", slots: [block("7:00 AM", "8:00 AM"), block("6:00 PM", "7:00 PM")] }),
      task({ id: "old", title: "Old", planId: "", routineId: "rt_p1" }),
    ] },
  });
  enableReminders({ leadMinutes: 10, endingSoon: true, tasks: false });
  assert.deepEqual(collectReminders(s, MORNING).map((r) => [r.tag, r.body]), [[`planr-ritual-water-${DAY}`, "Routine · 7:00 AM"]]);
  enableReminders({ rituals: false });
  assert.deepEqual(collectReminders(s, MORNING), []);
});
