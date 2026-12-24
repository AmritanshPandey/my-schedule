/**
 * One subtask as one line: reading "Squat 3x10 60kg" into a draft, and writing
 * a draft's figures back as "3 × 10 · 60 kg". What a line can hold depends on
 * the task's category (lib/taskFields.ts subtaskFieldsFor), so "60kg" is a
 * weight in Gym and part of the name in Study.
 *
 * Figures are read from the end of the line backwards, stopping at the first
 * word that isn't one. Whatever isn't read stays in the name: nothing typed is
 * ever dropped.
 */
import type { SubtaskFieldKey, TaskCategory } from "./scheduleTypes";
import type { SubtaskTargets } from "./scheduleEntry";
import { subtaskDraftToEntry, type SubtaskDraft } from "./subtaskDraft";
import { formatDeadline } from "./subtaskDeadline";
import { subtaskDetailLabel } from "./subtaskTargets";
import { SUBTASK_FIELDS, subtaskFieldsFor, type TaskFieldTemplate } from "./taskFields";
import { parseDurationMinutes } from "./timeUtils";

const DECIMAL = String.raw`\d+(?:[.,]\d+)?`;
const AMOUNT = String.raw`(?:(?:\d+\s+)?\d+\/\d+|(?:\d+\s*)?[½¼¾⅓⅔]|${DECIMAL})`;
const UNIT = "(?:kg|mg|g|ml|l|oz|lbs?|kilo(?:gram)?s?|grams?|millilit(?:er|re)s?|lit(?:er|re)s?|ounces?|pounds?|cups?|tbsp|tsp|tablespoons?|teaspoons?|packs?|cans?|bottles?|bags?|box(?:es)?|dozen|pinch|cloves?|slices?|pieces?|pcs)";
// "1,200", "1,20,000" and "1.200,50" are grouped; "4,50" is a decimal comma.
const POINT_GROUPED = String.raw`\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?`;
const MONEY = String.raw`(${POINT_GROUPED}|\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d+)?|${DECIMAL})`;
const SIGN = "[$€£₹¥]";
// "1min 30s" is one span, but "20min 90s rest" is a duration and then a rest.
const SECONDS = String.raw`(?:([1-3])\s*m(?:ins?)?\s*(?=[0-5]?\d\s*s))?(\d+)\s*(?:s|secs?|seconds?)`;
const SPAN = String.raw`${SECONDS}|(${DECIMAL})\s*(?:m|mins?|minutes?)`;

/** A figure at the end of the line, with a break before it. */
const atEnd = (body: string) => new RegExp(String.raw`(?:^|[\s,·@])(?:${body})$`, "i");

const COST = atEnd(String.raw`(?:${SIGN}|rs\.?)\s*${MONEY}|${MONEY}\s*(?:${SIGN}|rs)`);
const WEIGHT = atEnd(String.raw`(${DECIMAL})\s*(kgs?|lbs?)`);
const REST = atEnd(String.raw`rest\s+(?:${SPAN})|(?:${SPAN})\s+rest`);
const BARE_SECONDS = atEnd(SECONDS);
const SETS_REPS = atEnd(String.raw`([1-9]\d*)\s*(?:[x×*]|sets?\s*(?:of|x|×))\s*([1-9]\d*)(?:\s*reps?)?`);
const SETS_REPS_BY_WEIGHT = new RegExp(String.raw`(\d+\s*[x×*]\s*\d+)\s*[x×*]\s*(?=${DECIMAL}\s*(?:kgs?|lbs?)\b)`, "i");
const REPS = atEnd(String.raw`([1-9]\d*)\s*reps?`);
const SETS = atEnd(String.raw`([1-9]\d*)\s*sets?`);
// A bare "m" is metres ("400m") unless hours come first.
const TIME = atEnd(String.raw`(${DECIMAL}\s*(?:hours?|hrs?|h)(?:\s*\d{1,2}\s*(?:minutes?|mins?|m)?)?|\d+\s*(?:minutes?|mins?))`);
const QUANTITY = atEnd(String.raw`(${AMOUNT}\s*${UNIT})|[x×]?\s*(${AMOUNT})`);
const LEADING_QUANTITY = new RegExp(String.raw`^(${AMOUNT}\s*${UNIT})\s+(?:of\s+)?(?=\S)`, "i");

