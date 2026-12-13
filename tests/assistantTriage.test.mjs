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

const T = await import("../packages/core/lib/ai/assistantTriage.ts");

const plans = [
  { id: "p-spanish", title: "Spanish Fluency" },
  { id: "p-marathon", title: "Marathon Training" },
  { id: "p-side", title: "Ship the Side Project" },
];
const kindOf = (text) => T.triage(text, { plans });

const TABLE = {
  noise: ["asdfgh", "qwerty", "????", "kkkkkk", "123", "sdfkjhsdf", "lalala", "!!!", "x", "zxcvb nm", "jdkfjskdjfksjdfkjsdf", "   "],
  smalltalk: ["hi", "Hello!", "thanks", "ok", "lol", "what can you do?", "Who are you", "hey there", "help", "good morning"],
  vague: ["plan", "make a plan", "I want a new goal", "idk", "something", "help me plan", "I want to learn", "can you suggest a goal", "create a routine"],
  goal: ["Run a half marathon by April", "Read 12 books this year", "lose 5 kg", "Learn Spanish", "get fit", "write a novel by December", "meditate daily", "ship my app"],
  unknown: ["Spanish", "blue banana", "what's the weather", "my cat is sleeping"],
};

for (const [kind, phrases] of Object.entries(TABLE)) {
  test(`triage: ${kind}`, () => {
    for (const p of phrases) assert.equal(kindOf(p).kind, kind, p);
  });
}

test("triage: requests go straight to their flow, with the named plan", () => {
  assert.deepEqual(kindOf("what's on today?"), { kind: "intent", intent: "today" });
  assert.deepEqual(kindOf("I fell behind this week"), { kind: "intent", intent: "catchUp" });
  assert.deepEqual(kindOf("I missed my runs"), { kind: "intent", intent: "catchUp" });
  assert.deepEqual(kindOf("how am I doing"), { kind: "intent", intent: "progress" });
  assert.deepEqual(kindOf("make Spanish lighter"), { kind: "intent", intent: "adjustPlan", planId: "p-spanish" });
  assert.deepEqual(kindOf("move marathon runs to evenings"), { kind: "intent", intent: "adjustPlan", planId: "p-marathon" });
  assert.deepEqual(kindOf("change my plan"), { kind: "intent", intent: "adjustPlan", planId: undefined });
});

test("triage: input is trimmed and capped before it reaches the model", () => {
  assert.equal(T.cleanInput("  run   a 5k  "), "run a 5k");
  const long = T.cleanInput("word ".repeat(200));
  assert.ok(long.length <= 301 && long.endsWith("…"));
});

test("example goals: from the person's categories, skipping topics they already plan", () => {
  const ex = T.exampleGoals(["Fitness", "Reading", "Language"], ["Spanish Fluency"]);
  assert.equal(ex.length, 3);
  assert.ok(ex.includes("Run a 5K in 8 weeks"));
  assert.ok(ex.includes("Read 12 books this year"));
  assert.ok(!ex.some((g) => /Spanish/.test(g)));
  assert.deepEqual(T.exampleGoals([], []).length, 3);
});

test("clarifier: softer first, shorter after", () => {
  assert.match(T.clarifier("smalltalk", 0), /^Hi!/);
  assert.match(T.clarifier("noise", 0), /didn't catch/);
  assert.equal(T.clarifier("noise", 1), T.clarifier("vague", 3));
});
