/**
 * Category analysis: what a category's tasks have added up to over the last
 * few weeks, read only from what is already logged.
 *
 *  - Strength categories read SetLogs: volume, sets, top weights and records.
 *  - Cardio categories read run sessions (distance, time, pace) and the
 *    minutes logged on timed rounds.
 *  - Every other category reads done/missed history: done rate and streaks.
 *
 * Every kind also gets the weekly done/missed tally, so consistency shows up
 * whatever the category. Pure and React-free; both apps render the result.
 */

import { planOfTask } from "./planTasks";
import { DAYS } from "./scheduleConstants";
import type { DayKey, Schedule, SetLog, Task, TaskCategory } from "./scheduleTypes";
import type { ScheduleEntry, WeightUnit } from "./scheduleEntry";
import { addDaysToISO, localISODate } from "./dateUtils";
import { categoryFieldKind, showsStrengthFields } from "./taskFields";
import { setLogSummary } from "./setLogs";
import { bestWeightBefore, formatVolume, setVolume } from "./focusSession";
import { actualFor, formatDistance, formatPace } from "./sessions";
import { computeTaskStats, type TaskExecutionStats } from "./intelligence/taskStats";

export type AnalysisKind = "strength" | "cardio" | "general";

export interface AnalysisStat {
  label: string;
  value: string;
  /** Change against the period before, as a fraction (0.12 = +12%). Null when there is nothing to compare. */
  delta: number | null;
}

export interface AnalysisWeek {
  /** Monday of the week. */
  weekStart: string;
  /** What the chart plots for this week (volume, km, minutes or done %). */
  value: number;
  done: number;
  missed: number;
}

export interface ExerciseTrend {
  taskId: string;
  subtaskId: string;
  name: string;
  taskTitle: string;
  unit: WeightUnit;
  /** Top working weight per session in the period, oldest first. */
  series: { dateISO: string; top: number }[];
  best: number;
  start: number;
  latest: number;
  /** Sessions in the period whose top weight beat every earlier session. */
  records: number;
}

export interface CardioEntry {
  dateISO: string;
  title: string;
  distanceM: number | null;
  durationSec: number | null;
  paceSecPerKm: number | null;
}

export interface TaskTrend {
  taskId: string;
  title: string;
  completed: number;
  resolved: number;
  /** completed / resolved, or null with nothing resolved. */
  rate: number | null;
  currentRun: number;
  /** The weekday it gets done most reliably (needs two resolved occurrences). */
  bestWeekday: DayKey | null;
}

export interface CategoryAnalysis {
  category: TaskCategory;
  kind: AnalysisKind;
  weeks: number;
  stats: AnalysisStat[];
  /** What `weekly[].value` measures, for the chart's label. */
  chart: { label: string; unit: string };
  weekly: AnalysisWeek[];
  exercises: ExerciseTrend[];
  cardio: CardioEntry[];
  tasks: TaskTrend[];
  /** Nothing logged and nothing resolved in the period. */
  empty: boolean;
}

type AnalysisSchedule = Pick<Schedule, "activities" | "plans" | "categories" | "setLogs" | "sessions" | "sessionLogs" | "preferences">;

export function analysisKindFor(category: Pick<TaskCategory, "title" | "icon" | "fieldKind">): AnalysisKind {
  if (categoryFieldKind(category) !== "fitness") return "general";
  return showsStrengthFields(category) ? "strength" : "cardio";
}

// ── Shared helpers ───────────────────────────────────────────────────────────

/** Monday of the week holding `dateISO`. */
export function weekStartOf(dateISO: string): string {
  const day = new Date(`${dateISO}T12:00:00`).getDay(); // 0 = Sunday
  return addDaysToISO(dateISO, -((day + 6) % 7));
}

