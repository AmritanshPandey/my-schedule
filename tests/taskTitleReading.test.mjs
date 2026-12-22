import test from "node:test";
import assert from "node:assert/strict";
import { A, NOW, week } from "./fixtures/assistantSchedule.mjs";
const { applyTitleReading, emptyDraft, applyGuess } = await import("../packages/core/lib/taskDraft/index.ts");
const { guessTaskDefaults } = await import("../packages/core/lib/taskGuess.ts");

// NOW is Thursday 17 December 2026, 10:00.
const TODAY = "2026-12-17";
const read = (text, s = week(), now = NOW) => A.readTaskTitle(text, s, TODAY, now);
const fill = (text, s = week()) => applyTitleReading(emptyDraft({ activeDay: "thursday", todayISO: TODAY }), read(text, s));
const slot = (d) => d.schedule.slots.map((x) => `${x.startTime}-${x.endTime}`).join();

test("a day, a time and a length, wherever they are", () => {
  assert.deepEqual(read("dentist tomorrow at 3pm"), { title: "Dentist", dateISO: "2026-12-18", day: "friday", startTime: "15:00" });
  assert.deepEqual(read("30 min stretching tonight at 8"), { title: "Stretching", dateISO: TODAY, day: "thursday", durationMinutes: 30, startTime: "20:00" });
  assert.deepEqual(read("design review 2-4pm tomorrow"), { title: "Design review", dateISO: "2026-12-18", day: "friday", durationMinutes: 120, startTime: "14:00" });
  assert.deepEqual(read("remind me to call mom at 5"), { title: "Call mom", startTime: "17:00" });
});

test("nothing about when is left to the model", () => {
  for (const t of ["", "call mom", "read 20 pages", "pages 10-20", "friday", "gym yesterday", "gym tuesday or wednesday", "run 5k in 8 weeks"]) assert.equal(read(t), null, t);
});

test("a time on its own leaves the form's day alone", () => {
  const { draft, filled } = fill("standup at 9:30 for 15 min");
  assert.deepEqual(filled, ["time"]);
  assert.equal(draft.schedule.dateISO, TODAY);
  assert.equal(slot(draft), "09:30 AM-09:45 AM");
});

test("part of a day is a suggestion, not something said", () => {
  const r = read("haircut saturday morning 90 mins");
  assert.equal(r.startTime, undefined);
  // The long run is 8 to 10.
  assert.equal(r.suggestedStart, "10:00");
  assert.equal(slot(fill("haircut saturday morning 90 mins").draft), "10:00 AM-11:30 AM");
});

test("a length with no time goes at the block's usual time, or the first that fits", () => {
  assert.equal(read("45 minute easy run").suggestedStart, "07:00");
  const { draft } = fill("plan the trip, 2 hours");
  // Deep work until 11, Team call from 2.
  assert.equal(slot(draft), "11:00 AM-01:00 PM");
});

test("a day with no time fills only the day", () => {
  const { draft, filled } = fill("pay rent on monday");
  assert.deepEqual(filled, ["days"]);
  assert.equal(draft.schedule.dateISO, "2026-12-21");
  assert.equal(draft.schedule.mode, "once");
  assert.deepEqual(draft.schedule.slots, []);
});

test("repeats fill the repeat", () => {
  const { draft } = fill("yoga every tuesday and saturday at 8am");
  assert.equal(draft.schedule.mode, "repeat");
  assert.deepEqual(draft.schedule.days, ["tuesday", "saturday"]);
  assert.equal(draft.schedule.dateISO, "2026-12-19");
  assert.equal(slot(draft), "08:00 AM-08:30 AM");
});

test("a weekday time that has passed today means next week", () => {
  assert.equal(read("swim thursday at 9am").dateISO, "2026-12-24");
});

test("a late block ends after midnight", () => {
  assert.equal(slot(fill("night shift tomorrow 11pm for 2 hours").draft), "11:00 PM-01:00 AM");
});

test("a guess from the same name can't replace what the title said", () => {
  const s = week();
  const { draft, filled } = fill("easy run saturday 45 min", s);
  const guess = guessTaskDefaults(s, draft.title, TODAY);
  assert.equal(guess.source, "match");
  const after = applyGuess(draft, guess, new Set(filled)).draft;
  assert.deepEqual(after.schedule, draft.schedule);
  assert.equal(after.planId, "p-mar");
});
