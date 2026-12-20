import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".")) return nextResolve(`${new URL(specifier, context.parentURL).href}.ts`, context);
      throw error;
    }
  },
});
const { readWhen } = await import("../packages/core/lib/ai/whenText.ts");

// Sunday 20 December 2026, 10:00.
const NOW = new Date(2026, 11, 20, 10, 0);
const at = (h, m = 0) => h * 60 + m;
const read = (text, toward) => {
  const { rest, dates, ...w } = readWhen(text, NOW, toward);
  return { rest, ...Object.fromEntries(Object.entries(w).filter(([, v]) => v !== undefined)) };
};

const CASES = [
  ["dentist tuesday at 3", { rest: "dentist", dateISO: "2026-12-22", start: at(15) }],
  ["dentist tomorrow 3pm", { rest: "dentist", dateISO: "2026-12-21", start: at(15) }],
  ["gym at 7", { rest: "gym", start: at(7) }],
  ["lunch at 12", { rest: "lunch", start: at(12) }],
  ["dinner with friends friday at 8", { rest: "dinner with friends", dateISO: "2026-12-25", start: at(20), part: "evening" }],
  ["call home tonight at 9", { rest: "call home", dateISO: "2026-12-20", start: at(21), part: "evening" }],
  ["run tomorrow morning at 6", { rest: "run", dateISO: "2026-12-21", start: at(6), part: "morning" }],
  ["standup at 09:30", { rest: "standup", start: at(9, 30) }],
  ["deep work 2-4pm tomorrow", { rest: "deep work", dateISO: "2026-12-21", start: at(14), end: at(16), minutes: 120 }],
  ["deep work 11-1pm", { rest: "deep work", start: at(11), end: at(13), minutes: 120 }],
  ["study from 9 to 11", { rest: "study", start: at(9), end: at(11), minutes: 120 }],
  ["study from 11 to 1", { rest: "study", start: at(11), end: at(13), minutes: 120 }],
  ["yoga for 30 min at 7am", { rest: "yoga", start: at(7), minutes: 30 }],
  ["yoga for half an hour", { rest: "yoga", minutes: 30 }],
  ["yoga for an hour and a half", { rest: "yoga", minutes: 90 }],
  ["30 minutes of reading tomorrow", { rest: "reading", dateISO: "2026-12-21", minutes: 30 }],
  ["gym mon wed fri at 7am", { rest: "gym", days: ["monday", "wednesday", "friday"], every: true, unit: "week", interval: 1, start: at(7) }],
  ["gym on monday, wednesday and friday", { rest: "gym", days: ["monday", "wednesday", "friday"], every: true, unit: "week", interval: 1 }],
  ["gym mon-fri 6am", { rest: "gym", days: ["monday", "tuesday", "wednesday", "thursday", "friday"], every: true, unit: "week", interval: 1, start: at(6) }],
  ["team call every tuesday at 10", { rest: "team call", days: ["tuesday"], every: true, unit: "week", interval: 1, start: at(10) }],
  ["laundry on sundays", { rest: "laundry", days: ["sunday"], every: true, unit: "week", interval: 1 }],
  ["therapy every other thursday at 5", { rest: "therapy", days: ["thursday"], every: true, unit: "week", interval: 2, start: at(17) }],
  ["journal every day at 9pm", { rest: "journal", every: true, unit: "day", interval: 1, start: at(21) }],
  ["water plants every 3 days", { rest: "water plants", every: true, unit: "day", interval: 3 }],
  ["stretch every weekday", { rest: "stretch", days: ["monday", "tuesday", "wednesday", "thursday", "friday"], every: true, unit: "week", interval: 1 }],
  ["pay rent on the 1st of every month", { rest: "pay rent", every: true, unit: "month", interval: 1, dayOfMonth: 1 }],
  ["pay rent on the 1st", { rest: "pay rent", dateISO: "2027-01-01" }],
  ["flight 4 january at 6am", { rest: "flight", dateISO: "2027-01-04", start: at(6) }],
  ["flight on jan 4", { rest: "flight", dateISO: "2027-01-04" }],
  ["party on saturday 26 dec", { rest: "party", dateISO: "2026-12-26" }],
  ["exam next tuesday", { rest: "exam", dateISO: "2026-12-22" }],
  ["exam the day after tomorrow", { rest: "exam", dateISO: "2026-12-22" }],
  ["check oven in 20 minutes", { rest: "check oven", dateISO: "2026-12-20", start: at(10, 20) }],
  ["clean garage this weekend", { rest: "clean garage", dateISO: "2026-12-20" }],
  ["push deep work back an hour", { rest: "push deep work", shift: 60 }],
  ["move gym 30 minutes earlier", { rest: "move gym", shift: -30 }],
  ["move gym from friday to saturday", { rest: "move gym from to", dateISO: "2026-12-26" }],
  // Not times or days
  ["read pages 10-20", { rest: "read pages 10-20" }],
  ["read pages 10-20 tomorrow", { rest: "read pages 10-20", dateISO: "2026-12-21" }],
  ["run 5k", { rest: "run 5k" }],
  ["i sat down", { rest: "i sat down" }],
  ["may the force", { rest: "may the force" }],
  ["read 12 books", { rest: "read 12 books" }],
  ["run a 10k by march", { rest: "run a 10k by march", deadline: true }],
  ["run a 5k in 8 weeks", { rest: "run a 5k in 8 weeks", deadline: true }],
];
for (const [text, want] of CASES) test(`when: ${text}`, () => assert.deepEqual(read(text), want));

test("past: the last one, and yesterday", () => {
  assert.equal(read("did gym on friday", "past").dateISO, "2026-12-18");
  assert.equal(read("did gym yesterday", "past").dateISO, "2026-12-19");
  assert.equal(read("ran last night", "past").dateISO, "2026-12-19");
  assert.equal(read("ran 3 days ago", "past").dateISO, "2026-12-17");
});

test("impossible dates and times are left in the text", () => {
  assert.equal(read("party 31 february").dateISO, undefined);
  assert.equal(read("call at 27:80").start, undefined);
  assert.equal(read("meet at 13pm").start, undefined);
});
