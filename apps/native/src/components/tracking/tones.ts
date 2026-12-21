import type { StatusTone } from '@planr/core/lib/trackerDisplay';

/** A status's text colour; AA on the card and on the page, light and dark. */
export const TONE_CLASS: Record<StatusTone, string> = {
  overdue: 'text-rose-700 dark:text-rose-400',
  due: 'text-amber-800 dark:text-amber-300',
  good: 'text-emerald-700 dark:text-emerald-400',
  behind: 'text-amber-800 dark:text-amber-300',
  quiet: 'text-neutral-500 dark:text-neutral-400',
};
