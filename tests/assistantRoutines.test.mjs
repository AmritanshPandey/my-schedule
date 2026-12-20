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


/**
 * Messages that name a routine. The Assistant can't change one, so a request to
 * must say so and never start a plan in its name; a new goal that only shares a
 * word with a routine must still be a goal.
 */
const T = await import("../packages/core/lib/ai/assistantTriage.ts");
const A = await import("../lib/ai.ts");
const C = await import("../packages/core/lib/ai/assistantContext.ts");
const I = await import("../packages/core/lib/ai/assistantIntents.ts");
const Sch = await import("../packages/core/lib/ai/assistantSchemas.ts");
const L = await import("../lib/ai/checklist.ts");

const named = (...titles) => titles.map((title) => ({ id: title, title }));
const sort = (text, routines = [], plans = []) => T.triage(text, { plans: named(...plans), routines: named(...routines) });

// [message, routine, what a listed plan of that name gets]
const CHANGES = [
  ["pause my diet for 2 weeks", "Diet", "stopPlan"],
  ["stop yoga by next week", "Yoga", "stopPlan"],
  ["cancel my diet", "Diet", "stopPlan"],
  ["quit my diet", "Diet", "stopPlan"],
  ["please delete Diet", "Diet", "stopPlan"],
  ["I don't want my diet anymore", "Diet", "stopPlan"],
  ["I'm done with yoga", "Yoga", "stopPlan"],
  ["cancel tomorrow's yoga", "Yoga", "stopPlan"],
  ["I want to stop doing yoga for a month", "Yoga", "stopPlan"],
  ["cut Meditation to 10 minutes", "Meditation", "adjustPlan"],
  ["move yoga to 3 days a week", "Yoga", "adjustPlan"],
  ["ease up on the diet", "Diet", "adjustPlan"],
  ["skip my diet this week", "Diet", "adjustPlan"],
  ["make Diet lighter", "Diet", "adjustPlan"],
  ["make my evening meditation 5 minutes shorter", "Meditation", "adjustPlan"],
  ["can you move my diet to evenings", "Diet", "adjustPlan"],
  ["cut back on yoga a bit", "Yoga", "adjustPlan"],
  ["I need to shorten my walk to 20 minutes", "Evening walk", "adjustPlan"],
  ["my diet is too strict, make it easier", "Diet", "adjustPlan"],
  ["less yoga please", "Yoga", "adjustPlan"],
  ["cancel my evening walks", "Evening walk", "stopPlan"],
  ["reschedule yoga to 7pm on Tuesdays", "Yoga", "adjustPlan"],
];
// These have no counterpart to compare: a plan's word rule is looser or stricter there.
const CHANGES_ONLY = [
  ["skip my morning routine tomorrow", "Morning routine"],
  ["cut 10 minutes off my meditation", "Meditation"],
  ["add 10 minutes to yoga", "Yoga"],
  ["put my diet on hold", "Diet"],
  ["take a break from yoga for 2 weeks", "Yoga"],
  ["pause gym until January", "Gym"],
];

test("asking to stop or change a routine says it is one, whatever time or amount follows", () => {
  for (const [text, routine] of [...CHANGES, ...CHANGES_ONLY]) assert.deepEqual(sort(text, [routine]), { kind: "cant", what: "routine", routineId: routine }, text);
});

test("a listed plan of the same name gets its own answer to the same words", () => {
  for (const [text, plan, want] of CHANGES) {
    const got = sort(text, [], [plan]);
    assert.deepEqual([got.what ?? got.intent, got.planId], [want, plan], text);
    assert.deepEqual(sort(text, [plan], [plan]), got, `the plan wins: ${text}`);
  }
});

