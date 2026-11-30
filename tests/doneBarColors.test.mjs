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

const { doneBarColors } = await import("@/packages/core/lib/doneBarColors.ts");

test("nothing done is all amber; everything done is all green", () => {
  assert.deepEqual(doneBarColors(0), ["#f59e0b", "#f59e0b"]);
  assert.deepEqual(doneBarColors(100), ["#16a34a", "#16a34a"]);
  assert.deepEqual(doneBarColors(100, true), ["#22c55e", "#22c55e"]);
});

test("part way, the bar runs from warmer to greener, and greens as it grows", () => {
  const [a, b] = doneBarColors(50);
  assert.notEqual(a, b, "a gradient, not a flat colour");
  const green = (hex) => parseInt(hex.slice(3, 5), 16) - parseInt(hex.slice(1, 3), 16); // G minus R
  assert.ok(green(b) > green(a), "the leading edge is greener than the start");
  assert.ok(green(doneBarColors(75)[1]) > green(doneBarColors(25)[1]), "more done, greener");
});

test("out-of-range input is clamped", () => {
  assert.deepEqual(doneBarColors(-10), doneBarColors(0));
  assert.deepEqual(doneBarColors(140), doneBarColors(100));
});
