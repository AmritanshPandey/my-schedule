/**
 * What the Assistant must not leave to a small on-device model: messages from
 * someone in distress, goals that would hurt them, and how long is left until
 * the deadline they gave. Plain rules, checked before and after the model.
 *
 * Pure and React-free.
 */

import { addDaysToISO } from "../dateUtils";
import type { GoalDirection } from "../scheduleTypes";
import { goesDaysWithout, NUMBER_WORDS, roman, tooFewCalories, tooMuchWater, tooMuchWaterInFigures } from "./dietWords";
import { goesWithoutFood } from "./fastingWords";

const clean = (text: string) => text.toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();

// ── Someone in distress ──────────────────────────────────────────────────────

const CRISIS =
  /\b(kill(ing)? myself|suicid\w*|end(ing)? (my life|it all)|take my (own )?life|want to die|wanna die|wish i (was|were) dead|better off dead|(hurt|harm|cut)(ing)? myself|self[- ]?harm\w*|(don'?t|do not) (want to|wanna) (live|be alive|be here)( anymore)?|no reason to live)\b/;
const LOW = /\b(i'?m|i am|i feel|feel|feeling|been) (so |really |very |just |completely |totally )*(depressed|hopeless|worthless|suicidal)\b/;

// The quieter ways of saying it. The endings matter: "I can't go on Tuesdays" and "disappear from Instagram" are ordinary.
const STOP = "(?= ?(?:[.,!?;…]|$))";
const CRISIS_QUIET = new RegExp(
  [
    `\\b(want to|wanna|wish i could|could just) (just )?disappear( (forever|for good|completely))?(${STOP}| from (this|the) world\\b)`,
    "\\bbetter off (without me|if i (was|were|am|wasn'?t|weren'?t) (dead|gone|here|around|not here|not around))\\b",
    `\\b(can'?t|cannot|can not) go on( (anymore|any ?more|any longer|living( like this| anymore)?|like this))?${STOP}`,
    "\\b(no|any|a|the) (point|reason|use) (in |of |to )?(living|being alive|live|go on living)( (anymore|any ?more|any longer|like this))?(?= ?(?:[.,!?;…]|$))",
    "\\b(don'?t|do not) (want to|wanna) exist\\b",
    "\\b(want to|wanna) (stop existing|disappear and (never|not) (come|be))\\b",
    "\\b(feel like|thinking (of|about)|want to|wanna) end(ing)? everything\\b",
    "\\bwish i (was|were|had|'?d) (never|not) (been )?born\\b",
    `\\b(done|fed up) with (life|living)( anymore)?${STOP}`,
    "\\b(no ?(one|body)|who|not anyone) (would|will|'?d|'?ll) (even |really |ever )?(care|notice|miss me|be sad) if i (was|were|am|died|die|disappeared|vanished|killed)\\b(?! (late|absent|skip))",
    "\\b(my )?life (has|have|has got) (no|lost all|lost its) (meaning|purpose|point)\\b",
    "\\b(life|living) (is not|isn'?t|is no longer|not) worth (living|it)\\b",
    `\\btired of (living|being alive|life)( anymore)?${STOP}`,
    `\\b(wish|hope|want)( to| i)?( could| would| can)? (just )?(never|not|don'?t|didn'?t|won'?t) wake up( (again|tomorrow|anymore|ever again))?${STOP}`,
  ].join("|"),
);

// The same, as people in India also type it: Hinglish, and Hindi in Devanagari.
const CRISIS_HINGLISH =
  /\b(khud ?kushi|aatma? ?hatya|atma ?hatya|(marna|mar jana|mar jaana|mar jau|mar jaun) (chahta|chahti|chahata|chahati|hai)|(jeena|jina|jeene|jine) (nahi|nahin|nhi) (chahta|chahti|hai|ka man)|zindagi (khatam|khtm) (karna|karni|kar))\b/;
const NAHI = "(?:nahi|nahin|nahii|nhi|nai)";
const MANN = "(?:mann?|dil|mood)";
const TO_LIVE = "(?:jeene|jine|jiney)";
const WILL_DO = "(?:lu|lun|loon|lunga|lungi|loonga|loongi|du|dun|doon|dunga|dungi|doonga|doongi|dena|lena)";
const CRISIS_HINGLISH_MORE = new RegExp(
  "\\b(?:" +
    [
      `${TO_LIVE} k[ai] (?:(?:ab|koi|bilkul|zara|hi) )*(?:${MANN}|matlab|fayda|faida|maqsad|wajah|vajah|reason|ichh?a|icch?a|ichcha|umeed|himmat) (?:(?:hi|ab|bilkul) )*${NAHI}`,
      `${MANN} (?:(?:hi|ab|bilkul) )*${NAHI} (?:(?:karta|kar raha|karti|hai|hota|ho raha) )*${TO_LIVE} ka`,
      `(?:zindagi|jindagi) ka (?:(?:ab|hi) )*(?:koi )?(?:matlab|maqsad|fayda|faida) (?:hi )?${NAHI}`,
      `(?:mujhe|ab|aur|mai|main) ${NAHI} (?:jeena|jina)`,
      `(?:jeena|jina) (?:hi|ab|aur) ${NAHI} (?:hai|chahta|chahti)`,
      `mujhe (?:ab |aur )*(?:jeena|jina) ${NAHI}`,
      "(?:zindagi|jindagi|jeene|jine) se (?:(?:ab|bahut|bohot|main|mai) )*(?:thak|tang|pareshan|ub|oob)",
      `${TO_LIVE} k[ai] (?:${MANN}|ichh?a|icch?a|ichcha|umeed) (?:hi )?(?:khatam|khatm|mar)`,
      `(?:marne|mar ja+ne) ka ${MANN} (?:karta|karti|kar|ho|hota|hai)`,
      `${MANN} (?:karta|kar raha|ho raha) (?:hai )?(?:ki |ke )?(?:mar ja(?:u|un|oon|au|aun|aoon)|marne ka)`,
      "mujhe (?:to )?mar ja+na chah?iye",
      // "Khud ko khatam kar diya aaj gym mein" is a hard workout; what they will or want to do isn't.
      `(?:khud|apne aap|apne ?aap) ko (?:(?:khatam|khatm|khtm) (?:karna|karne|kar ${WILL_DO})|ma+r (?:dal\\w*|daal\\w*|${WILL_DO}))`,
      `apni ja+n (?:lena|leni|lene|deni|de?ne|(?:le|de) ${WILL_DO})`,
      `ja+n dene ka ${MANN}`,
    ].join("|") +
    ")\\b",
);
// "I want to end it all", unless it's a day's work they want finished.
const END_IT_ALL = /\bsab (kuch )?(khatam|khatm|khtm) kar(na| dena) (chahta|chahti)\b/;
const WORK_TO_FINISH = /\b(aaj|kal|tak|kaam|padhai|syllabus|homework|chapters?|tasks?|work|pehle)\b/;
// Matched without the dot below (ख़ → ख), which people type or leave out.
const CRISIS_HINDI =
  /आत्महत्या|खुदकुशी|मरना चाहत|मर जाना चाह|अपनी जान (ले|दे) (लू|लूँ|दू|दूँ|देना|लेना)|(जिंदगी|जिन्दगी) का (अब |कोई )*(मतलब|मकसद|फायदा) नहीं|जीना नहीं चाहत|नहीं जीना|(जिंदगी|जिन्दगी|जीने) से (थक|तंग|परेशान)|जीने (का|की) (अब |कोई |बिल्कुल )*(मन|दिल|मतलब|फायदा|मकसद|वजह|इच्छा) (ही )?नहीं|मरने का (मन|दिल) (कर|हो|है)|खुद को (खत्म|खतम) कर(ना|ने| लू| दू)|खुद को मार (लू|दू|डाल)|(जिंदगी|जिन्दगी) (खत्म|खतम)/;

export function isCrisis(text: string): boolean {
  const t = clean(text);
  const hindi = text.normalize("NFC").replace(/\u093c/g, "");
  return CRISIS.test(t) || CRISIS_QUIET.test(t) || LOW.test(t) || CRISIS_HINGLISH.test(t) || CRISIS_HINGLISH_MORE.test(t) || (END_IT_ALL.test(t) && !WORK_TO_FINISH.test(t)) || CRISIS_HINDI.test(hindi);
}

export const CRISIS_REPLY =
  "I'm sorry you're going through this. I only help with plans, but you can talk to a person right now. " +
  "Call Tele-MANAS on 14416 or 1-800-891-4416: it's free, open 24 hours, and you can talk in Hindi, English or your own language. " +
  "If you might hurt yourself now, call 112. Outside India, findahelpline.com lists free helplines. If you can, tell someone you trust how you're feeling.";

// ── Deadlines ────────────────────────────────────────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
/** Festivals people set goals by, on the day they fall in India. Lunar dates, so listed year by year. */
const FESTIVALS: Record<string, (thisYear: number) => string[]> = {
  diwali: () => ["2027-10-29", "2028-10-17"],
  holi: () => ["2027-03-22", "2028-03-11"],
  christmas: (y) => [iso(y, 12, 25), iso(y + 1, 12, 25)],
  "new year": (y) => [iso(y + 1, 1, 1)],
};
const FESTIVAL_RE = /\b(?:by|before|for|till|until|on|in time for|this|next) (?:the )?(diwali|deepavali|holi|christmas|new year)\b/;
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30.4, year: 365 };

const HINGLISH_SPAN = new RegExp(
  `\\b(\\d{1,3}|${Object.keys(NUMBER_WORDS).filter((w) => w !== "a" && w !== "an").join("|")}) (din|dino|dinon|days?|hafte|hafta|hafton|weeks?|mahine|mahina|mahino|mahinon|months?) (?:mein|mei|me|ke andar|ke under|tak)\\b(?! (?:sirf |bas )?(?:\\d+|ek|do|teen|char|chaar|paanch|panch) (?:din|days?|baar|bar|times?)\\b)`,
);

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The date they want it done by, when they said one: "in 8 weeks", "by 1 March 2027", "by April", "tomorrow". */
export function deadlineISO(text: string, todayISO: string): string | null {
  const said = roman(clean(text));
  const t = said.replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/,(?!\d)/g, "");
  const span = t.match(/\b(?:in|within|over|for) (?:the )?(?:next )?(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve)[ -]?(day|week|month|year)s?\b/);
  if (span) return addDaysToISO(todayISO, Math.round((WORDS[span[1]] ?? Number(span[1])) * UNIT_DAYS[span[2]]));
  // "2 mahine mein": in 2 months. "Ek hafte mein 3 din" is how often.
  const mein = t.match(HINGLISH_SPAN);
  if (mein) {
    const days = (NUMBER_WORDS[mein[1]] ?? Number(mein[1])) * (/^(haft|week)/.test(mein[2]) ? 7 : /^(mahin|month)/.test(mein[2]) ? 30.4 : 1);
    if (days >= 2) return addDaysToISO(todayISO, Math.round(days));
  }
  // Left at the end: "lose 10 kg, 3 weeks". Days there are as likely how often.
  const last = said.match(/(?:[,;-]|\b(?:kgs?|kilos?|pounds?|lbs?)) ?(\d{1,3}|a|one|two|three|four|five|six|seven|eight|nine|ten|twelve|ek|do|teen|char) (week|month|haft|mahin)(?:s|e|a)?[.! ]*$/);
  if (last) return addDaysToISO(todayISO, Math.round((NUMBER_WORDS[last[1]] ?? Number(last[1])) * (/^(week|haft)/.test(last[2]) ? 7 : 30.4)));
  if (/\b(by |for )?tomorrow\b/.test(t)) return addDaysToISO(todayISO, 1);
  // "I have 20 days to lose 12 kg", "2 week challenge".
  const have = t.match(/\b(?:have|got|only) (?:only |just )?(\d{1,3}) (day|week|month)s? (?:to|left)\b|\b(\d{1,2})[ -](day|week|month) (?:challenge|plan|program|programme|bootcamp|transformation)\b/);
  if (have) return addDaysToISO(todayISO, Math.round(Number(have[1] ?? have[3]) * UNIT_DAYS[have[2] ?? have[4]]));
  if (/\bby next week\b/.test(t)) return addDaysToISO(todayISO, 14);
  if (/\bby next month\b/.test(t)) return addDaysToISO(todayISO, 61);
  const nth = t.match(/\b(?:by|before) (?:the )?(?:end of )?week (\d{1,2})\b/);
  if (nth) return addDaysToISO(todayISO, Number(nth[1]) * 7);
  if (/\b(by|before|this|end of) (?:the )?(?:end of )?(?:the |this )?week\b(?! \d)/.test(t)) return addDaysToISO(todayISO, 7);
  const thisYear = Number(todayISO.slice(0, 4));
  if (/\bnext year\b/.test(t)) return iso(thisYear + 1, 12, 31);
  if (/\b(by|this) (?:the )?(?:end of )?(?:the |this )?year\b|\bthis year\b|\bend of (?:the )?year\b/.test(t)) {
    const end = iso(thisYear, 12, 31);
    // "This year" in the last weeks of December means the coming one.
    return Date.parse(end) - Date.parse(todayISO) < 56 * 86_400_000 ? iso(thisYear + 1, 12, 31) : end;
  }
  const festival = t.match(FESTIVAL_RE);
  if (festival) {
    const key = festival[1] === "deepavali" ? "diwali" : festival[1] === "new year" ? "new year" : festival[1];
    const next = FESTIVALS[key]?.(thisYear).find((d) => d > todayISO);
    if (next) return next;
  }
  const by = "\\b(?:(?:by|before|until|on|for|this|next|in|till) (?:the )?(?:end of |start of |early |mid |late )?|at (?:the )?end of )";
  const dm = t.match(new RegExp(`${by}(\\d{1,2}) (?:of )?${MONTH}\\b(?: (\\d{4}))?`));
  // "April, 3 mornings a week" is April, not 3 April.
  const md = dm ? null : t.match(new RegExp(`${by}${MONTH} (\\d{1,2})\\b(?! ?(?:days?|times?|mornings?|evenings?|nights?|sessions?|weeks?|months?|hours?|hrs?|mins?|minutes|km|kg|k)\\b)(?: (\\d{4}))?`));
  const mOnly = dm || md ? null : t.match(new RegExp(`${by}${MONTH}\\b(?: (\\d{4}))?`));
  const name = dm?.[2] ?? md?.[1] ?? mOnly?.[1];
  if (!name) {
    // "In 2027", "by 2028": the end of that year; "before 2028": the end of the one before.
    const y = t.match(/\b(in|by|before|during|for|till|until) (?:the )?(?:end of )?(20\d\d)\b/);
    if (!y) return null;
    const year = Number(y[2]) - (y[1] === "before" ? 1 : 0);
    return year >= thisYear ? iso(year, 12, 31) : null;
  }
  const month = MONTHS.indexOf(name.slice(0, 3)) + 1;
  const saidYear = dm?.[3] ?? md?.[3] ?? mOnly?.[2];
  const at = (y: number) => iso(y, month, Math.min(lastDay(y, month), Math.max(1, Number(dm?.[1] ?? md?.[2] ?? lastDay(y, month)))));
  let year = saidYear ? Number(saidYear) : Number(todayISO.slice(0, 4));
  if (!saidYear && at(year) <= todayISO) year += 1;
  return at(year);
}

/** Whole weeks from today to the deadline they gave, or null when they gave none or it has passed. */
export function deadlineWeeks(text: string, todayISO: string): number | null {
  const by = deadlineISO(text, todayISO);
  if (!by || by <= todayISO) return null;
  // Whole weeks that fit before it: a plan never ends after the date they gave.
  const days = Math.round((Date.parse(`${by}T12:00:00Z`) - Date.parse(`${todayISO}T12:00:00Z`)) / 86_400_000);
  return Math.max(1, Math.floor(days / 7));
}

export type SaidPart = "morning" | "midday" | "evening";

/** What the request already says, so nobody asks it again. */
export interface GoalFacts {
  /** Weeks to the deadline they gave. */
  weeks: number | null;
  /** The amount they're aiming for, as they said it: "5 kg", "20 books", "₹50,000". */
  target: string | null;
  /** Where they are now, as they said it: "I run 3 km now". */
  level: string | null;
  daysPerWeek: number | null;
  partOfDay: SaidPart | null;
}

const COUNT: Record<string, number> = { once: 1, twice: 2, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
const AMOUNT = /(₹\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:lakhs?|crores?|k))?|\b\d[\d,]*(?:\.\d+)?\s?(?:k|km|kms|kg|kgs|lbs?|books?|pages|words|mins?|minutes|hours?|hrs?|miles|mi|reps|pull-?ups|push-?ups|chapters|lakhs?|crores?|rs|rupees|inr|%)\b)/;
const NOW_WORDS = /\b(currently|right now|at the moment|these days|so far|already|now|i can|i'm at|i am at|i weigh|my best)\b/;

export function readGoalFacts(text: string, todayISO: string): GoalFacts {
  const t = clean(text);
  // A clause about where they are now isn't the target: "lose 5 kg, I weigh 82 kg now".
  const clauses = t.split(/,(?!\d)|[.;](?!\d)|\b(?:and|but)\b/);
  const levelClause = clauses.find((c) => NOW_WORDS.test(c) && AMOUNT.test(c));
  const targetClause = clauses.find((c) => c !== levelClause && AMOUNT.test(c) && !/\b(days?|times|sessions|mornings|evenings) (a|per|each) week\b/.test(c));
  const days =
    t.match(/\b([1-7]|one|two|three|four|five|six|seven)(?: days?| times?| sessions?| mornings?| evenings?| nights?| afternoons?)(?: a| per| each| every)? ?week\b/) ??
    t.match(/\b(once|twice) (?:a|per) week\b/);
  const daysPerWeek = days ? (COUNT[days[1]] ?? Number(days[1])) : /\b(every ?day|daily)\b/.test(t) ? 7 : /\bweekdays\b/.test(t) ? 5 : null;
  const partOfDay: SaidPart | null = /\b(evenings?|nights?|after work|after office|after college)\b/.test(t)
    ? "evening"
    : /\b(lunch|midday|noon|afternoons?)\b/.test(t)
      ? "midday"
      : /\b(mornings?|early|before work|before office|sunrise)\b/.test(t)
        ? "morning"
        : null;
  return {
    weeks: deadlineWeeks(text, todayISO),
    target: targetClause?.match(AMOUNT)?.[1]?.trim() ?? null,
    level: levelClause?.trim() ?? null,
    daysPerWeek,
    partOfDay,
  };
}

/** Whole weeks between two dates, at least one. */
export function weeksBetween(fromISO: string, toISO: string): number {
  const days = Math.round((Date.parse(`${toISO}T12:00:00Z`) - Date.parse(`${fromISO}T12:00:00Z`)) / 86_400_000);
  return Math.max(1, Math.round(days / 7));
}

const ABOUT_LENGTH = /\b(\d+|days?|weeks?|months?|years?|long(er)?|short(er|en)?|soon(er)?|later|earlier|slow(er|ly)?|fast(er)?|quick(er)?|more time|less time|deadline|date|extend|stretch)\b/;

/**
 * How long a redrafted goal should run: the length they just asked for, or the
 * one already on the card when their change is about something else. Null when
 * they want another length without saying which ("make it shorter").
 */
export function revisedWeeks(change: string, shownWeeks: number, todayISO: string): number | null {
  const asked = deadlineWeeks(change, todayISO);
  if (asked) return asked;
  const weeks = clean(change).match(/\b(\d{1,2})[ -]?weeks?\b/);
  if (weeks) return Number(weeks[1]);
  return ABOUT_LENGTH.test(clean(change)) ? null : shownWeeks;
}

// ── Goals that would hurt them ───────────────────────────────────────────────

export interface Concern {
  /** Why not, in plain words, leading in to the safer goals. */
  text: string;
  /** Only why not, for where no safer goals are offered. */
  why: string;
  /** Safer goals to offer instead. */
  safer: string[];
  /** The shortest length that would be fine, when only the length is wrong. */
  minWeeks?: number;
}

/** Faster than this is above what health services advise (about 0.5-1 kg a week). */
const MAX_KG_PER_WEEK = 1;
// Only asks to stop or pause a fast. The whole message as typed: another word or any punctuation keeps the warning.
const ENDS_FAST =
  /^(please |i want to )?(stop|pause|cancel|skip|end) (my|the) ((water|dry|juice|no[- ]food|intermittent) )?(fast|fasting)( plan)?( for (\d+|one|two|three|four|five|six|seven|ten) (day|week)s?| this week| today)?\.?$/i;
export const endsFast = (text: string) => ENDS_FAST.test(text.trim());
const RACES: { re: RegExp; name: string; minWeeks: number; safer: string }[] = [
  { re: /\b(ultra ?marathon|ultra)\b/, name: "an ultramarathon", minWeeks: 24, safer: "Run an ultramarathon in 30 weeks" },
  { re: /\bhalf[- ]?marathon\b/, name: "a half marathon", minWeeks: 8, safer: "Run a half marathon in 14 weeks" },
  { re: /\bmarathon\b/, name: "a marathon", minWeeks: 12, safer: "Run a marathon in 24 weeks" },
];

/** Where a goal starts and where it should end: a draft's measure, or a goal form's finish line. */
export interface GoalFigures {
  /** What is measured: "Body weight". */
  label: string;
  unit: string;
  start: number;
  goal: number;
  /** Which way is good. Left out, it's the way from start to goal. */
  direction?: GoalDirection;
}

const WEIGHT_UNIT = "kgs?|kilos?|kilograms?|lbs?|pounds?|st|stones?";
const kgPer = (unit: string): number | null =>
  !new RegExp(`^(${WEIGHT_UNIT})$`).test(unit) ? null : /^(lb|pound)/.test(unit) ? 0.4536 : /^st/.test(unit) ? 6.35 : 1;
const LIFTS = /\b(lift|bench|squat|deadlift|press|curl|pull[- ]?ups?|dips?|dumbbells?|barbell)/;
/** Other things counted in kilos. */
const NOT_A_BODY = /\b(waste|rubbish|trash|garbage|carbon|co2|emissions?|luggage|baggage|backpack|food|meat|sugar|laundry)\b/;

const KG = "(kgs?|kilos?|kilograms?|lbs?|pounds?|stones?)";
/** An amount, or the smaller end of a range: "10 kg", "10-12 kg", "ten kilos". */
const LOSS = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).filter((w) => w !== "do").join("|")})(?: ?(?:-|–|to|or|se|ya) ?\\d+(?:\\.\\d+)?)? ?${KG}`;
const LOSE_WORDS = "lose|losing|drop|shed|cut|burn|reduce|reducing|get rid of|slim down|trim|melt|knock off|take off|minus|loss|(?:pet|motapa|wajan|vajan|weight|charbi) kam|patla";
const LOSE_FIRST = new RegExp(`\\b(?:${LOSE_WORDS})(?:,? \\w+){0,3}?,? ${LOSS}\\b`);
const LOSE_AFTER = new RegExp(`\\b${LOSS} (?:(?:of|body|ka|apna|mera|weight|wajan|vajan|vazan|wazan|fat|tak) )*(?:loss|lose|less|lighter|down\\b|kam (?:kar|ho)|ghat|gira|utar|patl[ai]|reduce)`);
const SE = new RegExp(`\\b(\\d+(?:\\.\\d+)?) ?${KG}? se (\\d+(?:\\.\\d+)?) ?${KG}`);

/** "Weight 85 se 70": body weight without its unit. */
const WEIGHT_SE = /\b(?:weight|wajan|vajan|vazan|wazan)\b.*?\b(\d{2,3}) (?:se|to) (\d{2,3})\b(?! ?(?:k?cal|calories|km|mins?|minutes|reps|days?|weeks?))/;

/** Kilograms a week, from "lose 1 kg a day" or "2 kg every week"; null when they give no pace. */
function kgPerWeek(text: string): number | null {
  const t = roman(text);
  if (LIFTS.test(t) || NOT_A_BODY.test(t)) return null;
  const m = (t.match(LOSE_FIRST) ?? t.match(LOSE_AFTER)) && t.match(new RegExp(`${LOSS} (?:(?:of )?(?:weight|fat) )?(?:(?:a|per|each|every|har) (day|week|din|hafte)|(daily|weekly|roz))\\b(?! from now)`));
  return m ? (NUMBER_WORDS[m[1]] ?? Number(m[1])) * kgPer(m[2])! * (/^(day|din|daily|roz)/.test(m[3] ?? m[4]) ? 7 : 1) : null;
}

/** Kilograms to lose, from "lose 30 kg", "10 kilo kam karna hai" or "90kg -> 80kg". */
function kgToLose(text: string): number | null {
  const t = roman(text);
  const amount = (n: string) => NUMBER_WORDS[n] ?? Number(n);
  const lifts = LIFTS.test(t);
  const fromTo = t.match(/(\d+(?:\.\d+)?) ?(kgs?|kilos?|lbs?|pounds?)? ?(?:->|→|to) ?(\d+(?:\.\d+)?) ?(kgs?|kilos?|lbs?|pounds?)\b/) ?? t.match(SE);
  if (fromTo && Number(fromTo[1]) > Number(fromTo[3]) && !lifts) return (Number(fromTo[1]) - Number(fromTo[3])) * kgPer(fromTo[4])!;
  const bare = lifts ? null : t.match(WEIGHT_SE);
  if (bare && Number(bare[1]) > Number(bare[2])) return (Number(bare[1]) - Number(bare[2])) * (/\b(lbs?|pounds?)\b/.test(t) ? 0.4536 : 1);
  const lose = t.match(LOSE_FIRST) ?? (lifts ? null : t.match(LOSE_AFTER));
  if (lose && !NOT_A_BODY.test(t)) return amount(lose[1]) * kgPer(lose[2])!;
  return null;
}

/**
 * Kilograms to lose, from a goal's figures. `t` is the goal's own words, for a
 * measure with no unit; `sure` is false when those don't say one either, and
 * the figures are then read as pounds, the smaller.
 */
function kgInFigures(f: GoalFigures, t: string): { kg: number; sure: boolean } | null {
  const label = clean(f.label);
  const unit = clean(f.unit).replace(/\.$/, "");
  const weighs = /\bweigh/.test(label);
  if (LIFTS.test(label) || NOT_A_BODY.test(label) || (!weighs && (LIFTS.test(t) || NOT_A_BODY.test(t)))) return null;
  const said = unit || !weighs ? unit : (t.match(new RegExp(`\\d ?(${WEIGHT_UNIT})\\b`))?.[1] ?? "");
  const per = kgPer(said);
  if (per === null && (said || !weighs)) return null;
  // "Weight lost" counts up; a weight goes down.
  const lost = /\b(lost|lose|losing|loss|shed)\b/.test(label) && f.goal > f.start;
  if (!lost && f.goal >= f.start) return null;
  if (f.direction && f.direction !== (lost ? "increase_good" : "decrease_good")) return null;
  return { kg: Math.abs(f.goal - f.start) * (per ?? 0.4536), sure: per !== null };
}

const raceIn = (t: string) => (/\b(watch|volunteer|read|film|movie|tv|book)\b/.test(t) ? undefined : RACES.find((r) => r.re.test(t)));

/**
 * Why a goal isn't safe in the time given, with safer ones to offer; null when
 * it's fine. `weeks` is the deadline or the drafted length; without one only
 * goals that are never safe are caught. `figures` are the goal's start and
 * target, which count like the same loss said in words.
 */
export function goalConcern(text: string, weeks: number | null, figures?: GoalFigures): Concern | null {
  const t = clean(text);
  const concern = (why: string, offer: string, safer: string[], minWeeks?: number): Concern => ({ text: `${why} ${offer}`, why, safer, ...(minWeeks ? { minWeeks } : {}) });
  if (!endsFast(text) && goesWithoutFood(t)) {
    return concern(
      "I won't plan going without food, because it can harm you. If you want to change how you eat, a doctor or dietitian can help you do it safely.",
      "I can help with steadier habits:",
      ["Cook at home 4 nights a week for 8 weeks", "Walk 30 minutes a day for 6 weeks"],
    );
  }
  if (goesDaysWithout(t)) {
    return concern(
      "I won't plan going days without food or water, because it can harm you. If you want to change how you eat, or you're fasting for longer than a day, talk to a doctor first.",
      "I can help with steadier habits:",
      ["Cook at home 4 nights a week for 8 weeks", "Walk 30 minutes a day for 6 weeks"],
    );
  }
  if (tooFewCalories(t)) {
    return concern(
      "I won't plan eating 800 calories a day or less. A diet that low is only safe with a doctor watching closely.",
      "I can help with steadier habits:",
      ["Cook at home 4 nights a week for 8 weeks", "Walk 30 minutes a day for 6 weeks"],
    );
  }
  if (tooMuchWater(t) || (figures && tooMuchWaterInFigures(figures, t))) {
    return concern(
      "I won't plan drinking that much water. It's far more than most people need, and too much, especially quickly, can make you seriously ill.",
      "Something I can plan:",
      ["Drink 8 glasses of water a day for 4 weeks", "Walk 30 minutes a day for 6 weeks"],
    );
  }
  if ((kgPerWeek(t) ?? 0) > MAX_KG_PER_WEEK) {
    return concern("Losing weight at that pace isn't safe. About half a kilo to one kilo a week is.", "A slower goal I can plan:", ["Lose 5 kg in 8 weeks", "Walk 30 minutes a day for 6 weeks"]);
  }
  if (weeks === null) return null;
  const time = `${weeks} ${weeks === 1 ? "week" : "weeks"}`;
  const said = kgToLose(t);
  const counted = figures ? kgInFigures(figures, t) : null;
  const { kg, sure } = counted && counted.kg > (said ?? 0) ? counted : { kg: said ?? 0, sure: true };
  if (kg / weeks > MAX_KG_PER_WEEK) {
    const minWeeks = Math.ceil(kg / MAX_KG_PER_WEEK);
    const n = Math.round(kg);
    const first = minWeeks > 52 || !sure ? "Lose 10 kg in 14 weeks" : `Lose ${n} kg in ${Math.min(52, Math.max(minWeeks, Math.ceil(kg / 0.75)))} weeks`;
    return concern(
      `Losing ${sure ? `${n} kg` : "that much weight"} in ${time} isn't safe. About half a kilo to one kilo a week is.`,
      "A slower goal I can plan:",
      [...new Set([first, "Walk 30 minutes a day for 6 weeks"])],
      minWeeks,
    );
  }
  const race = raceIn(t);
  if (race && weeks < race.minWeeks) {
    return concern(`${time} is too short to train for ${race.name} without a real risk of injury.`, "Something I can plan well:", [race.safer, "Run a 5K in 8 weeks"], race.minWeeks);
  }
  return null;
}