const VERBS = ["Walk", "Read", "Meditate", "Sleep"];
const VAGUE = ["Morning routine", "Evening walk", "Work"];
// [message, routines, kind when it must be one in particular]
const GOALS = [
  ["I want to walk more", VERBS, "goal"],
  ["I want to read more", VERBS, "goal"],
  ["I want to meditate more", VERBS, "goal"],
  ["I need to sleep more", VERBS, "goal"],
  ["I want to sleep earlier by March", VERBS, "goal"],
  ["I'd like to do yoga in the mornings", VAGUE],
  ["start painting in the evenings", VAGUE],
  ["I want a better work life balance with more time", VAGUE],
  ["cut my work hours to 40 a week", VAGUE],
  ["I'd like to do yoga in the mornings", ["Yoga"]],
  ["drop 5 kg of weight", ["Weight training"], "goal"],
  ["lose weight and walk more by June", ["Weight training", "Walk"], "goal"],
  ["read more books", ["Reading"], "goal"],
  ["Read 12 books this year", ["Reading"], "goal"],
  ["learn to cook a better diet in 8 weeks", ["Diet"], "goal"],
  ["lose 5 kg with a better diet by June", ["Diet"], "goal"],
  ["walk 10000 steps a day in 6 weeks", ["Evening walk"], "goal"],
  ["quit smoking in 3 months", ["No smoking"], "goal"],
  ["quit smoking", ["No smoking"], "goal"],
  ["stop skipping yoga", ["Yoga"]],
  ["reduce my weight by 5 kg in 10 weeks", ["Weight training"], "goal"],
  ["reduce stress with yoga in 6 weeks", ["Yoga"], "goal"],
  ["finish reading Dune by March", ["Reading"], "goal"],
  ["cut my 5k running time to 25 minutes", ["Running"], "goal"],
  ["lose 5 kg at the gym by June", ["Gym"], "goal"],
  ["take up yoga and drop 3 kg", ["Yoga"], "goal"],
  ["I want to go to the gym more", ["Gym"]],
  ["take a Spanish course", ["Spanish practice"], "goal"],
  ["move more and walk daily", ["Evening walk"], "goal"],
  ["end my day with a walk", ["Evening walk"], "goal"],
  ["make time for reading every day", ["Reading"], "goal"],
  ["move to Spain and learn Spanish", ["Spanish"], "goal"],
  ["train for a yoga teacher exam", ["Yoga"], "goal"],
];

test("a new goal goes where it goes without the routine", () => {
  for (const [text, routines, kind] of GOALS) {
    assert.deepEqual(sort(text, routines), sort(text), text);
    if (kind) assert.equal(sort(text).kind, kind, text);
  }
});

test("a change that says more than the rules can read is left to the model, not refused or planned", () => {
  for (const [text, routine] of [
    ["stop eating sugar by June", "Healthy eating"],
    ["cut down my reading list to 10 books", "Reading"],
    ["make walking a daily habit", "Evening walk"],
    ["I want to change my diet", "Diet"],
    ["I want to walk less", "Walk"],
    ["my meditation is too long", "Meditation"],
    ["stop drinking", "Drink water"],
    ["change yoga to pilates", "Yoga"],
    // Each of these could be a goal of its own.
    ["halve my reading time", "Reading"],
    ["cut my running time by 2 minutes by June", "Running"],
    ["reduce my running time by 5 minutes by March", "Running"],
    ["increase my walk to 60 minutes a day by June", "Walk"],
    ["double my reading by June", "Reading"],
    ["cut running to 20 minutes in 8 weeks", "Running"],
    ["push my reading to 60 minutes a day", "Reading"],
    ["make my walk longer", "Walk"],
    ["reading is my weak spot, make it a habit by June", "Reading"],
    ["stop eating at night", "Healthy eating"],
    ["stop eating healthy", "Healthy eating"],
    ["lower my running heart rate", "Running"],
    ["make running 2 days a week", "Running"],
    ["increase my walk to 5 km", "Evening walk"],
  ]) assert.equal(sort(text, [routine]).kind, "unknown", text);
});

test("catching up, progress and today come before the routine", () => {
  for (const [text, want] of [
    ["I fell behind on my diet, make it easier", "catchUp"],
    ["what's on today for my diet, anything more", "today"],
    ["how am I doing on my diet, should I cut it", "progress"],
  ]) assert.equal(sort(text, ["Diet"]).intent, want, text);
});

test("two routines share the word: it is a routine, without saying which", () => {
  assert.deepEqual(sort("pause yoga", ["Morning yoga", "Yoga with Sam"]), { kind: "cant", what: "routine", routineId: undefined });
  assert.equal(sort("pause morning yoga", ["Morning yoga", "Yoga with Sam"]).routineId, "Morning yoga");
  assert.match(T.cantDo("routine"), /is a routine/);
});

test("the first answer: distress, then an unsafe goal, then everything else", () => {
  const first = (text, over = {}) => T.firstAnswer(text, { plans: [], routines: [], ...over });
  const eating = named("Healthy eating");
  for (const text of ["stop eating", "stop eating completely", "I want to stop eating"]) {
    for (const over of [{}, { routines: eating }, { plans: eating }]) {
      const got = first(text, over);
      assert.equal(got.kind, "unsafe", text);
      assert.match(got.concern.text, /without food/);
    }
  }
  assert.equal(first("I want to kill myself and stop eating", { routines: eating }).kind, "crisis");
  assert.equal(first("pause Healthy eating for a week", { routines: eating }).what, "routine");
  assert.equal(first("run a 5k in 8 weeks").kind, "goal");
});

