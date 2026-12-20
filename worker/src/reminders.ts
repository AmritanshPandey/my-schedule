/**
 * Which reminders just came due for one user. The rules are the app's own:
 * packages/core's load and migration, then its reminder collector, run on the
 * user's clock. Only three things here are the worker's: the time zone, the
 * just-elapsed window, and the shape of what gets pushed.
 */

import { localISODate } from "@planr/core/lib/dateUtils";
import { isNewerModel, modelVersionOf } from "@planr/core/lib/modelVersion";
import { collectRemindersFor, DEFAULT_REMINDER_SETTINGS, type ReminderSettings } from "@planr/core/lib/reminders";
import { safeMigrate } from "@planr/core/lib/scheduleMigrate";
import { runInZone } from "./zonedDate.js";

export interface DueReminder {
  /** Stable key = the client's notification tag, so foreground + worker collapse. */
  tag: string;
  title: string;
  body: string;
  url: string;
}

/**
 * Reminders whose moment fell in the `windowMinutes` up to `now`.
 *
 * `stored` is the schedule as the cloud holds it, whichever app version wrote
 * it; it is migrated in memory and never changed. Data from a newer app, or
 * that can't be read, rings nothing: `onSkip` gets the reason, which never
 * quotes the data.
 */
export function computeDueReminders(
  stored: unknown,
  settings: Partial<ReminderSettings>,
  timeZone: string,
  now: Date,
  windowMinutes = 3,
  onSkip: (reason: string) => void = () => {},
): DueReminder[] {
  if (!settings.enabled) return [];
  if (isNewerModel(stored)) {
    onSkip(`schedule is model ${modelVersionOf(stored)}, newer than this worker reads; redeploy the worker`);
    return [];
  }
  return runInZone(timeZone, now, () => {
    const schedule = safeMigrate(stored);
    if (!schedule) {
      onSkip("schedule could not be read");
      return [];
    }
    return collectRemindersFor(schedule, { ...DEFAULT_REMINDER_SETTINGS, ...settings }, new Date(), windowMinutes * 60_000)
      .filter((r) => r.atMs <= now.getTime())
      .map(({ tag, title, body }) => ({ tag, title, body, url: "/" }));
  });
}

/** The user's own date, "YYYY-MM-DD". */
export function localDate(timeZone: string, now: Date): string {
  return runInZone(timeZone, now, () => localISODate(new Date()));
}
