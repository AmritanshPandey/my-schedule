"use client";

import type { ReactNode } from "react";
import { IconTrendingDown, IconTrendingUp } from "@tabler/icons-react";
import { weekComparison } from "@/lib/executionAnalytics";
import { WEEK_VERDICT_LABEL, type WeekStatus } from "@/lib/overview";
import { CARD, SOFT_PANEL } from "@/components/ui/surfaces";
import AnimatedNumber from "@/components/ui/AnimatedNumber";
import { VERDICT_PILL } from "./tone";
import WeekDayBars from "./WeekDayBars";

/**
 * "Weekly progress": how much of what's been due this week got done, how that
 * compares with the same days last week, and the week's tasks and routines as counts. The
 * desktop review adds the Mon–Sun columns and a slot (`children`) for the
 * capacity check; `compact` (phone) keeps the numbers only.
 */
export default function WeekStatusCard({
  status,
  compact = false,
  onOpen,
  children,
}: {
  status: WeekStatus;
  compact?: boolean;
  /** Opens the week (Today on mobile, the planner on desktop). */
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const { days, verdict, verdictNote, verdictPct, tasksDone, tasksTotal, partial, routinesDone, routinesTotal, vsLastWeekPct, hasData } = status;

  if (!hasData) {
    return (
      <section data-testid="overview-week-status" className={`${CARD} p-4`}>
        <p className="text-[16px] font-bold text-neutral-950 dark:text-white">Weekly progress</p>
        <p className="mt-1 text-[14px] text-neutral-500 dark:text-neutral-400">
          Nothing is scheduled this week yet. Add a task or routine and your week shows up here.
        </p>
      </section>
    );
  }

  const comparison = weekComparison(vsLastWeekPct);
  const up = comparison?.direction === "up";

  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[16px] font-bold text-neutral-950 dark:text-white">Weekly progress</p>
        {verdict && (
          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${VERDICT_PILL[verdict]}`}>
            {WEEK_VERDICT_LABEL[verdict]}
          </span>
        )}
      </div>

      {verdict ? (
        <>
          <p className="readout mt-2 font-semibold leading-none text-neutral-950 dark:text-white">
            <span className="text-[40px]"><AnimatedNumber value={verdictPct} /></span>
            <span className="text-[20px]">%</span>
          </p>
          <p className="mt-1 text-[14px] font-medium text-neutral-500 dark:text-neutral-400">of what&rsquo;s been due this week</p>
          {comparison && comparison.direction !== "level" && (
            <p
              className={`mt-2 inline-flex items-center gap-1 text-[14px] font-bold tabular-nums ${
                up ? "text-emerald-700 dark:text-emerald-400" : "text-rose-700 dark:text-rose-400"
              }`}
            >
              {up ? <IconTrendingUp size={16} strokeWidth={2.2} aria-hidden /> : <IconTrendingDown size={16} strokeWidth={2.2} aria-hidden />}
              {comparison.text}
            </p>
          )}
        </>
      ) : (
        <p className="mt-2 text-[14px] font-medium text-neutral-500 dark:text-neutral-400">{verdictNote}</p>
      )}

      {!compact && verdict && <div className="mt-4"><WeekDayBars days={days} /></div>}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className={`${SOFT_PANEL} px-3 py-2.5`}>
          <p className="text-[12px] font-bold text-neutral-500 dark:text-neutral-400">Tasks done</p>
          <p className="mt-1 readout text-[20px] font-semibold leading-none text-neutral-950 dark:text-white">
            {tasksDone}/{tasksTotal}
          </p>
          {partial > 0 && (
            <p className="mt-1 text-[12px] font-semibold tabular-nums text-amber-800 dark:text-amber-300">+ {partial} partly done</p>
          )}
        </div>
        <div className={`${SOFT_PANEL} px-3 py-2.5`}>
          <p className="text-[12px] font-bold text-neutral-500 dark:text-neutral-400">Routine done</p>
          <p className="mt-1 readout text-[20px] font-semibold leading-none text-neutral-950 dark:text-white">
            {routinesDone}/{routinesTotal}
          </p>
        </div>
      </div>
    </>
  );

  return (
    <section data-testid="overview-week-status" className={`${CARD} ${compact ? "p-0" : "p-4"}`}>
      {compact && onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="block w-full rounded-2xl p-4 text-left active:bg-neutral-50 dark:active:bg-white/[0.03]"
        >
          {body}
        </button>
      ) : (
        <div className={compact ? "p-4" : ""}>{body}</div>
      )}
      {children}
    </section>
  );
}
