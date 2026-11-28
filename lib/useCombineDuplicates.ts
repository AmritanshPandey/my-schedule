"use client";

import { useEffect } from "react";
import type { Schedule } from "@/lib/useScheduleDB";
import { combineDuplicateTasks, planCombineToast } from "@/lib/combineDuplicates";

// One note per page session: after the first combine, later ones (from sync)
// run quietly. After an Undo, nothing combines again until the next launch.
let announced = false;
let undone = false;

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
    if (!ready || undone) return;
    const { combined } = combineDuplicateTasks(schedule);
    if (combined.length === 0) return;
    let before: Schedule | null = null;
    setSchedule((prev) => {
      before = prev;
      return combineDuplicateTasks(prev).schedule;
    });
    const message = planCombineToast(combined);
    if (message && !announced) {
      announced = true;
      notify(message, () => {
        undone = true;
        if (before) setSchedule(() => before!);
      });
    }
  }, [schedule, setSchedule, ready, notify]);
}
