import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { IconTrophy } from '@tabler/icons-react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import {
  buildCategoryAnalysis,
  formatChartValue,
  formatDelta,
  formatMinutes,
  weekLabel,
  type AnalysisStat,
  type AnalysisWeek,
} from '@planr/core/lib/categoryAnalysis';
import { formatDistance, formatPace } from '@planr/core/lib/sessions';
import { formatDateShort } from '@planr/core/lib/dateUtils';
import { CARD } from '../ui/surfaces';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import ChartHeader from '../ui/ChartHeader';
import SegmentedControl from '../ui/SegmentedControl';
import WeeklyBars from './WeeklyBars';
import CategoryNote from './CategoryNote';

/** Native port of components/tracking/CategoryAnalysisView.tsx. */

const WEEKDAYS: Record<string, string> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
};

const H2 = 'text-[16px] font-semibold text-neutral-950 dark:text-white';
const SUB = 'text-[14px] font-medium text-neutral-500 dark:text-neutral-400';

function Stat({ stat, points }: { stat: AnalysisStat; points: boolean }) {
  const delta = formatDelta(stat.delta, points);
  const up = (stat.delta ?? 0) > 0;
  return (
    <View className="w-1/2 px-3 py-2.5" accessible accessibilityLabel={`${stat.label} ${stat.value}${delta ? `, ${delta} versus before` : ''}`}>
      <Text className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400">{stat.label}</Text>
      <Text numberOfLines={1} className="mt-0.5 text-[20px] font-semibold text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
        {stat.value}
      </Text>
      {delta && (
        <Text className={`text-[12px] font-semibold ${up ? 'text-green-700 dark:text-green-400' : 'text-neutral-500 dark:text-neutral-400'}`}>
          {delta} <Text className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400">vs before</Text>
        </Text>
      )}
    </View>
  );
}

