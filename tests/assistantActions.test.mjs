import test from "node:test";
import assert from "node:assert/strict";
import { A, NOW, short, shortAction, week } from "./fixtures/assistantSchedule.mjs";
const { isTaskScheduledOn, resolveOccurrence } = await import("../packages/core/lib/taskOccurrence.ts");
const { completionForDate } = await import("../packages/core/lib/taskCompletion.ts");

const read = (text, s = week(), now = NOW) => {
  const r = A.readRequest(text, s, now);
  assert.equal(r?.kind, "action", `${text} → ${short(r)}`);
  return r.action;
};
const on = (s, iso) => A.tasksOn(s, iso, NOW).map((t) => `${t.title} ${t.allDay ? "any" : t.startTime}`);
/** Read, apply, and check the original schedule wasn't touched, which is what Undo puts back. */
function does(text, s = week()) {
  const copy = structuredClone(s);
  const a = read(text, s);
  assert.equal(A.actionProblem(a, s, NOW), null);
  const next = A.applyAction(a, NOW)(s);
  assert.deepEqual(s, copy);
  return next;
}
const without = (s, id) => Object.fromEntries(Object.entries(s.activities).map(([d, ts]) => [d, ts.filter((t) => t.id !== id)]));

test("add: once, on that day only", () => {
  const s = does("haircut saturday 11am for 45 minutes");
  const t = s.activities.saturday.at(-1);
  assert.deepEqual([t.title, t.startTime, t.endTime, t.recurrence], ["Haircut", "11:00 AM", "11:45 AM", { type: "once", dateISO: "2026-12-19" }]);
  assert.ok(!on(s, "2026-12-26").some((x) => x.startsWith("Haircut")));
});
test("add: no time means any time", () => {
  const t = does("buy milk").activities.thursday.at(-1);
  assert.equal(t.allDay, true);
  assert.equal(A.describeAction(read("buy milk"), week(), NOW).after, "Today, any time");
});
test("add: every week, every other week, every 3 days, monthly", () => {
  let s = does("yoga mon wed at 6am");
  assert.ok(on(s, "2026-12-21").includes("Yoga 06:00 AM") && on(s, "2026-12-30").includes("Yoga 06:00 AM") && !on(s, "2026-12-22").includes("Yoga 06:00 AM"));
  s = does("therapy every other monday at 5");
  assert.ok(on(s, "2026-12-21").includes("Therapy 05:00 PM") && !on(s, "2026-12-28").includes("Therapy 05:00 PM") && on(s, "2027-01-04").includes("Therapy 05:00 PM"));
  s = does("water the plants every 3 days at 8pm");
  assert.deepEqual(["17", "18", "19", "20"].map((d) => on(s, `2026-12-${d}`).includes("Water the plants 08:00 PM")), [true, false, false, true]);
  s = does("pay rent on the 1st of every month");
  assert.ok(on(s, "2027-01-01").includes("Pay rent any") && on(s, "2027-02-01").includes("Pay rent any") && !on(s, "2027-01-08").includes("Pay rent any"));
});
test("add: says what it overlaps, and the next free time", () => {
  const c = A.describeAction(read("coffee with Sam today at 2:30"), week(), NOW);
  assert.equal(c.note, "Overlaps Team call.");
  assert.equal(c.clash.freeStart, 15 * 60);
});
test("add: says when the same thing is already there", () => {
  assert.equal(A.describeAction(read("gym tomorrow at 7am"), week(), NOW).note, "You already have Gym tomorrow at 6:00 PM.");
});

test("move: one day of a repeating task, nothing else", () => {
  const before = week();
  const s = does("move gym from friday to saturday");
  assert.ok(!on(s, "2026-12-18").some((x) => x.startsWith("Gym")));
  assert.ok(on(s, "2026-12-19").includes("Gym 06:00 PM"));
  assert.ok(on(s, "2026-12-25").includes("Gym 06:00 PM") && on(s, "2026-12-21").includes("Gym 06:00 PM"));
  assert.ok(!on(s, "2026-12-26").some((x) => x.startsWith("Gym")));
  assert.deepEqual(s.preferences, before.preferences);
});
test("move: another time the same day leaves other weeks alone", () => {
  const s = does("move tomorrow's gym to 7pm");
  assert.ok(on(s, "2026-12-18").includes("Gym 07:00 PM") && on(s, "2026-12-25").includes("Gym 06:00 PM"));
});
test("move: a one-off goes with its id", () => {
  const s = does("reschedule the dentist to wednesday at 4");
  const t = s.activities.wednesday.find((x) => x.id === "dentist");
  assert.deepEqual([t.startTime, t.endTime, t.recurrence.dateISO], ["04:00 PM", "05:00 PM", "2026-12-23"]);
  assert.ok(!s.activities.tuesday.some((x) => x.id === "dentist"));
});
test("move: an any-time task can be given a time", () => {
  const base = A.applyAction(read("buy milk"), NOW)(week());
  const s = does("move buy milk to tomorrow at 5pm", base);
  const t = s.activities.friday.find((x) => x.title === "Buy milk");
  assert.deepEqual([t.allDay, t.startTime], [undefined, "05:00 PM"]);
});

