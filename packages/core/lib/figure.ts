/** Figures people type: a tracker's target, its starting value, an entry. */

export const FIGURE_ERROR = "Enter a plain number, like 1200 or 72.5.";

/**
 * The number in a typed figure, with a comma or a point for decimals. Blank is
 * `undefined` (no figure given); anything unreadable is `null`, so a form can
 * ask again instead of clearing what it had. "10,000" is unreadable on purpose:
 * it could be ten or ten thousand.
 */
export function parseFigure(text: string): number | undefined | null {
  const typed = text.trim();
  if (!typed) return undefined;
  if (!/^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(typed) || /^[+-]?[1-9]\d{0,2},\d{3}$/.test(typed)) return null;
  const value = Number(typed.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}
