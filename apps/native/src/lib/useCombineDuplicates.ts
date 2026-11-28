import { useEffect } from 'react';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { combineDuplicateTasks, planCombineToast } from '@planr/core/lib/combineDuplicates';

// One note per app session: after the first combine, later ones (from sync)
// run quietly. After an Undo, nothing combines again until the next launch.
let announced = false;
let undone = false;

/**
 * Native twin of lib/useCombineDuplicates.ts: duplicate weekly tasks of the
 * same block are combined on load and after every change, including a sync
 * merge. The first combine says so, with Undo, which puts back the exact
 * schedule from before the combine.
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
