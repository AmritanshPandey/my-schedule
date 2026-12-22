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

const G = await import("../packages/core/lib/ai/planGuides.ts");
const S = await import("../packages/core/lib/ai/assistantSchemas.ts");

const kind = (request, profile) => G.planGuideFor(request, profile)?.kind ?? null;

test("each kind of goal gets its own guide", () => {
  const cases = [
    ["Run a half marathon by May 16", "running"],
    ["run 5k without stopping", "running"],
    ["Get to 10 pull-ups", "strength"],
    ["Lose 5 kg before my wedding in April", "weightLoss"],
    ["Lose 5 kg by running", "weightLoss"],
    ["Get fit by Diwali", "fitness"],
    ["Prepare for the CAT in 6 months", "exam"],
    ["Pass the AWS Solutions Architect exam in 8 weeks", "exam"],
    ["pass my spanish exam", "exam"],
    ["Get conversational in Spanish for a trip to Mexico", "language"],
    ["learn to play guitar", "instrument"],
    ["get my chess rating to 1200", "chess"],
    ["learn to draw portraits", "art"],
    ["write the first draft of my novel", "writing"],
    ["Read 20 books in 2027", "reading"],
    ["start a youtube channel and post 12 videos", "creator"],
    ["Ship my habit tracker app in 6 weeks", "project"],
    ["cook dinner at home more often instead of ordering", "cooking"],
    ["fix my sleep, I want to be in bed by 11", "sleep"],
    ["Meditate 10 minutes a day for a month", "mindfulness"],
  ];
  for (const [request, want] of cases) assert.equal(kind(request), want, request);
});

test("the request decides; what they said only breaks a tie", () => {
  assert.equal(kind("learn to play guitar", ["Practice time: 20 minutes after my run"]), "instrument");
  assert.equal(kind("get better at it", ["Instrument: guitar"]), "instrument");
  assert.equal(kind("save more money"), null);
});

test("every plan gets the checkpoint and session rules, with or without a guide", () => {
  const ms = [{ title: "Run 5 km", week: 4 }];
  assert.match(S.milestonesPrompt(8), /Never vague ones/);
  assert.match(S.phasesPrompt(ms, 3, "morning"), /never named after a milestone/);
  const guide = G.planGuideFor("learn to play guitar", [], { examples: false });
  assert.match(S.phasesPrompt(ms, 3, "morning", guide), /Chord changes/);
  assert.match(S.milestonesPrompt(8, undefined, guide), /Switch between G, C and D/);
  // Only its own line per stage: the phases prompt doesn't carry the checkpoint examples.
  assert.doesNotMatch(S.phasesPrompt(ms, 3, "morning", guide), /Switch between G, C and D/);
});

test("the goal step is told what to count only when the kind has a measure", () => {
  const today = "2026-12-21";
  assert.match(S.goalPrompt("Read 20 books", [], today, [], G.planGuideFor("Read 20 books", [], { examples: false })), /To measure: Books finished/);
  assert.doesNotMatch(S.goalPrompt("fix my sleep", [], today, [], G.planGuideFor("fix my sleep")), /To measure/);
  assert.doesNotMatch(S.goalPrompt("Read 20 books", [], today, []), /To measure/);
});

const P = await import("../packages/core/lib/ai/assistantPhases.ts");
const m = (label, unit, start, goal) => ({ label, unit, start, goal });
const span = (measure, request, profile = []) => {
  const r = P.withStatedNumbers(measure, request, profile);
  return [r.start, r.goal];
};

test("their own numbers beat the model's", () => {
  assert.deepEqual(span(m("Chess rating", "rating", 900, 1000), "get my chess rating to 1200", ["Rating now: 900 on chess.com"]), [900, 1200]);
  assert.deepEqual(span(m("Longest run", "km", 8, 16), "Run a half marathon by May 16", ["Longest run lately: 8 km"]), [8, 21.1]);
  assert.deepEqual(span(m("Longest run", "km", 0, 5), "run 5k without stopping", ["Longest run now: 1 km", "Any injuries: none"]), [1, 5]);
  assert.deepEqual(span(m("Weight", "kg", 82, 80), "Lose 5 kg by April 15", ["Current weight: 82 kg"]), [82, 77]);
  assert.deepEqual(span(m("Pull-ups", "reps", 0, 8), "Get to 10 pull-ups", ["Max pull-ups now: 2", "Equipment: a bar at home"]), [2, 10]);
  assert.deepEqual(span(m("Books finished", "books", 0, 18), "Read 20 books in 2027"), [0, 20]);
  assert.deepEqual(span(m("Words written", "words", 0, 50000), "write my novel, about 60,000 words"), [0, 60000]);
});

