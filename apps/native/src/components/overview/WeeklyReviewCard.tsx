import { useDeferredValue, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { localISODate } from '@planr/core/lib/dateUtils';
import { categorySummaries, formatDelta, weekStartOf, type CategorySummary } from '@planr/core/lib/categoryAnalysis';
import { analyzeExecution } from '@planr/core/lib/intelligence/patterns';
import { buildProgressFacts, templateSummary } from '@planr/core/lib/intelligence/progressFacts';
import { WEEKLY_REVIEW_PROMPT, buildNoteUserMessage, templateWeeklyReview, weeklyReviewFacts } from '@planr/core/lib/intelligence/categoryFacts';
import { useOnDeviceAI, useReworkedNote, type AIAvailability } from '../../lib/ai/onDeviceAI';
import { storage } from '../../storage/mmkv';
import { haptic } from '../../lib/haptics';
import { Text } from '../ui/Text';
import Button from '../ui/Button';

const DISMISSED_KEY = 'planr:weekly-review:dismissed';

/** Saturday through Monday: the week is (nearly) done and the next one is starting. */
export function isReviewTime(now: Date): boolean {
  const d = now.getDay();
  return d === 6 || d === 0 || d === 1;
}

/** The week a review on this day is about: Saturday and Sunday look at this week, Monday at the last. */
function reviewWeek(now: Date): string {
  const today = localISODate(now);
  const monday = weekStartOf(today);
  if (now.getDay() !== 1) return monday;
  const d = new Date(`${monday}T12:00:00`);
  d.setDate(d.getDate() - 7);
  return localISODate(d);
}

/**
 * Whether this iPhone can run Apple's on-device model at all. Older iPhones
 * (no Apple Intelligence) and iOS before 26 can't; null means not known yet.
 * Apple Intelligence that is merely off or still downloading still counts:
 * the review shows its template wording until the model is there.
 */
export function canRunOnDeviceModel(availability: AIAvailability | null): boolean {
  return availability !== null && availability !== 'notEligible' && availability !== 'unsupportedOS';
}

export interface WeeklyReview {
  /** True on review days, until Done, when there's something to say. */
  showing: boolean;
  text: string;
  onDevice: boolean;
  moved: CategorySummary[];
  dismiss: () => void;
}

/**
 * The weekend's look back: how the week went and how each category moved,
 * worded by Apple's on-device model when it's ready and checked against the
 * same figures, else the plain template. Only on iPhones that can run the
 * model; older ones keep the basic weekly read. It takes the place of the weekly
 * read's daily note on Overview (InsightsCard), so the week is described once.
 */
export function useWeeklyReview(schedule: Schedule): WeeklyReview {
  const now = new Date();
  const week = reviewWeek(now);
  const [dismissed, setDismissed] = useState(() => storage.getString(DISMISSED_KEY) === week);
  // Phones without the on-device model keep the basic weekly read all week.
  const capable = canRunOnDeviceModel(useOnDeviceAI().availability);

  const deferred = useDeferredValue(schedule);
  const report = useMemo(() => analyzeExecution(deferred), [deferred]);
  const progress = useMemo(() => buildProgressFacts(report, deferred), [report, deferred]);
  const summaries = useMemo(() => categorySummaries(deferred), [deferred]);
  const active = capable && !dismissed && isReviewTime(now);
  // Off-days and after Done: no signal, so the model is never asked for a review nobody sees.
  const facts = useMemo(() => {
    const f = weeklyReviewFacts(summaries, progress);
    return active ? f : { ...f, hasSignal: false };
  }, [summaries, progress, active]);
  const template = useMemo(() => templateWeeklyReview(summaries, progress, templateSummary(progress, report)), [summaries, progress, report]);
  const note = useReworkedNote({
    cacheKey: `weekly:${week}`,
    template,
    facts,
    instructions: WEEKLY_REVIEW_PROMPT,
    prompt: buildNoteUserMessage(facts, 'Write the weekly review:'),
    maxTokens: 260,
  });

  return {
    showing: active && facts.hasSignal,
    text: note.text,
    onDevice: note.onDevice,
    moved: summaries.filter((s) => !s.empty && s.delta !== null && s.delta !== 0).slice(0, 4),
    dismiss: () => {
      storage.set(DISMISSED_KEY, week);
      setDismissed(true);
    },
  };
}

/** The category chips and actions under the review's note. */
export function WeeklyReviewExtras({ review, onOpenTracking }: { review: WeeklyReview; onOpenTracking?: () => void }) {
  return (
    <View testID="weekly-review">
      {review.moved.length > 0 ? (
        <View className="mt-3 flex-row flex-wrap gap-1.5">
          {review.moved.map((s) => {
            const d = formatDelta(s.delta, s.kind === 'general');
            const up = (s.delta ?? 0) > 0;
            return (
              <View key={s.category.id} className="flex-row items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-1 dark:bg-white/[0.06]">
                <Text className="text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">{s.category.title}</Text>
                <Text className={`text-[13px] font-bold tabular-nums ${up ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{d}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      <View className="-mx-3.5 mt-2 flex-row gap-1">
        {onOpenTracking ? (
          <Button variant="ghost" size="md" onPress={() => { haptic('light'); onOpenTracking(); }}>
            See categories
          </Button>
        ) : null}
        <Button variant="ghost" size="md" onPress={() => { haptic('light'); review.dismiss(); }}>
          Done
        </Button>
      </View>
    </View>
  );
}
