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

const { parseTaskTiming, formatTimingChip } = await import("@/packages/core/lib/taskTiming.ts");

const ctx = { dayStartTime: "06:00 AM" };
const time = (p) => p && [p.startTime, p.endTime];
const MWF = ["monday", "wednesday", "friday"];
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday"];
const ALL = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

test("a trailing time range sets the time and leaves the title", () => {
  const p = parseTaskTiming("Gym 6-7am", ctx);
  assert.equal(p.title, "Gym");
  assert.deepEqual(time(p), ["06:00 AM", "07:00 AM"]);
  assert.equal(p.matched, "6-7am");
});

test("ranges in every common form", () => {
  assert.deepEqual(time(parseTaskTiming("Gym 6-7", ctx)), ["06:00 AM", "07:00 AM"]);
  assert.deepEqual(time(parseTaskTiming("Read 9-5", ctx)), ["09:00 AM", "05:00 PM"]);
  assert.deepEqual(time(parseTaskTiming("Swim 18:00-19:00", ctx)), ["06:00 PM", "07:00 PM"]);
  assert.deepEqual(time(parseTaskTiming("Run 6pm-7:30pm", ctx)), ["06:00 PM", "07:30 PM"]);
  assert.deepEqual(time(parseTaskTiming("Focus 9:30-10:15", ctx)), ["09:30 AM", "10:15 AM"]);
});

test("a bare range is read inside the user's waking day", () => {
  assert.deepEqual(time(parseTaskTiming("Gym 6-7", { dayStartTime: "08:00 AM" })), ["06:00 PM", "07:00 PM"]);
  // No preference: the day runs 6am–11pm.
  assert.deepEqual(time(parseTaskTiming("Gym 6-7")), ["06:00 AM", "07:00 AM"]);
});

test("a time past midnight ends after it starts", () => {
  assert.deepEqual(time(parseTaskTiming("Late 22-1", ctx)), ["10:00 PM", "01:00 AM"]);
  assert.deepEqual(time(parseTaskTiming("Party 11pm-1am", ctx)), ["11:00 PM", "01:00 AM"]);
});

test("a start and a length", () => {
  assert.deepEqual(time(parseTaskTiming("Gym 6am 45m", ctx)), ["06:00 AM", "06:45 AM"]);
  assert.deepEqual(time(parseTaskTiming("Yoga 7pm for 1h", ctx)), ["07:00 PM", "08:00 PM"]);
  assert.deepEqual(time(parseTaskTiming("Walk 7pm 90min", ctx)), ["07:00 PM", "08:30 PM"]);
  assert.equal(parseTaskTiming("Yoga 7pm for 1h", ctx).title, "Yoga");
});

test("trailing day words set the days", () => {
  assert.deepEqual(parseTaskTiming("Gym MWF", ctx).days, MWF);
  assert.deepEqual(parseTaskTiming("Gym TTh", ctx).days, ["tuesday", "thursday"]);
  assert.deepEqual(parseTaskTiming("Gym Mon Wed", ctx).days, ["monday", "wednesday"]);
  assert.deepEqual(parseTaskTiming("Gym mon/wed", ctx).days, ["monday", "wednesday"]);
  assert.deepEqual(parseTaskTiming("Standup weekdays", ctx).days, WEEKDAYS);
  assert.deepEqual(parseTaskTiming("Reading weekends", ctx).days, ["saturday", "sunday"]);
  assert.deepEqual(parseTaskTiming("Journal daily", ctx).days, ALL);
  assert.deepEqual(parseTaskTiming("Stretch every day", ctx).days, ALL);
  assert.equal(parseTaskTiming("Gym MWF", ctx).startTime, undefined);
});

test("time and days together, in either order", () => {
  for (const s of ["Gym 6-7 MWF", "Gym MWF 6-7"]) {
    const p = parseTaskTiming(s, ctx);
    assert.equal(p.title, "Gym", s);
    assert.deepEqual(time(p), ["06:00 AM", "07:00 AM"], s);
    assert.deepEqual(p.days, MWF, s);
  }
});