test("a number about something else is left alone", () => {
  assert.deepEqual(span(m("Pages read", "pages", 0, 3000), "read 20 pages a day"), [0, 3000]);
  assert.deepEqual(span(m("Bedtime", "hour", 1, 11), "fix my sleep", ["Bedtime now: around 1 am"]), [1, 11]);
  assert.deepEqual(span(m("Longest run", "km", 3, 10), "run more in 8 weeks", ["Run time now: 40 minutes"]), [3, 10]);
  assert.deepEqual(span(m("Weight", "lb", 180, 170), "lose 5 kg", ["Current weight: 82 kg"]), [180, 170]);
  // A change to a shown plan brings its own number, or none.
  assert.deepEqual(span(m("Chess rating", "rating", 900, 1300), "aim for a rating of 1300 instead"), [900, 1300]);
  assert.deepEqual(span(m("Chess rating", "rating", 900, 1300), "make it 10 weeks"), [900, 1300]);
});

test("where they are now needs a number", () => {
  assert.equal(P.levelStated(null, ["Written so far: an outline"]), false);
  assert.equal(P.levelStated(null, ["Books read so far: 6"]), true);
  assert.equal(P.levelStated("i run 3 km now", []), true);
});

test("a session named after a checkpoint gets a real name; its size stays", () => {
  assert.equal(G.copiesCheckpoint("Run 10 km", "Run 10 km without stopping"), true);
  assert.equal(G.copiesCheckpoint("Long run", "Long run of 10 km"), false);
  assert.equal(G.copiesCheckpoint("Chord changes", "Switch between G, C and D cleanly"), false);
  const s = (title) => ({ title, sessionsPerWeek: 2, minutes: 30 });
  const phases = [{ sessions: [s("Chord changes"), s("Play a simple song")] }, { sessions: [s("Play a simple song")] }];
  const out = G.renameCopiedSessions(phases, [{ title: "Play a simple song" }], G.planGuideFor("learn guitar"));
  assert.deepEqual(out.map((p) => p.sessions.map((x) => x.title)), [["Chord changes", "Learn a song"], ["Learn a song"]]);
  assert.deepEqual(out[1].sessions[0], s("Learn a song"));
  // No guide and nothing else to call it: it stays.
  assert.equal(G.renameCopiedSessions([{ sessions: [s("Save 10000 rupees")] }], [{ title: "Save 10000 rupees" }], null)[0].sessions[0].title, "Save 10000 rupees");
});

const wk = (phases) => phases.map((p) => P.weeklyMinutes(p.sessions));
const phase = (...sessions) => ({ sessions: sessions.map(([title, sessionsPerWeek, minutes]) => ({ title, sessionsPerWeek, minutes })) });
const climbs = (w) => w.every((m, i) => i === 0 || m >= w[i - 1]);

test("weekly time builds up, without piling more on", () => {
  // Starts too heavy and tails off, like a real novel plan.
  const novel = [150, 120, 90, 60, 30].map((m) => phase(["Write", 5, m / 5]));
  const out = wk(P.buildUp(novel, 5));
  assert.ok(climbs(out), String(out));
  assert.ok(out.reduce((a, b) => a + b) <= 450 * 1.05, String(out));
  // Already climbing: untouched.
  const good = [phase(["Easy run", 3, 20]), phase(["Easy run", 3, 25])];
  assert.deepEqual(P.buildUp(good, 3), good);
});

test("a race or an exam still eases off at the end, but not to almost nothing", () => {
  const plan = [100, 140, 180, 120].map((m) => phase(["Easy run", 4, m / 4]));
  assert.deepEqual(wk(P.buildUp(plan, 4, true)), [100, 140, 180, 120]);
  assert.ok(climbs(wk(P.buildUp(plan, 4))));
  const crash = wk(P.buildUp([345, 405, 465, 40].map((m) => phase(["Long run", 1, m - 30 > 180 ? 180 : 10], ["Easy run", 3, 30])), 4, true));
  assert.ok(crash[3] >= crash[2] * 0.5, String(crash));
  assert.equal(G.planGuideFor("run a half marathon").taper, true);
  assert.ok(!G.planGuideFor("learn guitar").taper);
});

test("a length in the name stays true, and sessions fit the days", () => {
  const out = P.buildUp([phase(["Sit quietly", 3, 40]), phase(["10-minute sit", 3, 10])], 3);
  assert.ok(climbs(wk(out)), String(wk(out)));
  for (const p of out) {
    for (const s of p.sessions) if (s.title === "10-minute sit") assert.equal(s.minutes, 10);
    assert.ok(p.sessions.reduce((n, s) => n + s.sessionsPerWeek, 0) <= 3);
  }
});

