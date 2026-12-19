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
  assert.equal(S.deadlineWeeks("novel by 1 March 2027", TODAY), 11);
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
