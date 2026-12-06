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

const { isTaskScheduledOn } = await import("@/packages/core/lib/taskOccurrence.ts");
const { draftToSave, draftFromTask, emptyDraft } = await import("@/packages/core/lib/taskDraft/io.ts");
const { endAfterToUntil } = await import("@/packages/core/lib/taskDraft/summary.ts");
const { combineDuplicateTasks } = await import("@/packages/core/lib/combineDuplicates.ts");
const { taskSiblingKey } = await import("@/packages/core/lib/taskSiblings.ts");
const { normalizeTasks } = await import("@/packages/core/lib/scheduleNormalize.ts");
const { DAYS } = await import("@/packages/core/lib/scheduleConstants.ts");

const task = (extra = {}) => ({ id: "t1", title: "Gym", startTime: "06:00 AM", endTime: "07:00 AM", planId: "", ...extra });
const on = (t, d) => isTaskScheduledOn(t, d, true);

test("every 2 days from anchor", () => {
  const t = task({ recurrence: { type: "daily", interval: 2, anchorISO: "2026-12-07" } });
  assert.equal(on(t, "2026-12-07"), true);
  assert.equal(on(t, "2026-12-08"), false);
  assert.equal(on(t, "2026-12-09"), true);
  assert.equal(on(t, "2026-12-06"), false);
  assert.equal(on(t, "2026-12-05"), false);
});

test("daily honours activeUntil and skipped dates", () => {
  const t = task({
    recurrence: { type: "daily", interval: 1, anchorISO: "2026-12-07" },
    activeUntil: "2026-12-09",
    exceptions: { "2026-12-08": { skipped: true } },
  });
  assert.deepEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].map((d) => on(t, d)), [true, false, true, false]);
});

test("monthly 31st falls back to last day", () => {
  const t = task({ recurrence: { type: "monthly", dayOfMonth: 31, anchorISO: "2026-12-31" } });
  assert.equal(on(t, "2026-12-31"), true);
  assert.equal(on(t, "2027-02-28"), true);
  assert.equal(on(t, "2027-02-27"), false);
  assert.equal(on(t, "2027-03-01"), false);
  assert.equal(on(t, "2027-03-31"), true);
  assert.equal(on(t, "2028-02-29"), true);
});

test("monthly not before anchor", () => {
  const t = task({ recurrence: { type: "monthly", dayOfMonth: 15, anchorISO: "2026-12-20" } });
  assert.equal(on(t, "2026-12-15"), false);
  assert.equal(on(t, "2027-01-15"), true);
  assert.equal(on(t, "2027-01-16"), false);
});

const saveCtx = {
  plans: [], categories: [], todayISO: "2026-12-06", taskId: undefined,
};

function repeatDraft(every, extra = {}) {
  const d = emptyDraft({ activeDay: "mon", todayISO: "2026-12-15" });
  d.title = "Pay rent";
  d.schedule = { ...d.schedule, mode: "repeat", dateISO: "2026-12-15", every, slots: [{ startTime: "09:00", endTime: "09:30" }], ...extra };
  return d;
}

test("draft round-trips month unit", () => {
  const saved = draftToSave(repeatDraft({ unit: "month" }), saveCtx);
  assert.deepEqual(saved.recurrence, { type: "monthly", dayOfMonth: 15, anchorISO: "2026-12-15" });
  assert.deepEqual(saved.repeatDays, [...DAYS]);
  const copies = Object.fromEntries(DAYS.map((d) => [d, { ...saved.taskDraft, id: "x" }]));
  const back = draftFromTask({ ...saved.taskDraft, id: "x" }, copies, "2026-12-06");
  assert.equal(back.schedule.mode, "repeat");
  assert.deepEqual(back.schedule.every, { unit: "month" });
  assert.equal(back.schedule.dateISO, "2026-12-15");
  const again = draftToSave(back, { ...saveCtx, taskId: "x" });
  assert.deepEqual(again.recurrence, saved.recurrence);
});

test("draft round-trips day unit", () => {
  const saved = draftToSave(repeatDraft({ unit: "day", interval: 3 }), saveCtx);
  assert.deepEqual(saved.recurrence, { type: "daily", interval: 3, anchorISO: "2026-12-15" });
  assert.deepEqual(saved.repeatDays, [...DAYS]);
  assert.equal(saved.taskDraft.activeFrom, "2026-12-15"); // starts in the future
  const copies = Object.fromEntries(DAYS.map((d) => [d, { ...saved.taskDraft, id: "x" }]));
  const back = draftFromTask({ ...saved.taskDraft, id: "x" }, copies, "2026-12-06");
  assert.deepEqual(back.schedule.every, { unit: "day", interval: 3 });
  assert.equal(back.schedule.dateISO, "2026-12-15");
  assert.deepEqual(draftToSave(back, { ...saveCtx, taskId: "x" }).recurrence, saved.recurrence);
});

