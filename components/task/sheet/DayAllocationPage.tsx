"use client";

import { useState } from "react";
import { IconArrowRight, IconCalendar, IconChevronDown } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import DateInput from "@/components/ui/DateInput";
import SegmentedControl from "@/components/ui/SegmentedControl";
import Toggle from "@/components/ui/Toggle";
import WeekdayPicker from "@/components/ui/WeekdayPicker";
import AddRowButton from "@/components/ui/AddRowButton";
import { FORM_CONTROL_CHROME } from "@/components/ui/Input";
import { DAYS, DAY_FULL_LABELS, dayKeyOfISO, type DayKey } from "@/lib/scheduleConstants";
import { uid } from "@/lib/taskMutations";
import { everyFromValue, everyOptions, everyValue, monthDayLabel, scheduleSummary, type DayGroup, type DraftSchedule, type ScheduleMode, type TaskDraft } from "@/lib/taskDraft";
import AllDayRow from "./AllDayRow";
import DayGroupCard from "./DayGroupCard";
import EndRepeat from "./EndRepeat";
import TimeSlots, { type SlotEnv } from "./TimeSlots";
import type { FreeSlotsFor } from "./TimeSlotEditor";
import { PageLabel, SectionRule, SheetPage } from "./SheetPager";
import { nextDateOn } from "./slots";

const MODE_OPTIONS = [
  { value: "once", label: "Once" },
  { value: "repeat", label: "Repeat" },
  { value: "range", label: "Range" },
  { value: "custom", label: "Custom" },
] as const satisfies readonly { value: ScheduleMode; label: string }[];

export interface DayAllocationEnv {
  todayISO: string;
  /** Free windows on a date, or undefined when there's no schedule to read. */
  freeSlotsOn: (dateISO: string) => FreeSlotsFor | undefined;
  /** A length set by the category's fields. */
  defaultMinutes?: number;
}

const cloneSchedule = (s: DraftSchedule): DraftSchedule => ({
  ...s,
  days: [...s.days],
  every: { ...s.every },
  end: { ...s.end },
  slots: s.slots.map((x) => ({ ...x })),
  groups: s.groups.map((g) => ({ ...g, days: [...g.days], slots: g.slots.map((x) => ({ ...x })) })),
});

/** Weekdays of a schedule, whatever its mode. */
const daysOf = (s: DraftSchedule): DayKey[] =>
  s.mode === "custom" ? DAYS.filter((d) => s.groups.some((g) => g.days.includes(d))) : s.days;

/** Switching modes keeps what carries over: the days, the times, and the window's start. */
function switchMode(s: DraftSchedule, mode: ScheduleMode): DraftSchedule {
  if (mode === s.mode) return s;
  const next = cloneSchedule(s);
  next.mode = mode;
  if (s.mode === "custom") {
    next.days = daysOf(s).length > 0 ? daysOf(s) : [dayKeyOfISO(s.dateISO)];
    next.slots = s.groups[0]?.slots.map((x) => ({ ...x })) ?? [];
    next.allDay = s.groups[0]?.allDay ?? false;
    next.groups = [];
    // Custom's window starts at startISO; the other modes keep it in dateISO.
    if (s.startISO) next.dateISO = s.startISO;
  }
  if (mode === "once") next.days = [dayKeyOfISO(next.dateISO)];
  if (mode === "custom") {
    // Per-weekday groups don't combine with a day or month rule.
    if (next.every.unit !== "week") next.every = { unit: "week", interval: 1 };
    next.groups = [{ id: uid(), days: next.days.length > 0 ? [...next.days] : [dayKeyOfISO(next.dateISO)], allDay: next.allDay, slots: next.slots.map((x) => ({ ...x })) }];
    next.startISO = s.mode === "range" ? s.dateISO : s.startISO;
  }
  return next;
}

