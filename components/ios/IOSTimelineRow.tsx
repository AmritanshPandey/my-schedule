"use client";

import { IconArrowBackUp, IconCheck, IconEdit, IconListCheck, IconMinus, IconPlayerPlayFilled, IconX } from "@tabler/icons-react";
import CheckDraw from "@/components/ui/CheckDraw";
import { subtaskModeOf } from "@/lib/subtaskMode";
import { partlyDoneLabel } from "@/lib/subtaskModeCopy";
import Pill from "@/components/ui/Pill";
import { categoryHex } from "@/lib/colorSystem";
import type { Plan, Task, TaskCategory } from "@/lib/useScheduleDB";
import {
  calculateTaskProgress,
  getTaskCheckableItems,
  getTaskSubtaskSummary,
  isTrackedTask,
  resolveSlotState,
  resolveTaskState,
} from "@/lib/taskCompletion";
import { getSlots } from "@/lib/taskMutations";
import { formatSlotsDuration, formatDisplayTime } from "@/lib/timeUtils";
import { useLongPress } from "@/lib/useLongPress";
import SwipeActions from "@/components/ui/SwipeActions";
import { haptic } from "@/lib/haptics";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

/** "10:30 AM" → digits at full size, the period a step smaller beside them. */
function TimeLabel({ value }: { value: string }) {
  const match = /^(.*?)\s*(AM|PM)$/i.exec(value);
  if (!match) return <>{value}</>;
  return (
    <span>
      {match[1]}
      <span className="ml-[2px] text-[10px] font-bold">{match[2].toUpperCase()}</span>
    </span>
  );
}

interface IOSTimelineRowProps {
  task: Task;
  linkedPlan: Plan | null;
  category: TaskCategory | null;
  /** The routine this task belongs to, shown first in the meta line. */
  routineTitle?: string;
  /** When set, this row is one slot of a multi-slot task. */
  slotIndex?: number;
  /** True when this row's slot window contains "now" (today only). */
  isCurrent?: boolean;
  /** True when this row's slot has already elapsed (today only). Fills the
   *  connector spine emerald so the line reads as continuous progress up to now. */
  isPast?: boolean;
  /** Last row in the day — draw no connector tail. */
  isLast?: boolean;
  /** First row in the day — draw no connector above the node. */
  isFirst?: boolean;
  readOnly?: boolean;
  /** Reveal the per-row edit pencil (Today edit mode). */
  editMode?: boolean;
  onToggleComplete: (taskId: string, allSubtaskIds: string[]) => void;
  onMissed?: (taskId: string, allSubtaskIds: string[]) => void;
  onToggleSlot?: (taskId: string, slotIndex: number) => void;
  onEdit: () => void;
  onOpenSubtasks?: () => void;
  /** Open the quick retime sheet for this occurrence. Only offered for a
   *  single-slot task (see QuickRetimeSheet) — absent = the time label is
   *  plain text. */
  onQuickRetime?: () => void;
  /** Start (or go back to) focus on this row's task. Offered on the task under way now. */
  onStartFocus?: () => void;
  /** This task's session is already running: the button says Resume. */
  focusRunning?: boolean;
}

