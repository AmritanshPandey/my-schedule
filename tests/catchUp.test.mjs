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



const { selectCatchUp, moveMissedToToday, catchUpLabel, catchUpDoneLine } = await import("@/packages/core/lib/catchUp.ts");
const { selectNeedsAttention } = await import("@/packages/core/lib/needsAttention.ts");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
// Wednesday, with Monday and Tuesday behind it.
const MON = "2026-11-23", TUE = "2026-11-24", WED = "2026-11-25";
const NINE = new Date(`${WED}T09:00:00`);
const miss = (id, iso) => ({ id: `m-${id}-${iso}`, taskId: id, completedAt: `${iso}T20:00:00`, completionType: "missed" });
const task = (id, title, startTime, endTime, missedOn, o = {}) => ({
  id, title, startTime, endTime, planId: "", completionHistory: missedOn.map((iso) => miss(id, iso)), ...o,
});
const once = (iso) => ({ recurrence: { type: "once", dateISO: iso } });
const schedule = (activities, preferences = {}) => ({
  goals: [], plans: [], categories: [], routines: [], activities: { ...Object.fromEntries(DAYS.map((d) => [d, []])), ...activities },
  progressTrackers: [], metricEntries: [], milestones: [], rituals: [], ritualCompletions: [], notes: [], preferences,
});
const missedIn = (s) => selectNeedsAttention(s, WED, "wednesday").missedTasks;
const move = (s, now = NINE) => moveMissedToToday(s, missedIn(s), WED, now);
const today = (s) => s.activities.wednesday;

test("moves every missed task to today and clears the rows, keeping the misses in history", () => {
  const s = schedule({
    monday: [task("a", "Pay rent", "2:00 PM", "3:00 PM", [MON], once(MON))],
    tuesday: [task("b", "Call the bank", "4:00 PM", "4:30 PM", [TUE], once(TUE))],
  });
  const next = move(s);
  assert.deepEqual(today(next).map((t) => t.title).sort(), ["Call the bank", "Pay rent"]);
  assert.ok(today(next).every((t) => t.recurrence.dateISO === WED && !t.completed && t.completionHistory.length === 0));
  assert.equal(missedIn(next).length, 0);
  assert.equal(next.activities.monday[0].completionHistory[0].completionType, "missed");
});

test("keeps the usual time while it is still ahead and free", () => {
  const next = move(schedule({ monday: [task("a", "Pay rent", "2:00 PM", "3:00 PM", [MON], once(MON))] }));
  assert.equal(today(next)[0].startTime, "02:00 PM");
  assert.equal(today(next)[0].endTime, "03:00 PM");
  assert.equal(today(next)[0].allDay, undefined);
});

test("a time that has gone by becomes any time", () => {
  const [copy] = today(move(schedule({ monday: [task("a", "Pay rent", "8:00 AM", "8:30 AM", [MON], once(MON))] })));
  assert.equal(copy.allDay, true);
  assert.equal(copy.slots.length, 1);
});

test("a time that is taken becomes any time, also when another moved task took it", () => {
  const busy = { id: "w", title: "Standup", startTime: "2:00 PM", endTime: "3:00 PM", planId: "" };
  assert.equal(today(move(schedule({ monday: [task("a", "Pay rent", "2:30 PM", "3:30 PM", [MON], once(MON))], wednesday: [busy] }))).find((t) => t.title === "Pay rent").allDay, true);

  const both = today(move(schedule({
    monday: [task("a", "Pay rent", "2:00 PM", "3:00 PM", [MON], once(MON))],
    tuesday: [task("b", "Call the bank", "2:00 PM", "3:00 PM", [TUE], once(TUE))],
  })));
  // The more recent miss is moved first.
  assert.deepEqual(both.map((t) => [t.title, t.allDay ?? false]), [["Call the bank", false], ["Pay rent", true]]);
});

test("a repeating task missed twice comes back once", () => {
  const run = task("r", "Easy run", "5:00 PM", "5:45 PM", [MON, TUE]);
  const s = schedule({ monday: [run], tuesday: [run] });
  assert.equal(missedIn(s).length, 2);
  assert.equal(selectCatchUp(s, missedIn(s), WED).count, 1);
  const next = move(s);
  assert.equal(today(next).length, 1);
  assert.equal(missedIn(next).length, 0);
});

test("a task already on today is not added again, and its miss is cleared with the rest", () => {
  const run = task("r", "Easy run", "5:00 PM", "5:45 PM", [TUE]);
  const s = schedule({ monday: [task("a", "Pay rent", "2:00 PM", "3:00 PM", [MON], once(MON))], tuesday: [run], wednesday: [run] });
  assert.deepEqual(selectCatchUp(s, missedIn(s), WED), { count: 1, alreadyThere: 1 });
  const next = move(s);
  assert.deepEqual(today(next).map((t) => t.title), ["Easy run", "Pay rent"]);
  assert.equal(missedIn(next).length, 0);
});

test("is offered from two missed rows, when something can move and today is not a day off", () => {
  const rent = task("a", "Pay rent", "2:00 PM", "3:00 PM", [MON], once(MON));
  const bank = task("b", "Call the bank", "4:00 PM", "4:30 PM", [TUE], once(TUE));
  const offer = (s) => selectCatchUp(s, missedIn(s), WED);
  assert.equal(offer(schedule({ monday: [rent] })), null);
  assert.equal(offer(schedule({ monday: [rent], tuesday: [bank] })).count, 2);
  const run = task("r", "Easy run", "5:00 PM", "5:45 PM", [MON, TUE]);
  assert.equal(offer(schedule({ monday: [run], tuesday: [run], wednesday: [run] })), null);
  assert.equal(offer(schedule({ monday: [rent], tuesday: [bank] }, { vacations: [{ id: "v", startISO: WED, endISO: WED }] })), null);
});

test("says how many, and what was already there", () => {
  assert.equal(catchUpLabel({ count: 3, alreadyThere: 0 }), "Move 3 missed to today");
  assert.equal(catchUpDoneLine({ count: 1, alreadyThere: 0 }), "1 moved to today");
  assert.equal(catchUpDoneLine({ count: 3, alreadyThere: 1 }), "3 moved, 1 already there");
});
