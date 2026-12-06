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


const tf = await import("@/packages/core/lib/taskFields.ts");
const { migrate } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { defaultSubtaskFields, subtaskFieldsFor, visibleSubtaskFields, normalizeSubtaskFields, filledSubtaskFields, SUBTASK_FIELDS } = tf;

const strength = { title: "Strength", icon: "barbell" };
const cardio = { title: "Cardio", icon: "run" };
const cooking = { title: "Cooking", icon: "chefhat" };
const shopping = { title: "Shopping", icon: "cart" };

test("strength defaults include sets, weight, rest, progression", () => {
  assert.deepEqual(defaultSubtaskFields(strength), ["time", "setsReps", "weight", "rest", "progression"]);
});
test("cardio defaults to time only", () => {
  assert.deepEqual(defaultSubtaskFields(cardio), ["time"]);
});
test("cooking defaults to quantity", () => {
  assert.deepEqual(defaultSubtaskFields(cooking), ["quantity"]);
});
test("shopping defaults to quantity and cost", () => {
  assert.deepEqual(defaultSubtaskFields(shopping), ["quantity", "cost"]);
});
test("custom, none and missing categories default to time", () => {
  assert.deepEqual(defaultSubtaskFields({ title: "X", icon: "star", fieldKind: "custom" }), ["time"]);
  assert.deepEqual(defaultSubtaskFields(null), ["time"]);
});
test("stored list wins over defaults", () => {
  assert.deepEqual(subtaskFieldsFor({ ...strength, subtaskFields: ["info"] }), ["info"]);
  assert.deepEqual(subtaskFieldsFor({ ...strength, subtaskFields: [] }), []);
  assert.deepEqual(subtaskFieldsFor(strength), defaultSubtaskFields(strength));
});
test("filled fields always visible", () => {
  const entry = { id: "a", task: "x", timeMinutes: 10, deadline: "2026-12-10" };
  assert.deepEqual(visibleSubtaskFields(["time"], entry), ["time", "deadline"]);
  assert.deepEqual(filledSubtaskFields({ id: "a", task: "x", targets: { weight: 5 }, duration: "3x10" }).sort(), ["detail", "weight"]);
});
test("added fields visible", () => {
  assert.deepEqual(visibleSubtaskFields(["time"], { id: "a", task: "x" }, ["info"]), ["time", "info"]);
});
test("menu labels", () => {
  assert.deepEqual(SUBTASK_FIELDS.map((f) => f.label), ["Time", "Sets & reps", "Weight", "Rest", "Increase over time", "Quantity", "Cost", "Detail", "Info", "Deadline"]);
});
test("normalize drops progression without setsReps and unknown keys", () => {
  assert.deepEqual(normalizeSubtaskFields(["progression", "bogus", "time", "time"]), ["time"]);
  assert.deepEqual(normalizeSubtaskFields(["progression", "setsReps"]), ["setsReps", "progression"]);
  assert.equal(normalizeSubtaskFields("x"), undefined);
});
test("normalize falls back to defaults when nothing valid survives, keeps a raw []", () => {
  assert.equal(normalizeSubtaskFields(["bogus"]), undefined);
  assert.equal(normalizeSubtaskFields(["progression"]), undefined);
  assert.deepEqual(normalizeSubtaskFields([]), []);
});
test("an empty category list still shows filled fields", () => {
  const entry = { id: "a", task: "x", timeMinutes: 10, info: "note", deadline: "2026-12-10" };
  assert.deepEqual(visibleSubtaskFields([], entry), ["time", "info", "deadline"]);
});
test("migrate keeps subtaskFields", () => {
  const cats = migrate({ plans: [], activities: {}, progressTrackers: [], metricEntries: [], categories: [
    { id: "c1", title: "Gym", icon: "barbell", color: "orange", subtaskFields: ["time", "info", "nope"] },
    { id: "c2", title: "Other", icon: "star", color: "orange" },
  ] }).categories;
  assert.deepEqual(cats[0].subtaskFields, ["time", "info"]);
  assert.equal("subtaskFields" in cats[1], false);
});
