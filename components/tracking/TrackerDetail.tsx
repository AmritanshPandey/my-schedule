"use client";

import { useState, type ReactNode } from "react";
import { IconChevronDown, IconPlus, IconTrash } from "@tabler/icons-react";
import type { Goal, MetricEntry, Milestone, ProgressTracker, TrackerCadence } from "@/lib/useScheduleDB";
import type { MilestoneState } from "@/lib/milestoneHealth";
import type { PlannedTrackerPath, PlanGap } from "@/lib/milestoneTargets";
import type { UpdateTrackerInput } from "@/lib/trackerMutations";
import { formatDateShort } from "@/lib/dateUtils";
import { trackerDirection } from "@/lib/goalTarget";
import { paceNarrative } from "@/lib/paceModel";
import { quickAmountsForUnit } from "@/lib/quickAmounts";
import { checkInRecordLabel, checkInStatusLabel, type CheckInState } from "@/lib/trackerCadence";
import { figurePlaces, formatFigure, targetLabel, trackerVerdict } from "@/lib/trackerDisplay";
import type { TrackerStat } from "@/lib/trackerStats";
import { haptic } from "@/lib/haptics";
import TrackerEditForm from "@/components/plan/TrackerEditForm";
import Button, { BUTTON_FOCUS_RING } from "@/components/ui/Button";
import { healthFromMilestone } from "@/lib/health";
import HealthBadge from "@/components/ui/HealthBadge";
import IconButton from "@/components/ui/IconButton";
import { CARD } from "@/components/ui/surfaces";
import { CadenceSelect } from "@/components/tracking/CadencePicker";
import TrackerChart from "@/components/tracking/TrackerChart";
import { TONE_CLASS } from "@/components/tracking/tones";

const LABEL = "text-[14px] font-medium text-neutral-500 dark:text-neutral-400";
const VALUE = "text-[14px] font-semibold text-neutral-900 dark:text-white";

function Row({ children }: { children: ReactNode }) {
  return <div className="flex min-h-[52px] items-center gap-3 py-2.5">{children}</div>;
}

