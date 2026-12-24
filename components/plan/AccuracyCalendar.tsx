"use client";

import { useMemo, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { IconChevronLeft, IconChevronRight, IconLayoutGrid, IconPlus } from "@tabler/icons-react";
import type { DayKey, Task } from "@/lib/useScheduleDB";
import { todayISO } from "@/lib/dateUtils";
import { isPlanTask } from "@/lib/planTasks";
import { planMonth, type PlanCalendarStatus } from "@/lib/planCalendar";
import type { TrackingScope } from "@/lib/vacation";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { SectionTitle } from "@/components/ui/Typography";

// ── Constants ─────────────────────────────────────────────────────────────────

const DOW_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// ── Helpers ───────────────────────────────────────────────────────────────────

/** A done day is filled; a slipped one stays quiet and carries a dot, so colour never says it alone. */
const CELL: Record<PlanCalendarStatus, { box: string; dot?: string; says: string }> = {
  completed: { box: "bg-emerald-200/80 text-emerald-950 dark:bg-emerald-500/25 dark:text-emerald-200", says: "done" },
  partial: { box: "bg-emerald-50 text-neutral-700 dark:bg-emerald-500/10 dark:text-neutral-300", dot: "bg-amber-600 dark:bg-amber-400", says: "partly done" },
  missed: { box: "bg-neutral-100 text-neutral-600 dark:bg-white/[0.05] dark:text-neutral-400", dot: "bg-rose-600 dark:bg-rose-400", says: "missed" },
  upcoming: { box: "text-neutral-600 ring-1 ring-inset ring-neutral-200 dark:text-neutral-400 dark:ring-white/[0.1]", says: "upcoming" },
  none: { box: "text-neutral-400 dark:text-neutral-500", says: "nothing scheduled" },
};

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

  const stats = useMemo(
    () => planMonth({ year, month, planId, activities, today, planStart: planStartDate, planEnd: planEndDate, trackingStart }),
    [year, month, planId, activities, today, planStartDate, planEndDate, trackingStart],
  );
  const { days: calDays, scheduled } = stats;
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
        <p className="text-[14px] text-neutral-500 dark:text-neutral-400 max-w-[200px] mx-auto leading-relaxed mb-4">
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
          <p className="mt-0.5 text-[14px] font-medium text-neutral-500 dark:text-neutral-400">
            {MONTHS[month]} · {scheduled === 0 ? (stats.upcoming > 0 ? "nothing due yet" : "nothing scheduled") : `${scheduled} scheduled day${scheduled === 1 ? "" : "s"}`}
          </p>
        </div>
        {scheduled > 0 && <m.p
          key={`acc-${year}-${month}`}
          className="readout text-[24px] font-semibold leading-none text-neutral-950 dark:text-white"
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
                className="text-center text-[12px] font-medium text-neutral-500 dark:text-neutral-400 py-1"
              >
                {label}
              </div>
            ))}
          </div>

          {/* Day grid */}
          <AnimatePresence mode="wait" initial={false}>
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
                  className={`readout relative aspect-square rounded-[10px] flex items-center justify-center text-[14px] font-medium select-none ${CELL[status].box} ${dateISO === today ? "!ring-[1.5px] ring-inset !ring-neutral-950 dark:!ring-white" : ""}`}
                  aria-current={dateISO === today ? "date" : undefined}
                  title={`${MONTHS[month]} ${day}: ${CELL[status].says}`}
                >
                  {day}
                  <span className="sr-only">, {CELL[status].says}</span>
                  {CELL[status].dot && <span aria-hidden="true" className={`absolute bottom-[12%] h-1 w-1 rounded-full ${CELL[status].dot}`} />}
                </div>
              ))}
            </m.div>
          </AnimatePresence>

          {/* Counts, each beside its own cell, so the row is the legend too */}
          <div className="mt-4 grid grid-cols-4 gap-2 border-t border-neutral-100 pt-4 dark:border-white/[0.06]">
            {[
              { label: "Done", value: stats.completed, status: "completed" as const },
              { label: "Partial", value: stats.partial, status: "partial" as const },
              { label: "Missed", value: stats.missed, status: "missed" as const },
              { label: "Upcoming", value: stats.upcoming, status: "upcoming" as const },
            ].map(({ label, value, status }) => (
              <div key={label} className="text-center">
                <p className={`readout text-[20px] font-semibold leading-none ${value > 0 ? "text-neutral-950 dark:text-white" : "text-neutral-500 dark:text-neutral-400"}`}>
                  {value}
                </p>
                <p className="mt-1.5 flex items-center justify-center gap-1 text-[12px] font-medium text-neutral-600 dark:text-neutral-400">
                  <span aria-hidden="true" className={`flex h-3 w-3 shrink-0 items-center justify-center rounded-[4px] ${CELL[status].box}`}>
                    {CELL[status].dot && <span className={`h-1 w-1 rounded-full ${CELL[status].dot}`} />}
                  </span>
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
