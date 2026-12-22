import { useState, type ReactNode } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { IconCheck, IconMinus, IconPencil, IconPlus, IconSquare, IconSquareCheckFilled, IconTrash } from '@tabler/icons-react-native';
import type { Schedule, Task } from '@planr/core/lib/scheduleTypes';
import { DAYS, type DayKey } from '@planr/core/lib/scheduleConstants';
import { addDaysToISO, formatDateShort } from '@planr/core/lib/dateUtils';
import { parseTimeToMinutes } from '@planr/core/lib/timeUtils';
import type { StepDraft } from '@planr/core/lib/ai/onDeviceChecks';
import { describeTime, displayTime, firstFreeStart, type GoalDraft, type MilestoneDraft, type PartOfDay, type SchedulePrefs, type TaskPlanDraft } from '@planr/core/lib/ai/assistantBuild';
import { fitMilestonesToWeeks, phaseDates, weeklyMinutes, type MeasureDraft, type PhaseDraft } from '@planr/core/lib/ai/assistantPhases';
import { describeMove, describeSlot, type CatchUpMove, type TaskAdjustment } from '@planr/core/lib/ai/assistantIntents';
import type { ActionCardText } from '@planr/core/lib/ai/assistantActions';
import { haptic } from '../../lib/haptics';
import { CARD } from '../ui/surfaces';
import Button, { BUTTON_TEXT } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * The Assistant's cards. Each shows one step of a draft; while it's the step
 * being worked on, tapping a row opens a small editor under it, so any value
 * can be set by hand without asking the model. Edits go back through the
 * same limits the checks use.
 */