interface DayAllocationPageProps {
  draft: TaskDraft;
  env: DayAllocationEnv;
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/** Day allocation: Once / Repeat / Range / Custom, on a local copy until Save. */
export default function DayAllocationPage({ draft, env, onCommit, onBack, presentation }: DayAllocationPageProps) {
  const [s, setS] = useState<DraftSchedule>(() => cloneSchedule(draft.schedule));
  const patch = (p: Partial<DraftSchedule>) => setS((prev) => ({ ...prev, ...p }));

  const later = (iso: string) => (iso > env.todayISO ? iso : env.todayISO);
  function envOn(dateISO: string): SlotEnv {
    return {
      freeLabel: dateISO === env.todayISO ? "Free today" : `Free ${DAY_FULL_LABELS[dayKeyOfISO(dateISO)]}`,
      freeSlots: env.freeSlotsOn(dateISO),
      defaultMinutes: env.defaultMinutes,
    };
  }

  const summary = scheduleSummary({ ...draft, schedule: s });
  const slotsBlock = (dateISO: string) => (
    <>
      <AllDayRow on={s.allDay} onChange={(allDay) => patch({ allDay })} />
      {!s.allDay && <TimeSlots slots={s.slots} onChange={(slots) => patch({ slots })} env={envOn(dateISO)} />}
    </>
  );

  function updateGroup(id: string, group: DayGroup) {
    patch({ groups: s.groups.map((g) => (g.id === id ? group : g)) });
  }
  function addGroup(from?: DayGroup) {
    const group: DayGroup = { id: uid(), days: [], allDay: from?.allDay ?? false, slots: from?.slots.map((x) => ({ ...x })) ?? [] };
    if (!from) return patch({ groups: [...s.groups, group] });
    const i = s.groups.findIndex((g) => g.id === from.id);
    patch({ groups: [...s.groups.slice(0, i + 1), group, ...s.groups.slice(i + 1)] });
  }

  return (
    <SheetPage
      title="Day allocation"
      leading="back"
      onLeading={onBack}
      presentation={presentation}
      footer={
        <Button size="lg" fullWidth onClick={() => onCommit({ ...draft, schedule: { ...s, touched: true } })}>
          Save
        </Button>
      }
    >
      <SegmentedControl ariaLabel="How often" options={MODE_OPTIONS} value={s.mode} onChange={(mode) => setS((prev) => switchMode(prev, mode))} />

      {s.mode === "once" && (
        <>
          <div>
            <PageLabel htmlFor="task-once-date">Date</PageLabel>
            <DateInput id="task-once-date" value={s.dateISO} onChange={(v) => v && patch({ dateISO: v, days: [dayKeyOfISO(v)] })} ariaLabel="Date" />
          </div>
          <SectionRule />
          {slotsBlock(s.dateISO)}
        </>
      )}

      {s.mode === "repeat" && (
        <>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="task-repeat-every" className="text-[15px] font-semibold text-neutral-900 dark:text-white">Repeat every</label>
            <div className="relative">
              <select
                id="task-repeat-every"
                value={everyValue(s.every)}
                onChange={(e) => patch({ every: everyFromValue(e.target.value) })}
                className={`${FORM_CONTROL_CHROME} h-11 appearance-none pl-4 pr-10 text-[16px] font-semibold`}
              >
                {everyOptions(s.every).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <IconChevronDown size={18} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-neutral-700 dark:text-neutral-300" />
            </div>
          </div>
          {s.every.unit === "week" && <WeekdayPicker selected={s.days} onChange={(days) => patch({ days })} />}
          <div>
            <PageLabel htmlFor="task-repeat-start">Starts</PageLabel>
            {/* A new start re-anchors an every-N rule on it, and sets a month's day. */}
            <DateInput id="task-repeat-start" value={s.dateISO} onChange={(v) => v && patch({ dateISO: v, anchorISO: undefined })} ariaLabel="Starts" />
            {s.every.unit === "month" && <p className="mt-1.5 text-[13px] text-neutral-600 dark:text-neutral-400">{monthDayLabel(s.dateISO)}</p>}
          </div>
          <SectionRule />
          {slotsBlock(s.every.unit === "week" ? nextDateOn(s.days, later(s.dateISO)) : later(s.dateISO))}
          <EndRepeat value={s.end} startISO={s.dateISO} onChange={(end) => patch({ end })} />
        </>
      )}

      {s.mode === "range" && (
        <>
          <div>
            <PageLabel id="task-range-label">Date range</PageLabel>
            <div role="group" aria-labelledby="task-range-label" className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <DateInput value={s.dateISO} max={s.untilISO} onChange={(v) => v && patch({ dateISO: v, anchorISO: undefined })} ariaLabel="Range start" />
              </div>
              <IconArrowRight size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-neutral-700 dark:text-neutral-300" />
              <div className="min-w-0 flex-1">
                <DateInput value={s.untilISO ?? ""} min={s.dateISO} onChange={(v) => patch({ untilISO: v || undefined })} ariaLabel="Range end" placeholder="End date" />
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[15px] font-semibold text-neutral-900 dark:text-white">Repeat within range</p>
            <Toggle on={s.rangeWeekdaysOn} onChange={(on) => patch({ rangeWeekdaysOn: on })} label="Repeat within range" />
          </div>
          {s.rangeWeekdaysOn && <WeekdayPicker selected={s.days} onChange={(days) => patch({ days })} />}
          <SectionRule />
          {slotsBlock(nextDateOn(s.rangeWeekdaysOn ? s.days : [...DAYS], later(s.dateISO)))}
        </>
      )}

      {s.mode === "custom" && (
        <>
          <div>
            <p className="text-[15px] font-semibold text-neutral-900 dark:text-white">Custom schedule</p>
            <p className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">Create day groups, each with its own time slots.</p>
          </div>
          {s.groups.map((g) => (
            <DayGroupCard
              key={g.id}
              group={g}
              takenDays={s.groups.filter((o) => o.id !== g.id).flatMap((o) => o.days)}
              slotEnv={envOn(nextDateOn(g.days, env.todayISO))}
              onChange={(next) => updateGroup(g.id, next)}
              onDuplicate={() => addGroup(g)}
              onDelete={s.groups.length > 1 ? () => patch({ groups: s.groups.filter((o) => o.id !== g.id) }) : undefined}
            />
          ))}
          <AddRowButton label="Add group" onClick={() => addGroup()} />
        </>
      )}

      <SectionRule />
      <div className="flex items-center gap-3.5 rounded-2xl border border-neutral-200/70 bg-neutral-50 px-4 py-3.5 dark:border-white/[0.07] dark:bg-white/[0.04]">
        <IconCalendar size={26} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-neutral-900 dark:text-white" />
        <div className="min-w-0" aria-live="polite">
          <p className="text-[15px] font-semibold text-neutral-900 dark:text-white">{summary.title}</p>
          <p className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">{summary.line}</p>
        </div>
      </div>
    </SheetPage>
  );
}
