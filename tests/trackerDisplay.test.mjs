import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Same shim as tests/availableSlots.test.mjs / tests/goal.test.mjs.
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


const { buildTrackerStat } = await import("../lib/trackerStats.ts");
const { buildCheckIn } = await import("../lib/trackerCadence.ts");
const D = await import("../lib/trackerDisplay.ts");

const TODAY = "2026-12-20"; // a Sunday
let seq = 0;
const entry = (date, value, trackerId = "t1") => ({ id: `e${seq++}`, planId: "p1", trackerId, value, date });
const tracker = (over = {}) => ({ id: "t1", planId: "p1", title: "Words", type: "number", unit: "words", goalDirection: "increase_good", ...over });
const stat = (over, entries) => buildTrackerStat(tracker(over), [], entries, TODAY);
const checkIn = (over, entries, plans = []) => buildCheckIn(tracker(over), entries, TODAY, undefined, plans);
const gap = (delta, ahead = delta >= 0) => ({ expected: 0, actual: 0, delta, ahead });

test("a gap is told at the precision the tracker is logged in", () => {
  const words = stat({ goalValue: 2000 }, [entry("2026-12-10", 1400.5), entry("2026-12-18", 1527.3)]);
  assert.deepEqual(D.trackerVerdict(words, gap(-381.76)), { text: "382 behind plan", tone: "behind" });
  const users = stat({ goalValue: 10 }, [entry("2026-12-18", 8)]);
  assert.deepEqual(D.trackerVerdict(users, gap(3.33)), { text: "3 ahead of plan", tone: "good" });
  const weight = stat({ goalValue: 75, goalDirection: "decrease_good" }, [entry("2026-12-18", 102.4)]);
  assert.equal(D.trackerVerdict(weight, gap(0.64, false)).text, "0.6 behind plan");
});

test("a gap that rounds to nothing is on plan", () => {
  const users = stat({ goalValue: 10 }, [entry("2026-12-18", 8)]);
  assert.deepEqual(D.trackerVerdict(users, gap(-0.3)), { text: "On plan", tone: "good" });
  assert.equal(D.trackerVerdict(users, gap(0)).text, "On plan");
});

test("a due check-in outranks the plan verdict in the list", () => {
  const old = [entry("2026-12-11", 8)];
  const s = stat({ goalValue: 10 }, old);
  assert.deepEqual(D.trackerRowStatus(s, checkIn({}, old), gap(-2)), { text: "Due this week", tone: "due" });
  const older = [entry("2026-11-02", 8)];
  assert.deepEqual(D.trackerRowStatus(stat({}, older), checkIn({}, older), null), { text: "Missed last week", tone: "overdue" });
  const now = [entry("2026-12-15", 8)];
  assert.equal(D.trackerRowStatus(stat({ goalValue: 10 }, now), checkIn({}, now), gap(-2)).text, "2 behind plan");
});

test("a paused plan's tracker says so and asks for nothing", () => {
  const old = [entry("2026-12-01", 8)];
  assert.equal(D.trackerRowStatus(stat({}, old), checkIn({}, old, [{ id: "p1", status: "paused" }]), gap(-2)).text, "Paused");
});

test("a daily target counts down, then is met", () => {
  const ml = { unit: "ml", dailyTarget: 2000 };
  assert.equal(D.trackerVerdict(stat(ml, [entry(TODAY, 500)]), null).text, "1,500 left today");
  assert.deepEqual(D.trackerVerdict(stat(ml, [entry(TODAY, 2500)]), null), { text: "Target met", tone: "good" });
  assert.equal(D.targetLabel(stat(ml, []), undefined), "of 2,000");
});

test("without a plan the last change is told, green only when it's the good way", () => {
  const down = [entry("2026-12-10", 82), entry("2026-12-18", 81.2)];
  assert.deepEqual(D.trackerVerdict(stat({ goalDirection: "decrease_good" }, down), null), { text: "Down 0.8 since last time", tone: "good" });
  assert.equal(D.trackerVerdict(stat({}, down), null).tone, "quiet");
  assert.equal(D.trackerVerdict(stat({}, [entry("2026-12-18", 8)]), null), null);
  const once = [entry("2026-12-18", 8)];
  assert.equal(D.trackerRowStatus(stat({}, once), checkIn({}, once), null).text, "Logged this week");
});

