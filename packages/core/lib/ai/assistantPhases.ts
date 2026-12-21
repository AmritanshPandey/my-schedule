/**
 * Plans that progress: one phase per milestone, each with its own weekly
 * sessions, so a plan builds up instead of repeating one week. And a measure
 * (km, pages, minutes…) with a target per milestone, so the plan gets a
 * progress tracker and milestones can complete themselves
 * (milestoneTargets.ts, milestoneCriteria.ts).
 *
 * The model drafts the phases and targets; these checks keep the build-up
 * safe (weekly minutes rise by at most RAMP between phases), keep targets
 * moving toward the goal, and fit sessions to the days the person offered.
 * The app then places each phase's sessions in free time.
 *
 * Pure and React-free.
 */

import type { Schedule } from "../scheduleTypes";
import { addDaysToISO } from "../dateUtils";
import { checkTaskPlans, placeTasks, type MilestoneDraft, type SchedulePrefs, type TaskPlanDraft } from "./assistantBuild";

/** Weekly minutes may rise by this much from one phase to the next (plus a small floor). */
export const RAMP = 0.3;
const RAMP_FLOOR_MINUTES = 30;

export interface MeasureDraft {
  /** What is measured, e.g. "Longest run", "Books finished". */
  label: string;
  unit: string;
  start: number;
  goal: number;
}

export interface PhaseDraft {
  sessions: TaskPlanDraft[];
}

function num(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

function round(n: number): number {
  return Math.abs(n) >= 1000 ? Math.round(n) : Math.round(n * 10) / 10;
}

export function checkMeasure(raw: unknown): MeasureDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const label = typeof r.label === "string" ? r.label.replace(/\s+/g, " ").trim().slice(0, 40) : "";
  const unit = typeof r.unit === "string" ? r.unit.trim().toLowerCase().slice(0, 12) : "";
  const start = num(r.start);
  const goal = num(r.goal);
  if (!label || !unit || start === undefined || goal === undefined) return null;
  if (start < 0 || goal < 0 || start === goal || goal > 100_000) return null;
  return { label: label.charAt(0).toUpperCase() + label.slice(1), unit, start: round(start), goal: round(goal) };
}

/** Counted over the plan, from nothing: books read, pages, money saved. Not a level like weight or distance. */
const TALLY_UNIT = /^(books?|pages?|chapters?|words?|songs?|lessons?|courses?|essays?|posts?|videos?|sessions?|workouts?|classes|₹|rs|rupees?|inr|lakhs?|\$|dollars?)$/;

/**
 * A tally starts at 0 unless they said where they are: "Read 20 books in 2027"
 * is 0 → 20, even if the model guessed they'd read some already.
 */
export function tallyStart(measure: MeasureDraft, levelSaid: boolean): MeasureDraft {
  if (levelSaid || measure.start === 0 || measure.goal < measure.start || !TALLY_UNIT.test(measure.unit)) return measure;
  return { ...measure, start: 0 };
}

const UNIT_FAMILY: Record<string, string> = { kg: "weight", kgs: "weight", lb: "weight", lbs: "weight", km: "distance", kms: "distance", k: "distance", mi: "distance", miles: "distance", mile: "distance" };

/** A measure in the wrong kind of unit for what they said ("lose 5 kg" counted in km) isn't worth tracking. */
export function measureFits(measure: MeasureDraft, target: string | null): boolean {
  const said = target?.toLowerCase().match(/[a-z]+$/)?.[0];
  const a = said ? UNIT_FAMILY[said] : undefined;
  const b = UNIT_FAMILY[measure.unit.toLowerCase()];
  return !a || !b || a === b;
}

const GENERIC = new Set(["session", "sessions", "practice", "workout", "training", "day", "week", "easy", "light", "short", "long", "the", "a", "and", "of", "for", "with"]);
const words = (title: string) =>
  new Set(
    title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .map((w) => w.replace(/(?<=..)s$/, ""))
      .filter((w) => w && !GENERIC.has(w)),
  );

/**
 * One name per activity across phases: a later session that shares its key word
 * with exactly one earlier session takes that session's name ("Easy runs" →
 * "Easy run"), so the plan keeps one task per activity.
 */
export function keepSessionNames(phases: PhaseDraft[]): PhaseDraft[] {
  const names: string[] = [];
  return phases.map((p) => {
    const taken = new Set(p.sessions.map((x) => x.title));
    const sessions = p.sessions.map((s) => {
      if (names.includes(s.title)) return s;
      const mine = words(s.title);
      const same = names.filter((n) => [...words(n)].some((w) => mine.has(w)));
      const title = same.length === 1 && !taken.has(same[0]) ? same[0] : s.title;
      taken.add(title);
      if (!names.includes(title)) names.push(title);
      return title === s.title ? s : { ...s, title };
    });
    return { sessions };
  });
}

/**
 * A target per milestone between the start and the goal, never moving away
 * from the goal; the last one is the goal. A missing or backwards target is
 * filled in proportionally to the milestone's week.
 */
export function checkMilestoneTargets(milestones: MilestoneDraft[], rawTargets: unknown[], measure: MeasureDraft, weeks: number): number[] {
  const up = measure.goal > measure.start;
  const out: number[] = [];
  let prev = measure.start;
  milestones.forEach((m, i) => {
    const lerp = round(measure.start + ((measure.goal - measure.start) * m.week) / weeks);
    let t = num(rawTargets[i]) ?? lerp;
    const between = up ? t > prev && t <= measure.goal : t < prev && t >= measure.goal;
    if (!between) t = lerp;
    if (i === milestones.length - 1) t = measure.goal;
    // A lerp can tie the previous target on short plans; nudge it forward.
    if (up ? t <= prev : t >= prev) t = i === milestones.length - 1 ? measure.goal : round(prev + (measure.goal - prev) / (milestones.length - i));
    out.push(round(t));
    prev = t;
  });
  return out;
}