test("skip: that day only, history kept", () => {
  const s = does("skip gym tomorrow");
  assert.ok(!on(s, "2026-12-18").some((x) => x.startsWith("Gym")) && on(s, "2026-12-25").includes("Gym 06:00 PM"));
  assert.deepEqual(without(s, "gym"), without(week(), "gym"));
});
test("log: adds to the day, and reaching the target finishes it", () => {
  let s = does("drank 500 ml of water");
  assert.equal(A.describeAction(read("log 500 ml of water", s), s, NOW).before, "500 ml of 2000 ml");
  s = does("had 1.5 l of water", s);
  assert.ok(completionForDate(s.activities.thursday.find((t) => t.id === "water"), "2026-12-17").completed);
});
test("done: yesterday goes to yesterday", () => {
  const t = does("I went to the gym yesterday").activities.wednesday.find((x) => x.id === "gym");
  assert.ok(completionForDate(t, "2026-12-16").completed);
  assert.ok(!completionForDate(t, "2026-12-09").completed);
});
test("done: today, for a real today", () => {
  const now = new Date();
  const s = week();
  for (const d of Object.keys(s.activities)) s.activities[d].push({ id: "tidy", title: "Tidy desk", startTime: "09:00 AM", endTime: "09:15 AM", planId: "", completionHistory: [] });
  const a = A.readRequest("mark tidy desk done", s, now);
  const next = A.applyAction(a.action, now)(s);
  assert.equal(A.readRequest("mark tidy desk done", next, now).kind, "say");
  assert.equal(A.actionProblem(a.action, next, now), "Tidy desk is already done.");
});
test("done: something that wasn't planned is added as done", () => {
  const s = does("did yoga yesterday");
  const t = s.activities.wednesday.at(-1);
  assert.equal(t.title, "Yoga");
  assert.ok(completionForDate(t, "2026-12-16").completed);
});
test("pause and resume: only that plan", () => {
  const s = does("pause marathon training");
  assert.equal(s.plans[0].status, "paused");
  assert.deepEqual(s.activities, week().activities);
  assert.ok(!on(s, "2026-12-19").some((x) => x.startsWith("Long run")));
  assert.equal(does("resume marathon training", s).plans[0].status, "active");
});
test("delete: a one-off goes, with nothing else", () => {
  assert.deepEqual(does("delete the dentist task").activities, without(week(), "dentist"));
});

test("which one: a one-off and a weekly task with the same name", () => {
  const s = A.applyAction(read("gym saturday at 10am"), NOW)(week());
  const r = A.readRequest("skip gym", s, NOW);
  assert.equal(r.kind, "ask");
  assert.deepEqual(r.options.map((o) => o.label), ["Gym, tomorrow, 6:00 PM", "Gym, Sat 19 Dec, 10:00 AM"]);
});
test("a name that only partly fits is a question, never a card", () => {
  const r = A.readRequest("skip the team lunch", week(), NOW);
  assert.equal(r.kind, "ask");
  assert.equal(r.text, "Did you mean this one?");
});
test("no more than four choices", () => {
  const s = week();
  for (let i = 0; i < 9; i++) s.activities.friday.push({ id: `r${i}`, title: `Review ${"abcdefghi"[i]}x`, startTime: "01:00 PM", endTime: "02:00 PM", planId: "" });
  assert.equal(A.readRequest("skip review", s, NOW).options.length, 4);
});

test("a card left open: the task went, or the day did", () => {
  const s = week();
  const skip = read("skip gym tomorrow", s);
  assert.match(A.actionProblem(skip, { ...s, activities: without(s, "gym") }, NOW), /has changed/);
  const add = read("buy milk", s);
  assert.match(A.actionProblem(add, s, new Date(2026, 11, 18, 9)), /passed/);
  const move = read("move deep work to saturday", s);
  assert.match(A.actionProblem(move, s, new Date(2026, 11, 20, 9)), /passed/);
  const gone = { ...s, activities: without(s, "gym") };
  assert.deepEqual(A.applyAction(skip, NOW)(gone).activities, gone.activities);
});

test("corrections to the card on screen", () => {
  const s = week();
  const fix = (text, change) => { const a = A.reviseAction(read(text, s), change, s, NOW); return a && shortAction(a); };
  assert.equal(fix("dentist tuesday at 3", "make it 4pm"), "add Dentist, 12-22 16:00");
  assert.equal(fix("dentist tuesday at 3", "wednesday instead"), "add Dentist, 12-23 15:00");
  assert.equal(fix("dentist tuesday at 3", "for 30 minutes"), "add Dentist, 12-22 15:00 30m");
  assert.equal(fix("move gym from friday to saturday", "no, sunday at 9"), "move gym 12-18>12-20 09:00");
  assert.equal(fix("dentist tuesday at 3", "buy milk tomorrow"), null);
  assert.equal(fix("skip gym tomorrow", "make it 4pm"), null);
});

