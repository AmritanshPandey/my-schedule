"use client";

import { useEffect } from "react";
import type { Schedule } from "@/lib/useScheduleDB";
import { combineDuplicateTasks, groupsToAnnounce, planCombineToast, undoCombine } from "@/lib/combineDuplicates";

// One note per block per session: a block combining again (a sync bringing
// its duplicates back) stays quiet; a new block, such as a renamed copy, is
// announced. An undone block is remembered (synced) and never combined again.
const announced = new Set<string>();

/**
 * Keeps each block one task (lib/combineDuplicates.ts): duplicate weekly tasks
 * of the same thing are combined on load and after every change, including
 * a sync merge. The first combine on a device says so, with Undo, which puts
 * back the exact schedule from before the combine. (Not the app's undo stack:
 * other housekeeping writes land right after load, so "one step back" would
 * undo the wrong thing.)
 */
export function useCombineDuplicates(
  schedule: Schedule,
  setSchedule: (updater: (prev: Schedule) => Schedule) => void,
  ready: boolean,
  notify: (message: string, undo: () => void) => void,
): void {
  useEffect(() => {
    if (!ready) return;
    const { combined } = combineDuplicateTasks(schedule);
    if (combined.length === 0) return;
    let before: Schedule | null = null;
    let after: Schedule | null = null;
    setSchedule((prev) => {
      before = prev;
      after = combineDuplicateTasks(prev).schedule;
      return after;
    });
    const message = planCombineToast(groupsToAnnounce(combined, announced));
    if (message) {
      notify(message, () => {
        // Only the combine is reversed; anything synced in since stays.
        if (before && after) setSchedule((current) => undoCombine(current, before!, after!));
      });
    }
  }, [schedule, setSchedule, ready, notify]);
}
