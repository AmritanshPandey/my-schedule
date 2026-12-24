"use client";

import { useId, useState } from "react";
import { IconCheck, IconChevronDown, IconMinus, IconPlus, IconX } from "@tabler/icons-react";
import type { Task } from "@/lib/useScheduleDB";
import type { Routine } from "@planr/core/lib/scheduleTypes";
import { anytimeList, formatAmountProgress, type AllDayItem, type AnytimeRow } from "@/lib/allDayItems";
import { isTrackedTask } from "@/lib/taskCompletion";
import { categoryHex } from "@/lib/colorSystem";
import CheckDraw from "@/components/ui/CheckDraw";
import { haptic } from "@/lib/haptics";

interface AnytimeListProps {
  items: AllDayItem[];
  /** Live routines, to name the one a task belongs to. */
  routines?: readonly Routine[];
  /** Today: circles tick, and finished ones fold away. Other days only show what happened. */
  isToday: boolean;
  onToggle: (taskId: string, checkableIds: string[]) => void;
  /** Open the task (its detail, where Focus starts). */
  onOpen: (task: Task) => void;
  /** Quick-log an amount on a counted task. Absent: no log button. */
  onLog?: (task: Task) => void;
  className?: string;
}

/**
 * Any-time tasks, above the day's timed ones. They have no hour to sit at, so
 * they are a plain list: a circle ticks one off, its name opens it, and a
 * counted task (water, pages) has a Log button. Finished ones fold into
 * "N done", so what's left is what you see.
 */
export default function AnytimeList({ items, routines = [], isToday, onToggle, onOpen, onLog, className = "" }: AnytimeListProps) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const foldId = useId();
  if (items.length === 0) return null;
  const { rows, folded, done, total } = anytimeList(items, routines, isToday);
  const row = (entry: AnytimeRow) => (
    <Row key={entry.item.task.id} entry={entry} readOnly={!isToday} onToggle={onToggle} onOpen={onOpen} onLog={onLog} />
  );
  return (
    <section aria-labelledby={titleId} data-testid="anytime-list" className={className}>
      <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
        <h2 id={titleId} className="text-[16px] font-semibold text-neutral-950 dark:text-white">Any time</h2>
        {total > 0 && (
          <span className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400">
            <span className="readout">{done}/{total}</span> done
          </span>
        )}
      </div>
      <div className="overflow-hidden rounded-2xl border border-neutral-200/70 bg-white dark:border-white/[0.07] dark:bg-neutral-900">
        {rows.length > 0 && <ul className="m-0 list-none divide-y divide-neutral-100 p-0 dark:divide-white/[0.07]">{rows.map(row)}</ul>}
        {folded.length > 0 && (
          <div className={rows.length > 0 ? "border-t border-neutral-100 dark:border-white/[0.07]" : ""}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={foldId}
              onClick={() => { haptic("light"); setOpen((v) => !v); }}
              className="flex min-h-11 w-full items-center gap-3 px-3.5 text-left text-[14px] font-medium text-neutral-600 active:bg-neutral-50 dark:text-neutral-300 dark:active:bg-white/[0.04]"
            >
              <span className="flex w-7 shrink-0 justify-center">
                <IconCheck size={17} strokeWidth={2.6} aria-hidden="true" className="text-emerald-700 dark:text-emerald-400" />
              </span>
              <span className="flex-1">{rows.length === 0 && folded.length > 1 ? `All ${folded.length} done` : `${folded.length} done`}</span>
              <IconChevronDown size={18} strokeWidth={2} aria-hidden="true" className={`shrink-0 text-neutral-500 transition-transform duration-200 motion-reduce:transition-none dark:text-neutral-400 ${open ? "rotate-180" : ""}`} />
            </button>
            {open && (
              <ul id={foldId} className="m-0 list-none divide-y divide-neutral-100 border-t border-neutral-100 p-0 dark:divide-white/[0.07] dark:border-white/[0.07]">
                {folded.map(row)}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Row({ entry, readOnly, onToggle, onOpen, onLog }: { entry: AnytimeRow; readOnly: boolean } & Pick<AnytimeListProps, "onToggle" | "onOpen" | "onLog">) {
  const { item, routineTitle } = entry;
  const { task, category, state, amount, steps } = item;
  const tracked = isTrackedTask(task);
  const done = state === "completed";
  const missed = state === "missed";
  const partlyDone = state === "partial" && readOnly;
  const progress = amount ? formatAmountProgress(amount) : steps ? `${steps.done} of ${steps.total} steps` : null;
  const meta = [progress, routineTitle, tracked ? null : category?.title].filter(Boolean).join(" · ");
  const status = done ? "done" : missed ? "missed" : partlyDone ? "partly done" : "";
  return (
    <li className="flex min-h-[52px] items-center gap-3 px-3.5">
      {tracked ? (
        <button
          type="button"
          disabled={readOnly}
          aria-label={`${done ? "Mark not done" : "Mark done"}: ${task.title}`}
          aria-pressed={done}
          onClick={() => { haptic("medium"); onToggle(task.id, item.checkableIds ?? []); }}
          className={`relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white transition-colors before:absolute before:-inset-2 before:content-[''] disabled:cursor-default ${
            done ? "bg-emerald-500" : missed ? "bg-rose-500" : partlyDone ? "bg-amber-600" : "border-2 border-neutral-300 dark:border-white/25"
          }`}
        >
          <CheckDraw visible={done} size={15} strokeWidth={3} className="text-white" />
          {missed && <IconX size={14} strokeWidth={3} aria-hidden="true" />}
          {partlyDone && <IconMinus size={14} strokeWidth={3} aria-hidden="true" />}
        </button>
      ) : (
        <span aria-hidden="true" className="flex w-7 shrink-0 justify-center"><span className="h-2.5 w-2.5 rounded-full bg-neutral-300 dark:bg-white/25" /></span>
      )}
      <button
        type="button"
        onClick={() => { haptic("light"); onOpen(task); }}
        aria-label={[task.title, meta, status].filter(Boolean).join(", ")}
        className="flex min-h-[52px] min-w-0 flex-1 flex-col justify-center py-2 text-left"
      >
        <span className={`block max-w-full truncate text-[16px] font-semibold leading-5 ${done || missed ? "text-neutral-500 line-through dark:text-neutral-400" : "text-neutral-950 dark:text-white"}`}>
          {task.title}
        </span>
        {(meta || category) && (
          <span className="mt-0.5 flex max-w-full items-center gap-1.5 text-[14px] font-medium leading-5 text-neutral-500 dark:text-neutral-400">
            {category && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: categoryHex(category.color) }} />}
            <span className="truncate">{meta || category?.title}</span>
          </span>
        )}
      </button>
      {amount && onLog && (
        <button
          type="button"
          onClick={() => { haptic("light"); onLog(task); }}
          aria-label={`Log ${task.title}, ${progress} so far`}
          className="relative flex h-9 shrink-0 items-center gap-1 rounded-full bg-neutral-100 px-3.5 text-[14px] font-semibold text-neutral-950 before:absolute before:-inset-1 before:content-[''] active:bg-neutral-200 dark:bg-white/[0.08] dark:text-white dark:active:bg-white/[0.14]"
        >
          <IconPlus size={15} strokeWidth={2.4} aria-hidden="true" />
          Log
        </button>
      )}
    </li>
  );
}
