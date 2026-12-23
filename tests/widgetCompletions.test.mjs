/**
 * The widget's Done taps (packages/core/lib/widgetCompletions.ts): a tap only
 * ever completes, lands on the right block of a split task, and a tap from a
 * day that has rolled over replaces that day's miss.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

function resolveWithTsFallback(url, context, nextResolve) {
  try { return nextResolve(url, context); } catch {
    try { return nextResolve(`${url}.ts`, context); } catch { return nextResolve(`${url}.tsx`, context); }
  }
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) return resolveWithTsFallback(new URL(`../${specifier.slice(2)}`, import.meta.url).href, context, nextResolve);
    try { return nextResolve(specifier, context); } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        return resolveWithTsFallback(new URL(specifier, context.parentURL).href, context, nextResolve);
      }
      throw error;
    }
  },
});

const core = (name) => import(`@/packages/core/lib/${name}.ts`);
const { applyWidgetCompletion, applyWidgetCompletions, parseWidgetCompletions } = await core("widgetCompletions");
const { completionForDate, isTaskCompleted } = await core("taskCompletion");
const { selectWidgetDay } = await core("widgetSnapshot");
const { localISODate, addDaysToISO } = await core("dateUtils");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const weekday = (iso) => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const TODAY = localISODate(new Date());
const YESTERDAY = addDaysToISO(TODAY, -1);
const at = (iso, time = "12:00") => new Date(`${iso}T${time}:00`).toISOString();

const task = (o = {}) => ({ id: "t", title: "Run", startTime: "7:00 AM", endTime: "8:00 AM", ...o });
const split = (o = {}) => task({ slots: [{ startTime: "9:00 AM", endTime: "10:00 AM" }, { startTime: "2:00 PM", endTime: "3:00 PM" }], ...o });

function schedule(byDay = {}) {
  return {
    goals: [], goalConnections: [], plans: [], categories: [], progressTrackers: [], metricEntries: [], milestones: [], rituals: [],
    ritualCompletions: [], notes: [], events: [], sessions: [], preferences: {},
    activities: { ...Object.fromEntries(DAYS.map((d) => [d, []])), ...byDay },
  };
}
const on = (iso, t) => schedule({ [weekday(iso)]: [t] });
const stored = (s, iso) => s.activities[weekday(iso)].find((t) => t.id === "t");

test("a tap from today's widget completes the task", () => {
  const s = applyWidgetCompletion(on(TODAY, task()), { taskId: "t", dateISO: TODAY }, TODAY);
  assert.equal(isTaskCompleted(stored(s, TODAY), 0), true);
});

test("a tap never un-ticks a task that's already done", () => {
  const once = applyWidgetCompletion(on(TODAY, task()), { taskId: "t", dateISO: TODAY }, TODAY);
  const twice = applyWidgetCompletion(once, { taskId: "t", dateISO: TODAY }, TODAY);
  assert.equal(isTaskCompleted(stored(twice, TODAY), 0), true);
  assert.equal(twice, once, "nothing changes");
});

test("a tap on a task marked missed since leaves the miss alone", () => {
  const s0 = on(TODAY, task({ missed: true, missedAt: new Date().toISOString() }));
  assert.equal(applyWidgetCompletion(s0, { taskId: "t", dateISO: TODAY }, TODAY), s0);
});

test("a split task's tap ticks only the block the widget showed", () => {
  const s = applyWidgetCompletion(on(TODAY, split()), { taskId: "t", dateISO: TODAY, slotIndex: 0 }, TODAY);
  assert.deepEqual(stored(s, TODAY).completedSlotIndices, [0]);
  assert.equal(selectWidgetDay(s, TODAY).items[0].slotIndex, 1, "the widget moves on to the next block");
});

test("a tap from a day that rolled over replaces that day's miss", () => {
  const missed = { id: "m", taskId: "t", completionType: "missed", completedAt: at(YESTERDAY) };
  const s = applyWidgetCompletion(on(YESTERDAY, task({ completionHistory: [missed] })), { taskId: "t", dateISO: YESTERDAY }, TODAY);
  const day = completionForDate(stored(s, YESTERDAY), YESTERDAY);
  assert.equal(day.completed, true);
  assert.equal(day.missed, false);
});

test("a split task's block from a rolled-over day is done instead of missed", () => {
  const missed = { id: "m", taskId: "t", completionType: "missed", completedAt: at(YESTERDAY), slotIndex: 1 };
  const s = applyWidgetCompletion(on(YESTERDAY, split({ completionHistory: [missed] })), { taskId: "t", dateISO: YESTERDAY, slotIndex: 1 }, TODAY);
  const history = stored(s, YESTERDAY).completionHistory;
  assert.ok(!history.some((e) => e.completionType === "missed"));
  assert.deepEqual(completionForDate(stored(s, YESTERDAY), YESTERDAY).completedSlotIndices, [1]);
});

test("taps for unknown tasks, commitments and future days are ignored", () => {
  const s0 = on(TODAY, task({ taskType: "commitment" }));
  assert.equal(applyWidgetCompletion(s0, { taskId: "t", dateISO: TODAY }, TODAY), s0);
  assert.equal(applyWidgetCompletion(s0, { taskId: "nope", dateISO: TODAY }, TODAY), s0);
  const s1 = on(TODAY, task());
  assert.equal(applyWidgetCompletion(s1, { taskId: "t", dateISO: addDaysToISO(TODAY, 1) }, TODAY), s1);
});

test("the queue parses what the widget writes and drops anything malformed", () => {
  const json = JSON.stringify([
    { taskId: "a", dateISO: "2026-12-08", at: "x" },
    { taskId: "b", dateISO: "2026-12-08", slotIndex: 1 },
    { taskId: 3, dateISO: "2026-12-08" },
    { taskId: "c", dateISO: "Tuesday" },
    null,
  ]);
  assert.deepEqual(parseWidgetCompletions(json), [
    { taskId: "a", dateISO: "2026-12-08" },
    { taskId: "b", dateISO: "2026-12-08", slotIndex: 1 },
  ]);
  assert.deepEqual(parseWidgetCompletions("not json"), []);
  assert.deepEqual(parseWidgetCompletions(null), []);
});

test("several queued taps apply in order", () => {
  const s0 = schedule({ [weekday(TODAY)]: [task(), task({ id: "u", title: "Read" })] });
  const s = applyWidgetCompletions(s0, [{ taskId: "t", dateISO: TODAY }, { taskId: "u", dateISO: TODAY }], TODAY);
  assert.ok(s.activities[weekday(TODAY)].every((t) => isTaskCompleted(t, 0)));
});

test("the agenda keeps the whole day in order, done ones included", () => {
  const s0 = schedule({ [weekday(TODAY)]: [task({ id: "late", title: "Read", startTime: "9:00 PM", endTime: "9:30 PM" }), task()] });
  const s = applyWidgetCompletion(s0, { taskId: "t", dateISO: TODAY }, TODAY);
  const day = selectWidgetDay(s, TODAY);
  assert.deepEqual(day.agenda.map((a) => [a.id, a.status]), [["t", "done"], ["late", "open"]]);
  assert.deepEqual(day.items.map((i) => i.id), ["late"], "only open tasks are next up");
});

test("a split task gives the widget one row per block, so the next block follows a tick", () => {
  const day0 = selectWidgetDay(on(TODAY, split()), TODAY);
  assert.deepEqual(day0.items.map((i) => i.slotIndex), [0, 1]);
  const s = applyWidgetCompletion(on(TODAY, split()), { taskId: "t", dateISO: TODAY, slotIndex: 0 }, TODAY);
  const day = selectWidgetDay(s, TODAY);
  assert.deepEqual(day.items.map((i) => i.slotIndex), [1]);
  assert.deepEqual(day.agenda.map((a) => [a.slotIndex, a.status]), [[0, "done"], [1, "open"]]);
});

const withRun = (o = {}) => ({
  ...schedule(),
  sessions: [{ id: "r", planId: "p", title: "Long run", dateISO: TODAY, tasks: [], status: "planned", createdAt: at(TODAY), updatedAt: at(TODAY), ...o }],
});

test("a tap on a planned run marks it done, once", () => {
  const tap = { taskId: "r", dateISO: TODAY };
  const next = applyWidgetCompletions(withRun(), [tap, tap], TODAY);
  assert.equal(next.sessions[0].status, "done");
  assert.equal(next.sessionLogs.filter((l) => l.sessionId === "r").length, 1);
});

test("a tap leaves a run alone when it was skipped or moved since, or hasn't come yet", () => {
  for (const o of [{ status: "skipped" }, { dateISO: "2099-01-01" }]) {
    const s = withRun(o);
    assert.equal(applyWidgetCompletions(s, [{ taskId: "r", dateISO: TODAY }], TODAY), s);
  }
  const later = withRun({ dateISO: "2099-01-01" });
  assert.equal(applyWidgetCompletions(later, [{ taskId: "r", dateISO: "2099-01-01" }], TODAY), later);
});
