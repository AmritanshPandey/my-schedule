"use client";

import { useEffect, useState } from "react";
import { IconRefreshAlert } from "@tabler/icons-react";
import { isAppOutdated, onAppOutdatedChange } from "@/lib/modelVersion";

/**
 * Shown when this build is older than the data it found (lib/modelVersion.ts).
 * The app stays readable but stops saving, so it can't overwrite what a newer
 * version wrote. Floats above every screen; reloading picks up the update.
 */
export default function UpdateRequiredBanner() {
  const [outdated, setOutdated] = useState(false);
  useEffect(() => {
    setOutdated(isAppOutdated());
    return onAppOutdatedChange(setOutdated);
  }, []);
  if (!outdated) return null;
  return (
    <div
      role="alert"
      data-testid="update-required-banner"
      className="fixed inset-x-3 z-[100] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-50 px-4 py-3 shadow-lg dark:border-amber-400/30 dark:bg-neutral-900"
      style={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
    >
      <IconRefreshAlert size={22} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-amber-700 dark:text-amber-300" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold leading-tight text-neutral-900 dark:text-white">Update PlanR to keep going</p>
        <p className="mt-0.5 text-xs leading-snug text-neutral-600 dark:text-neutral-300">
          Your data was saved by a newer version. You can look around, but changes are paused until you update.
        </p>
      </div>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="min-h-11 shrink-0 rounded-full bg-neutral-900 px-4 text-sm font-semibold text-white active:opacity-80 dark:bg-white dark:text-neutral-900"
      >
        Reload
      </button>
    </div>
  );
}
