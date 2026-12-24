/**
 * How a tracker reads on the Tracking page: one status line, figures at the
 * precision they were logged in, and the shape of its chart. Shared by the
 * web and the iPhone app so both say the same thing. Pure.
 */
import { formatDateShort } from "./dateUtils";
import type { GoalDirection, MetricEntry } from "./scheduleTypes";
import { cleanTicks } from "./chartReading";
import { checkInStatusLabel, type CheckInState } from "./trackerCadence";
import type { PlanGap } from "./milestoneTargets";
import type { TrackerStat } from "./trackerStats";

/** The page open inside Tracking; null is the list. */
export type TrackingPage =
  | { kind: "tracker"; id: string; editing?: boolean }
  | { kind: "category"; id: string }
  | null;

export type StatusTone = "overdue" | "due" | "good" | "behind" | "quiet";
export interface TrackerStatus {
  text: string;
  tone: StatusTone;
}

function decimals(value: number): number {
  const text = String(value);
  const dot = text.indexOf(".");
  return dot === -1 || text.includes("e") ? 0 : text.length - dot - 1;
}

/** Decimal places this tracker's figures are shown with: the most it was logged in, up to 2, none from 1,000 up. */
export function figurePlaces(stat: Pick<TrackerStat, "points" | "latestValue" | "overallTarget" | "startingValue" | "tracker">): number {
  const figures = [
    ...stat.points.map((p) => p.value),
    ...[stat.latestValue, stat.overallTarget, stat.startingValue, stat.tracker.dailyTarget].filter((v): v is number => typeof v === "number"),
  ];
  if (figures.some((v) => Math.abs(v) >= 1000)) return 0;
  return Math.min(2, figures.reduce((most, v) => Math.max(most, decimals(v)), 0));
}

/** "1,527", "81.2", "0.75". */
export function formatFigure(value: number, places = 2): string {
  const factor = 10 ** places;
  const rounded = Math.round((value + Number.EPSILON) * factor) / factor;
  return (rounded === 0 ? 0 : rounded).toLocaleString(undefined, { maximumFractionDigits: places });
}

/** What the headline figure is measured against: "of 2,000", or "target 75" when less is better. */
export function targetLabel(stat: TrackerStat, direction: GoalDirection | undefined): string | null {
  const target = stat.isDaily ? stat.targetValue : stat.overallTarget;
  if (target === null) return null;
  return `${!stat.isDaily && direction === "decrease_good" ? "target" : "of"} ${formatFigure(target, figurePlaces(stat))}`;
}

/** The one verdict on the figure itself: against the plan, today's target, or the last entry. */
export function trackerVerdict(stat: TrackerStat, gap: PlanGap | null): TrackerStatus | null {
  const places = figurePlaces(stat);
  if (stat.isDaily) {
    if (stat.metToday) return { text: "Target met", tone: "good" };
    return { text: `${formatFigure(Math.max(0, stat.targetValue! - stat.todayTotal), places)} left today`, tone: "quiet" };
  }
  if (gap) {
    const size = formatFigure(Math.abs(gap.delta), places);
    if (size === formatFigure(0, places)) return { text: "On plan", tone: "good" };
    return gap.ahead ? { text: `${size} ahead of plan`, tone: "good" } : { text: `${size} behind plan`, tone: "behind" };
  }
  const { trend } = stat;
  if (!trend || trend.direction === "neutral") return null;
  const size = formatFigure(Math.abs(trend.delta), places);
  if (size === formatFigure(0, places)) return null;
  return { text: `${trend.direction === "up" ? "Up" : "Down"} ${size} since last time`, tone: trend.state === "positive" ? "good" : "quiet" };
}

/** A row's status: a check-in that's due outranks everything else. */
export function trackerRowStatus(stat: TrackerStat, checkIn: CheckInState, gap: PlanGap | null): TrackerStatus {
  if (checkIn.due) return { text: checkInStatusLabel(checkIn), tone: checkIn.overdue ? "overdue" : "due" };
  if (checkIn.paused && !checkIn.loggedThisPeriod) return { text: "Paused", tone: "quiet" };
  return trackerVerdict(stat, gap) ?? { text: checkInStatusLabel(checkIn), tone: "quiet" };
}

/** Due first, missed ones before the rest, otherwise in the given order. */
export function orderByDue<T>(rows: readonly T[], checkInOf: (row: T) => Pick<CheckInState, "due" | "overdue">): T[] {
  const rank = (row: T) => (checkInOf(row).overdue ? 0 : checkInOf(row).due ? 1 : 2);
  return rows.map((row, index) => ({ row, index })).sort((a, b) => rank(a.row) - rank(b.row) || a.index - b.index).map((x) => x.row);
}

