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

/** Counted up from a start, so an even pace makes sense: not a longest run or a weight. */
const countsUp = (m: MeasureDraft) => m.goal > m.start && (TALLY_UNIT.test(m.unit.toLowerCase()) || FASTEST_A_WEEK.some(([u]) => u.test(m.unit.toLowerCase())));

/** The most someone with a day job gets through in a week, for things you make or finish one by one. */
const FASTEST_A_WEEK: [RegExp, number][] = [
  [/^words?$/, 4000],
  [/^(videos?|episodes?|vlogs?|podcasts?)$/, 1],
  [/^books?$/, 1],
];
/** A whole book to write, not a piece of one. */
const WHOLE_BOOK = /\b(write|writing|draft|finish)\b.*\b(novel|memoir|manuscript)\b/i;
const PIECE_OF_IT = /\b(outline|chapters?|scenes?|pages?|synopsis|edit|editing|revise|proofread)\b/i;
const WHOLE_BOOK_WEEKS = 12;

/**
 * The shortest believable plan for the amount: 60,000 words is at least 15
 * weeks, however short the model made it. 0 when the amount says nothing.
 * Only for a length the model picked; a deadline they gave stands.
 */
export function shortestWeeks(request: string, measure: MeasureDraft | undefined): number {
  const pace = measure && FASTEST_A_WEEK.find(([unit]) => unit.test(measure.unit.toLowerCase()))?.[1];
  if (measure && pace && measure.goal > measure.start) return Math.min(52, Math.ceil((measure.goal - measure.start) / pace));
  return WHOLE_BOOK.test(request) && !PIECE_OF_IT.test(request) ? WHOLE_BOOK_WEEKS : 0;
}

const UNIT_FAMILY: Record<string, string> = { kg: "weight", kgs: "weight", lb: "weight", lbs: "weight", km: "distance", kms: "distance", k: "distance", mi: "distance", miles: "distance", mile: "distance" };

/** A measure in the wrong kind of unit for what they said ("lose 5 kg" counted in km) isn't worth tracking. */
export function measureFits(measure: MeasureDraft, target: string | null): boolean {
  const said = target?.toLowerCase().match(/[a-z]+$/)?.[0];
  const a = said ? UNIT_FAMILY[said] : undefined;
  const b = UNIT_FAMILY[measure.unit.toLowerCase()];
  return !a || !b || a === b;
}

// ── Their own numbers ────────────────────────────────────────────────────────

const UNIT_NAME: Record<string, string> = { kgs: "kg", kilo: "kg", kilos: "kg", lbs: "lb", pounds: "lb", kms: "km", k: "km", mile: "mi", miles: "mi", minutes: "min", minute: "min", mins: "min", hours: "hour", hrs: "hour", hr: "hour", percentile: "%", percent: "%" };
const unitName = (u: string) => UNIT_NAME[u] ?? u.replace(/(?<=..)s$/, "");
/** Units that settle what a number counts; another word after it ("900 on chess.com") doesn't. */
const SURE_UNITS = new Set(["kg", "lb", "km", "mi", "min", "hour", "%", "am", "pm", "day", "week", "month", "year", "time", "session", "book", "page", "chapter", "word", "video", "song", "rep"]);
const LEVEL_LINE = /\b(now|current(ly)?|so far|already|longest|max|best)\b/i;

/** Did they say, with a number, where they are today? "Written so far: an outline" is not a count. */
export function levelStated(level: string | null, profile: readonly string[]): boolean {
  return !!level || profile.some((p) => /\b(current(ly)?|now|so far|already|this year)\b/i.test(p) && /\d/.test(p));
}

/** The one number in a line that this measure could count, or undefined when it's unclear. */
function amountFor(measure: MeasureDraft, line: string): number | undefined {
  const about = [...words(`${measure.label} ${measure.unit}`)].some((w) => words(line).has(w));
  const unit = unitName(measure.unit);
  // "20 pages a day" is a pace, not where they are or want to be.
  const all = [...line.toLowerCase().matchAll(/(\d[\d,]*(?:\.\d+)?)[\s-]*(%|[a-z]+)?(\s+(?:a|an|per|each|every)\s+(?:day|week|month|night|session))?/g)].filter((m) => !m[3]);
  const exact = all.filter((m) => m[2] && unitName(m[2]) === unit);
  const bare = about ? all.filter((m) => !m[2] || !SURE_UNITS.has(unitName(m[2]))) : [];
  const found = (exact.length ? exact : bare).map((m) => Number(m[1].replace(/,/g, "")));
  return found.length === 1 ? found[0] : undefined;
}

/**
 * What they said beats what the model wrote down: "get my rating to 1200" with
 * "Rating now: 900" is 900 → 1200, and "lose 5 kg" from 82 kg ends at 77. Only
 * a number that clearly counts the same thing is used.
 */
