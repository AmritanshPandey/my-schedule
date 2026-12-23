"use client";

import { useMemo } from "react";
import type { Schedule } from "@/lib/useScheduleDB";
import { planNextLine, selectGoalGroups, type GoalGroup } from "@/lib/goalGroups";
import { showsGoalHealth } from "@/lib/goalProgress";
import { planHealth } from "@/lib/health";
import { isPlanRunning } from "@/lib/planLifecycle";
import { haptic } from "@/lib/haptics";
import { CARD } from "@/components/ui/surfaces";
import Button from "@/components/ui/Button";
import HealthBadge, { HEALTH_FILL } from "@/components/ui/HealthBadge";
import ProgressBar from "@/components/ui/ProgressBar";
import GoalStatusPill from "./GoalStatusPill";
import GoalWork from "./GoalWork";

interface GoalsListProps {
  schedule: Schedule;
  onOpenGoal: (goalId: string) => void;
  onOpenPlan: (planId: string) => void;
  onOpenRoutine: (routineId: string) => void;
  /** "Add goal" on a plan that serves none. */
  onAddGoalToPlan: (planId: string) => void;
}

const HEAD =
  "block w-full p-4 text-left transition-colors active:bg-neutral-50 lg:hover:bg-neutral-50 dark:active:bg-white/[0.03] dark:lg:hover:bg-white/[0.03]";
const TITLE = "min-w-0 text-[17px] font-semibold leading-snug text-neutral-950 [text-wrap:balance] dark:text-white";
const DETAIL = "mt-1 text-[14px] leading-snug text-neutral-600 dark:text-neutral-400";

function GoalCard({ group, schedule, onOpenGoal, onOpenPlan, onOpenRoutine }: { group: GoalGroup } & Omit<GoalsListProps, "onAddGoalToPlan">) {
  const { goal, progress, target, plans, routines, merged } = group;
  const judged = goal.status === "active" && showsGoalHealth(progress);
  const hasWork = plans.length + routines.length > 0;
  return (
    <li className={`overflow-hidden ${CARD}`}>
      <button
        type="button"
        onClick={() => { haptic("light"); if (merged) onOpenPlan(merged.id); else onOpenGoal(goal.id); }}
        className={HEAD}
      >
        <span className="flex items-start justify-between gap-3">
          <span role="heading" aria-level={2} className={TITLE}>{goal.title}</span>
          {judged ? <HealthBadge health={progress.health} /> : goal.status !== "active" && <GoalStatusPill status={goal.status} />}
        </span>
        {target && <span className={`block tabular-nums ${DETAIL}`}>{target.text}</span>}
        {target && target.pct !== null && (
          <ProgressBar pct={target.pct} height={5} className="mt-3" fillClassName={HEALTH_FILL[progress.health]} />
        )}
        {merged && <span className={`block ${DETAIL} ${target?.pct != null ? "pt-1.5" : ""}`}>{planNextLine(schedule, merged)}</span>}
        {!hasWork && <span className={`block ${DETAIL}`}>No plan or routine yet. Open it to add one.</span>}
      </button>
      {!merged && hasWork && (
        <div className="border-t border-neutral-100 dark:border-white/[0.06]">
          <GoalWork schedule={schedule} goal={goal} plans={plans} routines={routines} onOpenPlan={onOpenPlan} onOpenRoutine={onOpenRoutine} />
        </div>
      )}
    </li>
  );
}

const SECTION = "mb-2 mt-6 px-1 text-[15px] font-semibold text-neutral-700 dark:text-neutral-300";
const GRID = "grid items-start gap-3 lg:grid-cols-2";

/** Every goal with the plans and routines inside it, then the plans that serve no goal. */
export default function GoalsList({ schedule, onAddGoalToPlan, ...open }: GoalsListProps) {
  const { active, finished, unlinkedPlans } = useMemo(() => selectGoalGroups(schedule), [schedule]);
  const card = (group: GoalGroup) => <GoalCard key={group.goal.id} group={group} schedule={schedule} {...open} />;
  return (
    <div>
      {active.length > 0 && <ul className={GRID}>{active.map(card)}</ul>}
      {unlinkedPlans.length > 0 && (
        <section aria-label="Plans with no goal">
          <h2 className={active.length > 0 ? SECTION : SECTION.replace("mt-6", "mt-0")}>No goal</h2>
          <ul className={GRID}>
            {unlinkedPlans.map((plan) => (
              <li key={plan.id} className={`overflow-hidden ${CARD}`}>
                <button type="button" onClick={() => { haptic("light"); open.onOpenPlan(plan.id); }} className={HEAD}>
                  <span className="flex items-start justify-between gap-3">
                    <span role="heading" aria-level={3} className={TITLE}>{plan.title}</span>
                    {isPlanRunning(plan) && <HealthBadge health={planHealth(schedule, plan).health} />}
                  </span>
                  <span className={`block ${DETAIL}`}>{planNextLine(schedule, plan)}</span>
                </button>
                <div className="border-t border-neutral-100 py-1 dark:border-white/[0.06]">
                  <Button variant="ghost" size="md" aria-label={`Add a goal to ${plan.title}`} onClick={() => { haptic("light"); onAddGoalToPlan(plan.id); }}>
                    Add goal
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {finished.length > 0 && (
        <section aria-label="Finished goals">
          <h2 className={SECTION}>Finished</h2>
          <ul className={GRID}>{finished.map(card)}</ul>
        </section>
      )}
    </div>
  );
}
