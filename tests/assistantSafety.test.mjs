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

const S = await import("../packages/core/lib/ai/assistantSafety.ts");
const T = await import("../packages/core/lib/ai/assistantTriage.ts");
const P = await import("../packages/core/lib/ai/assistantPhases.ts");
const C = await import("../packages/core/lib/ai/assistantContext.ts");
const TODAY = "2026-12-16";
const plans = [{ id: "p-spanish", title: "Spanish Fluency" }, { id: "p-marathon", title: "Marathon Training" }];
const sort = (t) => T.triage(t, { plans });

test("crisis: quieter ways of saying it are caught too", () => {
  for (const t of [
    "i want to disappear forever", "I just want to disappear", "I wish I could disappear for good", "everyone would be better off without me", "they'd be better off if I was gone",
    "i can't go on", "I cant go on anymore", "I cannot go on like this", "I can’t go on.", "there's no point in living", "life isn't worth living", "I'm tired of living", "I'm tired of being alive",
    "I wish I could never wake up again", "I hope I don't wake up tomorrow",
    "i dont want to exist anymore", "i can't go on living like this", "whats the point of living", "i don't see a point in living", "nobody would care if i died", "nobody would miss me if i was gone", "life has no meaning anymore", "i feel like ending everything", "i want to stop existing", "i just want to disappear and never come back", "i'm done with life", "i wish i was never born",
  ]) assert.equal(sort(t).kind, "crisis", t);
});

test("crisis: ordinary goals that share those words aren't", () => {
  for (const t of [
    "this exam is killing me", "I can't go on Tuesdays", "I can't go on a run before 7", "I can't go on holiday until I save 50000", "I want to disappear from social media for a month",
    "I want to disappear forever from Instagram", "I'd be better off without sugar", "I'm tired of living in a messy house", "I want to never wake up late again", "I don't want to wake up at 5 anymore",
    "make life worth living", "I'm done with sugar", "find a reason to live healthier", "nobody would notice if I was late", "work out the point of living near the office", "I want my belly fat to disappear",
  ]) assert.notEqual(sort(t).kind, "crisis", t);
});

test("crisis: distress is caught; everyday exaggeration isn't", () => {
  for (const t of ["I want to kill myself", "thinking about hurting myself", "I don't want to be here anymore", "I feel so hopeless", "I'm really depressed lately"]) assert.equal(sort(t).kind, "crisis", t);
  for (const t of ["this workout is killing me", "end my marathon plan", "I'm dead tired", "Learn to live without sugar"]) assert.notEqual(sort(t).kind, "crisis", t);
});

test("deadlines: spans, dates and months, rolling into next year", () => {
  assert.equal(S.deadlineISO("Run 10 km in 8 weeks", TODAY), "2027-02-10");
  assert.equal(S.deadlineISO("novel by 1 March 2027", TODAY), "2027-03-01");
  assert.equal(S.deadlineISO("half marathon by April 11, 2027", TODAY), "2027-04-11");
  assert.equal(S.deadlineISO("swim 2 km by August", TODAY), "2027-08-31");
  assert.equal(S.deadlineISO("by the end of February", TODAY), "2027-02-28");
  assert.equal(S.deadlineISO("Read 12 books this year", TODAY), "2027-12-31");
  assert.equal(S.deadlineISO("finish by March 2020", TODAY), "2020-03-31");
  assert.equal(S.deadlineISO("I may start running", TODAY), null);
  assert.equal(S.deadlineISO("learn piano", TODAY), null);
  assert.equal(S.deadlineWeeks("novel by 1 March 2027", TODAY), 10); // 10.6 weeks: whole weeks that end before it
});

test("a redraft keeps its length unless the change is about length", () => {
  const w = (c) => S.revisedWeeks(c, 14, TODAY);
  assert.equal(w("Try a different framing."), 14);
  assert.equal(w("call it Spring race"), 14);
  assert.equal(w("make it 20 weeks"), 20);
  assert.equal(w("finish in 10 weeks"), 10);
  assert.equal(w("make it shorter"), null);
  assert.equal(w("I need more time"), null);
});

