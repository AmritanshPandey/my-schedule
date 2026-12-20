/** Figures people type: a tracker's target, its starting value, an entry, a routine's amount. */

export const FIGURE_ERROR = "Enter a plain number like 1200 or 72.5, without a thousands separator.";

const THOUSANDS = /^[+-]?[1-9]\d{0,2}(,\d{3}|\.\d\d0)$/;

/**
 * The number in a typed figure, with a comma or a point for decimals. Blank is
 * `undefined` (no figure given); anything unreadable is `null`, so a form can
 * ask again instead of clearing what it had.
 *
 * "10,000" and "10.000" are unreadable on purpose: each could be ten or ten
 * thousand. So is any comma with three digits after it, and a point with three
 * that end in 0 ("1.250"), which is rarely how a decimal is written.
 * "72.125" and "0.125" are read as decimals.
 */
export function parseFigure(text: string): number | undefined | null {
  const typed = text.trim();
  if (!typed) return undefined;
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(typed) || THOUSANDS.test(typed)) return null;
  const value = Number(typed.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/** What's wrong with a typed amount, or null. Blank is fine: whether one is needed is the form's call. */
export function amountError(text: string): string | null {
  const value = parseFigure(text);
  if (value === null) return FIGURE_ERROR;
  return value !== undefined && value <= 0 ? "Enter an amount above 0." : null;
}

/** A form's typed figures, split into the ones that say something and an error for each that can't be read. */
export function readFigures<K extends string>(
  typed: Record<K, string>,
): { values: Partial<Record<K, number>>; errors: Partial<Record<K, string>> } {
  const values: Partial<Record<K, number>> = {};
  const errors: Partial<Record<K, string>> = {};
  for (const key of Object.keys(typed) as K[]) {
    const value = parseFigure(typed[key]);
    if (value === null) errors[key] = FIGURE_ERROR;
    else values[key] = value;
  }
  return { values, errors };
}
