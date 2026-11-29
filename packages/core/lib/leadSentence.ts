/**
 * Split prose into its first sentence and the rest, so a paragraph can show
 * its headline and keep the detail one tap away. A sentence ends at . ! or ?
 * followed by whitespace, so "29.5h" never splits.
 */
export function leadSentence(text: string): { lead: string; rest: string } {
  const t = text.trim();
  const m = /[.!?](?=\s+\S)/.exec(t);
  if (!m) return { lead: t, rest: "" };
  const end = m.index + 1;
  return { lead: t.slice(0, end), rest: t.slice(end).trim() };
}

/**
 * The Today screen's heading: "Today" on today, otherwise the date being
 * looked at ("Sat 5 Dec"). Keyed on the date, not the weekday, so next
 * Saturday never reads as today.
 */
export function dayTitle(dateISO: string, todayISO: string): string {
  if (dateISO === todayISO) return "Today";
  return new Date(`${dateISO}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
}
