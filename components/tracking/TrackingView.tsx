"use client";

import { useMemo, useRef } from "react";
import { IconChartLine, IconChevronLeft, IconChevronRight, IconEdit, IconPlus, IconTargetArrow, IconTrash } from "@tabler/icons-react";
import type { Goal, MetricEntry, Milestone, Plan, ProgressTracker, Schedule, TrackerCadence } from "@/lib/useScheduleDB";
import { categorySummaries, summaryText, type CategorySummary } from "@/lib/categoryAnalysis";
import type { MilestoneState } from "@/lib/milestoneHealth";
import { plannedTrackerPath, planGap, type PlannedTrackerPath, type PlanGap } from "@/lib/milestoneTargets";
import { buildTrackerStat, groupTrackerStatsByPlan, type TrackerStat } from "@/lib/trackerStats";
import { buildCheckIn, type CheckInState } from "@/lib/trackerCadence";
import { figurePlaces, formatFigure, orderByDue, recentEntries, targetLabel, trackerRowStatus, type TrackingPage } from "@/lib/trackerDisplay";
import { trackerDirection } from "@/lib/goalTarget";
import { todayISO } from "@/lib/dateUtils";
import type { UpdateTrackerInput } from "@/lib/trackerMutations";
import { haptic } from "@/lib/haptics";
import { CARD } from "@/components/ui/surfaces";
import { MainTitleSection } from "@/components/ui/MainTitleSection";
import EmptyState from "@/components/ui/EmptyState";
import IconButton from "@/components/ui/IconButton";
import CategoryAnalysisView from "@/components/tracking/CategoryAnalysisView";
import TrackerDetail from "@/components/tracking/TrackerDetail";
import { TONE_CLASS } from "@/components/tracking/tones";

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
  onUpdateTracker: (trackerId: string, data: UpdateTrackerInput) => void;
  onDeleteTracker: (trackerId: string) => void;
  /** Sends the user to Plans, where a tracker is usually created. */
  onNavigateToPlans: () => void;
  /** The phone shell's header bar carries the title, the way back, and a tracker's edit and delete. */
  phoneShell?: boolean;
  /**
   * Every milestone — draws each tracker's planned path through its
   * milestones' figures (lib/milestoneTargets.ts) and lists which ones it
   * advances. Absent = neither is shown, as before.
   */
  milestones?: readonly Milestone[];
  /** The whole schedule, for the per-category analysis. Absent = that section is left out. */
  schedule?: Schedule;
  /** Which tracker or category is open. */
  page: TrackingPage;
  onPage: (page: TrackingPage) => void;
}

const ROW_BUTTON =
  "outline-none transition-colors focus-visible:bg-neutral-100 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 dark:focus-visible:bg-white/[0.06] dark:focus-visible:ring-emerald-400";
const ROW_OPEN = "lg:bg-neutral-100/80 dark:lg:bg-white/[0.06]";
const ROW_HOVER = "hover:bg-neutral-50 dark:hover:bg-white/[0.03]";
const DIVIDE = "divide-y divide-neutral-100 dark:divide-white/[0.06]";

