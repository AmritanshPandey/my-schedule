"use client";

import { IconPlayerPlay } from "@tabler/icons-react";
import { formatClock, totalElapsedMs, type FocusState } from "@/lib/focusSession";
import { useNowTick } from "@/lib/useFocusSession";

/**
 * A running session you've stepped away from: one slim bar with the task, the
 * session clock and Resume. Rendered by the shell just above its tab bar (or
 * at the foot of the desktop column); the shell decides whether it shows.
 */
export default function FocusResumeBar({ title, state, onResume, className = "" }: { title: string; state: FocusState; onResume: () => void; className?: string }) {
  const now = useNowTick(state.runningSince != null);
  const paused = state.runningSince == null;
  return (
    <div role="status" className={`flex items-center gap-3 rounded-2xl bg-neutral-900 py-1.5 pl-4 pr-1.5 text-white shadow-lg dark:bg-white dark:text-neutral-950 ${className}`}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-bold">{title}</p>
        <p className="text-[12px] font-semibold tabular-nums text-white/70 dark:text-neutral-600">
          {paused ? "Paused · " : "Focus · "}
          {formatClock(totalElapsedMs(state, now))}
        </p>
      </div>
      <button
        type="button"
        onClick={onResume}
        className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-4 text-[15px] font-bold hover:bg-white/25 dark:bg-neutral-950/10 dark:hover:bg-neutral-950/15"
      >
        <IconPlayerPlay size={16} strokeWidth={2.6} aria-hidden="true" />
        Resume
      </button>
    </div>
  );
}

/**
 * The bar, placed: fixed above the phone tab bar (`navOffset` is the CSS
 * bottom for that), bottom-right on desktop. Shows only while a session is
 * running in the background for a task that still exists and isn't done.
 */
export function FocusResumeDock({
  focus,
  taskTitle,
  navOffset,
}: {
  focus: { state: FocusState | null; open: boolean; recap: unknown; reopen: () => void };
  /** The session's task title, or null when it no longer exists or is done. */
  taskTitle: string | null;
  navOffset: string;
}) {
  if (!focus.state || focus.open || focus.recap || !taskTitle) return null;
  return (
    <div
      className="fixed inset-x-0 z-40 flex justify-center px-4 lg:inset-x-auto lg:right-6 lg:!bottom-6 lg:px-0"
      style={{ bottom: navOffset }}
    >
      <FocusResumeBar title={taskTitle} state={focus.state} onResume={focus.reopen} className="w-full max-w-[420px] lg:w-[360px]" />
    </div>
  );
}