function ConsistencyStrip({ weeks }: { weeks: readonly AnalysisWeek[] }) {
  const total = weeks.reduce((n, w) => n + w.done + w.missed, 0);
  if (total === 0) return null;
  return (
    <View className={`${CARD} px-4 py-3`}>
      <Text accessibilityRole="header" className={H2}>Showed up</Text>
      <View className="mt-2 gap-1.5">
        {weeks.map((w, i) => {
          const resolved = w.done + w.missed;
          const name = i === weeks.length - 1 ? 'This wk' : weekLabel(w.weekStart);
          return (
            <View key={w.weekStart} className="flex-row items-center gap-3" accessible accessibilityLabel={`${name}: ${resolved ? `${w.done} of ${resolved} done` : 'nothing marked'}`}>
              <Text className="w-14 text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">{name}</Text>
              <View className="h-2 flex-1 flex-row overflow-hidden rounded-full bg-neutral-100 dark:bg-white/[0.06]">
                {resolved > 0 && (
                  <>
                    <View className="h-full bg-green-600 dark:bg-green-500" style={{ width: `${(w.done / resolved) * 100}%` }} />
                  </>
                )}
              </View>
              <Text className="w-12 text-right text-[12px] font-semibold text-neutral-700 dark:text-neutral-300" style={{ fontVariant: ['tabular-nums'] }}>
                {resolved ? `${w.done}/${resolved}` : '–'}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export default function CategoryAnalysisView({
  schedule,
  categoryId,
}: {
  schedule: Schedule;
  categoryId: string;
}) {
  const [weeks, setWeeks] = useState<'4' | '12'>('4');
  const analysis = useMemo(
    () => buildCategoryAnalysis({ schedule, categoryId, weeks: Number(weeks) }),
    [schedule, categoryId, weeks],
  );
  if (!analysis) return null;
  const { kind } = analysis;

  return (
    <View className="gap-4">
      <SegmentedControl
        ariaLabel="Period"
        options={[{ value: '4', label: '4 weeks' }, { value: '12', label: '12 weeks' }]}
        value={weeks}
        onChange={setWeeks}
      />

      {analysis.empty ? (
        <View className={`${CARD} items-center px-4 py-8`}>
          <Text className={H2}>Nothing logged yet</Text>
          <Text className="mt-1 text-center text-[14px] text-neutral-500 dark:text-neutral-400">
            {kind === 'strength'
              ? 'Log sets in focus mode and your volume, lifts and records build up here.'
              : kind === 'cardio'
                ? 'Log a run or mark sessions done and distance, time and pace show up here.'
                : 'Mark these tasks done or missed and how often you follow through shows up here.'}
          </Text>
        </View>
      ) : (
        <>
          <CategoryNote analysis={analysis} />
          <View className={`${CARD} flex-row flex-wrap px-1 py-1.5`}>
            {analysis.stats.map((stat) => (
              <Stat key={stat.label} stat={stat} points={stat.label === 'Done rate'} />
            ))}
          </View>

          <View className={`${CARD} px-4 pb-3 pt-3`}>
            <ChartHeader
              label={`${analysis.chart.label} per week`}
              figure={formatChartValue(analysis.weekly[analysis.weekly.length - 1].value, analysis.chart.unit)}
              note="this week"
            />
            <View className="mt-3">
              <WeeklyBars weeks={analysis.weekly} unit={analysis.chart.unit} label={analysis.chart.label} />
            </View>
          </View>

          {kind === 'strength' && analysis.exercises.length > 0 && (
            <View className={`${CARD} px-4 py-3`}>
              <Text accessibilityRole="header" className={H2}>Lifts</Text>
              {analysis.exercises.map((e, i) => {
                const diff = Math.round((e.latest - e.start) * 10) / 10;
                return (
                  <View key={`${e.taskId}~${e.subtaskId}`} className={`flex-row items-center gap-3 py-2.5 ${i > 0 ? 'border-t border-neutral-100 dark:border-white/[0.06]' : ''}`}>
                    <View className="min-w-0 flex-1">
                      <View className="flex-row items-center gap-2">
                        <Text numberOfLines={1} className="shrink text-[14px] font-semibold text-neutral-900 dark:text-white">{e.name}</Text>
                        {e.records > 0 && (
                          <View accessible accessibilityLabel="Personal record" className="flex-row items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 dark:bg-amber-400/15">
                            <Icon icon={IconTrophy} size={12} strokeWidth={2.25} className="text-amber-800 dark:text-amber-300" />
                            <Text className="text-[12px] font-semibold text-amber-800 dark:text-amber-300">{e.records > 1 ? `${e.records} PRs` : 'PR'}</Text>
                          </View>
                        )}
                      </View>
                      <Text numberOfLines={1} className={SUB}>
                        {e.taskTitle} · {e.series.length} {e.series.length === 1 ? 'session' : 'sessions'} · best {e.best} {e.unit}
                      </Text>
                    </View>
                    <View className="items-end">
                      <Text className="text-[16px] font-semibold text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>{e.latest} {e.unit}</Text>
                      {e.series.length > 1 && (
                        <Text className={`text-[12px] font-semibold ${diff > 0 ? 'text-green-700 dark:text-green-400' : 'text-neutral-500 dark:text-neutral-400'}`}>
                          {diff > 0 ? `+${diff}` : diff < 0 ? `−${Math.abs(diff)}` : '±0'} {e.unit}
                        </Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {kind === 'cardio' && analysis.cardio.length > 0 && (
            <View className={`${CARD} px-4 py-3`}>
              <Text accessibilityRole="header" className={H2}>Sessions</Text>
              {analysis.cardio.slice(0, 12).map((e, i) => (
                <View key={`${e.dateISO}-${i}`} className={`flex-row items-center gap-3 py-2.5 ${i > 0 ? 'border-t border-neutral-100 dark:border-white/[0.06]' : ''}`}>
                  <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-[14px] font-semibold text-neutral-900 dark:text-white">{e.title}</Text>
                    <Text className={SUB}>{formatDateShort(e.dateISO)}</Text>
                  </View>
                  <Text className="text-right text-[14px] font-semibold text-neutral-800 dark:text-neutral-200" style={{ fontVariant: ['tabular-nums'] }}>
                    {[
                      e.distanceM ? formatDistance(e.distanceM) : null,
                      e.durationSec ? formatMinutes(e.durationSec / 60) : null,
                      e.paceSecPerKm ? formatPace(e.paceSecPerKm) : null,
                    ].filter(Boolean).join(' · ')}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {kind === 'general' && analysis.tasks.length > 0 && (
            <View className={`${CARD} px-4 py-3`}>
              <Text accessibilityRole="header" className={H2}>Tasks</Text>
              {analysis.tasks.map((t, i) => (
                <View key={t.taskId} className={`flex-row items-center gap-3 py-2.5 ${i > 0 ? 'border-t border-neutral-100 dark:border-white/[0.06]' : ''}`}>
                  <View className="min-w-0 flex-1">
                    <Text numberOfLines={1} className="text-[14px] font-semibold text-neutral-900 dark:text-white">{t.title}</Text>
                    <Text numberOfLines={1} className={SUB}>
                      {t.currentRun > 1 ? `${t.currentRun} in a row` : t.resolved ? 'Run starts next time' : 'Nothing marked yet'}
                      {t.bestWeekday ? ` · Best on ${WEEKDAYS[t.bestWeekday]}` : ''}
                    </Text>
                  </View>
                  <View className="items-end">
                    <Text className="text-[16px] font-semibold text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
                      {t.rate != null ? `${Math.round(t.rate * 100)}%` : '–'}
                    </Text>
                    <Text className="text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">{t.completed}/{t.resolved} done</Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          <ConsistencyStrip weeks={analysis.weekly} />
        </>
      )}
    </View>
  );
}
