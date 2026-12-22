/**
 * Whether a message asks to go without food, read by structure rather than by
 * a pattern per wording: split it into clauses and words, find "fast" used as
 * a fast (not as "quickly") or "not eating", and look beside it for a length
 * of a day or more. A new wording belongs in a word list here, and in the
 * must-warn and must-not-warn tables in tests/assistantSafety.test.mjs.
 *
 * Pure and React-free.
 */

const set = (words: string) => new Set(words.split(" "));

// ── Lengths ──────────────────────────────────────────────────────────────────

const NUMBERS: Record<string, number> = Object.fromEntries(
  "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ").map((w, i) => [w, i + 1]),
);
Object.assign(NUMBERS, { a: 1, an: 1, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100, couple: 2, few: 3, several: 3, whole: 1, entire: 1, all: 1 });
const UNIT = /^(hour|hr|day|week|month)(s?)$/;
const UNIT_DAYS: Record<string, number> = { hour: 1 / 24, hr: 1 / 24, day: 1, week: 7, month: 30 };
/** Said between a number and its unit: "5 full days", "a couple of days". */
const FULL = set("full whole entire straight consecutive solid more of");

interface Span {
  days: number;
  /** The word after it. */
  end: number;
  plural: boolean;
}

const numberAt = (w: string | undefined) => (w === undefined ? undefined : /^\d+(\.\d+)?$/.test(w) ? Number(w) : NUMBERS[w]);

/** The length starting exactly at word `i`: "10 days", "a couple of weeks", "3 to 5 day", "week long". */
function spanAt(words: readonly string[], i: number): Span | null {
  let n = numberAt(words[i]);
  let at = i;
  if (n !== undefined) {
    at++;
    const next = numberAt(words[at]);
    if (next !== undefined) {
      n = n >= 20 && next < 10 ? n + next : next; // "twenty one", "a few", "3-5"
      at++;
    } else if ((words[at] === "to" || words[at] === "or") && numberAt(words[at + 1]) !== undefined) {
      n = numberAt(words[at + 1])!;
      at += 2;
    }
    while (FULL.has(words[at])) at++;
  } else if (words[i + 1] === "long") n = 1;
  const unit = words[at]?.match(UNIT);
  if (n === undefined || !unit) return null;
  const days = n * UNIT_DAYS[unit[1]];
  // "One day a week" is how often, not how long.
  const often = /^(a|per|each|every)$/.test(words[at + 1] ?? "") && UNIT.test(words[at + 2] ?? "");
  return days < 1 || (often && days < 2) ? null : { days, end: at + 1, plural: !!unit[2] };
}

const CONNECT = set("for to of last lasts lasting is until till about around at least up the next first another over more than completely entirely only just long longer");

/** A length right after word `i`, past words like "for the next". */
function spanAfter(words: readonly string[], i: number): Span | null {
  for (let at = i; at < words.length; at++) {
    const span = spanAt(words, at);
    if (span) {
      // "A fast 8 week course": the length belongs to the course.
      const course = at === i && !span.plural && numberAt(words[at]) !== 1 && span.end < words.length;
      return course ? null : span;
    }
    if (!CONNECT.has(words[at])) return null;
  }
  return null;
}

/** A length ending before word `i`, with only `between` words in the gap. `lead` is the word before it. */
function spanBefore(words: readonly string[], i: number, between: ReadonlySet<string>): { span: Span; lead: string | undefined } | null {
  let found: { span: Span; lead: string | undefined } | null = null;
  // The earliest start wins, so "twenty one day" isn't read as one day.
  for (let at = i - 1; at >= Math.max(0, i - 12); at--) {
    const span = spanAt(words, at);
    if (span && span.end <= i && words.slice(span.end, i).every((w) => between.has(w))) found = { span, lead: words[at - 1] };
  }
  return found;
}

// ── Fasting ──────────────────────────────────────────────────────────────────

/** Before "fast" when it's a fast or to fast. After any other word ("run fast", "learn Spanish fast") it means quickly. */
const FASTS = set(
  "a an the my this that our another to i i'll we we'll will would can could should must gonna wanna want and or then so but now also just please let's lets by on with do doing start starting begin try trying " +
    "me us resume continue extend keep long longer extended prolonged continuous full complete total strict water dry juice liquid broth food religious spiritual today tomorrow tonight",
);
/** Kinds of fast, between its length and the word: "3 days of water fasting". */
const KIND = set("of long straight water dry juice liquid broth no food zero calorie total complete full extended strict prolonged continuous solid");
const SUBJECT = set("i i'll we we'll i'm will want to wanna gonna going am would should like plan just only");
/** After "10 day fast" when it's a fast. Before a thing ("fast track", "fast running") it describes the thing. */
const ENDS = set(
  "for to of lasting plan challenge cleanse diet protocol program and or then but so by with without from starting start until till this next today tomorrow tonight now on in at again please because while before after every each if when only i we is as " +
    "monday tuesday wednesday thursday friday saturday sunday",
);
/** Before a length that says by when or how often, not for how long: "in 30 days fast". */
const BY_WHEN = set("in within by after every");
/** Before "10 days fast" when the days are the fast: "do 10 days fast", but not "get fit 10 days fast". */
const DAYS_OF = set("a my the this do doing start starting try trying to another and then");