test("words in the middle of a title are never read", () => {
  for (const s of ["Daily standup", "Weekend reading", "Read chapters 6-7 tonight", "Run 5k", "Gym M", "Gym F", "", "Daily"])
    assert.equal(parseTaskTiming(s, ctx), null, s);
});

test("titles ending in numbers that aren't times stay untouched", () => {
  for (const s of ["Week 1-2", "Sets 3-5", "Chapter 12", "Pages 10-20"]) assert.equal(parseTaskTiming(s, ctx), null, s);
});

test("the chip says what was understood", () => {
  assert.equal(formatTimingChip(parseTaskTiming("Gym 6-7 MWF", ctx)), "6:00–7:00 AM · Mo We Fr");
  assert.equal(formatTimingChip(parseTaskTiming("Gym MWF", ctx)), "Mo We Fr");
  assert.equal(formatTimingChip(parseTaskTiming("Gym 6-7", ctx)), "6:00–7:00 AM");
  assert.equal(formatTimingChip(parseTaskTiming("Late 22-1", ctx)), "10:00 PM–1:00 AM");
  assert.equal(formatTimingChip(parseTaskTiming("Journal daily", ctx)), "Every day");
});

test("more counting words and acronyms stay in the title", () => {
  for (const s of ["Read Psalm 5-7", "Read ch. 3-4", "Study for SAT", "Read The Sun", "Prep for the SAT"]) assert.equal(parseTaskTiming(s, ctx), null, s);
});

test("a trailing 'at', 'from' or '@' goes with the time", () => {
  assert.equal(parseTaskTiming("Meet at 7-8pm", ctx).title, "Meet");
  assert.equal(parseTaskTiming("Gym from 6-7", ctx).title, "Gym");
  assert.equal(parseTaskTiming("Call @ 6pm 30m", ctx).title, "Call");
});

test("a run of day letters out of week order is a word, not days", () => {
  // "WTF" would be Wed, Tue, Fri: nobody writes days backwards.
  assert.equal(parseTaskTiming("Team WTF", ctx), null);
  assert.equal(parseTaskTiming("Ship the WTF list 6-7pm", ctx)?.days, undefined);
  // Week-order runs still read as days.
  assert.deepEqual(parseTaskTiming("Gym MWF", ctx).days, MWF);
  assert.deepEqual(parseTaskTiming("Gym MTuWThF", ctx).days, ["monday", "tuesday", "wednesday", "thursday", "friday"]);
  assert.deepEqual(parseTaskTiming("Gym TTh", ctx).days, ["tuesday", "thursday"]);
});

test("a lone clock time is half an hour from then, before or after the days", () => {
  for (const s of ["Gym Mon Wed Fri 7am", "Gym 7am Mon Wed Fri", "Gym 7am mwf"]) {
    const p = parseTaskTiming(s, ctx);
    assert.deepEqual([p.title, ...time(p), p.days], ["Gym", "07:00 AM", "07:30 AM", MWF], s);
  }
  assert.deepEqual(time(parseTaskTiming("Dinner at 7:30pm", ctx)), ["07:30 PM", "08:00 PM"]);
  assert.equal(parseTaskTiming("Dinner at 7:30pm", ctx).title, "Dinner");
  assert.deepEqual(time(parseTaskTiming("Swim 18:00", ctx)), ["06:00 PM", "06:30 PM"]);
  // No am or pm, nothing to go on: verses, scores and counts stay in the title.
  for (const s of ["Read John 3:16", "Read John 14:27", "Read chapter 7", "Beat 4:30"]) assert.equal(parseTaskTiming(s, ctx), null, s);
});

test("a chapter and verse is not a time, a person with the same name is", () => {
  for (const s of ["John 14:15", "Read John 14:15", "Study 1 Corinthians 13:10", "Memorise Psalm 23:5", "Bible: Luke 15:20", "Read Matthew 18:20 tomorrow"]) {
    assert.equal(parseTaskTiming(s, { ...ctx, todayISO: "2026-11-30" })?.startTime, undefined, s);
  }
  for (const s of ["Call John 14:30", "Lunch with Mark 13:15", "Standup 14:15", "Read 21:30", "John 14:00"]) {
    assert.ok(parseTaskTiming(s, ctx)?.startTime, s);
  }
});