const decimal = (s: string) => Number(s.replace(",", "."));
const money = (s: string) => {
  if (new RegExp(`^${POINT_GROUPED}$`).test(s)) return decimal(s.replace(/\./g, ""));
  return /,\d{3}(?:\.|$)/.test(s) ? Number(s.replace(/,/g, "")) : decimal(s);
};
/** Seconds in a SPAN match, whose three groups start at `i`. */
function spanSeconds(m: RegExpMatchArray, i: number): number {
  if (m[i + 1] != null) return Number(m[i] ?? 0) * 60 + Number(m[i + 1]);
  return m[i + 2] != null ? Math.round(decimal(m[i + 2]) * 60) : 0;
}

/** Read a typed line for a category that shows `fields`. */
export function parseSubtaskLine(line: string, fields: readonly SubtaskFieldKey[]): Omit<SubtaskDraft, "id"> {
  const whole = line.trim();
  const shows = (key: SubtaskFieldKey) => fields.includes(key);
  const targets: SubtaskTargets = {};
  const out: Pick<SubtaskDraft, "cost" | "quantity" | "restSeconds" | "timeMinutes"> = {};
  // "3 x 10 x 60kg": the second x joins the weight on, it isn't another count.
  let rest = shows("setsReps") && shows("weight") ? whole.replace(SETS_REPS_BY_WEIGHT, "$1 ") : whole;
  let bareSeconds = false;

  /** Cut a figure off the end when it matches and `apply` accepts it. */
  const take = (re: RegExp, apply: (m: RegExpMatchArray) => boolean): boolean => {
    const m = rest.match(re);
    if (!m) return false;
    // "3 x 1 min", "2,5min": the number belongs to something longer, so leave it all.
    const before = rest.slice(0, (m.index ?? 0) + m[0].search(/[\d½¼¾⅓⅔]/));
    if (/\d\s*[x×*]\s*$|\d[.,]$/i.test(before) || !apply(m)) return false;
    rest = rest.slice(0, m.index).replace(/[\s,·@–—-]+$/, "");
    // "at 60kg", "for 20min". Not before a bare number: "Bake at 350" needs its "at".
    if (re !== QUANTITY) rest = rest.replace(/\s+(?:at|for|with)$/i, "");
    return true;
  };
  const takeOne = (): boolean =>
    (shows("cost") && out.cost == null && take(COST, (m) => { out.cost = money(m[1] ?? m[2]); return true; })) ||
    (shows("weight") && targets.weight == null && take(WEIGHT, (m) => {
      targets.weight = decimal(m[1]);
      targets.weightUnit = m[2].toLowerCase().startsWith("lb") ? "lb" : "kg";
      return true;
    })) ||
    (shows("rest") && out.restSeconds == null && take(REST, (m) => {
      const seconds = spanSeconds(m, 1) || spanSeconds(m, 4);
      if (seconds > 0) out.restSeconds = seconds;
      return seconds > 0;
    })) ||
    (shows("rest") && out.restSeconds == null && take(BARE_SECONDS, (m) => {
      const seconds = spanSeconds(m, 1);
      if (seconds <= 0) return false;
      out.restSeconds = seconds;
      bareSeconds = true;
      return true;
    })) ||
    (shows("setsReps") && targets.sets == null && targets.reps == null && take(SETS_REPS, (m) => {
      targets.sets = Number(m[1]);
      targets.reps = Number(m[2]);
      return true;
    })) ||
    (shows("setsReps") && targets.reps == null && take(REPS, (m) => { targets.reps = Number(m[1]); return true; })) ||
    (shows("setsReps") && targets.sets == null && take(SETS, (m) => { targets.sets = Number(m[1]); return true; })) ||
    (shows("time") && out.timeMinutes == null && take(TIME, (m) => {
      const minutes = parseDurationMinutes(m[1].replace(",", "."));
      if (minutes == null || minutes <= 0) return false;
      out.timeMinutes = minutes;
      return true;
    })) ||
    (shows("quantity") && out.quantity == null && take(QUANTITY, (m) => { out.quantity = m[1] ?? m[2]; return true; }));

  while (rest && takeOne());
  if (shows("quantity") && out.quantity == null) {
    const m = rest.match(LEADING_QUANTITY);
    if (m) {
      out.quantity = m[1];
      rest = rest.slice(m[0].length);
    }
  }

  // The weight wasn't at the end after all, so its "x" belongs to the name.
  if (targets.weight == null && shows("weight") && SETS_REPS_BY_WEIGHT.test(whole)) {
    return parseSubtaskLine(line, fields.filter((key) => key !== "weight"));
  }

  // "Plank 45s" is how long to hold it, not a rest; the app has no seconds to
  // put it in, so the line stays as typed. So does one that is only figures.
  if (!rest || (bareSeconds && targets.reps == null)) return { title: whole, info: "", duration: "" };
  return { title: rest, info: "", duration: "", ...out, ...(Object.keys(targets).length > 0 ? { targets } : {}) };
}