test("after N monthly", () => {
  assert.equal(endAfterToUntil("2026-12-15", { unit: "month" }, [], 3), "2027-02-15");
  const saved = draftToSave(repeatDraft({ unit: "month" }, { end: { kind: "after", count: 3 } }), saveCtx);
  assert.equal(saved.taskDraft.activeUntil, "2027-02-15");
  const t = { ...saved.taskDraft, id: "x" };
  assert.equal(on(t, "2027-02-15"), true);
  assert.equal(on(t, "2027-03-15"), false);
});

test("after N monthly on the 31st lands where the rule does", () => {
  const saved = draftToSave(repeatDraft({ unit: "month" }, { dateISO: "2026-12-31", end: { kind: "after", count: 3 } }), saveCtx);
  assert.equal(saved.taskDraft.activeUntil, "2027-02-28");
  assert.equal(on({ ...saved.taskDraft, id: "x" }, "2027-02-28"), true);
});

test("after N daily", () => {
  const saved = draftToSave(repeatDraft({ unit: "day", interval: 2 }, { end: { kind: "after", count: 4 } }), saveCtx);
  assert.equal(saved.taskDraft.activeUntil, "2026-12-21");
  assert.equal(on({ ...saved.taskDraft, id: "x" }, "2026-12-21"), true);
});

test("all-day works with the day unit", () => {
  const saved = draftToSave(repeatDraft({ unit: "day", interval: 2 }, { allDay: true, slots: [] }), saveCtx);
  assert.equal(saved.taskDraft.allDay, true);
  assert.equal(saved.recurrence.type, "daily");
});

test("combineDuplicates leaves a daily task alone", () => {
  const mk = (id, startTime, endTime) => task({ id, startTime, endTime, recurrence: { type: "daily", interval: 1, anchorISO: "2026-12-01" } });
  const monthly = (id, startTime, endTime) => task({ id, startTime, endTime, recurrence: { type: "monthly", dayOfMonth: 5, anchorISO: "2026-12-05" } });
  for (const make of [mk, monthly]) {
    const schedule = {
      plans: [],
      activities: Object.fromEntries(DAYS.map((d) => [d, [make("a", "06:00 AM", "07:00 AM"), make("b", "08:00 AM", "09:00 AM")]])),
    };
    const out = combineDuplicateTasks(schedule);
    assert.equal(out.combined.length, 0);
    assert.equal(out.schedule, schedule);
  }
});

test("sibling keys tell daily and monthly rules apart", () => {
  const d1 = task({ recurrence: { type: "daily", interval: 2, anchorISO: "2026-12-01" } });
  const d2 = task({ recurrence: { type: "daily", interval: 3, anchorISO: "2026-12-01" } });
  const m = task({ recurrence: { type: "monthly", dayOfMonth: 5, anchorISO: "2026-12-05" } });
  const keys = new Set([d1, d2, m, task()].map(taskSiblingKey));
  assert.equal(keys.size, 4);
  assert.ok(!taskSiblingKey(m).includes("undefined"));
});

test("normalizer keeps valid and drops malformed day/month rules", () => {
  const norm = (recurrence) => normalizeTasks([{ id: "a", title: "x", startTime: "", endTime: "", planId: "p", recurrence }], "p")[0];
  assert.deepEqual(norm({ type: "daily", interval: 2, anchorISO: "2026-12-01" }).recurrence, { type: "daily", interval: 2, anchorISO: "2026-12-01" });
  assert.deepEqual(norm({ type: "monthly", dayOfMonth: 31, anchorISO: "2026-12-01" }).recurrence?.dayOfMonth, 31);
  assert.equal(norm({ type: "daily", interval: 0, anchorISO: "2026-12-01" }).recurrence, undefined);
  assert.equal(norm({ type: "daily", interval: 2 }).recurrence, undefined);
  assert.equal(norm({ type: "monthly", dayOfMonth: 32, anchorISO: "2026-12-01" }).recurrence, undefined);
  assert.equal(norm({ type: "monthly", dayOfMonth: 5, anchorISO: "soon" }).recurrence, undefined);
});
