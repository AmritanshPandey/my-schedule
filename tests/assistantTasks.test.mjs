import test from "node:test";
import assert from "node:assert/strict";
import { A, NOW, short, week } from "./fixtures/assistantSchedule.mjs";
const { firstAnswer } = await import("../packages/core/lib/ai/assistantTriage.ts");

// NOW is Thursday 17 December 2026, 10:00.
const CATS = [
  { id: "run", title: "Running", icon: "run", color: "amber" },
  { id: "str", title: "Strength", icon: "barbell", color: "red" },
  { id: "read", title: "Reading", icon: "book", color: "blue" },
  { id: "lang", title: "Language", icon: "school", color: "violet" },
  { id: "work", title: "Deep work", icon: "code", color: "green" },
];
const withCats = () => {
  const s = { ...week(), categories: CATS };
  for (const d of Object.values(s.activities)) for (const t of d) if (t.id === "spanish") t.categoryId = "lang";
  return s;
};
const r = (text, s = week()) => short(A.readRequest(text, s, NOW));
const cat = (text) => A.readRequest(text, withCats(), NOW)?.action?.categoryId;
const isGoal = (text) => {
  assert.equal(r(text), "none", text);
  assert.equal(firstAnswer(text, { plans: week().plans, routines: [] }).kind, "goal", text);
};

test("one sitting of something is a task", () => {
  assert.equal(r("revise 3 chapters"), "add Revise 3 chapters, 12-17 any");
  // Their reading is counted in pages, so this logs it, as before.
  assert.equal(r("read 25 pages"), "log read 12-17 25");
  assert.equal(r("40 minute tempo run"), "add Tempo run, 12-17 any 40m");
  assert.equal(r("study for the exam in 3 days, 2 hours"), "add Study for the exam, 12-20 any 120m");
});

test("something to build up to is still a goal", () => {
  for (const t of ["get to 45 minutes of running", "spend 2 hours less on my phone", "read 30 books", "read 25 pages a day", "run 5k in 25 minutes", "meditate 10 minutes a day for a month", "learn to juggle for 5 minutes", "write 40 pages in 6 weeks"]) isGoal(t);
});

test("a range said with 'to' after a day", () => {
  assert.equal(r("mock test sunday 10 to 1"), "add Mock test, 12-20 10:00 180m");
  assert.equal(r("read chapters 10 to 12 tomorrow"), "add Read chapters 10 to 12, 12-18 any");
});

test("before a time: it ends by then", () => {
  assert.equal(r("finish the slides before 6pm today"), "add Finish the slides, 12-17 17:00");
  assert.equal(r("submit the report by 5pm tomorrow"), "add Submit the report, 12-18 16:00");
  // Under an hour to go: it starts now.
  assert.equal(r("finish the slides before 10:30am today"), "add Finish the slides, 12-17 10:00 30m");
  assert.equal(r("pick up the parcel before 6pm tomorrow"), "add Pick up the parcel, 12-18 17:00");
  assert.equal(r("be in bed by 11pm every night"), "none");
});

test("two things at two times: which first", () => {
  assert.equal(r("haircut tomorrow at 3pm and groceries at 6pm"), "ask add Haircut, 12-18 15:00 | add Groceries, 12-18 18:00");
  assert.equal(r("lunch with mum and dad friday at 1"), "add Lunch with mum and dad, 12-18 13:00");
});

test("times a week repeat on spread-out days", () => {
  assert.equal(r("add 3 sessions of swimming a week"), "add Swimming, 12-18 any mowefr");
  assert.equal(r("add swimming 3 times a week"), "add Swimming, 12-18 any mowefr");
  assert.equal(r("remind me to call mum twice a week"), "add Call mum, 12-17 any 15m moth");
  assert.equal(r("swim 3 times a week"), "none");
});

test("a part of the day finds a free time in it", () => {
  // Deep work is 9 to 11 on weekdays, and the commute 8:15 to 8:45.
  assert.equal(r("add a dance class tomorrow morning"), "add Dance class, 12-18 11:00");
  assert.equal(r("add a dance class saturday evening"), "add Dance class, 12-19 19:00");
});

test("kal, parso, subah, shaam and baje", () => {
  assert.equal(r("dentist kal subah 10 baje"), "add Dentist, 12-18 10:00");
  assert.equal(r("aaj shaam 7 baje doctor"), "add Doctor, 12-17 19:00");
  assert.equal(r("call roz at 5"), "add Call roz, 12-17 17:00 15m");
  assert.equal(r("movie parso raat 9:30 baje"), "add Movie, 12-19 21:30");
});

test("their own category, when the words say which", () => {
  assert.equal(cat("gym friday 7am"), "str");
  assert.equal(cat("add a run tomorrow at 6am"), "run");
  assert.equal(cat("deep work block 2-4pm tomorrow"), "work");
  assert.equal(cat("spanish homework saturday at 4"), "lang");
  assert.equal(cat("read chapters 10 to 12 tomorrow"), "read");
});

test("no category when the words only look like one", () => {
  for (const t of ["run errands saturday at 11", "book a table for friday 8pm", "call the gym tomorrow", "dentist tomorrow at 3pm", "team lunch friday 1pm"]) assert.equal(cat(t), undefined, t);
});

test("times a week land on each of those days, and nowhere else", () => {
  const s = week();
  const { action } = A.readRequest("add 3 sessions of swimming a week", s, NOW);
  assert.equal(A.describeAction(action, s, NOW).after, "Mon Wed Fri, any time. Starts tomorrow");
  const next = A.applyAction(action, NOW)(s);
  const on = ["18", "19", "20", "21", "22", "23"].filter((d) => A.tasksOn(next, `2026-12-${d}`, NOW).some((t) => t.title === "Swimming"));
  assert.deepEqual(on, ["18", "21", "23"]);
});
