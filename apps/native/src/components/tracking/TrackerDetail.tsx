import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { IconChevronDown, IconChevronUp, IconPlus, IconTrash } from '@tabler/icons-react-native';
import type { Goal, MetricEntry, Milestone, ProgressTracker, TrackerCadence } from '@planr/core/lib/scheduleTypes';
import type { MilestoneState } from '@planr/core/lib/milestoneHealth';
import type { PlannedTrackerPath, PlanGap } from '@planr/core/lib/milestoneTargets';
import type { UpdateTrackerInput } from '@planr/core/lib/trackerMutations';
import { formatDateShort } from '@planr/core/lib/dateUtils';
import { trackerDirection } from '@planr/core/lib/goalTarget';
import { paceNarrative } from '@planr/core/lib/paceModel';
import { quickAmountsForUnit } from '@planr/core/lib/quickAmounts';
import { checkInRecordLabel, checkInStatusLabel, type CheckInState } from '@planr/core/lib/trackerCadence';
import { figurePlaces, formatFigure, targetLabel, trackerVerdict } from '@planr/core/lib/trackerDisplay';
import type { TrackerStat } from '@planr/core/lib/trackerStats';
import { haptic } from '../../lib/haptics';
import TrackerEditForm from '../plan/TrackerEditForm';
import Button, { BUTTON_TEXT } from '../ui/Button';
import { healthFromMilestone } from '@planr/core/lib/health';
import HealthBadge from '../ui/HealthBadge';
import { Icon } from '../ui/Icon';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import { CARD } from '../ui/surfaces';
import { Text } from '../ui/Text';
import { CadenceSelect } from './CadencePicker';
import TrackerChart from './TrackerChart';
import { TONE_CLASS } from './tones';

const LABEL = 'text-[14px] font-medium text-neutral-500 dark:text-neutral-400';
const VALUE = 'text-[14px] font-semibold text-neutral-900 dark:text-white';

function Row({ first, children }: { first?: boolean; children: ReactNode }) {
  return <View className={`min-h-[52px] flex-row items-center gap-3 py-2.5 ${first ? '' : 'border-t border-neutral-100 dark:border-white/[0.06]'}`}>{children}</View>;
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

  const unit = tracker.unit?.trim() ?? '';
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
    <View className="gap-6">
      <View className="px-1">
        {figure === null ? (
          <Text className="text-[20px] font-semibold text-neutral-900 dark:text-white">Nothing logged yet</Text>
        ) : (
          <Text className="readout text-[40px] font-semibold leading-[48px] tracking-[-1px] text-neutral-950 dark:text-white">
            {formatFigure(figure, places)}
            {unit ? <Text className="text-[16px] font-medium tracking-normal text-neutral-500 dark:text-neutral-400">{` ${unit}`}</Text> : null}
          </Text>
        )}
        {(target || verdict) && (
          <Text className="mt-1 text-[16px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
            {target}
            {target && verdict ? ' · ' : ''}
            {verdict && <Text testID="tracker-verdict" className={`font-semibold ${TONE_CLASS[verdict.tone]}`}>{verdict.text}</Text>}
          </Text>
        )}
      </View>

      <TrackerChart stat={stat} path={stat.isDaily ? null : (planned?.path.points ?? null)} />

      <View className="gap-3">
        <Button
          fullWidth
          accessibilityLabel={`Log a value for ${tracker.title}`}
          onPress={() => {
            haptic('light');
            onOpenAddEntry(tracker);
          }}
          icon={<Icon icon={IconPlus} size={18} strokeWidth={2.5} className={BUTTON_TEXT.primary} />}
        >
          Log
        </Button>
        {presets.length > 0 && (
          <View className="flex-row gap-2">
            {presets.map((amount) => (
              <Button
                key={amount}
                variant="secondary"
                size="md"
                accessibilityLabel={`Log ${formatFigure(amount)}${unit ? ` ${unit}` : ''} of ${tracker.title}`}
                onPress={() => {
                  haptic('light');
                  onLog(tracker.id, tracker.planId, amount);
                }}
                className="flex-1"
                textClassName="tabular-nums"
              >
                {`+${formatFigure(amount)}`}
              </Button>
            ))}
          </View>
        )}
      </View>

      <View className={`${CARD} px-4`}>
        <Row first>
          <View className="min-w-0 flex-1">
            <Text className={LABEL}>Check in</Text>
            <Text className={`mt-0.5 text-[14px] ${checkIn.due ? `font-semibold ${TONE_CLASS[checkIn.overdue ? 'overdue' : 'due']}` : 'font-medium text-neutral-500 dark:text-neutral-400'}`}>
              {checkIn.paused ? 'Paused' : checkInStatusLabel(checkIn)}
              {record && checkIn.countedInHistory > 1 ? <Text className="font-medium text-neutral-500 dark:text-neutral-400">{` · ${record}`}</Text> : null}
            </Text>
          </View>
          <CadenceSelect value={checkIn.cadence} onChange={(cadence) => onSetCadence(tracker.id, cadence)} trackerTitle={tracker.title} />
        </Row>
        {groupTitle && (
          <Row>
            <Text className={LABEL}>For</Text>
            <Text numberOfLines={1} className={`min-w-0 flex-1 text-right ${VALUE}`}>{groupTitle}</Text>
          </Row>
        )}
        {milestoneLink && (
          <Row>
            <View className="min-w-0 flex-1">
              <View className="flex-row items-center gap-3">
                <Text className={LABEL}>Milestone</Text>
                <Text numberOfLines={1} className={`min-w-0 flex-1 text-right ${VALUE}`}>{milestoneLink.milestone.title}</Text>
                <HealthBadge health={healthFromMilestone(milestoneLink.state.health)} />
              </View>
              {/* Silent when the trend is too scattered to quote. */}
              {pace && <Text className="mt-1.5 text-[14px] font-medium leading-[18px] text-neutral-500 dark:text-neutral-400">{pace}</Text>}
            </View>
          </Row>
        )}
        {entries.length > 0 && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Entries, ${entries.length}`}
              accessibilityState={{ expanded: entriesOpen }}
              onPress={() => {
                haptic('light');
                setEntriesOpen((open) => !open);
              }}
              className="active:opacity-60"
            >
              <Row>
                <Text className={`flex-1 ${LABEL}`}>Entries</Text>
                <Text className={`readout ${VALUE}`}>{entries.length}</Text>
                <Icon icon={entriesOpen ? IconChevronUp : IconChevronDown} size={18} strokeWidth={2} className="text-neutral-400" />
              </Row>
            </Pressable>
            {entriesOpen &&
              entries.map((entry) => {
                const reading = `${formatFigure(entry.value)}${unit ? ` ${unit}` : ''}`;
                return (
                  <View key={entry.id} className="min-h-[44px] flex-row items-center gap-3 border-t border-neutral-100 dark:border-white/[0.06]">
                    <Text className={`flex-1 ${LABEL}`}>{formatDateShort(entry.date)}</Text>
                    <Text className={`readout ${VALUE}`}>{reading}</Text>
                    <IconButton label={`Delete ${reading} on ${formatDateShort(entry.date)}`} variant="destructive" size="sm" onPress={() => onDeleteEntry(entry.id)}>
                      <Icon icon={IconTrash} size={16} strokeWidth={2} className={ICON_BUTTON_TONE.destructive} />
                    </IconButton>
                  </View>
                );
              })}
          </>
        )}
      </View>
    </View>
  );
}