test("today and tomorrow are a date, when the caller knows what day it is", () => {
  const on = { ...ctx, todayISO: "2026-11-30" };
  const p = parseTaskTiming("Call home tomorrow 5pm", on);
  assert.deepEqual([p.title, p.dateISO, ...time(p), p.days], ["Call home", "2026-12-01", "05:00 PM", "05:30 PM", undefined]);
  assert.equal(formatTimingChip(p), "Tomorrow · 5:00–5:30 PM");
  assert.deepEqual([parseTaskTiming("Call home 5pm today", on).dateISO, parseTaskTiming("Call home Tomorrow", on).title], ["2026-11-30", "Call home"]);
  // A weekday repeats, so it can't also be one date.
  assert.equal(parseTaskTiming("Plan tomorrow Fri", on).title, "Plan tomorrow");
  for (const s of ["Plan for tomorrow", "Read The Day After tomorrow's news", "Tomorrow"]) assert.equal(parseTaskTiming(s, on), null, s);
  assert.equal(parseTaskTiming("Call home tomorrow", ctx), null);
});

test("days and a time the way people say them", () => {
  const gym = (s) => {
    const p = parseTaskTiming(s, ctx);
    return p && [p.title, ...time(p), p.days];
  };
  for (const s of [
    "gym Monday, Wednesday, Friday at 7",
    "gym Monday, Wednesday, Friday 7",
    "gym Monday, Wednesday, Friday at 7am",
    "gym Monday, Wednesday, Friday 7 am",
    "gym Monday, Wednesday, Friday 7:00",
    "gym Monday, Wednesday and Friday at 7am",
    "gym every Monday, Wednesday and Friday at 7",
    "gym on Mondays, Wednesdays & Fridays at 7am",
    "gym Monday, Wednesday, Friday at 7 in the morning",
    "gym Monday, Wednesday and Friday at seven in the morning",
    "gym at 7 every Monday, Wednesday, Friday",
    "gym at 7am, Monday, Wednesday, Friday",
    "gym MWF at 7",
  ])
    assert.deepEqual(gym(s), ["gym", "07:00 AM", "07:30 AM", MWF], s);
  assert.deepEqual(parseTaskTiming("Stretch every day at 7am", ctx).days, ALL);
  assert.deepEqual(gym("Run Sat and Sun"), ["Run", undefined, undefined, ["saturday", "sunday"]]);
});

test("a bare hour after 'at' or a day is the likelier half of the day", () => {
  const start = (s, c = ctx) => parseTaskTiming(s, c)?.startTime;
  assert.equal(start("Gym at 7"), "07:00 AM");
  assert.equal(start("Call home at 3"), "03:00 PM");
  assert.equal(start("Lunch at 12"), "12:00 PM");
  assert.equal(start("Dinner at 7"), "07:00 PM");
  assert.equal(start("Read at 9 in the evening"), "09:00 PM");
  assert.equal(start("Read at 10 at night"), "10:00 PM");
  // Outside the user's waking day, the other half is likelier.
  assert.equal(start("Gym at 7", { dayStartTime: "09:00 AM" }), "07:00 PM");
  const p = parseTaskTiming("Dentist tomorrow at 3", { ...ctx, todayISO: "2026-11-30" });
  assert.deepEqual([p.title, p.dateISO, p.startTime], ["Dentist", "2026-12-01", "03:00 PM"]);
});

test("numbers and joining words that aren't about when stay in the title", () => {
  for (const s of ["Read chapter 7", "Beat 4:30", "Read John 3:16", "Study for SAT 7", "Review SAT 7", "Salt and pepper", "Read in the morning", "Buy 7", "Look at houses", "Rock and Sun", "Call at"])
    assert.equal(parseTaskTiming(s, ctx)?.startTime, undefined, s);
  // Every other week isn't every week, and this can't say so.
  assert.equal(parseTaskTiming("Gym every other Monday at 7am", ctx), null);
});
