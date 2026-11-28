/**
 * Vacation mode — dated time off that pauses the whole schedule.
 *
 * A vacation day is treated like a day before "Tracking starts": nothing was
 * expected, so it can neither manufacture a miss nor break a streak, and no
 * reminder fires. These tests pin each of those signals plus the storage path
 * (schema, migrate, normalise) so a vacation survives load and sync.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      try {
        return nextResolve(url, context);
      } catch {
        return nextResolve(`${url}.ts`, context);
      }
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        return nextResolve(`${new URL(specifier, context.parentURL).href}.ts`, context);
      }
      throw error;
    }
  },
});

const {
  isOnVacation,
  vacationOn,
  nextVacation,
  addVacation,
  removeVacation,
  endVacationEarly,
  normalizeVacations,
  isOffTracking,
  trackingScope,
} = await import("../lib/vacation.ts");
const { applyAutoMissed } = await import("../lib/consistency/autoMiss.ts");
const { calculateExecutionStreak } = await import("../lib/consistency/calculateExecutionStreak.ts");
const { calculateRitualStats } = await import("../lib/consistency/calculateRitualStreak.ts");
const { collectRemindersFor } = await import("../packages/core/lib/reminders.ts");
const { isTaskScheduledOn } = await import("../lib/taskOccurrence.ts");
const { migrate, emptySchedule } = await import("../lib/scheduleMigrate.ts");
const { ScheduleSchema } = await import("../lib/scheduleSchema.ts");
const { DAYS } = await import("../lib/scheduleConstants.ts");

const wk = (iso) => DAYS[(new Date(`${iso}T00:00:00`).getDay() + 6) % 7];
const base = (preferences = {}) => ({ ...emptySchedule(), categories: [], preferences });
const range = (startISO, endISO, id = "v1") => ({ id, startISO, endISO });

// ── Pure range helpers ─────────────────────────────────────────────────────

test("isOnVacation is inclusive of both ends", () => {
  const v = [range("2026-12-20", "2026-12-27")];
  assert.equal(isOnVacation(v, "2026-12-19"), false);
  assert.equal(isOnVacation(v, "2026-12-20"), true);
  assert.equal(isOnVacation(v, "2026-12-27"), true);
  assert.equal(isOnVacation(v, "2026-12-28"), false);
  assert.equal(isOnVacation(undefined, "2026-12-20"), false);
});

test("vacationOn and nextVacation find the current and the soonest upcoming break", () => {
  const v = [range("2027-01-10", "2027-01-12", "b"), range("2026-12-20", "2026-12-27", "a")];
  assert.equal(vacationOn(v, "2026-12-22")?.id, "a");
  assert.equal(vacationOn(v, "2026-12-28"), undefined);
  assert.equal(nextVacation(v, "2026-12-01")?.id, "a");
  assert.equal(nextVacation(v, "2026-12-22")?.id, "b", "the one in progress isn't 'next'");
  assert.equal(nextVacation(v, "2027-02-01"), undefined);
});

test("addVacation stores a sorted range and merges overlapping or adjacent ones", () => {
  let s = addVacation(base(), "2026-12-20", "2026-12-27", "a");
  s = addVacation(s, "2026-12-28", "2026-12-30", "b"); // adjacent → merges
  s = addVacation(s, "2026-11-01", "2026-11-02", "c");
  assert.deepEqual(
    s.preferences.vacations.map((v) => [v.startISO, v.endISO]),
    [["2026-11-01", "2026-11-02"], ["2026-12-20", "2026-12-30"]],
  );
});

test("addVacation swaps reversed dates and ignores invalid ones", () => {
  const s = addVacation(base(), "2026-12-27", "2026-12-20", "a");
  assert.deepEqual(s.preferences.vacations, [range("2026-12-20", "2026-12-27", "a")]);
  const same = addVacation(s, "nope", "2026-12-20");
  assert.equal(same, s);
});

test("removeVacation drops a break; the field disappears when none are left", () => {
  const s = addVacation(base(), "2026-12-20", "2026-12-27", "a");
  const r = removeVacation(s, "a");
  assert.equal(r.preferences.vacations, undefined);
});

test("endVacationEarly keeps the days already taken and removes the rest", () => {
  const s = addVacation(base(), "2026-12-20", "2026-12-27", "a");
  // Ending on the 23rd: the 20th–22nd stay off, today is a normal day again.
  const mid = endVacationEarly(s, "a", "2026-12-23");
  assert.deepEqual(mid.preferences.vacations, [range("2026-12-20", "2026-12-22", "a")]);
  // Ending on its first day (or before it) cancels it entirely.
  assert.equal(endVacationEarly(s, "a", "2026-12-20").preferences.vacations, undefined);
  assert.equal(endVacationEarly(s, "a", "2026-12-01").preferences.vacations, undefined);
});

test("normalizeVacations drops malformed entries, fixes order, and caps the list", () => {
  const out = normalizeVacations([
    range("2026-12-27", "2026-12-20", "rev"),
    { id: "bad", startISO: "12/20", endISO: "2026-12-27" },
    { startISO: "2026-10-01", endISO: "2026-10-02" }, // no id → given one
    "junk",
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].startISO, out[0].endISO], ["2026-10-01", "2026-10-02"]);
  assert.ok(out[0].id);
  assert.deepEqual(out[1], range("2026-12-20", "2026-12-27", "rev"));
  assert.equal(normalizeVacations("junk"), undefined);
  const many = Array.from({ length: 80 }, (_, i) => range(`2026-01-${String((i % 28) + 1).padStart(2, "0")}`, `2026-01-${String((i % 28) + 1).padStart(2, "0")}`, `v${i}`));
  assert.ok(normalizeVacations(many).length <= 50);
});

test("isOffTracking treats a string as the tracking start and an object as start + breaks", () => {
  assert.equal(isOffTracking(undefined, "2026-12-20"), false);
  assert.equal(isOffTracking("2026-12-21", "2026-12-20"), true);
  const scope = trackingScope({ startDate: "2026-01-01", vacations: [range("2026-12-20", "2026-12-27")] });
  assert.equal(isOffTracking(scope, "2025-12-31"), true);
  assert.equal(isOffTracking(scope, "2026-12-22"), true);
  assert.equal(isOffTracking(scope, "2026-12-28"), false);
});

test("isTaskScheduledOn accepts a tracking scope with breaks", () => {
  const task = { id: "t", title: "Run", startTime: "7:00 AM", endTime: "8:00 AM", taskType: "task", subtasks: [] };
  const scope = trackingScope({ vacations: [range("2026-12-20", "2026-12-27")] });
  assert.equal(isTaskScheduledOn(task, "2026-12-22", true, scope), false);
  assert.equal(isTaskScheduledOn(task, "2026-12-28", true, scope), true);
});

// ── Auto-miss ──────────────────────────────────────────────────────────────

test("applyAutoMissed never misses a vacation day, but still misses the day after", () => {
  const now = new Date(2026, 11, 30, 10, 0, 0); // Wed 30 Dec 2026
  const task = { id: "t-run", title: "Run", startTime: "7:00 AM", endTime: "8:00 AM", taskType: "task", subtasks: [] };
  const sched = base({ lastRolloverISO: "2026-12-26", vacations: [range("2026-12-26", "2026-12-28")] });
  for (const d of DAYS) sched.activities[d] = [task];

  const r = applyAutoMissed(sched, now);
  const missedDates = DAYS.flatMap((d) => (r.activities[d][0].completionHistory ?? []))
    .filter((e) => e.completionType === "missed")
    .map((e) => e.completedAt.slice(0, 10));
  // 26th–28th are off; only the 29th (yesterday) rolled over as a miss.
  assert.equal(missedDates.length, 1);
  assert.equal(r.preferences.lastRolloverISO, "2026-12-30");
  assert.equal(r.preferences.vacations.length, 1, "the break itself is untouched");
});

// ── Streaks ────────────────────────────────────────────────────────────────

function doneOn(iso) {
  return { id: `e-${iso}`, taskId: "t", completionType: "task", completedAt: new Date(`${iso}T09:00:00`).toISOString() };
}

test("the execution streak bridges a vacation instead of resetting", () => {
  const task = { id: "t", title: "Run", startTime: "7:00 AM", endTime: "8:00 AM", taskType: "task", subtasks: [],
    completionHistory: ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-28", "2026-12-29"].map(doneOn) };
  const without = base({});
  without.activities.monday = [task];
  assert.equal(calculateExecutionStreak(without, "2026-12-29").streak, 2, "without a break the gap resets it");

  const withBreak = base({ vacations: [range("2026-12-20", "2026-12-27")] });
  withBreak.activities.monday = [task];
  assert.equal(calculateExecutionStreak(withBreak, "2026-12-29").streak, 5, "off days neither count nor break");
});

test("the execution streak stays alive through an ongoing vacation", () => {
  const task = { id: "t", title: "Run", startTime: "7:00 AM", endTime: "8:00 AM", taskType: "task", subtasks: [],
    completionHistory: ["2026-12-18", "2026-12-19"].map(doneOn) };
  const s = base({ vacations: [range("2026-12-20", "2026-12-27")] });
  s.activities.monday = [task];
  const r = calculateExecutionStreak(s, "2026-12-22");
  assert.equal(r.streak, 2);
  assert.equal(r.atRisk, false, "nothing is at risk on a day off");
  assert.equal(r.onBreak, true);
  assert.equal(calculateExecutionStreak(s, "2026-12-28").onBreak, false);
});

test("a routine streak and adherence skip vacation days", () => {
  const ritual = { id: "r1", title: "Stretch", repeatDays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"], createdAt: "2026-01-01T00:00:00.000Z" };
  const dates = ["2026-12-17", "2026-12-18", "2026-12-19", "2026-12-28", "2026-12-29"];
  const completions = dates.map((date, i) => ({ id: `c${i}`, ritualId: "r1", date, completedAt: `${date}T08:00:00.000Z` }));
  const scope = trackingScope({ vacations: [range("2026-12-20", "2026-12-27")] });
  const stats = calculateRitualStats(ritual, completions, "2026-12-29", scope);
  assert.equal(stats.streak, 5);
  const plain = calculateRitualStats(ritual, completions, "2026-12-29");
  assert.equal(plain.streak, 2);
  assert.ok(stats.adherencePct > plain.adherencePct, "off days don't count against adherence");
});

// ── Reminders ──────────────────────────────────────────────────────────────

test("no reminders are collected on a vacation day", () => {
  const settings = { enabled: true, tasks: true, rituals: true, streakNudge: true, nudgeTime: "19:00" };
  const now = new Date(2026, 11, 22, 6, 0, 0); // Tue 22 Dec, 6 AM
  const task = { id: "t", title: "Run", startTime: "7:00 AM", endTime: "8:00 AM", taskType: "task", subtasks: [] };
  const on = base({});
  on.activities[wk("2026-12-22")] = [task];
  assert.ok(collectRemindersFor(on, settings, now).length > 0, "sanity: a normal day reminds");

  const off = base({ vacations: [range("2026-12-20", "2026-12-27")] });
  off.activities[wk("2026-12-22")] = [task];
  assert.deepEqual(collectRemindersFor(off, settings, now), []);
});

// ── Storage ────────────────────────────────────────────────────────────────

test("vacations survive migrate and pass the schedule schema", () => {
  const raw = { ...base({ vacations: [range("2026-12-27", "2026-12-20", "a"), { bogus: true }] }) };
  const m = migrate(raw);
  assert.deepEqual(m.preferences.vacations, [range("2026-12-20", "2026-12-27", "a")]);
  assert.equal(ScheduleSchema.safeParse(m).success, true);
  const bad = { ...m, preferences: { vacations: [{ id: "x", startISO: "nope", endISO: "2026-12-20" }] } };
  assert.equal(ScheduleSchema.safeParse(bad).success, false);
});

test("a schedule without vacations migrates without the field", () => {
  const m = migrate(base({ startDate: "2026-01-01" }));
  assert.equal("vacations" in m.preferences, false);
});