test("a target reads as something to come down to when less is better", () => {
  assert.equal(D.targetLabel(stat({ goalValue: 75 }, [entry("2026-12-18", 81.2)]), "decrease_good"), "target 75");
  assert.equal(D.targetLabel(stat({ goalValue: 35 }, [entry("2026-12-18", 30.8)]), "increase_good"), "of 35");
  assert.equal(D.targetLabel(stat({}, [entry("2026-12-18", 8)]), undefined), null);
});

test("figures: thousands grouped, float noise dropped, no negative zero", () => {
  assert.equal(D.formatFigure(1527.3, 0), "1,527");
  assert.equal(D.formatFigure(0.1 + 0.2), "0.3");
  assert.equal(D.formatFigure(-0.001), "0");
});

test("due trackers come first, missed ones before them, the rest in order", () => {
  const rows = [["a", 0, 0], ["b", 1, 0], ["c", 0, 0], ["d", 1, 1]];
  assert.deepEqual(D.orderByDue(rows, (r) => ({ due: !!r[1], overdue: !!r[2] })).map((r) => r[0]), ["d", "b", "a", "c"]);
});

test("entries are newest first, the later of two on a day ahead, and only this tracker's", () => {
  const list = [entry("2026-12-01", 1), entry("2026-12-03", 2), entry("2026-12-03", 3), entry("2026-12-04", 9, "t2"), entry("2026-10-01", 4)];
  assert.deepEqual(D.recentEntries(list, "t1", "2026-11-01").map((e) => e.value), [3, 2, 1]);
});

test("the chart runs on time, with the plan as its reference", () => {
  const s = stat({ goalValue: 10 }, [entry("2026-12-01", 0), entry("2026-12-03", 2), entry("2026-12-11", 5)]);
  const c = D.trackerChart(s, [{ date: "2026-12-01", value: 0 }, { date: "2026-12-21", value: 10 }], 212, 112);
  assert.deepEqual(c.line.map((p) => p.x), [6, 26, 106]);
  assert.deepEqual(c.reference, [{ x: 6, y: 106 }, { x: 206, y: 6 }]);
  assert.equal(c.referenceLabel, "Plan");
  assert.equal(c.start, "Dec 1");
  assert.equal(c.end, "Dec 21");
  assert.equal(c.summary, "Words: from 0 words on Dec 1 to 5 words on Dec 11. Plan: 10 words on Dec 21.");
});

test("charts with little in them stay finite", () => {
  assert.equal(D.trackerChart(stat({}, []), null, 200, 100), null);
  assert.equal(D.trackerChart(stat({ goalValue: 10 }, []), null, 200, 100), null);
  const one = D.trackerChart(stat({}, [entry("2026-12-01", 5)]), null, 200, 100);
  assert.deepEqual(one.line, [{ x: 100, y: 50 }]);
  assert.equal(one.end, null);
  const flat = D.trackerChart(stat({}, [entry("2026-12-01", 5), entry("2026-12-02", 5)]), null, 200, 100);
  assert.ok(flat.line.every((p) => Number.isFinite(p.x) && p.y === 50));
  const planOnly = D.trackerChart(stat({ goalValue: 10 }, []), [{ date: "2026-12-01", value: 0 }, { date: "2026-12-21", value: 10 }], 200, 100);
  assert.equal(planOnly.line.length, 0);
  assert.match(planOnly.summary, /nothing logged yet/);
});

test("the log sheet recalls the last entry, or today's running total", () => {
  assert.equal(D.lastValueLabel({ value: 1527.3, date: "2026-12-14" }, undefined, "words", TODAY), "Last time 1,527.3 on Dec 14");
  assert.equal(D.lastValueLabel({ value: 8, date: TODAY }, undefined, "", TODAY), "Last time 8 today");
  assert.equal(D.lastValueLabel(undefined, 1250, "ml", TODAY), "1,250 ml so far today");
  assert.equal(D.lastValueLabel(undefined, 0, "ml", TODAY), null);
});

test("a tracker's chart leaves room for its scale and keeps everything inside it", () => {
  const s = stat({ goalValue: 10 }, [entry("2026-12-01", 0), entry("2026-12-11", 5)]);
  const pad = { left: 44, right: 10, top: 54, bottom: 8 };
  const c = D.trackerChart(s, null, 300, 200, pad);
  assert.deepEqual(c.line.map((p) => p.x), [44, 290]);
  assert.equal(c.baseY, 192);
  assert.deepEqual(c.ticks[0], { value: 0, y: 192 });
  assert.ok(c.ticks.length >= 2 && c.ticks.every((t) => t.y >= 54 && t.y <= 192));
  assert.deepEqual(c.reference, [{ x: 44, y: 54 }, { x: 290, y: 54 }]);
});