export default function IOSTimelineRow({
  task,
  linkedPlan,
  category,
  routineTitle,
  slotIndex,
  isCurrent = false,
  isPast = false,
  isLast = false,
  isFirst = false,
  readOnly = false,
  editMode = true,
  onToggleComplete,
  onMissed,
  onToggleSlot,
  onEdit,
  onOpenSubtasks,
  onQuickRetime,
  onStartFocus,
  focusRunning = false,
}: IOSTimelineRowProps) {
  const summary = getTaskSubtaskSummary(task, linkedPlan);
  const itemCount = summary.totalCount;
  const allSubtaskIds = getTaskCheckableItems(task, linkedPlan).map((i) => i.id);
  const { completedCount, totalCount } = calculateTaskProgress(task, itemCount);
  const tracked = isTrackedTask(task);
  const mode = subtaskModeOf(task);

  const slots = getSlots(task);
  const singleSlot = slotIndex != null && slotIndex >= 0 && slotIndex < slots.length;
  const slot = singleSlot ? slots[slotIndex!] : slots[0];

  // No per-slot "mark missed" gesture on this row yet, but resolveSlotState
  // still reads it correctly when it was set elsewhere (the desktop week
  // grid), instead of always reporting "incomplete" for a phase that's
  // actually missed.
  const state = singleSlot && tracked
    ? resolveSlotState(task, slotIndex!)
    : resolveTaskState(task, itemCount);
  const done = state === "completed";
  const missed = state === "missed";
  // A day that's over with some of it done. Today's progress keeps its count.
  const partlyDone = state === "partial" && readOnly;

  const duration = singleSlot ? formatSlotsDuration([slots[slotIndex!]]) : formatSlotsDuration(slots);
  const timeLabel = formatDisplayTime(slot?.startTime ?? "");
  // The row reads at a glance: category colour + duration. The plan name
  // stays for screen readers (and in the detail sheet) rather than repeating
  // on every row. Commitments have no plan, so they keep their category name
  // ("Commute", "Held time") visible: it's the only identity they have.
  const dotColor = category ? categoryHex(category.color) : null;
  const visibleLabel = !tracked ? category?.title ?? "" : "";
  const srLabel = linkedPlan?.title || (tracked ? category?.title : "") || "";
  // A one-task routine shares its task's name; saying it twice adds nothing.
  const routineLabel = routineTitle && routineTitle !== task.title ? routineTitle : "";
  const hasItems = itemCount > 0;
  // One tap can't say which block of a split task, so those start from the task page.
  const canStart = !!onStartFocus && isCurrent && tracked && !readOnly && !done && !missed && slots.length <= 1;
  const countText = mode === "steps" ? `${completedCount} of ${totalCount}` : `${completedCount}/${totalCount || itemCount}`;
  // Start takes the count's place, so the count joins the line under the title.
  const metaCount = canStart && hasItems ? countText : "";
  const hasMeta = !!(dotColor || duration || visibleLabel || routineLabel || metaCount);

  // Any tracked task opens its detail — that's where focus mode starts, and a
  // task with no subtasks or description still has a timer to run.
  const hasDetail = hasItems || !!task.description?.trim() || tracked;

  // Node = the completion toggle (replaces the inline checkbox).
  const toggle = () => {
    if (readOnly || !tracked) return;
    haptic("medium");
    if (singleSlot) onToggleSlot?.(task.id, slotIndex!);
    else onToggleComplete(task.id, allSubtaskIds);
  };
  const canMiss = tracked && !readOnly && !done && !singleSlot && !!onMissed;
  // Swipe right does what a tap on the node does (done, or undo a mark);
  // swipe left marks it missed. The swipe gives its own haptic.
  const commitToggle = () => {
    if (singleSlot) onToggleSlot?.(task.id, slotIndex!);
    else onToggleComplete(task.id, allSubtaskIds);
  };
  const swipeRight = tracked && !readOnly
    ? done || missed
      ? { label: done ? "Not done" : "Not missed", icon: IconArrowBackUp, tone: "neutral" as const, onCommit: commitToggle }
      : { label: "Done", icon: IconCheck, tone: "done" as const, onCommit: commitToggle }
    : null;
  const swipeLeft = canMiss && !missed
    ? { label: "Missed", icon: IconX, tone: "missed" as const, onCommit: () => onMissed?.(task.id, allSubtaskIds) }
    : null;
  const longPress = useLongPress(canMiss ? () => onMissed?.(task.id, allSubtaskIds) : undefined);

  const openDetail = () => {
    if (hasDetail && onOpenSubtasks) { haptic("light"); onOpenSubtasks(); }
  };

  // ── Rail node ───────────────────────────────────────────────────────────────
  let node: React.ReactNode;
  if (!tracked) {
    // Held time stays non-actionable, but its marker still joins the progress
    // spine once its time has elapsed so the timeline reads continuously.
    node = (
      <span className="flex h-7 w-7 items-center justify-center">
        <span className={`h-2.5 w-2.5 rounded-full ${isPast ? "bg-emerald-500 dark:bg-emerald-400" : "bg-neutral-300 dark:bg-white/25"}`} />
      </span>
    );
  } else {
    const nodeClass = done
      ? "border-transparent bg-emerald-500 text-white"
      : missed
      ? "border-transparent bg-rose-500 text-white"
      : partlyDone
      ? "border-transparent bg-amber-600 text-white"
      : isCurrent
      ? "border-2 border-emerald-500 bg-white dark:bg-neutral-950"
      : "border-2 border-neutral-300 bg-white dark:border-white/25 dark:bg-neutral-950";
    node = (
      <button
        type="button"
        disabled={readOnly}
        aria-label={partlyDone ? partlyDoneLabel(completedCount, totalCount) : done ? "Mark not done" : "Mark done"}
        aria-pressed={done}
        onClick={toggle}
        {...longPress.pressHandlers}
        className={`relative flex h-7 w-7 items-center justify-center rounded-full transition-colors before:absolute before:-inset-2 before:content-[''] disabled:cursor-default ${nodeClass}`}
      >
        <CheckDraw visible={done} size={15} strokeWidth={3} className="text-white" />
        {missed && <IconX size={14} strokeWidth={3} className="text-white" />}
        {partlyDone && <IconMinus size={14} strokeWidth={3} className="text-white" />}
        {isCurrent && !done && !missed && (
          <span className="h-2 w-2 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
        )}
      </button>
    );
  }

  // The connector reads as a continuous progress spine: everything up to "now"
  // is coloured so the line fills without gaps — missed segments turn red, and
  // completed *or* simply-elapsed segments (including held-time rows between
  // tasks) glow emerald. The live segment breathes (the app's calm "alive"
  // primitive — no shimmer/gradient); upcoming stays neutral.
  const connectorClass = missed
    ? "bg-rose-500/50"
    : isCurrent
    ? "bg-emerald-500/70 animate-status-pulse"
    : done || isPast
    ? "bg-emerald-500/70"
    : "bg-neutral-200 dark:bg-white/10";

  // ── Trailing status ─────────────────────────────────────────────────────────
  let trailing: React.ReactNode = null;
  // Done, missed and in progress are already carried by the rail node, the
  // card tint and the title, so they spend no words; screen readers get them
  // from `stateLabel`. Chips stay only where they hold a number.
  const stateLabel = done ? "Completed" : missed ? "Missed" : partlyDone ? partlyDoneLabel(completedCount, totalCount) : isCurrent ? "In progress" : "";
  if (done && mode === "steps" && completedCount < totalCount) {
    trailing = (
      <Pill variant="success" size="sm">
        <span aria-hidden="true">{completedCount}/{totalCount}</span>
      </Pill>
    );
  } else if (done || missed) {
    trailing = null;
  } else if (partlyDone) {
    trailing = (
      <span aria-hidden="true" className="inline-flex shrink-0 items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[12px] font-semibold tabular-nums text-amber-800 dark:text-amber-300">
        {completedCount}/{totalCount}
      </span>
    );
  } else if (canStart) {
    trailing = (
      <Button
        size="sm"
        aria-label={`${focusRunning ? "Resume" : "Start"} ${task.title}`}
        onClick={(e) => { e.stopPropagation(); haptic("medium"); onStartFocus?.(); }}
        onKeyDown={(e) => e.stopPropagation()}
        icon={<IconPlayerPlayFilled size={13} aria-hidden="true" />}
      >
        {focusRunning ? "Resume" : "Start"}
      </Button>
    );
  } else if (hasItems) {
    trailing = (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[12px] font-bold tabular-nums text-neutral-500 dark:border-white/[0.10] dark:bg-white/[0.04] dark:text-neutral-400">
        <IconListCheck size={13} strokeWidth={2} />
        {countText}
      </span>
    );
  }

  // ── Card tint ────────────────────────────────────────────────────────────────
  const cardClass = !tracked
    ? "border-neutral-200/70 bg-neutral-100/60 dark:border-white/[0.07] dark:bg-white/[0.03]"
    : done
    ? "border-emerald-500/25 bg-emerald-500/[0.06]"
    : missed
    ? "border-rose-500/25 bg-rose-500/[0.06]"
    : isCurrent
    ? "border-emerald-500/40 bg-white ring-1 ring-emerald-500/30 shadow-now dark:bg-neutral-900"
    : "border-neutral-200/70 bg-white dark:border-white/[0.07] dark:bg-neutral-900";

  return (
    <div className="flex items-stretch gap-3 pb-3" {...longPress.clickGuard}>
      {/* Time — centered on the card so the whole row shares one baseline.
          One line, always: the period sits smaller beside the digits, the way
          iOS Calendar sets it, so "10:30 AM" never wraps in the gutter.

          Tappable on its own, no "Edit day" mode required: retiming just the
          time is narrow and safe enough not to need that gate, unlike the
          full editor behind the pencil. Not offered when this row is one
          phase of a multi-slot task — a per-date override can't cleanly
          target a single phase, so those rows keep a plain label. */}
      {!readOnly && !singleSlot && onQuickRetime ? (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); haptic("light"); onQuickRetime(); }}
          className="flex w-[56px] shrink-0 items-center justify-end whitespace-nowrap text-right text-[13px] font-semibold tabular-nums leading-none text-neutral-500 underline decoration-dotted underline-offset-4 dark:text-neutral-400"
        >
          <TimeLabel value={timeLabel} />
        </button>
      ) : (
        <div className="flex w-[56px] shrink-0 items-center justify-end whitespace-nowrap text-right text-[13px] font-semibold tabular-nums leading-none text-neutral-500 dark:text-neutral-400">
          <TimeLabel value={timeLabel} />
        </div>
      )}

      {/* Rail: one continuous line behind a vertically-centered node. The line
          spans the card height and reaches -bottom-3 into the next row's top so
          segments join; it's clipped at the node centre on the first/last row. */}
      <div className="relative flex w-7 shrink-0 items-center justify-center">
        <span
          aria-hidden
          className={`absolute left-1/2 w-[1.5px] -translate-x-1/2 rounded-full ${connectorClass} ${
            isFirst ? "top-1/2" : "top-0"
          } ${isLast ? "bottom-1/2" : "-bottom-3"}`}
        />
        <div className="relative z-10">{node}</div>
      </div>

      {/* Card: swipe right for done, left for missed */}
      <SwipeActions right={swipeRight} left={swipeLeft} className="min-w-0 flex-1">
        <div
          role={hasDetail ? "button" : undefined}
          tabIndex={hasDetail ? 0 : undefined}
          onClick={openDetail}
          {...(hasDetail ? longPress.clickGuard : {})}
          data-glass={isCurrent ? "" : undefined}
          className={`flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 transition-colors ${cardClass} ${hasDetail ? "cursor-pointer active:scale-[0.995]" : ""}`}
        >
          <div className="min-w-0 flex-1">
            <p className={`line-clamp-2 text-[16px] font-bold leading-tight ${
              !tracked || done ? "text-neutral-500 dark:text-neutral-400"
              : missed ? "text-neutral-500 line-through decoration-rose-400 dark:text-neutral-400"
              : "text-neutral-900 dark:text-white"
            }`}>
              {task.title}
              {stateLabel && <span className="sr-only">, {stateLabel}</span>}
            </p>
            {hasMeta && (
              <p className="mt-0.5 flex items-center gap-1.5 truncate text-[12.5px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
                {dotColor && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: dotColor }} />}
                {routineLabel && <span className="truncate">{routineLabel}</span>}
                {routineLabel && (visibleLabel || duration) && <span aria-hidden="true">·</span>}
                {visibleLabel && <span className="truncate">{visibleLabel}</span>}
                {visibleLabel && duration && <span aria-hidden="true">·</span>}
                {duration && <span>{duration}</span>}
                {metaCount && (routineLabel || visibleLabel || duration) && <span aria-hidden="true">·</span>}
                {metaCount && <span>{metaCount}<span className="sr-only"> steps done</span></span>}
                {srLabel && <span className="sr-only">, {srLabel}</span>}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {trailing}
            {editMode && (
              <IconButton label="Edit task" size="sm" onClick={(e) => { e.stopPropagation(); haptic("light"); onEdit(); }}>
                <IconEdit size={16} strokeWidth={2} />
              </IconButton>
            )}
          </div>
        </div>
      </SwipeActions>
    </div>
  );
}
