import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { IconChartLine, IconChevronRight, IconChevronDown, IconChevronUp, IconEdit, IconFlag3, IconPlus, IconTargetArrow, IconTrash } from '@tabler/icons-react-native';
import type { Goal, MetricEntry, Milestone, Plan, ProgressTracker, Schedule, TrackerCadence } from '@planr/core/lib/scheduleTypes';
import { categorySummaries, formatDelta, type CategorySummary } from '@planr/core/lib/categoryAnalysis';
import { accentStyles } from '@planr/core/lib/colorSystem';
import { iconGlyph } from '../SectionIcons';
import CategoryAnalysisView from './CategoryAnalysisView';
import type { MilestoneState } from '@planr/core/lib/milestoneHealth';
import { paceNarrative } from '@planr/core/lib/paceModel';
import { buildTrackerStat, groupTrackerStatsByPlan, trackerRampTone, type TrackerStat } from '@planr/core/lib/trackerStats';
import { plannedTrackerPath, planGap, type PlannedTrackerPath, type PlanGap } from '@planr/core/lib/milestoneTargets';
import { buildCheckIn, checkInRecordLabel, checkInStatusLabel, nextCheckInLabel, type CheckInState } from '@planr/core/lib/trackerCadence';
import { quickAmountsForUnit } from '@planr/core/lib/quickAmounts';
import { todayISO } from '@planr/core/lib/dateUtils';
import { hasPlanPage } from '@planr/core/lib/goalTarget';
import type { UpdateTrackerInput } from '@planr/core/lib/trackerMutations';
import TrackerEditForm from '../plan/TrackerEditForm';
import { haptic } from '../../lib/haptics';
import { CARD } from '../ui/surfaces';
import EmptyState from '../ui/EmptyState';
import TrendChange from '../ui/TrendChange';
import HealthBadge from '../ui/HealthBadge';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import ProgressChart from '../ProgressChart';
import { CadenceSelect } from './CadencePicker';
import Button, { BUTTON_TEXT } from '../ui/Button';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';

const RING_SIZE = 44;
const RING_STROKE = 4;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** The ring's stroke classes from the web, as the raw colors SVG needs. */
const RING_STROKES = {
  light: { onTrack: '#00A63E', atRisk: '#D97706', behind: '#F43F5E', track: '#E5E5E5' },
  dark: { onTrack: '#2FD46E', atRisk: '#FBBF24', behind: '#FB7185', track: 'rgba(255,255,255,0.10)' },
} as const;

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
   * live health/pace already computed by the caller from the same
   * calculateMilestoneState calls the Plan's milestone view uses.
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
  /** Every milestone — draws each tracker's planned path and lists what it advances. */
  milestones?: readonly Milestone[];
  /** Link/unlink a tracker to a milestone from its card. Absent = read-only. */
  /** The whole schedule, for the per-category analysis. Absent = that section is left out. */
  schedule?: Schedule;
}

const KIND_LABEL: Record<CategorySummary['kind'], string> = { strength: 'Weights', cardio: 'Cardio', general: 'Consistency' };

