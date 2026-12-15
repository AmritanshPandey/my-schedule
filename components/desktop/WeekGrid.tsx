"use client";

import type { PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, m } from "framer-motion";
import { IconBeach, IconChevronLeft, IconChevronRight, IconDotsVertical, IconClockX, IconAlertTriangle, IconTrash, IconEdit, IconCheck, IconRun, IconX } from "@tabler/icons-react";
import { headline, sessionsForDate } from "@/lib/sessions";
import type { DayKey, Plan, Ritual, RitualCompletion, Schedule, Task, TaskSlot } from "@/lib/useScheduleDB";
import { DAYS } from "@/lib/useScheduleDB";
import { getSlots, sortTasksByTime } from "@/lib/taskMutations";
import { completionForDate, getTaskCheckableItems, getTaskSubtaskSummary, isTrackedTask, resolveSlotState, resolveTaskState } from "@/lib/taskCompletion";
import { isTaskScheduledOn, resolveOccurrence } from "@/lib/taskOccurrence";
import { ritualScheduledOnDate } from "@/lib/ritualRecurrence";
import { addDaysToISO, localISODate, todayISO } from "@/lib/dateUtils";
import { isOnVacation } from "@/lib/vacation";
import { currentMinutes, minutesToInputTime, parseTimeToMinutes } from "@/lib/timeUtils";
import { categoryHex } from "@/lib/colorSystem";
import { taskIdentity, categoriesById } from "@/lib/taskIdentity";
import { haptic } from "@/lib/haptics";
import {
  CLICK_DEFAULT_DURATION,
  DRAG_MIN_DURATION,
  DRAG_THRESHOLD_PX,
  clampMinutes,
  minutesToDisplayTime,
  pointerToMinutes,
  snapMinutes,
} from "@/lib/timeline/dragTimeUtils";
import {
  buildTimelineGridMarks,
  getNowOnTimeline,
  getTimelineDisplayStartMinutes,
  mapMinutesToTimeline,
  TIMELINE_END_MINUTES,
} from "@/lib/timeline/displayWindow";
import { SCHEDULE_DAY_HANDOVER_MINUTES, taskContinuations } from "@/lib/timeline/overnight";
import { findMergePairs } from "@/lib/taskMerge";
import TimelineDraftCard from "@/components/timeline/TimelineDraftCard";
import RitualStrip from "@/components/timeline/RitualStrip";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

export type CalendarView = "1day" | "3day" | "7day" | "custom3";

const DAY_SHORT: Record<DayKey, string> = {
  monday: "Mon", tuesday: "Tue", wednesday: "Wed",
  thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun",
};

const VIEW_LABELS: Record<CalendarView, string> = {
  "1day": "1D", "3day": "3D", "7day": "7D", "custom3": "Custom",
};

const PX_MIN = 2;
const RAIL_W = 78;
const DAY_MIN_W = 156;
const TASK_VERTICAL_INSET = 2;