test("a day read out", () => {
  const s = week();
  assert.equal(A.sayDays(s, ["2026-12-19"], NOW), "Here's Sat 19 Dec.");
  assert.match(A.sayDays(s, ["2026-12-19", "2026-12-20"], NOW), /^Sat 19 Dec: .*Long run.*\nSun 20 Dec: /);
  assert.equal(A.sayDays({ ...s, activities: Object.fromEntries(Object.keys(s.activities).map((d) => [d, []])) }, ["2026-12-18"], NOW), "Nothing is planned tomorrow.");
});

test("every card has a title, a line and a button", () => {
  const s = week();
  for (const text of ["dentist tuesday at 3", "move deep work to saturday", "mark deep work as done", "skip gym tomorrow", "log 20 pages", "pause marathon training", "resume the side project", "cancel dentist", "did yoga this morning"]) {
    const a = read(text, s);
    const c = A.describeAction(a, s, NOW);
    assert.ok(c.title && c.after && c.confirm, text);
    assert.ok(A.doneLine(a, NOW).endsWith("."), text);
    assert.doesNotMatch(JSON.stringify(c) + A.doneLine(a, NOW), /undefined|NaN|—/, text);
  }
});

test("which one: identical twins count as one, and look-alikes say what sets them apart", () => {
  const twins = does("pilates saturday at 11am", does("pilates saturday at 11am"));
  assert.equal(twins.activities.saturday.filter((t) => t.title === "Pilates").length, 2);
  assert.equal(A.readRequest("skip pilates", twins, NOW).kind, "action");
  const once = read("delete pilates", twins);
  assert.equal(A.applyAction(once, NOW)(twins).activities.saturday.filter((t) => t.title === "Pilates").length, 1);
  const alike = does("pilates every saturday at 11am", does("pilates saturday at 11am"));
  const r = A.readRequest("skip pilates", alike, NOW);
  assert.equal(r.kind, "ask");
  assert.equal(new Set(r.options.map((o) => o.label)).size, 2, r.options.map((o) => o.label).join(" | "));
});

test("today's line: one thing is one thing, and an any-time task has no clock time", async () => {
  const { todayFacts } = await import("../packages/core/lib/ai/assistantIntents.ts");
  const empty = { ...week(), activities: Object.fromEntries(Object.keys(week().activities).map((d) => [d, []])) };
  const s = does("buy milk", empty);
  assert.deepEqual(todayFacts(s, NOW).lines, ["1 thing planned today, 0 done", "Next: Buy milk, any time"]);
});

/** A plan kept as a plan whose tasks live in its routine, and one that became a routine outright. */
function withRoutines() {
  const s = week();
  s.plans.push(
    { id: "p-kept", title: "Strength block", emoji: "gym", startDate: "2026-11-01", endDate: "2027-04-01" },
    { id: "p-conv", title: "Healthy Diet", emoji: "food", startDate: "2026-11-01", convertedToRoutineId: "rt_p-conv" },
  );
  s.routines = [
    { id: "rt_p-kept", title: "Strength block", icon: "gym", sortOrder: 0 },
    { id: "rt_p-conv", title: "Healthy Diet", icon: "food", sortOrder: 1 },
  ];
  s.activities.friday.push(
    { id: "squat", title: "Squats", startTime: "12:00 PM", endTime: "12:30 PM", planId: "", routineId: "rt_p-kept", completionHistory: [] },
    { id: "salad", title: "Salad lunch", startTime: "01:00 PM", endTime: "01:30 PM", planId: "", routineId: "rt_p-conv", completionHistory: [] },
  );
  return s;
}

test("a kept plan's routine tasks pause with it", () => {
  const s = withRoutines();
  const r = A.readRequest("pause strength block", s, NOW);
  assert.equal(short(r), "pause p-kept");
  assert.match(A.describeAction(r.action, s, NOW).after, /\b1 task\b/);
  const friday = (x) => A.tasksOn(x, "2026-12-18").map((t) => t.id);
  assert.ok(friday(s).includes("squat"));
  const paused = A.applyAction(r.action, NOW)(s);
  assert.ok(!friday(paused).includes("squat"));
  assert.ok(friday(paused).includes("salad"));
});

test("a plan that became a routine is not offered as a plan", () => {
  const s = withRoutines();
  for (const text of ["pause healthy diet", "pause my plan", "delete healthy diet", "delete my healthy diet routine"]) {
    assert.ok(!short(A.readRequest(text, s, NOW)).includes("p-conv"), text);
  }
  assert.equal(short(A.readRequest("move salad lunch to saturday", s, NOW)), "move salad 12-18>12-19 13:00");
});
