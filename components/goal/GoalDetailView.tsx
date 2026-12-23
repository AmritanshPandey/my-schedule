"use client";

import { useMemo } from "react";
import { IconArchive, IconCheck, IconChevronLeft, IconEdit, IconPlus, IconTrash } from "@tabler/icons-react";
import type { Goal, Schedule } from "@/lib/useScheduleDB";
import { goalTargetReading } from "@/lib/goalGroups";
import { archiveGoal, completeGoal, plansForGoal } from "@/lib/goalMutations";
import { calculateGoalProgress, showsGoalHealth } from "@/lib/goalProgress";
import { routinesForGoal } from "@/lib/planTasks";
import { formatDateShort, todayISO } from "@/lib/dateUtils";
import { CARD } from "@/components/ui/surfaces";
import Button from "@/components/ui/Button";
import HealthBadge, { HEALTH_FILL } from "@/components/ui/HealthBadge";
import IconButton from "@/components/ui/IconButton";
import ProgressBar from "@/components/ui/ProgressBar";
import { typography } from "@/components/ui/Typography";
import GoalConnectionsSection from "./GoalConnectionsSection";
import GoalStatusPill from "./GoalStatusPill";
import GoalWork from "./GoalWork";

interface GoalDetailViewProps {
  goal: Goal;
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onOpenPlan: (planId: string) => void;
  onOpenRoutine: (routineId: string) => void;
  /** A new task for this goal; where it is kept is worked out from how it repeats. */
  onAddTask: () => void;
  onAddPlan: () => void;
  onAddRoutine: () => void;
  /** The phone shell's own header already has the title, back, edit and delete. */
  hideHeader?: boolean;
}

/** One goal: its target, how it's going, and the plans and routines that get there. */
export default function GoalDetailView({
  goal, schedule, setSchedule, onBack, onEdit, onDelete, onOpenPlan, onOpenRoutine, onAddTask, onAddPlan, onAddRoutine, hideHeader = false,
}: GoalDetailViewProps) {
  const progress = useMemo(() => calculateGoalProgress(schedule, goal), [schedule, goal]);
  const target = goalTargetReading(schedule, goal.id);
  const plans = plansForGoal(schedule, goal.id);
  const routines = routinesForGoal(schedule, goal.id, todayISO());
  const judged = goal.status === "active" && showsGoalHealth(progress);
  const hasWork = plans.length + routines.length > 0;

  return (
    <div className={`space-y-4 px-4 pb-8 lg:px-8 lg:pb-12 lg:pt-6 ${hideHeader ? "pt-0" : "pt-3"}`}>
      {!hideHeader && (
        <div>
          <button
            type="button"
            onClick={onBack}
            className="-ml-1.5 mb-2 hidden min-h-11 items-center gap-1 rounded-lg pr-2 text-[14px] font-semibold text-neutral-600 hover:text-neutral-950 lg:inline-flex dark:text-neutral-400 dark:hover:text-white"
          >
            <IconChevronLeft size={18} strokeWidth={2.2} aria-hidden />
            Goals
          </button>
          <div className="flex items-start justify-between gap-4">
            <h1 className={`min-w-0 [text-wrap:balance] ${typography.pageTitle}`}>{goal.title}</h1>
            <div className="hidden shrink-0 items-center gap-2 lg:flex">
              <IconButton label="Edit goal" variant="secondary" size="md" onClick={onEdit}><IconEdit size={18} strokeWidth={1.9} /></IconButton>
              <IconButton label="Delete goal" variant="destructive" size="md" onClick={onDelete}><IconTrash size={18} strokeWidth={1.9} /></IconButton>
            </div>
          </div>
        </div>
      )}
      {goal.description && (
        <p className="max-w-[70ch] text-[16px] leading-relaxed text-pretty text-neutral-700 dark:text-neutral-300">{goal.description}</p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section aria-label="Target" className={`p-4 ${CARD}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-neutral-950 dark:text-white">Target</h2>
            {judged ? <HealthBadge health={progress.health} size="md" /> : goal.status !== "active" && <GoalStatusPill status={goal.status} />}
          </div>
          {target ? (
            <p className="readout mt-2 text-[24px] font-medium leading-tight text-neutral-950 dark:text-white">{target.text}</p>
          ) : (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[14px] text-neutral-600 dark:text-neutral-400">No target yet</p>
              <Button size="md" variant="secondary" onClick={onEdit}>Set a target</Button>
            </div>
          )}
          {target && target.pct !== null && (
            <ProgressBar pct={target.pct} height={6} className="mt-3" fillClassName={HEALTH_FILL[progress.health]} />
          )}
          {goal.targetDate && <p className="mt-2 text-[13px] text-neutral-600 dark:text-neutral-400">By {formatDateShort(goal.targetDate)}</p>}
          {hasWork && <p className="mt-3 text-[14px] leading-relaxed text-neutral-700 dark:text-neutral-300">{progress.statusMessage}</p>}
        </section>

        <section aria-label="How you'll get there" className={`overflow-hidden ${CARD}`}>
          <h2 className="px-4 pb-1 pt-4 text-[15px] font-semibold text-neutral-950 dark:text-white">How you&apos;ll get there</h2>
          {hasWork ? (
            <GoalWork schedule={schedule} goal={goal} plans={plans} routines={routines} onOpenPlan={onOpenPlan} onOpenRoutine={onOpenRoutine} />
          ) : (
            <p className="px-4 pb-3 text-[14px] leading-relaxed text-neutral-600 dark:text-neutral-400">
              Add a task and it counts toward this goal. A plan adds an end date and milestones.
            </p>
          )}
          <div className="flex flex-wrap gap-2 border-t border-neutral-100 p-3 dark:border-white/[0.06]">
            <Button size="md" onClick={onAddTask}><IconPlus size={16} strokeWidth={2.2} className="mr-1.5" aria-hidden />Add task</Button>
            <Button size="md" variant="secondary" onClick={onAddPlan}><IconPlus size={16} strokeWidth={2.2} className="mr-1.5" aria-hidden />Add plan</Button>
            <Button size="md" variant="secondary" onClick={onAddRoutine}><IconPlus size={16} strokeWidth={2.2} className="mr-1.5" aria-hidden />Add routine</Button>
          </div>
        </section>
      </div>

      <GoalConnectionsSection goal={goal} schedule={schedule} setSchedule={setSchedule} />

      <div className="flex flex-wrap gap-2 pt-2">
        {goal.status === "active" && (
          <Button size="md" variant="secondary" onClick={() => setSchedule((prev) => completeGoal(prev, goal.id))}>
            <IconCheck size={16} strokeWidth={2.2} className="mr-1.5" aria-hidden />Mark complete
          </Button>
        )}
        {goal.status !== "archived" && (
          <Button size="md" variant="ghost" onClick={() => setSchedule((prev) => archiveGoal(prev, goal.id))}>
            <IconArchive size={16} strokeWidth={2} className="mr-1.5" aria-hidden />Archive
          </Button>
        )}
      </div>
    </div>
  );
}