/** One row per category: its headline number over the last four weeks; opens the analysis. */
function CategoryRows({ rows, onOpen }: { rows: readonly CategorySummary[]; onOpen: (id: string) => void }) {
  return (
    <View>
      <Text accessibilityRole="header" className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">
        By category
      </Text>
      <View className={`${CARD} px-2`}>
        {rows.map((row, i) => {
          const accent = accentStyles(row.category.color);
          const delta = formatDelta(row.delta, row.kind === 'general');
          return (
            <Pressable
              key={row.category.id}
              accessibilityRole="button"
              accessibilityLabel={`${row.category.title}, ${KIND_LABEL[row.kind]}, ${row.empty ? 'nothing logged yet' : `${row.label} ${row.headline}${delta ? `, ${delta}` : ''}`}`}
              onPress={() => { haptic('light'); onOpen(row.category.id); }}
              className={`min-h-[56px] flex-row items-center gap-3 rounded-xl px-2 py-2.5 active:bg-neutral-50 dark:active:bg-white/[0.04] ${i > 0 ? 'border-t border-neutral-100 dark:border-white/[0.06]' : ''}`}
            >
              <View className={`h-9 w-9 items-center justify-center rounded-xl ${accent.tint}`}>
                <Icon icon={iconGlyph(row.category.icon)} size={17} strokeWidth={2} className={accent.icon} />
              </View>
              <View className="min-w-0 flex-1">
                <Text numberOfLines={1} className="text-[14px] font-bold text-neutral-900 dark:text-white">{row.category.title}</Text>
                <Text numberOfLines={1} className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
                  {KIND_LABEL[row.kind]} · {row.empty ? 'Nothing logged yet' : row.label}
                </Text>
              </View>
              {!row.empty && (
                <View className="items-end">
                  <Text className="text-[15px] font-extrabold text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>{row.headline}</Text>
                  {delta && (
                    <Text className={`text-[12px] font-bold ${(row.delta ?? 0) > 0 ? 'text-green-700 dark:text-green-400' : 'text-neutral-500 dark:text-neutral-400'}`}>{delta}</Text>
                  )}
                </View>
              )}
              <Icon icon={IconChevronRight} size={18} strokeWidth={2} className="text-neutral-400" />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** "1.5" not "1.50", "500" not "500.0" — values are user-typed, not currency. */
function fmt(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * The day's progress as a ring, on the status ramp — a 44px stroke-dasharray
 * ring with a tabular-nums centre. Never decorative: a tracker with no target
 * doesn't get one.
 */
function TargetRing({ percent, met }: { percent: number; met: boolean }) {
  const { colorScheme } = useColorScheme();
  const palette = RING_STROKES[colorScheme === 'dark' ? 'dark' : 'light'];
  const tone = trackerRampTone(percent);
  const stroke = met || tone === 'on-track' ? palette.onTrack : tone === 'at-risk' ? palette.atRisk : palette.behind;

  return (
    <View className="relative shrink-0" style={{ width: RING_SIZE, height: RING_SIZE }}>
      <Svg width={RING_SIZE} height={RING_SIZE} style={{ transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_RADIUS} fill="none" strokeWidth={RING_STROKE} stroke={palette.track} />
        <Circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={RING_RADIUS}
          fill="none"
          strokeWidth={RING_STROKE}
          strokeLinecap="round"
          strokeDasharray={`${(percent / 100) * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
          stroke={stroke}
        />
      </Svg>
      <View className="absolute inset-0 items-center justify-center">
        <Text className="text-[11px] font-extrabold tabular-nums text-neutral-900 dark:text-white">{Math.round(percent)}</Text>
      </View>
    </View>
  );
}

/** "Last logged 9 days ago" — how long the record has been quiet. */
function lastLoggedLabel(lastDate: string | null, todayISO: string): string | null {
  if (!lastDate) return null;
  const days = Math.round((new Date(`${todayISO}T00:00:00`).getTime() - new Date(`${lastDate}T00:00:00`).getTime()) / 86_400_000);
  if (days <= 0) return 'Last logged today';
  if (days === 1) return 'Last logged yesterday';
  return `Last logged ${days} days ago`;
}

/**
 * The tracker's rhythm, in one line: how often, whether this period's entry
 * is in, when the next is wanted, and the honest record behind it.
 */
function CheckInRow({ state, trackerTitle, onSetCadence }: { state: CheckInState; trackerTitle: string; onSetCadence: (cadence: TrackerCadence) => void }) {
  const record = checkInRecordLabel(state);
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between gap-3">
        <Text
          numberOfLines={1}
          className={`min-w-0 flex-1 text-[13px] font-bold ${
            state.overdue ? 'text-rose-700 dark:text-rose-400' : state.due ? 'text-amber-800 dark:text-amber-300' : state.paused ? 'text-neutral-600 dark:text-neutral-300' : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {checkInStatusLabel(state)}
          {!state.due && !state.paused && <Text className="font-semibold text-neutral-500 dark:text-neutral-400"> · next {nextCheckInLabel(state)}</Text>}
        </Text>
        {/* The last few periods, oldest first. Hollow before first use. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="shrink-0 flex-row items-center gap-1">
          {state.history.map((period) => (
            <View
              key={period.start}
              className={`h-2 w-2 rounded-full ${
                period.logged === null ? 'border border-neutral-300 dark:border-white/[0.15]' : period.logged ? 'bg-green-500' : 'bg-neutral-200 dark:bg-white/10'
              }`}
            />
          ))}
        </View>
      </View>
      <View className="flex-row items-center gap-3">
        <CadenceSelect value={state.cadence} onChange={onSetCadence} trackerTitle={trackerTitle} />
        {record && (
          <Text className="min-w-0 flex-1 text-[12px] font-medium leading-snug text-neutral-500 dark:text-neutral-400">
            {record}
            {state.streak >= 2 ? ` · ${state.streak} in a row` : ''}
          </Text>
        )}
      </View>
    </View>
  );
}

function MetricCard({
  stat,
  checkIn,
  plan,
  milestoneLink,
  planned,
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
  onLog: TrackingViewProps['onLog'];
  onOpenAddEntry: TrackingViewProps['onOpenAddEntry'];
  onDeleteEntry: TrackingViewProps['onDeleteEntry'];
  onSetCadence: TrackingViewProps['onSetCadence'];
  /** Edit and delete, for a tracker that has no plan page for them. */
  manage: { goals: readonly Goal[]; onSave: (data: UpdateTrackerInput) => void; onDelete: () => void } | null;
}) {
  const { tracker } = stat;
  const unit = tracker.unit?.trim() ?? '';
  const presets = quickAmountsForUnit(tracker.unit);
  const todaysEntries = stat.todayEntries;
  const chartColor = plan?.color ?? 'cyan';

  /**
   * ProgressChart plots MetricEntry-shaped rows, so the daily totals are
   * adapted rather than the chart being taught a second input shape. A daily
   * metric's reference is a flat line at its target; a point-in-time metric
   * slopes from where it began to where it is going. Null when there is
   * neither data nor a target.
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
    const startingValue = stat.overallTarget !== null && stat.startingValue !== null ? stat.startingValue : undefined;
    if (entries.length === 0 && startingValue === undefined && !planned) return null;
    return { entries, goalValue: stat.overallTarget ?? undefined, startingValue };
  }, [stat, tracker, planned]);

  const pace = milestoneLink ? paceNarrative(milestoneLink.state.paceGap) : null;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const gap = stat.isDaily ? null : (planned?.gap ?? null);

  return (
    <View className={`${CARD} px-5 py-4`}>
      <View className="flex-row items-center gap-3">
        {stat.isDaily && stat.percent !== null && <TargetRing percent={stat.percent} met={stat.metToday} />}

        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-[15px] font-extrabold text-neutral-900 dark:text-white">{tracker.title}</Text>

          {/* One line: where it is, where it's going, and the single verdict —
              the gap to the plan's path when there is one, otherwise the trend. */}
          <View className="mt-0.5 flex-row flex-wrap items-center">
            <Text className="text-[13px] font-bold tabular-nums text-neutral-600 dark:text-neutral-300">
              {stat.isDaily ? (
                <>
                  {fmt(stat.todayTotal)} <Text className="text-neutral-500 dark:text-neutral-400">/ {fmt(stat.targetValue!)}</Text>
                  {unit ? <Text className="text-neutral-500 dark:text-neutral-400"> {unit}</Text> : null}
                </>
              ) : stat.latestValue !== null ? (
                <>
                  {fmt(stat.latestValue)}
                  {unit ? <Text className="text-neutral-500 dark:text-neutral-400"> {unit}</Text> : null}
                  {stat.targetValue !== null && <Text className="text-neutral-500 dark:text-neutral-400"> → {fmt(stat.targetValue)}</Text>}
                </>
              ) : (
                <Text className="font-semibold text-neutral-500 dark:text-neutral-400">Nothing logged yet</Text>
              )}
              {gap ? (
                <Text testID="tracker-plan-gap">
                  <Text className="text-neutral-500 dark:text-neutral-400"> · </Text>
                  {gap.delta === 0 ? (
                    <Text className="text-emerald-700 dark:text-emerald-400">on plan</Text>
                  ) : (
                    <Text className={gap.ahead ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-300'}>
                      {fmt(Math.abs(gap.delta))}{unit ? ` ${unit}` : ''} {gap.ahead ? 'ahead' : 'behind'}
                    </Text>
                  )}
                </Text>
              ) : null}
            </Text>
            {!gap && stat.trend && stat.trend.pct !== null && stat.trend.direction !== 'neutral' ? (
              <>
                <Text className="text-[13px] font-bold text-neutral-500 dark:text-neutral-400"> · </Text>
                <TrendChange direction={stat.trend.direction} state={stat.trend.state} pct={stat.trend.pct} />
              </>
            ) : null}
          </View>
        </View>

        {/* Always present: the one way in for any value, on any date. */}
        <Button
          variant="secondary"
          size="sm"
          accessibilityLabel={`Log a value for ${tracker.title}`}
          onPress={() => {
            haptic('light');
            onOpenAddEntry(tracker);
          }}
          icon={<Icon icon={IconPlus} size={15} strokeWidth={2.5} className={BUTTON_TEXT.secondary} />}
        >
          Log
        </Button>
      </View>

      {/* What this number is for — the same "success metric" relationship the
          Plan's milestone view shows. The plan is the section heading above. */}
      {milestoneLink && (
        <View className="mt-2 flex-row items-center gap-1.5">
          <Icon icon={IconFlag3} size={14} strokeWidth={2} className="shrink-0 text-neutral-500 dark:text-neutral-400" />
          <Text numberOfLines={1} className="min-w-0 shrink text-[13px] font-semibold text-neutral-600 dark:text-neutral-300">
            {milestoneLink.milestone.title}
          </Text>
          <HealthBadge health={milestoneLink.state.health} />
        </View>
      )}

      {/* The chart stays out in the open: a tracker's whole point is the shape
          of the line. Points are daily totals. */}
      {chart && (
        <View className="mt-3">
          <ProgressChart
            bare
            entries={chart.entries}
            color={chartColor}
            metric={{ name: tracker.title, unit }}
            goalValue={chart.goalValue}
            startingValue={chart.startingValue}
            plannedPath={stat.isDaily ? undefined : planned?.path.points}
          />
        </View>
      )}

      {/* One-tap logging, for units with a preset table. */}
      {presets.length > 0 && (
        <View className="mt-3 flex-row flex-wrap items-center gap-2">
          {presets.map((amount) => (
            <Button
              key={amount}
              variant="secondary"
              size="sm"
              accessibilityLabel={`Log ${fmt(amount)}${unit ? ` ${unit}` : ''} of ${tracker.title}`}
              onPress={() => {
                haptic('light');
                onLog(tracker.id, tracker.planId, amount);
              }}
              className="min-w-[56px]"
              textClassName="tabular-nums"
            >
              {`+${fmt(amount)}`}
            </Button>
          ))}
        </View>
      )}

      <Button
        variant="ghost"
        size="sm"
        accessibilityState={{ expanded: detailsOpen }}
        onPress={() => {
          haptic('light');
          setDetailsOpen((open) => !open);
        }}
        trailingIcon={<Icon icon={detailsOpen ? IconChevronUp : IconChevronDown} size={15} strokeWidth={2.2} className={BUTTON_TEXT.ghost} />}
        className="-ml-3.5 mt-2 self-start"
      >
        Details
      </Button>

      {/* Everything that's about managing the tracker rather than reading it. */}
      {detailsOpen && (
        <View className="mt-2 gap-3 border-t border-neutral-100 pt-3 dark:border-white/[0.06]">
          <CheckInRow state={checkIn} trackerTitle={tracker.title} onSetCadence={(cadence) => onSetCadence(tracker.id, cadence)} />

          {/* Silent when the trend is too scattered to quote. */}
          {pace && <Text className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">{pace}</Text>}


          {todaysEntries.length > 0 && (
            <View>
              <Text className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">Logged today</Text>
              <View className="mt-1 gap-1">
                {todaysEntries.map((entry) => (
                  <View key={entry.id} className="flex-row items-center justify-between gap-2">
                    <Text className="text-[13px] font-bold tabular-nums text-neutral-700 dark:text-neutral-200">
                      {fmt(entry.value)}
                      {unit ? ` ${unit}` : ''}
                    </Text>
                    <IconButton
                      label={`Delete ${fmt(entry.value)}${unit ? ` ${unit}` : ''} entry`}
                      variant="destructive"
                      size="sm"
                      onPress={() => onDeleteEntry(entry.id)}
                    >
                      <Icon icon={IconTrash} size={16} strokeWidth={2} className={ICON_BUTTON_TONE.destructive} />
                    </IconButton>
                  </View>
                ))}
              </View>
            </View>
          )}

          {manage && (editing ? (
            <TrackerEditForm
              tracker={tracker}
              goals={manage.goals}
              onSave={(data) => {
                manage.onSave(data);
                setEditing(false);
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <View className="flex-row flex-wrap gap-2">
              <Button
                variant="secondary"
                size="md"
                accessibilityLabel={`Edit ${tracker.title}`}
                onPress={() => setEditing(true)}
                icon={<Icon icon={IconEdit} size={16} strokeWidth={2} className={BUTTON_TEXT.secondary} />}
              >
                Edit
              </Button>
              <Button
                variant="destructiveSecondary"
                size="md"
                accessibilityLabel={`Delete ${tracker.title}`}
                onPress={manage.onDelete}
                icon={<Icon icon={IconTrash} size={16} strokeWidth={2} className={BUTTON_TEXT.destructiveSecondary} />}
              >
                Delete
              </Button>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * Native port of components/tracking/TrackingView.tsx — every metric at once,
 * grouped by the plan it serves, or by its goal: targets visible, one tap to record, history
 * second.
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
  const checkedIn = useMemo(() => [...checkIns.values()].filter((c) => c.loggedThisPeriod).length, [checkIns]);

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
      <View className="px-4 pb-8 pt-2">
        <CategoryAnalysisView schedule={schedule} categoryId={openCategoryId} onBack={() => setOpenCategoryId(null)} />
      </View>
    );
  }

  return (
    <View className="px-4 pb-8 pt-2">
      {/* No page title: the header bar and the tab already say "Tracking". */}
      {trackers.length > 0 && (
        <Text className="mb-4 text-[13px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">
          {checkedIn} of {trackers.length} checked in
        </Text>
      )}

      {categoryRows.length > 0 && (
        <View className={trackers.length > 0 ? 'mb-6' : ''}>
          <CategoryRows rows={categoryRows} onOpen={setOpenCategoryId} />
        </View>
      )}

      {trackers.length === 0 ? (
        categoryRows.length > 0 ? null : <EmptyState
          icon={IconChartLine}
          title="Nothing to track yet"
          description="Add a progress tracker to any plan, like weight, distance or a score. It shows up here when a check-in is due."
          action={{ label: 'Go to Plans', onClick: onNavigateToPlans, icon: IconTargetArrow }}
        />
      ) : (
        <View className="gap-6">
          {/* What's waiting on an entry, first — the reason to open this page. */}
          {due.length > 0 && (
            <View testID="tracking-due" className={`${CARD} px-4 py-3`}>
              <View className="flex-row items-baseline justify-between gap-3">
                <Text accessibilityRole="header" className="text-[15px] font-extrabold text-neutral-950 dark:text-white">
                  Check-ins due
                </Text>
                <Text className="text-[12px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">{due.length}</Text>
              </View>
              <View className="mt-1">
                {due.map(({ tracker, state }, i) => {
                  const last = lastLoggedLabel(state.lastLoggedDate, today);
                  return (
                    <View key={tracker.id} className={`flex-row items-center gap-3 py-2.5 ${i > 0 ? 'border-t border-neutral-100 dark:border-white/[0.06]' : ''}`}>
                      <View className="min-w-0 flex-1">
                        <Text numberOfLines={1} className="text-[14px] font-bold text-neutral-900 dark:text-white">
                          {tracker.title}
                        </Text>
                        <Text numberOfLines={1} className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
                          <Text className={state.overdue ? 'font-bold text-rose-700 dark:text-rose-400' : 'font-bold text-amber-800 dark:text-amber-300'}>
                            {checkInStatusLabel(state)}
                          </Text>
                          {last ? ` · ${last}` : ' · Not logged yet'}
                        </Text>
                      </View>
                      <Button
                        variant="secondary"
                        size="md"
                        accessibilityLabel={`Log ${tracker.title}`}
                        onPress={() => {
                          haptic('light');
                          onOpenAddEntry(tracker);
                        }}
                        icon={<Icon icon={IconPlus} size={16} strokeWidth={2.5} className={BUTTON_TEXT.secondary} />}
                      >
                        Log
                      </Button>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {groups.map((group) => (
            <View key={group.key}>
              <Text accessibilityRole="header" className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">
                {group.title ?? 'Other'}
              </Text>
              <View className="gap-3">
                {group.stats.map((stat) => (
                  <MetricCard
                    key={stat.tracker.id}
                    stat={stat}
                    checkIn={checkIns.get(stat.tracker.id)!}
                    plan={group.plan}
                    milestoneLink={milestoneByTrackerId?.get(stat.tracker.id)}
                    planned={plannedByTracker.get(stat.tracker.id) ?? null}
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
              </View>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
