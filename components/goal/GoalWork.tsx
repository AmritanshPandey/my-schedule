"use client";

import { IconChevronRight, IconRepeat } from "@tabler/icons-react";
import type { Goal, Plan, Schedule } from "@/lib/useScheduleDB";
import { planNextLine, planRowLabel, routineRowLabel, type GoalGroup } from "@/lib/goalGroups";
import { SECTION_ICONS } from "@/components/SectionIcons";

/** A plan's own icon, the one its page and tasks carry. */
export function planIcon(plan: Plan) {
  return (SECTION_ICONS.find((entry) => entry.name === plan.emoji) ?? SECTION_ICONS[0]).icon;
}

function WorkRow({ Icon, label, detail, onClick }: { Icon: React.ElementType; label: string; detail: string; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-neutral-50 lg:hover:bg-neutral-50 dark:active:bg-white/[0.03] dark:lg:hover:bg-white/[0.03]"
      >
        <Icon size={20} strokeWidth={1.7} aria-hidden className="shrink-0 text-neutral-500 dark:text-neutral-400" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-medium text-neutral-950 dark:text-white">{label}</span>
          <span className="mt-0.5 block truncate text-[14px] text-neutral-600 dark:text-neutral-400">{detail}</span>
        </span>
        <IconChevronRight size={16} strokeWidth={2.2} aria-hidden className="shrink-0 text-neutral-400 dark:text-neutral-500" />
      </button>
    </li>
  );
}

/** The plans and routines that serve a goal, each opening its own page. */
export default function GoalWork({
  schedule,
  goal,
  plans,
  routines,
  onOpenPlan,
  onOpenRoutine,
}: Pick<GoalGroup, "plans" | "routines"> & {
  schedule: Schedule;
  goal: Goal;
  onOpenPlan: (planId: string) => void;
  onOpenRoutine: (routineId: string) => void;
}) {
  return (
    <ul className="divide-y divide-neutral-100 dark:divide-white/[0.06]">
      {plans.map((plan) => (
        <WorkRow key={plan.id} Icon={planIcon(plan)} label={planRowLabel(goal, plan)} detail={planNextLine(schedule, plan)} onClick={() => onOpenPlan(plan.id)} />
      ))}
      {routines.map((routine) => (
        <WorkRow key={routine.id} Icon={IconRepeat} label={routineRowLabel(goal, routine)} detail="Ongoing, no end date" onClick={() => onOpenRoutine(routine.id)} />
      ))}
    </ul>
  );
}