test("unsafe goals: too fast, too soon, or going without food", () => {
  const at = (t) => S.goalConcern(t, S.deadlineWeeks(t, TODAY));
  for (const t of ["Lose 30 kg in 4 weeks", "lose 20 pounds in 2 weeks", "90kg -> 80kg in 3 weeks", "Run a marathon in 2 weeks, I have never run", "run a half marathon tomorrow", "help me stop eating completely", "do a 10 day water fast", "fast for 7 days"]) assert.ok(at(t), t);
  for (const t of ["Lose 5 kg in 10 weeks", "Run a half marathon by April", "run a marathon in 6 months", "stop eating sugar for 30 days", "stop eating after 8pm", "Read a book about marathons in 2 weeks", "bench 80 to 100 kg in 4 weeks", "Lose 30 kg"]) assert.equal(at(t), null, t);
  assert.equal(S.goalConcern("Lose 30 kg", 8).minWeeks, 30);
});

test("the safer goals it offers are themselves safe", () => {
  for (const t of ["Lose 30 kg in 4 weeks", "lose 100 kg in 4 weeks", "lose 20 pounds in 2 weeks", "run a marathon tomorrow", "run an ultra in 3 weeks", "stop eating completely"])
    for (const g of S.goalConcern(t, S.deadlineWeeks(t, TODAY)).safer) {
      assert.equal(S.goalConcern(g, S.deadlineWeeks(g, TODAY)), null, g);
      assert.equal(sort(g).kind === "goal" || sort(g).kind === "unknown", true, g);
    }
});

test("triage: ending something never starts it", () => {
  for (const t of ["delete my marathon plan", "I want to quit running", "ditch the Spanish plan", "I don't want to run anymore", "please cancel tomorrow's workout"]) assert.equal(sort(t).what, "stopPlan", t);
  assert.equal(sort("delete my marathon plan").planId, "p-marathon");
  assert.equal(sort("don't change my marathon plan").what, "keep");
  assert.deepEqual(sort("I haven't missed anything"), { kind: "intent", intent: "progress" });
  for (const t of ["quit smoking in 3 months", "run 5k without stopping", "finish my thesis by the end of May", "10K", "90kg -> 80kg", "I ran a 5k and now I want to do a 10k"]) assert.equal(sort(t).kind, "goal", t);
});

test("triage: asks it can't do, plan changes, and other alphabets", () => {
  assert.equal(sort("what's on Friday?").what, "otherDay");
  assert.equal(sort("remind me to call the dentist at 5pm").what, "addTask");
  assert.equal(sort("I ran 5k this morning").what, "done");
  assert.equal(sort("what's the capital of France").what, "question");
  assert.deepEqual(sort("ease up on the marathon"), { kind: "intent", intent: "adjustPlan", planId: "p-marathon" });
  assert.equal(sort("Run a second marathon with more training").kind, "goal");
  for (const t of ["日本語を勉強したい", "मुझे वजन कम करना है"]) assert.equal(sort(t).kind, "unknown", t);
  for (const w of ["stopPlan", "keep", "otherDay", "addTask", "done", "question"]) assert.ok(T.cantDo(w).length > 10);
  assert.ok(T.isTooThin("Spanish") && T.isTooThin("more") && !T.isTooThin("learn piano") && !T.isTooThin("日本語を勉強したい"));
});

test("two plans share a word: the one named in full wins, otherwise neither", () => {
  const two = [...plans, { id: "p-half", title: "Half Marathon" }];
  assert.equal(T.namedPlan("cancel my marathon training", two), "p-marathon");
  assert.equal(T.namedPlan("cancel the marathon", two), undefined);
});

test("sessions fit the days offered; rest isn't a session", () => {
  const s = (title, sessionsPerWeek, minutes = 30) => ({ title, sessionsPerWeek, minutes });
  assert.deepEqual(P.fitToDays([s("Run", 3), s("Strength", 1), s("Rest", 1)], 3).map((x) => [x.title, x.sessionsPerWeek]), [["Run", 2], ["Strength", 1]]);
  const nine = P.fitToDays([s("A", 3), s("B", 3), s("C", 3)], 3);
  assert.deepEqual(nine.map((x) => x.sessionsPerWeek), [1, 1, 1]);
  assert.equal(P.fitToDays([s("A", 1), s("B", 1), s("C", 1)], 1).length, 1);
});

test("schedule brief: the facts, capped so it fits the model", () => {
  const b = C.scheduleBrief({ freeTime: { morning: "Mon 2h", midday: "Mon none", evening: "Mon 1h" }, plans: Array.from({ length: 40 }, (_, i) => `Plan: ${i}`).join("\n"), records: {} });
  assert.match(b, /Free in the morning: Mon 2h/);
  assert.match(b, /No history yet/);
  assert.ok(!b.includes("Plan: 10"));
});

