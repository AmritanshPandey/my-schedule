"use client";

import { IconBeach } from "@tabler/icons-react";
import type { VacationRange } from "@/lib/vacation";
import { vacationUntilLabel } from "@/lib/vacationLabels";
import Button from "@/components/ui/Button";

/**
 * Today on a day off. One calm line — when you're back — and a way to come
 * back early. The tasks below stay visible and doable; nothing on them is
 * expected, reminded or missed until the break ends.
 */
export default function VacationBanner({
  vacation,
  isToday,
  onEndEarly,
  className = "",
}: {
  vacation: VacationRange;
  isToday: boolean;
  onEndEarly: () => void;
  className?: string;
}) {
  return (
    <div
      role="status"
      data-testid="vacation-banner"
      className={`flex items-center gap-3 rounded-2xl bg-sky-500/10 px-4 py-3 dark:bg-sky-400/10 ${className}`}
    >
      <IconBeach size={22} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-sky-700 dark:text-sky-300" />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold leading-tight text-neutral-900 dark:text-white">{vacationUntilLabel(vacation)}</p>
        <p className="mt-0.5 text-[12px] leading-snug text-neutral-600 dark:text-neutral-300">Nothing expected · streak held</p>
      </div>
      {isToday && (
        <Button variant="secondary" size="sm" onClick={onEndEarly}>
          Back early
        </Button>
      )}
    </div>
  );
}
