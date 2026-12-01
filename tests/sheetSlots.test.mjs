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

const { slotMinutes, lengthLabel, slotRange, slotFrom, nextDateOn, inWeekOrder } = await import("@/components/task/sheet/slots.ts");

test("slotMinutes measures a slot, across midnight too", () => {
  assert.equal(slotMinutes({ startTime: "06:30 AM", endTime: "07:15 AM" }), 45);
  assert.equal(slotMinutes({ startTime: "11:30 PM", endTime: "12:15 AM" }), 45);
  assert.equal(slotMinutes({ startTime: "", endTime: "07:15 AM" }), null);
});

test("lengthLabel reads as minutes and hours", () => {
  assert.equal(lengthLabel(45), "45m");
  assert.equal(lengthLabel(60), "1h");
  assert.equal(lengthLabel(75), "1h 15m");
});

test("slotFrom builds a display slot and wraps midnight", () => {
  assert.deepEqual(slotFrom(6 * 60 + 30, 45), { startTime: "06:30 AM", endTime: "07:15 AM" });
  assert.equal(slotFrom(23 * 60 + 30, 45).endTime, "12:15 AM");
  assert.equal(slotRange(slotFrom(6 * 60 + 30, 45)), "6:30 AM – 7:15 AM");
});

test("nextDateOn finds the next date on the given weekdays", () => {
  // 2026-11-30 is a Monday.
  assert.equal(nextDateOn(["monday"], "2026-11-30"), "2026-11-30");
  assert.equal(nextDateOn(["thursday", "tuesday"], "2026-11-30"), "2026-12-01");
  assert.equal(nextDateOn(["sunday"], "2026-12-31"), "2027-01-03");
  assert.equal(nextDateOn([], "2026-11-30"), "2026-11-30");
  assert.deepEqual(inWeekOrder(["sunday", "monday"]), ["monday", "sunday"]);
});
