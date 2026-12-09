"use client";

import { IconCheck, IconTrophy } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import { formatClock, formatVolume, type FocusRecap } from "@/lib/focusSession";

/** "+2.5 kg" against last time; nothing when there's no last time or no change. */
export function weightChange(topWeight: number | null, prevTopWeight: number | null, unit: string): string | null {
  if (topWeight == null || prevTopWeight == null) return null;
  const diff = Math.round((topWeight - prevTopWeight) * 100) / 100;
  if (diff === 0) return null;
  return `${diff > 0 ? "+" : "−"}${Math.abs(diff)} ${unit}`;
}

/**
 * What the session added up to, shown after Finish. Plain figures, no
 * celebration (PRODUCT.md: progress feels earned, not gamified). Completion was
 * already applied when Finish was pressed, so closing this loses nothing.
 */
export default function FocusRecapView({ title, recap, onClose }: { title: string; recap: FocusRecap; onClose: () => void }) {
  // Green only when the whole thing is done; a part-finished session gets the ink mark.
  const complete = recap.stepsTotal === 0 || recap.stepsDone >= recap.stepsTotal;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Finished: ${title}`}
      className="fixed inset-0 z-[60] flex flex-col bg-white dark:bg-neutral-950"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 pt-10">
        <div className="mx-auto flex max-w-[520px] flex-col gap-6">
          <div>
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full ${
                complete ? "bg-green-600 text-white dark:bg-green-500 dark:text-neutral-950" : "bg-neutral-200 text-neutral-700 dark:bg-white/10 dark:text-neutral-200"
              }`}
              aria-hidden="true"
            >
              <IconCheck size={22} strokeWidth={2.8} />
            </span>
            <h2 className="mt-4 text-[26px] font-extrabold leading-tight text-neutral-950 dark:text-white">{title}</h2>
            <p className="mt-1 text-[15px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">
              {formatClock(recap.totalMs)}
              {recap.stepsTotal > 0 ? ` · ${recap.stepsDone} of ${recap.stepsTotal} steps` : ""}
              {recap.volume > 0 ? ` · ${formatVolume(recap.volume, recap.weightUnit)}` : ""}
            </p>
          </div>

          {recap.lifts.length > 0 && (
            <ul className="flex flex-col divide-y divide-neutral-200 rounded-2xl border border-neutral-200 dark:divide-white/[0.08] dark:border-white/[0.08]">
              {recap.lifts.map((lift) => {
                const change = weightChange(lift.topWeight, lift.prevTopWeight, lift.weightUnit);
                return (
                  <li key={lift.subtaskId} className="flex items-center gap-3 px-4 py-3">
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="min-w-0 truncate text-[16px] font-semibold text-neutral-900 dark:text-white">{lift.name}</span>
                      {lift.record && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-400/15 dark:text-amber-200">
                          <IconTrophy size={12} strokeWidth={2.4} aria-hidden="true" />
                          PR<span className="sr-only"> (personal record)</span>
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[15px] font-semibold tabular-nums text-neutral-600 dark:text-neutral-300">
                      {lift.sets} {lift.sets === 1 ? "set" : "sets"}
                      {lift.topWeight != null ? ` · ${lift.topWeight} ${lift.weightUnit}` : lift.reps > 0 ? ` · ${lift.reps} reps` : ""}
                    </span>
                    {change && <span className="shrink-0 text-[14px] font-bold tabular-nums text-neutral-900 dark:text-white">{change}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
      <div className="shrink-0 px-5 pt-3" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <div className="mx-auto max-w-[520px]">
          <Button variant="primary" fullWidth onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