export function withStatedNumbers(measure: MeasureDraft, request: string, profile: readonly string[]): MeasureDraft {
  const t = request.toLowerCase();
  const unit = unitName(measure.unit);
  const levels = profile.filter((p) => LEVEL_LINE.test(p)).map((p) => amountFor(measure, p));
  const start = levels.find((n) => n !== undefined) ?? measure.start;
  const change = t.match(/\b(lose|drop|shed|gain|put on)\s+(\d+(?:\.\d+)?)\s*(kgs?|kilos?|lbs?|pounds)\b/);
  let goal = measure.goal;
  if (change) {
    if (unitName(change[3]) === unit && start > 0) goal = /gain|put on/.test(change[1]) ? start + Number(change[2]) : start - Number(change[2]);
  } else if (unit === "km" && /\bhalf[- ]?marathon\b/.test(t)) goal = 21.1;
  else if (unit === "km" && /\b(?<!ultra[- ]?)marathon\b/.test(t)) goal = 42.2;
  else goal = amountFor(measure, t) ?? goal;
  if (start === goal || goal <= 0 || goal > 100_000) return measure;
  return { ...measure, start: round(start), goal: round(goal) };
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

/** The running total a milestone names: "Reach 20,000 words". "2 more videos" is not a total. */
export function namedTotal(title: string, measure: MeasureDraft): number | undefined {
  if (/\b(more|another|extra)\b/i.test(title)) return undefined;
  const unit = unitName(measure.unit.toLowerCase());
  const found = [...title.toLowerCase().matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k\b)?[\s-]*(%|₹|\$|[a-z]+)?/g)]
    .filter(([, , , u]) => u && unitName(u) === unit)
    .map(([, n, k]) => Number(n.replace(/,/g, "")) * (k ? 1000 : 1));
  const n = found.length === 1 ? found[0] : undefined;
  return n !== undefined && n > measure.start && n <= measure.goal ? n : undefined;
}

/**
 * Milestones at an even pace, for things counted up (words, books, videos):
 * "Finish 15 books" of 20 in a year lands in week 39, not week 8. One that
 * names no number keeps its week, and its target can't run ahead of the pace.
 * Anything else (a longest run, a weight) only gets checked targets.
 */
