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
test("a duration and a rest side by side stay two figures", () => {
  assert.deepEqual(read("Bike 20min 90s rest", GYM), { title: "Bike", timeMinutes: 20, restSeconds: 90 });
  assert.deepEqual(read("Bike 45min 60s rest", GYM), { title: "Bike", timeMinutes: 45, restSeconds: 60 });
  assert.deepEqual(read("Circuit 5 min 30s rest", GYM), { title: "Circuit", timeMinutes: 5, restSeconds: 30 });
  assert.deepEqual(read("Squat 3x10 1min 30s", GYM), { title: "Squat", targets: { sets: 3, reps: 10 }, restSeconds: 90 });
});
test("a figure is never cut out of a longer one", () => {
  for (const [line, fields] of [
    ["Plank 3 x 1 min", GYM], ["Intervals 8 x 2 min", ["time"]], ["Coke 6 x 330ml", ["quantity", "cost"]],
    ["Coke 6 x 330", ["quantity"]], ["Plank 2,5min", ["time"]],
  ]) assert.deepEqual(read(line, fields), { title: line });
  for (const line of ["Squat 3 x 10 x 60kg", "Squat 3x10x60kg"])
    assert.deepEqual(read(line, GYM), { title: "Squat", targets: { sets: 3, reps: 10, weight: 60, weightUnit: "kg" } });
  assert.deepEqual(read("Read 1,5h", ["time"]), { title: "Read", timeMinutes: 90 });
});
test("prices grouped with points", () => {
  assert.deepEqual(read("Sofa 1.200,50€", ["quantity", "cost"]), { title: "Sofa", cost: 1200.5 });
  assert.deepEqual(read("Sofa €1.200", ["quantity", "cost"]), { title: "Sofa", cost: 1200 });
  assert.deepEqual(read("Tea $4.25", ["cost"]), { title: "Tea", cost: 4.25 });
});
test("a word that only joins the figure on goes with it", () => {
  assert.deepEqual(read("Squat 3x10 at 60kg", GYM), { title: "Squat", targets: { sets: 3, reps: 10, weight: 60, weightUnit: "kg" } });
  assert.deepEqual(read("Read for 20min", ["time"]), { title: "Read", timeMinutes: 20 });
  assert.deepEqual(read("Milk 2 for $4", ["quantity", "cost"]), { title: "Milk", quantity: "2", cost: 4 });
});
test("units spelled out", () => {
  for (const [line, title, quantity] of [
    ["2 tablespoons oil", "oil", "2 tablespoons"], ["500 grams rice", "rice", "500 grams"],
    ["1 litre water", "water", "1 litre"], ["1 ½ cups sugar", "sugar", "1 ½ cups"],
  ]) assert.deepEqual(read(line, ["quantity"]), { title, quantity });
});
test("summary shows a planned increase", () => {
  const progression = { percent: 5, cadence: "weekly", figure: "all", threshold: 80, startISO: "2026-12-01" };
  assert.equal(subtaskSummary({ id: "a", title: "Squat", targets: { sets: 3, reps: 10 }, progression }), "3 × 10 · +5% weekly");
});
test("a weight that stays in the name keeps its x", () => {
  for (const line of ["3 x 10 x 60kg dumbbell press", "Do 3x10x60kg then rest"]) assert.deepEqual(read(line, GYM), { title: line });
});
