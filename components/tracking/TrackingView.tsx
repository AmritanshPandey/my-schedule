"use client";

import { useMemo, useRef, useState } from "react";
import { IconChartLine, IconChevronRight, IconChevronDown, IconChevronUp, IconEdit, IconFlag3, IconPlus, IconTargetArrow, IconTrash } from "@tabler/icons-react";
import type { Goal, MetricEntry, Milestone, Plan, ProgressTracker, Schedule, TrackerCadence } from "@/lib/useScheduleDB";
import { categorySummaries, formatDelta, type CategorySummary } from "@/lib/categoryAnalysis";
import { accentStyles } from "@/lib/colorSystem";
import { iconGlyph } from "@/components/SectionIcons";
import CategoryAnalysisView from "@/components/tracking/CategoryAnalysisView";
import type { MilestoneState } from "@/lib/milestoneHealth";
import { paceNarrative } from "@/lib/paceModel";
import { buildTrackerStat, groupTrackerStatsByPlan, trackerRampTone, type TrackerStat } from "@/lib/trackerStats";
import { plannedTrackerPath, planGap, type PlannedTrackerPath, type PlanGap } from "@/lib/milestoneTargets";
import {
  buildCheckIn,
  checkInRecordLabel,
  checkInStatusLabel,
  nextCheckInLabel,
  type CheckInState,
} from "@/lib/trackerCadence";
import { CadenceSelect } from "@/components/tracking/CadencePicker";
import { quickAmountsForUnit } from "@/lib/quickAmounts";
import { todayISO } from "@/lib/dateUtils";
import { hasPlanPage } from "@/lib/goalTarget";
import type { UpdateTrackerInput } from "@/lib/trackerMutations";
import TrackerEditForm from "@/components/plan/TrackerEditForm";
import { haptic } from "@/lib/haptics";
import { CARD } from "@/components/ui/surfaces";
import { MainTitleSection } from "@/components/ui/MainTitleSection";
import EmptyState from "@/components/ui/EmptyState";
import TrendChange from "@/components/ui/TrendChange";
import ProgressChart from "@/components/ProgressChart";
import HealthBadge from "@/components/ui/HealthBadge";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

const RING_SIZE = 44;
const RING_STROKE = 4;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface TrackingViewProps {
  trackers: readonly ProgressTracker[];
  /** Where the trackers' targets are read from (lib/goalTarget.ts). */
  goals: readonly Goal[];
  metricEntries: readonly MetricEntry[];
  plans: readonly Plan[];
  /** `preferences.startDate` — history before it is not this page's business. */
  trackingStart?: string;
  /**
   * The milestone (if any) each tracker is the success metric for, with its
   * live health/pace already computed — built once by the caller from the
   * same calculateMilestoneState calls the Plan's milestone view uses, so
   * Tracking never shows a second, possibly-disagreeing verdict for the same
   * milestone.
   */
  milestoneByTrackerId?: ReadonlyMap<string, { milestone: Milestone; state: MilestoneState }>;
  /** Append one entry. An increment is just another entry on today's date. */
  onLog: (trackerId: string, planId: string, value: number) => void;
  /** Opens AddEntryModal for an arbitrary value or a back-dated entry. */
  onOpenAddEntry: (tracker: ProgressTracker) => void;
  onDeleteEntry: (entryId: string) => void;
  /** Change how often a tracker asks for an entry. */
  onSetCadence: (trackerId: string, cadence: TrackerCadence) => void;
  /**
   * Edit or delete a tracker here. Only offered for one that has no plan page
   * to do it on: made for a goal, left by a deleted goal, or on a hidden plan.
   */
  onUpdateTracker: (trackerId: string, data: UpdateTrackerInput) => void;
  onDeleteTracker: (trackerId: string) => void;
  /** Sends the user to Plans, where a tracker is usually created. */
  onNavigateToPlans: () => void;
  /** The phone shell's header bar and tab already say "Tracking", so the page title is left out there. */
  phoneShell?: boolean;
  /**
   * Every milestone — draws each tracker's planned path through its
   * milestones' figures (lib/milestoneTargets.ts) and lists which ones it
   * advances. Absent = neither is shown, as before.
   */
  milestones?: readonly Milestone[];
  /** Link/unlink a tracker to a milestone from its card. Absent = read-only. */
  /** The whole schedule, for the per-category analysis. Absent = that section is left out. */
  schedule?: Schedule;
}