/** A tracker's entries, newest first; of two on one day, the later logged is first. */
export function recentEntries(entries: readonly MetricEntry[], trackerId: string, trackingStart?: string): MetricEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.trackerId === trackerId && (!trackingStart || entry.date >= trackingStart))
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.index - a.index)
    .map((x) => x.entry);
}

export interface TrackerChart {
  /** Logged points, oldest first, in the chart's own pixels. */
  line: Array<{ x: number; y: number }>;
  /** The dashed reference: the planned path, or a flat line at the target. Empty without one. */
  reference: Array<{ x: number; y: number }>;
  referenceLabel: "Plan" | "Target" | null;
  /** The ends of the time axis. `end` is null when the whole chart is a single day. */
  start: string;
  end: string | null;
  summary: string;
  /** Round figures up the side, and the plot's floor. */
  ticks: Array<{ value: number; y: number }>;
  baseY: number;
}

/** Just room for the end dot and the round line caps. */
const BARE = { left: 6, right: 6, top: 6, bottom: 6 };

const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86_400_000);

/**
 * The chart's geometry for a box of `width` × `height`. Time runs along x, so a
 * gap in the log looks like one. Null when there is nothing logged and no plan.
 */
export function trackerChart(
  stat: TrackerStat,
  path: ReadonlyArray<{ date: string; value: number }> | null,
  width: number,
  height: number,
  pad: { left: number; right: number; top: number; bottom: number } = BARE,
): TrackerChart | null {
  const plan = !stat.isDaily && path && path.length > 1 ? path : null;
  const points = stat.points;
  if (points.length === 0 && !plan) return null;

  const target = stat.isDaily ? stat.targetValue : stat.overallTarget;
  const values = [...points.map((p) => p.value), ...(plan ? plan.map((p) => p.value) : target !== null ? [target] : [])];
  const min = Math.min(...values);
  const span = Math.max(...values) - min;
  const days = [...points, ...(plan ?? [])].map((p) => p.date).sort();
  const first = days[0];
  const last = days[days.length - 1];
  const length = dayNumber(last) - dayNumber(first);

  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const baseY = height - pad.bottom;
  const x = (iso: string) => pad.left + (length === 0 ? plotWidth / 2 : ((dayNumber(iso) - dayNumber(first)) / length) * plotWidth);
  const y = (value: number) => (span === 0 ? pad.top + plotHeight / 2 : baseY - ((value - min) / span) * plotHeight);

  const places = figurePlaces(stat);
  const unit = stat.tracker.unit?.trim() ? ` ${stat.tracker.unit.trim()}` : "";
  const reading = (p: { date: string; value: number }) => `${formatFigure(p.value, places)}${unit} on ${formatDateShort(p.date)}`;
  const logged = points.length === 0
    ? "nothing logged yet"
    : points.length === 1 ? reading(points[0]) : `from ${reading(points[0])} to ${reading(points[points.length - 1])}`;
  const referenceLabel = plan ? "Plan" : target === null ? null : "Target";
  const aim = plan ? `. Plan: ${reading(plan[plan.length - 1])}` : target !== null ? `. ${referenceLabel}: ${formatFigure(target, places)}${unit}` : "";

  return {
    line: points.map((p) => ({ x: x(p.date), y: y(p.value) })),
    reference: plan
      ? plan.map((p) => ({ x: x(p.date), y: y(p.value) }))
      : target !== null ? [{ x: pad.left, y: y(target) }, { x: width - pad.right, y: y(target) }] : [],
    referenceLabel,
    start: formatDateShort(first),
    end: length === 0 ? null : formatDateShort(last),
    summary: `${stat.tracker.title}: ${logged}${aim}.`,
    ticks: cleanTicks(min, min + span).map((value) => ({ value, y: y(value) })),
    baseY,
  };
}

/** An SVG path through the points. */
export function chartPath(points: ReadonlyArray<{ x: number; y: number }>): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
}

/** The log sheet's reference line: "Last time 1,527 on Dec 14", or what today holds so far. */
export function lastValueLabel(last: { value: number; date: string } | undefined, todayTotal: number | undefined, unit: string, today: string): string | null {
  if (todayTotal !== undefined && todayTotal > 0) return `${formatFigure(todayTotal)}${unit ? ` ${unit}` : ""} so far today`;
  if (!last) return null;
  return `Last time ${formatFigure(last.value)} ${last.date === today ? "today" : `on ${formatDateShort(last.date)}`}`;
}