/** One tracker: its figure, its line against the plan, Log, then everything about it. */
export default function TrackerDetail({
  stat,
  checkIn,
  entries,
  groupTitle,
  milestoneLink,
  planned,
  goals,
  editing,
  onEditingDone,
  onLog,
  onOpenAddEntry,
  onDeleteEntry,
  onSetCadence,
  onUpdateTracker,
}: {
  stat: TrackerStat;
  checkIn: CheckInState;
  /** Every entry, newest first. */
  entries: readonly MetricEntry[];
  /** The plan or goal it belongs to. */
  groupTitle: string | null;
  milestoneLink?: { milestone: Milestone; state: MilestoneState };
  planned: { path: PlannedTrackerPath; gap: PlanGap | null } | null;
  goals: readonly Goal[];
  editing: boolean;
  onEditingDone: () => void;
  onLog: (trackerId: string, planId: string, value: number) => void;
  onOpenAddEntry: (tracker: ProgressTracker) => void;
  onDeleteEntry: (entryId: string) => void;
  onSetCadence: (trackerId: string, cadence: TrackerCadence) => void;
  onUpdateTracker: (trackerId: string, data: UpdateTrackerInput) => void;
}) {
  const [entriesOpen, setEntriesOpen] = useState(false);
  const { tracker } = stat;

  if (editing) {
    return (
      <TrackerEditForm
        tracker={tracker}
        goals={goals}
        onSave={(data) => {
          onUpdateTracker(tracker.id, data);
          onEditingDone();
        }}
        onCancel={onEditingDone}
      />
    );
  }

  const unit = tracker.unit?.trim() ?? "";
  const places = figurePlaces(stat);
  const figure = stat.isDaily ? stat.todayTotal : stat.latestValue;
  const target = targetLabel(stat, trackerDirection({ goals }, tracker));
  const verdict = trackerVerdict(stat, stat.isDaily ? null : (planned?.gap ?? null));
  const record = checkInRecordLabel(checkIn);
  // A figure already reached says nothing next to a badge that also judges the milestone's work.
  const paceGap = milestoneLink?.state.paceGap ?? null;
  const pace = paceGap && paceGap.remaining > 0 ? paceNarrative(paceGap) : null;
  const presets = quickAmountsForUnit(tracker.unit);

  return (
    <div className="flex flex-col gap-6">
      <div className="px-1">
        {figure === null ? (
          <p className="text-[22px] font-semibold text-neutral-900 dark:text-white">Nothing logged yet</p>
        ) : (
          <p className="readout text-[44px] font-semibold leading-[50px] text-neutral-950 dark:text-white">
            {formatFigure(figure, places)}
            {unit && <span className="text-[18px] font-medium tracking-normal text-neutral-500 dark:text-neutral-400"> {unit}</span>}
          </p>
        )}
        {(target || verdict) && (
          <p className="mt-1 text-[15px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
            {target}
            {target && verdict ? " · " : ""}
            {verdict && <span data-testid="tracker-verdict" className={`font-semibold ${TONE_CLASS[verdict.tone]}`}>{verdict.text}</span>}
          </p>
        )}
      </div>

      <TrackerChart stat={stat} path={stat.isDaily ? null : (planned?.path.points ?? null)} />

      <div className="flex flex-col gap-3 lg:flex-row">
        <Button
          fullWidth
          className="lg:w-auto lg:min-w-40"
          aria-label={`Log a value for ${tracker.title}`}
          onClick={() => {
            haptic("light");
            onOpenAddEntry(tracker);
          }}
          icon={<IconPlus size={18} strokeWidth={2.5} />}
        >
          Log
        </Button>
        {presets.length > 0 && (
          <div className="flex gap-2">
            {presets.map((amount) => (
              <Button
                key={amount}
                variant="secondary"
                size="md"
                aria-label={`Log ${formatFigure(amount)}${unit ? ` ${unit}` : ""} of ${tracker.title}`}
                onClick={() => {
                  haptic("light");
                  onLog(tracker.id, tracker.planId, amount);
                }}
                className="flex-1 tabular-nums lg:h-12 lg:min-w-20"
              >
                +{formatFigure(amount)}
              </Button>
            ))}
          </div>
        )}
      </div>

      <div className={`${CARD} divide-y divide-neutral-100 px-4 dark:divide-white/[0.06]`}>
        <Row>
          <div className="min-w-0 flex-1">
            <p className={LABEL}>Check in</p>
            <p className="mt-0.5 text-[13px] font-medium text-neutral-500 dark:text-neutral-400">
              <span className={checkIn.due ? `font-semibold ${TONE_CLASS[checkIn.overdue ? "overdue" : "due"]}` : ""}>
                {checkIn.paused ? "Paused" : checkInStatusLabel(checkIn)}
              </span>
              {record && checkIn.countedInHistory > 1 ? ` · ${record}` : ""}
            </p>
          </div>
          <CadenceSelect value={checkIn.cadence} onChange={(cadence) => onSetCadence(tracker.id, cadence)} trackerTitle={tracker.title} />
        </Row>
        {groupTitle && (
          <Row>
            <p className={LABEL}>For</p>
            <p className={`min-w-0 flex-1 truncate text-right ${VALUE}`}>{groupTitle}</p>
          </Row>
        )}
        {milestoneLink && (
          <Row>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-3">
                <p className={LABEL}>Milestone</p>
                <p className={`min-w-0 flex-1 truncate text-right ${VALUE}`}>{milestoneLink.milestone.title}</p>
                <HealthBadge health={healthFromMilestone(milestoneLink.state.health)} />
              </div>
              {/* Silent when the trend is too scattered to quote. */}
              {pace && <p className="mt-1.5 text-[13px] font-medium leading-[18px] text-neutral-500 dark:text-neutral-400">{pace}</p>}
            </div>
          </Row>
        )}
        {entries.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={entriesOpen}
              onClick={() => setEntriesOpen((open) => !open)}
              className={`flex min-h-[52px] w-full items-center gap-3 rounded-lg py-2.5 text-left ${BUTTON_FOCUS_RING}`}
            >
              <span className={`flex-1 ${LABEL}`}>Entries</span>
              <span className={`readout ${VALUE}`}>{entries.length}</span>
              <IconChevronDown size={18} strokeWidth={2} aria-hidden="true" className={`text-neutral-400 transition-transform duration-200 motion-reduce:transition-none ${entriesOpen ? "rotate-180" : ""}`} />
            </button>
            {entriesOpen && (
              <ul className="max-h-[440px] divide-y divide-neutral-100 overflow-y-auto border-t border-neutral-100 dark:divide-white/[0.06] dark:border-white/[0.06]">
                {entries.map((entry) => {
                  const reading = `${formatFigure(entry.value)}${unit ? ` ${unit}` : ""}`;
                  return (
                    <li key={entry.id} className="flex min-h-[44px] items-center gap-3">
                      <span className={`flex-1 ${LABEL}`}>{formatDateShort(entry.date)}</span>
                      <span className={`readout ${VALUE}`}>{reading}</span>
                      <IconButton label={`Delete ${reading} on ${formatDateShort(entry.date)}`} variant="destructive" size="sm" onClick={() => onDeleteEntry(entry.id)}>
                        <IconTrash size={16} strokeWidth={2} />
                      </IconButton>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
