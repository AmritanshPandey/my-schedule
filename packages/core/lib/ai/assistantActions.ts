/**
 * One sentence to one change: "dentist tuesday at 3", "move deep work to
 * saturday", "drank 500 ml of water".
 *
 * Read with plain rules, so it's instant and works with the on-device model
 * off. The result is a checked action for a card, a question when more than
 * one thing fits, or null when the sentence isn't about one change (a goal, a
 * plan, a question), which leaves it to the rest of the Assistant.
 *
 * Nothing here changes the schedule until `applyAction`, which the card's
 * button calls. A name that only partly matches is always a question.
 */

import type { Schedule, Task, TaskAmount } from "../scheduleTypes";
import { DAYS, type DayKey } from "../scheduleConstants";
import { addDaysToISO, localISODate } from "../dateUtils";
import { minutesToInputTime, parseTimeToMinutes, toScheduleDayMinutes } from "../timeUtils";
import { findAvailableSlots } from "../availableSlots";
import { isPlanRunning, pausePlan, resumePlan } from "../planLifecycle";
import { markMissedDone, rescheduleMissedTaskOnce } from "../missedRecovery";
import { listedPlans } from "../goalTarget";
import { isPlanTask, isTaskRunning, planOfTask } from "../planTasks";
import { logRoutineAmount, loggedOn } from "../routines";
import { quickAmountsForUnit } from "../quickAmounts";
import { updateTaskOn } from "../taskActions";
import { completionForDate, getTaskCheckableItems, getTaskSubtaskSummary, isMultiSlot, isTaskCompleted, isTrackedTask, toggleTaskComplete } from "../taskCompletion";
import { applyTaskDelete, createTask, createTaskDeleteSnapshot, getSlots, getTaskActiveDays, setTaskException, sortTasksByTime } from "../taskMutations";
import { isTaskScheduledOn, resolveOccurrence } from "../taskOccurrence";
import { resolveWakingWindow } from "../timeline/sleepWindow";
import { displayTime, firstFreeStart, spreadDays } from "./assistantBuild";
import { GOAL, cleanInput } from "./assistantTriage";
import type { TaskDraft } from "./onDeviceChecks";
import { findMatchingBlock, guessTaskDefaults } from "../taskGuess";
import { categoryForTitle } from "./taskCategory";
import { dateOnDay, dayOfISO, readWhen, type When } from "./whenText";

// ── Types ────────────────────────────────────────────────────────────────────

/** What the time runs into, and the next free start that day. */
export interface Clash {
  title: string;
  freeStart?: number;
}

export interface Repeat {
  unit: "day" | "week" | "month";
  interval: number;
  days?: DayKey[];
  dayOfMonth?: number;
}

export type AssistantAction =
  | { kind: "add"; title: string; dateISO: string; repeat?: Repeat; start?: number; minutes: number; done?: boolean; categoryId?: string }
  | { kind: "move"; taskId: string; title: string; fromISO: string; toISO: string; start?: number; minutes?: number }
  | { kind: "done" | "skip"; taskId: string; title: string; dateISO: string }
  | { kind: "log"; taskId: string; title: string; dateISO: string; value: number }
  | { kind: "pause" | "resume"; planId: string; title: string }
  | { kind: "delete"; taskId: string; title: string; dateISO: string };

export interface Option {
  label: string;
  action?: AssistantAction;
  /** Read this as if they had typed it. */
  text?: string;
  /** Picking it leads to another question. */
  next?: Reading;
  /** Open this plan's page. */
  openPlanId?: string;
}

export type Reading =
  | { kind: "action"; action: AssistantAction }
  | { kind: "ask"; text: string; options: Option[] }
  | { kind: "days"; dates: string[] }
  | { kind: "say"; text: string; edit?: { taskId: string; dateISO: string } };

export interface ActionCardText {
  title: string;
  /** Struck through: how it is now. */
  before?: string;
  after: string;
  /** A clash, or a time that has passed. */
  note?: string;
  confirm: string;
  destructive?: boolean;
  clash?: Clash;
}

type Updater = (prev: Schedule) => Schedule;

const MAX_OPTIONS = 4;
const DEFAULT_MINUTES = 60;
const PART_START = { morning: 9 * 60, afternoon: 14 * 60, evening: 19 * 60 } as const;
const PART_WINDOW = { morning: [6 * 60, 12 * 60], afternoon: [12 * 60, 17 * 60], evening: [17 * 60, 22 * 60] } as const;

/** How long, when they didn't say: an hour, less for things that never take one. */
const FEW_MINUTES = /^(?:call|email|text|message|pay|send|renew|water the|meditat\w*|journal\w*|stretch\w*|pranayam\w*|breath\w*|floss\w*|feed the|take (?:my |the )?(?:medicines?|meds|tablets?|pills?|vitamins?))\b/i;
const usualMinutes = (title: string) => (FEW_MINUTES.test(title) ? 15 : /^(?:walk|stroll)\b/i.test(title) ? 30 : DEFAULT_MINUTES);

// ── Words ────────────────────────────────────────────────────────────────────

const norm = (text: string) => text.toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{M}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();

const STOP_WORDS = new Set(
  "a an the my me i im i'm i've ive to for of on at in with and it its that this is was some our your their from please just go went do did doing got get as off up out by so then too today's be".split(" "),
);
/** Words for what a thing is, dropped when something more telling is left. */
const THING_WORDS = new Set("task tasks session sessions appointment reminder event block thing one schedule calendar list plan".split(" "));
const SAME: string[][] = [
  ["run", "ran", "jog", "jogged", "runn"],
  ["gym", "workout", "workouts"],
  ["water", "hydrate", "hydration"],
  ["meditate", "meditation", "meditat"],
  ["swim", "swam", "swimm"],
  ["read", "book"],
  ["study", "studied", "studi"],
  ["mum", "mom"],
  ["write", "wrote", "writ"],
  ["dentist", "dental"],
  ["journal", "diary"],
  ["walk"],
  ["cycle", "bike", "cycl", "bik", "biked"],
];
const CANON = new Map(SAME.flatMap((g) => g.map((w) => [w, g[0]] as const)));

function stem(word: string): string {
  const w = word.replace(/'s$/, "").replace(/'/g, "");
  if (CANON.has(w)) return CANON.get(w)!;
  let s = w;
  if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  if (CANON.has(s)) return CANON.get(s)!;
  return s.length > 4 && s.endsWith("e") ? s.slice(0, -1) : s;
}

function words(text: string): string[] {
  const all = norm(text).split(" ").filter((w) => w && !STOP_WORDS.has(w));
  const telling = all.filter((w) => !THING_WORDS.has(w));
  return telling.length ? telling : all;
}

const sameWord = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a)));

interface Found<T> {
  items: T[];
  /** Every word they used for it is in its name. */
  sure: boolean;
}

/** The things whose name fits what was said, best first; several when it can't tell. */
function match<T>(said: string, items: T[], titleOf: (t: T) => string): Found<T> {
  const q = words(said);
  if (!q.length) return { items: [], sure: false };
  const qs = q.map(stem);
  const scored = items
    .map((item) => {
      const raw = words(titleOf(item));
      const ts = raw.map(stem);
      const covered = qs.filter((w) => ts.some((t) => sameWord(w, t))).length / qs.length;
      const whole = ts.length > 0 && ts.every((t) => qs.some((w) => sameWord(w, t)));
      const exact = raw.length === q.length && raw.every((w) => q.includes(w));
      return { item, covered, whole, exact };
    })
    .filter((x) => x.covered > 0);
  if (!scored.length) return { items: [], sure: false };
  const best = Math.max(...scored.map((x) => x.covered));
  let top = scored.filter((x) => x.covered === best);
  for (const key of ["exact", "whole"] as const) if (top.some((x) => x[key])) { top = top.filter((x) => x[key]); break; }
  return { items: top.map((x) => x.item), sure: best === 1 };
}

// ── The schedule ─────────────────────────────────────────────────────────────

/** The copy of a task that `dateISO` uses, with that date's changes applied; null if it isn't on that day. */
function taskOn(schedule: Schedule, taskId: string, dateISO: string): Task | null {
  const copy = (schedule.activities[dayOfISO(dateISO)] ?? []).find((t) => t.id === taskId);
  return copy && isTaskScheduledOn(copy, dateISO, true, schedule.preferences?.startDate) ? resolveOccurrence(copy, dateISO) : null;
}

const anyCopy = (schedule: Schedule, taskId: string) => DAYS.flatMap((d) => schedule.activities[d] ?? []).find((t) => t.id === taskId);

function isDoneOn(schedule: Schedule, task: Task, dateISO: string, todayISO: string): boolean {
  if (dateISO !== todayISO) return completionForDate(task, dateISO).completed;
  return isTaskCompleted(task, getTaskSubtaskSummary(task, schedule.plans.find((p) => p.id === task.planId) ?? null).totalCount);
}

/** The next date a task is on, from `fromISO`, skipping days already done. */
function nextDate(schedule: Schedule, taskId: string, fromISO: string, todayISO: string, span = 62): string | null {
  for (let i = 0; i < span; i++) {
    const iso = addDaysToISO(fromISO, i);
    const t = taskOn(schedule, taskId, iso);
    if (t && !(iso <= todayISO && isDoneOn(schedule, t, iso, todayISO))) return iso;
  }
  return null;
}

const isOnce = (task: Task) => task.recurrence?.type === "once";

/** Every task still to come, one entry each. */
function upcoming(schedule: Schedule, todayISO: string, opts: { tracked?: boolean; paused?: boolean } = {}): Task[] {
  const plans = new Map(schedule.plans.map((p) => [p.id, p]));
  const seen = new Map<string, Task>();
  for (const day of DAYS) for (const t of schedule.activities[day] ?? []) if (!seen.has(t.id)) seen.set(t.id, t);
  return [...seen.values()].filter((t) => {
    if (opts.tracked && !isTrackedTask(t)) return false;
    if (!opts.paused && !isTaskRunning(t, plans)) return false;
    return isOnce(t) ? (t.recurrence as { dateISO: string }).dateISO >= addDaysToISO(todayISO, -7) : !t.activeUntil || t.activeUntil >= todayISO;
  });
}

