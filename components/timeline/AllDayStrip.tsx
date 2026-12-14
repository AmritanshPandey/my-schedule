"use client";

import { IconCheck, IconX } from "@tabler/icons-react";
import type { Task } from "@/lib/useScheduleDB";
import type { Routine } from "@planr/core/lib/scheduleTypes";
import { formatAmountProgress, groupAllDay, type AllDayItem } from "@/lib/allDayItems";
import { isTrackedTask } from "@/lib/taskCompletion";
import { timelineCardStyles, TIMELINE_NEUTRAL_CARD } from "@/lib/colorSystem";

export type AllDayStripItem = AllDayItem;

interface AllDayStripProps {
  items: AllDayStripItem[];
  /** Live routines, to group their tasks under their names. */
  routines?: readonly Routine[];
  /** Open the task (its detail, where Focus starts). */
  onOpen: (task: Task) => void;
  /** Quick-log an amount on a counted task. Absent: no log button. */
  onLog?: (task: Task) => void;
  /** Align the "Any time" label with the hour gutter of the grid below. */
  gutter?: boolean;
  className?: string;
}

/**
 * Any-time tasks, above the hour grid. They hold the day rather than a stretch
 * of it, so they leave the hours and sit here as compact chips in the category
 * colour, grouped under their routine's name. Each chip opens its task; a
 * counted task's progress ("0.5/2 L") is its own button that logs to it. A
 * finished one is ticked and struck through.
 */
export default function AllDayStrip({ items, routines = [], onOpen, onLog, gutter = true, className = "" }: AllDayStripProps) {
  if (items.length === 0) return null;
  const groups = groupAllDay(items, routines);
  const grouped = groups.some((g) => g.routineId !== null);
  return (
    <div role="group" aria-label="Any time" className={`flex items-start gap-0 ${className}`}>
      <span
        className={`shrink-0 pr-2.5 pt-[15px] text-right text-[9px] font-semibold uppercase leading-none tracking-wide text-neutral-600 dark:text-neutral-400 ${
          gutter ? "w-[52px]" : "w-auto pr-2"
        }`}
      >
        Any time
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {groups.map((group) => (
          <div key={group.routineId ?? "loose"} className="min-w-0">
            {grouped && (
              <p className="m-0 mb-1 text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">{group.title ?? "Other"}</p>
            )}
            <ul className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
              {group.items.map((item) => (
                <Chip key={item.task.id} item={item} onOpen={onOpen} onLog={onLog} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function Chip({ item, onOpen, onLog }: { item: AllDayItem; onOpen: (task: Task) => void; onLog?: (task: Task) => void }) {
  const { task, category, state, amount } = item;
  const tracked = isTrackedTask(task);
  const styles = category?.color && tracked ? timelineCardStyles(category.color) : TIMELINE_NEUTRAL_CARD;
  const done = state === "completed";
  const missed = state === "missed";
  const status = done ? "done" : missed ? "missed" : state === "partial" ? "in progress" : "";
  const progress = amount ? formatAmountProgress(amount) : null;
  return (
    <li
      className={`flex min-w-0 max-w-full items-stretch overflow-hidden rounded-[10px] ${styles.cardBg} ${styles.blockBorder} ${styles.accentBar} ${
        done || missed ? "opacity-70" : ""
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen(task)}
        aria-label={`${task.title}, any time${progress && !onLog ? `, ${progress}` : ""}${status ? `, ${status}` : ""}`}
        className="flex min-h-11 min-w-0 items-center gap-2 px-3 text-left transition-[filter] duration-150 hover:brightness-95 active:brightness-90"
      >
        {done && <IconCheck size={15} strokeWidth={3} aria-hidden="true" className="shrink-0 text-emerald-600 dark:text-emerald-400" />}
        {missed && <IconX size={15} strokeWidth={3} aria-hidden="true" className="shrink-0 text-rose-600 dark:text-rose-400" />}
        <span
          className={`truncate text-[13px] font-bold leading-tight text-neutral-900 dark:text-white ${
            done || missed ? "line-through decoration-neutral-400" : ""
          }`}
        >
          {task.title}
        </span>
        {progress && !onLog && <span className="shrink-0 text-[12px] font-semibold tabular-nums text-neutral-600 dark:text-neutral-300">{progress}</span>}
      </button>
      {progress && onLog && (
        <button
          type="button"
          onClick={() => onLog(task)}
          aria-label={`Log ${task.title}, ${progress} so far`}
          className="flex min-h-11 shrink-0 items-center border-l border-black/10 px-2.5 text-[12px] font-semibold tabular-nums text-neutral-700 transition-[filter] duration-150 hover:brightness-95 active:brightness-90 dark:border-white/10 dark:text-neutral-200"
        >
          {progress}
        </button>
      )}
    </li>
  );
}
