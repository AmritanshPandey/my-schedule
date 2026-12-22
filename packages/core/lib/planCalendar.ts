/**
 * The plan page's month calendar: what each day came to, and the month's totals.
 * Pure — the web and iPhone calendars both draw this.
 */
import type { DayKey, Task } from "./scheduleTypes";
import { localISODate } from "./dateUtils";
import { isPlanTask } from "./planTasks";
import { completedOnDate } from "./consistency/calculateDailyStats";
import { completionForDate, isTrackedTask } from "./taskCompletion";
import { isTaskScheduledOn } from "./taskOccurrence";
import { isOffTracking, type TrackingScope } from "./vacation";

const JS_DOW_KEY: DayKey[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

export type PlanCalendarStatus = "completed" | "missed" | "partial" | "upcoming" | "none";

export interface PlanCalendarDay {
  day: number;
  dateISO: string;
  status: PlanCalendarStatus;
}

export interface PlanMonth {
  days: PlanCalendarDay[];
  completed: number;
  missed: number;
  partial: number;
  upcoming: number;
  /** Days that asked for something and are settled: what `accuracy` is out of. */
  scheduled: number;
  /** 0–100: of the scheduled days, how many were done in full. */
  accuracy: number;
}

export function planMonth({ year, month, planId, activities, today, planStart, planEnd, trackingStart }: {
  year: number;
  /** 0–11, as Date has it. */
  month: number;
  planId: string;
  activities: Record<DayKey, Task[]>;
  today: string;
  planStart?: string;
  planEnd?: string;
  /** Tracking start and time off (trackingScope(preferences)): those days stay blank. */
  trackingStart?: TrackingScope;
}): PlanMonth {
  // Today is open until everything on it is done or marked missed: until then it
  // is no miss, and it doesn't count toward accuracy.
  let todayOpen = false;

  const statusOf = (iso: string, dayKey: DayKey): PlanCalendarStatus => {
    if ((planStart && iso < planStart) || (planEnd && iso > planEnd) || isOffTracking(trackingStart, iso)) return "none";
    const tasks = (activities[dayKey] ?? []).filter(
      (t) => isPlanTask(t, planId) && isTrackedTask(t) && isTaskScheduledOn(t, iso, true, trackingStart),
    );
    if (!tasks.length) return "none";
    if (iso > today) return "upcoming";

    const done = completedOnDate(tasks, iso, iso === today);
    if (done === tasks.length) return "completed";
    todayOpen ||= iso === today && tasks.some((t) => !t.completed && !t.missed && !completionForDate(t, iso).missed);
    // A day with any of it done isn't a miss.
    if (done > 0 || tasks.some((t) => completionForDate(t, iso).partial)) return "partial";
    return iso === today && todayOpen ? "upcoming" : "missed";
  };

  const days: PlanCalendarDay[] = [];
  const count = { completed: 0, missed: 0, partial: 0, upcoming: 0, none: 0 };
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month, day);
    const dateISO = localISODate(date);
    const status = statusOf(dateISO, JS_DOW_KEY[date.getDay()]);
    count[status]++;
    days.push({ day, dateISO, status });
  }

  const { completed, missed, partial, upcoming } = count;
  const todayStatus = days.find((d) => d.dateISO === today)?.status;
  const scheduled = completed + missed + partial - (todayOpen && todayStatus === "partial" ? 1 : 0);
  return { days, completed, missed, partial, upcoming, scheduled, accuracy: scheduled > 0 ? Math.round((completed / scheduled) * 100) : 0 };
}
