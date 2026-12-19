/**
 * Coverage for the AI chat's JSON-action parser (lib/ai.ts's parseAIAction)
 * and the separate one-shot task generator's parser (lib/aiActions.ts's
 * parseGeneratedTasks). Neither had any test coverage before this file —
 * both parse untrusted, lenient, model-generated JSON, so their defaulting/
 * rejection behavior is exactly the kind of thing that should be locked
 * down rather than re-derived from a live model each time it's touched.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      try {
        return nextResolve(url, context);
      } catch {
        return nextResolve(`${url}.ts`, context);
      }
    }

    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        return nextResolve(`${new URL(specifier, context.parentURL).href}.ts`, context);
      }
      throw error;
    }
  },
});

const { parseAIAction } = await import("@/lib/ai.ts");
const { parseGeneratedTasks, parseGeneratedSubtasks, parseGeneratedMilestones } = await import("@/lib/aiActions.ts");

function fenced(obj) {
  return "Sure, here you go:\n```json\n" + JSON.stringify(obj) + "\n```";
}

// MLX (Qwen3) doesn't reliably wrap its JSON in a ```json fence the way
// Gemini did — confirmed live: a real "add_task" response came back as bare
// JSON with no fence at all. extractJSONCandidate's fenceless fallback used
// to be a lazy /\{[\s\S]*?\}/ match, which stops at the FIRST "}" it finds —
// for a nested payload like add_task's, that's the payload's closing brace,
// dropping the outer object's closing brace and producing invalid JSON. This
// locks in the fix (a greedy match spanning the whole nested structure).
test("parseAIAction handles unfenced JSON with a nested payload object (no markdown fence at all)", () => {
  const raw = 'Sure, adding that.\n' + JSON.stringify({
    type: "add_task",
    payload: { title: "Dentist Appointment", taskType: "commitment", day: "thursday", startTime: "14:00", endTime: "15:00", icon: "star" },
  });
  const action = parseAIAction(raw);
  assert.equal(action.type, "add_task");
  assert.equal(action.payload.title, "Dentist Appointment");
  assert.equal(action.payload.taskType, "commitment");
});

test("add_task defaults an invalid/missing taskType to \"task\"", () => {
  const withInvalid = parseAIAction(fenced({
    type: "add_task",
    payload: { title: "Dentist", taskType: "not-a-real-type", day: "thursday", startTime: "14:00", endTime: "15:00", icon: "star" },
  }));
  assert.equal(withInvalid.type, "add_task");
  assert.equal(withInvalid.payload.taskType, "task");

  const withMissing = parseAIAction(fenced({
    type: "add_task",
    payload: { title: "Dentist", day: "thursday", startTime: "14:00", endTime: "15:00", icon: "star" },
  }));
  assert.equal(withMissing.payload.taskType, "task");
});

test("add_task round-trips a valid taskType, planTitle, and multi-day \"days\"", () => {
  const action = parseAIAction(fenced({
    type: "add_task",
    payload: {
      title: "Commute", taskType: "commitment", day: "monday", days: ["monday", "wednesday", "friday"],
      startTime: "08:00", endTime: "08:45", icon: "car", planTitle: "Work",
    },
  }));
  assert.equal(action.type, "add_task");
  assert.equal(action.payload.taskType, "commitment");
  assert.equal(action.payload.planTitle, "Work");
  assert.deepEqual(action.payload.days, ["monday", "wednesday", "friday"]);
});

test("add_task rejects a payload with no title", () => {
  const action = parseAIAction(fenced({ type: "add_task", payload: { day: "monday" } }));
  assert.equal(action, null);
});

// _unspecified is what lets AIReviewSheet.tsx / lib/ai/checklist.ts tell
// "the model genuinely didn't say" from "present" — day/startTime/endTime
// still get a safe placeholder value below (09:00-10:00 Monday) so the
// payload always type-checks, but the review sheet needs to know that
// placeholder is fake so it can ask instead of silently keeping it.
test("add_task marks day/startTime/endTime as _unspecified when genuinely absent", () => {
  const action = parseAIAction(fenced({ type: "add_task", payload: { title: "Dentist" } }));
  assert.equal(action.type, "add_task");
  assert.deepEqual(new Set(action.payload._unspecified), new Set(["day", "startTime", "endTime"]));
  // The placeholder values are still there for anything that renders before
  // the fields get filled in.
  assert.equal(action.payload.day, "monday");
  assert.equal(action.payload.startTime, "09:00");
  assert.equal(action.payload.endTime, "10:00");
});

test("add_task does not mark a field _unspecified once it's genuinely present", () => {
  const action = parseAIAction(fenced({
    type: "add_task",
    payload: { title: "Dentist", day: "thursday", startTime: "14:00", endTime: "15:00" },
  }));
  assert.equal(action.payload._unspecified, undefined);
});

test("add_task's multi-day \"days\" counts as the day being specified", () => {
  const action = parseAIAction(fenced({
    type: "add_task",
    payload: { title: "Commute", days: ["monday", "wednesday"], startTime: "08:00", endTime: "08:45" },
  }));
  assert.ok(!action.payload._unspecified?.includes("day"));
});

test("add_tracker defaults an invalid goalDirection to \"increase_good\"", () => {
  const action = parseAIAction(fenced({
    type: "add_tracker",
    payload: { title: "Water intake", planTitle: "Health", goalDirection: "sideways", unit: "glasses", goalValue: 8 },
  }));
  assert.equal(action.type, "add_tracker");
  assert.equal(action.payload.goalDirection, "increase_good");
  assert.equal(action.payload.unit, "glasses");
  assert.equal(action.payload.goalValue, 8);
});

test("add_tracker rejects a payload with no title", () => {
  const action = parseAIAction(fenced({ type: "add_tracker", payload: { goalDirection: "decrease_good" } }));
  assert.equal(action, null);
});

test("add_subtasks returns null when subtasks is empty or all-invalid", () => {
  assert.equal(parseAIAction(fenced({ type: "add_subtasks", payload: { taskTitle: "Leg day", subtasks: [] } })), null);
  assert.equal(parseAIAction(fenced({ type: "add_subtasks", payload: { taskTitle: "Leg day", subtasks: [42, null, "   "] } })), null);
  assert.equal(parseAIAction(fenced({ type: "add_subtasks", payload: { subtasks: ["Warm up"] } })), null);
});

test("add_subtasks parses a well-formed payload, dropping non-string entries", () => {
  const action = parseAIAction(fenced({
    type: "add_subtasks",
    payload: { taskTitle: "Leg day", subtasks: ["Warm up", 42, "Squats 3x10"] },
  }));
  assert.equal(action.type, "add_subtasks");
  assert.equal(action.payload.taskTitle, "Leg day");
  assert.deepEqual(action.payload.subtasks, ["Warm up", "Squats 3x10"]);
});

test("suggest_milestones round-trips planTitle when present, and tolerates its absence", () => {
  const withTitle = parseAIAction(fenced({
    type: "suggest_milestones",
    payload: { planTitle: "GMAT Prep", milestones: [{ title: "Diagnostic test", description: "Baseline score", targetDate: "2026-09-01" }] },
  }));
  assert.equal(withTitle.type, "suggest_milestones");
  assert.equal(withTitle.payload.planTitle, "GMAT Prep");
  assert.equal(withTitle.payload.milestones.length, 1);

  const withoutTitle = parseAIAction(fenced({
    type: "suggest_milestones",
    payload: { milestones: [{ title: "Diagnostic test", description: "Baseline score" }] },
  }));
  assert.equal(withoutTitle.payload.planTitle, undefined);
});

test("create_plan's per-task taskType round-trips and defaults missing/invalid ones to \"task\"", () => {
  const action = parseAIAction(fenced({
    type: "create_plan",
    payload: {
      title: "Marathon Training",
      description: "16-week build",
      emoji: "run",
      color: "emerald",
      tasks: [
        { title: "Easy run", day: "monday", startTime: "06:00", endTime: "07:00", icon: "run", taskType: "session" },
        { title: "Rest day walk", day: "sunday", startTime: "08:00", endTime: "08:30", icon: "leaf" },
        { title: "Race day", day: "saturday", startTime: "07:00", endTime: "11:00", icon: "flame", taskType: "bogus" },
      ],
    },
  }));
  assert.equal(action.type, "create_plan");
  const [session, defaulted, invalid] = action.payload.tasks;
  assert.equal(session.taskType, "session");
  assert.equal(defaulted.taskType, "task");
  assert.equal(invalid.taskType, "task");
});

test("create_ritual is unaffected by the unified-prompt refactor", () => {
  const ritual = parseAIAction(fenced({
    type: "create_ritual",
    payload: { title: "Morning pages", time: "06:30", duration: 20, repeatDays: ["monday", "tuesday"], color: "sky" },
  }));
  assert.equal(ritual.type, "create_ritual");
  assert.equal(ritual.payload.title, "Morning pages");
  assert.equal(ritual.payload._unspecified, undefined);
});

test("create_ritual marks time/repeatDays as _unspecified when genuinely absent", () => {
  const action = parseAIAction(fenced({ type: "create_ritual", payload: { title: "Stretch" } }));
  assert.equal(action.type, "create_ritual");
  assert.deepEqual(new Set(action.payload._unspecified), new Set(["time", "repeatDays"]));
  // Placeholder values (8am, every day) are still there for anything that
  // renders before the fields get filled in.
  assert.equal(action.payload.time, "08:00");
  assert.deepEqual(action.payload.repeatDays.length, 7);
});

test("create_ritual accepts a quantity routine with target and unit", () => {
  const action = parseAIAction(fenced({
    type: "create_ritual",
    payload: { title: "Water", time: "09:00", duration: 5, repeatDays: ["monday"], color: "cyan", trackingType: "quantity", target: 3000, unit: "ml" },
  }));
  assert.equal(action.payload.trackingType, "quantity");
  assert.equal(action.payload.target, 3000);
  assert.equal(action.payload.unit, "ml");
});

test("create_ritual accepts a checklist routine with steps", () => {
  const action = parseAIAction(fenced({
    type: "create_ritual",
    payload: { title: "Skincare", time: "22:00", duration: 10, repeatDays: ["monday"], color: "rose", trackingType: "checklist", steps: ["Cleanser", "Moisturiser"] },
  }));
  assert.equal(action.payload.trackingType, "checklist");
  assert.deepEqual(action.payload.steps, ["Cleanser", "Moisturiser"]);
});

test("create_ritual with no trackingType stays a plain checkbox routine", () => {
  const action = parseAIAction(fenced({
    type: "create_ritual",
    payload: { title: "Journal", time: "07:00", duration: 15, repeatDays: ["monday"], color: "amber" },
  }));
  assert.equal(action.payload.trackingType, undefined);
});

test("create_ritual rejects an unknown trackingType rather than storing it", () => {
  const action = parseAIAction(fenced({
    type: "create_ritual",
    payload: { title: "Odd", time: "07:00", duration: 15, repeatDays: ["monday"], color: "amber", trackingType: "vibes", target: 5 },
  }));
  assert.equal(action.payload.trackingType, undefined);
  assert.equal(action.payload.target, undefined);
});

test("create_ritual downgrades a stepless checklist to a checkbox — never uncompletable", () => {
  const action = parseAIAction(fenced({
    type: "create_ritual",
    payload: { title: "Empty", time: "07:00", duration: 15, repeatDays: ["monday"], color: "amber", trackingType: "checklist", steps: [] },
  }));
  assert.equal(action.payload.trackingType, undefined);
  assert.equal(action.payload.steps, undefined);
});

test("create_strategy is no longer a valid action — the Strategy feature was removed", () => {
  // It used to parse and write a StrategyAsset that no screen could ever
  // display. Rejecting it outright is what stops the assistant claiming it
  // saved something the user cannot open.
  assert.equal(
    parseAIAction(fenced({
      type: "create_strategy",
      payload: { title: "Deep Work Program", description: "A guide", htmlContent: "<!DOCTYPE html><html><body>Hi</body></html>" },
    })),
    null,
  );
});

test("parseAIAction returns null for text with no JSON block", () => {
  assert.equal(parseAIAction("Sure! What would you like to build today?"), null);
});

// ── lib/aiActions.ts's parseGeneratedTasks (separate one-shot generator) ──────

test("parseGeneratedTasks defaults an invalid/missing taskType to \"task\" and round-trips a valid one", () => {
  const raw = JSON.stringify([
    { title: "Deadlift day", day: "tuesday", startTime: "18:00", endTime: "19:00", icon: "barbell", taskType: "session", subtasks: ["Warm up"] },
    { title: "Commute", day: "monday", startTime: "08:00", endTime: "08:45", icon: "car", taskType: "commitment" },
    { title: "Read", day: "sunday", startTime: "20:00", endTime: "20:30", icon: "book" },
    { title: "Bogus", day: "friday", startTime: "09:00", endTime: "10:00", icon: "star", taskType: "not-real" },
  ]);
  const tasks = parseGeneratedTasks(raw);
  assert.equal(tasks.length, 4);
  assert.equal(tasks[0].taskType, "session");
  assert.equal(tasks[1].taskType, "commitment");
  assert.equal(tasks[2].taskType, "task");
  assert.equal(tasks[3].taskType, "task");
});

// ── Truncated-generation repair — the model's own token ceiling cutting it
// off mid-array is a real, common failure mode for small local models, not
// a contrived one. These lock down that a cut-off batch salvages every
// complete item instead of the whole response failing. ─────────────────────

test("parseGeneratedTasks recovers the complete items from an array cut off mid-object", () => {
  // No closing `}` or `]` at all — exactly what a token-ceiling cutoff looks like.
  const raw = '[{"title":"Morning Run","day":"monday","startTime":"06:30","endTime":"07:15","icon":"run","taskType":"session","subtasks":["Warm up"]},{"title":"Strength Training","day":"wednesday","startTime":"07:00","endTime":"08:00","icon":"barbell","taskType":"session","subtasks":["Squats"]},{"title":"Long Run","day":"saturday","startTime":"07:00"';
  const tasks = parseGeneratedTasks(raw);
  assert.equal(tasks.length, 2);
  assert.equal(tasks[0].title, "Morning Run");
  assert.equal(tasks[1].title, "Strength Training");
});

test("parseGeneratedSubtasks recovers complete strings from a flat array cut off mid-string", () => {
  // A flat array of primitives never emits an intermediate closing bracket —
  // the repair has to key off the last complete-element comma instead.
  const raw = '["Review previous quarter metrics","Draft executive summary","Add charts and supp';
  const subtasks = parseGeneratedSubtasks(raw);
  assert.deepEqual(subtasks, ["Review previous quarter metrics", "Draft executive summary"]);
});

test("parseGeneratedMilestones returns nothing when even the first element is truncated", () => {
  const raw = '[{"title":"Alphabet & Pronunciation","description":"Learn phonics';
  assert.deepEqual(parseGeneratedMilestones(raw), []);
});

test("parseGeneratedTasks still parses a normal, complete array untouched by the repair path", () => {
  const raw = JSON.stringify([
    { title: "Deep Work", day: "monday", startTime: "09:00", endTime: "11:00", icon: "brain", taskType: "task", subtasks: ["Close Slack"] },
  ]);
  const tasks = parseGeneratedTasks(raw);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].title, "Deep Work");
});

// ── parseAIAction's own truncation repair — a nested shape, not a flat
// top-level array. The old lib/ai.ts parser had no repair at all; these lock
// in the shared lib/ai/jsonRepair.ts fix, which has to recover a safe cut
// point at ANY depth (payload.tasks is nested two levels deep), not just at
// the outermost one the old flat-array-only implementation assumed. ─────────

test("parseAIAction recovers the complete tasks from a create_plan payload cut off mid-3rd-task", () => {
  const full = JSON.stringify({
    type: "create_plan",
    payload: {
      title: "30-Day Fitness",
      description: "Build a consistent training habit.",
      emoji: "barbell",
      color: "emerald",
      tasks: [
        { title: "Morning Run", day: "monday", startTime: "07:00", endTime: "07:45", icon: "run", taskType: "session", subtasks: ["Warm-up"] },
        { title: "Strength Training", day: "wednesday", startTime: "07:00", endTime: "08:00", icon: "barbell", taskType: "session", subtasks: ["Squats"] },
        { title: "Long Run", day: "saturday", startTime: "08:00", endTime: "09:30", icon: "run", taskType: "session", subtasks: ["Easy pace"] },
      ],
    },
  });
  // Cut mid-way through the 3rd task's object — after its title, before it closes.
  const cutIndex = full.indexOf('"Long Run"') + '"Long Run"'.length + 20;
  const raw = full.slice(0, cutIndex);
  const action = parseAIAction(raw);
  assert.equal(action.type, "create_plan");
  assert.equal(action.payload.title, "30-Day Fitness");
  assert.equal(action.payload.tasks.length, 2, "the 3rd, incomplete task should be dropped, not the whole plan");
  assert.equal(action.payload.tasks[0].title, "Morning Run");
  assert.equal(action.payload.tasks[1].title, "Strength Training");
});

test("parseAIAction recovers milestones cut off mid-array the same way", () => {
  const full = JSON.stringify({
    type: "create_plan",
    payload: {
      title: "Learn Spanish",
      description: "Conversational fluency.",
      emoji: "book",
      color: "cyan",
      tasks: [],
      milestones: [
        { title: "Alphabet & Pronunciation", description: "Learn phonics", targetDate: "2025-01-31" },
        { title: "Daily Conversations", description: "Hold a 5-minute chat", targetDate: "2025-03-15" },
        { title: "Grammar Fluency", description: "Master tenses", targetDate: "2025-05-01" },
      ],
    },
  });
  const cutIndex = full.indexOf('"Grammar Fluency"') + '"Grammar Fluency"'.length + 15;
  const raw = full.slice(0, cutIndex);
  const action = parseAIAction(raw);
  assert.equal(action.type, "create_plan");
  assert.equal(action.payload.milestones.length, 2);
  assert.equal(action.payload.milestones[0].title, "Alphabet & Pronunciation");
  assert.equal(action.payload.milestones[1].title, "Daily Conversations");
});

test("parseAIAction returns null when the cut happens before the title itself completes", () => {
  const raw = '{"type":"create_plan","payload":{"tit';
  assert.equal(parseAIAction(raw), null);
});

const reply = (type, payload) => "Sure!\n```json\n" + JSON.stringify({ type, payload }) + "\n```";
const addTask = (x) => parseAIAction(reply("add_task", { title: "Walk", day: "monday", startTime: "08:00", endTime: "08:30", ...x }))?.payload;

test("apostrophes in a reply survive", () => {
  assert.equal(addTask({ title: "Plan Mum's birthday" }).title, "Plan Mum's birthday");
  assert.equal(addTask({ title: "Read 'Dune'" }).title, "Read 'Dune'");
  assert.equal(parseAIAction(`{"type":"add_task","payload":{"title":"Mum's call","day":"monday",}}`).payload.title, "Mum's call");
  // Single-quoted JSON still works as a last resort.
  assert.equal(parseAIAction("{'type':'add_task','payload':{'title':'Walk'}}").payload.title, "Walk");
});

test("times that can't be real are asked for, readable ones are converted", () => {
  assert.deepEqual(addTask({ startTime: "25:99", endTime: "26:99" })._unspecified, ["startTime", "endTime"]);
  assert.deepEqual(addTask({ startTime: "18:00", endTime: "09:00" })._unspecified, ["endTime"]);
  const pm = addTask({ startTime: "7 PM", endTime: "8:30pm" });
  assert.deepEqual([pm.startTime, pm.endTime, pm._unspecified], ["19:00", "20:30", undefined]);
  // Sleep runs past midnight.
  assert.equal(addTask({ startTime: "23:00", endTime: "07:00" })._unspecified, undefined);
});

test("blank titles, impossible dates and empty lists are dropped", () => {
  assert.equal(parseAIAction(reply("add_task", { title: "   " })), null);
  assert.equal(addTask({ title: "x".repeat(5000) }).title.length, 120);
  assert.equal(addTask({ day: "Tuesday" }).day, "tuesday");
  assert.equal(parseAIAction(reply("suggest_milestones", { milestones: [] })), null);
  const plan = (p) => parseAIAction(reply("create_plan", { title: "P", ...p })).payload;
  assert.equal(plan({ endDate: "next spring" }).endDate, undefined);
  assert.equal(plan({ endDate: "2027-02-30" }).endDate, undefined);
  assert.equal(plan({ startDate: "2027-02-01", endDate: "2026-01-01" }).endDate, undefined);
  const ritual = (p) => parseAIAction(reply("create_ritual", { title: "R", time: "07:00", duration: 10, repeatDays: ["monday"], ...p })).payload;
  assert.equal(ritual({ duration: -30 }).duration, 30);
  assert.deepEqual(ritual({ time: "99:99" })._unspecified, ["time"]);
  assert.equal(parseAIAction(reply("add_tracker", { title: "Weight", goalValue: "75" })).payload.goalValue, 75);
});