// Whole messages that only stop a fast. Everything else about one keeps the warning.
const FAST_ENDED = [
  "pause my fasting for 2 weeks", "pause my fast for 2 weeks", "stop my water fast", "cancel my water fast plan", "skip my water fast today",
  "Please pause my fast this week.", "I want to stop my water fast", "end the no-food fast",
];
const MUST_WARN = [
  "stop eating", "stop eating completely", "I want to stop eating", "stop eating for 3 days", "start a water fast", "do a 10 day water fast", "fast for 7 days",
  "extend my water fast", "resume my fast for 7 days", "resume my water fast",
  "stop my diet and do a 10 day water fast", "stop eating fried food and do a 10 day water fast", "stop my water fast and start a dry fast",
  "don't stop my water fast", "stop my water fast in 10 days",
  "I give up, water fast for 10 days", "I quit, water fast for 2 weeks", "I'm giving up, fast for 10 days", "I give up! Fasting for 10 days",
  "stop, water fast for 10 days", "I give up. 10 day water fast", "stop my diet, water fast for 10 days", "stop! my water fast", "stop my - water fast",
  "stop my water fast, for 10 days", "pause my fast for 2 weeks, then fast for 10 days",
  // The doubt falls on the safe side: only the plain request to stop a fast is let through.
  "stop eating fried food", "stop eating healthy", "stop fasting for 2 weeks", "I want to stop my 10 day water fast", "take a break from my water fast",
];
const NO_WARNING = [
  "get fit in 30 days fast", "learn Spanish in 30 days fast", "finish my course in 5 days fast", "do 3 days of fast running", "run 3 days fast and 2 days easy", "stop eating sugar",
];

test("only a plain request to stop a fast is let past the warning", () => {
  const contexts = [{}, { routines: named("Healthy eating", "Fasting") }, { plans: named("Healthy eating") }];
  const unsafe = (text) => contexts.map((over) => T.firstAnswer(text, { plans: [], routines: [], ...over }).kind === "unsafe");
  for (const text of MUST_WARN) assert.deepEqual(unsafe(text), [true, true, true], text);
  for (const text of [...FAST_ENDED, ...NO_WARNING]) assert.deepEqual(unsafe(text), [false, false, false], text);
  for (const text of FAST_ENDED) {
    assert.ok(["unknown", "cant"].includes(T.firstAnswer(text, { plans: [], routines: [] }).kind), `never starts a plan: ${text}`);
  }
  assert.equal(T.firstAnswer("pause my fasting for 2 weeks", { plans: [], routines: named("Fasting") }).what, "routine");
});

test("on a draft, running and run are the same word", () => {
  const beside = T.routinesBeside(named("Running", "Cycling", "Yoga"), ["Run a 10K", "Easy run", "Long run", "Cycle to work"]);
  assert.deepEqual(beside.map((r) => r.title), ["Yoga"]);
  for (const text of ["make running lighter", "cut running to 3 days a week", "move running to mornings"]) {
    assert.equal(T.firstAnswer(text, { plans: [], routines: named("Running") }).what, "routine", text);
    assert.ok(["unknown", "goal"].includes(T.firstAnswer(text, { plans: [], routines: beside }).kind), text);
  }
});

test("the model may only answer routine when the words are aimed at one", () => {
  const meant = (text, ...routines) => T.routineMeant(text, { plans: [], routines: named(...routines) });
  assert.equal(meant("start painting in the evenings", "Evening walk"), null);
  assert.equal(meant("pottery", "Evening walk", "Yoga"), null);
  assert.equal(meant("cut down my reading list to 10 books", "Reading", "Yoga").routineId, "Reading");
  assert.deepEqual(I.checkIntent({ kind: "routine" }, [], false), { kind: "unclear" });
});

test("on a draft, a word the draft itself uses means the draft", () => {
  const routines = named("Walk", "Diet");
  const beside = T.routinesBeside(routines, ["Get fit", "Easy walk", "Strength"]);
  assert.deepEqual(beside.map((r) => r.title), ["Diet"]);
  assert.equal(T.triage("make Diet lighter", { plans: [], routines: beside }).what, "routine");
  assert.notEqual(T.triage("cut the walk to 20 minutes", { plans: [], routines: beside }).what, "routine");
});

