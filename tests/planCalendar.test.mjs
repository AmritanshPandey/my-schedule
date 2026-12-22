/** The plan page's month: what each day came to, and the accuracy over the days that are settled. */
import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/assistantSchedule.mjs";

const { planMonth } = await import("../packages/core/lib/planCalendar.ts");

const TODAY = "2026-12-22"; // a Tuesday
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const event = (id, iso, completionType = "task") => ({ id: `${id}-${iso}`, taskId: id, completedAt: new Date(`${iso}T12:00:00`).toISOString(), completionType });

/** Daily tasks from 15 December, done on every day before today. `today` is each one's state now. */
function month(...today) {
  const activities = Object.fromEntries(DAYS.map((d) => [d, []]));
  today.forEach((state, i) => {
    for (const day of DAYS) {
      const history = [];
      for (let d = 15; d < 22; d++) if (DAYS[(new Date(2026, 11, d).getDay() + 6) % 7] === day) history.push(event(`t${i}`, `2026-12-${d}`));
      const now = day === "tuesday" ? state : {};
      activities[day].push({ id: `t${i}`, title: "Sample", planId: "p", startTime: "8:00 PM", endTime: "9:00 PM", activeFrom: "2026-12-15", ...now, completionHistory: [...history, ...(now.completionHistory ?? [])] });
    }
  });
  return planMonth({ year: 2026, month: 11, planId: "p", activities, today: TODAY });
}
const DONE = { completed: true, completionHistory: [event("t", TODAY)] };
const MISSED = { missed: true, completionHistory: [event("t", TODAY, "missed")] };
const read = ({ days, scheduled, accuracy, missed, partial }) => ({ today: days[21].status, scheduled, accuracy, missed, partial });

test("today isn't missed while there is still time to do it", () => {
  assert.deepEqual(read(month({})), { today: "upcoming", scheduled: 7, accuracy: 100, missed: 0, partial: 0 });
});

test("today counts once it's done", () => {
  assert.deepEqual(read(month(DONE)), { today: "completed", scheduled: 8, accuracy: 100, missed: 0, partial: 0 });
});

test("today counts as missed when it was marked missed", () => {
  assert.deepEqual(read(month(MISSED)), { today: "missed", scheduled: 8, accuracy: 88, missed: 1, partial: 0 });
});

test("a day half done so far shows it, without lowering accuracy yet", () => {
  assert.deepEqual(read(month(DONE, {})), { today: "partial", scheduled: 7, accuracy: 100, missed: 0, partial: 1 });
});

test("a past day left undone is missed, and time off is blank", () => {
  const activities = Object.fromEntries(DAYS.map((d) => [d, [{ id: "t", title: "Sample", planId: "p", startTime: "8:00 PM", endTime: "9:00 PM", completionHistory: [] }]]));
  const trackingStart = { off: [{ id: "v", startISO: "2026-12-01", endISO: "2026-12-14" }] };
  const { days, missed } = planMonth({ year: 2026, month: 11, planId: "p", activities, today: TODAY, trackingStart });
  assert.equal(days[13].status, "none");
  assert.equal(days[14].status, "missed");
  assert.equal(missed, 7);
});
