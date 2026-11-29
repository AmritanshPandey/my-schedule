"use client";

/**
 * "Add Friday 6:00–7:00 AM to your Gym?" — a new task whose title matches a
 * block the user already has joins that block instead of duplicating it.
 * When nothing would be new, it points at the block instead ("Open it").
 */
export default function ExistingBlockOffer({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div
      aria-live="polite"
      className="mt-2 flex items-center gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 py-1.5 pl-3.5 pr-1.5 dark:border-white/[0.08] dark:bg-white/[0.04]"
    >
      <p className="min-w-0 flex-1 text-[13.5px] font-medium leading-snug text-neutral-700 dark:text-neutral-200">{message}</p>
      <button
        type="button"
        onClick={onAction}
        className="h-11 shrink-0 rounded-full bg-neutral-900 px-4 text-[14px] font-semibold text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
      >
        {actionLabel}
      </button>
    </div>
  );
}