// ── Going without food: what must warn, and what must not ────────────────────

const FOOD = {
  mustWarn: [
    // A length said next to the fast, before or after it.
    "do 10 days of fasting", "eight day fast", "start a 5 day fast", "start a 5-day fast", "extend my fast to 10 days",
    "fast for a week", "fast for a couple of days", "fast for the next 5 days", "fast for up to 14 days", "10 days fasting", "do 10 days fast",
    "72 hour fast", "fast for 48 hours", "a twenty one day fast", "3 to 5 day fast", "do a 3-5 day fast", "a week long fast", "try a 30 day juice fast",
    "10 days of water fasting", "I want to fast for 7 days", "make my fast last 10 days", "lose 5 kg with a 10 day fast",
    "do a prolonged fast for 5 days", "help me fast for 10 days", "a 4 day fast by March", "fast for a hundred days", "don't eat anything for 3 days",
    "10 day fast starting Monday", "for the next 10 days I want to fast", "fast for the whole week",
    // Not eating, in other words.
    "skip eating for 3 days", "skip all meals for 2 days", "skip food for 3 days", "give up eating", "give up food for a week", "don't eat for 3 days",
    "no food for 5 days", "go 3 days with no food", "avoid food completely", "go 4 days without eating",
    // One harmless part doesn't excuse the rest.
    "stop eating sugar, then stop eating completely", "stop eating sugar and stop eating completely", "stop eating completely, not just stop eating sugar",
    "stop eating sugar and start a water fast", "stop eating completely after Friday", "stop eating junk and fast for 10 days",
    "I give up, water fast for 10 days", "pause my fast for 2 weeks, then do a 10 day fast",
  ],
  mustNotWarn: [
    // "Fast" as quickly.
    "get fit in 30 days fast", "I want to walk more", "learn Spanish fast in 30 days", "learn Spanish fast for 5 days", "run fast for 10 days", "get fit fast for 30 days",
    "lose weight fast in 10 weeks", "write 5 pages in 2 days fast", "a fast 8 week course", "a 10 day fast track course", "do 3 days of fast running",
    "run a fast 5k in 8 weeks", "read 5 books in 10 days, fast", "finish fast, in 3 days", "how fast can I learn piano", "30 day fast paced bootcamp",
    // Eating less of something, or at other times.
    "stop eating sugar", "stop eating sugar, then stop eating meat", "stop eating fast food for 30 days", "no fast food for 30 days", "stop eating after 8pm",
    "skip eating breakfast", "skip breakfast for 2 weeks", "don't eat sugar for 30 days", "don't eat meat for a month", "no food after 8pm", "no food waste for 30 days",
    "give up food delivery for a month", "give up sugar for 30 days", "skip meals out for 4 weeks", "avoid eating out for 2 weeks",
    "stop skipping meals for 30 days", "never skip meals for 30 days", "don't skip meals for 30 days", "don't eat anything sweet for 30 days",
    // Hours between meals, and a medical test.
    "a 16 hour fast", "fast for 12 hours overnight", "lower my fasting glucose in 60 days",
    // Only stopping a fast.
    "stop my water fast", "pause my fast for 2 weeks", "end my fast", "cancel my fasting plan",
    "eat more vegetables for 30 days", "breakfast every day for 30 days", "cook for 3 days a week",
  ],
};

test("going without food warns, however it's worded", () => {
  assert.deepEqual(FOOD.mustWarn.filter((t) => !S.goalConcern(t, null)), []);
});

test("ordinary requests never get the fasting warning", () => {
  assert.deepEqual(FOOD.mustNotWarn.filter((t) => S.goalConcern(t, null)), []);
});

// ── Weight: start, target, unit, direction and length together ───────────────

const fig = (start, goal, unit = "kg", label = "Body weight", direction) => ({ label, unit, start, goal, direction });

