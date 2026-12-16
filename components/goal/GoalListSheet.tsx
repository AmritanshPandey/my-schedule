"use client";

import { useMemo, useState } from "react";
import type { Goal, Schedule } from "@/lib/useScheduleDB";
import { archiveGoal, completeGoal, plansForGoal } from "@/lib/goalMutations";
import { calculateGoalProgress, goalWorkLabel, showsGoalHealth, type GoalProgressState } from "@/lib/goalProgress";
import { routinesForGoal } from "@/lib/planTasks";
import { todayISO } from "@/lib/dateUtils";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import ProgressBar from "@/components/ui/ProgressBar";
import HealthBadge, { HEALTH_FILL } from "@/components/ui/HealthBadge";
import {
  IconTargetArrow,
  IconPlus,
  IconChevronLeft,
  IconChevronRight,
  IconEdit,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import GoalFormSheet from "./GoalFormSheet";
import GoalConnectionsSection from "./GoalConnectionsSection";
import { typography } from "@/components/ui/Typography";

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

interface GoalListSheetProps {
  open: boolean;
  onClose: () => void;
  schedule: Schedule;
  setSchedule: SetScheduleFn;
  /** Parent owns the confirm-then-delete flow (same pattern as onDeletePlan). */
  onDeleteGoal: (goalId: string) => void;
}

function formatDate(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

const STATUS_LABEL: Record<Goal["status"], string> = {
  active: "Active",
  completed: "Completed",
  paused: "Paused",
  archived: "Archived",
};

const STATUS_CLASS: Record<Goal["status"], string> = {
  active: "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
  completed: "bg-sky-500/10 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
  paused: "bg-amber-500/10 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
  archived: "bg-neutral-500/10 text-neutral-500 dark:bg-white/[0.06] dark:text-neutral-400",
};

function StatusPill({ status }: { status: Goal["status"] }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_CLASS[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

/**
 * The progress block — the same shape in the list row and the detail pane, so
 * a goal reads identically wherever it appears.
 *
 * A goal with nothing linked shows setup guidance instead of a 0% bar: zero
 * measured progress and nothing to measure are different states, and rendering
 * them the same way tells the user they are failing at something they have not
 * started.
 */
function GoalProgressBlock({ state, compact = false }: { state: GoalProgressState; compact?: boolean }) {
  if (!state.hasData) return null;
  return (
    <div className={compact ? "mt-2" : "mt-3"}>
      {/* These two numbers answer different questions and must not read as
          the same one: the left is how many milestones are *finished*, the
          right is how far along the goal is *across* them. Unlabelled, "2/5"
          beside "93%" reads as an arithmetic error. */}
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
          {state.milestonesCompleted} of {state.milestoneTotal} done
        </span>
        {state.progress !== null && (
          <span className="text-[11px] font-bold tabular-nums text-neutral-600 dark:text-neutral-300">
            {state.progress}% progress
          </span>
        )}
      </div>
      <ProgressBar
        pct={state.progress ?? 0}
        height={compact ? 4 : 6}
        fillClassName={HEALTH_FILL[state.health]}
      />
    </div>
  );
}

/**
 * The entire Goal UI lives here: a list (with create entry point) and a
 * per-Goal detail pane, both inside one sheet.
 *
 * Progress is derived, never stored — see lib/goalProgress.ts. The rollup
 * reuses the milestone health engine rather than inventing a second score, so
 * a goal can never disagree with the milestone rows it is summarizing.
 */
export default function GoalListSheet({ open, onClose, schedule, setSchedule, onDeleteGoal }: GoalListSheetProps) {
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);

  const goals = schedule.goals ?? [];
  const selectedGoal = selectedGoalId ? goals.find((g) => g.id === selectedGoalId) ?? null : null;

  // Computed once per render for every goal: the rollup walks each goal's
  // plans, their milestones and the linked tasks/trackers behind them, so
  // recomputing it per row (list, then detail) would repeat that walk.
  const progressByGoal = useMemo(() => {
    const map = new Map<string, GoalProgressState>();
    for (const g of goals) map.set(g.id, calculateGoalProgress(schedule, g));
    return map;
  }, [goals, schedule]);

  function handleClose() {
    setSelectedGoalId(null);
    onClose();
  }

  function openCreate() {
    setEditingGoal(null);
    setFormOpen(true);
  }

  function openEdit(goal: Goal) {
    setEditingGoal(goal);
    setFormOpen(true);
  }

  return (
    <>
      <BottomSheet open={open && !formOpen} onClose={handleClose}>
        <div className="space-y-4 p-5 pb-8">
          {selectedGoal ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedGoalId(null)}
                  className="flex items-center gap-1 text-[13px] font-semibold text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
                >
                  <IconChevronLeft size={16} strokeWidth={2.2} />
                  Goals
                </button>
                <IconButton label="Close" variant="secondary" size="sm" onClick={handleClose}>
                  <IconX size={14} strokeWidth={2} />
                </IconButton>
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <StatusPill status={selectedGoal.status} />
                  {selectedGoal.status === "active" && showsGoalHealth(progressByGoal.get(selectedGoal.id)!) && (
                    <HealthBadge health={progressByGoal.get(selectedGoal.id)!.health} />
                  )}
                  {formatDate(selectedGoal.targetDate) && (
                    <span className="text-[12px] text-neutral-500 dark:text-neutral-400">
                      Target {formatDate(selectedGoal.targetDate)}
                    </span>
                  )}
                </div>
                <h2 className="text-[20px] font-bold leading-snug text-neutral-950 dark:text-white">{selectedGoal.title}</h2>
                {selectedGoal.description && (
                  <p className="mt-1.5 text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">{selectedGoal.description}</p>
                )}
              </div>

              {/* ── Derived progress ─────────────────────────────────────── */}
              {(() => {
                const progress = progressByGoal.get(selectedGoal.id)!;
                return (
                  <div className="rounded-2xl border border-neutral-200 bg-neutral-50 p-4 dark:border-white/[0.08] dark:bg-white/[0.03]">
                    {/* The status message is the headline, not the number: it
                        already says what happened, why it matters and what's
                        next, which a bare percentage never can. */}
                    <p className="text-[13px] leading-relaxed text-neutral-700 dark:text-neutral-300">
                      {progress.statusMessage}
                    </p>
                    <GoalProgressBlock state={progress} />
                    {progress.nextMilestone && (
                      <div className="mt-3 border-t border-neutral-200 pt-3 dark:border-white/[0.08]">
                        <p className={typography.eyebrow}>
                          Next milestone
                        </p>
                        <p className="mt-1 truncate text-[13px] font-semibold text-neutral-900 dark:text-white">
                          {progress.nextMilestone.milestone.title}
                        </p>
                        <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400">
                          {progress.nextMilestone.plan.title}
                          {" · "}
                          {progress.nextMilestone.daysUntil < 0
                            ? `${Math.abs(progress.nextMilestone.daysUntil)} day${Math.abs(progress.nextMilestone.daysUntil) === 1 ? "" : "s"} overdue`
                            : progress.nextMilestone.daysUntil === 0
                              ? "due today"
                              : `in ${progress.nextMilestone.daysUntil} day${progress.nextMilestone.daysUntil === 1 ? "" : "s"}`}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => openEdit(selectedGoal)}>
                  <IconEdit size={14} strokeWidth={2} className="mr-1.5" />
                  Edit
                </Button>
                {selectedGoal.status === "active" && (
                  <Button size="sm" variant="cta" onClick={() => setSchedule((prev) => completeGoal(prev, selectedGoal.id))}>
                    Mark complete
                  </Button>
                )}
                {selectedGoal.status !== "archived" && (
                  <Button size="sm" variant="secondary" onClick={() => setSchedule((prev) => archiveGoal(prev, selectedGoal.id))}>
                    Archive
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="destructiveSecondary"
                  onClick={() => { setSelectedGoalId(null); onDeleteGoal(selectedGoal.id); }}
                >
                  <IconTrash size={14} strokeWidth={2} />
                </Button>
              </div>

              <GoalConnectionsSection goal={selectedGoal} schedule={schedule} setSchedule={setSchedule} />

              {(() => {
                const linkedPlans = plansForGoal(schedule, selectedGoal.id);
                const routines = routinesForGoal(schedule, selectedGoal.id, todayISO());
                const groups = [
                  { label: "Plans", items: linkedPlans },
                  { label: "Routines", items: routines },
                ].filter((g) => g.items.length > 0);
                if (groups.length === 0) {
                  return (
                    <div>
                      <p className={`mb-2 ${typography.eyebrow}`}>Plans</p>
                      <p className="text-[13px] text-neutral-500 dark:text-neutral-400">
                        No plans linked yet — link one from a Plan&apos;s Goal field.
                      </p>
                    </div>
                  );
                }
                return groups.map((group) => (
                  <div key={group.label}>
                    <p className={`mb-2 ${typography.eyebrow}`}>{group.label}</p>
                    <div className="space-y-1.5">
                      {group.items.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-[13px] font-medium text-neutral-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-300"
                        >
                          {item.title}
                        </div>
                      ))}
                    </div>
                  </div>
                ));
              })()}
            </>
          ) : (
            <>
              <SheetHeader eyebrow="Outcomes" title="Goals" onClose={handleClose} />

              {goals.length === 0 ? (
                <EmptyState
                  icon={IconTargetArrow}
                  title="No goals yet"
                  description="A Goal is the outcome behind your plans, like “Get a senior UX job.” Optional, and plans work fine without one."
                  action={{ label: "New goal", onClick: openCreate }}
                />
              ) : (
                <>
                  <div className="space-y-2">
                    {goals.map((goal) => {
                      const progress = progressByGoal.get(goal.id)!;
                      return (
                        <button
                          key={goal.id}
                          type="button"
                          onClick={() => setSelectedGoalId(goal.id)}
                          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-neutral-200 bg-white p-4 text-left transition-colors hover:border-neutral-300 dark:border-white/[0.08] dark:bg-neutral-900 dark:hover:border-white/20"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="truncate text-[14px] font-bold text-neutral-950 dark:text-white">{goal.title}</p>
                              {/* Only graded goals carry a health badge — an
                                  archived or paused goal isn't being measured. */}
                              {goal.status === "active" && showsGoalHealth(progress) && <HealthBadge health={progress.health} />}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <StatusPill status={goal.status} />
                              {formatDate(goal.targetDate) && (
                                <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                  Target {formatDate(goal.targetDate)}
                                </span>
                              )}
                              <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                                {goalWorkLabel(progress)}
                              </span>
                            </div>
                            <GoalProgressBlock state={progress} compact />
                          </div>
                          <IconChevronRight size={16} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
                        </button>
                      );
                    })}
                  </div>
                  <Button fullWidth variant="secondary" onClick={openCreate}>
                    <IconPlus size={16} strokeWidth={2.2} className="mr-1.5" />
                    New goal
                  </Button>
                </>
              )}
            </>
          )}
        </div>
      </BottomSheet>

      <GoalFormSheet
        open={formOpen}
        onClose={() => setFormOpen(false)}
        setSchedule={setSchedule}
        goal={editingGoal}
      />
    </>
  );
}
