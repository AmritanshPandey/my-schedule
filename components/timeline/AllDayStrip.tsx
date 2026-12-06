"use client";

import { IconCheck, IconX } from "@tabler/icons-react";
import type { Task, TaskCategory } from "@/lib/useScheduleDB";
import type { TaskState } from "@/lib/taskCompletion";
import { isTrackedTask } from "@/lib/taskCompletion";
import { timelineCardStyles, TIMELINE_NEUTRAL_CARD } from "@/lib/colorSystem";

export interface AllDayStripItem {
  task: Task;
  category: TaskCategory | null;
  state: TaskState;
}

interface AllDayStripProps {
  items: AllDayStripItem[];
  /** Open the task (its detail, where Focus starts). */
  onOpen: (task: Task) => void;
  /** Align the "All day" label with the hour gutter of the grid below. */
  gutter?: boolean;
  className?: string;
}

/**
 * All-day tasks, above the hour grid. They hold the day rather than a stretch
 * of it, so they leave the hours and sit here as compact chips in the category
 * colour. Each chip opens its task; a finished one is ticked and struck through.
 */
export default function AllDayStrip({ items, onOpen, gutter = true, className = "" }: AllDayStripProps) {
  if (items.length === 0) return null;
  return (
    <div role="group" aria-label="All day" className={`flex items-start gap-0 ${className}`}>
      <span
        className={`shrink-0 pr-2.5 pt-[15px] text-right text-[9px] font-semibold uppercase leading-none tracking-wide text-neutral-600 dark:text-neutral-400 ${
          gutter ? "w-[52px]" : "w-auto pr-2"
        }`}
      >
        All day
      </span>
      <ul className="m-0 flex min-w-0 flex-1 list-none flex-wrap gap-1.5 p-0">
        {items.map(({ task, category, state }) => {
          const tracked = isTrackedTask(task);
          const styles = category?.color && tracked ? timelineCardStyles(category.color) : TIMELINE_NEUTRAL_CARD;
          const done = state === "completed";
          const missed = state === "missed";
          const status = done ? "done" : missed ? "missed" : state === "partial" ? "in progress" : "";
          return (
            <li key={task.id} className="min-w-0 max-w-full">
              <button
                type="button"
                onClick={() => onOpen(task)}
                aria-label={`${task.title}, all day${status ? `, ${status}` : ""}`}
                className={`flex min-h-11 max-w-full items-center gap-2 rounded-[10px] px-3 text-left transition-[filter] duration-150 hover:brightness-95 active:brightness-90 ${styles.cardBg} ${styles.blockBorder} ${styles.accentBar} ${
                  done || missed ? "opacity-70" : ""
                }`}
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
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