function fmtRail(m: number): string {
  let h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${String(mm).padStart(2, "0")} ${ap}`;
}

/** The second half of a "merged" block — see BlockLayout.kind. */
interface MergedPartner {
  task: Task;
  slot: TaskSlot;
  slotIndex: number;
}

/** One side of a merged block, as handed to `renderMergedCard` — the task
 *  plus an already-bound toggle so the render prop doesn't need day/dateISO
 *  context of its own. */
export interface MergedCardHalf {
  task: Task;
  slot: TaskSlot;
  slotIndex: number;
  onToggle: () => void;
}

interface BlockLayout {
  /**
   * "continuation" = the tail of *yesterday's* task, finishing in this column.
   * Derived and read-only: it has no identity of its own, and every mutation
   * path is gated on this rather than on the column's day, because completing
   * or deleting through it would write the source task into the wrong bucket.
   *
   * "merged" = two tasks sharing a `mergeGroupId` (see lib/taskMerge.ts),
   * rendered as one block spanning both instead of splitting into lanes.
   * `task`/`slot`/`slotIndex` describe whichever of the pair sorts first;
   * `partner` carries the other. Each half still completes/deletes/misses
   * independently — merging only changes layout.
   */
  kind: "task" | "continuation" | "merged";
  task: Task;
  /** The specific slot this block renders (a multi-slot task yields one block per slot). */
  slot: TaskSlot;
  slotIndex: number;
  partner?: MergedPartner;
  top: number;
  height: number;
  leftPct: number;
  widthPct: number;
}

function buildDayLayout(
  tasks: Task[],
  startMin: number,
  endMin: number,
  carryIn: Task[] = [],
): { timed: BlockLayout[]; untimed: Task[] } {
  const untimed: Task[] = [];
  type ParsedEntry = { kind: BlockLayout["kind"]; task: Task; slot: TaskSlot; slotIndex: number; s: number; e: number; partner?: MergedPartner };
  let parsed: ParsedEntry[] = [];
  for (const t of tasks) {
    // An all-day task holds the day: it sits in the band above the hours.
    if (t.allDay) {
      untimed.push(t);
      continue;
    }
    const slots = getSlots(t);
    let anyTimed = false;
    slots.forEach((slot, slotIndex) => {
      const parsedStart = parseTimeToMinutes(slot.startTime);
      if (parsedStart == null) return;
      anyTimed = true;
      const s = mapMinutesToTimeline(parsedStart, startMin, endMin);
      let e = parseTimeToMinutes(slot.endTime);
      if (e == null) e = s + 30;
      else e = mapMinutesToTimeline(e, startMin, endMin);
      while (e <= s) e += 1440;
      parsed.push({ kind: "task", task: t, slot, slotIndex, s, e });
    });
    if (!anyTimed) untimed.push(t);
  }
  // Collapse merge pairs before lane packing runs at all, so a merged pair
  // never gets split into side-by-side lanes in the first place. Only plain
  // "task" entries participate — a continuation merging with something would
  // be a confusing edge case (whose day does the combined block even belong
  // to?), so it's left out on purpose; it renders on its own as before.
  if (parsed.some((p) => p.task.mergeGroupId)) {
    const pairs = findMergePairs(parsed.filter((p) => p.kind === "task"));
    if (pairs.size > 0) {
      const consumed = new Set<ParsedEntry>();
      const mergedEntries: ParsedEntry[] = [];
      for (const [a, b] of pairs.values()) {
        consumed.add(a);
        consumed.add(b);
        mergedEntries.push({
          kind: "merged",
          task: a.task,
          slot: a.slot,
          slotIndex: a.slotIndex,
          partner: { task: b.task, slot: b.slot, slotIndex: b.slotIndex },
          s: Math.min(a.s, b.s),
          e: Math.max(a.e, b.e),
        });
      }
      parsed = [...parsed.filter((p) => !consumed.has(p)), ...mergedEntries];
    }
  }
  // Carried-in tails share the lane packing below rather than being drawn on a
  // separate layer, so a 4-7 AM continuation and a 6 AM workout split the
  // column like any other overlap instead of stacking on top of each other.
  for (const t of carryIn) {
    for (const c of taskContinuations(t, endMin)) {
      parsed.push({ kind: "continuation", task: t, slot: c.slot, slotIndex: c.slotIndex, s: c.interval.start, e: c.interval.end });
    }
  }
  parsed.sort((a, b) => a.s - b.s || a.e - b.e);

  const laneEnd: number[] = [];
  const withLane = parsed.map((p) => {
    let lane = laneEnd.findIndex((end) => end <= p.s);
    if (lane === -1) { lane = laneEnd.length; laneEnd.push(p.e); } else laneEnd[lane] = p.e;
    return { ...p, lane };
  });

  const timed: BlockLayout[] = [];
  let i = 0;
  while (i < withLane.length) {
    let clusterEnd = withLane[i].e;
    let j = i + 1;
    while (j < withLane.length && withLane[j].s < clusterEnd) { clusterEnd = Math.max(clusterEnd, withLane[j].e); j++; }
    const cluster = withLane.slice(i, j);
    const lanes = Math.max(...cluster.map((c) => c.lane)) + 1;
    for (const c of cluster) {
      const top = (Math.max(c.s, startMin) - startMin) * PX_MIN;
      const bottom = (Math.min(c.e, endMin) - startMin) * PX_MIN;
      timed.push({
        kind: c.kind,
        task: c.task,
        slot: c.slot,
        slotIndex: c.slotIndex,
        partner: c.partner,
        top,
        height: Math.max(22, bottom - top),
        widthPct: 100 / lanes,
        leftPct: (100 / lanes) * c.lane,
      });
    }
    i = j;
  }
  return { timed, untimed };
}

/** One drawable occurrence of a ritual — most trackingTypes have exactly one
 *  a day (the ritual itself, at ritual.time); a "times" ritual has one per
 *  entry in ritual.steps, each at its own time. stepId scopes a completion
 *  row to that one occurrence (RitualCompletion.stepId, toggleRitualStep). */
interface RitualOccurrence { ritual: Ritual; stepId?: string; time: string }
interface RitualMark { top: number; occurrences: RitualOccurrence[] }

/** The one or more occurrences a single ritual contributes, each with its own
 *  raw "HH:MM" time. Every trackingType but "times" is a single occurrence
 *  at the ritual's own time. Mirrors lib/timeline/groupRitualsByTime.ts's
 *  occurrencesFor, which the single-day timeline lane uses for the same
 *  purpose — kept separate here only because this grid positions marks per
 *  weekday column rather than per absolute time-of-day. */
function occurrencesFor(ritual: Ritual): Array<{ stepId?: string; time: string }> {
  // One occurrence, always. This returned several for the retired "times"
  // tracking type; the shape is kept so the per-column mark rendering below
  // doesn't need rewriting, and can be flattened whenever that is touched.
  return [{ time: ritual.time }];
}

/** Rituals due on `day`, grouped by mapped time, positioned to the timeline. */
function buildRitualMarks(rituals: Ritual[], dateISO: string, startMin: number, endMin: number, trackingStart?: string): RitualMark[] {
  const byTime = new Map<number, RitualOccurrence[]>();
  for (const r of rituals) {
    if (!ritualScheduledOnDate(r, dateISO, trackingStart)) continue;
    for (const occ of occurrencesFor(r)) {
      const mins = parseTimeToMinutes(occ.time);
      if (mins == null) continue;
      const mapped = mapMinutesToTimeline(mins, startMin, endMin);
      // Filtered per-occurrence, not per-ritual: a "times" ritual's later
      // occurrences must not be hidden (or wrongly shown) just because its
      // earliest one does or doesn't fall inside the visible window.
      if (mapped < startMin || mapped > endMin) continue;
      if (!byTime.has(mapped)) byTime.set(mapped, []);
      byTime.get(mapped)!.push({ ritual: r, stepId: occ.stepId, time: occ.time });
    }
  }
  return Array.from(byTime.entries())
    .sort(([a], [b]) => a - b)
    .map(([mapped, occurrences]) => ({ top: (mapped - startMin) * PX_MIN, occurrences }));
}

/** Held time / uncategorised blocks in the all-day band. */
const NEUTRAL_UNTIMED_HEX = "#A3A3A3";

interface WeekGridProps {
  schedule: Schedule;
  plansById: Map<string, Plan>;
  rituals: Ritual[];
  ritualCompletions: RitualCompletion[];
  onToggleRitual: (id: string, dateISO: string) => void;
  /** One occurrence of a "times" ritual (several times a day) — toggles just
   *  that occurrence's row, independent of the ritual's other occurrences. */
  onToggleRitualStep: (id: string, stepId: string, dateISO: string) => void;
  weekDates: Array<{ day: DayKey; date: Date }>;
  todayKey: DayKey;
  weekLabel: string;
  activeDay: DayKey;
  calendarView: CalendarView;
  customDays: DayKey[];
  onDaySelect: (day: DayKey) => void;
  /** Open the swap/duplicate day-actions menu for a given weekday. */
  onDayActions?: (day: DayKey) => void;
  onWeekPrev: () => void;
  onWeekNext: () => void;
  onWeekToday: () => void;
  onCalendarViewChange: (v: CalendarView) => void;
  onCustomDaysChange: (days: DayKey[]) => void;
  onEditTask: (task: Task, dateISO?: string) => void;
  /** `dateISO` lets the confirm dialog offer "remove this date only" — the grid
   *  is the one surface that always knows which dated occurrence was clicked. */
  onDeleteTask: (taskId: string, day: DayKey, dateISO?: string, slotIndex?: number) => void;
  onToggleTaskComplete: (taskId: string, allSubtaskIds: string[], day: DayKey, dateISO: string) => void;
  /** Independent completion for one phase of a multi-slot task. */
  onToggleSlot: (taskId: string, slotIndex: number, day: DayKey, dateISO: string) => void;
  onCreateTaskAtTime: (day: DayKey, startMin: number, endMin: number) => void;
  /**
   * Reschedule (and optionally relocate to a different day) one slot of a
   * task by Cmd/Ctrl-dragging its block. `targetDateISO` is the calendar
   * date the drop-target column currently represents, used to clear any
   * stale per-date exception on that date. `startTime`/`endTime` are
   * display-time strings ("9:30 AM"), same shape `moveTaskSlot` expects.
   */
  onMoveTask?: (
    taskId: string,
    sourceDay: DayKey,
    slotIndex: number,
    targetDay: DayKey,
    targetDateISO: string,
    startTime: string,
    endTime: string,
  ) => void;
  /**
   * Move a routine to a new time of day, by the same Cmd/Ctrl-drag gesture
   * tasks use.
   *
   * Vertical only, and deliberately so: a routine has no per-date position —
   * `repeatDays`/`recurrence` decide which days it shows on — so the time it
   * lands on applies to every one of those days. Dragging it into another
   * column would mean rewriting its recurrence, which is a different and much
   * more destructive edit than "move this".
   *
   * `stepId` addresses one occurrence of a "times" routine; undefined for the
   * single-occurrence kinds. `nextTime` is a raw "HH:MM", what the model stores.
   */
  onMoveRitual?: (ritualId: string, stepId: string | undefined, nextTime: string) => void;
  /**
   * The Alt-held variant of the two drags: leave the original alone and drop a
   * copy at the release point. Same arguments as the move callbacks, because
   * the gesture is identical up to the moment of release — only the verb
   * differs. Separate callbacks rather than a `copy` flag so a caller that
   * hasn't implemented duplication simply doesn't pass one, and the grid then
   * falls back to moving instead of silently doing nothing.
   */
  onDuplicateTask?: (
    taskId: string,
    sourceDay: DayKey,
    slotIndex: number,
    targetDay: DayKey,
    targetDateISO: string,
    startTime: string,
    endTime: string,
  ) => void;
  onDuplicateRitual?: (ritualId: string, stepId: string | undefined, nextTime: string) => void;
  /** Run sessions show read-only on desktop; a chip opens the run's detail. */
  onOpenSession?: (sessionId: string) => void;
  /** Grid block hover-icon, today only, not-yet-missed: mark it missed. */
  onMarkMissed?: (taskId: string, allSubtaskIds: string[], day: DayKey, dateISO: string) => void;
  /**
   * The per-phase analogue of onMarkMissed, for a block belonging to a
   * repeated-same-day task (getSlots(task).length > 1) — marks just THIS
   * occurrence missed, independent of the task's other blocks that day.
   */
  onMarkSlotMissed?: (taskId: string, slotIndex: number, day: DayKey, dateISO: string) => void;
  /** Grid block hover-icon, any column showing an already-missed occurrence:
   *  opens the reschedule/dismiss sheet (same one Overview's Needs Attention
   *  card opens — this just adds a second entry point from the timeline). */
  onOpenMissedRecovery?: (params: { task: Task; plan: Plan | null; dateISO: string }) => void;
  /**
   * Render prop for the task card inside each time block.
   * WeekGrid handles positioning; the parent injects the card so
   * visual changes on mobile automatically apply here too.
   */
  renderCard: (
    task: Task,
    height: number,
    widthPct: number,
    readOnly: boolean,
    onToggle: () => void,
    slot?: TaskSlot,
    slotIndex?: number,
    /** Squares off the edge an overnight block is cut on. */
    edgeCut?: "top" | "bottom",
    /** Hover-revealed corner icon — "mark/handle missed", or delete while
     *  Cmd/Ctrl is held. See TaskBlockCard.gridMenuAction. */
    gridMenuAction?: { label: string; icon: ReactNode; onClick: () => void; danger?: boolean },
    /** The concrete calendar date represented by this task block. */
    dateISO?: string,
  ) => ReactNode;
  /**
   * Render prop for a merged block (two tasks sharing a `mergeGroupId` — see
   * lib/taskMerge.ts). Kept separate from `renderCard` rather than overloading
   * it with a second optional task: each half needs its own onToggle, and a
   * merged block has no single-task drag/resize/gridMenuAction to thread
   * through (see BlockLayout.kind's "merged" doc — those are v1 scope cuts).
   */
  renderMergedCard: (
    primary: MergedCardHalf,
    partner: MergedCardHalf,
    height: number,
    widthPct: number,
    dateISO?: string,
  ) => ReactNode;
}

export function WeekGrid({
  schedule,
  plansById,
  rituals,
  ritualCompletions,
  onToggleRitual,
  onToggleRitualStep,
  weekDates,
  todayKey,
  weekLabel,
  activeDay,
  calendarView,
  customDays,
  onDaySelect,
  onDayActions,
  onWeekPrev,
  onWeekNext,
  onWeekToday,
  onCalendarViewChange,
  onCustomDaysChange,
  onEditTask,
  onDeleteTask,
  onToggleTaskComplete,
  onToggleSlot,
  onCreateTaskAtTime,
  onMoveTask,
  onMoveRitual,
  onDuplicateTask,
  onDuplicateRitual,
  onOpenSession,
  onMarkMissed,
  onMarkSlotMissed,
  onOpenMissedRecovery,
  renderCard,
  renderMergedCard,
}: WeekGridProps) {
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const [dragCreate, setDragCreate] = useState<{ day: DayKey; startMin: number; endMin: number } | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const clearDragCreateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const createDragRef = useRef<{
    day: DayKey;
    columnEl: HTMLDivElement;
    pointerId: number;
    startClientY: number;
    startMin: number;
    dragging: boolean;
    lastEndMin: number;
  } | null>(null);

  // ── Cmd/Ctrl-drag to reschedule, relocate, or resize a task block ───────────
  // Three gestures share this one drag machinery, distinguished by `mode`:
  //  - "move" (grab the card body): both edges shift together, duration fixed,
  //    can cross into a different day column (see targetDay).
  //  - "resize-start" / "resize-end" (grab the top/bottom edge strip): only
  //    one edge moves, the other stays anchored, duration changes. Same-day
  //    only — targetDay is never updated away from sourceDay for these.
  // Preview state for the ghost block; the original block dims in place at
  // sourceDay while dragging (mirrors ScheduleApp's single-day dragMove
  // pattern), and the ghost itself follows the pointer into whichever
  // column — sourceDay or a different one — is currently hovered (targetDay).
  const [dragMove, setDragMove] = useState<{
    taskId: string; slotIndex: number; task: Task;
    sourceDay: DayKey; targetDay: DayKey; previewStartMin: number; previewDurationMin: number;
    // Set only for a tail resize (see below) — the ghost's true bedtime,
    // shown on its label instead of the visual anchor (the day handover)
    // previewStartMin renders it from.
    previewLabelStartMin?: number;
  } | null>(null);
  const moveDragRef = useRef<{
    taskId: string; slotIndex: number; task: Task; slot: TaskSlot;
    sourceDay: DayKey; targetDay: DayKey;
    mode: "move" | "resize-start" | "resize-end";
    duplicate: boolean;
    // Original block bounds (mapped-minute domain), captured once at
    // pointerdown — the anchor a resize holds fixed on one side.
    fixedStartMin: number; fixedEndMin: number;
    durationMin: number; grabOffsetMin: number; pointerId: number;
    dragging: boolean; startClientX: number; startClientY: number; columnEl: HTMLDivElement;
    currentPreviewStartMin: number; currentPreviewDurationMin: number;
    // True (unmapped) start-of-day minute of the slot being resized, always
    // equal to fixedStartMin except for a tail resize (below), where
    // fixedStartMin is pinned to the day handover for the ghost's geometry
    // and this is the only place the real bedtime survives to commit-time.
    trueStartMin: number;
    // A resize-end grabbed off the *continuation* of an overnight task (its
    // tail, drawn at the top of the next day) — see handleTaskBlockPointerDown.
    // Everything else about the drag (sourceDay/targetDay, ghost rendering)
    // stays anchored to that next day's column; only the final commit
    // redirects to the previous day's bucket, where the task actually lives.
    fromContinuationTail: boolean;
  } | null>(null);
  // Set true the instant a drag crosses the threshold; consumed by the
  // block's onClickCapture so the native click that otherwise follows
  // pointerup doesn't also open the edit sheet after a real drag.
  const suppressClickRef = useRef(false);

  // ── Routine drag (Cmd/Ctrl held) ──────────────────────────────────────────
  // Far smaller than the task drag above: no resize, no cross-day drop, no
  // duration to preserve — a routine mark is a point in the day, so the whole
  // gesture is "which minute is the pointer on now".
  const [ritualDrag, setRitualDrag] = useState<{ key: string; day: DayKey; previewMin: number } | null>(null);
  const ritualDragRef = useRef<{
    key: string; ritualId: string; stepId?: string; day: DayKey;
    pointerId: number; columnEl: HTMLDivElement;
    startClientY: number; dragging: boolean; previewMin: number;
  } | null>(null);
  // Consumed by the routine's own toggle handler so the click that follows
  // pointerup after a real drag doesn't also tick the routine off.
  const suppressRitualClickRef = useRef(false);
  const [isEditingSchedule, setIsEditingSchedule] = useState(false);
  // Alt advertises copy while schedule editing is active. The drag itself
  // captures this intent at pointer-down, so a keyup cannot turn a deliberate
  // duplicate into a move before the pointer is released.
  const [altHeld, setAltHeld] = useState(false);
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Alt") setAltHeld(true);
      if (e.key === "Escape") {
        createDragRef.current = null;
        moveDragRef.current = null;
        ritualDragRef.current = null;
        setDragCreate(null);
        setDragMove(null);
        setRitualDrag(null);
        setIsEditingSchedule(false);
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.key === "Alt") setAltHeld(false);
    }
    function onBlur() {
      setAltHeld(false);
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Built once per render, not once per task: this feeds a doubly-nested loop
  // (days -> untimed tasks), matching how ScheduleApp/IOSScheduleApp memoize it.
  const categoryMap = useMemo(() => categoriesById(schedule.categories), [schedule.categories]);

  const days = weekDates.map(({ day, date }) => {
    const dateISO = localISODate(date);
    const dayIsToday = dateISO === todayISO();
    const raw = sortTasksByTime(schedule.activities[day] ?? []).filter((t) => isTaskScheduledOn(t, dateISO, true, schedule.preferences?.startDate));
    const tasks = raw.map((t) => {
      const r = resolveOccurrence(t, dateISO);
      return dayIsToday ? r : { ...r, ...completionForDate(t, dateISO) };
    });
    // Yesterday's overnight tails, which finish inside this column. Resolved
    // against the *previous* date so a skipped or retimed occurrence carries in
    // what it actually ran. `activities` is weekday-keyed and dateless, so the
    // week boundary needs no special case: Monday's carry-in is the `sunday`
    // bucket read against the preceding Sunday's date.
    const prevDay = DAYS[(DAYS.indexOf(day) + 6) % 7];
    const prevISO = addDaysToISO(dateISO, -1);
    const carryIn = (schedule.activities[prevDay] ?? [])
      .filter((t) => isTaskScheduledOn(t, prevISO, true, schedule.preferences?.startDate))
      .map((t) => resolveOccurrence(t, prevISO));
    return { day, date, dateISO, dayIsToday, tasks, carryIn };
  });

  const hasCarryIn = days.some((d) => d.carryIn.some((t) => taskContinuations(t).length > 0));
  const startMin = getTimelineDisplayStartMinutes({
    dayStartTime: schedule.preferences?.dayStartTime,
    tasks: days.flatMap((day) => day.tasks.filter((t) => !t.allDay)),
    // A continuation begins at the handover, which is earlier than the window
    // would otherwise open — without this it would be clipped off the top.
    mustShowFromMinutes: hasCarryIn ? SCHEDULE_DAY_HANDOVER_MINUTES : undefined,
  });
  const endMin = TIMELINE_END_MINUTES;
  // null when the clock is outside the visible window — see getNowOnTimeline.
  const [now, setNow] = useState<number | null>(() => getNowOnTimeline(currentMinutes(), startMin, endMin));
  const totalPx = (endMin - startMin) * PX_MIN;
  const railLabels = buildTimelineGridMarks(startMin, endMin);

  useEffect(() => {
    setNow(getNowOnTimeline(currentMinutes(), startMin, endMin));
    const id = setInterval(
      () => setNow(getNowOnTimeline(currentMinutes(), startMin, endMin)),
      60_000,
    );
    return () => clearInterval(id);
  }, [endMin, startMin]);

  const didAutoScroll = useRef(false);
  useEffect(() => {
    if (didAutoScroll.current || !scrollRef.current) return;
    const showsToday = weekDates.some(({ date }) => localISODate(date) === todayISO());
    if (!showsToday) return;
    const offset = (Math.max(startMin, Math.min(currentMinutes(), endMin)) - startMin) * PX_MIN - 140;
    scrollRef.current.scrollTo({ top: Math.max(0, offset) });
    didAutoScroll.current = true;
  }, [endMin, startMin, weekDates]);

  useEffect(() => {
    if (!showCustomPicker) return;
    function handleClick(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setShowCustomPicker(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showCustomPicker]);

  useEffect(() => {
    let rafId: number | null = null;
    let pendingCreate: { day: DayKey; startMin: number; endMin: number } | null = null;

    function flush() {
      rafId = null;
      if (pendingCreate) {
        setDragCreate(pendingCreate);
        pendingCreate = null;
      }
    }

    function scheduleFlush() {
      if (rafId === null) rafId = requestAnimationFrame(flush);
    }

    function onPointerMove(e: PointerEvent) {
      const drag = createDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      if (!drag.dragging && Math.abs(e.clientY - drag.startClientY) < DRAG_THRESHOLD_PX) return;
      if (!drag.dragging) drag.dragging = true;

      e.preventDefault();
      const currentMin = pointerToMinutes(e.clientY, drag.columnEl, 0, PX_MIN * 60, startMin);
      const snapped = snapMinutes(currentMin);
      const clamped = clampMinutes(snapped, startMin, endMin - DRAG_MIN_DURATION);
      const nextEndMin = Math.max(clamped, drag.startMin + DRAG_MIN_DURATION);
      drag.lastEndMin = nextEndMin;
      if (
        pendingCreate?.day !== drag.day ||
        pendingCreate?.startMin !== drag.startMin ||
        pendingCreate?.endMin !== nextEndMin
      ) {
        pendingCreate = { day: drag.day, startMin: drag.startMin, endMin: nextEndMin };
        scheduleFlush();
      }
    }

    function onPointerUp(e: PointerEvent) {
      const drag = createDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      createDragRef.current = null;
      // No `if (!drag.dragging) return` here: a click that never crossed
      // DRAG_THRESHOLD_PX still names a time, it just doesn't name a length.
      // lastEndMin is seeded with the click default and overwritten by
      // onPointerMove once a drag starts, so both gestures read the same field.
      haptic("light");
      onCreateTaskAtTime(drag.day, drag.startMin, drag.lastEndMin);
      if (clearDragCreateTimerRef.current) clearTimeout(clearDragCreateTimerRef.current);
      clearDragCreateTimerRef.current = setTimeout(() => {
        setDragCreate(null);
        clearDragCreateTimerRef.current = null;
      }, 900);
    }

    function onPointerCancel(e: PointerEvent) {
      const drag = createDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      createDragRef.current = null;
      setDragCreate(null);
      if (clearDragCreateTimerRef.current) {
        clearTimeout(clearDragCreateTimerRef.current);
        clearDragCreateTimerRef.current = null;
      }
    }

    document.addEventListener("pointermove", onPointerMove, { passive: false });
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerCancel);
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerCancel);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (clearDragCreateTimerRef.current) clearTimeout(clearDragCreateTimerRef.current);
    };
  }, [endMin, onCreateTaskAtTime, startMin]);

  const displayLabel = (() => {
    if (calendarView === "7day") return weekLabel;
    if (weekDates.length === 0) return weekLabel;
    if (calendarView === "1day" && weekDates[0]) {
      return weekDates[0].date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    }
    const first = weekDates[0].date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const last = weekDates[weekDates.length - 1].date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    return `${first} – ${last}`;
  })();

  function toggleCustomDay(d: DayKey) {
    const sel = customDays.includes(d);
    if (sel) {
      if (customDays.length > 1) onCustomDaysChange(customDays.filter((x) => x !== d));
    } else {
      onCustomDaysChange([...customDays, d]);
    }
  }

  const cols = Math.max(1, weekDates.length);
  const gridTemplate = `${RAIL_W}px repeat(${cols}, minmax(${DAY_MIN_W}px, 1fr))`;
  const minGridWidth = RAIL_W + cols * DAY_MIN_W;
  const hasUntimed = days.some((d) => d.tasks.some((t) => t.allDay || parseTimeToMinutes(t.startTime) == null));

  function handleDayPointerDown(day: DayKey, e: ReactPointerEvent<HTMLDivElement>) {
    if (!isEditingSchedule) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-task-block],[data-ritual-mark]")) return;
    if (clearDragCreateTimerRef.current) {
      clearTimeout(clearDragCreateTimerRef.current);
      clearDragCreateTimerRef.current = null;
    }
    const columnEl = e.currentTarget;
    // Measured against the column's own rect, which is inside the scroller and
    // therefore already reflects scroll position. Adding scrollTop on top of it
    // double-counts — that is what made a click land hours off once the grid
    // had been scrolled.
    const rawMin = pointerToMinutes(e.clientY, columnEl, 0, PX_MIN * 60, startMin);
    const startMinSnapped = clampMinutes(snapMinutes(rawMin), startMin, endMin - DRAG_MIN_DURATION);
    createDragRef.current = {
      day,
      columnEl,
      pointerId: e.pointerId,
      startClientY: e.clientY,
      startMin: startMinSnapped,
      dragging: false,
      lastEndMin: Math.min(startMinSnapped + CLICK_DEFAULT_DURATION, endMin),
    };
    columnEl.setPointerCapture(e.pointerId);
  }

  // ── Edit-mode drag to reschedule, relocate, or resize a task block ──────────
  // Available on every column, any day (past, present, future). A
  // continuation block (the tail of an overnight task) is excluded from
  // "move" and "resize-start" — it belongs to the *previous* day's bucket, so
  // relocating it or dragging its start here would be ambiguous. Its bottom
  // edge is the one exception: it's the only on-screen handle for an
  // overnight task's actual end time (the top-of-window handle on the
  // *source* block can't reach past the day boundary), so "resize-end" is let
  // through and redirected to the previous day's bucket at commit time — see
  // fromContinuationTail below. See moveTaskSlot (lib/taskMutations.ts) for
  // what a commit writes for cross-day drops; resizes always commit same-day.
  function handleTaskBlockPointerDown(
    e: ReactPointerEvent<HTMLDivElement>,
    day: DayKey,
    isContinuation: boolean,
    layout: BlockLayout,
    mode: "move" | "resize-start" | "resize-end" = "move",
  ) {
    if (!onMoveTask) return;
    if (!isEditingSchedule) return;
    if (isContinuation && mode !== "resize-end") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button")) return; // checkbox / grid-menu icon
    e.stopPropagation(); // don't also let the day column's create-drag (or, for
    // the edge strips, the card's own "move" pointerdown) also fire
    const columnEl = (e.currentTarget as HTMLElement).closest<HTMLDivElement>("[data-day-col]");
    if (!columnEl) return;

    const slotStart = parseTimeToMinutes(layout.slot.startTime);
    if (slotStart == null) return;
    let slotEnd = parseTimeToMinutes(layout.slot.endTime) ?? slotStart + 30;
    if (slotEnd <= slotStart) slotEnd += 1440; // overnight
    const durationMin = slotEnd - slotStart;

    // layout.top/height are already in the mapped-minute domain PX_MIN
    // encodes (mapMinutesToTimeline), the same domain pointerToMinutes
    // resolves the pointer into — so grabOffset/newStart stay in that domain
    // right up until the final minutesToDisplayTime conversion on release.
    //
    // For a continuation this lands on the day handover (SCHEDULE_DAY_
    // HANDOVER_MINUTES) rather than the slot's true start: layout.top is
    // clamped to the window's own top by buildDayLayout, same as the block
    // is drawn. That's exactly the anchor the tail-resize ghost wants — it
    // should grow from the handover, not from a start that isn't even in
    // this column — so it's used as-is; only the commit needs the real
    // start, which trueStartMin (below) preserves separately.
    const blockStartMappedMin = startMin + layout.top / PX_MIN;
    const blockEndMappedMin = blockStartMappedMin + durationMin;

    // A resize grabs the edge itself (an 8px strip) and tracks the pointer
    // 1:1, no offset needed — unlike "move", there's no meaningful "where
    // within the block did you grab it" for an edge drag.
    let grabOffsetMin = 0;
    if (mode === "move") {
      const grabMin = pointerToMinutes(e.clientY, columnEl, 0, PX_MIN * 60, startMin);
      grabOffsetMin = clampMinutes(grabMin - blockStartMappedMin, 0, durationMin);
    }

    moveDragRef.current = {
      taskId: layout.task.id,
      slotIndex: layout.slotIndex,
      task: layout.task,
      slot: layout.slot,
      sourceDay: day,
      targetDay: day,
      mode,
      duplicate: mode === "move" && e.altKey && !!onDuplicateTask,
      fixedStartMin: blockStartMappedMin,
      fixedEndMin: blockEndMappedMin,
      durationMin,
      grabOffsetMin,
      pointerId: e.pointerId,
      dragging: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      columnEl,
      currentPreviewStartMin: blockStartMappedMin,
      currentPreviewDurationMin: durationMin,
      trueStartMin: slotStart,
      fromContinuationTail: isContinuation,
    };
  }

  function handleRitualPointerDown(
    e: ReactPointerEvent<HTMLElement>,
    day: DayKey,
    key: string,
    ritualId: string,
    stepId: string | undefined,
    markTopPx: number,
  ) {
    // Any fresh press starts from a clean slate. Clearing this only when a
    // click arrives leaves it stuck whenever a drag ends without one — pointer
    // released off the dot, or over a different one — and the next ordinary tap
    // on ANY routine is then silently swallowed.
    suppressRitualClickRef.current = false;
    if (!onMoveRitual) return;
    if (!isEditingSchedule) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const columnEl = (e.currentTarget as HTMLElement).closest<HTMLDivElement>("[data-day-col]");
    if (!columnEl) return;
    e.stopPropagation(); // don't also start the column's create-drag
    e.preventDefault();  // and don't let the browser start a native drag of the dot

    ritualDragRef.current = {
      key, ritualId, stepId, day,
      pointerId: e.pointerId,
      columnEl,
      startClientY: e.clientY,
      dragging: false,
      previewMin: startMin + markTopPx / PX_MIN,
    };
  }

  useEffect(() => {
    if (!onMoveRitual) return;
    const moveRitual = onMoveRitual;
    const duplicateRitual = onDuplicateRitual;

    // Deliberately no requestAnimationFrame batching here, unlike the task
    // drag. Pointer moves are already coalesced to about one per frame, so the
    // rAF bought nothing — and it costs: rAF is throttled in a background tab
    // and frozen outright in a hidden one, which leaves the preview stuck
    // wherever the last frame landed while the pointer moves on.
    function onPointerMove(e: PointerEvent) {
      const drag = ritualDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      // Same threshold discipline as the task drag: a few pixels of jitter
      // while clicking must not register as a move.
      if (!drag.dragging) {
        if (Math.abs(e.clientY - drag.startClientY) < DRAG_THRESHOLD_PX) return;
        drag.dragging = true;
        suppressRitualClickRef.current = true;
      }
      const raw = pointerToMinutes(e.clientY, drag.columnEl, 0, PX_MIN * 60, startMin);
      const next = clampMinutes(snapMinutes(raw), startMin, endMin);
      if (next === drag.previewMin) return; // same snapped minute — nothing to redraw
      drag.previewMin = next;
      setRitualDrag({ key: drag.key, day: drag.day, previewMin: next });
    }

    function onPointerUp(e: PointerEvent) {
      const drag = ritualDragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      ritualDragRef.current = null;
      setRitualDrag(null);
      if (!drag.dragging) return; // a modifier-click that never moved
      // Recomputed from the release position rather than reused from the last
      // rendered frame: the preview is rAF-driven, and rAF is throttled in a
      // background tab and frozen outright in a hidden one — trusting it would
      // commit wherever the last frame happened to land, or the origin if none
      // ever ran. Where the pointer actually let go is the answer either way.
      // Belt and braces on the suppression flag. Clearing it at the next
      // pointerdown covers a mouse or touch tap, but keyboard activation fires
      // a click with no pointer event at all — so also drop it on the next
      // macrotask, which runs after the click this pointerup is about to
      // produce and before anything the user does next.
      setTimeout(() => { suppressRitualClickRef.current = false; }, 0);
      const releaseMin = clampMinutes(
        snapMinutes(pointerToMinutes(e.clientY, drag.columnEl, 0, PX_MIN * 60, startMin)),
        startMin,
        endMin,
      );
      // Mapped-domain minutes read an overnight time as its hour plus 24h;
      // minutesToInputTime's own modulo brings it back.
      const nextTime = minutesToInputTime(releaseMin);
      // Read from the release event, not from React state: the keyup that
      // would clear `altHeld` can land during the drag, and what the user was
      // holding when they let go is what they meant.
      const commit = e.altKey && duplicateRitual ? duplicateRitual : moveRitual;
      commit(drag.ritualId, drag.stepId, nextTime);
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [onMoveRitual, onDuplicateRitual, startMin, endMin]);

  useEffect(() => {
    if (!onMoveTask) return;
    const moveTask = onMoveTask; // narrowed once — closures below can't retain the guard's narrowing
    const duplicateTask = onDuplicateTask;
    let rafId: number | null = null;
    let pendingPreviewMin: number | null = null;
    let pendingPreviewDuration: number | null = null;
    let pendingTargetDay: DayKey | null = null;

    function flush() {
      rafId = null;
      if (pendingPreviewMin !== null || pendingPreviewDuration !== null || pendingTargetDay !== null) {
        const min = pendingPreviewMin;
        const dur = pendingPreviewDuration;
        const target = pendingTargetDay;
        pendingPreviewMin = null;
        pendingPreviewDuration = null;
        pendingTargetDay = null;
        setDragMove((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            previewStartMin: min ?? prev.previewStartMin,
            previewDurationMin: dur ?? prev.previewDurationMin,
            targetDay: target ?? prev.targetDay,
          };
        });
      }
    }
    function scheduleFlush() {
      if (rafId === null) rafId = requestAnimationFrame(flush);
    }

    function onPointerMove(e: PointerEvent) {
      const drag = moveDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      if (!drag.dragging) {
        const distance = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
        if (distance < DRAG_THRESHOLD_PX) return;
        drag.dragging = true;
        suppressClickRef.current = true;
        haptic("medium");
        setDragMove({
          taskId: drag.taskId, slotIndex: drag.slotIndex, task: drag.task,
          sourceDay: drag.sourceDay, targetDay: drag.targetDay,
          previewStartMin: drag.currentPreviewStartMin, previewDurationMin: drag.currentPreviewDurationMin,
          previewLabelStartMin: drag.fromContinuationTail ? drag.trueStartMin : undefined,
        });
      }
      e.preventDefault();
      // Vertical position always reads against the *origin* column's rect —
      // every day column shares the same top offset in this layout (one flex
      // row, no per-column vertical shift), so the minute math is identical
      // regardless of which day is currently hovered.
      const currentMin = pointerToMinutes(e.clientY, drag.columnEl, 0, PX_MIN * 60, startMin);

      let newStartMin: number;
      let newDurationMin: number;
      if (drag.mode === "move") {
        newStartMin = clampMinutes(snapMinutes(currentMin - drag.grabOffsetMin), startMin, endMin - drag.durationMin);
        newDurationMin = drag.durationMin; // fixed — both edges shift together
      } else if (drag.mode === "resize-start") {
        // Top edge follows the pointer; the bottom edge (fixedEndMin) stays put.
        newStartMin = clampMinutes(snapMinutes(currentMin), startMin, drag.fixedEndMin - DRAG_MIN_DURATION);
        newDurationMin = drag.fixedEndMin - newStartMin;
      } else {
        // resize-end: bottom edge follows the pointer; the top edge (fixedStartMin) stays put.
        newStartMin = drag.fixedStartMin;
        const newEndMin = clampMinutes(snapMinutes(currentMin), drag.fixedStartMin + DRAG_MIN_DURATION, endMin);
        newDurationMin = newEndMin - drag.fixedStartMin;
      }
      drag.currentPreviewStartMin = newStartMin;
      drag.currentPreviewDurationMin = newDurationMin;
      if (pendingPreviewMin !== newStartMin || pendingPreviewDuration !== newDurationMin) {
        pendingPreviewMin = newStartMin;
        pendingPreviewDuration = newDurationMin;
        scheduleFlush();
      }

      // Horizontal position picks the day — "move" only. A resize never
      // changes which day the block is on, so target stays pinned to source.
      if (drag.mode !== "move") return;
      // Hit-test whatever's under the pointer right now. If it's outside any
      // column (over the header, the time rail, or off-grid), keep the last
      // known target rather than snapping back to origin — avoids flicker
      // near the grid's edges.
      const hitEl = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLDivElement>("[data-day-col]");
      const hitDay = hitEl?.dataset.dayCol as DayKey | undefined;
      if (hitDay && hitDay !== drag.targetDay) {
        drag.targetDay = hitDay;
        pendingTargetDay = hitDay;
        scheduleFlush();
      }
    }

    function onPointerUp(e: PointerEvent) {
      const drag = moveDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      moveDragRef.current = null;
      pendingPreviewMin = null;
      pendingPreviewDuration = null;
      pendingTargetDay = null;
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      if (!drag.dragging) {
        // Modifier held, but released without crossing the threshold — no
        // click was suppressed, so this falls through to the normal
        // click-to-edit behavior exactly as if the modifier weren't held.
        setDragMove(null);
        return;
      }
      e.preventDefault();
      const newStartMin = drag.currentPreviewStartMin;
      const newEndMin = newStartMin + drag.currentPreviewDurationMin;
      const targetDateISO = localISODate(
        weekDates.find((w) => w.day === drag.targetDay)?.date
          ?? weekDates.find((w) => w.day === drag.sourceDay)!.date
      );
      const commitTask = drag.duplicate && duplicateTask ? duplicateTask : moveTask;
      if (drag.fromContinuationTail) {
        // The ghost lived in the *next* day's column (targetDateISO above),
        // but the slot itself is still filed under the previous day — commit
        // there instead, with the real bedtime (trueStartMin) rather than the
        // handover the ghost was anchored to.
        const commitDay = DAYS[(DAYS.indexOf(drag.sourceDay) + 6) % 7];
        const commitDateISO = addDaysToISO(targetDateISO, -1);
        commitTask(
          drag.taskId, commitDay, drag.slotIndex, commitDay, commitDateISO,
          minutesToDisplayTime(drag.trueStartMin), minutesToDisplayTime(newEndMin),
        );
      } else {
        commitTask(
          drag.taskId, drag.sourceDay, drag.slotIndex, drag.targetDay, targetDateISO,
          minutesToDisplayTime(newStartMin), minutesToDisplayTime(newEndMin),
        );
      }
      haptic("light");
      setDragMove(null);
    }

    function onPointerCancel(e: PointerEvent) {
      const drag = moveDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      moveDragRef.current = null;
      pendingPreviewMin = null;
      pendingPreviewDuration = null;
      pendingTargetDay = null;
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      setDragMove(null);
    }

    document.addEventListener("pointermove", onPointerMove, { passive: false });
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("pointercancel", onPointerCancel);
    return () => {
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerCancel);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [endMin, onMoveTask, startMin, weekDates]);

  return (
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden">

      {/* ── Nav bar ─────────────────────────────────────────────────────────── */}
      <div className="relative z-40 mb-8 flex shrink-0 items-start justify-between gap-6">
        <div className="min-w-0">
          <span className="block min-w-0 truncate text-[17px] font-semibold leading-none text-neutral-950 dark:text-white">
            {displayLabel}
          </span>

          <div className="relative mt-5 flex h-11 w-[274px] shrink-0 items-center rounded-[14px] border border-neutral-200 bg-white p-1 dark:border-white/[0.08] dark:bg-neutral-900">
            {(["1day", "3day", "7day", "custom3"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  haptic("light");
                  onCalendarViewChange(v);
                  setShowCustomPicker(v === "custom3");
                }}
                className={`flex h-full flex-1 items-center justify-center rounded-[10px] text-[13px] font-semibold transition-colors ${
                  calendarView === v
                    ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
                    : "text-neutral-500 hover:bg-neutral-100/80 hover:text-neutral-700 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-200"
                }`}
              >
                {VIEW_LABELS[v]}
              </button>
            ))}

            <AnimatePresence>
              {calendarView === "custom3" && showCustomPicker && (
                <m.div
                  ref={pickerRef}
                  initial={{ opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute left-0 top-full z-50 mt-2 w-72 rounded-2xl border border-neutral-200 bg-white p-3 dark:border-white/[0.08] dark:bg-neutral-900"
                >
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Pick days · {customDays.length} selected
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {DAYS.map((d) => {
                      const sel = customDays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => toggleCustomDay(d)}
                          className={`rounded-lg px-2.5 py-1 text-[12px] font-semibold transition-colors ${
                            sel
                              ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                              : "border border-neutral-200 text-neutral-500 hover:border-neutral-300 hover:text-neutral-700 dark:border-white/10 dark:text-neutral-400 dark:hover:border-white/20"
                          }`}
                        >
                          {DAY_SHORT[d]}
                        </button>
                      );
                    })}
                  </div>
                  {customDays.length >= 1 && (
                    <Button size="sm" fullWidth onClick={() => setShowCustomPicker(false)} className="mt-3">
                      Done
                    </Button>
                  )}
                </m.div>
              )}
            </AnimatePresence>
          </div>
        </div>

          <div className="flex shrink-0 items-center gap-2 pt-7">
            <Button
              variant={isEditingSchedule ? "primary" : "secondary"}
              size="md"
              aria-pressed={isEditingSchedule}
              onClick={() => { haptic("light"); setIsEditingSchedule((editing) => !editing); }}
              icon={isEditingSchedule ? <IconCheck size={16} strokeWidth={2.4} /> : <IconEdit size={16} strokeWidth={2.2} />}
            >
              {isEditingSchedule ? "Done editing" : "Edit schedule"}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => { haptic("light"); onWeekToday(); }} className="mr-2">
              Today
            </Button>
            <IconButton label="Previous week" variant="ghost" size="md" onClick={() => { haptic("light"); onWeekPrev(); }}>
              <IconChevronLeft size={20} strokeWidth={2.2} />
            </IconButton>
            <IconButton label="Next week" variant="ghost" size="md" onClick={() => { haptic("light"); onWeekNext(); }}>
              <IconChevronRight size={20} strokeWidth={2.2} />
            </IconButton>
          </div>
      </div>

      {/* One scroller for BOTH axes. A nested y-scroller would become an
          x-scroll container too (overflow-y:auto forces overflow-x away from
          visible), and `sticky left-0` inside it would resolve against a box
          whose scrollLeft is permanently 0 — i.e. do nothing. Sticky only
          works against the scrollport that actually moves. */}
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto overscroll-contain rounded-2xl border border-neutral-200 bg-white dark:border-white/[0.08] dark:bg-neutral-950"
      >
        <div className="min-w-full" style={{ width: `max(100%, ${minGridWidth}px)` }}>
          {/* ── Fixed day-header row ─────────────────────────────────────────────── */}
          <div
            className="sticky top-0 z-30 grid h-[76px] border-b border-neutral-200 bg-white dark:border-white/[0.07] dark:bg-neutral-950"
            style={{ gridTemplateColumns: gridTemplate }}
          >
            <div className="sticky left-0 z-10 border-r border-neutral-200 bg-white dark:border-white/[0.07] dark:bg-neutral-950" />
            {days.map(({ day, date, dayIsToday }) => {
              const isActive = day === activeDay;
              // Vacation mode: a day off gets a quiet sky wash and a beach mark.
              const isOff = isOnVacation(schedule.preferences?.vacations, localISODate(date));
              return (
                <div
                  key={day}
                  className={`group relative flex border-r border-neutral-200 transition-colors last:border-r-0 dark:border-white/[0.07] ${
                    isActive ? "bg-neutral-950 dark:bg-white" : isOff ? "bg-sky-500/[0.07] hover:bg-sky-500/[0.12] dark:bg-sky-400/[0.07]" : "hover:bg-neutral-50 dark:hover:bg-white/[0.04]"
                  }`}
                >
                  {isOff && (
                    <IconBeach
                      size={14}
                      strokeWidth={2}
                      aria-hidden="true"
                      className={`pointer-events-none absolute left-1.5 top-1.5 ${isActive ? "text-sky-300 dark:text-sky-700" : "text-sky-700 dark:text-sky-300"}`}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => { haptic("light"); onDaySelect(day); }}
                    className="flex flex-1 flex-col items-center justify-center gap-2"
                  >
                    <span className={`text-[13px] font-semibold leading-none ${
                      isActive ? "text-white/90 dark:text-neutral-900" : dayIsToday ? "text-rose-500" : "text-neutral-600 dark:text-neutral-300"
                    }`}>
                      {DAY_SHORT[day]}
                    </span>
                    <span className={`text-[22px] font-extrabold tabular-nums leading-none ${
                      isActive ? "text-white dark:text-neutral-900" : dayIsToday ? "text-rose-500" : "text-neutral-900 dark:text-neutral-100"
                    }`}>
                      {date.getDate()}
                    </span>
                    {isOff && <span className="sr-only">Time off</span>}
                  </button>
                  {onDayActions && (
                    <button
                      type="button"
                      aria-label={`${DAY_SHORT[day]} actions — swap, duplicate or clear day`}
                      onClick={(e) => { e.stopPropagation(); haptic("light"); onDayActions(day); }}
                      className={`absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full opacity-70 transition-opacity hover:opacity-100 focus-visible:opacity-100 ${
                        isActive
                          ? "text-white/80 hover:bg-white/15 dark:text-neutral-900/70 dark:hover:bg-black/10"
                          : "text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-white/[0.08]"
                      }`}
                    >
                      <IconDotsVertical size={14} strokeWidth={2} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

        {/* All-day / untimed band */}
        {hasUntimed && (
          <div className="grid border-b border-neutral-200 dark:border-white/[0.07]" style={{ gridTemplateColumns: gridTemplate }}>
            <div className="sticky left-0 z-20 flex items-start justify-end border-r border-neutral-200 bg-white px-2 pt-2 dark:border-white/[0.07] dark:bg-neutral-950">
              <span className="text-[9px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">Any time</span>
            </div>
            {days.map(({ day, tasks, dayIsToday, dateISO }) => {
              const untimed = tasks.filter((t) => t.allDay || parseTimeToMinutes(t.startTime) == null);
              return (
                <div key={day} className="flex flex-col gap-1 border-r border-neutral-100 p-1.5 last:border-r-0 dark:border-white/[0.06]">
                  {untimed.map((task) => {
                    const identity = taskIdentity(task, categoryMap);
                    const hex = identity.color ? categoryHex(identity.color) : NEUTRAL_UNTIMED_HEX;
                    const linkedPlan = task.planId ? plansById.get(task.planId) ?? null : null;
                    const state = resolveTaskState(task, getTaskSubtaskSummary(task, linkedPlan).totalCount);
                    const done = state === "completed";
                    const missed = state === "missed";
                    return (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => onEditTask(task, dateISO)}
                        className={`flex min-h-11 items-center gap-1.5 rounded-lg border border-neutral-200/70 bg-white px-2 py-1 text-left dark:border-white/[0.08] dark:bg-neutral-900 ${done || missed ? "opacity-60" : ""}`}
                      >
                        {missed ? <IconX size={11} strokeWidth={3} aria-hidden="true" className="shrink-0 text-rose-600 dark:text-rose-400" /> : <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: hex }} />}
                        <span className={`truncate text-[11px] font-semibold ${done ? "text-neutral-400 line-through dark:text-neutral-500" : missed ? "text-neutral-400 line-through decoration-rose-400 dark:text-neutral-500" : "text-neutral-800 dark:text-neutral-200"}`}>
                          {task.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}

        {/* Time grid */}
        <div
          className="relative flex"
          style={{ height: totalPx }}
        >
          {/* Time rail. z-20 so day-column content passes under it while the
              grid scrolls sideways; still below the header row's z-30 so the
              two don't fight over the corner. */}
          <div className="sticky left-0 z-20 shrink-0 border-r border-neutral-200 bg-white dark:border-white/[0.07] dark:bg-neutral-950" style={{ width: RAIL_W }}>
            {railLabels.map((m) => {
              const onHour = m % 60 === 0;
              const isFirst = m === startMin;
              return (
                <span
                  key={m}
                  className={`absolute right-3 whitespace-nowrap tabular-nums ${isFirst ? "" : "-translate-y-1/2"} ${
                    onHour
                      ? "text-[11px] font-bold text-neutral-500 dark:text-neutral-300"
                      : "text-[10px] font-semibold text-neutral-500 dark:text-neutral-400"
                  }`}
                  style={{ top: isFirst ? 14 : (m - startMin) * PX_MIN }}
                >
                  {fmtRail(m)}
                </span>
              );
            })}
          </div>

          {/* Day columns */}
          {days.map(({ day, dayIsToday, dateISO, tasks, carryIn }) => {
            const { timed } = buildDayLayout(tasks, startMin, endMin, carryIn);
            const ritualMarks = buildRitualMarks(rituals, dateISO, startMin, endMin, schedule.preferences?.startDate);
            const completedRituals = new Set(
              ritualCompletions.filter((c) => c.date === dateISO).map((c) => c.ritualId),
            );
            // The per-occurrence analogue of completedRituals, for a "times"
            // ritual's individual occurrences — completedRituals only knows
            // "some row exists for this ritual today," which can't tell one
            // occurrence's checkbox from another's.
            const completedRitualSteps = new Set(
              ritualCompletions
                .filter((c) => c.date === dateISO && c.stepId)
                .map((c) => `${c.ritualId}:${c.stepId}`),
            );
            const showNow = dayIsToday && now !== null;
            const readOnly = !dayIsToday;
            // Only the column currently under the pointer during a genuine
            // cross-day drag gets the drop-target treatment — hovering back
            // over the origin column mid-drag is just "dragging," not
            // "targeting a drop."
            const isCrossDayDropTarget =
              dragMove != null && dragMove.targetDay === day && dragMove.targetDay !== dragMove.sourceDay;
            return (
              <div
                key={day}
                data-day-col={day}
                className={`relative min-w-0 flex-1 border-r border-neutral-200 last:border-r-0 dark:border-white/[0.06] transition-colors duration-100 ${
                  isCrossDayDropTarget
                    ? "bg-neutral-100/80 outline outline-1 -outline-offset-1 outline-neutral-300 dark:bg-white/[0.05] dark:outline-white/15"
                    : ""
                }`}
                onPointerDown={(e) => handleDayPointerDown(day, e)}
              >
                <div className="pointer-events-none absolute inset-0">
                  {railLabels.map((m) => {
                    const onHour = m % 60 === 0;
                    return (
                      <div
                        key={`${day}-grid-${m}`}
                        className={`absolute left-0 right-0 border-t ${
                          onHour
                            ? "border-neutral-100/90 dark:border-white/[0.05]"
                            : "border-dashed border-neutral-200/70 dark:border-white/[0.045]"
                        }`}
                        style={{ top: (m - startMin) * PX_MIN }}
                      />
                    );
                  })}
                </div>

                {timed.map((layout) => {
                  const isContinuation = layout.kind === "continuation";
                  const isMerged = layout.kind === "merged";
                  // The source block is cut at the bottom by the day's end; the
                  // continuation is cut at the top by the same instant.
                  const cutAtBottom =
                    !isContinuation &&
                    taskContinuations(layout.task, endMin).some((c) => c.slotIndex === layout.slotIndex);
                  const visualHeight = Math.max(22, layout.height - TASK_VERTICAL_INSET * 2);
                  const linkedPlan = layout.task.planId ? plansById.get(layout.task.planId) ?? null : null;
                  const allSubtaskIds = getTaskCheckableItems(layout.task, linkedPlan).map((item) => item.id);
                  // Multi-slot tasks complete AND miss per phase — reading the
                  // whole-task `completed`/`missed` flags here (as this used to)
                  // makes every block of a repeated-same-day task show the same
                  // state the moment any ONE of them changes, with no way to
                  // tell the blocks apart. A single-slot task keeps the
                  // whole-task flags (there's only one phase to have).
                  const totalSlots = getSlots(layout.task).length;
                  const slotDone = totalSlots > 1
                    ? (layout.task.completedSlotIndices ?? []).includes(layout.slotIndex)
                    : !!layout.task.completed;
                  const slotMissed = totalSlots > 1
                    ? (layout.task.missedSlotIndices ?? []).includes(layout.slotIndex)
                    : !!layout.task.missed;
                  // The block you should be executing right now — green ring
                  // (progress signal). Sanctioned chrome-led depth → data-glass.
                  const nowPx = now === null ? null : (now - startMin) * PX_MIN;
                  const isCurrent =
                    dayIsToday &&
                    !slotDone &&
                    !slotMissed &&
                    nowPx !== null &&
                    nowPx >= layout.top &&
                    nowPx < layout.top + layout.height;
                  // Passed unresolved today, but nobody's flagged it either
                  // way yet — a passive "this is already late" signal.
                  // Deliberately distinct from `missed` (a manual, resolved
                  // state): amber, not rose, and purely informational — it
                  // doesn't change behavior or get written anywhere.
                  // Commitments are held time, not work to be late on.
                  const isOverdue =
                    dayIsToday &&
                    !slotDone &&
                    !slotMissed &&
                    isTrackedTask(layout.task) &&
                    nowPx !== null &&
                    nowPx >= layout.top + layout.height;
                  // Dims the *origin* block for the whole drag, regardless of
                  // which column the ghost is currently hovering over.
                  const isBeingMoved =
                    dragMove?.taskId === layout.task.id && dragMove?.slotIndex === layout.slotIndex && dragMove?.sourceDay === day;
                  // Merged blocks don't drag or resize in v1 — whose edges
                  // would move is genuinely ambiguous with two tasks in one
                  // block; each half's time still edits independently via
                  // its own TaskSheet. See BlockLayout.kind's "merged" doc.
                  const canDragToMove = !!onMoveTask && !isContinuation && !isMerged;
                  // The tail's bottom edge is the one continuation handle
                  // that *is* meaningful — see handleTaskBlockPointerDown.
                  const canResizeEnd = !!onMoveTask && !isMerged;
                  // The block's single hover-revealed corner icon.
                  //
                  // Cmd/Ctrl held wins the slot outright and turns it into
                  // delete: a trash that showed on every plain hover was too
                  // easy to clip while sweeping the mouse across a dense week,
                  // and this surface already asks for the same modifier to
                  // drag-to-retime, so it is a key the user is holding anyway.
                  // Gated on the same `!readOnly && !isContinuation` as the
                  // delete callback used to be — a past column or an overnight
                  // tail writes to the wrong day's bucket.
                  //
                  // Otherwise: "mark missed" (today, not yet missed/done) or
                  // "handle missed" (any column showing an already-missed
                  // occurrence — completionForDate above already resolved the
                  // right historical flag for past days). Never on a continuation.
                  // A multi-slot task's mark-missed dispatches per-phase
                  // (onMarkSlotMissed) instead of whole-task (onMarkMissed).
                  // No corner menu on a merged block in v1 either — with two
                  // tasks in one card there's no single "this block" to
                  // delete/mark-missed; use each half's own TaskSheet.
                  const gridMenuAction = isContinuation || isMerged
                    ? undefined
                    : isEditingSchedule && !readOnly
                    ? {
                        label: totalSlots > 1 ? "Delete time block" : "Delete task",
                        icon: <IconTrash size={13} strokeWidth={2} />,
                        onClick: () => onDeleteTask(
                          layout.task.id,
                          day,
                          dateISO,
                          totalSlots > 1 ? layout.slotIndex : undefined,
                        ),
                        danger: true,
                      }
                    : slotMissed && onOpenMissedRecovery
                    ? { label: "Handle missed", icon: <IconAlertTriangle size={13} strokeWidth={2} />, onClick: () => onOpenMissedRecovery({ task: layout.task, plan: linkedPlan, dateISO }) }
                    : dayIsToday && !slotMissed && !slotDone && isTrackedTask(layout.task) && (totalSlots > 1 ? onMarkSlotMissed : onMarkMissed)
                    ? {
                        label: "Mark missed",
                        icon: <IconClockX size={13} strokeWidth={2.5} />,
                        onClick: () =>
                          totalSlots > 1
                            ? onMarkSlotMissed!(layout.task.id, layout.slotIndex, day, dateISO)
                            : onMarkMissed!(layout.task.id, allSubtaskIds, day, dateISO),
                      }
                    : undefined;
                  return (
                    <div
                      // `kind` is part of the key because a daily overnight task
                      // renders twice in the same column — today's block and
                      // yesterday's tail — with the same id and slot index.
                      key={`${layout.kind}-${layout.task.id}-${layout.slotIndex}`}
                      data-task-block
                      data-glass={isCurrent ? "" : undefined}
                      // rounded-[8px] here, not [10px]: this ring/glow wraps
                      // TaskBlockCard's own grid rendering, whose corners are
                      // gridRadius's 8px (components/TaskBlockCard.tsx) — a
                      // mismatched outer radius left a visible gap between
                      // the status highlight and the card it's meant to trace.
                      className={`absolute ${isCurrent ? "rounded-[8px] shadow-now" : ""} ${
                        isOverdue ? "rounded-[8px] ring-1 ring-amber-400/70 dark:ring-amber-500/50" : ""
                      } ${isBeingMoved && !altHeld ? "opacity-30" : ""} ${
                        // `[&_*]:` reaches the card inside. TaskBlockCard sets
                        // its own cursor-pointer on the element that actually
                        // sits under the mouse, so a bare cursor-* here never
                        // showed — the grab affordance has been invisible on
                        // task blocks since it was added. `active:` flips grab
                        // to grabbing the instant the mouse is down, same as
                        // Google Calendar/Teams — a cursor that never changes
                        // through the gesture reads as decorative, not real
                        // feedback.
                        canDragToMove && isEditingSchedule
                          ? altHeld
                            ? "cursor-copy [&_*]:cursor-copy"
                            : "cursor-grab [&_*]:cursor-grab active:cursor-grabbing [&_*]:active:cursor-grabbing"
                          : ""
                      }`}
                      style={{
                        top: layout.top + TASK_VERTICAL_INSET,
                        height: visualHeight,
                        left: `calc(${layout.leftPct}% + 5px)`,
                        width: `calc(${layout.widthPct}% - 10px)`,
                        minHeight: 22,
                      }}
                      onPointerDown={canDragToMove ? (e) => handleTaskBlockPointerDown(e, day, isContinuation, layout) : undefined}
                      onClickCapture={
                        // Also gated on canResizeEnd: a continuation can't
                        // start a "move" (no onPointerDown above), but its
                        // resize-end handle can still start a drag, and the
                        // native click that follows release must be consumed
                        // here too or it leaks through to suppress some
                        // unrelated block's next click instead.
                        canDragToMove || canResizeEnd
                          ? (e) => {
                              if (suppressClickRef.current) {
                                e.preventDefault();
                                e.stopPropagation();
                                suppressClickRef.current = false;
                              }
                            }
                          : undefined
                      }
                    >
                        {/* Edit-mode resize handles — grab the top or bottom edge
                          to extend/shrink just that side, independent of the
                          "move" gesture that covers the rest of the card. A
                          continuation only gets the bottom one: its top isn't
                          the task's real start (see canResizeEnd above).
                          Taller than the visible grip (h-3 vs the 3px bar) so
                          the hit target is easier to land than the affordance
                          alone would suggest — same idea as Google Calendar's
                          edge handles, which grab well past their own pixels.
                          `group` lets the strip's hover wash and the grip's
                          own grow-and-recolor read as one reaction instead of
                          two independent hovers. */}
                        {isEditingSchedule && (canDragToMove || canResizeEnd) && (
                        <>
                          {canDragToMove && (
                            <div
                              className="group absolute inset-x-0 top-0 z-[1] flex h-3 cursor-ns-resize items-start justify-center rounded-t-[6px] pt-1 transition-colors hover:bg-emerald-500/10"
                              onPointerDown={(e) => handleTaskBlockPointerDown(e, day, isContinuation, layout, "resize-start")}
                            >
                              <div className="h-[3px] w-7 rounded-full bg-neutral-600/60 shadow-[0_0_0_1px_rgba(0,0,0,0.06)] transition-all duration-150 group-hover:h-[5px] group-hover:w-9 group-hover:bg-emerald-500 group-hover:shadow-[0_1px_6px_rgba(16,185,129,0.55)] dark:bg-white/45 dark:group-hover:bg-emerald-400" />
                            </div>
                          )}
                          {canResizeEnd && (
                            <div
                              className="group absolute inset-x-0 bottom-0 z-[1] flex h-3 cursor-ns-resize items-end justify-center rounded-b-[6px] pb-1 transition-colors hover:bg-emerald-500/10"
                              onPointerDown={(e) => handleTaskBlockPointerDown(e, day, isContinuation, layout, "resize-end")}
                            >
                              <div className="h-[3px] w-7 rounded-full bg-neutral-600/60 shadow-[0_0_0_1px_rgba(0,0,0,0.06)] transition-all duration-150 group-hover:h-[5px] group-hover:w-9 group-hover:bg-emerald-500 group-hover:shadow-[0_1px_6px_rgba(16,185,129,0.55)] dark:bg-white/45 dark:group-hover:bg-emerald-400" />
                            </div>
                          )}
                        </>
                      )}
                      {isMerged && layout.partner ? (() => {
                        const partner = layout.partner;
                        const partnerTotalSlots = getSlots(partner.task).length;
                        const partnerSubtaskIds = getTaskCheckableItems(
                          partner.task,
                          partner.task.planId ? plansById.get(partner.task.planId) ?? null : null
                        ).map((item) => item.id);
                        return renderMergedCard(
                          {
                            task: layout.task,
                            slot: layout.slot,
                            slotIndex: layout.slotIndex,
                            onToggle: () => {
                              if (totalSlots > 1) onToggleSlot(layout.task.id, layout.slotIndex, day, dateISO);
                              else onToggleTaskComplete(layout.task.id, allSubtaskIds, day, dateISO);
                            },
                          },
                          {
                            task: partner.task,
                            slot: partner.slot,
                            slotIndex: partner.slotIndex,
                            onToggle: () => {
                              if (partnerTotalSlots > 1) onToggleSlot(partner.task.id, partner.slotIndex, day, dateISO);
                              else onToggleTaskComplete(partner.task.id, partnerSubtaskIds, day, dateISO);
                            },
                          },
                          layout.height,
                          layout.widthPct,
                          dateISO,
                        );
                      })() : renderCard(
                        layout.task,
                        layout.height,
                        layout.widthPct,
                        // A continuation is read-only even in today's column:
                        // `day`/`dateISO` here are *this* column's, but the task
                        // lives in the previous day's bucket, so completing or
                        // deleting through it would write to the wrong day.
                        readOnly || isContinuation || isEditingSchedule,
                        () => {
                          if (isContinuation) return;
                          if (totalSlots > 1) onToggleSlot(layout.task.id, layout.slotIndex, day, dateISO);
                          else onToggleTaskComplete(layout.task.id, allSubtaskIds, day, dateISO);
                        },
                        layout.slot,
                        layout.slotIndex,
                        isContinuation ? "top" : cutAtBottom ? "bottom" : undefined,
                        gridMenuAction,
                        dateISO,
                      )}
                    </div>
                  );
                })}

                {/* Run sessions, read-only: a chip at the run's time (any-time runs
                    at the top of the day) that opens its detail. */}
                {sessionsForDate(schedule, dateISO).map((session) => {
                  const mins = session.startTime ? parseTimeToMinutes(session.startTime) : null;
                  const mapped = mins == null ? startMin : mapMinutesToTimeline(mins, startMin, endMin);
                  if (mapped < startMin || mapped > endMin) return null;
                  const done = session.status === "done";
                  return (
                    <button
                      key={`session-${session.id}`}
                      type="button"
                      data-session-mark
                      title={`${session.title} · ${headline(session)}`}
                      onClick={() => onOpenSession?.(session.id)}
                      className={`absolute left-1 z-[6] flex max-w-[calc(100%-0.5rem)] items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        done
                          ? "border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300"
                          : "border-neutral-200 bg-white text-neutral-700 dark:border-white/10 dark:bg-neutral-900 dark:text-neutral-200"
                      }`}
                      style={{ top: (mapped - startMin) * PX_MIN }}
                    >
                      {done ? <IconCheck size={12} strokeWidth={2.6} aria-hidden /> : <IconRun size={12} strokeWidth={2.2} aria-hidden />}
                      <span className="truncate">{session.title}</span>
                    </button>
                  );
                })}

                {ritualMarks.map((mark) => (
                  <div
                    key={`ritual-${mark.top}`}
                    data-ritual-mark
                    className="absolute right-1.5 z-[5] flex max-w-[70%] -translate-y-1/2 flex-row-reverse flex-wrap items-center justify-start gap-1"
                    style={{ top: mark.top }}
                  >
                    {/* The name is revealed by the dot itself expanding into a
                        capsule (see RitualStrip) — no floating tooltip layer. */}
                    {mark.occurrences.map((occ) => {
                      const key = occ.stepId ? `${occ.ritual.id}:${occ.stepId}` : occ.ritual.id;
                      const completed = occ.stepId
                        ? completedRitualSteps.has(key)
                        : completedRituals.has(occ.ritual.id);
                      const isBeingDragged = ritualDrag?.key === key && ritualDrag.day === day;
                      return (
                        <RitualStrip
                          key={key}
                          ritual={occ.ritual}
                          time={occ.time}
                          completed={completed}
                          grabbable={!!onMoveRitual && isEditingSchedule}
                          copying={altHeld && !!onDuplicateRitual}
                          // Fading the source says "this is leaving". With Alt
                          // held it isn't — the original stays and a copy lands.
                          dragging={isBeingDragged && !altHeld}
                          onPointerDown={
                            onMoveRitual
                              ? (e) => handleRitualPointerDown(e, day, key, occ.ritual.id, occ.stepId, mark.top)
                              : undefined
                          }
                          onToggle={() => {
                            // A drag ends in a click; that click must not also
                            // tick the routine off.
                            if (suppressRitualClickRef.current) {
                              suppressRitualClickRef.current = false;
                              return;
                            }
                            occ.stepId
                              ? onToggleRitualStep(occ.ritual.id, occ.stepId, dateISO)
                              : onToggleRitual(occ.ritual.id, dateISO);
                          }}
                        />
                      );
                    })}
                  </div>
                ))}

                {/* Where the routine will land. A routine is a point on the
                    day rather than a block, so the preview is a rule with the
                    time on it — the same information a ghost block would carry,
                    without pretending it has a duration. */}
                {ritualDrag?.day === day && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-20 -translate-y-1/2"
                    style={{ top: (ritualDrag.previewMin - startMin) * PX_MIN }}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                      <span className="h-px flex-1 bg-emerald-500/70" />
                      <span className="flex items-center gap-1 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                        {altHeld && onDuplicateRitual && <span aria-hidden>+</span>}
                        <span className="tabular-nums">
                          {fmtRail(((ritualDrag.previewMin % 1440) + 1440) % 1440)}
                        </span>
                      </span>
                    </div>
                  </div>
                )}

                {dragCreate?.day === day && (() => {
                  const top = (dragCreate.startMin - startMin) * PX_MIN;
                  const height = Math.max((dragCreate.endMin - dragCreate.startMin) * PX_MIN, 24);
                  const showDuration = dragCreate.endMin - dragCreate.startMin >= 30;
                  return (
                    <div
                      className="pointer-events-none absolute left-0.5 right-0.5 z-[15]"
                      style={{ top, height }}
                    >
                      <TimelineDraftCard
                        startLabel={minutesToDisplayTime(dragCreate.startMin)}
                        endLabel={minutesToDisplayTime(dragCreate.endMin)}
                        durationLabel={showDuration ? `${Math.max(0, Math.round(dragCreate.endMin - dragCreate.startMin))}m` : null}
                        compact={height < 56}
                        className="h-full"
                      />
                    </div>
                  );
                })()}

                {/* Drag ghost — covers move, resize-start, and resize-end
                    alike, since all three just drive previewStartMin/
                    previewDurationMin differently. The real block dims
                    (isBeingMoved above, at sourceDay) while this tracks the
                    live preview, in whichever column (targetDay) is
                    currently hovered — always sourceDay for a resize.
                    dragMove carries its own resolved task rather than
                    looking it up in this column's `tasks`, since a
                    cross-day hover's target column never has the dragged
                    task in its own list. */}
                {dragMove?.targetDay === day && (() => {
                  const top = (dragMove.previewStartMin - startMin) * PX_MIN;
                  const height = Math.max(dragMove.previewDurationMin * PX_MIN, 24);
                  const previewSlot: TaskSlot = {
                    // A tail resize anchors the ghost's geometry at the day
                    // handover (previewStartMin), but its label should still
                    // read the real bedtime, not 4:00 AM.
                    startTime: minutesToDisplayTime(dragMove.previewLabelStartMin ?? dragMove.previewStartMin),
                    endTime: minutesToDisplayTime(dragMove.previewStartMin + dragMove.previewDurationMin),
                  };
                  return (
                    <div className="pointer-events-none absolute left-0.5 right-0.5 z-[16] opacity-90" style={{ top, height }}>
                      {renderCard(dragMove.task, height, 100, true, () => {}, previewSlot, dragMove.slotIndex, undefined)}
                    </div>
                  );
                })()}

                {showNow && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-[4] border-t-[1.5px] border-rose-500"
                    style={{ top: (now - startMin) * PX_MIN }}
                  >
                    <span className="absolute -left-[3px] -top-[4px] h-[7px] w-[7px] rounded-full bg-rose-500" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </div>
      </div>
    </div>
  );
}