export function paceMilestones(milestones: MilestoneDraft[], rawTargets: unknown[], measure: MeasureDraft, weeks: number): (MilestoneDraft & { target: number })[] {
  if (!countsUp(measure)) {
    const targets = checkMilestoneTargets(milestones, rawTargets, measure, weeks);
    return milestones.map((m, i) => ({ ...m, target: targets[i] }));
  }
  const last = milestones.length - 1;
  const { start, goal } = measure;
  const span = goal - start;
  const unit = measure.unit.toLowerCase();
  const fastest = FASTEST_A_WEEK.find(([u]) => u.test(unit))?.[1];

  // Totals in the names, as long as they climb.
  let top = start;
  const named = milestones.map((m, i) => {
    const n = i === last ? undefined : namedTotal(m.title, measure);
    if (n === undefined || n <= top || n >= goal) return undefined;
    return (top = n);
  });
  const isDraft = (i: number) => i < last && named[i] === undefined && /^words?$/.test(unit) && /\bdraft\b/i.test(milestones[i].title);
  const draftTotal = (i: number) => Math.min(goal, Math.max(start, num(rawTargets[i]) ?? goal));

  // Where the last total before a draft left off, and when.
  let from = { week: 0, total: start };
  const week = milestones.map((m, i) => {
    if (i === last) return weeks;
    const n = named[i];
    if (n !== undefined) {
      from = { week: Math.round((weeks * (n - start)) / span), total: n };
      return from.week;
    }
    // A whole draft can't be done faster than anyone writes.
    return isDraft(i) && fastest ? Math.max(m.week, from.week + Math.ceil(Math.max(0, draftTotal(i) - from.total) / fastest)) : m.week;
  });
  // In order, one a week, inside the plan.
  for (let i = 0; i <= last; i++) week[i] = Math.max(week[i], i === 0 ? 1 : week[i - 1] + 1);
  week[last] = weeks;
  for (let i = last - 1; i >= 0; i--) week[i] = Math.max(1, Math.min(week[i], week[i + 1] - 1));

  let prev = start;
  return milestones.map((m, i) => {
    let target = goal;
    if (i < last && named[i] !== undefined) target = named[i]!;
    else if (i < last && prev < goal) {
      const next = named.slice(i + 1).find((n) => n !== undefined) ?? goal;
      const pace = start + (span * week[i]) / weeks;
      const wanted = isDraft(i) ? draftTotal(i) : Math.min(num(rawTargets[i]) ?? pace, pace);
      const inside = (n: number) => n > prev && (n < next || (isDraft(i) && n <= next));
      const whole = wanted >= 1000 ? Math.round(wanted / 500) * 500 : Math.round(wanted);
      // Nobody publishes 1.5 videos: two milestones can share a count.
      const parts = /^(lakhs?|crores?)$/.test(unit) ? [round(wanted), round((prev + next) / 2)] : [];
      target = [whole, ...parts].find(inside) ?? (prev > start ? prev : [1, Math.round((prev + next) / 2)].find(inside) ?? next);
    }
    prev = target;
    return { ...m, week: week[i], target };
  });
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

/** A last phase that eases off keeps at least this much of the week before it. */
const TAPER_FLOOR = 0.6;
/** Phases evened out together still climb: this far below their average to this far above. */
const CLIMB = 0.1;
/** A length in the name ("10-minute walk") has to stay true. */
const NAMED_LENGTH = /\b\d+[ -]?min/i;

/**
 * Weekly minutes that never drop. Where the model starts too heavy and tails
 * off, those phases share their average instead (pool adjacent violators),
 * climbing gently, so the plan evens out rather than getting heavier.
 */
function climbing(weekly: number[]): number[] {
  const blocks: { sum: number; n: number }[] = [];
  for (const m of weekly) {
    blocks.push({ sum: m, n: 1 });
    while (blocks.length > 1) {
      const [a, b] = blocks.slice(-2);
      if (a.sum / a.n <= b.sum / b.n) break;
      blocks.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  }
  let prev = 0;
  return blocks.flatMap(({ sum, n }) =>
    Array.from({ length: n }, (_, i) => {
      const lean = n === 1 ? 0 : CLIMB * ((2 * i) / (n - 1) - 1);
      prev = Math.max(prev, (sum / n) * (1 + lean));
      return prev;
    }),
  );
}

/** Sessions resized toward `target` minutes a week: more often when days are free, then longer or shorter. */
function resize(sessions: readonly TaskPlanDraft[], target: number, daysPerWeek: number): TaskPlanDraft[] {
  const out = sessions.map((s) => ({ ...s }));
  const free = () => daysPerWeek - out.reduce((n, s) => n + s.sessionsPerWeek, 0);
  while (free() > 0 && weeklyMinutes(out) * 1.25 < target) {
    const least = out.reduce((a, b) => (b.sessionsPerWeek < a.sessionsPerWeek ? b : a));
    if (weeklyMinutes(out) + least.minutes > target) break;
    least.sessionsPerWeek += 1;
  }
  const flexible = out.filter((s) => !NAMED_LENGTH.test(s.title));
  const fixed = weeklyMinutes(out) - weeklyMinutes(flexible);
  if (!flexible.length) return out;
  // Never more than half as long again: a 20-minute session doesn't become 90.
  const scale = Math.min(1.5, Math.max(0, target - fixed) / weeklyMinutes(flexible));
  for (const s of flexible) s.minutes = Math.min(180, Math.max(10, Math.round((s.minutes * scale) / 5) * 5));
  return out;
}

/** Rounding to 5 minutes can leave a week just short of `floor`: add up to a few 5-minute steps. */
function nudgeUp(sessions: TaskPlanDraft[], floor: number): TaskPlanDraft[] {
  for (let guard = 6; guard > 0 && weeklyMinutes(sessions) < floor; guard--) {
    const room = sessions.filter((s) => s.minutes < 180 && !NAMED_LENGTH.test(s.title));
    if (!room.length) break;
    room.reduce((a, b) => (b.sessionsPerWeek < a.sessionsPerWeek ? b : a)).minutes += 5;
  }
  return sessions;
}

/**
 * The plan builds up: no phase asks for less time a week than the one before.
 * With `taper` (a race, an exam) the last phase may ease off, though not to
 * almost nothing. Phases that already climb are left exactly as drafted.
 */
export function buildUp(phases: PhaseDraft[], daysPerWeek: number, taper = false): PhaseDraft[] {
  const weekly = phases.map((p) => weeklyMinutes(p.sessions));
  const eases = taper && phases.length > 2 && weekly[weekly.length - 1] < weekly[weekly.length - 2];
  const targets = climbing(eases ? weekly.slice(0, -1) : weekly);
  if (eases) targets.push(Math.max(weekly[weekly.length - 1], targets[targets.length - 1] * TAPER_FLOOR));
  const out: PhaseDraft[] = [];
  phases.forEach((p, i) => {
    const before = out[i - 1]?.sessions;
    const floor = !before ? 0 : weeklyMinutes(before) * (eases && i === phases.length - 1 ? TAPER_FLOOR - 0.1 : 1);
    let sessions = Math.abs(targets[i] - weekly[i]) < 0.5 ? p.sessions.map((s) => ({ ...s })) : nudgeUp(resize(p.sessions, targets[i], daysPerWeek), floor);
    // Too small to stretch that far: carry on with the sessions of the phase before.
    if (before && weeklyMinutes(sessions) < floor) sessions = nudgeUp(resize(before, targets[i], daysPerWeek), floor);
    out.push({ sessions });
  });
  return out;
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
