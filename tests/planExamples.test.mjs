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

const E = await import("../packages/core/lib/ai/planExamples.ts");
const G = await import("../packages/core/lib/ai/planGuides.ts");
const S = await import("../packages/core/lib/ai/assistantSchemas.ts");
const Safety = await import("../packages/core/lib/ai/assistantSafety.ts");

const id = (request) => E.planExampleFor(request)?.id ?? null;

test("every example has the shape the prompts need", () => {
  assert.equal(new Set(E.PLAN_EXAMPLES.map((e) => e.id)).size, E.PLAN_EXAMPLES.length);
  for (const e of E.PLAN_EXAMPLES) {
    assert.ok(e.weeks >= 4 && e.weeks <= 52, `${e.id}: weeks`);
    assert.ok(e.checkpoints.length >= 3 && e.checkpoints.length <= 5, `${e.id}: checkpoints`);
    assert.ok(e.checkpoints.every((c) => c.length <= 60), `${e.id}: a checkpoint is too long`);
    assert.ok(!e.checkpoints.some((c) => c.includes("{n}")) || e.count, `${e.id}: {n} needs a count`);
    assert.ok(e.sessions.length >= 2 && e.sessions.length <= 4, `${e.id}: sessions`);
    assert.ok(e.build.length <= 230, `${e.id}: build is ${e.build.length} long`);
    // No session is named after a checkpoint, and each end of the plan has something to do.
    for (const [title] of e.sessions) assert.ok(!e.checkpoints.some((c) => G.copiesCheckpoint(title, c)), `${e.id}: ${title}`);
    for (const part of ["early", "late"]) assert.ok(E.fitWeek(e, 3, part).length, `${e.id}: ${part}`);
  }
});

test("all five of the app's categories have examples", () => {
  assert.deepEqual([...new Set(E.PLAN_EXAMPLES.map((e) => e.category))].sort(), ["fitness", "health", "learning", "routine", "work"]);
});

test("the request finds its own example", () => {
  const cases = {
    "Run a half marathon by May": "half-marathon", "run a marathon next year": "marathon", "drop my 10k time to 50 minutes": "faster-run", "wake up at 6 every day": "wake-early",
    "learn the tabla": "tabla", "do surya namaskar every morning": "yoga", "Prepare for the CAT in 6 months": "mba-exam", "teach my cat to use a harness": "pet",
    "Lose 5 kg by running": "weight-loss", "build a morning routine": "daily-routine", "build a reading habit": "reading", "write a book about running": "book-writing",
    "ship my habit tracker app": "app-project", "save 1 lakh by June": "saving", "learn to juggle": null, "sell my car": null, "get on the school board": null,
  };
  for (const [request, want] of Object.entries(cases)) assert.equal(id(request), want, request);
});

test("checkpoints are spread over their plan, in their own numbers", () => {
  const e = E.planExampleFor("save money");
  assert.deepEqual(E.fitCheckpoints(e, 28, { unit: "₹", start: 20000, goal: 100000 }), [
    { title: "Have ₹40,000 saved", week: 7 }, { title: "Have ₹60,000 saved", week: 14 }, { title: "Have ₹80,000 saved", week: 21 }, { title: "Have ₹1,00,000 saved", week: 28 },
  ]);
  // Down as well as up, and a different unit leaves the example's own numbers.
  assert.deepEqual(E.fitCheckpoints(E.planExampleFor("lose weight"), 16, { unit: "kg", start: 78, goal: 70 }).map((c) => c.title), ["Weigh 76 kg", "Weigh 74 kg", "Weigh 72 kg", "Weigh 70 kg"]);
  assert.equal(E.fitCheckpoints(E.planExampleFor("run 5k"), 8, { unit: "minutes", start: 10, goal: 40 }).at(-1).title, "Run 5 km without stopping");
});

test("whatever the length, weeks rise and no checkpoint outlasts the plan", () => {
  for (const e of E.PLAN_EXAMPLES)
    for (const weeks of [3, 4, 6, 13, 52]) {
      const got = E.fitCheckpoints(e, weeks);
      assert.ok(got.every((c, i) => i === 0 || c.week > got[i - 1].week), `${e.id} ${weeks}`);
      assert.equal(got.at(-1).week, weeks, `${e.id} ${weeks}`);
      for (const c of got) for (const [, n] of c.title.matchAll(/(\d+) weeks/g)) assert.ok(Number(n) <= c.week, `${e.id} ${weeks}: ${c.title}`);
    }
});

test("a week never has more sessions than the days they offered", () => {
  for (const e of E.PLAN_EXAMPLES)
    for (let days = 1; days <= 7; days++)
      for (const part of ["early", "late"]) assert.equal(E.fitWeek(e, days, part).reduce((n, s) => n + s.sessionsPerWeek, 0), days, `${e.id} ${days} ${part}`);
});

test("the prompts carry only the matching example, and stay short", () => {
  const ms = [{ title: "a", week: 3 }, { title: "b", week: 6 }, { title: "c", week: 9 }];
  for (const e of E.PLAN_EXAMPLES) {
    const guide = { names: [], checkpoints: "", sessions: "", build: e.build, measure: e.measure, example: e };
    assert.ok(G.milestoneGuideLines(guide, 12).join("\n").length < 480, `${e.id}: milestones`);
    assert.ok(G.phaseGuideLines(guide, 5).join("\n").length < 560, `${e.id}: phases ${G.phaseGuideLines(guide, 5).join("\n").length}`);
  }
  assert.match(S.phasesPrompt(ms, 4, "evening", G.planGuideFor("learn the tabla")), /Basic strokes practice/);
  assert.doesNotMatch(S.phasesPrompt(ms, 4, "evening", G.planGuideFor("learn to juggle")), /good week in the first phase/);
  // A usual length only when they gave none.
  assert.match(S.goalPrompt("learn the tabla", [], "2026-12-15", [], G.planGuideFor("learn the tabla")), /about 20 weeks/);
  assert.doesNotMatch(S.goalPrompt("learn the tabla in 8 weeks", [], "2026-12-15", [], G.planGuideFor("learn the tabla in 8 weeks")), /about 20 weeks/);
});

