import { useDeferredValue, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { localISODate } from '@planr/core/lib/dateUtils';
import { categorySummaries, formatDelta, weekStartOf } from '@planr/core/lib/categoryAnalysis';
import { analyzeExecution } from '@planr/core/lib/intelligence/patterns';
import { buildProgressFacts, templateSummary } from '@planr/core/lib/intelligence/progressFacts';
import { WEEKLY_REVIEW_PROMPT, buildNoteUserMessage, templateWeeklyReview, weeklyReviewFacts } from '@planr/core/lib/intelligence/categoryFacts';
import { useReworkedNote } from '../../lib/ai/onDeviceAI';
import { storage } from '../../storage/mmkv';
import { haptic } from '../../lib/haptics';
import OnDeviceLabel from '../intelligence/OnDeviceLabel';
import { CARD } from '../ui/surfaces';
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
 * The weekend's look back: how the week went and how each category moved,
 * worded by Apple's on-device model when it's ready and checked against the
 * same figures, else the plain template. Reads only; the fixes stay on the
 * Insights card below, where they can be reviewed and undone.
 */
export default function WeeklyReviewCard({ schedule, onOpenTracking }: { schedule: Schedule; onOpenTracking: () => void }) {
  const now = new Date();
  const week = reviewWeek(now);
  const [dismissed, setDismissed] = useState(() => storage.getString(DISMISSED_KEY) === week);

  const deferred = useDeferredValue(schedule);
  const report = useMemo(() => analyzeExecution(deferred), [deferred]);
  const progress = useMemo(() => buildProgressFacts(report, deferred), [report, deferred]);
  const summaries = useMemo(() => categorySummaries(deferred), [deferred]);
  const showing = !dismissed && isReviewTime(now);
  // Off-days and after Done: no signal, so the model is never asked for a review nobody sees.
  const facts = useMemo(() => {
    const f = weeklyReviewFacts(summaries, progress);
    return showing ? f : { ...f, hasSignal: false };
  }, [summaries, progress, showing]);
  const template = useMemo(() => templateWeeklyReview(summaries, progress, templateSummary(progress, report)), [summaries, progress, report]);
  const note = useReworkedNote({
    cacheKey: `weekly:${week}`,
    template,
    facts,
    instructions: WEEKLY_REVIEW_PROMPT,
    prompt: buildNoteUserMessage(facts, 'Write the weekly review:'),
    maxTokens: 260,
  });

  if (!showing || !facts.hasSignal) return null;
  const moved = summaries.filter((s) => !s.empty && s.delta !== null && s.delta !== 0).slice(0, 4);

  return (
    <View testID="weekly-review" className={`${CARD} p-4`}>
      <Text accessibilityRole="header" className="text-[16px] font-bold text-neutral-950 dark:text-white">
        Your week in review
      </Text>
      {note.onDevice ? <OnDeviceLabel /> : null}
      <Text className="mt-2 text-[14px] font-medium leading-relaxed text-neutral-700 dark:text-neutral-300">{note.text}</Text>

      {moved.length > 0 ? (
        <View className="mt-3 flex-row flex-wrap gap-1.5">
          {moved.map((s) => {
            const d = formatDelta(s.delta, s.kind === 'general');
            const up = (s.delta ?? 0) > 0;
            return (
              <View key={s.category.id} className="flex-row items-center gap-1 rounded-full bg-neutral-100 px-2.5 py-1 dark:bg-white/[0.06]">
                <Text className="text-[12px] font-semibold text-neutral-700 dark:text-neutral-200">{s.category.title}</Text>
                <Text className={`text-[12px] font-bold tabular-nums ${up ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{d}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      <View className="-mx-1 mt-3 flex-row gap-1">
        <Button variant="ghost" size="md" onPress={() => { haptic('light'); onOpenTracking(); }}>
          See categories
        </Button>
        <Button
          variant="ghost"
          size="md"
          onPress={() => {
            haptic('light');
            storage.set(DISMISSED_KEY, week);
            setDismissed(true);
          }}
        >
          Done
        </Button>
      </View>
    </View>
  );
}
