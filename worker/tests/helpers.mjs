/**
 * Shared test setup: module resolution for worker/src and @planr/core, and the
 * app's own answer to compare the worker with.
 *
 * Import this before anything from ../src.
 */
import { registerHooks } from "node:module";
import { mock } from "node:test";

// worker/src writes relative imports with ".js" (the TS + ESM convention) and
// core writes them with no extension; both mean the sibling ".ts" file, which
// Node's own resolver doesn't know.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      for (const candidate of [specifier.replace(/\.js$/, "") + ".ts", specifier]) {
        try {
          return nextResolve(candidate, context);
        } catch {
          // try the next spelling
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { collectRemindersFor, DEFAULT_REMINDER_SETTINGS } = await import("@planr/core/lib/reminders");
const { safeMigrate } = await import("@planr/core/lib/scheduleMigrate");

/** Run `fn` as a device in `tz` whose clock reads `now`, with the engine's own Date. */
export function onDevice(tz, now, fn) {
  const before = process.env.TZ;
  process.env.TZ = tz;
  mock.timers.enable({ apis: ["Date"], now: now.getTime() });
  try {
    return fn();
  } finally {
    mock.timers.reset();
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

/** What the app itself rings for this data in the `windowMinutes` up to `now`. */
export function appReminders(raw, settings, tz, now, windowMinutes = 3) {
  return onDevice(tz, now, () => {
    const schedule = safeMigrate(structuredClone(raw));
    return collectRemindersFor(schedule, { ...DEFAULT_REMINDER_SETTINGS, ...settings }, new Date(), windowMinutes * 60_000)
      .filter((r) => r.atMs <= Date.now())
      .map(({ tag, title, body }) => ({ tag, title, body }));
  });
}

export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/** A stored schedule in the current model. `activities` lists only the days that matter. */
export function rawSchedule({ activities = {}, ...rest } = {}) {
  return {
    modelVersion: 3,
    goals: [], plans: [], progressTrackers: [], metricEntries: [], milestones: [], routines: [],
    rituals: [], ritualCompletions: [], notes: [], categories: [], preferences: {},
    ...rest,
    activities: Object.fromEntries(DAYS.map((d) => [d, activities[d] ?? []])),
  };
}

export const task = (id, startTime, over = {}) => ({ id, title: id, startTime, endTime: startTime, planId: "", ...over });

/** The same task in every weekday, as a daily one is stored. */
export const everyDay = (...tasks) => Object.fromEntries(DAYS.map((d) => [d, structuredClone(tasks)]));

export const plan = (id, over = {}) => ({
  id, title: id, category: "fitness", emoji: "dumbbell", color: "rose",
  items: [], metaFields: [], summary: [], goals: [], endDate: "2027-12-31", ...over,
});
