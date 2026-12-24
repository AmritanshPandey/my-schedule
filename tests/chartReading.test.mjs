import { test } from "node:test";
import assert from "node:assert/strict";
import { barScale, cleanTicks, dayParts, nearestPoint, progressChart, weekParts, weekOutcomes, weekReading } from "../packages/core/lib/chartReading.ts";

test("ticks land on round numbers inside the data", () => {
  assert.deepEqual(cleanTicks(13.8, 35), [15, 20, 25, 30, 35]);
  assert.deepEqual(cleanTicks(0, 2000), [0, 500, 1000, 1500, 2000]);
  assert.deepEqual(cleanTicks(0.1, 0.32), [0.1, 0.15, 0.2, 0.25, 0.3]);
});

test("a flat or broken range still gives a finite axis", () => {
  assert.deepEqual(cleanTicks(5, 5), [5]);
  assert.deepEqual(cleanTicks(NaN, 5), []);
});

test("ticks never outnumber the room for them", () => {
  for (const [min, max] of [[0, 1], [3, 97], [-12, 41], [999, 1001], [0.001, 0.009]]) {
    const ticks = cleanTicks(min, max);
    assert.ok(ticks.length >= 2 && ticks.length <= 6, `${min}-${max}: ${ticks}`);
    assert.ok(ticks.every((t) => t >= min && t <= max), `${min}-${max}: ${ticks}`);
  }
});

test("the crosshair snaps to the nearest logged point", () => {
  const xs = [0, 10, 40].map((x) => ({ x }));
  assert.equal(nearestPoint(xs, -5), 0);
  assert.equal(nearestPoint(xs, 24), 1);
  assert.equal(nearestPoint(xs, 26), 2);
  assert.equal(nearestPoint(xs, 900), 2);
  assert.equal(nearestPoint([], 5), null);
});

const week = (over) => ({ label: "Nov 23", completed: 29, partial: 0, missed: 5, scheduled: 41, pct: 72, isCurrentWeek: true, ...over });

test("a week splits into what happened and what's left, adding up to the schedule", () => {
  assert.deepEqual(weekParts(week({ partial: 2 })), { done: 29, partial: 2, missed: 5, left: 5 });
  assert.equal(weekParts(week({ completed: 40, missed: 5 })).left, 0);
});

test("tasks nobody marked keep their share of an old week, so the split agrees with its percentage", () => {
  const parts = weekParts(week({ isCurrentWeek: false, completed: 22, missed: 2, pct: 54 }));
  assert.equal(parts.left, 17);
  assert.equal(Math.round((parts.done / (parts.done + parts.partial + parts.missed + parts.left)) * 100), 54);
});

test("a week reads out in words", () => {
  assert.equal(weekReading(week({})), "This week: 72%, 29 done, 5 missed");
  assert.equal(weekReading(week({ isCurrentWeek: false, partial: 2 })), "Week of Nov 23: 72%, 29 done, 2 partly done, 5 missed");
});

test("the plan chart spaces points by date and keeps the goal in view", () => {
  const c = progressChart([{ date: "2026-12-01", value: 10 }, { date: "2026-12-03", value: 12 }, { date: "2026-12-11", value: 20 }], 30, { width: 300, height: 150, left: 40, right: 10, top: 20, bottom: 30 });
  assert.deepEqual(c.points.map((p) => p.x), [40, 90, 290]);
  assert.equal(c.points[0].y, 120);
  assert.equal(c.goalY, 20);
  assert.deepEqual(c.ticks.map((t) => t.value), [10, 15, 20, 25, 30]);
  assert.equal(c.baseY, 120);
});

test("the plan chart stays finite with one entry, and has nothing to draw with none", () => {
  const box = { width: 300, height: 150, left: 40, right: 10, top: 20, bottom: 30 };
  assert.equal(progressChart([], 30, box), null);
  const one = progressChart([{ date: "2026-12-01", value: 5 }], undefined, box);
  assert.deepEqual(one.points, [{ x: 165, y: 70 }]);
  assert.equal(one.goalY, null);
});

test("a bar chart's scale starts at zero, tops out on a round figure and has a middle", () => {
  assert.deepEqual(barScale(7), [0, 4, 8]);
  assert.deepEqual(barScale(5), [0, 3, 6]);
  assert.deepEqual(barScale(4250), [0, 2500, 5000]);
  assert.deepEqual(barScale(100), [0, 50, 100]);
  assert.deepEqual(barScale(1), [0, 1, 2]);
  assert.deepEqual(barScale(0), [0, 1, 2]);
  assert.deepEqual(barScale(12.5), [0, 10, 20]);
});

test("every bar fits its scale, and the scale is never mostly empty", () => {
  for (let max = 1; max < 3000; max += 7) {
    const [, half, top] = barScale(max);
    assert.ok(top >= max && top === half * 2, `${max}: ${top}`);
    assert.ok(max <= 2 || max / top > 0.5, `${max}: ${top}`);
    assert.ok(Number.isInteger(half), `${max}: ${half}`);
  }
});

test("a day splits into outcomes that add up to what was planned", () => {
  assert.deepEqual(dayParts({ done: 4, partial: 1, missed: 1, total: 7 }), { done: 4, partial: 1, missed: 1, left: 1 });
  assert.deepEqual(dayParts({ done: 5, partial: 0, missed: 0, total: 5 }), { done: 5, partial: 0, missed: 0, left: 0 });
  // A stale record can hold more outcomes than tasks; nothing goes negative.
  assert.equal(dayParts({ done: 2, partial: 0, missed: 2, total: 3 }).left, 0);
});

test("the week's outcomes count what is still to come apart from what was never marked", () => {
  const days = [
    { done: 3, partial: 0, missed: 1, total: 5, isToday: false, isFuture: false },
    { done: 1, partial: 0, missed: 0, total: 4, isToday: true, isFuture: false },
    { done: 0, partial: 0, missed: 0, total: 6, isToday: false, isFuture: true },
  ];
  assert.deepEqual(weekOutcomes(days), [
    { key: "done", count: 4, text: "done" },
    { key: "missed", count: 1, text: "missed" },
    { key: "unmarked", count: 1, text: "not marked" },
    { key: "left", count: 9, text: "to go" },
  ]);
  assert.deepEqual(weekOutcomes([]), []);
});