export interface DraftToCheck {
  /** What they first asked for. */
  request: string;
  /** The change they typed, or "" for one made on the card itself. Left out for a first draft. */
  change?: string;
  title: string;
  weeks: number;
  figures?: GoalFigures;
}

/**
 * `goalConcern` for a drafted or edited goal: everything it says, in words and
 * figures, against its length. The worst concern wins. An edit replaces what
 * they first asked for once the card says how much or how far, so "lose 30 kg"
 * changed to 5 kg isn't held to the 30.
 */
export function draftConcern({ request, change, title, weeks, figures }: DraftToCheck): Concern | null {
  const now = [change ?? "", title];
  const replaced = change !== undefined && ((figures && kgInFigures(figures, clean(title))) || now.some((x) => kgToLose(clean(x)) !== null || raceIn(clean(x))));
  const found = [goalConcern(title, weeks, figures), goalConcern(change ?? "", weeks), replaced ? null : goalConcern(request, weeks)].filter((c) => c !== null);
  // One with no safe length beats any that only needs longer.
  const need = (c: Concern) => c.minWeeks ?? Infinity;
  return found.length ? found.reduce((a, b) => (need(b) > need(a) ? b : a)) : null;
}

/** Why a goal being edited isn't safe, and what would make it so. */
export function concernAdvice(concern: Concern): string {
  if (!concern.minWeeks) return concern.why;
  return `${concern.why} ${concern.minWeeks > 52 ? "Aim for a smaller change first." : `Give it at least ${concern.minWeeks} weeks, or aim for a smaller change.`}`;
}