test("a plan is long enough for the amount", () => {
  const words = m("Words written", "words", 0, 60000);
  assert.equal(P.shortestWeeks("write my novel, about 60,000 words", words), 15);
  assert.equal(P.shortestWeeks("finish my novel", m("Words written", "words", 40000, 60000)), 5);
  assert.equal(P.shortestWeeks("start a youtube channel", m("Videos published", "videos", 0, 12)), 12);
  assert.equal(P.shortestWeeks("write a huge saga", m("Words written", "words", 0, 90_000 * 4)), 52);
  // No word count: still a whole book. A piece of one isn't.
  assert.equal(P.shortestWeeks("write my first novel", undefined), 12);
  assert.equal(P.shortestWeeks("write the first chapter of my novel", undefined), 0);
  assert.equal(P.shortestWeeks("read a novel", undefined), 0);
  assert.equal(P.shortestWeeks("lose 5 kg", m("Weight", "kg", 82, 77)), 0);
  assert.equal(P.shortestWeeks("write a 1500 word essay", m("Words written", "words", 0, 1500)), 1);
});

const pace = (list, raw, measure, weeks) => P.paceMilestones(list.map(([title, week]) => ({ title, week })), raw, measure, weeks).map((x) => [x.week, x.target]);

test("milestones you count toward come at an even pace", () => {
  const books = m("Books finished", "books", 0, 20);
  assert.deepEqual(
    pace([["Finish 5 books", 1], ["Finish 10 books", 4], ["Finish 15 books", 8], ["Finish 20 books", 52]], [5, 10, 15, 20], books, 52),
    [[13, 5], [26, 10], [39, 15], [52, 20]],
  );
  const words = m("Words written", "words", 0, 60000);
  // The outline keeps its week; it isn't worth 20,000 words.
  assert.deepEqual(
    pace([["Finish the outline", 1], ["Reach 20,000 words", 4], ["Reach 40,000 words", 8], ["Reach 60,000 words", 15]], [20000, 33333, 40000, 60000], words, 15),
    [[1, 4000], [5, 20000], [10, 40000], [15, 60000]],
  );
  // A whole draft takes as long as writing it does.
  assert.deepEqual(
    pace([["Complete outline", 1], ["Finish first draft", 10], ["Final edits", 15], ["Submit draft", 26]], [10000, 60000, 60000, 60000], words, 26),
    [[1, 2500], [15, 60000], [16, 60000], [26, 60000]],
  );
});

test("levels aren't spread evenly, and odd numbers in names are ignored", () => {
  const run = m("Longest run", "km", 0, 10);
  const list = [["Run 2 km", 1], ["Run 6 km", 4], ["Run 10 km", 20]];
  assert.deepEqual(pace(list, [2, 6, 10], run, 20), [[1, 2], [4, 6], [20, 10]]);
  const videos = m("Videos published", "videos", 0, 12);
  assert.equal(P.namedTotal("Record 2 more videos", videos), undefined);
  assert.equal(P.namedTotal("Finish 24 videos", videos), undefined);
  assert.equal(P.namedTotal("Reach 20k words", m("Words", "words", 0, 60000)), 20000);
  // Always in order, one a week, inside the plan, targets never going back.
  const tight = pace([["Plan", 1], ["Post 2 videos", 2], ["Post 11 videos", 3], ["Celebrate", 4]], [12, 1, 5, 12], videos, 4);
  assert.deepEqual(tight.map((x) => x[0]), [1, 2, 3, 4]);
  assert.ok(tight.every((x, i) => i === 0 || x[1] >= tight[i - 1][1]), JSON.stringify(tight));
});

test("a draft is paced from the total before it, and counts stay whole", () => {
  const words = m("Words written", "words", 0, 60000);
  assert.deepEqual(
    pace([["Finish the outline", 1], ["Reach 20,000 words", 4], ["Complete the first draft", 10], ["Finalize the draft", 16], ["Submit the draft", 26]], [2000, 20000, 40000, 50000, 60000], words, 26),
    [[1, 2000], [9, 20000], [14, 40000], [17, 50000], [26, 60000]],
  );
  const videos = m("Videos published", "videos", 0, 12);
  const out = pace([["Plan and script 1 video", 1], ["Film and edit 1 video", 2], ["Upload 1 video", 3], ["Film the rest", 12]], [1, 1, 1, 12], videos, 12);
  assert.ok(out.every(([, t]) => Number.isInteger(t)), JSON.stringify(out));
});