const SHORT: Record<DayKey, string> = { monday: 'M', tuesday: 'T', wednesday: 'W', thursday: 'T', friday: 'F', saturday: 'S', sunday: 'S' };
const LONG: Record<DayKey, string> = { monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday' };
export const PART_LABEL: Record<PartOfDay, string> = { morning: 'Mornings', midday: 'Midday', evening: 'Evenings' };

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const fmt = (n: number) => String(Math.round(n * 10) / 10);

// ── Building blocks ──────────────────────────────────────────────────────────

export function Row({ title, detail, last, editable, open, onPress, children }: {
  title: string;
  detail?: string;
  last?: boolean;
  editable?: boolean;
  open?: boolean;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const body = (
    <View className="flex-row items-center gap-3 py-2.5">
      <View className="min-w-0 flex-1">
        <Text className="text-[16px] font-semibold text-neutral-950 dark:text-white">{title}</Text>
        {detail ? <Text className="mt-0.5 text-[14px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{detail}</Text> : null}
      </View>
      {editable ? <Icon icon={open ? IconCheck : IconPencil} size={16} strokeWidth={2} className="text-neutral-400 dark:text-neutral-500" /> : null}
    </View>
  );
  return (
    <View className={last ? '' : 'border-b border-neutral-200/70 dark:border-white/[0.06]'}>
      {editable ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${open ? 'Done editing' : 'Edit'} ${title}`}
          accessibilityState={{ expanded: !!open }}
          onPress={() => {
            haptic('light');
            onPress?.();
          }}
          className="min-h-[44px] active:opacity-70"
        >
          {body}
        </Pressable>
      ) : (
        body
      )}
      {open ? <View className="gap-3 pb-3">{children}</View> : null}
    </View>
  );
}

export function Stepper({ label, value, onDec, onInc, canDec = true, canInc = true }: {
  label: string;
  value: string;
  onDec: () => void;
  onInc: () => void;
  canDec?: boolean;
  canInc?: boolean;
}) {
  const btn = (icon: typeof IconMinus, onPress: () => void, enabled: boolean, a11y: string) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11y}
      disabled={!enabled}
      onPress={() => {
        haptic('light');
        onPress();
      }}
      className={`h-11 w-11 items-center justify-center rounded-full bg-neutral-100 active:bg-neutral-200 dark:bg-white/[0.07] dark:active:bg-white/[0.12] ${enabled ? '' : 'opacity-35'}`}
    >
      <Icon icon={icon} size={18} strokeWidth={2.2} className="text-neutral-800 dark:text-neutral-100" />
    </Pressable>
  );
  return (
    <View className="flex-row items-center gap-3" accessibilityLabel={`${label}: ${value}`}>
      <Text className="flex-1 text-[15px] font-semibold text-neutral-600 dark:text-neutral-300">{label}</Text>
      {btn(IconMinus, onDec, canDec, `Less ${label.toLowerCase()}`)}
      <Text className="min-w-[72px] text-center text-[16px] font-bold tabular-nums text-neutral-950 dark:text-white">{value}</Text>
      {btn(IconPlus, onInc, canInc, `More ${label.toLowerCase()}`)}
    </View>
  );
}

export function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const { colorScheme } = useColorScheme();
  return (
    <View className="gap-1">
      <Text className="text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label}
        maxLength={60}
        placeholderTextColor={colorScheme === 'dark' ? '#8a8a8a' : '#8f8f8f'}
        style={{ fontSize: 16, paddingTop: 0, paddingBottom: 0, lineHeight: 20 }}
        className="min-h-[44px] rounded-xl bg-neutral-100 px-3 text-neutral-950 dark:bg-white/[0.06] dark:text-white"
      />
    </View>
  );
}

export function Toggle({ label, selected, onPress, a11y }: { label: string; selected: boolean; onPress: () => void; a11y?: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ checked: selected }}
      onPress={() => {
        haptic('light');
        onPress();
      }}
      className={`min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-3 ${selected ? 'bg-neutral-950 dark:bg-white' : 'bg-neutral-100 dark:bg-white/[0.06]'}`}
    >
      <Text className={`text-[15px] font-semibold ${selected ? 'text-white dark:text-neutral-950' : 'text-neutral-700 dark:text-neutral-200'}`}>{label}</Text>
    </Pressable>
  );
}

function Check({ on, label, detail, disabled, onPress }: { on: boolean; label: string; detail?: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on, disabled }}
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      disabled={disabled}
      onPress={onPress}
      className="min-h-[44px] flex-row items-center gap-3"
    >
      <Icon icon={on ? IconSquareCheckFilled : IconSquare} size={20} strokeWidth={2} className={on ? 'text-neutral-950 dark:text-white' : 'text-neutral-400 dark:text-neutral-500'} />
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] font-medium text-neutral-900 dark:text-neutral-100">{label}</Text>
        {detail ? <Text className="text-[14px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{detail}</Text> : null}
      </View>
    </Pressable>
  );
}

// ── Plan building ────────────────────────────────────────────────────────────

export function GoalCard({ goal, measure, startISO, categoryTitle, editable, onChange }: {
  goal: GoalDraft;
  measure?: MeasureDraft;
  startISO: string;
  categoryTitle?: string;
  editable: boolean;
  onChange: (goal: GoalDraft, measure?: MeasureDraft) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const toggle = (i: number) => setOpen((o) => (o === i ? null : i));
  const until = formatDateShort(addDaysToISO(startISO, goal.weeks * 7));
  const step = measure && Math.abs(measure.goal - measure.start) >= 20 ? 1 : 0.5;
  return (
    <View className={`${CARD} px-4 py-1`}>
      <Row title={goal.goalTitle} detail={`Goal · by ${until}`} editable={editable} open={open === 0} onPress={() => toggle(0)}>
        <Field label="Goal" value={goal.goalTitle} onChange={(v) => onChange({ ...goal, goalTitle: v.slice(0, 60) }, measure)} />
      </Row>
      <Row title={goal.planTitle} detail={[`Plan · ${goal.weeks} weeks`, categoryTitle].filter(Boolean).join(' · ')} editable={editable} open={open === 1} onPress={() => toggle(1)} last={!measure && !goal.summary}>
        <Field label="Plan" value={goal.planTitle} onChange={(v) => onChange({ ...goal, planTitle: v.slice(0, 60) }, measure)} />
        <Stepper
          label="Weeks"
          value={`${goal.weeks}`}
          canDec={goal.weeks > 2}
          canInc={goal.weeks < 52}
          onDec={() => onChange({ ...goal, weeks: clamp(goal.weeks - 1, 2, 52) }, measure)}
          onInc={() => onChange({ ...goal, weeks: clamp(goal.weeks + 1, 2, 52) }, measure)}
        />
      </Row>
      {measure ? (
        <Row title={`${measure.label}: ${fmt(measure.start)} → ${fmt(measure.goal)} ${measure.unit}`} detail="Tracked as you go" editable={editable} open={open === 2} onPress={() => toggle(2)} last={!goal.summary}>
          <Stepper label="Now" value={`${fmt(measure.start)} ${measure.unit}`} canDec={measure.start - step >= 0} onDec={() => onChange(goal, { ...measure, start: measure.start - step })} onInc={() => onChange(goal, { ...measure, start: measure.start + step })} />
          <Stepper label="Goal" value={`${fmt(measure.goal)} ${measure.unit}`} canDec={measure.goal - step >= 0} onDec={() => onChange(goal, { ...measure, goal: measure.goal - step })} onInc={() => onChange(goal, { ...measure, goal: measure.goal + step })} />
        </Row>
      ) : null}
      {goal.summary ? <Text className="py-2.5 text-[15px] font-medium leading-snug text-neutral-600 dark:text-neutral-300">{goal.summary}</Text> : null}
    </View>
  );
}

export function MilestonesCard({ milestones, measure, weeks, startISO, editable, onChange }: {
  milestones: MilestoneDraft[];
  measure?: MeasureDraft;
  weeks: number;
  startISO: string;
  editable: boolean;
  onChange: (m: MilestoneDraft[]) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const set = (i: number, patch: Partial<MilestoneDraft>) => onChange(milestones.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const step = measure && Math.abs(measure.goal - measure.start) >= 20 ? 1 : 0.5;
  return (
    <View className={`${CARD} px-4 py-1`}>
      {milestones.map((m, i) => {
        const minWeek = i === 0 ? 1 : milestones[i - 1].week + 1;
        const maxWeek = i === milestones.length - 1 ? weeks : milestones[i + 1].week - 1;
        const detail = [`Week ${m.week} · ${formatDateShort(addDaysToISO(startISO, m.week * 7 - 1))}`, measure && m.target !== undefined ? `${fmt(m.target)} ${measure.unit}` : null].filter(Boolean).join(' · ');
        return (
          <Row key={i} title={m.title} detail={detail} editable={editable} open={open === i} onPress={() => setOpen((o) => (o === i ? null : i))} last={i === milestones.length - 1 && !editable}>
            <Field label="Milestone" value={m.title} onChange={(v) => set(i, { title: v.slice(0, 60) })} />
            <Stepper label="By week" value={`${m.week}`} canDec={m.week > minWeek} canInc={m.week < maxWeek} onDec={() => set(i, { week: m.week - 1 })} onInc={() => set(i, { week: m.week + 1 })} />
            {measure && m.target !== undefined ? (
              <Stepper label="Target" value={`${fmt(m.target)} ${measure.unit}`} onDec={() => set(i, { target: Math.max(0, m.target! - step) })} onInc={() => set(i, { target: m.target! + step })} />
            ) : null}
            {milestones.length > 2 ? (
              <Button
                variant="destructiveSecondary"
                size="md"
                className="self-start"
                icon={<Icon icon={IconTrash} size={16} strokeWidth={2} className={BUTTON_TEXT.destructiveSecondary} />}
                onPress={() => {
                  haptic('light');
                  setOpen(null);
                  onChange(milestones.filter((_, j) => j !== i));
                }}
              >
                Remove milestone
              </Button>
            ) : null}
          </Row>
        );
      })}
      {editable && milestones.length < 6 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            haptic('light');
            // A new checkpoint halfway through the longest stretch between milestones.
            let at = 0;
            let gap = milestones[0]?.week ?? weeks;
            milestones.forEach((m, i) => {
              const g = i === 0 ? m.week : m.week - milestones[i - 1].week;
              if (g > gap) {
                gap = g;
                at = i;
              }
            });
            if (gap < 2) return;
            const prevWeek = at === 0 ? 0 : milestones[at - 1].week;
            const week = prevWeek + Math.floor(gap / 2);
            const next = [...milestones];
            next.splice(at, 0, { title: 'New milestone', week, ...(measure ? { target: milestones[at].target } : {}) });
            onChange(next);
            setOpen(at);
          }}
          className="min-h-[44px] flex-row items-center gap-2"
        >
          <Icon icon={IconPlus} size={16} strokeWidth={2.2} className="text-neutral-600 dark:text-neutral-300" />
          <Text className="text-[15px] font-semibold text-neutral-700 dark:text-neutral-200">Add milestone</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Where a hand-set time clashes with something already planned, if anywhere. */
function clashDay(schedule: Pick<Schedule, 'activities' | 'preferences'>, s: TaskPlanDraft, fromISO: string): DayKey | null {
  const start = parseTimeToMinutes(s.startTime ?? '');
  if (start === null || !s.days?.length) return null;
  for (const d of s.days) if (firstFreeStart(schedule, [d], s.minutes, [start, start + s.minutes], fromISO) === null) return d;
  return null;
}

function SessionEditor({ s, onChange, schedule, fromISO }: { s: TaskPlanDraft; onChange: (s: TaskPlanDraft) => void; schedule: Pick<Schedule, 'activities' | 'preferences'>; fromISO: string }) {
  const start = parseTimeToMinutes(s.startTime ?? '') ?? 7 * 60;
  const setTime = (startMin: number, minutes: number) => onChange({ ...s, minutes, startTime: displayTime(startMin), endTime: displayTime(startMin + minutes) });
  const clash = clashDay(schedule, s, fromISO);
  return (
    <>
      <Field label="Task" value={s.title} onChange={(v) => onChange({ ...s, title: v.slice(0, 60) })} />
      <View className="flex-row flex-wrap gap-1.5" accessibilityLabel="Days">
        {DAYS.map((d) => {
          const on = !!s.days?.includes(d);
          return (
            <Toggle
              key={d}
              label={SHORT[d]}
              a11y={LONG[d]}
              selected={on}
              onPress={() => {
                const days = on ? (s.days ?? []).filter((x) => x !== d) : [...(s.days ?? []), d];
                if (!days.length) return;
                onChange({ ...s, days: DAYS.filter((x) => days.includes(x)), sessionsPerWeek: days.length });
              }}
            />
          );
        })}
      </View>
      <Stepper label="Starts" value={displayTime(start).replace(/^0/, '')} canDec={start > 5 * 60} canInc={start + s.minutes < 23 * 60} onDec={() => setTime(start - 15, s.minutes)} onInc={() => setTime(start + 15, s.minutes)} />
      <Stepper label="Minutes" value={`${s.minutes}`} canDec={s.minutes > 10} canInc={s.minutes < 180} onDec={() => setTime(start, s.minutes - 5)} onInc={() => setTime(start, s.minutes + 5)} />
      {clash ? <Text className="text-[14px] font-semibold text-amber-700 dark:text-amber-400">{`Clashes with something on ${LONG[clash]}.`}</Text> : null}
    </>
  );
}

export function PhasesCard({ phases, milestones, startISO, schedule, editable, onChange }: {
  phases: PhaseDraft[];
  milestones: MilestoneDraft[];
  startISO: string;
  schedule: Pick<Schedule, 'activities' | 'preferences'>;
  editable: boolean;
  onChange: (p: PhaseDraft[]) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  // The first weeks are what they'd start on; the build-up opens on a tap.
  const [all, setAll] = useState(false);
  const later = phases.length - 1;
  const dates = phaseDates(milestones, startISO);
  return (
    <View className={`${CARD} gap-1 px-4 py-2`}>
      {(all ? phases : phases.slice(0, 1)).map((p, i) => {
        const fromWeek = i === 0 ? 1 : milestones[i - 1].week + 1;
        return (
          <View key={i} className={i ? 'border-t border-neutral-200/70 pt-2 dark:border-white/[0.06]' : ''}>
            <Text className="pt-1 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">
              {`Weeks ${fromWeek}–${milestones[i]?.week} · ${Math.round(weeklyMinutes(p.sessions) / 6) / 10} h a week`}
            </Text>
            {p.sessions.map((s, j) => {
              const key = `${i}:${j}`;
              return (
                <Row key={key} title={s.title} detail={`${describeTime(s)} · ${s.minutes} min`} last={j === p.sessions.length - 1} editable={editable} open={open === key} onPress={() => setOpen((o) => (o === key ? null : key))}>
                  <SessionEditor s={s} schedule={schedule} fromISO={dates[i]?.from ?? startISO} onChange={(next) => onChange(phases.map((ph, x) => (x === i ? { sessions: ph.sessions.map((ss, y) => (y === j ? next : ss)) } : ph)))} />
                </Row>
              );
            })}
          </View>
        );
      })}
      {later > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: all }}
          onPress={() => {
            haptic('light');
            setAll((v) => !v);
          }}
          className="min-h-[44px] flex-row items-center border-t border-neutral-200/70 dark:border-white/[0.06]"
        >
          <Text className="text-[15px] font-semibold text-neutral-700 dark:text-neutral-200">
            {all ? 'Show the first weeks only' : `Show the build-up to week ${milestones[phases.length - 1]?.week ?? milestones[milestones.length - 1]?.week}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function stepDetail(s: StepDraft): string {
  return [s.sets && s.reps ? `${s.sets} × ${s.reps}` : null, s.weight ? `${s.weight} kg` : null, s.minutes ? `${s.minutes} min` : null].filter(Boolean).join(' · ');
}

export function StepsCard({ stepsByTitle, picked, editable, onToggle }: {
  stepsByTitle: Record<string, StepDraft[]>;
  picked: Record<string, boolean[]>;
  editable: boolean;
  onToggle: (title: string, index: number) => void;
}) {
  return (
    <View className={`${CARD} gap-3 p-4`}>
      {Object.entries(stepsByTitle).map(([title, steps]) =>
        steps.length ? (
          <View key={title}>
            <Text className="mb-1 text-[16px] font-bold text-neutral-950 dark:text-white">{title}</Text>
            {steps.map((s, j) => (
              <Check key={`${s.title}-${j}`} on={picked[title]?.[j] ?? true} label={s.title} detail={stepDetail(s)} disabled={!editable} onPress={() => onToggle(title, j)} />
            ))}
          </View>
        ) : null,
      )}
    </View>
  );
}

/** Section label inside the plan draft. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-1.5">
      <Text className="px-1 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">{title}</Text>
      {children}
    </View>
  );
}

/**
 * The whole plan draft on one card: the goal and its length, the milestones,
 * and how the weeks build up. Every row can be tapped and edited by hand;
 * a new length moves the milestones with it.
 */
export function PlanDraftCard({ goal, measure, milestones, phases, prefs, startISO, schedule, categoryTitle, editable, onChange }: {
  goal: GoalDraft;
  measure?: MeasureDraft;
  milestones: MilestoneDraft[];
  phases: PhaseDraft[];
  prefs: SchedulePrefs;
  startISO: string;
  schedule: Pick<Schedule, 'activities' | 'preferences'>;
  categoryTitle?: string;
  editable: boolean;
  onChange: (patch: { goal?: GoalDraft; measure?: MeasureDraft; milestones?: MilestoneDraft[]; phases?: PhaseDraft[] }) => void;
}) {
  return (
    <View className="gap-4">
      <Section title="Goal">
        <GoalCard
          goal={goal}
          measure={measure}
          startISO={startISO}
          categoryTitle={categoryTitle}
          editable={editable}
          onChange={(g, m) => onChange(g.weeks === goal.weeks ? { goal: g, measure: m } : { goal: g, measure: m, milestones: fitMilestonesToWeeks(milestones, goal.weeks, g.weeks) })}
        />
      </Section>
      <Section title={`${milestones.length} milestones`}>
        <MilestonesCard milestones={milestones} measure={measure} weeks={goal.weeks} startISO={startISO} editable={editable} onChange={(m) => onChange({ milestones: m })} />
      </Section>
      <Section title={`Each week · ${prefs.daysPerWeek} days, ${PART_LABEL[prefs.partOfDay].toLowerCase()}`}>
        <PhasesCard phases={phases} milestones={milestones} startISO={startISO} schedule={schedule} editable={editable} onChange={(p) => onChange({ phases: p })} />
      </Section>
    </View>
  );
}

// ── Beyond plan building ─────────────────────────────────────────────────────

export function TodayCard({ tasks }: { tasks: Task[] }) {
  if (!tasks.length) return null;
  return (
    <View className={`${CARD} px-4 py-1`}>
      {tasks.slice(0, 8).map((t, i) => (
        <Row key={`${t.id}-${i}`} title={`${t.completed ? '✓ ' : ''}${t.title}`} detail={t.allDay ? 'All day' : `${t.startTime.replace(/^0/, '')}–${t.endTime.replace(/^0/, '')}`} last={i === Math.min(tasks.length, 8) - 1} />
      ))}
    </View>
  );
}

/** One change, filled in and waiting for a tap: what, when, and anything worth knowing first. */
export function ActionCard({ card }: { card: ActionCardText }) {
  return (
    <View className={`${CARD} px-4 py-3`} accessible accessibilityLabel={[card.title, card.before ? `from ${card.before} to ${card.after}` : card.after, card.note].filter(Boolean).join('. ')}>
      <Text className="text-[16px] font-bold text-neutral-950 dark:text-white">{card.title}</Text>
      {card.before ? <Text className="mt-1 text-[14px] font-medium tabular-nums text-neutral-500 line-through dark:text-neutral-400">{card.before}</Text> : null}
      <Text className={`${card.before ? '' : 'mt-1 '}text-[15px] font-semibold tabular-nums text-neutral-800 dark:text-neutral-100`}>{card.after}</Text>
      {card.note ? <Text className={`mt-1.5 text-[14px] font-medium leading-snug ${card.clash ? 'text-amber-700 dark:text-amber-400' : 'text-neutral-600 dark:text-neutral-400'}`}>{card.note}</Text> : null}
    </View>
  );
}

export function CatchUpCard({ moves, picked, todayISO, editable, onToggle }: { moves: CatchUpMove[]; picked: boolean[]; todayISO: string; editable: boolean; onToggle: (i: number) => void }) {
  return (
    <View className={`${CARD} px-4 py-1`}>
      {moves.map((m, i) => (
        <Check key={`${m.taskId}-${m.missedDateISO}`} on={picked[i] ?? true} label={m.title} detail={describeMove(m, todayISO)} disabled={!editable} onPress={() => onToggle(i)} />
      ))}
    </View>
  );
}

export function AdjustCard({ adjustments }: { adjustments: TaskAdjustment[] }) {
  return (
    <View className={`${CARD} px-4 py-1`}>
      {adjustments.map((a, i) => (
        <View key={a.taskId} className={`py-2.5 ${i === adjustments.length - 1 ? '' : 'border-b border-neutral-200/70 dark:border-white/[0.06]'}`}>
          <Text className="text-[16px] font-semibold text-neutral-950 dark:text-white">{a.title}</Text>
          <Text className="mt-0.5 text-[14px] font-medium tabular-nums text-neutral-400 line-through dark:text-neutral-500">{describeSlot(a.before)}</Text>
          <Text className="text-[14px] font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">{describeSlot(a.after)}</Text>
        </View>
      ))}
    </View>
  );
}
