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


const { parseSubtaskLine, subtaskSummary, subtaskLineHint, subtaskWords, withSubtaskField, setCategorySubtaskFields } = await import("@/lib/subtaskLine");
const { TASK_FIELD_TEMPLATES } = await import("@/lib/taskFields");

const GYM = ["time", "setsReps", "weight", "rest", "progression"];
const read = (line, fields) => {
  const { info, duration, ...rest } = parseSubtaskLine(line, fields);
  assert.equal(info, ""); assert.equal(duration, "");
  return rest;
};

test("gym lines", () => {
  assert.deepEqual(read("Squat 3x10 60kg", GYM), { title: "Squat", targets: { sets: 3, reps: 10, weight: 60, weightUnit: "kg" } });
  assert.deepEqual(read("Squat 3 × 10 @ 62,5 kg, 90s", GYM), { title: "Squat", targets: { sets: 3, reps: 10, weight: 62.5, weightUnit: "kg" }, restSeconds: 90 });
  assert.deepEqual(read("Row 3 sets of 8 135lb rest 2min", GYM), { title: "Row", targets: { sets: 3, reps: 8, weight: 135, weightUnit: "lb" }, restSeconds: 120 });
  assert.deepEqual(read("Plank 3 sets 1min", GYM), { title: "Plank", targets: { sets: 3 }, timeMinutes: 1 });
});
test("time", () => {
  assert.deepEqual(read("Read chapter 4 20min", ["time"]), { title: "Read chapter 4", timeMinutes: 20 });
  assert.deepEqual(read("Revise 1h 30m", ["time"]), { title: "Revise", timeMinutes: 90 });
});
test("quantity and cost", () => {
  const SHOP = ["quantity", "cost"];
  assert.deepEqual(read("Milk 2 $4", SHOP), { title: "Milk", quantity: "2", cost: 4 });
  assert.deepEqual(read("Rice 2 kg ₹120", SHOP), { title: "Rice", quantity: "2 kg", cost: 120 });
  assert.deepEqual(read("Eggs x12", ["quantity"]), { title: "Eggs", quantity: "12" });
  assert.deepEqual(read("2 cups flour", ["quantity"]), { title: "flour", quantity: "2 cups" });
});
test("text that isn't a figure stays in the name", () => {
  for (const [line, fields] of [
    ["Swim 400m", ["time"]], ["5 minute abs", ["time"]], ["Bench 60kg", ["time"]],
    ["7 Up", ["quantity", "cost"]], ["Plank 45s", GYM], ["Plank 3x45s", GYM],
    ["Squat 3x10-12", GYM], ["3x10", GYM], ["20min", ["time"]], ["Call the bank", GYM],
  ]) assert.deepEqual(read(line, fields), { title: line });
});
test("summary shows every value, whatever the category shows", () => {
  assert.equal(subtaskSummary({ id: "a", title: "Squat", targets: { sets: 3, reps: 10, weight: 60 }, restSeconds: 90 }), "3 × 10 · 60 kg · 90s rest");
  assert.equal(subtaskSummary({ id: "a", title: "Milk", quantity: "2", cost: 4 }), "2 · 4");
  assert.equal(subtaskSummary({ id: "a", title: "Essay", deadline: "2026-12-24" }), "Due Dec 24");
  assert.equal(subtaskSummary({ id: "a", title: "Squat" }), "");
});
test("every hint is read by its own category", () => {
  for (const f of [GYM, ["quantity", "cost"], ["quantity"], ["time"]])
    assert.ok(Object.keys(read(subtaskLineHint(f), f)).length > 1);
  assert.equal(subtaskLineHint([]), "Name");
});
test("words", () => {
  assert.deepEqual(subtaskWords(TASK_FIELD_TEMPLATES.fitness), { heading: "Exercises", one: "exercise", many: "exercises" });
  assert.deepEqual(subtaskWords(TASK_FIELD_TEMPLATES.travel), { heading: "Packing list", one: "item", many: "items" });
  assert.deepEqual(subtaskWords(null), { heading: "Subtasks", one: "subtask", many: "subtasks" });
});
test("withSubtaskField starts from the defaults and keeps menu order", () => {
  const cat = { id: "c", title: "Reading", icon: "book", color: "blue" };
  assert.deepEqual(withSubtaskField(cat, "detail"), ["time", "detail"]);
  assert.deepEqual(withSubtaskField({ ...cat, subtaskFields: ["detail"] }, "time"), ["time", "detail"]);
  assert.deepEqual(withSubtaskField(cat, "progression"), ["time", "setsReps", "progression"]);
});
test("amounts people paste", () => {
  assert.deepEqual(read("1 1/2 cups milk", ["quantity"]), { title: "milk", quantity: "1 1/2 cups" });
  assert.deepEqual(read("Laptop ₹1,20,000", ["cost"]), { title: "Laptop", cost: 120000 });
  assert.deepEqual(read("Coffee 4,50€", ["cost"]), { title: "Coffee", cost: 4.5 });
  assert.deepEqual(read("Squat 3x10 1min 30s rest", GYM), { title: "Squat", targets: { sets: 3, reps: 10 }, restSeconds: 90 });
});
test("a zero figure stays in the name instead of vanishing on save", () => {
  for (const line of ["Squat 3x0", "Warm up 0min"]) assert.deepEqual(read(line, GYM), { title: line });
});
test("setting a category's subtask fields, and putting back the defaults exactly", () => {
  const cats = [{ id: "c", title: "Reading", icon: "book", color: "blue" }, { id: "d", title: "Gym", icon: "barbell", color: "emerald" }];
  const set = setCategorySubtaskFields(cats, "c", ["time", "detail"]);
  assert.deepEqual(set[0], { ...cats[0], subtaskFields: ["time", "detail"] });
  assert.equal(set[1], cats[1]);
  assert.deepEqual(setCategorySubtaskFields(set, "c", undefined), cats);
  assert.equal("subtaskFields" in setCategorySubtaskFields(set, "c", undefined)[0], false);
});