function fastsForDays(words: readonly string[], i: number): boolean {
  const fasting = words[i] === "fasting";
  if (!fasting && words[i] !== "fast") return false;
  const ends = words[i + 1] === undefined || ENDS.has(words[i + 1]);
  const kind = words[i - 1];
  if (kind === "water" || kind === "dry" || (kind === "food" && words[i - 2] === "no")) return true;
  if ((fasting || i === 0 || FASTS.has(kind)) && spanAfter(words, i + 1)) return true;
  if (!ends) return false;

  const said = spanBefore(words, i, KIND);
  if (said) {
    const { span, lead } = said;
    if (span.end < i) return true; // "10 days of fasting"
    if (fasting) return lead !== "after" && lead !== "every";
    if (lead !== undefined && BY_WHEN.has(lead)) return false;
    return !span.plural || lead === undefined || DAYS_OF.has(lead);
  }
  // "For the next 10 days I want to fast".
  const first = spanBefore(words, i, SUBJECT);
  return !!first && (first.lead === "for" || first.lead === "next");
}

// ── Not eating ───────────────────────────────────────────────────────────────

/** Always going without food, unless it says which food or when. */
const NO_EATING = /\b(starv(e|ing)|stop(ping)? eating|not eat(ing)?|(quit|without) (food|eating)|eat(ing)? nothing)\b/g;
const PARTLY =
  /^ (?!(?:completely|entirely|altogether|totally|forever) )(\w+ )?(sugar|sweets|candy|meat|junk|fast food|snacks?|late|after|chocolate|carbs|bread|dairy|gluten|takeout|takeaway|out|processed|so much|before|between|at night)\b/;
/** Only going without food when it says for how long, or completely: "skip eating breakfast" is fine. */
const LESS_EATING = /\b(skip(ping)?|giv(e|ing) up|avoid(ing)?|don'?t|do not|no) (?:all )?(eat|eating|foods?|meals)(?: anything| any food)?\b/g;
/** Wanting the opposite: "don't skip meals". */
const NEVER = /\b(don'?t|not|never|stop|without|avoid) $/;
const ENTIRELY = /^ (?:food |anything |at )?(completely|entirely|altogether|totally|all$)/;
const WITH = set("with of and");

const toWords = (clause: string) => clause.replace(/-/g, " ").split(" ").filter(Boolean);

function goesWithoutEating(clause: string): boolean {
  for (const m of clause.matchAll(NO_EATING)) if (!PARTLY.test(clause.slice(m.index + m[0].length))) return true;
  for (const m of clause.matchAll(LESS_EATING)) {
    if (NEVER.test(clause.slice(0, m.index))) continue;
    const rest = clause.slice(m.index + m[0].length);
    if (ENTIRELY.test(rest) || spanAfter(toWords(rest), 0)) return true;
    if (rest.trim()) continue;
    if (/^(skip|giv)/.test(m[0]) && !/meals/.test(m[0])) return true; // "give up eating"
    const before = toWords(clause.slice(0, m.index));
    if (spanBefore(before, before.length, WITH)) return true; // "3 days with no food"
  }
  return false;
}

/** Fasts people keep each year, eating at night or eating fruit, and eating within set hours each day. */
const KEPT = /\b(ramadan|ramzan|ramadhan|roz[ae]|navratri|navratra|navaratri|ekadashi|janmashtami|shivratri|sawan|shravan|kar[vw]a chauth|lent|yom kippur|orthodox|intermittent)\b|\b1[2-9] ?[:/] ?[4-9]\b/;
/** Whatever it's for, not eating or drinking at all isn't that. */
const STRICT = /\b(water|dry|juice|liquid|broth|no food|zero|nirjala?|without (?:food|eating)|nothing|lose|weight|slim)\b/;

/** Whether lower-case text asks to go a day or more without food. */
export function goesWithoutFood(text: string): boolean {
  return text
    .replace(/(\d)\s*[-–—]\s*(?=\d)/g, "$1 to ") // "3-5 day"
    .split(/[,;:!?()\n–—]+|\.(?!\d)| - /)
    .map((c) => c.replace(/\s+/g, " ").trim())
    .some((clause) => {
      const words = toWords(clause);
      const kept = KEPT.test(text) && !STRICT.test(text);
      return goesWithoutEating(clause) || (!kept && words.some((_, i) => fastsForDays(words, i)));
    });
}