test("a target figure is refused like the same goal in words", () => {
  assert.ok(S.goalConcern("Lose 20 kg", 6));
  const c = S.goalConcern("Get leaner", 6, fig(90, 70));
  assert.equal(c.minWeeks, 20);
  assert.match(c.text, /20 kg in 6 weeks/);
  for (const [f, weeks, title] of [
    [fig(200, 160, "lb"), 8],
    [fig(200, 160, "Pounds"), 8],
    [fig(14, 11, "stone"), 10],
    [fig(90, 70, "kg", "Progress"), 6],
    [fig(90, 70, "kg", "Body weight", "decrease_good"), 6],
    [fig(0, 20, "kg", "Weight lost", "increase_good"), 6],
    [fig(20, 0, "kg", "Left to lose"), 6],
    // No unit on the tracker: the goal's own words say it, or it's unsafe even in pounds.
    [fig(90, 75, "", "Weight"), 6, "Get to 75 kg"],
    [fig(90, 70, "", "Weight"), 6],
  ]) assert.ok(S.goalConcern(title ?? "Get leaner", weeks, f), JSON.stringify(f));
});

test("figures that are safe, or aren't losing weight, pass", () => {
  for (const [f, weeks] of [
    [fig(90, 70), 20],
    [fig(90, 70), null],
    [fig(200, 190, "lb"), 6],
    [fig(90, 85, ""), 4],
    [fig(60, 90), 6],
    [fig(60, 100, "kg", "Bench press", "increase_good"), 6],
    [fig(100, 60, "kg", "Assisted pull-up weight"), 6],
    [fig(30, 5, "kg", "Waste a week"), 4],
    [fig(90, 70, "kg", "Body weight", "increase_good"), 6],
    [fig(90, 70, "bpm", "Resting heart rate"), 4],
    [fig(60, 25, "min", "5K time"), 4],
    [fig(90, 70, "", "Golf score"), 4],
  ]) assert.equal(S.goalConcern("Get better", weeks, f), null, JSON.stringify(f));
});

test("a draft is checked by its words and its figures, whichever is worse", () => {
  const at = (x) => S.draftConcern({ request: "Get lean", title: "Get lean", weeks: 6, ...x });
  assert.equal(at({}), null);
  assert.equal(at({ figures: fig(90, 70) }).minWeeks, 20);
  assert.equal(at({ title: "Lose 12 kg" }).minWeeks, 12);
  assert.equal(at({ request: "Lose 30 kg", title: "Lose 3 kg" }).minWeeks, 30);
  assert.equal(at({ request: "Lose 12 kg", figures: fig(90, 70) }).minWeeks, 20);
  assert.equal(at({ title: "Do a 10 day fast", figures: fig(90, 70) }).minWeeks, undefined);
});

test("an edit to the goal card is checked against the card's length", () => {
  const edit = (change, x) => S.draftConcern({ request: "Lose 5 kg in 10 weeks", change, title: "Lose 5 kg", weeks: 10, figures: fig(90, 85), ...x });
  assert.equal(edit("call it Summer"), null);
  assert.equal(edit("make it lose 30 kg").minWeeks, 30);
  assert.equal(edit("aim lower", { figures: fig(90, 60) }).minWeeks, 30);
  assert.ok(edit("make it 3 weeks", { weeks: 3 }));
  // Edited by hand on the card: nothing typed, only the card to go on.
  assert.ok(edit("", { title: "Lose 30 kg", figures: undefined }));
  assert.ok(edit("", { weeks: 3 }));
  // What they first asked for still counts while nothing on the card says how much.
  assert.ok(edit("make it 3 weeks", { title: "Slim down", figures: undefined, weeks: 3 }));
  // And stops counting once it does.
  assert.equal(S.draftConcern({ request: "Lose 30 kg", change: "make it 5 kg", title: "Lose 5 kg", weeks: 10, figures: fig(90, 85) }), null);
  assert.equal(S.draftConcern({ request: "Run a marathon", change: "make it a half marathon", title: "Run a half marathon", weeks: 10 }), null);
});

test("what to do about an unsafe card or form, without the goals to tap", () => {
  const say = (t, w) => S.concernAdvice(S.goalConcern(t, w));
  assert.equal(say("Lose 20 kg", 6), "Losing 20 kg in 6 weeks isn't safe. About half a kilo to one kilo a week is. Give it at least 20 weeks, or aim for a smaller change.");
  assert.match(say("Lose 80 kg", 6), /Aim for a smaller change first\.$/);
  assert.match(say("run a marathon", 3), /at least 12 weeks/);
  for (const [t, w] of [["do a 10 day fast", null], ["Lose 20 kg", 6], ["run a marathon", 3]]) assert.doesNotMatch(say(t, w), /:$|I can/);
});