/** After the plan's length changes by hand: milestones keep their place in it, in order, the last on the final week. */
export function fitMilestonesToWeeks(milestones: readonly MilestoneDraft[], oldWeeks: number, weeks: number): MilestoneDraft[] {
  const kept = milestones.slice(-weeks);
  const out = kept.map((m) => ({ ...m, week: Math.max(1, Math.min(weeks, Math.round((m.week * weeks) / oldWeeks))) }));
  for (let i = out.length - 1; i >= 0; i--) {
    const cap = i === out.length - 1 ? weeks : out[i + 1].week - 1;
    out[i].week = i === out.length - 1 ? weeks : Math.min(out[i].week, cap);
  }
  for (let i = 0; i < out.length; i++) if (out[i].week < i + 1) out[i].week = i + 1;
  return out;
}

export function weeklyMinutes(sessions: readonly TaskPlanDraft[]): number {
  return sessions.reduce((n, s) => n + s.sessionsPerWeek * s.minutes, 0);
}

const REST = /^(full |active )?(rest|recovery day|rest day|day off|off day)( day)?s?$/i;

/**
 * No more sessions in a week than days they offered: the most frequent
 * session gives way first, then the last ones listed. Resting isn't a session.
 */
export function fitToDays(sessions: readonly TaskPlanDraft[], daysPerWeek: number): TaskPlanDraft[] {
  const active = sessions.filter((s) => !REST.test(s.title.trim()));
  const out = (active.length ? active : sessions).map((s) => ({ ...s })).slice(0, Math.max(1, daysPerWeek));
  let total = out.reduce((n, s) => n + s.sessionsPerWeek, 0);
  while (total > daysPerWeek) {
    const most = out.reduce((a, b) => (b.sessionsPerWeek > a.sessionsPerWeek ? b : a));
    if (most.sessionsPerWeek <= 1) break;
    most.sessionsPerWeek -= 1;
    total -= 1;
  }
  return out;
}

/**
 * Sessions per phase (aligned with the milestones). A missing phase repeats
 * the one before; a phase that rises more than RAMP over the one before has
 * its longest sessions trimmed (in 5-minute steps, not below 10).
 */
export function checkPhaseSessions(raw: unknown, milestoneCount: number, prefs: SchedulePrefs): PhaseDraft[] {
  const list = Array.isArray(raw) ? raw : [];
  const phases: PhaseDraft[] = [];
  for (let i = 0; i < milestoneCount; i++) {
    const item = list[i] as Record<string, unknown> | undefined;
    const sessions = fitToDays(checkTaskPlans(item && typeof item === "object" ? item.sessions : undefined, prefs), prefs.daysPerWeek);
    if (sessions.length) phases.push({ sessions });
    else if (phases.length) phases.push({ sessions: phases[phases.length - 1].sessions.map((s) => ({ ...s })) });
    else return [];
  }
  for (let i = 1; i < phases.length; i++) {
    const cap = Math.max(weeklyMinutes(phases[i - 1].sessions) * (1 + RAMP), weeklyMinutes(phases[i - 1].sessions) + RAMP_FLOOR_MINUTES);
    const sessions = phases[i].sessions.map((s) => ({ ...s }));
    let guard = 500;
    while (weeklyMinutes(sessions) > cap && guard-- > 0) {
      const longest = sessions.reduce((a, b) => (b.minutes * b.sessionsPerWeek > a.minutes * a.sessionsPerWeek ? b : a));
      if (longest.minutes > 10) longest.minutes -= 5;
      else if (longest.sessionsPerWeek > 1) longest.sessionsPerWeek -= 1;
      else break;
    }
    phases[i] = { sessions };
  }
  return keepSessionNames(phases);
}

/** Each phase's first and last day: from the plan start (or the day after the previous milestone) to its milestone. */
export function phaseDates(milestones: readonly MilestoneDraft[], startISO: string): { from: string; until: string }[] {
  return milestones.map((m, i) => ({
    from: i === 0 ? startISO : addDaysToISO(startISO, milestones[i - 1].week * 7),
    until: addDaysToISO(startISO, m.week * 7 - 1),
  }));
}

/** Days and times for every phase's sessions, each phase placed from its own first day. */
export function placePhases(
  schedule: Pick<Schedule, "activities" | "preferences">,
  phases: PhaseDraft[],
  milestones: readonly MilestoneDraft[],
  prefs: SchedulePrefs,
  startISO: string,
): PhaseDraft[] {
  const dates = phaseDates(milestones, startISO);
  return phases.map((p, i) => ({ sessions: placeTasks(schedule, p.sessions, prefs, dates[i]?.from ?? startISO) }));
}

/** "3× easy run 30 min → 4× … 45 min": how the week changes, for the card. */
export function describePhase(p: PhaseDraft): string {
  return p.sessions.map((s) => `${s.sessionsPerWeek}× ${s.title.toLowerCase()} ${s.minutes} min`).join(", ");
}

// ── What the model is told ───────────────────────────────────────────────────

export const PHASES_INSTRUCTIONS =
  "For each milestone, choose the weekly sessions for the weeks leading up to it, so the plan builds up gradually and safely. " +
  "Sessions have a short title (2-5 words), sessionsPerWeek and minutes. Keep the same session titles across phases when it is the same activity. " +
  "The total sessions in a week must fit the days a week given. Do not choose days or times.";
