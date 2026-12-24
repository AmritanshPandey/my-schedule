"use client";

import { comebackLine, type Comeback } from "@planr/core/lib/comeback";
import Button from "@/components/ui/Button";
import { haptic } from "@/lib/haptics";
import { MOBILE_CARD } from "./MobileOverviewCards";

/** Back after days away: start from today, or go through what slipped. */
export default function ComebackCard({ comeback, onStart, onReview }: { comeback: Comeback; onStart: () => void; onReview: () => void }) {
  return (
    <section data-testid="overview-comeback" aria-labelledby="overview-comeback-title" className={MOBILE_CARD}>
      <h2 id="overview-comeback-title" className="text-[16px] font-semibold text-neutral-950 dark:text-white">Pick up from today</h2>
      <p className="mt-1 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">{comebackLine(comeback)}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" size="md" className="min-h-11" onClick={() => { haptic("light"); onStart(); }}>Start from today</Button>
        <Button variant="ghost" size="md" className="min-h-11" onClick={() => { haptic("light"); onReview(); }}>Review them</Button>
      </div>
    </section>
  );
}
