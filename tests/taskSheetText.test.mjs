/**
 * Coverage for the short task sheet's shared text: which options show without
 * opening "More options", what the "When" row says, and the guess note.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

function withTs(url, context, nextResolve) {
  try { return nextResolve(url, context); } catch { return nextResolve(`${url}.ts`, context); }
}
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) return withTs(new URL(`../${specifier.slice(2)}`, import.meta.url).href, context, nextResolve);
    try { return nextResolve(specifier, context); } catch (error) {
      if (specifier.startsWith(".") && context.parentURL) return withTs(new URL(specifier, context.parentURL).href, context, nextResolve);
      throw error;
    }
  },
});

const { emptyDraft, optionsWithValue, dayChoice, showsDayChoice, whenHeading, repeatEndNote, guessNote, pastEndText, dayLabel, subtaskChips } = await import("@/packages/core/lib/taskDraft/index.ts");
const { subtaskWords } = await import("@/packages/core/lib/subtaskLine.ts");
const { SUBTASK_MODE_LABEL } = await import("@/packages/core/lib/subtaskModeCopy.ts");

const TODAY = "2026-11-30";
const draft = (over = {}, sch = {}) => {
  const d = emptyDraft({ activeDay: "monday", todayISO: TODAY, anyTime: true });
  return { ...d, ...over, schedule: { ...d.schedule, ...sch } };
};
const step = { id: "s", title: "Warm up", info: "", duration: "" };

test("a new task shows no options, and each one set shows by itself", () => {
  const set = (d, ctx) => [...optionsWithValue(d, ctx)].sort();
  assert.deepEqual(set(draft()), []);
  assert.deepEqual(set(draft({ goalId: "g1" })), ["goal"]);
  assert.deepEqual(set(draft({ planId: "p1", categoryId: "c1" })), ["category", "goal"]);
  assert.deepEqual(set(draft({ routineId: "r1" })), ["goal"]);
  assert.deepEqual(set(draft({ subtasks: [step], details: { pages: "20" } })), ["details", "steps"]);
  assert.deepEqual(set(draft({ subtasks: [{ ...step, title: " " }], details: { pages: " " } })), []);
  for (const over of [{ note: "x" }, { streak: true }, { reminderLead: 0 }, { stepBuffer: 5, subtasks: [step, step] }]) assert.ok(optionsWithValue(draft(over)).has("more"));
  assert.ok(optionsWithValue(draft(), { merged: true }).has("more"));
  assert.deepEqual(set(draft({ taskType: "commitment", goalId: "g1", subtasks: [step] })), ["hold"], "held time has no goal or steps");
});

test("a guess is named in the note, and doesn't open a row", () => {
  const d = draft({ planId: "p1", categoryId: "c1", guessed: new Set(["plan", "category"]) });
  assert.deepEqual([...optionsWithValue(d)], []);
  assert.equal(guessNote(d, { source: "match", title: "Gym", place: "Get fit", category: "Health" }), "Same as your Gym task: Get fit, Health.");
  assert.equal(guessNote(d, { source: "similar", place: "Get fit", category: "Health" }), "Suggested from a similar task: Get fit, Health.");
  assert.equal(guessNote(draft({ guessed: new Set(["time"]) }), { source: "match", title: "Gym" }), "Same as your Gym task.");
  assert.equal(guessNote(draft(), { source: "match", title: "Gym" }), null);
});

test("the When row knows today, tomorrow and any other day", () => {
  assert.equal(dayChoice(draft().schedule, TODAY), "today");
  assert.equal(dayChoice(draft({}, { dateISO: "2026-12-01" }).schedule, TODAY), "tomorrow");
  assert.equal(dayChoice(draft({}, { dateISO: "2026-12-09" }).schedule, TODAY), "other");
  assert.equal(whenHeading(draft().schedule), "When");
  assert.equal(whenHeading(draft({}, { mode: "repeat" }).schedule), "Starts");
  // A repeat already going isn't one tap from losing its past days.
  assert.equal(showsDayChoice(draft({}, { mode: "repeat", dateISO: "2026-11-02" }).schedule, TODAY), false);
  assert.equal(showsDayChoice(draft({}, { mode: "repeat" }).schedule, TODAY), true);
  // Nor is one that never stored a start: it loads on today's date, which isn't when it began.
  assert.equal(showsDayChoice(draft({}, { mode: "repeat", loadedDateISO: TODAY, hadActiveFrom: false }).schedule, TODAY), false);
  assert.equal(showsDayChoice(draft({}, { mode: "repeat", dateISO: "2026-12-07", loadedDateISO: "2026-12-07", hadActiveFrom: true }).schedule, TODAY), true);
  assert.equal(showsDayChoice(draft({}, { dateISO: "2026-11-02" }).schedule, TODAY), true);
  assert.equal(showsDayChoice(draft({}, { mode: "custom" }).schedule, TODAY), false);
});

test("a repeat says when it ends, and a date past the goal's end says so", () => {
  assert.equal(repeatEndNote(draft({}, { mode: "repeat" }).schedule), null);
  assert.equal(repeatEndNote(draft({}, { mode: "repeat", end: { kind: "on", dateISO: "2026-12-20" } }).schedule), "Until Dec 20");
  assert.equal(repeatEndNote(draft({}, { mode: "repeat", end: { kind: "after", count: 10 } }).schedule), "10 times");
  assert.equal(repeatEndNote(draft({}, { mode: "range", untilISO: "2026-12-20" }).schedule), "Until Dec 20");
  assert.deepEqual(pastEndText({ name: "Get fit", endISO: "2027-01-22", lastISO: "2027-02-03" }), {
    message: "This is after Get fit ends on Jan 22.", action: "Move the end to Feb 3",
  });
  // Dates in different years say which.
  assert.deepEqual(pastEndText({ name: "Get fit", endISO: "2027-01-14", lastISO: "2028-01-10" }), {
    message: "This is after Get fit ends on Jan 14, 2027.", action: "Move the end to Jan 10, 2028",
  });
  assert.equal(dayLabel("2026-12-20", TODAY), "Dec 20");
  assert.equal(dayLabel("2028-01-10", TODAY), "Jan 10, 2028");
  // The coming year needs none until the same day comes round again.
  assert.equal(dayLabel("2027-01-22", TODAY), "Jan 22");
});

test("subtasks are called steps, and the two kinds of step have names of their own", () => {
  assert.deepEqual(subtaskWords(null), { heading: "Steps", one: "step", many: "steps" });
  assert.deepEqual(SUBTASK_MODE_LABEL, { checklist: "Start fresh", steps: "Stay done" });
  assert.deepEqual(subtaskChips(draft({ subtasks: [step] })).map((c) => c.label), ["1 step", "Stay done"]);
});