const startOf = (t: Task) => (t.allDay ? undefined : parseTimeToMinutes(getSlots(t)[0].startTime) ?? undefined);
const lengthOf = (t: Task) => {
  const s = getSlots(t)[0];
  const [a, b] = [parseTimeToMinutes(s.startTime), parseTimeToMinutes(s.endTime)];
  if (t.allDay || a === null || b === null) return DEFAULT_MINUTES;
  return b > a ? b - a : b - a + 1440;
};

/** What a time runs into that day, and the next start that's free. */
export function findClash(schedule: Schedule, dateISO: string, start: number | undefined, minutes: number, now: Date, exceptId?: string): Clash | null {
  if (start === undefined) return null;
  const plans = new Map(schedule.plans.map((p) => [p.id, p]));
  const tasks = (schedule.activities[dayOfISO(dateISO)] ?? []).filter((t) => t.id !== exceptId && isTaskRunning(t, plans));
  const from = toScheduleDayMinutes(start);
  const hit = tasks.find((t) => {
    if (!isTaskScheduledOn(t, dateISO, true, schedule.preferences?.startDate)) return false;
    const o = resolveOccurrence(t, dateISO);
    if (o.allDay) return false;
    const slots = o === t ? getSlots(o) : [{ startTime: o.startTime, endTime: o.endTime }];
    return slots.some((s) => {
      const [a, b] = [parseTimeToMinutes(s.startTime), parseTimeToMinutes(s.endTime)];
      if (a === null || b === null) return false;
      const sa = toScheduleDayMinutes(a);
      const sb = sa + (b > a ? b - a : b - a + 1440);
      return from < sb && from + minutes > sa;
    });
  });
  if (!hit) return null;
  const isToday = dateISO === localISODate(now);
  const gaps = findAvailableSlots(tasks, dateISO, schedule.preferences, { minDurationMinutes: minutes, ...(isToday ? { notBeforeMinutes: now.getHours() * 60 + now.getMinutes() } : {}) });
  for (const g of gaps) {
    const s = Math.ceil(Math.max(g.startMinutes, from) / 5) * 5;
    if (s + minutes <= g.endMinutes) return { title: resolveOccurrence(hit, dateISO).title, freeStart: s % 1440 };
  }
  return { title: resolveOccurrence(hit, dateISO).title };
}

// ── Saying dates and times ───────────────────────────────────────────────────

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAME = (d: DayKey) => d[0].toUpperCase() + d.slice(1);

/** "Today", "Tomorrow", "Tue 22 Dec". */
export function sayDate(iso: string, todayISO: string): string {
  if (iso === todayISO) return "Today";
  if (iso === addDaysToISO(todayISO, 1)) return "Tomorrow";
  if (iso === addDaysToISO(todayISO, -1)) return "Yesterday";
  return `${DAY_NAME(dayOfISO(iso)).slice(0, 3)} ${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
}

export const clock = (m: number) => displayTime(((m % 1440) + 1440) % 1440).replace(/^0/, "");

export function sayTime(start: number | undefined, minutes: number): string {
  if (start === undefined) return "any time";
  const [a, b] = [clock(start), clock(start + minutes)];
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)}–${b}` : `${a}–${b}`;
}

export function sayRepeat(r: Repeat): string {
  if (r.unit === "month") return `Every month on day ${r.dayOfMonth}`;
  if (r.unit === "day") return r.interval === 1 ? "Every day" : `Every ${r.interval} days`;
  const days = r.days ?? [];
  const list = days.length === 7 ? "Every day" : days.length === 1 ? `${DAY_NAME(days[0])}s` : days.map((d) => DAY_NAME(d).slice(0, 3)).join(" ");
  return r.interval === 1 ? list : `${list}, every ${r.interval} weeks`;
}

const inSentence = (s: string) => (/^(Today|Tomorrow|Yesterday)$/.test(s) ? s.toLowerCase() : s);

const fmt = (n: number) => String(Math.round(n * 100) / 100);
const withUnit = (n: number, a: TaskAmount | undefined) => `${fmt(n)}${a?.unit ? ` ${a.unit}` : a?.kind === "duration" ? " min" : ""}`;

/** "Gym, Fri 25 Dec, 9:00 AM" */
function labelOf(schedule: Schedule, taskId: string, dateISO: string, todayISO: string): string {
  const t = taskOn(schedule, taskId, dateISO) ?? anyCopy(schedule, taskId);
  if (!t) return "";
  const at = startOf(t);
  return `${t.title}, ${inSentence(sayDate(dateISO, todayISO))}${at === undefined ? "" : `, ${clock(at)}`}`;
}

/** Everything that tells two tasks apart for the person. Same here means twins: either will do. */
const shapeOf = (t: Task) => JSON.stringify([t.title, t.startTime, t.endTime, !!t.allDay, t.recurrence ?? null, t.planId ?? null, t.routineId ?? null]);
const noTwins = <T>(items: T[], task: (x: T) => Task): T[] => {
  const seen = new Set<string>();
  return items.filter((x) => !seen.has(shapeOf(task(x))) && seen.add(shapeOf(task(x))));
};

/** Labels for a choice of tasks. Two that read the same also say how they repeat, or their plan. */
function labelsOf(c: Ctx, items: { t: Task; iso: string }[]): string[] {
  const plain = items.map((x) => labelOf(c.schedule, x.t.id, x.iso, c.today));
  return plain.map((l, i) => {
    if (plain.indexOf(l) === plain.lastIndexOf(l)) return l;
    const t = items[i].t;
    const plan = planOfTask(t, new Map(listedPlans(c.schedule.plans).map((p) => [p.id, p])))?.title;
    return `${l} (${[t.recurrence?.type === "once" ? "one time" : "repeats", plan].filter(Boolean).join(", ")})`;
  });
}

// ── Reading ──────────────────────────────────────────────────────────────────

