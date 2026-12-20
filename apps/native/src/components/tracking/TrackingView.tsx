import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import { IconChartLine, IconChevronRight, IconPlus, IconTargetArrow } from '@tabler/icons-react-native';
import type { Goal, MetricEntry, Milestone, Plan, ProgressTracker, Schedule, TrackerCadence } from '@planr/core/lib/scheduleTypes';
import { categorySummaries, summaryText, type CategorySummary } from '@planr/core/lib/categoryAnalysis';
import type { MilestoneState } from '@planr/core/lib/milestoneHealth';
import { plannedTrackerPath, planGap, type PlannedTrackerPath, type PlanGap } from '@planr/core/lib/milestoneTargets';
import { buildTrackerStat, groupTrackerStatsByPlan, type TrackerStat } from '@planr/core/lib/trackerStats';
import { buildCheckIn, type CheckInState } from '@planr/core/lib/trackerCadence';
import { figurePlaces, formatFigure, orderByDue, recentEntries, targetLabel, trackerRowStatus, type TrackingPage } from '@planr/core/lib/trackerDisplay';
import { trackerDirection } from '@planr/core/lib/goalTarget';
import { todayISO } from '@planr/core/lib/dateUtils';
import type { UpdateTrackerInput } from '@planr/core/lib/trackerMutations';
import { haptic } from '../../lib/haptics';
import { CARD } from '../ui/surfaces';
import EmptyState from '../ui/EmptyState';
import { Icon } from '../ui/Icon';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import { Text } from '../ui/Text';
import CategoryAnalysisView from './CategoryAnalysisView';
import TrackerDetail from './TrackerDetail';
import { TONE_CLASS } from './tones';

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
  onUpdateTracker: (trackerId: string, data: UpdateTrackerInput) => void;
  /** Sends the user to Plans, where a tracker is usually created. */
  onNavigateToPlans: () => void;
  /** Every milestone — draws each tracker's planned path and lists what it advances. */
  milestones?: readonly Milestone[];
  /** The whole schedule, for the per-category analysis. Absent = that section is left out. */
  schedule?: Schedule;
  /** Which tracker or category is open; the shell's header shows its name and the way back. */
  page: TrackingPage;
  onPage: (page: TrackingPage) => void;
}

const DIVIDER = 'border-t border-neutral-100 dark:border-white/[0.06]';