test("no example would be refused by the app's own safety checks", () => {
  for (const e of E.PLAN_EXAMPLES) {
    for (const c of E.fitCheckpoints(e, e.weeks)) assert.equal(Safety.goalConcern(c.title, null), null, `${e.id}: ${c.title}`);
    assert.equal(Safety.goalConcern(e.id.replace(/-/g, " "), e.weeks), null, e.id);
  }
  const loss = E.planExampleFor("lose weight");
  assert.equal(Safety.goalConcern("lose weight", loss.weeks, { label: "Body weight", unit: "kg", start: loss.count.from, goal: loss.count.to }), null);
});

test("only what they'd want counted gets a tracker", () => {
  const ok = (request, unit, goal) => G.worthCounting(G.planGuideFor(request), { unit, start: 0, goal }, request);
  assert.equal(ok("wake up at 6 every day", "km", 5), false);
  assert.equal(ok("learn the tabla", "level", 3), false);
  assert.equal(ok("do 50 swim classes", "classes", 50), true);
  assert.equal(ok("score 95 percentile in the CAT", "percentile", 95), true);
  assert.equal(ok("save 1,00,000 rupees", "rupees", 100000), true);
  // A weight the model made up still reaches the safety checks.
  assert.equal(ok("get fit in 6 weeks", "kg", 70), true);
  assert.equal(ok("wake up at 6 every day", "kg", 70), true);
  // No example: as before.
  assert.equal(ok("learn to juggle", "balls", 3), true);
});

test('"at the end of March" is a deadline', () => {
  assert.equal(Safety.deadlineISO("run a 10k at the end of march", "2026-12-15"), "2027-03-31");
  assert.equal(Safety.deadlineISO("get better at march drills", "2026-12-15"), null);
});

const P = await import("../packages/core/lib/ai/assistantPhases.ts");
const B = await import("../packages/core/lib/ai/assistantBuild.ts");

test("an example alone makes a full set of phases the app accepts", () => {
  for (const e of E.PLAN_EXAMPLES)
    for (const [count, daysPerWeek] of [[3, 1], [4, 3], [5, 7]]) {
      const prefs = { daysPerWeek, partOfDay: "evening" };
      const phases = P.buildUp(P.checkPhaseSessions(E.examplePhases(e, count, daysPerWeek), count, prefs), daysPerWeek, e.taper);
      assert.equal(phases.length, count, e.id);
      const weekly = phases.map((p) => P.weeklyMinutes(p.sessions));
      assert.ok(weekly.every((m, i) => i === 0 || m >= weekly[i - 1] * 0.5), `${e.id} ${weekly}`);
    }
});

test("a milestone title doesn't repeat its week", () => {
  const got = B.checkMilestones([{ title: "Week 4: Weigh 76 kg", week: 4 }, { title: "Week 7 - weigh 74 kg", week: 7 }, { title: "Weekly review done", week: 12 }], 12);
  assert.deepEqual(got.map((m) => m.title), ["Weigh 76 kg", "Weigh 74 kg", "Weekly review done"]);
});

test("a passing word doesn't pick the example", () => {
  for (const [request, id] of [
    ["complete 100 push-ups weekly by end of semester", "push-ups"],
    ["clear my semester exams", "school-exam"],
    ["complete a 10k marathon with a running club", "10k"],
    ["run the Mumbai marathon", "marathon"],
    ["join a boxing gym for strength training", "martial-art"],
    ["practice yoga daily to improve flexibility", "yoga"],
    ["finish my ph.d. thesis by summer", "thesis"],
    ["write my dissertation", "thesis"],
    ["finish my novel", "book-writing"],
    ["update linkedin profile and resume", "job-search"],
    ["aim to run a mile within 10 minutes", "faster-run"],
    ["learn to draw portraits", "drawing"],
    ["learn watercolour painting", "art"],
    ["start investing in mutual funds", "money-skills"],
    ["walk 10 km every weekend", "steps"],
    ["cycle a 10 km route", "cycling"],
    ["run 10 km", "10k"],
    ["learn italian cooking techniques", "cooking"],
    ["learn italian", "language"],
    ["study c++, aim for fluency", "coding-skill"],
    ["focus on walking every day after lunch", "steps"],
    ["stay focused at work", "focus"],
    ["learn to cook a 3-course meal", "cooking"],
    ["join a community fitness class", "stamina"],
    ["spend more time with my family", "relationships"],
  ]) assert.equal(E.planExampleFor(request)?.id, id, request);
  assert.notEqual(E.planExampleFor("revamp marketing strategy to improve return on investment")?.id, "money-skills");
});

test("a length the model picks isn't far too short for the goal", () => {
  assert.equal(G.shortestForGuide(G.planGuideFor("fix my sleep")), 3);
  assert.equal(G.shortestForGuide(G.planGuideFor("learn to juggle")), 0);
});