const POLITE = /^(?:(?:hey|hi|ok|okay|please|pls|can you|could you|would you|will you|can we|i want to|i'd like to|i would like to|i wanna|i need to|i have to|i've got to|i gotta|i should|i must|i'll|let's|lets|help me|go ahead and|just|also|then|and|planr)[, ]+)+/i;
const QUESTION = /^(what|whats|who|whos|where|why|when|which|is|are|was|were|does|should|will|how|am|tell me|(?:did|do|have) (?:i|we|you|they|it|he|she))\b/i;
const NEGATIVE = /^(don'?t|do not|never|not(?! (?:going to|doing)\b)|no longer|i (?:don'?t|do not|haven'?t|have not|didn'?t|did not|never|can'?t believe))\b(?! let me forget)/i;
const FELL_BEHIND = /^(?:i |i've |i have )?(?:missed|skipped|fell|fallen|behind)\b/i;
const EVERYTHING = /\b(everything|all (?:my |of my |the |of |these |those )?(?:tasks|sessions|workouts|runs|plans|it|them|this)|them all|it all|the (?:whole|entire|rest of (?:the|my)) \w+|my (?:whole|entire) \w+)\b/i;

const PAST = "done with|did|finished|completed|went to|went for|went|ran|jogged|swam|walked|hiked|cycled|biked|rode|lifted|trained|meditated|journaled|stretched|studied|practi[cs]ed|read|wrote|cooked|cleaned|called|emailed|paid|bought|ticked off|checked off|nailed|drank|had|ate|took|logged";
const DID = new RegExp(`^(?:(?:i|we)(?:'ve| have)? |i'm |just |already |finally |have )*(?:${PAST})\\b`, "i");
/** "Read" is the same word before and after. */
const READ_PAST = /\b(i|just|already|finally)(?:'ve| have)?(?: just| already| finally)? read\b|\bread\b.*\b(yesterday|this morning|last night|earlier|already)\b/i;
const MARK = /^(?:mark|tick|check|cross|set)\b(?: off)? (.+?)(?: (?:as |is )?(?:done|complete|completed|finished|off))?$/i;
const IS_DONE = /^(?:my |the )?(.+?)(?: is| was|'s)? (?:done|finished|completed)$/i;
/** "Finish deep work" ticks it off only when that's a task today; "finish my degree" is a goal. */
const FINISH = /^(?:finish|complete)\b (.+)$/i;
const LEADS_ON = /\b(want|now|next|would|goal|but|haven'?t|not)\b/i;

const SKIP = /^(?:skip(?: out on)?|i'?m skipping|skipping|miss|i'?m (?:going to|gonna) (?:skip|miss)|(?:i )?(?:can'?t|cannot|won'?t) (?:make(?: it to)?|do|go to)|(?:i'?m )?not (?:doing|going to)|no)\b/i;
const PAUSE = /^(?:pause|freeze|put (?=.*\bon (?:hold|pause)\b))\s*/i;
const RESUME = /^(?:resume|unpause|un-pause|restart|unfreeze)\b/i;
const DELETE = /^(?:delete|remove|cancel|get rid of|scrap|drop(?! off| \d)|clear|call off)\b/i;
const END = /^(?:stop|quit|end|give up(?: on)?|abandon|ditch|archive)\b/i;
const MOVE = /^(?:move|reschedule|re-schedule|shift|push|postpone|delay|bring|change|switch|put off|make)\b/i;
const LOG = /^(?:log|record|track|add|put|enter)\b/i;

const REMIND = /^(?:remind me|set (?:a |an )?(?:reminder|alarm)|don'?t let me forget)(?: (?:to|about|that|for))?\b/i;
const ADD = /^(?:add|schedule|put(?: in)?|create|set up|block(?: off| out)?|book in|pencil in|new (?:task|event)|i have|i've got|i got|we have|there'?s)\b(?: (?:a |an )?(?:new )?(?:task|event|reminder|block|time)\b(?: (?:for|to|called|named))?)?/i;
const ERRAND = /^(buy|call|email|text|pick up|pay|order|return|collect|book|renew|send|drop off|water|clean|fix|wash)\b/i;
const NOT_A_TASK = /^(?:wat|wut|anything|every|i|i'm|im|it|its|it's|today|my|we|you|he|she|they|this|that|there|nothing|everything|so|very|too|feeling|feel|not|start|begin|starting|more|fewer|less|plan|planning|move|reschedule|shift|skip|delete|remove|pause|resume|postpone|delay|quit|stop|(?:make|change) (?:my|the))\b|\b(?:was|were|is|are|am|feels?|felt|hate|love|lighter|heavier|easier|harder|shorter|longer|fewer|instead|except|without)\b/i;
const A_BUNDLE = /\b(?:a|an|my|new|the|another)\b.*\b(plan|goal|routine|habit|tracker|milestone)s?\b/i;
const NOTHING_SAID = /^(?:a |an |the )?(?:something|anything|stuff|task|tasks|things?|event|reminder|it|this|that|appointment|plan|meeting time)?$/i;

const DAY_QUESTION = new Set(
  "what whats what's is are do did i have got on my the schedule schedules plan plans planned calendar tasks task to do doing for show me list anything there going happening am free busy how how's hows does look like looking day agenda scheduled of tell about up read out left will be any in this coming see next week weekend".split(" "),
);

/** A name as a title: no dangling little words, first letter up. */
function titleOf(rest: string): string {
  let t = rest.replace(/[“”"]/g, "").trim();
  t = t.replace(/\s+(?:to|on|in|into|from) (?:my |the )?(?:schedule|calendar|planner|planr|list|to-?do(?: list)?|today)$/i, "");
  let prev = "";
  while (prev !== t) {
    prev = t;
    t = t.replace(/^(?:at|on|for|from|to|in|of|by|and|that|about|called|named|the|a|an|my|[,.:;–-])(?:\s+|$)/i, "").replace(/(?:^|\s+)(?:at|on|for|from|to|in|of|by|and|with|the|a|an|my|please|pls|thanks|thank you|then)$|[\s,.:;!–-]+$/i, "");
  }
  return t ? t[0].toUpperCase() + t.slice(1, 80) : "";
}

const BASE: Record<string, string> = { ran: "run", swam: "swim", wrote: "write", rode: "ride", paid: "pay", bought: "buy", ate: "eat", drank: "drink", took: "take", read: "read", studied: "study", cooked: "cook", called: "call", cleaned: "clean", cycled: "cycle", biked: "bike", jogged: "jog", walked: "walk", hiked: "hike", emailed: "email", stretched: "stretch", lifted: "lift", trained: "train", meditated: "meditate", journaled: "journal", practised: "practise", practiced: "practice" };

/** "ran 5k" → "Run 5k"; "went to the gym" → "Gym". */
function doneTitle(said: string): string {
  const t = said.replace(/^(?:(?:i|we)(?:'ve| have)? |i'm |just |already |finally |have )+/i, "");
  const verb = t.split(" ")[0].toLowerCase();
  if (BASE[verb]) return titleOf(`${BASE[verb]}${t.slice(verb.length)}`);
  return titleOf(t.replace(new RegExp(`^(?:${PAST})\\b`, "i"), ""));
}

const ask = (text: string, options: Option[]): Reading => ({ kind: "ask", text, options: options.slice(0, MAX_OPTIONS) });
const act = (action: AssistantAction): Reading => ({ kind: "action", action });

interface Ctx {
  schedule: Schedule;
  now: Date;
  today: string;
  minute: number;
}

/**
 * The task they mean and the date of it, as an action or a question.
 * `make` builds the action for one task on one date; `week` is the Monday of
 * a week they named without a day ("skip Spanish next week").
 */
function aboutTask(c: Ctx, said: string, when: string | undefined, tasks: Task[], make: (t: Task, dateISO: string) => AssistantAction | Reading, none: (title: string) => Reading | null, week?: string): Reading | null {
  const found = match(said, tasks, (t) => t.title);
  if (!found.items.length) return none(titleOf(said));
  const dated = found.items.map((t) => ({ t, iso: week ? nextDate(c.schedule, t.id, week, c.today, 7) : when ? (taskOn(c.schedule, t.id, when) ? when : null) : nextDate(c.schedule, t.id, c.today, c.today) }));
  const on = noTwins(dated.filter((x): x is { t: Task; iso: string } => x.iso !== null), (x) => x.t);
  if (!on.length) {
    const t = found.items[0];
    const next = nextDate(c.schedule, t.id, c.today, c.today);
    if (!found.sure) return none(titleOf(said));
    const where = when ? `${t.title} isn't on ${inSentence(sayDate(when, c.today)).replace(/^(today|tomorrow|yesterday)$/, "$1's list")}.` : `${t.title} isn't coming up.`;
    return { kind: "say", text: next ? `${where} The next one is ${inSentence(sayDate(next, c.today))}.` : where };
  }
  const build = (x: { t: Task; iso: string }): Reading => {
    const made = make(x.t, x.iso);
    return "kind" in made && ["action", "ask", "days", "say"].includes(made.kind) ? (made as Reading) : act(made as AssistantAction);
  };
  if (on.length === 1 && found.sure) return build(on[0]);
  const labels = labelsOf(c, on.slice(0, MAX_OPTIONS));
  const options: Option[] = on.slice(0, MAX_OPTIONS).map((x, i) => {
    const r = build(x);
    const label = labels[i];
    return r.kind === "action" ? { label, action: r.action } : { label, next: r };
  });
  return ask(on.length === 1 ? "Did you mean this one?" : "Which one?", options);
}

/**
 * "In the morning": 9:00, or the free time nearest to it that morning when
 * something is already on then. A task that repeats takes the time that's free
 * on the most of its days. With nothing better, 9:00, and the card says what it
 * overlaps.
 */
function partStart(c: Ctx, w: When, minutes: number): number {
  const part = w.part!;
  const usual = PART_START[part];
  const [from, to] = PART_WINDOW[part];
  const date = w.dateISO ?? c.today;
  const days = w.every ? (w.days?.length ? w.days : w.unit === "day" ? DAYS : [dayOfISO(date)]) : [dayOfISO(date)];
  const first = date === c.today && !w.every ? Math.max(from, c.minute + 1) : from;
  const busyDays = (at: number) => days.filter((d) => firstFreeStart(c.schedule, [d], minutes, [at, at + minutes], date) !== at).length;
  let best = { at: usual, busy: usual >= first && usual + minutes <= to ? busyDays(usual) : days.length };
  for (let gap = 15; gap <= to - from && best.busy > 0; gap += 15)
    for (const at of [usual + gap, usual - gap]) {
      if (at < first || at + minutes > to) continue;
      const busy = busyDays(at);
      if (busy < best.busy) best = { at, busy };
    }
  return best.at;
}

function addFrom(c: Ctx, title: string, w: When, { done = false, byWeekday = false } = {}): AssistantAction {
  let start = w.start;
  let date = w.dateISO;
  const minutes = w.minutes ?? usualMinutes(title);
  if (start === undefined && w.part && !done) start = partStart(c, w, minutes);
  const passed = (iso: string) => start !== undefined && iso === c.today && start <= c.minute;
  let repeat: Repeat | undefined;
  if (w.every) {
    repeat = { unit: w.unit ?? "week", interval: w.interval ?? 1 };
    if (repeat.unit === "week") repeat.days = w.days?.length ? w.days : [dayOfISO(date ?? c.today)];
    if (repeat.unit === "month") repeat.dayOfMonth = w.dayOfMonth;
    const fits = (iso: string) =>
      repeat!.unit === "day" ||
      (repeat!.unit === "week" ? repeat!.days!.includes(dayOfISO(iso)) : Number(iso.slice(8)) === Math.min(repeat!.dayOfMonth ?? 1, new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0).getDate()));
    date = c.today;
    for (let i = 0; i < 62 && (!fits(date) || passed(date)); i++) date = addDaysToISO(date, 1);
  } else if (!date) {
    date = passed(c.today) ? addDaysToISO(c.today, 1) : c.today;
  } else if (passed(date) && w.start === undefined) {
    start = undefined; // "this morning", said in the afternoon
  } else if (passed(date) && !done && byWeekday) {
    date = addDaysToISO(date, 7); // "sunday at 9", said on Sunday at noon
  }
  const same = DAYS.flatMap((d) => c.schedule.activities[d] ?? []).find((t) => t.categoryId && norm(t.title) === norm(title));
  const categoryId = same?.categoryId ?? categoryForTitle(c.schedule, title);
  return { kind: "add", title, dateISO: date, ...(repeat ? { repeat } : {}), ...(start !== undefined && !done ? { start } : {}), minutes, ...(done ? { done: true } : {}), ...(categoryId ? { categoryId } : {}) };
}

// ── Amounts ("500 ml", "20 pages") ──

const UNIT_OF: Record<string, [string, number]> = {
  ml: ["ml", 1], millilitre: ["ml", 1], milliliter: ["ml", 1], l: ["ml", 1000], litre: ["ml", 1000], liter: ["ml", 1000],
  oz: ["oz", 1], ounce: ["oz", 1], glass: ["glass", 1], glasse: ["glass", 1], cup: ["glass", 1], page: ["page", 1], rep: ["rep", 1], step: ["step", 1],
  kcal: ["kcal", 1], cal: ["kcal", 1], calorie: ["kcal", 1], g: ["g", 1], gram: ["g", 1], kg: ["g", 1000],
  min: ["min", 1], minute: ["min", 1], m: ["min", 1], h: ["min", 60], hr: ["min", 60], hour: ["min", 60], km: ["km", 1], mi: ["mi", 1], mile: ["mi", 1], chapter: ["chapter", 1], time: ["time", 1],
};
const unitOf = (u: string | undefined) => (u ? UNIT_OF[u.trim().toLowerCase()] ?? UNIT_OF[u.trim().toLowerCase().replace(/s$/, "")] : undefined);
const AMOUNT = /\b(\d+(?:[.,]\d+)?|an?|one|two|three|four|five|half an?) ?(ml|millilit(?:re|er)s?|l|lit(?:re|er)s?|oz|ounces?|glass(?:es)?|cups?|pages?|reps?|steps?|kcal|cal(?:ories)?|g|grams?|kg|minutes?|mins?|hours?|hrs?|h|km|miles?|mi|chapters?)\b(?: of\b)?/i;
const COUNT: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, "half a": 0.5, "half an": 0.5 };

function amountIn(text: string): { value: number; family: string; scale: number; rest: string } | null {
  const m = text.match(AMOUNT);
  const u = m && unitOf(m[2]);
  if (!m || !u) return null;
  const n = COUNT[m[1].toLowerCase()] ?? Number(m[1].replace(",", "."));
  return n > 0 ? { value: n, family: u[0], scale: u[1], rest: `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}` } : null;
}

function readLog(c: Ctx, text: string): Reading | null {
  const verb = LOG.test(text) || DID.test(text) || READ_PAST.test(text);
  if (!verb || LEADS_ON.test(text) || /\b(every|each|per|a day)\b/i.test(text)) return null;
  const a = amountIn(text);
  const explicit = /^(log|record|track)\b/i.test(text);
  if (!a && !explicit && !/^(?:i |just )*(?:drank|had)\b/i.test(text)) return null;
  const w = readWhen(a ? a.rest : text, c.now, "past");
  const date = w.dateISO ?? c.today;
  const said = w.rest.replace(LOG, "").replace(/^(?:(?:i|we)(?:'ve| have)? |just |already )+/i, "").replace(new RegExp(`^(?:${PAST})\\b`, "i"), (v) => (/^(?:read|ran|swam|walked|meditated|studied|wrote)$/i.test(v) ? v : ""));
  const counted = upcoming(c.schedule, c.today, { tracked: true }).filter((t) => t.amount && taskOn(c.schedule, t.id, date));
  const fits = (t: Task) => {
    const u = unitOf(t.amount?.unit) ?? (t.amount?.kind === "duration" ? UNIT_OF.min : undefined);
    return a && u && u[0] === a.family ? { value: (a.value * a.scale) / u[1] } : null;
  };
  let pool = match(said, counted, (t) => t.title);
  // "Drank 500 ml": the unit alone says which, when only one thing is counted in it.
  if (!pool.items.length && a && !words(said).length) {
    const byUnit = counted.filter((t) => fits(t));
    pool = { items: byUnit, sure: byUnit.length === 1 };
  }
  if (!pool.items.length) {
    if (explicit && a && ["g", "km", "mi"].includes(a.family)) return { kind: "say", text: "I can't log measurements yet. You can add one from the Tracking tab." };
    if (explicit && /\b(weight|weigh|measurement|body ?fat|waist)\b/i.test(text)) return { kind: "say", text: "I can't log measurements yet. You can add one from the Tracking tab." };
    return null;
  }
  const opts = pool.items.flatMap((t): Option[] => {
    const make = (value: number): Option => ({ label: `${withUnit(value, t.amount)} of ${t.title}`, action: { kind: "log", taskId: t.id, title: t.title, dateISO: date, value } });
    const v = fits(t);
    if (v) return [make(v.value)];
    const quick = t.amount?.quickAmounts?.length ? t.amount.quickAmounts : quickAmountsForUnit(t.amount?.unit ?? (t.amount?.kind === "duration" ? "min" : undefined));
    return quick.map(make);
  });
  if (opts.length === 1 && pool.sure) return act(opts[0].action!);
  if (!opts.length) return null;
  return ask(pool.items.length === 1 ? "How much?" : "Which one?", opts);
}

// ── One kind of request at a time ──

function readDays(c: Ctx, raw: string): Reading | null {
  if (/^plan\b/i.test(raw)) return null;
  const past = /\b(yesterday|last|did)\b/i.test(raw);
  const w = readWhen(raw, c.now, past ? "past" : "future");
  if (!w.rest.split(" ").every((x) => !norm(x) || DAY_QUESTION.has(norm(x)))) return null;
  const run = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDaysToISO(from, i));
  const named = new RegExp(DAYS.map((d) => d.slice(0, 3)).join("|"), "i").test(raw);
  if (/\bweekend\b/i.test(raw)) {
    const first = w.dateISO ?? dateOnDay("saturday", c.today);
    return { kind: "days", dates: dayOfISO(first) === "sunday" ? [first] : run(first, 2) };
  }
  if (/\bnext week\b/i.test(raw) && !named) return { kind: "days", dates: run(addDaysToISO(c.today, 7 - DAYS.indexOf(dayOfISO(c.today))), 7) };
  if (/\bth(?:is|e) week\b/i.test(raw)) return { kind: "days", dates: run(c.today, 7 - DAYS.indexOf(dayOfISO(c.today))) };
  if (!w.dateISO || w.dateISO === c.today || w.dates.length > 1) return null; // today has its own answer
  return { kind: "days", dates: [w.dateISO] };
}

function readDone(c: Ctx, text: string): Reading | null {
  const mark = text.match(MARK);
  const isDone = mark ? null : text.match(IS_DONE);
  const did = DID.test(text) && (!/^read\b/i.test(text) || READ_PAST.test(text));
  const finish = mark || isDone || did ? null : text.match(FINISH);
  if (!mark && !isDone && !did && !finish) return null;
  if (LEADS_ON.test(text)) return null;
  const marked = !!mark && /\b(done|complete|completed|finished|off)\b|^(tick|check|cross)\b/i.test(text);
  if (mark && !marked) return null;
  const w = readWhen(mark?.[1] ?? isDone?.[1] ?? finish?.[1] ?? text, c.now, "past");
  if (w.deadline && !did) return null;
  const said = did ? doneTitle(w.rest) : titleOf(w.rest);
  if (!said || (w.dateISO && w.dateISO > c.today)) return null;
  const when = w.dateISO ?? c.today;
  const tasks = upcoming(c.schedule, c.today, { tracked: true });
  const open = tasks.filter((t) => taskOn(c.schedule, t.id, when));
  const addIt = (title: string): Reading => act(addFrom(c, title, { ...w, dateISO: when, every: undefined, days: undefined }, { done: true }));
  const found = match(said, open, (t) => t.title);
  if (finish && !found.sure) return null;
  const undone = noTwins(found.items.filter((t) => !isDoneOn(c.schedule, taskOn(c.schedule, t.id, when)!, when, c.today)), (t) => t);
  const names = labelsOf(c, undone.slice(0, 3).map((t) => ({ t, iso: when })));
  if (found.items.length && found.sure && !undone.length) return { kind: "say", text: `${found.items[0].title} is already done ${when === c.today ? "today" : `on ${inSentence(sayDate(when, c.today))}`.replace("on yesterday", "yesterday")}.` };
  const doneOn = (t: Task, iso: string): AssistantAction => ({ kind: "done", taskId: t.id, title: taskOn(c.schedule, t.id, iso)!.title, dateISO: iso });
  if (undone.length === 1 && found.sure) return act(doneOn(undone[0], when));
  if (undone.length) return ask(undone.length === 1 ? "Did you mean this one?" : "Which one?", [...undone.slice(0, 3).map((t, i) => ({ label: names[i], action: doneOn(t, when) })), ...(did ? [{ label: "Something else", action: (addIt(said) as { action: AssistantAction }).action }] : [])]);
  // Not on today, but on yesterday and never ticked.
  if (!w.dateISO) {
    const yesterday = addDaysToISO(c.today, -1);
    const late = match(said, tasks.filter((t) => taskOn(c.schedule, t.id, yesterday)), (t) => t.title);
    const t = late.sure ? late.items.find((x) => !isDoneOn(c.schedule, taskOn(c.schedule, x.id, yesterday)!, yesterday, c.today)) : undefined;
    if (t) return ask(`${t.title} isn't on today. Which day was it?`, [{ label: "Yesterday", action: doneOn(t, yesterday) }, { label: "Today", action: (addIt(t.title) as { action: AssistantAction }).action }]);
  }
  if (!did) return { kind: "say", text: `I couldn't find ${said} on ${inSentence(sayDate(when, c.today)).replace(/^(today|yesterday)$/, "$1's list")}.` };
  // Feelings and firsts ("finished my degree") are theirs to tell, not tasks to log.
  if (words(said).length > 6 || /^(?:(?:i|we|just|already|finally)(?:'ve| have)? )*(?:done with|finished|completed|had|ate|took|hit|nailed|drank|logged)\b/i.test(text)) return null;
  return addIt(said);
}

function readPlan(c: Ctx, text: string): Reading | null {
  const pausing = PAUSE.test(text);
  const resuming = RESUME.test(text);
  const ending = END.test(text) || DELETE.test(text);
  if (!pausing && !resuming && !ending) return null;
  const said = text.replace(PAUSE, "").replace(RESUME, "").replace(END, "").replace(DELETE, "").replace(/\bon (hold|pause)\b/i, "").trim();
  const plans = listedPlans(c.schedule.plans).filter((p) => (resuming ? (p.status ?? "active") !== "active" : isPlanRunning(p)));
  const found = match(said, plans, (p) => p.title);
  const saysPlan = /\bplans?\b/i.test(said);
  const saysTask = /\b(task|session|appointment|reminder|event)\b/i.test(said) || readWhen(said, c.now).dates.length > 0;
  const one = (p: { id: string; title: string }): AssistantAction => ({ kind: resuming ? "resume" : "pause", planId: p.id, title: p.title });
  if (pausing || resuming) {
    if (found.sure && found.items.length === 1) return act(one(found.items[0]));
    const list = found.items.length ? found.items : saysPlan || EVERYTHING.test(said) || !words(said).length ? plans : [];
    if (list.length === 1 && !found.items.length) return act(one(list[0]));
    if (list.length) return ask(`Which plan should I ${resuming ? "resume" : "pause"}?`, list.map((p) => ({ label: p.title, action: one(p) })));
    if (resuming) return { kind: "say", text: "I couldn't find a paused plan with that name." };
    const task = match(said, upcoming(c.schedule, c.today), (t) => t.title);
    if (!task.sure) return { kind: "say", text: "I couldn't find a plan with that name." };
    const t = task.items[0];
    const iso = nextDate(c.schedule, t.id, c.today, c.today);
    return iso ? ask(`I can only pause whole plans. For ${t.title}, I can do one of these:`, deleteOptions(c, t, iso)) : { kind: "say", text: "I can only pause whole plans." };
  }
  if (!found.items.length || !found.sure || (saysTask && !saysPlan)) return null;
  // Deleting a plan takes far more with it than a sentence says: that stays on its page.
  const tasks = match(said, upcoming(c.schedule, c.today), (t) => t.title);
  if (!saysPlan && tasks.sure && !words(found.items[0].title).every((x) => words(said).map(stem).includes(stem(x)))) return null;
  return ask(
    found.items.length === 1 ? `Deleting ${found.items[0].title} is done on its page, because its tasks go too. I can pause it instead.` : "Which plan? I can pause it, or you can delete it on its page.",
    found.items.length === 1 ? [{ label: "Pause it", action: one(found.items[0]) }, { label: "Open plan", openPlanId: found.items[0].id }] : found.items.map((p) => ({ label: `Pause ${p.title}`, action: one(p) })),
  );
}

const skipOf = (t: Task, iso: string): AssistantAction => ({ kind: "skip", taskId: t.id, title: t.title, dateISO: iso });
const deleteOf = (t: Task, iso: string): AssistantAction => ({ kind: "delete", taskId: t.id, title: t.title, dateISO: iso });
function deleteOptions(c: Ctx, t: Task, iso: string): Option[] {
  return [
    { label: `Skip ${inSentence(sayDate(iso, c.today))}`, action: skipOf(t, iso) },
    { label: "Delete every one", action: deleteOf(t, iso) },
  ];
}

const WHICH = "Which one? Say it by name, like “skip gym today” or “move gym to Saturday”.";

function readSkipOrDelete(c: Ctx, text: string): Reading | null {
  const skipping = SKIP.test(text);
  const ending = END.test(text);
  if (!skipping && !DELETE.test(text) && !ending) return null;
  const said = text.replace(skipping ? SKIP : ending ? END : DELETE, "").trim();
  if (EVERYTHING.test(said)) return { kind: "say", text: "I can only do one at a time. Which one first?" };
  if (/\b(goal|milestone|tracker|routine)s?\b/i.test(said)) return null;
  const w = readWhen(said, c.now);
  if (/^no\b/i.test(text) && !w.dateISO) return null;
  if (!words(w.rest).length) return ending || (/^clear\b/i.test(text) && !w.dateISO) ? null : { kind: "say", text: WHICH };
  const tasks = upcoming(c.schedule, c.today, { paused: !skipping });
  return aboutTask(
    c,
    w.rest,
    w.every ? undefined : w.dateISO,
    tasks,
    (t, iso) => {
      if (isOnce(t)) return skipping ? skipOf(t, iso) : deleteOf(t, iso);
      if (skipping) return skipOf(t, iso);
      if (w.every || /\b(every|all|series)\b/i.test(said)) return deleteOf(t, iso);
      return ask(`${t.title} repeats. Just this one, or all of them?`, deleteOptions(c, t, iso));
    },
    (title) => {
      if (!title || ending || skipping) return null; // "quit smoking" is a goal
      if (/^(?:drop|clear)\b/i.test(text)) return null;
      if (/^(cancel|call off)\b/i.test(text) && words(title).length)
        return ask(`I couldn't find ${title} on your schedule. Is it something to do?`, [{ label: `Add “${titleOf(text)}”`.slice(0, 60), action: addFrom(c, titleOf(readWhen(text, c.now).rest), w) }]);
      return { kind: "say", text: `I couldn't find ${title} on your schedule.` };
    },
    /\bnext week\b/i.test(said) && !namesWeekday(said) ? w.dateISO : undefined,
  );
}

function readMove(c: Ctx, text: string): Reading | null {
  if (!MOVE.test(text) || /\b(missed|behind)\b/i.test(text)) return null;
  const strict = /^(change|switch|make|bring|push|shift)\b/i.test(text);
  let said = text.replace(MOVE, "").trim();
  if (EVERYTHING.test(said)) return { kind: "say", text: "I can only move one at a time. Which one first?" };
  // What comes after the last "to" is where it's going; a day before that is where it is now.
  let from: When | undefined;
  let to: When;
  const cut = said.match(/^(.*\S)\s+(?:to|until|till|for|onto)\s+(.+)$/i) ?? said.match(/^(to|until|till)\s+(.+)$/i);
  const target = cut ? readWhen(cut[2], c.now) : null;
  if (cut && target && (target.dateISO || target.start !== undefined || target.part) && words(target.rest).length === 0) {
    from = readWhen(cut[1], c.now);
    to = target;
    said = from.rest;
  } else {
    to = readWhen(said, c.now);
    said = to.rest;
  }
  const open = upcoming(c.schedule, c.today);
  if (to.every || from?.every || /\b(?:mornings|afternoons|evenings)\b/i.test(text)) {
    const t = match(said, open, (x) => x.title);
    // Changing a plan's weeks is the Assistant's other job.
    if (!t.sure || t.items.length !== 1 || planOfTask(t.items[0], new Map(listedPlans(c.schedule.plans).map((p) => [p.id, p])))) return null;
    const iso = nextDate(c.schedule, t.items[0].id, c.today, c.today) ?? c.today;
    return { kind: "say", text: `I can move one day at a time. To change ${t.items[0].title} every week, open it and edit its days.`, edit: { taskId: t.items[0].id, dateISO: iso } };
  }
  if (!words(said).length) return strict ? null : { kind: "say", text: WHICH };
  const where = from?.dates[0];
  const bare = !to.dateISO && to.start === undefined && !to.part && to.shift === undefined;
  if (bare && strict) return null;
  if (bare && !/^(postpone|delay|put off|reschedule|re-schedule|move)\b/i.test(text)) return null;
  return aboutTask(
    c,
    said,
    where,
    open,
    (t, iso) => {
      const now = taskOn(c.schedule, t.id, iso)!;
      if (isMultiSlot(now)) return { kind: "say", text: `${t.title} has more than one time that day, so I can't move it. Open it to change its times.`, edit: { taskId: t.id, dateISO: iso } };
      if (bare) {
        const opt = (toISO: string): Option => ({ label: sayDate(toISO, c.today), action: moveTo(c, now, iso, toISO, undefined, undefined) });
        const next = addDaysToISO(iso < c.today ? c.today : iso, 1);
        return ask(`When should ${t.title} move to?`, [opt(next), opt(addDaysToISO(next, 1)), opt(addDaysToISO(iso, 7))]);
      }
      const at = startOf(now);
      const start = to.start ?? (to.shift !== undefined && at !== undefined ? at + to.shift : to.part ? PART_START[to.part] : undefined);
      if (to.shift !== undefined && at === undefined && to.start === undefined) return { kind: "say", text: `${t.title} has no set time to move. Say a time, like “${t.title} at 3”.` };
      if (start !== undefined && (start < 0 || start >= 1440)) return { kind: "say", text: "That would run past midnight. Say the day and time you want." };
      const toISO = to.dateISO ?? iso;
      if (toISO === iso && to.dateISO && start === undefined) {
        return { kind: "say", text: `${t.title} is already on ${inSentence(sayDate(iso, c.today))}.`.replace(/on (today|tomorrow)\./, "$1.") };
      }
      if (toISO < c.today) return { kind: "say", text: "That day has passed. Say a day still to come." };
      return moveTo(c, now, iso, toISO, start, to.minutes);
    },
    (title) => (strict || !title ? null : ask(`I couldn't find ${title} on your schedule. Add it?`, [{ label: `Add ${title}`.slice(0, 60), action: addFrom(c, title, to) }])),
  );
}

function moveTo(c: Ctx, task: Task, fromISO: string, toISO: string, start: number | undefined, minutes: number | undefined): AssistantAction {
  let at = start ?? startOf(task);
  const len = minutes ?? lengthOf(task);
  // Its usual time today has gone: the next free one, not a time in the past.
  if (start === undefined && at !== undefined && toISO === c.today && at <= c.minute) {
    const bucket = (c.schedule.activities[dayOfISO(toISO)] ?? []).filter((t) => t.id !== task.id);
    const gap = findAvailableSlots(bucket, toISO, c.schedule.preferences, { minDurationMinutes: len, notBeforeMinutes: c.minute + 5 })[0];
    if (gap) at = (Math.ceil(gap.startMinutes / 5) * 5) % 1440;
  }
  return { kind: "move", taskId: task.id, title: task.title, fromISO, toISO, ...(at !== undefined ? { start: at, minutes: len } : {}) };
}

/** "3 sessions of swimming a week", "call mum twice a week": how many times, and the sentence without it. */
function timesAWeek(text: string): { n: number; rest: string } | null {
  const count = "\\d|two|three|four|five|six|seven";
  const week = "(?:a|per|each|every) week\\b";
  const m =
    text.match(new RegExp(`\\b(${count}) sessions? of (.+?) ${week}`, "i")) ??
    text.match(new RegExp(`\\b(twice|thrice|(?:${count}) ?(?:times|x|days|sessions?))() ${week}`, "i")) ??
    text.match(new RegExp(`\\b(${count}) (.+? sessions?) ${week}`, "i"));
  if (!m) return null;
  const word = m[1].toLowerCase().split(/ |(?<=\d)x/)[0];
  const n = { twice: 2, thrice: 3, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[word] ?? Number(word);
  return n >= 2 && n <= 7 ? { n, rest: `${text.slice(0, m.index)} ${m[2].replace(/ sessions?$/i, "")} ${text.slice(m.index! + m[0].length)}`.replace(/\s+/g, " ").trim() } : null;
}

/** "Before 6pm", "by 5:30": when it has to be finished. */
const FINISH_BY = /\b(?:before|by) (?=(?:\d{1,2}(?:[:.]\d{2})? ?(?:am|pm)|\d{1,2}:\d{2}|noon)\b)/i;
const BEDTIME = /\b(?:bed|asleep|sleep|wake|waking|get up)\b/i;

/**
 * What a new task's words say about when. "Finish the slides before 6pm" ends
 * at 6 rather than starting then, and starts now if that's all the time left.
 */
function readTaskWhen(c: Ctx, body: string): When {
  const plain = readWhen(body, c.now);
  if (!FINISH_BY.test(body) || BEDTIME.test(body) || plain.every) return plain;
  const w = readWhen(body.replace(FINISH_BY, "at "), c.now);
  if (w.start === undefined || w.end !== undefined || (!w.dates.length && GOAL.test(norm(w.rest).replace(/^(?:finish|write|read|complete|prepare)\b/, "")))) return plain;
  const due = w.start;
  let start = due - (w.minutes ?? usualMinutes(titleOf(w.rest)));
  if (w.minutes === undefined && (w.dateISO ?? c.today) === c.today && start < c.minute && due - c.minute >= 5) start = Math.ceil(c.minute / 5) * 5;
  return start < 0 ? w : { ...w, start, minutes: due - start };
}

/** "Dentist at 3 and groceries at 6": each has its own time, so they're two tasks. */
function twoTasks(c: Ctx, body: string): Reading | null {
  for (const m of body.matchAll(/(?:,|;| and| then| also)+ /gi)) {
    const [a, b] = [body.slice(0, m.index), body.slice(m.index + m[0].length)].map((x) => readTaskWhen(c, x));
    if (a.start === undefined || b.start === undefined) continue;
    const both = [a, { ...b, ...(b.dates.length || b.every ? {} : { dateISO: a.dateISO, dates: a.dates }) }].map((w) => ({ w, title: titleOf(w.rest) }));
    if (both.some((x) => !words(x.title).length)) continue;
    return ask("I do one at a time. Which first?", both.map(({ w, title }) => {
      const action = addFrom(c, title, w) as Extract<AssistantAction, { kind: "add" }>;
      return { label: `${title}, ${inSentence(sayDate(action.dateISO, c.today))}, ${clock(action.start!)}`, action };
    }));
  }
  return null;
}

const KEEP_UP = /\b(?:a|per|each|every) (?:day|night|week|month|morning|evening)\b|\b(?:daily|weekly|nightly|times|able|without|straight|in a row|under|within|hold|learn|want|become|goal|less|more|reach|(?:get|up|build) to|train(?:ing)? for)\b/i;
/** "Run 5k in 25 minutes": how fast, not when. */
const PACE = /\b\d+(?:\.\d+)? ?(?:k|km|kms|m|mi|miles?|metres?|meters?)\b.*\b(?:in|under|within) \S+ ?(?:minutes?|mins?|hours?|hrs?)\b/i;

/** "Read 20 pages", "45 minute easy run": enough for one sitting, so something to do rather than build up to. */
function oneSitting(text: string, w: When): boolean {
  if (w.deadline || w.every || KEEP_UP.test(text)) return false;
  const pages = text.match(/\b(\d+) (pages?|chapters?)\b/i);
  if (pages) return Number(pages[1]) <= (/^p/i.test(pages[2]) ? 60 : 5);
  const items = text.match(/\b(\d+|an?|one|two|three|four|five) (?:\w+ )?(poems?|articles?|essays?|short stor(?:y|ies)|papers?|blog posts?|sections?|problems?|questions?|sums|flashcards)\b/i);
  if (items && (Number(items[1]) || 1) <= (/^(?:prob|ques|sums|flash)/i.test(items[2]) ? 60 : 5)) return true;
  return w.minutes !== undefined && w.minutes <= 240;
}

function readAdd(c: Ctx, text: string, polite: boolean, raw: string, asked: boolean): Reading | null {
  const remind = REMIND.test(text);
  const lead = remind || ADD.test(text);
  const errand = ERRAND.test(text);
  let body = remind ? text.replace(REMIND, "") : text;
  if (lead && !remind) {
    // "Add 10 minutes to deep work" changes something; it doesn't add one.
    if (/^add (?:more|another)\b|^(?:add|put) .+ to (?:my |the )?\S.*$/i.test(text) && !/ to (?:my |the )?(?:schedule|calendar|planner|planr|list|to-?do(?: list)?|today|tomorrow)\b/i.test(text) && readWhen(text, c.now).dates.length === 0 && readWhen(text, c.now).start === undefined) return null;
    body = text.replace(ADD, "");
  }
  if (!lead && PACE.test(text)) return null;
  // "Swim twice a week" is a goal; with a time, or "add", it's a slot.
  const often = lead || errand || readWhen(body, c.now).start !== undefined ? timesAWeek(body) : null;
  if (often) body = often.rest;
  let w = readTaskWhen(c, body);
  if (often && !w.every && !w.dates.length) w = { ...w, every: true, unit: "week", interval: 1, days: spreadDays(often.n) };
  if (/\b\d{1,2}(?:st|nd|rd|th)? (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*$/i.test(w.rest)) return { kind: "say", text: "I can't find that date. Say it again with a day that exists." };
  const concrete = w.dates.length > 0 || w.start !== undefined || !!w.days?.length;
  const sitting = !polite && oneSitting(text, w);
  if (!lead && !errand && !concrete && !w.every && !sitting) return null;
  // "Submit the report by Friday" is a task with a day; "run 10k by March" is a goal.
  const dueSoon = w.deadline && !!w.dateISO && w.dateISO <= addDaysToISO(c.today, 7) && !/\d/.test(w.rest) && !GOAL.test(norm(text).replace(/^(?:finish|write|read|complete|prepare)\b/, ""));
  if (w.deadline && !remind && !dueSoon && !(errand && w.dates.length)) return null;
  const saysWhen = concrete || !!w.every || w.part !== undefined;
  if (A_BUNDLE.test(body) || /^(?:plan|goal|routine|habit)\b/i.test(body.trim())) return null;
  if (!lead && !errand) {
    const opens = polite ? text : raw;
    if (QUESTION.test(opens) || NOT_A_TASK.test(text) || (asked && !polite)) return null;
    if (GOAL.test(norm(text)) && /\bin \S+ days?\b/i.test(text) && !(sitting && w.dateISO)) return null;
    // "Meditate every day" is something to build up to; "meditate every day at 9" is a slot.
    if (w.every && !w.days?.length && w.start === undefined && GOAL.test(norm(text))) return null;
    if (GOAL.test(norm(text)) && w.start === undefined && w.dateISO && w.dateISO > addDaysToISO(c.today, 14)) return null;
  }
  if (lead && !remind && !saysWhen && (GOAL.test(norm(body)) || /^(?:set up|create|i have|i've got|i got|we have|there'?s)\b/i.test(text))) return null;
  const two = twoTasks(c, body);
  if (two) return two;
  let rest = w.rest.replace(/\b(?:by|before)$/i, "");
  // "Book the dentist tuesday at 3" holds the time; "book a flight" is the job itself.
  if (/^book\b(?!.*\b(?:tickets?|flights?|trains?|hotels?|cabs?|taxis?|rooms?|courts?)\b)/i.test(rest) && w.start !== undefined) rest = rest.replace(/^book\b/i, "");
  const title = titleOf(rest);
  if (!title || NOTHING_SAID.test(title)) return lead ? { kind: "say", text: "What should I add? Say it with a day and time, like “Dentist Tuesday at 3”." } : null;
  if (/^\d+$/.test(title) || title.split(" ").length > 12) return null;
  if (w.dateISO && w.dateISO < c.today) return { kind: "say", text: "That day has passed. Say a day still to come." };
  if (/\b(?:\w+day) or (?:\w+day|tomorrow)\b/i.test(body) && w.dates.length > 1) return ask("Which day?", w.dates.map((d) => ({ label: sayDate(d, c.today), action: addFrom(c, title, { ...w, dateISO: d }) })));
  return act(addFrom(c, title, w, { byWeekday: namesWeekday(body) }));
}

const namesWeekday = (text: string) => /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:mon|tue|wed|thu|fri|sat|sun)\b/i.test(text) && !/\btoday\b|\btonight\b/i.test(text);

const VERB = "add|move|delete|remove|cancel|skip|pause|resume|mark|log|reschedule|postpone|remind me";

/**
 * Read one sentence. Null when it isn't a change to the schedule or a
 * question about a day, so the rest of the Assistant can answer it.
 */
export function readRequest(rawText: string, schedule: Schedule, now: Date = new Date()): Reading | null {
  const raw = cleanInput(rawText).replace(/[’`]/g, "'").replace(/[\s.!?]+$/, "");
  if (!raw) return null;
  const c: Ctx = { schedule, now, today: localISODate(now), minute: now.getHours() * 60 + now.getMinutes() };
  const lead = raw.match(POLITE)?.[0] ?? "";
  const text = raw.slice(lead.length).replace(/[, ]+(?:please|pls|thanks|thank you)$/i, "").trim();
  if (!text || NEGATIVE.test(raw) || FELL_BEHIND.test(raw)) return null;

  const days = readDays(c, raw);
  if (days) return days;

  const parts = raw.split(new RegExp(`(?:,| and| then| also|;|\\.)+ (?=(?:${VERB})\\b)`, "i"));
  if (parts.length > 1 && new RegExp(`^(?:${VERB})\\b`, "i").test(text)) {
    return ask("I do one at a time. Which first?", parts.map((p) => p.trim()).filter(Boolean).map((p) => ({ label: p[0].toUpperCase() + p.slice(1, 60), text: p })));
  }
  if (!lead && QUESTION.test(raw)) return null;
  return readLog(c, text) ?? readDone(c, text) ?? readPlan(c, text) ?? readSkipOrDelete(c, text) ?? readMove(c, text) ?? readAdd(c, text, !!lead, raw, /\?\s*$/.test(rawText));
}

/** What a new task's title says about when it is. Only what was said, except `suggestedStart`. */
export interface TitleReading extends TaskDraft {
  repeat?: Repeat;
  /** HH:MM for "in the morning", or for a length with no time, so the length has somewhere to go. */
  suggestedStart?: string;
}

/**
 * Read a new task's title: "dentist tomorrow at 3pm", "45 minute easy run".
 * Null when it says no day, time or length. `formDateISO` is the day the form is on.
 */
export function readTaskTitle(rawText: string, schedule: Schedule, formDateISO: string, now: Date = new Date()): TitleReading | null {
  const text = cleanInput(rawText);
  const body = text.replace(REMIND, "");
  const c: Ctx = { schedule, now, today: localISODate(now), minute: now.getHours() * 60 + now.getMinutes() };
  const w = readTaskWhen(c, body);
  // "Tuesday or Wednesday" names no one day.
  if (w.dates.length > 1) return null;
  if (w.dateISO && w.dateISO < c.today) return null;
  const saysDay = w.dates.length > 0 || !!w.every;
  if (!saysDay && w.start === undefined && w.minutes === undefined) return null;
  const title = titleOf(w.rest.replace(/\b(?:by|before)$/i, ""));
  if (!title) return null;
  const a = addFrom(c, title, w, { byWeekday: namesWeekday(body) });
  if (a.kind !== "add") return null;

  const out: TitleReading = { title };
  if (saysDay) {
    out.dateISO = a.dateISO;
    out.day = dayOfISO(a.dateISO);
  }
  if (a.repeat) out.repeat = a.repeat;
  if (w.minutes !== undefined) out.durationMinutes = w.minutes;
  const categoryId = a.categoryId ?? guessTaskDefaults(schedule, title, c.today).categoryId;
  if (categoryId) out.categoryId = categoryId;
  if (w.start !== undefined) out.startTime = minutesToInputTime(w.start);
  else {
    const start = a.start ?? (w.minutes !== undefined ? roomFor(c, title, saysDay ? a.dateISO : formDateISO, w.minutes) : undefined);
    if (start !== undefined) out.suggestedStart = minutesToInputTime(start);
  }
  return out;
}

/** A start for a task that said only how long: the time of the block with its name, or the first free time that day. */
function roomFor(c: Ctx, title: string, dateISO: string, minutes: number): number | undefined {
  const block = findMatchingBlock(c.schedule.activities, title, c.today);
  const usual = block && !block.task.allDay ? startOf(block.task) : undefined;
  if (usual !== undefined) return usual;
  const plans = new Map(c.schedule.plans.map((p) => [p.id, p]));
  const tasks = (c.schedule.activities[dayOfISO(dateISO)] ?? []).filter((t) => isTaskRunning(t, plans));
  const gaps = findAvailableSlots(tasks, dateISO, c.schedule.preferences, { minDurationMinutes: minutes, ...(dateISO === c.today ? { notBeforeMinutes: c.minute } : {}) });
  for (const g of gaps) {
    const start = Math.ceil(g.startMinutes / 5) * 5;
    if (start + minutes <= g.endMinutes) return start % 1440;
  }
  return undefined;
}

/** A correction to the card on screen: "make it 4pm", "tomorrow instead", "for 30 min". */
export function reviseAction(action: AssistantAction, rawText: string, schedule: Schedule, now: Date = new Date()): AssistantAction | null {
  if (action.kind !== "add" && action.kind !== "move") return null;
  const w = readWhen(cleanInput(rawText), now);
  const left = norm(w.rest).split(" ").filter((x) => x && !/^(make|it|that|change|to|no|actually|instead|rather|at|on|for|please|do|how|what|about|let's|lets|move|wait|sorry|the|and|start|same|time|better|i|meant|mean|not|only|just)$/.test(x));
  if (left.length || w.deadline) return null;
  const today = localISODate(now);
  if (w.dateISO && w.dateISO < today) return null;
  const start = w.start ?? (w.shift !== undefined && action.start !== undefined ? action.start + w.shift : w.part && !w.dates.length ? PART_START[w.part] : undefined);
  if (start !== undefined && (start < 0 || start >= 1440)) return null;
  if (!w.dateISO && start === undefined && w.minutes === undefined && !w.every) return null;
  if (action.kind === "move") {
    if (w.every) return null;
    return { ...action, ...(w.dateISO ? { toISO: w.dateISO } : {}), ...(start !== undefined ? { start, minutes: w.minutes ?? action.minutes ?? DEFAULT_MINUTES } : w.minutes ? { minutes: w.minutes } : {}) };
  }
  const c: Ctx = { schedule, now, today, minute: now.getHours() * 60 + now.getMinutes() };
  if (w.every) return addFrom(c, action.title, { ...w, start: w.start ?? action.start, minutes: w.minutes ?? action.minutes });
  const { repeat, ...rest } = action;
  return { ...rest, ...(repeat && !w.dateISO ? { repeat } : {}), ...(w.dateISO ? { dateISO: w.dateISO } : {}), ...(start !== undefined ? { start } : {}), minutes: w.minutes ?? action.minutes };
}

// ── The card ─────────────────────────────────────────────────────────────────

export function describeAction(action: AssistantAction, schedule: Schedule, now: Date = new Date()): ActionCardText {
  const today = localISODate(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const day = (iso: string) => sayDate(iso, today);
  switch (action.kind) {
    case "add": {
      if (action.done) return { title: action.title, after: `${day(action.dateISO)}, done`, note: "It wasn't on your schedule, so this adds it.", confirm: "Add as done" };
      const clash = findClash(schedule, action.dateISO, action.start, action.minutes, now) ?? undefined;
      const when = action.repeat ? sayRepeat(action.repeat) : day(action.dateISO);
      const twin = (schedule.activities[dayOfISO(action.dateISO)] ?? []).find((t) => norm(t.title) === norm(action.title) && taskOn(schedule, t.id, action.dateISO));
      const note = twin
        ? `You already have ${twin.title} on ${inSentence(day(action.dateISO))}${startOf(twin) === undefined ? "" : ` at ${clock(startOf(twin)!)}`}.`.replace(/on (today|tomorrow)/, "$1")
        : clash
          ? `Overlaps ${clash.title}.`
          : action.dateISO === today && action.start !== undefined && action.start < minute
            ? "That time has passed today."
            : undefined;
      return { title: action.title, after: `${when}, ${sayTime(action.start, action.minutes)}${action.repeat ? `. Starts ${inSentence(day(action.dateISO))}` : ""}`, note, confirm: "Add", ...(clash && !twin ? { clash } : {}) };
    }
    case "move": {
      const task = taskOn(schedule, action.taskId, action.fromISO) ?? anyCopy(schedule, action.taskId);
      const clash = findClash(schedule, action.toISO, action.start, action.minutes ?? DEFAULT_MINUTES, now, action.taskId) ?? undefined;
      const repeats = !!task && !isOnce(task);
      const note = clash ? `Overlaps ${clash.title}.` : action.toISO === today && action.start !== undefined && action.start < minute ? "That time has passed today." : repeats ? "Just this one. The other days stay as they are." : undefined;
      return {
        title: action.title,
        before: `${day(action.fromISO)}, ${task ? sayTime(startOf(task), lengthOf(task)) : ""}`,
        after: `${day(action.toISO)}, ${sayTime(action.start, action.minutes ?? DEFAULT_MINUTES)}`,
        note,
        confirm: "Move",
        ...(clash ? { clash } : {}),
      };
    }
    case "done": {
      const task = taskOn(schedule, action.taskId, action.dateISO);
      const at = task ? startOf(task) : undefined;
      return { title: action.title, after: `${day(action.dateISO)}${at === undefined ? "" : `, ${clock(at)}`}`, confirm: "Mark done" };
    }
    case "skip":
      return { title: action.title, after: `Skip ${inSentence(day(action.dateISO))}`, note: isOnce(anyCopy(schedule, action.taskId) ?? ({} as Task)) ? undefined : "Just this one. The other days stay as they are.", confirm: "Skip" };
    case "log": {
      const task = taskOn(schedule, action.taskId, action.dateISO) ?? anyCopy(schedule, action.taskId);
      const had = loggedOn(task?.completionHistory ?? [], action.dateISO);
      const target = task?.amount?.target;
      const goal = target ? ` of ${withUnit(target, task?.amount)}` : "";
      return {
        title: action.title,
        before: `${withUnit(had, task?.amount)}${goal}`,
        after: `${withUnit(had + action.value, task?.amount)}${goal}`,
        note: action.dateISO === today ? undefined : day(action.dateISO),
        confirm: `Log ${withUnit(action.value, task?.amount)}`,
      };
    }
    case "pause":
    case "resume": {
      const ids = new Set(DAYS.flatMap((d) => schedule.activities[d] ?? []).filter((t) => isPlanTask(t, action.planId)).map((t) => t.id));
      const n = `${ids.size} ${ids.size === 1 ? "task" : "tasks"}`;
      return action.kind === "pause"
        ? { title: action.title, after: `Pause the plan and its ${n}`, note: "Nothing is deleted. Nothing counts as missed while it's paused.", confirm: "Pause" }
        : { title: action.title, after: `Start the plan and its ${n} again`, confirm: "Resume" };
    }
    case "delete": {
      const task = anyCopy(schedule, action.taskId);
      const once = !task || isOnce(task);
      return {
        title: action.title,
        after: once ? day(action.dateISO) : "All of them",
        note: once ? undefined : "Its history goes too.",
        confirm: "Delete",
        destructive: true,
      };
    }
  }
}

// ── Applying ─────────────────────────────────────────────────────────────────

/** Why a card can't be applied any more (it was changed or the day went by), or null. */
export function actionProblem(action: AssistantAction, schedule: Schedule, now: Date = new Date()): string | null {
  const today = localISODate(now);
  if (action.kind === "add") return action.dateISO < today && !action.done && !action.repeat ? "That day has passed, so I didn't add it. Say it again with a new day." : null;
  if ("planId" in action) {
    const plan = schedule.plans.find((p) => p.id === action.planId);
    if (!plan) return `${action.title} isn't there any more, so nothing has changed.`;
    if (isPlanRunning(plan) === (action.kind === "resume")) return `${action.title} is already ${action.kind === "pause" ? "paused" : "running"}.`;
    return null;
  }
  const gone = `${action.title} has changed since then, so I left it alone. Ask me again.`;
  if (action.kind === "delete") return anyCopy(schedule, action.taskId) ? null : `${action.title} isn't there any more, so nothing has changed.`;
  const dateISO = action.kind === "move" ? action.fromISO : action.dateISO;
  const task = taskOn(schedule, action.taskId, dateISO);
  if (!task) return gone;
  if (action.kind === "move" && action.toISO < today) return "That day has passed, so I didn't move it. Ask me again with a new day.";
  if (action.kind !== "log" && isDoneOn(schedule, task, dateISO, today)) return `${action.title} is already done.`;
  return null;
}

const times = (start: number, minutes: number) => ({ startTime: displayTime(start), endTime: displayTime((start + minutes) % 1440) });

function applyAdd(a: Extract<AssistantAction, { kind: "add" }>, now: Date): Updater {
  return (prev) => {
    const window = resolveWakingWindow(prev.preferences?.dayStartTime, prev.preferences?.sleepHours);
    const today = localISODate(now);
    const r = a.repeat;
    const days = !r ? [dayOfISO(a.dateISO)] : r.unit === "week" ? r.days! : [...DAYS];
    const recurrence: Task["recurrence"] = !r
      ? { type: "once", dateISO: a.dateISO }
      : r.unit === "month"
        ? { type: "monthly", dayOfMonth: r.dayOfMonth ?? 1, anchorISO: a.dateISO }
        : r.interval > 1
          ? { type: r.unit === "day" ? "daily" : "weekly", interval: r.interval, anchorISO: a.dateISO }
          : undefined;
    const draft: Omit<Task, "id"> = {
      title: a.title,
      planId: "",
      ...(a.categoryId ? { categoryId: a.categoryId } : {}),
      ...(a.start === undefined ? { ...times(window.startMinutes % 1440, window.endMinutes - window.startMinutes), allDay: true as const } : times(a.start, a.minutes)),
      ...(recurrence ? { recurrence } : {}),
      ...(r && a.dateISO > today ? { activeFrom: a.dateISO } : {}),
    };
    const next = createTask(draft, days, null)(prev);
    if (!a.done) return next;
    const made = next.activities[dayOfISO(a.dateISO)].at(-1)!;
    return applyDone(made.id, a.dateISO, now)(next);
  };
}

function applyDone(taskId: string, dateISO: string, now: Date): Updater {
  return (prev) => {
    const day = dayOfISO(dateISO);
    const task = (prev.activities[day] ?? []).find((t) => t.id === taskId);
    if (!task) return prev;
    if (dateISO !== localISODate(now)) return markMissedDone(prev, task, dateISO);
    if (isDoneOn(prev, task, dateISO, dateISO)) return prev;
    const ids = getTaskCheckableItems(task, prev.plans.find((p) => p.id === task.planId) ?? null).map((s) => s.id);
    return updateTaskOn(day, taskId, (t) => toggleTaskComplete(t, ids))(prev);
  };
}

function applyMove(a: Extract<AssistantAction, { kind: "move" }>, now: Date): Updater {
  return (prev) => {
    const task = taskOn(prev, a.taskId, a.fromISO);
    if (!task) return prev;
    const [fromDay, toDay] = [dayOfISO(a.fromISO), dayOfISO(a.toISO)];
    const at = a.start === undefined ? null : times(a.start, a.minutes ?? lengthOf(task));
    const retime = (t: Task): Task => {
      if (!at) return t;
      const { allDay: _a, slots: _s, ...rest } = t;
      return { ...rest, ...at };
    };
    const missed = a.fromISO < localISODate(now);
    if (a.fromISO === a.toISO && !isOnce(task) && !task.allDay) return at ? setTaskException(a.taskId, a.fromISO, at)(prev) : prev;
    if (isOnce(task) && !missed) {
      const { sortOrder: _o, exceptions: _e, ...rest } = task;
      const moved = retime({ ...rest, recurrence: { type: "once", dateISO: a.toISO }, missed: false, missedAt: undefined });
      const without = (prev.activities[fromDay] ?? []).filter((t) => t.id !== a.taskId);
      const base = { ...prev.activities, [fromDay]: without };
      return { ...prev, activities: { ...base, [toDay]: [...(base[toDay] ?? []), moved] } };
    }
    // One day of a repeating task, or one already missed: a one-off copy, the way catching up does it.
    const copied = rescheduleMissedTaskOnce(prev, task, a.fromISO, a.toISO, a.start ?? startOf(task) ?? 0);
    const bucket = copied.activities[toDay];
    const { sortOrder: _o, ...clone } = retime({ ...bucket[bucket.length - 1], title: task.title });
    const next: Schedule = { ...copied, activities: { ...copied.activities, [toDay]: [...bucket.slice(0, -1), clone] } };
    if (missed) return next;
    return setTaskException(a.taskId, a.fromISO, { skipped: true })({ ...next, preferences: prev.preferences });
  };
}

/** The change itself. The caller shows the card first and keeps the old schedule for Undo. */
export function applyAction(action: AssistantAction, now: Date = new Date()): Updater {
  switch (action.kind) {
    case "add":
      return applyAdd(action, now);
    case "move":
      return applyMove(action, now);
    case "done":
      return applyDone(action.taskId, action.dateISO, now);
    case "skip":
      return setTaskException(action.taskId, action.dateISO, { skipped: true });
    case "log":
      return logRoutineAmount(action.taskId, action.dateISO, action.value, now);
    case "pause":
      return (prev) => pausePlan(prev, action.planId);
    case "resume":
      return (prev) => resumePlan(prev, action.planId);
    case "delete":
      return (prev) => {
        const day = getTaskActiveDays(prev, action.taskId)[0];
        return day ? applyTaskDelete(createTaskDeleteSnapshot(prev, action.taskId, day, "all"))(prev) : prev;
      };
  }
}

/** What to say once it's done: "Added. Tuesday at 3:00 PM." */
export function doneLine(action: AssistantAction, now: Date = new Date()): string {
  const today = localISODate(now);
  const at = (start: number | undefined) => (start === undefined ? "" : ` at ${clock(start)}`);
  switch (action.kind) {
    case "add":
      return action.done ? `Added ${action.title}, done.` : `Added ${action.title}. ${action.repeat ? sayRepeat(action.repeat) : sayDate(action.dateISO, today)}${at(action.start)}.`;
    case "move":
      return `Moved. ${action.title} is now ${inSentence(sayDate(action.toISO, today))}${at(action.start)}.`;
    case "done":
      return `Done. ${action.title} counts for ${inSentence(sayDate(action.dateISO, today))}.`;
    case "skip":
      return `Skipped ${action.title} ${inSentence(sayDate(action.dateISO, today))}.`;
    case "log":
      return `Logged to ${action.title}.`;
    case "pause":
      return `Paused ${action.title}. Say “resume ${action.title}” when you want it back.`;
    case "resume":
      return `${action.title} is running again.`;
    case "delete":
      return `Deleted ${action.title}.`;
  }
}

// ── Reading out a day ────────────────────────────────────────────────────────

/** A day's tracked tasks, with `completed` true where they were done that day. */
export function tasksOn(schedule: Schedule, dateISO: string, now: Date = new Date()): Task[] {
  const today = localISODate(now);
  const plans = new Map(schedule.plans.map((p) => [p.id, p]));
  return sortTasksByTime(
    (schedule.activities[dayOfISO(dateISO)] ?? [])
      .filter((t) => isTrackedTask(t) && isTaskScheduledOn(t, dateISO, true, schedule.preferences?.startDate) && isTaskRunning(t, plans))
      .map((t) => ({ ...resolveOccurrence(t, dateISO), completed: isDoneOn(schedule, t, dateISO, today) })),
  );
}

export function sayDays(schedule: Schedule, dates: string[], now: Date = new Date()): string {
  const today = localISODate(now);
  if (dates.length === 1) {
    const tasks = tasksOn(schedule, dates[0], now);
    const name = sayDate(dates[0], today);
    if (!tasks.length) return `Nothing ${dates[0] < today ? "was" : "is"} planned ${inSentence(name) === name ? `on ${name}` : inSentence(name)}.`;
    // No count: the list under this line stays live, and would outgrow it.
    return `Here's ${inSentence(name)}.`;
  }
  return dates
    .map((d) => {
      const titles = [...new Set(tasksOn(schedule, d, now).map((t) => t.title))];
      const shown = titles.slice(0, 4).join(", ") + (titles.length > 4 ? ` and ${titles.length - 4} more` : "");
      return `${sayDate(d, today)}: ${shown || "nothing planned"}`;
    })
    .join("\n");
}