/** One tracker, one line: what it is, how it stands, where it is, and a way to log it. */
function TrackerRow({
  stat,
  checkIn,
  gap,
  context,
  goals,
  first,
  onOpen,
  onLog,
}: {
  stat: TrackerStat;
  checkIn: CheckInState;
  gap: PlanGap | null;
  /** The plan's name, only when another tracker has the same title. */
  context: string | null;
  goals: readonly Goal[];
  first: boolean;
  onOpen: () => void;
  onLog: () => void;
}) {
  const { tracker } = stat;
  const unit = tracker.unit?.trim() ?? '';
  const status = trackerRowStatus(stat, checkIn, gap);
  const figure = stat.isDaily ? stat.todayTotal : stat.latestValue;
  const value = figure === null ? null : formatFigure(figure, figurePlaces(stat));
  const target = targetLabel(stat, trackerDirection({ goals }, tracker));
  return (
    <View className={`flex-row items-center gap-3 ${first ? '' : DIVIDER}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[tracker.title, context, status.text, value === null ? 'nothing logged yet' : `${value}${unit ? ` ${unit}` : ''}`, target].filter(Boolean).join(', ')}
        onPress={() => {
          haptic('light');
          onOpen();
        }}
        className="min-h-[68px] min-w-0 flex-1 flex-row items-center gap-3 py-3 active:opacity-60"
      >
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-[16px] font-semibold text-neutral-950 dark:text-white">{tracker.title}</Text>
          <Text numberOfLines={1} className={`mt-0.5 text-[13px] font-medium ${TONE_CLASS[status.tone === 'behind' ? 'quiet' : status.tone]}`}>
            {context ? <Text className="text-neutral-500 dark:text-neutral-400">{`${context} · `}</Text> : null}
            {status.text}
          </Text>
        </View>
        <View className="max-w-[45%] shrink-0 items-end">
          {value !== null && (
            <Text numberOfLines={1} className="text-[16px] font-semibold tabular-nums text-neutral-950 dark:text-white">
              {value}
              {unit ? <Text className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">{` ${unit}`}</Text> : null}
            </Text>
          )}
          {target && <Text numberOfLines={1} className="mt-0.5 text-[13px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{target}</Text>}
        </View>
      </Pressable>
      <IconButton
        label={`Log ${tracker.title}`}
        variant="secondary"
        size="md"
        onPress={() => {
          haptic('light');
          onLog();
        }}
      >
        <Icon icon={IconPlus} size={18} strokeWidth={2.25} className={ICON_BUTTON_TONE.secondary} />
      </IconButton>
    </View>
  );
}

/** The last four weeks per category: its name and one figure; opens the analysis. */
function CategoryRows({ rows, onOpen }: { rows: readonly CategorySummary[]; onOpen: (id: string) => void }) {
  return (
    <View>
      <Text accessibilityRole="header" className="mb-2.5 px-1 text-[15px] font-semibold text-neutral-950 dark:text-white">Last 4 weeks</Text>
      <View className={`${CARD} px-4`}>
        {rows.map((row, i) => (
          <Pressable
            key={row.category.id}
            accessibilityRole="button"
            accessibilityLabel={`${row.category.title}, ${summaryText(row)}`}
            onPress={() => {
              haptic('light');
              onOpen(row.category.id);
            }}
            className={`min-h-[52px] flex-row items-center gap-2 py-2.5 active:opacity-60 ${i > 0 ? DIVIDER : ''}`}
          >
            <Text numberOfLines={1} className="min-w-0 flex-1 text-[15px] font-medium text-neutral-900 dark:text-white">{row.category.title}</Text>
            <Text className="text-[14px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{summaryText(row)}</Text>
            <Icon icon={IconChevronRight} size={16} strokeWidth={2} className="text-neutral-400" />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/**
 * Native port of components/tracking/TrackingView.tsx: every tracker as one
 * row, what's due first, and a page for each. See docs/superpowers/specs/
 * 2026-12-20-lighter-tracking-design.md.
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
  onNavigateToPlans,
  milestones,
  schedule,
  page,
  onPage,
}: TrackingViewProps) {
  const today = todayISO();
  const categoryRows = useMemo(() => (schedule ? categorySummaries(schedule).filter((row) => !row.empty) : []), [schedule]);

  const plannedByTracker = useMemo(() => {
    const map = new Map<string, { path: PlannedTrackerPath; gap: PlanGap | null }>();
    if (!milestones) return map;
    for (const t of trackers) {
      const path = plannedTrackerPath(t, goals, milestones, metricEntries, trackingStart);
      if (path) map.set(t.id, { path, gap: planGap(t, goals, path, metricEntries, today, trackingStart) });
    }
    return map;
  }, [milestones, trackers, goals, metricEntries, today, trackingStart]);

  const rows = useMemo(() => {
    const stats = trackers.map((t) => buildTrackerStat(t, goals, metricEntries, today, trackingStart));
    const all = groupTrackerStatsByPlan(stats, new Map(plans.map((p) => [p.id, p])), goals).flatMap((group) =>
      group.stats.map((stat) => ({
        stat,
        groupTitle: group.title,
        checkIn: buildCheckIn(stat.tracker, metricEntries, today, trackingStart, plans),
      })),
    );
    return orderByDue(all, (row) => row.checkIn);
  }, [trackers, goals, metricEntries, today, trackingStart, plans]);

  const open = page?.kind === 'tracker' ? rows.find((row) => row.stat.tracker.id === page.id) : undefined;
  if (page?.kind === 'tracker' && open) {
    return (
      <View className="px-4 pb-8 pt-3">
        <TrackerDetail
          key={open.stat.tracker.id}
          {...open}
          entries={recentEntries(metricEntries, page.id, trackingStart)}
          milestoneLink={milestoneByTrackerId?.get(page.id)}
          planned={plannedByTracker.get(page.id) ?? null}
          goals={goals}
          editing={!!page.editing}
          onEditingDone={() => onPage({ kind: 'tracker', id: page.id })}
          onLog={onLog}
          onOpenAddEntry={onOpenAddEntry}
          onDeleteEntry={onDeleteEntry}
          onSetCadence={onSetCadence}
          onUpdateTracker={onUpdateTracker}
        />
      </View>
    );
  }
  if (schedule && page?.kind === 'category' && schedule.categories.some((c) => c.id === page.id)) {
    return (
      <View className="px-4 pb-8 pt-3">
        <CategoryAnalysisView schedule={schedule} categoryId={page.id} />
      </View>
    );
  }

  if (rows.length === 0 && categoryRows.length === 0) {
    return (
      <View className="px-4 pb-8 pt-2">
        <EmptyState
          icon={IconChartLine}
          title="Nothing to track yet"
          description="Add a progress tracker to any plan, like weight, distance or a score. It shows up here when a check-in is due."
          action={{ label: 'Go to Plans', onClick: onNavigateToPlans, icon: IconTargetArrow }}
        />
      </View>
    );
  }

  const titles = rows.map((row) => row.stat.tracker.title.trim().toLowerCase());
  return (
    <View className="gap-8 px-4 pb-8 pt-3">
      {rows.length > 0 && (
        <View testID="tracker-list" className={`${CARD} px-4`}>
          {rows.map(({ stat, checkIn, groupTitle }, i) => (
            <TrackerRow
              key={stat.tracker.id}
              stat={stat}
              checkIn={checkIn}
              gap={plannedByTracker.get(stat.tracker.id)?.gap ?? null}
              context={titles.filter((t) => t === titles[i]).length > 1 ? groupTitle : null}
              goals={goals}
              first={i === 0}
              onOpen={() => onPage({ kind: 'tracker', id: stat.tracker.id })}
              onLog={() => onOpenAddEntry(stat.tracker)}
            />
          ))}
        </View>
      )}
      {categoryRows.length > 0 && <CategoryRows rows={categoryRows} onOpen={(id) => onPage({ kind: 'category', id })} />}
    </View>
  );
}
