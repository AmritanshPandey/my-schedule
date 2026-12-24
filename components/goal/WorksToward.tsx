"use client";

import { IconChevronRight, IconTargetArrow } from "@tabler/icons-react";
import type { Plan, Schedule } from "@/lib/useScheduleDB";
import { goalTargetReading, sameName } from "@/lib/goalGroups";
import { haptic } from "@/lib/haptics";
import { CARD } from "@/components/ui/surfaces";

/** The goal a plan serves, at the top of the plan's page. Nothing for a plan with no goal. */
export default function WorksToward({ schedule, plan, onOpenGoal }: { schedule: Schedule; plan: Plan; onOpenGoal: (goalId: string) => void }) {
  const goal = (schedule.goals ?? []).find((g) => g.id === plan.goalId);
  if (!goal) return null;
  const target = goalTargetReading(schedule, goal.id);
  // The page already says the name when the plan shares it: lead with the target instead.
  const lead = target && sameName(goal.title, plan.title) ? target.text : goal.title;
  return (
    <button
      type="button"
      onClick={() => { haptic("light"); onOpenGoal(goal.id); }}
      className={`flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-neutral-50 lg:max-w-[560px] lg:hover:bg-neutral-50 dark:active:bg-white/[0.03] dark:lg:hover:bg-white/[0.03] ${CARD}`}
    >
      <IconTargetArrow size={20} strokeWidth={1.7} aria-hidden className="shrink-0 text-neutral-500 dark:text-neutral-400" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] text-neutral-600 dark:text-neutral-400">Works toward this goal</span>
        <span className="block truncate text-[16px] font-semibold tabular-nums text-neutral-950 dark:text-white">{lead}</span>
        {target && lead !== target.text && <span className="mt-0.5 block truncate text-[14px] tabular-nums text-neutral-600 dark:text-neutral-400">{target.text}</span>}
      </span>
      <IconChevronRight size={16} strokeWidth={2.2} aria-hidden className="shrink-0 text-neutral-400 dark:text-neutral-500" />
    </button>
  );
}