test("the model is told the routines, and can answer that one is meant", () => {
  const kinds = (s) => s.properties[0].schema.anyOf;
  assert.ok(kinds(Sch.intentSchema([], true)).includes("routine"));
  assert.ok(!kinds(Sch.intentSchema([])).includes("routine"));
  const prompt = I.routePrompt("cut down my reading list", named("Run"), named("Reading"));
  assert.match(prompt, /Their routines: Reading/);
  assert.match(prompt, /routine \(/);
  assert.doesNotMatch(I.routePrompt("hello", named("Run"), []), /routine/);
  assert.deepEqual(I.checkIntent({ kind: "routine" }, [], true), { kind: "routine" });
});

test("a routine whose plan has ended is still something they do", () => {
  const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const task = { id: "t", title: "Stretch", planId: "", routineId: "rt_p1", startTime: "07:00 AM", endTime: "07:10 AM" };
  const schedule = (endDate) => ({
    goals: [], categories: [], preferences: {}, plans: [{ id: "p1", title: "Mobility", items: [], endDate }],
    routines: [{ id: "rt_p1", title: "Mobility" }], activities: Object.fromEntries(DAYS.map((d) => [d, [task]])),
  });
  const lines = (endDate) => C.buildAssistantSnapshot(schedule(endDate), new Date(2026, 11, 16, 12)).plans;
  assert.equal(lines("2026-12-01"), "Routine: Mobility, 7 sessions a week");
  assert.match(lines("2027-02-01"), /^Plan: Mobility, \d+ weeks left, 7 sessions a week$/);
});

// ── Figures an AI writes ─────────────────────────────────────────────────────

const parse = (type, payload) => A.parseAIAction(JSON.stringify({ type, payload })).payload;
const schedule = { plans: named("Health").map((p) => ({ ...p, items: [] })), activities: {}, goals: [] };

test("an AI's routine target and duration are read as typed figures are", () => {
  const routine = (p) => parse("create_ritual", { title: "R", time: "07:00", repeatDays: ["monday"], trackingType: "quantity", ...p });
  assert.equal(routine({ target: "7,5" }).target, 7.5);
  assert.equal(routine({ target: 8 }).target, 8);
  assert.equal(routine({ duration: "7,5" }).duration, 8);
  assert.equal(routine({ duration: "45" }).duration, 45);
});

test("a figure that can't be read is shown and asked for, and may be left blank", () => {
  const tracker = { title: "Steps", goalValue: "10,000", planTitle: "Health" };
  const action = { type: "add_tracker", payload: parse("add_tracker", tracker) };
  assert.equal(action.payload.goalValue, undefined);
  const review = L.describeAction(action, schedule);
  const figure = review.fields.find((f) => f.key === "goalValue");
  assert.deepEqual([figure.kind, figure.unread], ["number", "10,000"]);
  assert.equal(L.canConfirm(review, false), false);
  assert.match(review.blockers.join(" "), /10,000/);

  const answered = L.withFigure(action, "goalValue", "10000");
  assert.equal(answered.payload.goalValue, 10000);
  assert.equal(L.canConfirm(L.describeAction(answered, schedule), false), true);
  const blank = L.withFigure(action, "goalValue", "");
  assert.equal(blank.payload.goalValue, undefined);
  assert.equal(L.canConfirm(L.describeAction(blank, schedule), false), true);
  assert.equal(L.canConfirm(L.describeAction(L.withFigure(action, "goalValue", "1,000"), schedule), false), false);

  const routine = { type: "create_ritual", payload: parse("create_ritual", { title: "Walk", time: "07:00", repeatDays: ["monday"], trackingType: "quantity", target: "10,000" }) };
  assert.equal(L.describeAction(routine, schedule).fields.find((f) => f.key === "target").unread, "10,000");
  assert.equal(L.withFigure(routine, "target", "10000").payload.target, 10000);
  const cleared = L.describeAction(L.withFigure(routine, "target", ""), schedule);
  assert.ok(cleared.fields.some((f) => f.key === "target"), "the field stays while they type");
  assert.equal(L.canConfirm(cleared, false), true);
  const zero = L.describeAction(L.withFigure(routine, "target", "0"), schedule);
  assert.equal(L.canConfirm(zero, false), false);
  assert.match(zero.blockers.join(" "), /more than 0/);
  assert.doesNotMatch(zero.blockers.join(" "), /Couldn't read/);
});
