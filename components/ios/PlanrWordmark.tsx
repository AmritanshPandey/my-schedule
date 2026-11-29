/**
 * The planr. wordmark — the app icon's full-stop mark (two bars and the
 * green dot) and the name — as it sits at
 * the top of the phone shell's main tabs. Ink follows the theme
 * (currentColor), so it works on both page colors without a second asset.
 */
export default function PlanrWordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-2.5 text-neutral-950 dark:text-white ${className}`} aria-label="planr.">
      <svg width="20" height="20" viewBox="0 0 496 496" fill="currentColor" aria-hidden="true">
        <rect x="0" y="0" width="496" height="124" rx="62" />
        <rect x="0" y="186" width="320" height="124" rx="62" />
        <circle cx="62" cy="434" r="62" className="fill-[#008236] dark:fill-[#2FD46E]" />
      </svg>
      <span aria-hidden="true" className="text-[26px] font-bold leading-none tracking-[-0.03em]">planr.</span>
    </span>
  );
}