/** Every value a subtask holds, on one line; "" when it is only a name. */
export function subtaskSummary(draft: SubtaskDraft): string {
  const entry = subtaskDraftToEntry(draft);
  const parts = [subtaskDetailLabel(entry)];
  if (entry.restSeconds) parts.push(`${entry.restSeconds}s rest`);
  if (entry.progression) parts.push(`+${entry.progression.percent}% ${entry.progression.cadence}`);
  if (entry.deadline) parts.push(`Due ${formatDeadline(entry.deadline, entry.deadlineScope ?? "day")}`);
  return parts.filter(Boolean).join(" · ");
}

/** An example line for the add box, one its own category can read. */
export function subtaskLineHint(fields: readonly SubtaskFieldKey[]): string {
  const shows = (key: SubtaskFieldKey) => fields.includes(key);
  if (shows("setsReps")) return shows("weight") ? "Squat 3x10 60kg" : "Squat 3x10";
  if (shows("quantity")) return shows("cost") ? "Milk 2 $4" : "Flour 2 cups";
  if (shows("cost")) return "Milk $4";
  return shows("time") ? "Warm up 10min" : "Name";
}

/** What a task's subtasks are called: "Steps" / "step" / "steps", or a category's own word ("Exercises"). */
export function subtaskWords(template: TaskFieldTemplate | null): { heading: string; one: string; many: string } {
  const one = template?.itemLabel ?? "step";
  return { heading: template?.listLabel ?? "Steps", one, many: `${one}s` };
}

/** A category's subtask fields with one more shown, in menu order. */
export function withSubtaskField(category: TaskCategory, key: SubtaskFieldKey): SubtaskFieldKey[] {
  const keys = new Set<SubtaskFieldKey>([...subtaskFieldsFor(category), key]);
  if (key === "progression") keys.add("setsReps");
  return SUBTASK_FIELDS.map((f) => f.key).filter((k) => keys.has(k));
}

/** Store a category's subtask fields; undefined puts it back on its defaults. */
export function setCategorySubtaskFields(categories: readonly TaskCategory[], id: string, fields: SubtaskFieldKey[] | undefined): TaskCategory[] {
  return categories.map((c) => {
    if (c.id !== id) return c;
    const { subtaskFields: _previous, ...rest } = c;
    return fields ? { ...rest, subtaskFields: fields } : rest;
  });
}
