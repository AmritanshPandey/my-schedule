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

const W = await import("../packages/core/lib/ai/thinkingWords.ts");
const V = await import("../packages/core/lib/ai/assistantVoice.ts");
const N = await import("../packages/core/lib/ai/assistantNotice.ts");

// ── Thinking words ───────────────────────────────────────────────────────────

test("thinking words: every topic has words, none repeated", () => {
  for (const [topic, words] of Object.entries(W.THINKING)) {
    assert.ok(words.length >= 2, `${topic} has words`);
    assert.equal(new Set(words).size, words.length, `${topic} has no repeats`);
    for (const w of words) assert.ok(w.length <= 32 && !/[!…]/.test(w), `"${w}" is short and calm`);
  }
});

test("thinking words: a seed gives a stable shuffle of the same words", () => {
  const a = W.thinkingWords("goal", 42);
  assert.deepEqual(a, W.thinkingWords("goal", 42));
  assert.deepEqual([...a].sort(), [...W.THINKING.goal].sort());
  const orders = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => W.thinkingWords("goal", s).join("|")));
  assert.ok(orders.size > 1, "different seeds give different orders");
});

test("tool steps read as plain lines", () => {
  assert.equal(W.toolStep("freeTime", "evening"), "Checked your evening free time");
  assert.equal(W.toolStep("freeTime", "nonsense"), "Checked your free time");
  assert.equal(W.toolStep("currentPlans", ""), "Looked at your current plans");
  assert.equal(W.toolStep("trackRecord", "Running"), "Checked your Running track record");
  assert.equal(W.toolStep("other"), "Looked at your schedule");
});

// ── The model's reply ────────────────────────────────────────────────────────

test("reply: plain sentences pass, with numbers it was given", () => {
  const allowed = V.allowedNumbers({ weeks: 16, measure: { start: 8, goal: 21.1 } }, "Longest run in the last month: 8 km");
  assert.equal(V.checkReply("Sixteen weeks gives you room to build from 8 to 21.1 km without rushing.", allowed), "Sixteen weeks gives you room to build from 8 to 21.1 km without rushing.");
  assert.equal(V.checkReply("  \"Three runs a week, since that's what you've kept up lately\"  ", allowed), "Three runs a week, since that's what you've kept up lately.");
});

test("reply: made-up numbers, hype, emoji, lists and non-text are refused", () => {
  const allowed = V.allowedNumbers({ weeks: 16 });
  assert.equal(V.checkReply("This takes 12 weeks.", allowed), null);
  assert.equal(V.checkReply("This is going to be amazing, you'll crush it.", allowed), null);
  assert.equal(V.checkReply("Great goal 🏃 let's build it.", allowed), null);
  assert.equal(V.checkReply("- one\n- two", allowed), null);
  assert.equal(V.checkReply(42, allowed), null);
  assert.equal(V.checkReply("ok", allowed), null);
});

test("reply: more than two sentences is cut to two; too long is refused", () => {
  const r = V.checkReply("First point here. Second point here. Third point here.", new Set());
  assert.equal(r, "First point here. Second point here.");
  assert.equal(V.checkReply("word ".repeat(60), new Set()), null);
});

test("lines: a seed always picks the same wording, and every key has options", () => {
  for (const [key, options] of Object.entries(V.LINES)) {
    assert.ok(options.length >= 2, `${key} has variants`);
    assert.equal(V.line(key, 7), V.line(key, 7));
    assert.ok(options.includes(V.line(key, V.seedOf("abc"))));
  }
  assert.equal(V.greeting(new Date(2026, 0, 1, 8)), "Morning.");
  assert.equal(V.greeting(new Date(2026, 0, 1, 20)), "Evening.");
});

// ── Noticing things ──────────────────────────────────────────────────────────

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const NOW = new Date("2026-09-19T17:00:00"); // a Saturday
const TODAY = "2026-09-19";
const weekdayOf = (iso) => ALL_DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];

function slippingTask(id) {
  const history = [];
  for (let i = 1; i <= 28; i++) {
    const d = new Date(`${TODAY}T12:00:00`);
    d.setDate(d.getDate() - i);
    const iso = d.toISOString().slice(0, 10);
    history.push({ id: `${id}-${iso}`, taskId: id, completedAt: new Date(`${iso}T12:00:00`).toISOString(), completionType: iso < "2026-08-28" ? "task" : "missed" });
  }
  return { id, title: "Read in Spanish", startTime: "9:00 PM", endTime: "9:20 PM", planId: "p2", completionHistory: history };
}

function sched(tasks = [], extra = {}) {
  const activities = Object.fromEntries(ALL_DAYS.map((d) => [d, tasks.map((t) => ({ ...t }))]));
  return {
    goals: [], goalConnections: [], categories: [], activities,
    plans: [{ id: "p2", title: "Spanish", category: "learning", emoji: "language", color: "blue", items: [] }],
    progressTrackers: [], metricEntries: [], milestones: [], rituals: [], ritualCompletions: [], notes: [], events: [],
    preferences: { dayStartTime: "5:00 AM" }, ...extra,
  };
}

test("notice: nothing to say on an empty schedule", () => {
  assert.equal(N.pickNotice(sched(), NOW), null);
});

test("notice: a slipping task comes first, from the app's own facts", () => {
  const n = N.pickNotice(sched([slippingTask("t1")]), NOW);
  assert.ok(n);
  assert.match(n.id, /^insight:chronic_miss:t1/);
  assert.match(n.text, /Read in Spanish keeps slipping/);
  assert.ok(n.fact.length > 0);
  assert.equal(weekdayOf(TODAY), "saturday");
});

test("notice: what's been shown isn't repeated, and it runs out", () => {
  const s = sched([slippingTask("t1")]);
  const seen = [];
  for (let i = 0; i < 6; i++) {
    const n = N.pickNotice(s, NOW, seen);
    if (!n) break;
    assert.ok(!seen.includes(n.id), `${n.id} not repeated`);
    seen.push(n.id);
  }
  assert.ok(seen.length >= 2, `found ${seen.join(", ")}`);
  assert.equal(N.pickNotice(s, NOW, seen), null);
});

test("notice: a due check-in offers Log it", () => {
  const tracker = { id: "tr1", planId: "p2", title: "Words learned", type: "number", cadence: "weekly" };
  const n = N.pickNotice(sched([], { progressTrackers: [tracker] }), NOW);
  assert.ok(n);
  assert.equal(n.action?.kind, "checkIn");
  assert.match(n.text, /Words learned for Spanish/);
});

test("notice prompt carries the facts and the offer", () => {
  const p = N.noticePrompt({ id: "x", text: "Spanish keeps slipping.", fact: "done 1 of 4", action: { kind: "apply", label: "Move to 7:00 AM" } });
  assert.match(p, /done 1 of 4/);
  assert.match(p, /Move to 7:00 AM/);
});
