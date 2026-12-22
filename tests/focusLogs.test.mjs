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

const { startFocus, focusReducer } = await import("@/lib/focusSession.ts");
const { focusTime, focusLogFor, upsertFocusLog, saveFocusQuietly, focusedSecondsOn, formatFocused, trimFocusLogsForSync, plannedMinutes } = await import("@/lib/focusLogs.ts");
const { emptySchedule, safeMigrate } = await import("@/lib/scheduleMigrate.ts");
const { stampSchedule } = await import("@/lib/stampSchedule.ts");
const { mergeSchedules } = await import("@/lib/mergeSchedule.ts");

const T = Date.parse("2026-12-21T09:00:00Z");
const MIN = 60_000;
const DAY = "2026-12-21";
const hour = { startTime: "9:00 AM", endTime: "10:00 AM" };
const session = (over = {}) => ({ ...startFocus({ taskId: "t1", day: "monday", dateISO: DAY, stepIds: [], now: T }), ...over });
const at = (minutes, task = hour) => focusTime(session(), task, T + minutes * MIN);

test("a normal session saves what the clock says", () => {
  assert.deepEqual(at(52), { seconds: 52 * 60, planned: 60, save: 52 * 60, ask: false });
  assert.equal(at(1).save, 60);
});

test("under a minute saves nothing", () => {
  assert.deepEqual([at(0.9).save, at(0.9).ask], [0, false]);
});

test("a clock left running asks, and stands at the planned length until answered", () => {
  assert.deepEqual([at(250).ask, at(250).save], [true, 3600]);
  assert.equal(at(120).ask, false, "exactly twice is still plausible");
  assert.equal(at(121).ask, true);
  const quick = { startTime: "9:00 AM", endTime: "9:10 AM" };
  assert.equal(at(35, quick).ask, false, "ten minutes running to 35 is under half an hour over");
  assert.equal(at(41, quick).ask, true);
});

test("with no planned length only a very long session asks, and saves nothing meanwhile", () => {
  const open = { startTime: "", endTime: "", allDay: true };
  assert.deepEqual(at(240, open), { seconds: 14400, planned: null, save: 14400, ask: false });
  assert.deepEqual(at(241, open), { seconds: 14460, planned: null, save: 0, ask: true });
});

test("pauses are left out, and a session can cross midnight", () => {
  const paused = focusReducer(session(), { type: "pause", now: T + 20 * MIN });
  const resumed = focusReducer(paused, { type: "resume", now: T + 200 * MIN });
  assert.equal(focusTime(resumed, hour, T + 210 * MIN).seconds, 30 * 60);
  assert.equal(plannedMinutes({ startTime: "11:30 PM", endTime: "12:30 AM" }), 60);
});

test("a split task's planned length is all its blocks", () => {
  assert.equal(plannedMinutes({ ...hour, slots: [hour, { startTime: "2:00 PM", endTime: "2:30 PM" }] }), 90);
});

test("saving a session twice overwrites; two sessions in a day add up", () => {
  const now = T + 30 * MIN;
  let s = upsertFocusLog({}, focusLogFor(session(), 1800, now));
  s = upsertFocusLog(s, focusLogFor(session(), 900, now));
  assert.equal(s.focusLogs.length, 1);
  s = upsertFocusLog(s, focusLogFor(session({ startedAt: T + 60 * MIN }), 600, T + 70 * MIN));
  assert.equal(focusedSecondsOn(s.focusLogs, "t1", DAY), 1500);
  assert.equal(focusedSecondsOn(s.focusLogs, "t1", "2026-12-20"), 0);
  assert.equal(focusedSecondsOn(undefined, "t1", DAY), 0);
  assert.equal(upsertFocusLog(s, focusLogFor(session(), 0, now)).focusLogs.length, 1, "zero removes the row");
});

test("a session from an older build works its start back from the clock", () => {
  const old = session();
  delete old.startedAt;
  assert.equal(focusLogFor(old, 600, T + 10 * MIN).startedAt, new Date(T).toISOString());
});

test("ending without a screen saves the time, or the plan when it ran away", () => {
  const s = { ...emptySchedule() };
  s.activities = { ...s.activities, monday: [{ id: "t1", title: "Read", ...hour }] };
  assert.equal(saveFocusQuietly(s, session(), T + 40 * MIN).focusLogs[0].seconds, 2400);
  assert.equal(saveFocusQuietly(s, session(), T + 400 * MIN).focusLogs[0].seconds, 3600);
  assert.equal(saveFocusQuietly(s, session(), T + 0.5 * MIN), s);
  assert.equal(saveFocusQuietly(s, session({ taskId: "gone" }), T + 40 * MIN), s);
});

test("focus time reads in whole minutes", () => {
  assert.deepEqual([60, 119, 3120, 3900, 7200].map(formatFocused), ["1m", "1m", "52m", "1h 5m", "2h"]);
});

test("the cloud copy drops old sessions only", () => {
  const logs = [focusLogFor(session(), 600, T), focusLogFor(session({ dateISO: "2026-08-01", startedAt: T - 1 }), 600, T)];
  assert.equal(trimFocusLogsForSync(logs, "2026-09-22").length, 1);
});

test("saved time survives a reload, a bad row doesn't, and a version 3 schedule loads unchanged", () => {
  const good = focusLogFor(session(), 600, T);
  const raw = JSON.parse(JSON.stringify({ ...emptySchedule(), focusLogs: [good, { id: "x", taskId: "t1", dateISO: "nope" }] }));
  assert.deepEqual(safeMigrate(raw).focusLogs, [good]);
  const v3 = JSON.parse(JSON.stringify({ ...emptySchedule(), modelVersion: 3 }));
  delete v3.focusLogs;
  const loaded = safeMigrate(v3);
  assert.deepEqual([loaded.modelVersion, loaded.focusLogs], [4, []]);
});

test("two devices' sessions are both kept", () => {
  const base = emptySchedule();
  const a = stampSchedule(base, upsertFocusLog(base, focusLogFor(session(), 600, T)), T + MIN);
  const b = stampSchedule(base, upsertFocusLog(base, focusLogFor(session({ startedAt: T + 5 * MIN }), 300, T)), T + 2 * MIN);
  const merged = mergeSchedules({ schedule: a, lastUpdated: T + MIN }, { schedule: b, lastUpdated: T + 2 * MIN });
  assert.equal(focusedSecondsOn(merged.focusLogs, "t1", DAY), 900);
});