/** One tracker, one line: what it is, how it stands, where it is, and a way to log it. */
function TrackerRow({
  stat,
  checkIn,
  gap,
  context,
  goals,
  open,
  onOpen,
  onLog,
}: {
  stat: TrackerStat;
  checkIn: CheckInState;
  gap: PlanGap | null;
  /** The plan's name, only when another tracker has the same title. */
  context: string | null;
  goals: readonly Goal[];
  open: boolean;
  onOpen: () => void;
  onLog: () => void;
}) {
  const { tracker } = stat;
  const unit = tracker.unit?.trim() ?? "";
  const status = trackerRowStatus(stat, checkIn, gap);
  const figure = stat.isDaily ? stat.todayTotal : stat.latestValue;
  const target = targetLabel(stat, trackerDirection({ goals }, tracker));
  return (
    <li className={`flex items-center ${open ? ROW_OPEN : ROW_HOVER}`}>
      <button
        type="button"
        aria-current={open ? "true" : undefined}
        onClick={() => {
          haptic("light");
          onOpen();
        }}
        className={`flex min-h-[68px] min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-3 text-left ${ROW_BUTTON}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-semibold text-neutral-950 dark:text-white">{tracker.title}</span>
          <span className={`mt-0.5 block truncate text-[13px] font-medium ${TONE_CLASS[status.tone === "behind" ? "quiet" : status.tone]}`}>
            {context && <span className="text-neutral-500 dark:text-neutral-400">{context} · </span>}
            {status.text}
          </span>
        </span>
        <span className="max-w-[45%] shrink-0 text-right tabular-nums">
          {figure !== null && (
            <span className="block truncate text-[16px] font-semibold text-neutral-950 dark:text-white">
              {formatFigure(figure, figurePlaces(stat))}
              {unit && <span className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400"> {unit}</span>}
            </span>
          )}
          {target && <span className="mt-0.5 block truncate text-[13px] font-medium text-neutral-500 dark:text-neutral-400">{target}</span>}
        </span>
      </button>
      <IconButton
        label={`Log ${tracker.title}`}
        variant="secondary"
        size="md"
        onClick={() => {
          haptic("light");
          onLog();
        }}
        className="mr-4"
      >
        <IconPlus size={18} strokeWidth={2.25} />
      </IconButton>
    </li>
  );
}

/** The last four weeks per category: its name and one figure; opens the analysis. */
function CategoryRows({ rows, openId, onOpen }: { rows: readonly CategorySummary[]; openId: string | null; onOpen: (id: string) => void }) {
  return (
    <section aria-labelledby="tracking-categories">
      <h2 id="tracking-categories" className="mb-2.5 px-1 text-[15px] font-semibold text-neutral-950 dark:text-white">Last 4 weeks</h2>
      <ul className={`${CARD} ${DIVIDE} overflow-hidden`}>
        {rows.map((row) => (
          <li key={row.category.id}>
            <button
              type="button"
              aria-current={openId === row.category.id ? "true" : undefined}
              onClick={() => {
                haptic("light");
                onOpen(row.category.id);
              }}
              className={`flex min-h-[52px] w-full items-center gap-2 px-4 py-2.5 text-left ${ROW_BUTTON} ${openId === row.category.id ? ROW_OPEN : ROW_HOVER}`}
            >
              <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-neutral-900 dark:text-white">{row.category.title}</span>
              <span className="text-[14px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{summaryText(row)}</span>
              <IconChevronRight size={16} strokeWidth={2} aria-hidden="true" className="text-neutral-400" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Every tracker as one row, what's due first, and a page for each. On a wide
 * screen the page sits beside the list. See docs/superpowers/specs/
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
  onDeleteTracker,
  onNavigateToPlans,
  phoneShell = false,
  milestones,
  schedule,
  page,
  onPage,
}: TrackingViewProps) {
  const today = todayISO();
  const editRef = useRef<HTMLButtonElement>(null);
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

  const category = page?.kind === "category" ? schedule?.categories.find((c) => c.id === page.id) : undefined;
  const picked = page?.kind === "tracker" ? rows.find((row) => row.stat.tracker.id === page.id) : undefined;
  // A wide screen always shows a page: the first one until another is chosen.
  const fallbackCategory = !category && !picked && rows.length === 0 ? categoryRows[0]?.category : undefined;
  const shownCategory = category ?? (phoneShell ? undefined : fallbackCategory);
  const shown = picked ?? (category || phoneShell ? undefined : rows[0]);
  const chosen = !!(category || picked);
  const editing = !!picked && page?.kind === "tracker" && !!page.editing;

  const detail = shown ? (
    <TrackerDetail
      key={shown.stat.tracker.id}
      {...shown}
      entries={recentEntries(metricEntries, shown.stat.tracker.id, trackingStart)}
      milestoneLink={milestoneByTrackerId?.get(shown.stat.tracker.id)}
      planned={plannedByTracker.get(shown.stat.tracker.id) ?? null}
      goals={goals}
      editing={editing}
      onEditingDone={() => {
        onPage({ kind: "tracker", id: shown.stat.tracker.id });
        // The form unmounts; hand focus back to the button that opened it.
        requestAnimationFrame(() => editRef.current?.focus());
      }}
      onLog={onLog}
      onOpenAddEntry={onOpenAddEntry}
      onDeleteEntry={onDeleteEntry}
      onSetCadence={onSetCadence}
      onUpdateTracker={onUpdateTracker}
    />
  ) : shownCategory && schedule ? (
    <CategoryAnalysisView key={shownCategory.id} schedule={schedule} categoryId={shownCategory.id} />
  ) : null;

  if (phoneShell && chosen) return <div className="px-4 pb-8 pt-3">{detail}</div>;

  const titles = rows.map((row) => row.stat.tracker.title.trim().toLowerCase());
  const list = (
    <div className="flex flex-col gap-8">
      {rows.length > 0 && (
        <ul data-testid="tracker-list" aria-label="Trackers" className={`${CARD} ${DIVIDE} overflow-hidden`}>
          {rows.map(({ stat, checkIn, groupTitle }, i) => (
            <TrackerRow
              key={stat.tracker.id}
              stat={stat}
              checkIn={checkIn}
              gap={plannedByTracker.get(stat.tracker.id)?.gap ?? null}
              context={titles.filter((t) => t === titles[i]).length > 1 ? groupTitle : null}
              goals={goals}
              open={shown?.stat.tracker.id === stat.tracker.id}
              onOpen={() => onPage({ kind: "tracker", id: stat.tracker.id })}
              onLog={() => onOpenAddEntry(stat.tracker)}
            />
          ))}
        </ul>
      )}
      {categoryRows.length > 0 && <CategoryRows rows={categoryRows} openId={shownCategory?.id ?? null} onOpen={(id) => onPage({ kind: "category", id })} />}
    </div>
  );
  const empty = rows.length === 0 && categoryRows.length === 0 && (
    <EmptyState
      icon={IconChartLine}
      title="Nothing to track yet"
      description="Add a progress tracker to any plan, like weight, distance or a score. It shows up here when a check-in is due."
      action={{ label: "Go to Plans", onClick: onNavigateToPlans, icon: IconTargetArrow }}
    />
  );

  if (phoneShell) return <div className="px-4 pb-8 pt-3">{empty || list}</div>;

  const title = shown?.stat.tracker.title ?? shownCategory?.title;
  return (
    <div className="px-4 py-6 lg:pb-10 lg:pt-6">
      <div className="mx-auto w-full max-w-[1180px]">
        <MainTitleSection title="Tracking" className={`mb-6 ${chosen ? "hidden lg:block" : ""}`} />
        {empty || (
          <div className="lg:grid lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start lg:gap-12">
            <div className={chosen ? "hidden lg:block" : ""}>{list}</div>
            <section aria-label={title} className={`min-w-0 lg:max-w-[680px] ${chosen ? "" : "hidden lg:block"}`}>
              <div className="mb-4 flex min-h-11 items-center gap-2 px-1">
                <IconButton label="Back to Tracking" variant="ghost" size="lg" onClick={() => onPage(null)} className="-ml-2 lg:hidden">
                  <IconChevronLeft size={20} strokeWidth={2} />
                </IconButton>
                <h2 className="min-w-0 flex-1 truncate text-[20px] font-semibold text-neutral-950 dark:text-white">{title}</h2>
                {shown && !editing && (
                  <>
                    <IconButton ref={editRef} label={`Edit ${title}`} variant="ghost" size="lg" onClick={() => onPage({ kind: "tracker", id: shown.stat.tracker.id, editing: true })}>
                      <IconEdit size={18} strokeWidth={2} />
                    </IconButton>
                    <IconButton label={`Delete ${title}`} variant="destructive" size="lg" onClick={() => onDeleteTracker(shown.stat.tracker.id)}>
                      <IconTrash size={18} strokeWidth={2} />
                    </IconButton>
                  </>
                )}
              </div>
              {detail}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
