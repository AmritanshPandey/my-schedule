import test from "node:test";
import assert from "node:assert/strict";
const { leadSentence } = await import("../packages/core/lib/leadSentence.ts");

test("leadSentence splits the first sentence from the rest", () => {
  const t = "Last week you finished 74% of what you planned, up from 58%. This week asks for 29.5h; you typically complete 6h. You've shown up 12 days running.";
  const r = leadSentence(t);
  assert.equal(r.lead, "Last week you finished 74% of what you planned, up from 58%.");
  assert.equal(r.rest, "This week asks for 29.5h; you typically complete 6h. You've shown up 12 days running.");
});

test("leadSentence keeps decimals and single sentences whole", () => {
  assert.deepEqual(leadSentence("You logged 29.5h this week."), { lead: "You logged 29.5h this week.", rest: "" });
  assert.deepEqual(leadSentence(""), { lead: "", rest: "" });
  assert.deepEqual(leadSentence("  No full stop here "), { lead: "No full stop here", rest: "" });
});

test("leadSentence handles ! and ? endings", () => {
  assert.deepEqual(leadSentence("Best week yet! Keep going."), { lead: "Best week yet!", rest: "Keep going." });
});

const { dayTitle } = await import("../packages/core/lib/leadSentence.ts");
test("dayTitle says Today only on the actual date", () => {
  assert.equal(dayTitle("2026-11-29", "2026-11-29"), "Today");
  // Same weekday a week later is not today.
  assert.notEqual(dayTitle("2026-12-06", "2026-11-29"), "Today");
  assert.match(dayTitle("2026-12-05", "2026-11-29"), /5/);
});