/** "45m", "3h", "3h 20m". */
export function formatMinutes(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "16 Nov" for a week's Monday. */
export function weekLabel(weekStart: string): string {
  const [, m, d] = weekStart.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

/** A chart value with its unit: "4,250 kg", "12.5 km", "80%", "12k kg". */
export function formatChartValue(value: number, unit: string): string {
  const v = unit === "km" ? Math.round(value * 10) / 10 : Math.round(value);
  const text = v >= 10_000 ? `${Math.round(v / 1000)}k` : v.toLocaleString("en-US");
  if (!unit) return text;
  return unit === "%" ? `${text}%` : `${text} ${unit}`;
}

/** "+12%", "−8%", or "+5 pts" for rates. Null when there is nothing to compare. */
export function formatDelta(delta: number | null, points = false): string | null {
  if (delta == null || !Number.isFinite(delta)) return null;
  const n = Math.round(delta * 100);
  if (n === 0) return points ? "±0 pts" : "±0%";
  return `${n > 0 ? "+" : "−"}${Math.abs(n)}${points ? " pts" : "%"}`;
}

function change(now: number, before: number): number | null {
  return before > 0 ? (now - before) / before : null;
}

/** Each task once (recurring tasks have a copy per weekday), keyed by id. */
function tasksIn(schedule: AnalysisSchedule, categoryId: string): Map<string, Task> {
  const out = new Map<string, Task>();
  for (const day of DAYS) {
    for (const task of schedule.activities[day] ?? []) {
      if (task.categoryId === categoryId && !out.has(task.id)) out.set(task.id, task);
    }
  }
  return out;
}

function stepName(task: Task, subtaskId: string, schedule: AnalysisSchedule): string {
  const plan = task.planId ? schedule.plans.find((p) => p.id === task.planId) : undefined;
  const items: ScheduleEntry[] = [...(task.subtasks ?? []), ...(plan?.items ?? [])];
  return items.find((i) => i.id === subtaskId)?.task ?? task.title;
}

interface Period {
  weeks: string[];
  start: string;
  /** The same length again, just before `start`, for the deltas. */
  previousStart: string;
  today: string;
}

function periodFor(now: Date, weeks: number): Period {
  const today = localISODate(now);
  const thisWeek = weekStartOf(today);
  const list = Array.from({ length: weeks }, (_, i) => addDaysToISO(thisWeek, -7 * (weeks - 1 - i)));
  return { weeks: list, start: list[0], previousStart: addDaysToISO(list[0], -7 * weeks), today };
}

function emptyWeeks(period: Period): AnalysisWeek[] {
  return period.weeks.map((weekStart) => ({ weekStart, value: 0, done: 0, missed: 0 }));
}

function addToWeek(weekly: AnalysisWeek[], dateISO: string, add: (w: AnalysisWeek) => void): void {
  const week = weekly.find((w) => w.weekStart === weekStartOf(dateISO));
  if (week) add(week);
}

// ── The analysis ─────────────────────────────────────────────────────────────

export interface CategoryAnalysisInput {
  schedule: AnalysisSchedule;
  categoryId: string;
  now?: Date;
  weeks?: number;
  /** Precomputed per-task outcomes (looking back at least `weeks * 2` weeks), to share between categories. */
  taskStats?: TaskExecutionStats[];
}

export function buildCategoryAnalysis(input: CategoryAnalysisInput): CategoryAnalysis | null {
  const { schedule, categoryId } = input;
  const now = input.now ?? new Date();
  const weeks = input.weeks ?? 4;
  const category = schedule.categories.find((c) => c.id === categoryId);
  if (!category) return null;
  const kind = analysisKindFor(category);
  const period = periodFor(now, weeks);
  const tasks = tasksIn(schedule, categoryId);

  // Done/missed per task, two periods deep so rates can be compared.
  const lookbackDays = Math.max(1, Math.round((Date.parse(`${period.today}T12:00:00`) - Date.parse(`${period.previousStart}T12:00:00`)) / 86_400_000));
  const stats = (input.taskStats ?? computeTaskStats(schedule as Schedule, now, { lookbackDays })).filter((s) => tasks.has(s.taskId));
  const weekly = emptyWeeks(period);
  let doneNow = 0;
  let resolvedNow = 0;
  let doneBefore = 0;
  let resolvedBefore = 0;
  for (const s of stats) {
    for (const o of s.outcomes) {
      if (o.dateISO >= period.start) {
        resolvedNow++;
        if (o.done) doneNow++;
        addToWeek(weekly, o.dateISO, (w) => (o.done ? w.done++ : w.missed++));
      } else if (o.dateISO >= period.previousStart) {
        resolvedBefore++;
        if (o.done) doneBefore++;
      }
    }
  }

  const base = { category, kind, weeks, weekly, exercises: [] as ExerciseTrend[], cardio: [] as CardioEntry[], tasks: [] as TaskTrend[] };

  if (kind === "strength") {
    const logs = (schedule.setLogs ?? []).filter((l) => tasks.has(l.taskId) && l.dateISO <= period.today);
    const inPeriod = logs.filter((l) => l.dateISO >= period.start && setLogSummary(l).sets > 0);
    const before = logs.filter((l) => l.dateISO >= period.previousStart && l.dateISO < period.start);
    const unit: WeightUnit = inPeriod.find((l) => l.weightUnit)?.weightUnit ?? "kg";

    const byExercise = new Map<string, SetLog[]>();
    for (const log of inPeriod) {
      addToWeek(weekly, log.dateISO, (w) => (w.value += setVolume(log.sets)));
      const key = `${log.taskId}~${log.subtaskId}`;
      byExercise.set(key, [...(byExercise.get(key) ?? []), log]);
    }

    let records = 0;
    const exercises: ExerciseTrend[] = [];
    for (const list of byExercise.values()) {
      const sorted = [...list].sort((a, b) => a.dateISO.localeCompare(b.dateISO));
      const series = sorted
        .map((l) => ({ dateISO: l.dateISO, top: setLogSummary(l).topWeight }))
        .filter((p): p is { dateISO: string; top: number } => p.top != null);
      if (series.length === 0) continue;
      const first = sorted[0];
      let prs = 0;
      for (const point of series) {
        const prior = bestWeightBefore(schedule.setLogs, first.taskId, first.subtaskId, point.dateISO);
        if (prior != null && point.top > prior) prs++;
      }
      records += prs;
      const task = tasks.get(first.taskId)!;
      exercises.push({
        taskId: first.taskId,
        subtaskId: first.subtaskId,
        name: stepName(task, first.subtaskId, schedule),
        taskTitle: task.title,
        unit: first.weightUnit ?? unit,
        series,
        best: Math.max(...series.map((p) => p.top)),
        start: series[0].top,
        latest: series[series.length - 1].top,
        records: prs,
      });
    }
    exercises.sort((a, b) => b.series[b.series.length - 1].dateISO.localeCompare(a.series[a.series.length - 1].dateISO));

    const volume = inPeriod.reduce((n, l) => n + setVolume(l.sets), 0);
    const volumeBefore = before.reduce((n, l) => n + setVolume(l.sets), 0);
    const workouts = new Set(inPeriod.map((l) => `${l.taskId}~${l.dateISO}`)).size;
    const workoutsBefore = new Set(before.filter((l) => setLogSummary(l).sets > 0).map((l) => `${l.taskId}~${l.dateISO}`)).size;
    const sets = inPeriod.reduce((n, l) => n + setLogSummary(l).sets, 0);
    const setsBefore = before.reduce((n, l) => n + setLogSummary(l).sets, 0);

    return {
      ...base,
      exercises,
      chart: { label: "Volume", unit },
      stats: [
        { label: "Workouts", value: String(workouts), delta: change(workouts, workoutsBefore) },
        { label: "Volume", value: formatVolume(volume, unit), delta: change(volume, volumeBefore) },
        { label: "Sets", value: String(sets), delta: change(sets, setsBefore) },
        { label: "Records", value: String(records), delta: null },
      ],
      empty: inPeriod.length === 0 && resolvedNow === 0,
    };
  }

  if (kind === "cardio") {
    // Runs from the plans this category's tasks belong to; a category not tied
    // to any plan takes every fitness plan's runs.
    const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
    const linked = new Set([...tasks.values()].map((t) => t.planId || planOfTask(t, plansById)?.id).filter((id): id is string => !!id));
    const planIds = linked.size
      ? linked
      : new Set(schedule.plans.filter((p) => p.category === "fitness").map((p) => p.id));
    const entries: CardioEntry[] = [];
    let distanceBefore = 0;
    let timeBefore = 0;
    let countBefore = 0;
    for (const session of schedule.sessions ?? []) {
      if (!planIds.has(session.planId) || session.status !== "done" || session.dateISO > period.today) continue;
      if (session.dateISO < period.previousStart) continue;
      const actual = actualFor(schedule as Schedule, session.id)?.actual;
      if (session.dateISO < period.start) {
        countBefore++;
        distanceBefore += actual?.distanceM ?? 0;
        timeBefore += actual?.durationSec ?? 0;
        continue;
      }
      entries.push({
        dateISO: session.dateISO,
        title: session.title,
        distanceM: actual?.distanceM ?? null,
        durationSec: actual?.durationSec ?? null,
        paceSecPerKm: actual && actual.distanceM > 0 ? Math.round(actual.durationSec / (actual.distanceM / 1000)) : null,
      });
    }

    // Timed rounds logged in focus mode count as time.
    let roundsSec = 0;
    let roundsBefore = 0;
    for (const log of schedule.setLogs ?? []) {
      if (!tasks.has(log.taskId) || log.dateISO > period.today || log.dateISO < period.previousStart) continue;
      const sec = log.sets.filter((s) => s.done).reduce((n, s) => n + (s.minutes ?? 0) * 60, 0);
      if (log.dateISO < period.start) roundsBefore += sec;
      else {
        roundsSec += sec;
        if (sec > 0) entries.push({ dateISO: log.dateISO, title: stepName(tasks.get(log.taskId)!, log.subtaskId, schedule), distanceM: null, durationSec: sec, paceSecPerKm: null });
      }
    }
    entries.sort((a, b) => b.dateISO.localeCompare(a.dateISO));

    // Without logged times, the time planned for the sessions that were done.
    const plannedMinutes = stats.reduce((n, st) => n + st.outcomes.filter((o) => o.done && o.dateISO >= period.start).length * st.durationMinutes, 0);
    const distance = entries.reduce((n, e) => n + (e.distanceM ?? 0), 0);
    const time = entries.reduce((n, e) => n + (e.durationSec ?? 0), 0);
    const paced = entries.filter((e) => e.distanceM && e.durationSec);
    const pacedDistance = paced.reduce((n, e) => n + (e.distanceM ?? 0), 0);
    const pacedTime = paced.reduce((n, e) => n + (e.durationSec ?? 0), 0);
    // A done task without a logged run is still a session.
    const sessions = entries.length || doneNow;
    const sessionsBefore = countBefore || doneBefore;

    // Plot distance when runs carry it, else time, else how many were done.
    const mode = distance > 0 ? "distance" : time > 0 ? "time" : "count";
    for (const e of entries) {
      addToWeek(weekly, e.dateISO, (w) => {
        if (mode === "distance") w.value += (e.distanceM ?? 0) / 1000;
        else if (mode === "time") w.value += (e.durationSec ?? 0) / 60;
      });
    }
    if (mode === "count") for (const w of weekly) w.value = w.done;

    return {
      ...base,
      cardio: entries,
      chart: mode === "distance" ? { label: "Distance", unit: "km" } : mode === "time" ? { label: "Time", unit: "min" } : { label: "Sessions", unit: "" },
      stats: distance > 0
        ? [
            { label: "Sessions", value: String(sessions), delta: change(sessions, sessionsBefore) },
            { label: "Distance", value: formatDistance(distance), delta: change(distance, distanceBefore) },
            { label: "Time", value: time > 0 ? formatMinutes(time / 60) : "–", delta: change(time, timeBefore + roundsBefore) },
            { label: "Avg pace", value: pacedDistance > 0 ? formatPace(pacedTime / (pacedDistance / 1000)) : "–", delta: null },
          ]
        : [
            // No runs logged with numbers: say what the record does hold.
            { label: "Sessions", value: String(sessions), delta: change(sessions, sessionsBefore) },
            { label: "Time", value: time > 0 ? formatMinutes(time / 60) : plannedMinutes > 0 ? formatMinutes(plannedMinutes) : "–", delta: time > 0 ? change(time, timeBefore + roundsBefore) : null },
            { label: "Done rate", value: resolvedNow ? `${Math.round((doneNow / resolvedNow) * 100)}%` : "–", delta: resolvedNow && resolvedBefore ? doneNow / resolvedNow - doneBefore / resolvedBefore : null },
            { label: "Streak", value: `${dayStreaks(stats, period.start).current}d`, delta: null },
          ],
      empty: entries.length === 0 && resolvedNow === 0 && roundsSec === 0,
    };
  }

  // General: how reliably it gets done.
  for (const w of weekly) {
    const resolved = w.done + w.missed;
    w.value = resolved ? Math.round((w.done / resolved) * 100) : 0;
  }
  const { current, best } = dayStreaks(stats, period.start);
  let minutes = 0;
  const trends: TaskTrend[] = [];
  for (const s of stats) {
    const recent = s.outcomes.filter((o) => o.dateISO >= period.start);
    const completed = recent.filter((o) => o.done).length;
    minutes += completed * s.durationMinutes;
    const byDay = new Map<DayKey, { done: number; total: number }>();
    for (const o of recent) {
      const t = byDay.get(o.weekday) ?? { done: 0, total: 0 };
      t.total++;
      if (o.done) t.done++;
      byDay.set(o.weekday, t);
    }
    let bestWeekday: DayKey | null = null;
    let bestRate = -1;
    for (const [day, t] of byDay) {
      if (t.total < 2) continue;
      const rate = t.done / t.total;
      if (rate > bestRate) [bestWeekday, bestRate] = [day, rate];
    }
    let currentRun = 0;
    for (let i = recent.length - 1; i >= 0 && recent[i].done; i--) currentRun++;
    trends.push({ taskId: s.taskId, title: s.task.title, completed, resolved: recent.length, rate: recent.length ? completed / recent.length : null, currentRun, bestWeekday });
  }
  trends.sort((a, b) => b.resolved - a.resolved || a.title.localeCompare(b.title));
  const rateNow = resolvedNow ? doneNow / resolvedNow : 0;
  const rateBefore = resolvedBefore ? doneBefore / resolvedBefore : 0;

  return {
    ...base,
    tasks: trends,
    chart: { label: "Done", unit: "%" },
    stats: [
      { label: "Done rate", value: resolvedNow ? `${Math.round(rateNow * 100)}%` : "–", delta: resolvedNow && resolvedBefore ? rateNow - rateBefore : null },
      { label: "Streak", value: `${current}d`, delta: null },
      { label: "Best streak", value: `${best}d`, delta: null },
      { label: "Time", value: minutes ? formatMinutes(minutes) : "–", delta: null },
    ],
    empty: resolvedNow === 0,
  };
}

/**
 * Streaks over days with something resolved: a day with any of it done and
 * none missed extends the run, a day with a miss breaks it. Days with nothing
 * scheduled are skipped rather than counted as breaks.
 */
function dayStreaks(stats: TaskExecutionStats[], since: string): { current: number; best: number } {
  const days = new Map<string, { done: number; missed: number }>();
  for (const s of stats) {
    for (const o of s.outcomes) {
      if (o.dateISO < since) continue;
      const d = days.get(o.dateISO) ?? { done: 0, missed: 0 };
      if (o.done) d.done++;
      else d.missed++;
      days.set(o.dateISO, d);
    }
  }
  const ordered = [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
  let run = 0;
  let best = 0;
  for (const [, d] of ordered) {
    run = d.missed === 0 && d.done > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current: run, best };
}

// ── The list in Tracking ─────────────────────────────────────────────────────

export interface CategorySummary {
  category: TaskCategory;
  kind: AnalysisKind;
  /** The one number the row shows, e.g. "4,250 kg", "12.5 km", "80%". */
  headline: string;
  /** What the headline is, e.g. "Volume · 4 weeks". */
  label: string;
  delta: number | null;
  empty: boolean;
}

/** Volume when weights were logged, else workouts, else how often it got done: never "0 kg". */
function strengthHeadline(a: CategoryAnalysis): AnalysisStat {
  if (a.weekly.some((w) => w.value > 0) || a.empty) return a.stats[1];
  if (a.stats[0].value !== "0") return a.stats[0];
  const done = a.weekly.reduce((n, w) => n + w.done, 0);
  const resolved = a.weekly.reduce((n, w) => n + w.done + w.missed, 0);
  return { label: "Done rate", value: `${resolved ? Math.round((done / resolved) * 100) : 0}%`, delta: null };
}

/** A summary in a few words: "93% done", "15h", "1,200 kg", "5 workouts". */
export function summaryText(row: Pick<CategorySummary, "headline" | "label">): string {
  const measure = row.label.split(" · ")[0];
  if (measure === "Done rate") return `${row.headline} done`;
  if (measure === "Workouts" || measure === "Sessions") return `${row.headline} ${row.headline === "1" ? measure.slice(0, -1).toLowerCase() : measure.toLowerCase()}`;
  return row.headline;
}

/** One row per category that has tasks, busiest first; empty ones last. */
export function categorySummaries(schedule: AnalysisSchedule, now: Date = new Date(), weeks = 4): CategorySummary[] {
  const period = periodFor(now, weeks);
  const lookbackDays = Math.round((Date.parse(`${period.today}T12:00:00`) - Date.parse(`${period.previousStart}T12:00:00`)) / 86_400_000);
  const taskStats = computeTaskStats(schedule as Schedule, now, { lookbackDays: Math.max(1, lookbackDays) });
  const out: CategorySummary[] = [];
  for (const category of schedule.categories) {
    if (tasksIn(schedule, category.id).size === 0) continue;
    const a = buildCategoryAnalysis({ schedule, categoryId: category.id, now, weeks, taskStats });
    if (!a) continue;
    const pick = a.kind === "strength" ? strengthHeadline(a) : a.kind === "cardio" ? (a.stats[1].value !== "–" ? a.stats[1] : a.stats[2].value !== "–" ? a.stats[2] : a.stats[0]) : a.stats[0];
    out.push({ category, kind: a.kind, headline: pick.value, label: `${pick.label} · ${weeks} weeks`, delta: pick.delta, empty: a.empty });
  }
  return out.sort((a, b) => Number(a.empty) - Number(b.empty));
}