const KIND_LABEL: Record<CategorySummary["kind"], string> = { strength: "Weights", cardio: "Cardio", general: "Consistency" };

/** One row per category: its headline number over the last four weeks; opens the analysis. */
function CategoryRows({ rows, onOpen }: { rows: readonly CategorySummary[]; onOpen: (id: string) => void }) {
  return (
    <section aria-labelledby="tracking-categories-title">
      <h2 id="tracking-categories-title" className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">
        By category
      </h2>
      <ul className={`${CARD} divide-y divide-neutral-100 px-2 dark:divide-white/[0.06]`}>
        {rows.map((row) => {
          const Icon = iconGlyph(row.category.icon);
          const accent = accentStyles(row.category.color);
          const delta = formatDelta(row.delta, row.kind === "general");
          return (
            <li key={row.category.id}>
              <button
                type="button"
                onClick={() => { haptic("light"); onOpen(row.category.id); }}
                className="flex min-h-[56px] w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-white/[0.04]"
              >
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${accent.tint} ${accent.icon}`}>
                  <Icon size={17} strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-bold text-neutral-900 dark:text-white">{row.category.title}</span>
                  <span className="block truncate text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
                    {KIND_LABEL[row.kind]} · {row.empty ? "Nothing logged yet" : row.label}
                  </span>
                </span>
                {!row.empty && (
                  <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-extrabold tabular-nums text-neutral-950 dark:text-white">{row.headline}</span>
                    {delta && (
                      <span className={`block text-[12px] font-bold tabular-nums ${(row.delta ?? 0) > 0 ? "text-green-700 dark:text-green-400" : "text-neutral-500 dark:text-neutral-400"}`}>
                        {delta}
                      </span>
                    )}
                  </span>
                )}
                <IconChevronRight size={18} strokeWidth={2} className="shrink-0 text-neutral-400" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "1.5" not "1.50", "500" not "500.0" — values are user-typed, not currency. */
function fmt(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

/**
 * The day's progress as a ring, on the status ramp.
 *
 * The same instrument DESIGN.md defines for consistency — a 44px
 * stroke-dasharray ring with a punched-out tabular-nums centre — rather than a
 * new chart vocabulary. Reporting real state is the whole job of these; the ring
 * is never decorative, so a tracker with no target doesn't get one.
 */
function TargetRing({ percent, met }: { percent: number; met: boolean }) {
  const tone = trackerRampTone(percent);
  const strokeClass = met || tone === "on-track"
    ? "stroke-emerald-600 dark:stroke-emerald-400"
    : tone === "at-risk"
    ? "stroke-amber-600 dark:stroke-amber-400"
    : "stroke-rose-500 dark:stroke-rose-400";

  return (
    <div className="relative shrink-0" style={{ width: RING_SIZE, height: RING_SIZE }}>
      <svg width={RING_SIZE} height={RING_SIZE} aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          strokeWidth={RING_STROKE}
          className="stroke-neutral-200 dark:stroke-white/[0.10]"
        />
        <circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={`${(percent / 100) * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
          className={`${strokeClass} transition-[stroke-dasharray] duration-500 motion-reduce:transition-none`}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold tabular-nums text-neutral-900 dark:text-white">
        {Math.round(percent)}
      </span>
    </div>
  );
}

/** "Last logged 9 days ago" — how long the record has been quiet. */
function lastLoggedLabel(lastDate: string | null, todayISO: string): string | null {
  if (!lastDate) return null;
  const days = Math.round(
    (new Date(`${todayISO}T00:00:00`).getTime() - new Date(`${lastDate}T00:00:00`).getTime()) / 86_400_000,
  );
  if (days <= 0) return "Last logged today";
  if (days === 1) return "Last logged yesterday";
  return `Last logged ${days} days ago`;
}

/**
 * The tracker's rhythm, in one line: how often, whether this period's entry
 * is in, when the next is wanted, and the honest record behind it.
 */
function CheckInRow({
  state,
  trackerTitle,
  onSetCadence,
}: {
  state: CheckInState;
  trackerTitle: string;
  onSetCadence: (cadence: TrackerCadence) => void;
}) {
  const record = checkInRecordLabel(state);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <p className={`min-w-0 truncate text-[13px] font-bold ${
          state.overdue
            ? "text-rose-700 dark:text-rose-400"
            : state.due
              ? "text-amber-800 dark:text-amber-300"
              : state.paused
                ? "text-neutral-600 dark:text-neutral-300"
                : "text-emerald-700 dark:text-emerald-400"
        }`}>
          {checkInStatusLabel(state)}
          {!state.due && !state.paused && (
            <span className="font-semibold text-neutral-500 dark:text-neutral-400"> · next {nextCheckInLabel(state)}</span>
          )}
        </p>
        {/* The last few periods, oldest first. Hollow before first use. */}
        <div className="flex shrink-0 items-center gap-1" aria-hidden="true">
          {state.history.map((period) => (
            <span
              key={period.start}
              className={`h-2 w-2 rounded-full ${
                period.logged === null
                  ? "border border-neutral-300 dark:border-white/[0.15]"
                  : period.logged
                    ? "bg-green-500"
                    : "bg-neutral-200 dark:bg-white/10"
              }`}
            />
          ))}
        </div>
      </div>
      <div className="flex items-center gap-3">
        <CadenceSelect value={state.cadence} onChange={onSetCadence} trackerTitle={trackerTitle} />
        {record && (
          <p className="min-w-0 text-[12px] font-medium leading-snug text-neutral-500 dark:text-neutral-400">
            {record}{state.streak >= 2 ? ` · ${state.streak} in a row` : ""}
          </p>
        )}
      </div>
    </div>
  );
}

function MetricCard({
  stat,
  checkIn,
  plan,
  milestoneLink,
  planned,
  milestones,
  onLog,
  onOpenAddEntry,
  onDeleteEntry,
  onSetCadence,
  manage,
}: {
  stat: TrackerStat;
  checkIn: CheckInState;
  /** Supplies the chart's accent, so a metric matches the plan it serves. */
  plan: Plan | null;
  milestoneLink?: { milestone: Milestone; state: MilestoneState };
  /** The tracker's planned path and today's gap to it. Null = no path to draw. */
  planned: { path: PlannedTrackerPath; gap: PlanGap | null } | null;
  milestones?: readonly Milestone[];
  onLog: TrackingViewProps["onLog"];
  onOpenAddEntry: TrackingViewProps["onOpenAddEntry"];
  onDeleteEntry: TrackingViewProps["onDeleteEntry"];
  onSetCadence: TrackingViewProps["onSetCadence"];
  /** Edit and delete, for a tracker that has no plan page for them. */
  manage: { goals: readonly Goal[]; onSave: (data: UpdateTrackerInput) => void; onDelete: () => void } | null;
}) {
  const { tracker } = stat;
  const unit = tracker.unit?.trim() ?? "";
  const presets = quickAmountsForUnit(tracker.unit);
  const todaysEntries = stat.todayEntries;
  const chartColor = plan?.color ?? "cyan";
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  function closeEdit() {
    setEditing(false);
    requestAnimationFrame(() => editRef.current?.focus());
  }
  const gap = stat.isDaily ? null : planned?.gap ?? null;
  const pace = milestoneLink ? paceNarrative(milestoneLink.state.paceGap) : null;

  /**
   * ProgressChart plots MetricEntry-shaped rows, so the daily totals are
   * adapted rather than the chart being taught a second input shape.
   *
   * A daily metric's reference is a flat line at its target: "hit 2000ml"
   * repeats every day and has no start to slope from. A point-in-time metric
   * slopes from where it began to where it is going. Null when there is
   * neither data nor a target — an empty axis reports nothing.
   */
  const chart = useMemo(() => {
    const entries = stat.points.map((pt, i) => ({
      id: `${tracker.id}-${pt.date}-${i}`,
      planId: tracker.planId,
      trackerId: tracker.id,
      value: pt.value,
      date: pt.date,
    }));
    if (stat.isDaily) {
      return { entries, goalValue: tracker.dailyTarget, startingValue: undefined };
    }
    const startingValue = stat.overallTarget !== null && stat.startingValue !== null
      ? stat.startingValue
      : undefined;
    if (entries.length === 0 && startingValue === undefined && !planned) return null;
    return { entries, goalValue: stat.overallTarget ?? undefined, startingValue };
  }, [stat, tracker, planned]);

  return (
    <div className={`${CARD} px-5 py-4`}>
      <div className="flex items-center gap-3">
        {stat.isDaily && stat.percent !== null && (
          <TargetRing percent={stat.percent} met={stat.metToday} />
        )}

        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-extrabold text-neutral-900 dark:text-white">
            {tracker.title}
          </p>

          {/* One line: where it is, where it's going, and the single verdict —
              the gap to the plan's path when there is one, otherwise the trend. */}
          <p className="mt-0.5 text-[13px] font-bold tabular-nums text-neutral-600 dark:text-neutral-300">
            {stat.isDaily ? (
              <>
                {fmt(stat.todayTotal)} <span className="text-neutral-500 dark:text-neutral-400">/ {fmt(stat.targetValue!)}</span>
                {unit && <span className="text-neutral-500 dark:text-neutral-400"> {unit}</span>}
              </>
            ) : stat.latestValue !== null ? (
              <>
                {fmt(stat.latestValue)}
                {unit && <span className="text-neutral-500 dark:text-neutral-400"> {unit}</span>}
                {stat.targetValue !== null && (
                  <span className="text-neutral-500 dark:text-neutral-400"> → {fmt(stat.targetValue)}</span>
                )}
              </>
            ) : (
              <span className="font-semibold text-neutral-500 dark:text-neutral-400">Nothing logged yet</span>
            )}
            {gap ? (
              <span data-testid="tracker-plan-gap">
                <span className="text-neutral-500 dark:text-neutral-400"> · </span>
                {gap.delta === 0 ? (
                  <span className="text-emerald-700 dark:text-emerald-400">on plan</span>
                ) : (
                  <span className={gap.ahead ? "text-emerald-700 dark:text-emerald-400" : "text-amber-800 dark:text-amber-300"}>
                    {fmt(Math.abs(gap.delta))}{unit && ` ${unit}`} {gap.ahead ? "ahead" : "behind"}
                  </span>
                )}
              </span>
            ) : (
              stat.trend && stat.trend.pct !== null && stat.trend.direction !== "neutral" && (
                <>
                  <span className="text-neutral-500 dark:text-neutral-400"> · </span>
                  <TrendChange direction={stat.trend.direction} state={stat.trend.state} pct={stat.trend.pct} />
                </>
              )
            )}
          </p>
        </div>

        {/* Always present: the one way in for any value, on any date. */}
        <Button
          variant="secondary"
          size="sm"
          onClick={() => { haptic("light"); onOpenAddEntry(tracker); }}
          aria-label={`Log a value for ${tracker.title}`}
          icon={<IconPlus size={15} strokeWidth={2.5} />}
        >
          Log
        </Button>
      </div>

      {/* What this number is for — the same "success metric" relationship the
          Plan's milestone view shows, so a tracker logged here is never
          disconnected from it. The plan is the section heading above. */}
      {milestoneLink && (
        <div className="mt-2 flex items-center gap-1.5">
          <IconFlag3 size={14} strokeWidth={2} className="shrink-0 text-neutral-500 dark:text-neutral-400" />
          <p className="min-w-0 truncate text-[13px] font-semibold text-neutral-600 dark:text-neutral-300">
            {milestoneLink.milestone.title}
          </p>
          <HealthBadge health={milestoneLink.state.health} />
        </div>
      )}

      {/* The chart stays out in the open: a tracker's whole point is the shape
          of the line. Points are daily totals, so a metric logged five times in
          an afternoon reads as one day rather than a spike. The reference line
          runs from the starting value to the goal for a point-in-time metric,
          or sits flat at the daily target for a cumulative one. */}
      {chart && (
        <div className="mt-3">
          <ProgressChart
            bare
            entries={chart.entries}
            color={chartColor}
            metric={{ name: tracker.title, unit }}
            goalValue={chart.goalValue}
            startingValue={chart.startingValue}
            plannedPath={stat.isDaily ? undefined : planned?.path.points}
          />
        </div>
      )}

      {/* One-tap logging, for units with a preset table. */}
      {presets.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {presets.map((amount) => (
            <Button
              key={amount}
              variant="secondary"
              size="sm"
              onClick={() => { haptic("light"); onLog(tracker.id, tracker.planId, amount); }}
              aria-label={`Log ${fmt(amount)}${unit ? ` ${unit}` : ""} of ${tracker.title}`}
              className="min-w-[56px] tabular-nums"
            >
              +{fmt(amount)}
            </Button>
          ))}
        </div>
      )}

      <Button
        variant="ghost"
        size="sm"
        aria-expanded={detailsOpen}
        onClick={() => { haptic("light"); setDetailsOpen((open) => !open); }}
        trailingIcon={detailsOpen ? <IconChevronUp size={15} strokeWidth={2.2} /> : <IconChevronDown size={15} strokeWidth={2.2} />}
        className="-ml-3.5 mt-2"
      >
        Details
      </Button>

      {/* Everything that's about managing the tracker rather than reading it. */}
      {detailsOpen && (
        <div className="mt-2 space-y-3 border-t border-neutral-100 pt-3 dark:border-white/[0.06]">
          <CheckInRow
            state={checkIn}
            trackerTitle={tracker.title}
            onSetCadence={(cadence) => onSetCadence(tracker.id, cadence)}
          />

          {/* Silent (null) when the trend is too scattered to quote — no
              confident-looking number with nothing behind it. */}
          {pace && <p className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">{pace}</p>}


          {todaysEntries.length > 0 && (
            <div>
              <p className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">Logged today</p>
              <ul className="mt-1 flex flex-col gap-1">
                {todaysEntries.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-bold tabular-nums text-neutral-700 dark:text-neutral-200">
                      {fmt(entry.value)}{unit && ` ${unit}`}
                    </span>
                    <IconButton
                      label={`Delete ${fmt(entry.value)}${unit ? ` ${unit}` : ""} entry`}
                      variant="destructive"
                      size="sm"
                      onClick={() => onDeleteEntry(entry.id)}
                    >
                      <IconTrash size={16} strokeWidth={2} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {manage && (editing ? (
            <TrackerEditForm
              tracker={tracker}
              goals={manage.goals}
              onSave={(data) => {
                manage.onSave(data);
                closeEdit();
              }}
              onCancel={closeEdit}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button ref={editRef} variant="secondary" size="md" aria-label={`Edit ${tracker.title}`} onClick={() => setEditing(true)} icon={<IconEdit size={16} strokeWidth={2} />}>
                Edit
              </Button>
              <Button variant="destructiveSecondary" size="md" aria-label={`Delete ${tracker.title}`} onClick={manage.onDelete} icon={<IconTrash size={16} strokeWidth={2} />}>
                Delete
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * "Tracking" — every metric at once, grouped by the plan it serves, or by its goal.
 *
 * PRODUCT.md names logging a tracker one of the two primary daily actions, but
 * it had no surface of its own: a read-mostly Overview card, a pill row on
 * Today, and a plan-detail section that shows one tracker at a time. This page
 * is the logging surface — targets visible, one tap to record, history second.
 */
export default function TrackingView({
  trackers,
  goals,
  metricEntries,
  plans,
  trackingStart,
  milestoneByTrackerId,
  onLog,
  onOpenAddEntry,
  onDeleteEntry,
  onSetCadence,
  onUpdateTracker,
  onDeleteTracker,
  onNavigateToPlans,
  phoneShell = false,
  milestones,
  schedule,
}: TrackingViewProps) {
  const today = todayISO();
  const [openCategoryId, setOpenCategoryId] = useState<string | null>(null);
  const categoryRows = useMemo(() => (schedule ? categorySummaries(schedule) : []), [schedule]);
  const plansById = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]);

  const plannedByTracker = useMemo(() => {
    const map = new Map<string, { path: PlannedTrackerPath; gap: PlanGap | null }>();
    if (!milestones) return map;
    for (const t of trackers) {
      const path = plannedTrackerPath(t, goals, milestones, metricEntries, trackingStart);
      if (path) map.set(t.id, { path, gap: planGap(t, goals, path, metricEntries, today, trackingStart) });
    }
    return map;
  }, [milestones, trackers, goals, metricEntries, today, trackingStart]);

  const groups = useMemo(() => {
    const stats = trackers.map((t) => buildTrackerStat(t, goals, metricEntries, today, trackingStart));
    return groupTrackerStatsByPlan(stats, plansById, goals);
  }, [trackers, goals, metricEntries, today, trackingStart, plansById]);

  const checkIns = useMemo(
    () => new Map(trackers.map((t) => [t.id, buildCheckIn(t, metricEntries, today, trackingStart, plans)])),
    [trackers, metricEntries, today, trackingStart, plans],
  );

  // Each tracker asks once per its own period, so "done" here means this
  // period's entry is in — a weekly weigh-in done on Monday counts all week.
  const checkedIn = useMemo(
    () => [...checkIns.values()].filter((c) => c.loggedThisPeriod).length,
    [checkIns],
  );

  const due = useMemo(
    () =>
      trackers
        .map((tracker, index) => ({ tracker, state: checkIns.get(tracker.id)!, index }))
        .filter(({ state }) => state.due)
        .sort((a, b) => Number(b.state.overdue) - Number(a.state.overdue) || a.index - b.index),
    [trackers, checkIns],
  );

  if (schedule && openCategoryId && schedule.categories.some((c) => c.id === openCategoryId)) {
    return (
      <div className={`px-4 lg:pb-10 lg:pt-6 ${phoneShell ? "pb-8 pt-2" : "py-6"}`}>
        <div className="mx-auto w-full max-w-[900px]">
          <CategoryAnalysisView schedule={schedule} categoryId={openCategoryId} onBack={() => setOpenCategoryId(null)} />
        </div>
      </div>
    );
  }

  return (
    <div className={`px-4 lg:pb-10 lg:pt-6 ${phoneShell ? "pb-8 pt-2" : "py-6"}`}>
      <div className="mx-auto w-full max-w-[1500px]">
        {phoneShell ? (
          trackers.length > 0 && (
            <p className="mb-4 text-[13px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">
              {checkedIn} of {trackers.length} checked in
            </p>
          )
        ) : (
          <MainTitleSection
            label="Keep the record honest"
            title="Tracking"
            progressMeta={trackers.length > 0 ? { done: checkedIn, total: trackers.length } : undefined}
            className="mb-6"
          />
        )}

        {categoryRows.length > 0 && (
          <div className={trackers.length > 0 ? "mb-6" : ""}>
            <CategoryRows rows={categoryRows} onOpen={setOpenCategoryId} />
          </div>
        )}

        {trackers.length === 0 ? (
          categoryRows.length > 0 ? null : <EmptyState
            icon={IconChartLine}
            title="Nothing to track yet"
            description="Add a progress tracker to any plan, like weight, distance or a score. It shows up here when a check-in is due."
            action={{ label: "Go to Plans", onClick: onNavigateToPlans, icon: IconTargetArrow }}
          />
        ) : (
          <div className="flex flex-col gap-6">
            {/* What's waiting on an entry, first — the reason to open this page. */}
            {due.length > 0 && (
              <section data-testid="tracking-due" aria-labelledby="tracking-due-title" className={`${CARD} px-4 py-3`}>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="tracking-due-title" className="text-[15px] font-extrabold text-neutral-950 dark:text-white">
                    Check-ins due
                  </h2>
                  <span className="text-[12px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">{due.length}</span>
                </div>
                <ul className="mt-1 divide-y divide-neutral-100 dark:divide-white/[0.06]">
                  {due.map(({ tracker, state }) => {
                    const last = lastLoggedLabel(state.lastLoggedDate, today);
                    return (
                      <li key={tracker.id} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-bold text-neutral-900 dark:text-white">{tracker.title}</p>
                          <p className="truncate text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
                            <span className={state.overdue ? "font-bold text-rose-700 dark:text-rose-400" : "font-bold text-amber-800 dark:text-amber-300"}>
                              {checkInStatusLabel(state)}
                            </span>
                            {last ? ` · ${last}` : " · Not logged yet"}
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          size="md"
                          onClick={() => { haptic("light"); onOpenAddEntry(tracker); }}
                          aria-label={`Log ${tracker.title}`}
                          icon={<IconPlus size={16} strokeWidth={2.5} />}
                        >
                          Log
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {groups.map((group) => (
              <section key={group.key}>
                <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">
                  {group.title ?? "Other"}
                </h2>
                <div className="grid gap-3 lg:grid-cols-2">
                  {group.stats.map((stat) => (
                    <MetricCard
                      key={stat.tracker.id}
                      stat={stat}
                      checkIn={checkIns.get(stat.tracker.id)!}
                      plan={group.plan}
                      milestoneLink={milestoneByTrackerId?.get(stat.tracker.id)}
                      planned={plannedByTracker.get(stat.tracker.id) ?? null}
                      milestones={milestones}
                      onLog={onLog}
                      onOpenAddEntry={onOpenAddEntry}
                      onDeleteEntry={onDeleteEntry}
                      onSetCadence={onSetCadence}
                      manage={
                        hasPlanPage(plans, stat.tracker)
                          ? null
                          : {
                              goals,
                              onSave: (data) => onUpdateTracker(stat.tracker.id, data),
                              onDelete: () => onDeleteTracker(stat.tracker.id),
                            }
                      }
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
