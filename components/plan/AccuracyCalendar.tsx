"use client";

import { useMemo, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { IconChevronLeft, IconChevronRight, IconLayoutGrid, IconPlus } from "@tabler/icons-react";
import type { DayKey, Task } from "@/lib/useScheduleDB";
import { todayISO, localISODate } from "@/lib/dateUtils";
import { isPlanTask } from "@/lib/planTasks";
import { completedOnDate } from "@/lib/consistency/calculateDailyStats";
import { completionForDate, isTrackedTask } from "@/lib/taskCompletion";
import { isTaskScheduledOn } from "@/lib/taskOccurrence";
import { isOffTracking, type TrackingScope } from "@/lib/vacation";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { SectionTitle } from "@/components/ui/Typography";

// ── Constants ─────────────────────────────────────────────────────────────────

const JS_DOW_KEY: DayKey[] = [
  "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
];
const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// ── Types ─────────────────────────────────────────────────────────────────────

type DayStatus = "completed" | "missed" | "partial" | "upcoming" | "none";

interface CalDay {
  day: number;
  dateISO: string;
  status: DayStatus;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function buildCalendarDays(
  year: number,
  month: number,
  planId: string,
  activities: Record<DayKey, Task[]>,
  today: string,
  planStart?: string,
  planEnd?: string,
  /** Tracking start and time off (trackingScope(preferences)): those days stay blank. */
  trackingStart?: TrackingScope,
): CalDay[] {
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const result: CalDay[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const iso = localISODate(date);
    const dayKey = JS_DOW_KEY[date.getDay()];

    if ((planStart && iso < planStart) || (planEnd && iso > planEnd) || isOffTracking(trackingStart, iso)) {
      result.push({ day: d, dateISO: iso, status: "none" });
      continue;
    }

    const tasks = (activities[dayKey] ?? []).filter(
      (t) => isPlanTask(t, planId) && isTrackedTask(t) && isTaskScheduledOn(t, iso, true, trackingStart),
    );

    if (!tasks.length) {
      result.push({ day: d, dateISO: iso, status: "none" });
      continue;
    }

    if (iso > today) {
      result.push({ day: d, dateISO: iso, status: "upcoming" });
      continue;
    }

    const done = completedOnDate(tasks, iso, iso === today);
    const status: DayStatus =
      done === tasks.length
        ? "completed"
        // A day with any of it done isn't a miss.
        : done > 0 || tasks.some((t) => completionForDate(t, iso).partial)
        ? "partial"
        : "missed";
    result.push({ day: d, dateISO: iso, status });
  }

  return result;
}

function cellStyles(status: DayStatus): string {
  switch (status) {
    case "completed":
      return "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/[0.18] dark:text-emerald-300";
    case "missed":
      return "bg-red-100 text-red-700 dark:bg-red-500/[0.18] dark:text-red-300";
    case "partial":
      return "bg-amber-100 text-amber-800 dark:bg-amber-500/[0.18] dark:text-amber-300";
    case "upcoming":
      return "bg-neutral-100 text-neutral-500 dark:bg-white/[0.05] dark:text-neutral-400";
    case "none":
      return "text-neutral-400 dark:text-neutral-500";
  }
}

// ── Props ─────────────────────────────────────────────────────────────────────

interface AccuracyCalendarProps {
  planId: string;
  activities: Record<DayKey, Task[]>;
  planStartDate?: string;
  planEndDate?: string;
  /** Tracking start and time off (trackingScope(preferences)): those days stay blank. */
  trackingStart?: TrackingScope;
  onAddTask: () => void;
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function AccuracyCalendar({
  planId,
  activities,
  planStartDate,
  planEndDate,
  trackingStart,
  onAddTask,
}: AccuracyCalendarProps) {
  const today = useMemo(() => todayISO(), []);
  const now = new Date(today + "T00:00:00");

  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());

  const calDays = useMemo(
    () => buildCalendarDays(year, month, planId, activities, today, planStartDate, planEndDate, trackingStart),
    [year, month, planId, activities, today, planStartDate, planEndDate, trackingStart],
  );

  const stats = useMemo(() => {
    let completed = 0, missed = 0, partial = 0, upcoming = 0;
    for (const d of calDays) {
      if (d.status === "completed") completed++;
      else if (d.status === "missed") missed++;
      else if (d.status === "partial") partial++;
      else if (d.status === "upcoming") upcoming++;
    }
    const scheduled = completed + missed + partial;
    const accuracy = scheduled > 0 ? Math.round((completed / scheduled) * 100) : 0;
    return { completed, missed, partial, upcoming, accuracy };
  }, [calDays]);

  const scheduled = stats.completed + stats.missed + stats.partial;
  const firstDow = new Date(year, month, 1).getDay(); // 0 = Sunday

  const hasTasks = useMemo(
    () => Object.values(activities).some((tasks) => tasks.some((t) => isPlanTask(t, planId))),
    [activities, planId],
  );

  function prevMonth() {
    if (month === 0) { setYear((y) => y - 1); setMonth(11); }
    else setMonth((m) => m - 1);
  }
  function nextMonth() {
    if (month === 11) { setYear((y) => y + 1); setMonth(0); }
    else setMonth((m) => m + 1);
  }

  // ── Empty state ─────────────────────────────────────────────────────────────

  if (!hasTasks) {
    return (
      <div className="rounded-2xl border border-neutral-200 bg-white px-6 py-10 text-center dark:border-white/[0.08] dark:bg-neutral-900">
        <div className="w-10 h-10 rounded-xl bg-neutral-100 dark:bg-white/[0.06] flex items-center justify-center mx-auto mb-3">
          <IconLayoutGrid size={24} strokeWidth={1.8} className="text-neutral-500 dark:text-neutral-400" />
        </div>
        <p className="text-[14px] font-semibold text-neutral-900 dark:text-white mb-1">
          No linked tasks yet
        </p>
        <p className="text-[13px] text-neutral-500 dark:text-neutral-400 max-w-[200px] mx-auto leading-relaxed mb-4">
          Link activities to this plan to start tracking accuracy.
        </p>
        <Button variant="secondary" size="md" onClick={onAddTask} icon={<IconPlus size={16} strokeWidth={2.5} />}>
          Add activity
        </Button>
      </div>
    );
  }

  // ── Calendar ─────────────────────────────────────────────────────────────────

  return (
    <div>
      {/* Section header — eyebrow + title + month accuracy */}
      <div className="flex items-start justify-between mb-3">
        <div>
          <SectionTitle as="h3">Accuracy</SectionTitle>
          {/* Scoped to the visible month, unlike Task Consistency (whole plan
              to date) on the Milestones tab — different numbers, on purpose. */}
          <p className="mt-0.5 text-[13px] font-medium text-neutral-500 dark:text-neutral-400">
            {MONTHS[month]} · {scheduled === 0 ? (stats.upcoming > 0 ? "nothing due yet" : "nothing scheduled") : `${scheduled} scheduled day${scheduled === 1 ? "" : "s"}`}
          </p>
        </div>
        {scheduled > 0 && <m.p
          key={`acc-${year}-${month}`}
          className="text-[24px] font-extrabold leading-none tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400"
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.28, ease: "easeOut" }}
        >
          {stats.accuracy}%
        </m.p>}
      </div>

      {/* Card */}
      <div className="rounded-2xl border border-neutral-200 bg-white dark:border-white/[0.08] dark:bg-neutral-900">
        <div className="px-4 pb-4 pt-3">

          {/* Month navigation */}
          <div className="flex items-center justify-between mb-2">
            <IconButton label="Previous month" variant="ghost" size="lg" className="-ml-2" onClick={prevMonth}>
              <IconChevronLeft size={20} strokeWidth={2} />
            </IconButton>
            <p className="text-[16px] font-bold tracking-[-0.3px] text-neutral-900 dark:text-white">
              {MONTHS[month]} {year}
            </p>
            <IconButton label="Next month" variant="ghost" size="lg" className="-mr-2" onClick={nextMonth}>
              <IconChevronRight size={20} strokeWidth={2} />
            </IconButton>
          </div>

          {/* Day-of-week headers */}
          <div className="grid grid-cols-7 gap-1 mb-2">
            {DOW_LABELS.map((label) => (
              <div
                key={label}
                className="text-center text-[11px] font-medium text-neutral-500 dark:text-neutral-400 py-1"
              >
                {label}
              </div>
            ))}
          </div>

          {/* Day grid */}
          <AnimatePresence mode="wait">
            <m.div
              key={`grid-${year}-${month}`}
              className="grid grid-cols-7 gap-1.5"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
            >
              {/* Leading blank cells */}
              {Array.from({ length: firstDow }, (_, i) => (
                <div key={`blank-${i}`} className="aspect-square" />
              ))}
              {/* Day cells */}
              {calDays.map(({ day, dateISO, status }) => (
                <div
                  key={dateISO}
                  className={`aspect-square rounded-[10px] flex items-center justify-center text-[13px] font-semibold select-none ${cellStyles(status)} ${dateISO === today ? "ring-[1.5px] ring-inset ring-neutral-950 dark:ring-white" : ""}`}
                  aria-current={dateISO === today ? "date" : undefined}
                >
                  {day}
                </div>
              ))}
            </m.div>
          </AnimatePresence>

          {/* Counts, each carrying its cell colour, so the row is the legend too */}
          <div className="mt-4 grid grid-cols-4 gap-2 border-t border-neutral-100 pt-4 dark:border-white/[0.06]">
            {[
              { label: "Done", value: stats.completed, cls: "bg-emerald-500 dark:bg-emerald-400" },
              { label: "Partial", value: stats.partial, cls: "bg-amber-500 dark:bg-amber-400" },
              { label: "Missed", value: stats.missed, cls: "bg-red-500 dark:bg-red-400" },
              { label: "Upcoming", value: stats.upcoming, cls: "bg-neutral-300 dark:bg-white/25" },
            ].map(({ label, value, cls }) => (
              <div key={label} className="text-center">
                <p className={`text-[20px] font-extrabold leading-none tabular-nums ${value > 0 ? "text-neutral-950 dark:text-white" : "text-neutral-500 dark:text-neutral-400"}`}>
                  {value}
                </p>
                <p className="mt-1.5 flex items-center justify-center gap-1 text-[12px] font-medium text-neutral-600 dark:text-neutral-400">
                  <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${cls}`} />
                  {label}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
