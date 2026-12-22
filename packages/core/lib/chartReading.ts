/**
 * What a chart needs beyond its drawing: round axis figures, the point nearest
 * a finger or cursor, and a week put into words. Shared by the web and the
 * iPhone app. Pure.
 */
import type { ExecutionWeek } from "./executionAnalytics";

const MAX_TICKS = 5;

/** Round figures inside the data's own range: 15, 20, 25… for 13.8 to 35. */
export function cleanTicks(min: number, max: number): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (max <= min) return [min];
  const start = 10 ** Math.floor(Math.log10((max - min) / MAX_TICKS));
  for (const unit of [1, 2, 2.5, 5, 10, 20, 25, 50]) {
    const step = start * unit;
    // Float noise must not drop a tick that sits exactly on an end.
    const first = Math.ceil(min / step - 1e-9);
    const last = Math.floor(max / step + 1e-9);
    if (last - first + 1 <= MAX_TICKS) {
      return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => Number(((first + i) * step).toPrecision(12)));
    }
  }
  return [min, max];
}

/** Index of the point nearest `x`; null when there are none. */
export function nearestPoint(points: ReadonlyArray<{ x: number }>, x: number): number | null {
  let best: number | null = null;
  points.forEach((point, i) => {
    if (best === null || Math.abs(point.x - x) < Math.abs(points[best].x - x)) best = i;
  });
  return best;
}

type WeekCounts = Pick<ExecutionWeek, "label" | "completed" | "partial" | "missed" | "scheduled" | "pct" | "isCurrentWeek">;

/** The week's tasks by outcome. `left` is what has none: still open this week, never marked in an old one. */
export function weekParts(week: WeekCounts): { done: number; partial: number; missed: number; left: number } {
  const { completed: done, partial, missed } = week;
  return { done, partial, missed, left: Math.max(0, week.scheduled - done - partial - missed) };
}

/** "Week of Nov 23: 72%, 29 done, 5 missed". */
export function weekReading(week: WeekCounts): string {
  return [
    `${week.isCurrentWeek ? "This week" : `Week of ${week.label}`}: ${week.pct}%`,
    `${week.completed} done`,
    week.partial > 0 ? `${week.partial} partly done` : "",
    week.missed > 0 ? `${week.missed} missed` : "",
  ].filter(Boolean).join(", ");
}

export interface ChartBox { width: number; height: number; left: number; right: number; top: number; bottom: number }

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86_400_000);

/**
 * A plan tracker's chart in the box's own pixels: entries placed by date, the
 * axis covering them and the goal. Null when nothing is logged.
 */
export function progressChart(entries: ReadonlyArray<{ date: string; value: number }>, goal: number | undefined, box: ChartBox) {
  if (entries.length === 0) return null;
  const values = [...entries.map((e) => e.value), ...(goal === undefined ? [] : [goal])];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const plotWidth = box.width - box.left - box.right;
  const plotHeight = box.height - box.top - box.bottom;
  const baseY = box.top + plotHeight;
  const first = dayNumber(entries[0].date);
  const days = dayNumber(entries[entries.length - 1].date) - first;
  const y = (value: number) => (max === min ? box.top + plotHeight / 2 : baseY - ((value - min) / (max - min)) * plotHeight);
  return {
    points: entries.map((e) => ({ x: box.left + (days === 0 ? plotWidth / 2 : ((dayNumber(e.date) - first) / days) * plotWidth), y: y(e.value) })),
    ticks: cleanTicks(min, max).map((value) => ({ value, y: y(value) })),
    goalY: goal === undefined ? null : y(goal),
    baseY,
  };
}
