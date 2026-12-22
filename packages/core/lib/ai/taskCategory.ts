/**
 * Which of the person's own categories a new task belongs in, from its title.
 *
 * Only when the words say so: a category whose name is in the title ("Deep
 * work block"), one about the same thing ("Gym" and Strength), or one their
 * other tasks with that word are in ("Spanish homework"). Two that fit, or a
 * chore about the thing ("call the gym"), means none: an empty category is
 * easier to fix than a wrong one.
 *
 * Pure and React-free.
 */

import type { Schedule } from "../scheduleTypes";
import { DAYS } from "../scheduleConstants";

/** A category is about a topic when its name matches the first; a task when its title matches the second. */
const TOPICS: readonly [category: RegExp, task: RegExp][] = [
  [/\b(run|runs|running|jogging|cardio)\b/, /\b(run|runs|running|jog|jogging)\b(?! (?:errands?|to|through|by|over|out|a|the)\b)/],
  [/\b(strength|gym|weights|lifting|workouts?|fitness)\b/, /\b(gym|workouts?|weights|lifting|strength(?! of\b)|leg day|push day|pull day|deadlifts?|squats?|push-?ups?|pull-?ups?)\b/],
  [/\b(read|reading|books?)\b/, /^(?:read|reading)\b|\b(?:reading|audiobook)\b/],
  [/\b(yoga|mindfulness|meditation|wellness|mind)\b/, /\b(yoga|meditat\w*|pranayam\w*|breathwork|breathing)\b/],
  [/\b(languages?|vocabulary)\b/, /\b(spanish|french|german|italian|portuguese|japanese|korean|mandarin|chinese|arabic|russian|hindi|english|tamil|telugu|kannada|marathi|bengali|sanskrit|duolingo)\b(?=$| (?:homework|lessons?|class|practice|grammar|vocab\w*|speaking|listening|reading|writing|words|verbs|conversation|flashcards|revision|study)\b)/],
  [/\b(deep work|coding|programming|code|development|side projects?)\b/, /\b(coding|programming|leetcode|debugging|deep work)\b(?! (?:party|dinner|lunch))/],
];

const CHORE = /^(?:call|email|text|message|buy|order|pay|return|renew|collect|pick up|drop off|send|book|clean|fix|wash)\b/;

/** Words that turn up in anyone's titles, so they don't say what a task is about. */
const COMMON = new Set("easy long short quick morning evening night daily weekly session practice lesson class time work plan with before after bed family dinner lunch team call meeting build conversation review homework test block from".split(" "));

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}' -]+/gu, " ").replace(/\s+/g, " ").trim();

export function categoryForTitle(schedule: Pick<Schedule, "categories" | "activities">, title: string): string | undefined {
  const t = plain(title);
  const categories = schedule.categories ?? [];
  if (!t || CHORE.test(t) || /\b(?:exam|test)\b/.test(t)) return undefined;
  const only = (ids: string[]) => {
    const unique = [...new Set(ids)].filter((id) => categories.some((c) => c.id === id));
    return unique.length === 1 ? unique[0] : undefined;
  };

  const named = categories.filter((c) => plain(c.title).length > 3 && ` ${t} `.includes(` ${plain(c.title)} `));
  if (named.length) return only(named.map((c) => c.id));

  const topics = TOPICS.filter(([, task]) => task.test(t));
  const about = categories.filter((c) => topics.some(([category]) => category.test(plain(c.title))));
  if (about.length) return only(about.map((c) => c.id));

  const words = t.split(" ").filter((w) => w.length >= 4 && !COMMON.has(w));
  const theirs = DAYS.flatMap((d) => schedule.activities[d] ?? []).filter((task) => task.categoryId && plain(task.title).split(" ").some((w) => words.includes(w)));
  return only(theirs.map((task) => task.categoryId!));
}
