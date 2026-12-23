/**
 * Times and days typed at the end of a task title: "Gym 6-7 MWF".
 *
 * Only one trailing run of time and day words is read, never words in the
 * middle, so "Daily standup" and "Read chapters 6-7 tonight" stay titles. The
 * caller shows what was understood (`formatTimingChip`) and removes the
 * matched text from the title only when saving.
 *
 * Pure and React-free, so it is unit-testable directly.
 */
import type { DayKey } from "./scheduleConstants";
import { DAYS } from "./scheduleConstants";
import { addDaysToISO } from "./dateUtils";
import { inputToDisplayTime } from "./timeUtils";
import { resolveWakingWindow } from "./timeline/sleepWindow";

export interface ParsedTiming {
  /** Title with the matched trailing text removed. Use this only when saving. */
  title: string;
  /** Display times ("06:00 AM"), in the format Task.startTime/endTime store. */
  startTime?: string;
  endTime?: string;
  days?: DayKey[];
  /** "today" or "tomorrow", as a date. Never beside `days`, which repeat. */
  dateISO?: string;
  dateWord?: "Today" | "Tomorrow";
  /** The exact substring matched, for showing and for restoring. */
  matched: string;
}

export interface TimingContext {
  dayStartTime?: string;
  sleepHours?: number;
  /** Lets "today" and "tomorrow" be read. */
  todayISO?: string;
}

const DAY_MIN = 24 * 60;
/** How long "Gym 7am" runs: the length a new task gets everywhere else. */
const LONE_START_MINUTES = 30;
/** With no preference, a day runs 6am–11pm (spec). */
const DEFAULT_WINDOW = { startMinutes: 6 * 60, endMinutes: 23 * 60 };
/** A bare range read longer than this is a misreading, not a block. */
const MAX_BLOCK_MINUTES = 12 * 60;

/**
 * Words after which a number range counts something ("Week 1-2", "Sets 3-5"),
 * so the range is not a time.
 */
const COUNT_WORDS = new Set([
  "week", "weeks", "wk", "set", "sets", "rep", "reps", "chapter", "chapters", "ch", "page", "pages", "pp", "p",
  "lesson", "lessons", "unit", "units", "part", "parts", "level", "levels", "round", "rounds", "lap", "laps",
  "mile", "miles", "km", "step", "steps", "episode", "episodes", "ep", "day", "days", "session", "sessions",
  "module", "modules", "verse", "verses", "section", "sections", "problem", "problems", "q", "questions",
  "psalm", "psalms", "act", "scene", "book", "books", "song", "songs", "track", "tracks", "unit", "lecture", "lectures",
]);

const DAY_NAMES: Record<string, DayKey> = {
  mon: "monday", monday: "monday",
  tue: "tuesday", tues: "tuesday", tuesday: "tuesday",
  wed: "wednesday", weds: "wednesday", wednesday: "wednesday",
  thu: "thursday", thur: "thursday", thurs: "thursday", thursday: "thursday",
  fri: "friday", friday: "friday",
  sat: "saturday", saturday: "saturday",
  sun: "sunday", sunday: "sunday",
};
const WEEKDAYS: DayKey[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];

/** "MWF", "TTh", "MTuWThF": two or more day codes run together. */
function compactDays(token: string): DayKey[] | null {
  const codes: Array<[RegExp, DayKey]> = [
    [/^th/i, "thursday"], [/^tu/i, "tuesday"], [/^sa/i, "saturday"], [/^su/i, "sunday"],
    [/^m/i, "monday"], [/^t/i, "tuesday"], [/^w/i, "wednesday"], [/^f/i, "friday"],
  ];
  const out: DayKey[] = [];
  let rest = token;
  while (rest) {
    const hit = codes.find(([re]) => re.test(rest));
    if (!hit) return null;
    out.push(hit[1]);
    rest = rest.replace(hit[0], "");
  }
  if (out.length < 2) return null;
  // Day codes run in week order ("MWF", "TTh"). Out of order ("WTF" would be
  // Wed, Tue, Fri) it's a word that happens to use the same letters.
  for (let k = 1; k < out.length; k++) if (DAYS.indexOf(out[k]) <= DAYS.indexOf(out[k - 1])) return null;
  return out;
}

/** A single day name ("Sat", "Sunday"), as opposed to a run like "MWF". */
function d1(token: string): boolean {
  return token.toLowerCase() in DAY_NAMES;
}

function dayToken(token: string): DayKey[] | null {
  const lower = token.toLowerCase();
  if (lower === "weekdays") return WEEKDAYS;
  if (lower === "weekends") return ["saturday", "sunday"];
  if (lower === "daily") return [...DAYS];
  const parts = lower.split(/[,/]/).filter(Boolean).map((p) => p.replace(/days$/, "day")); // "Mondays"
  if (parts.length > 0 && parts.every((p) => p in DAY_NAMES)) return parts.map((p) => DAY_NAMES[p]);
  return compactDays(token);
}

interface ClockParts { h: number; m: number; suffix?: "am" | "pm"; twentyFour: boolean }

function clock(raw: string): ClockParts | null {
  const m = raw.match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/i);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const suffix = m[3]?.toLowerCase() as "am" | "pm" | undefined;
  if (min > 59 || h > 23 || (suffix && (h === 0 || h > 12))) return null;
  return { h, m: min, suffix, twentyFour: !suffix && (h > 12 || h === 0 || /^0\d/.test(m[1])) };
}

/** Every 0–1439 minute reading of a clock, most likely first. */
function readings(c: ClockParts, fallbackSuffix?: "am" | "pm"): number[] {
  if (c.twentyFour) return [c.h * 60 + c.m];
  const as = (suffix: "am" | "pm") => ((c.h % 12) + (suffix === "pm" ? 12 : 0)) * 60 + c.m;
  if (c.suffix) return [as(c.suffix)];
  if (fallbackSuffix) return [as(fallbackSuffix), as(fallbackSuffix === "am" ? "pm" : "am")];
  return [as("am"), as("pm")];
}

function windowOf(ctx: TimingContext | undefined) {
  if (!ctx?.dayStartTime) return DEFAULT_WINDOW;
  const w = resolveWakingWindow(ctx.dayStartTime, ctx.sleepHours);
  return { startMinutes: w.startMinutes, endMinutes: w.endMinutes };
}

/** Bible books long enough that a verse can look like a 24-hour time ("John 14:15"). */
const BIBLE_BOOKS = new Set([
  "genesis", "exodus", "leviticus", "numbers", "deuteronomy", "joshua", "judges", "samuel", "kings", "chronicles",
  "nehemiah", "job", "psalm", "psalms", "proverbs", "isaiah", "jeremiah", "ezekiel", "hosea", "zechariah",
  "matthew", "mark", "luke", "john", "acts", "romans", "corinthians", "hebrews", "revelation",
]);
const READING_WORDS = new Set(["read", "reading", "study", "memorise", "memorize", "bible", "devotional", "verse", "scripture"]);

/**
 * Do these words end in a book of the Bible, on its own or being read? "Call
 * John" is a person, so a time after it is a time.
 */
function endsInBook(words: string[]): boolean {
  const lower = words.map((w) => w.toLowerCase().replace(/[:,.]$/, ""));
  if (!BIBLE_BOOKS.has(lower[lower.length - 1] ?? "")) return false;
  const before = lower.slice(0, -1);
  if (/^[1-3]$/.test(before[before.length - 1] ?? "")) return true;
  return before.length === 0 || before.some((w) => READING_WORDS.has(w));
}

/** Is a start (0–1439) inside the waking window, which may run past midnight? */
function inWindow(start: number, win: { startMinutes: number; endMinutes: number }): boolean {
  const s = start < win.startMinutes ? start + DAY_MIN : start;
  return s >= win.startMinutes && s <= win.endMinutes;
}

const toInput = (min: number) => {
  const m = ((min % DAY_MIN) + DAY_MIN) % DAY_MIN;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

function rangeToken(token: string, ctx: TimingContext | undefined): { start: number; end: number } | null {
  const m = token.match(/^(\d{1,2}(?::\d{2})?(?:am|pm)?)[-–](\d{1,2}(?::\d{2})?(?:am|pm)?)$/i);
  if (!m) return null;
  const a = clock(m[1]);
  const b = clock(m[2]);
  if (!a || !b) return null;
  const win = windowOf(ctx);
  for (const start of readings(a, b.suffix)) {
    if (!a.suffix && !a.twentyFour && !inWindow(start, win)) continue;
    let best: number | null = null;
    for (const endRaw of readings(b)) {
      const end = endRaw <= start ? endRaw + DAY_MIN : endRaw;
      if (end - start > MAX_BLOCK_MINUTES) continue;
      if (best === null || end < best) best = end;
    }
    if (best !== null) return { start, end: best };
  }
  return null;
}

function lengthToken(token: string): number | null {
  const m = token.toLowerCase().match(/^(?:(\d+)h(?:r|rs|our|ours)?)?(?:(\d+)(?:m|min|mins|minutes)?)?$/);
  if (!m || (!m[1] && !m[2])) return null;
  // A bare number ("45") is not a length; it needs its unit.
  if (!m[1] && !/[a-z]$/.test(token.toLowerCase())) return null;
  const mins = Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
  return mins > 0 && mins <= MAX_BLOCK_MINUTES ? mins : null;
}

function startToken(token: string): number | null {
  const c = clock(token);
  // A lone start needs to say which half of the day: "6am", "18:00".
  if (!c || (!c.suffix && !c.twentyFour && !token.includes(":"))) return null;
  return readings(c)[0];
}

const HOUR_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
/** Titles that say which half of the day a bare hour is in: "Dinner at 7". */
const EVENING = /\b(dinner|supper|evening|tonight|bedtime)\b/i;

/** "SAT", "SUN" in capitals are acronyms, not days. */
const isAcronym = (token: string) => /^[A-Z]{3}$/.test(token) && d1(token);

/**
 * A start said in words, ending at `tokens[i - 1]`: "7 am", "7 in the morning",
 * and a bare "7" after "at" or a day. Returns the start and how many words it took.
 */
function spokenStart(tokens: string[], i: number, ctx: TimingContext | undefined): { start: number; words: number } | null {
  const at = (k: number) => (tokens[i - k] ?? "").toLowerCase().replace(/,$/, "");
  let words = 0;
  let part = "";
  if (/^(morning|afternoon|evening)$/.test(at(1)) && at(2) === "the" && at(3) === "in") [part, words] = [at(1), 3];
  else if (at(1) === "night" && at(2) === "at") [part, words] = ["night", 2];
  else if (/^(am|pm)$/.test(at(1))) [part, words] = [at(1), 1];

  const said = at(words + 1);
  const before = tokens[i - words - 2];
  // The hour and at least one word of title.
  if (!said || !before) return null;
  const afterAt = before === "@" || before.toLowerCase() === "at";
  const word = afterAt ? HOUR_WORDS.indexOf(said) + 1 : 0;
  const c = clock(word ? String(word) : said);
  if (!c || c.suffix || c.twentyFour || c.m % 5 !== 0) return null;

  const [am, pm] = readings(c);
  const done = (start: number) => ({ start, words: words + 1 });
  if (part === "am" || part === "morning") return done(am);
  if (part === "night") return done(c.h === 12 || c.h <= 4 ? am : pm);
  if (part) return done(pm);

  // With no half said, only "at 7" and "Friday 7" are times.
  if (!afterAt && (isAcronym(before) || !dayToken(before))) return null;
  if (EVENING.test(tokens.slice(0, i - 1).join(" "))) return done(pm);
  const likely = c.h <= 6 || c.h === 12 ? pm : am;
  const other = likely === am ? pm : am;
  const win = windowOf(ctx);
  return done(!inWindow(likely, win) && inWindow(other, win) ? other : likely);
}

export function parseTaskTiming(title: string, ctx?: TimingContext): ParsedTiming | null {
  const tokens = title.trim().split(/\s+/).filter(Boolean);
  let i = tokens.length;
  let days: DayKey[] | undefined;
  let range: { start: number; end: number } | undefined;
  let date: Pick<ParsedTiming, "dateISO" | "dateWord"> | undefined;

  /** What the words just taken were, so the "at" or "every" before them goes too. */
  let last: "time" | "days" | undefined;

  while (i > 1) {
    const tok = tokens[i - 1].replace(/,$/, "");
    const prev = tokens[i - 2];
    const prevLower = prev?.toLowerCase();

    if (last === "time" && ["at", "from", "@"].includes(tok.toLowerCase())) {
      i -= 1;
      continue;
    }
    if (last === "days") {
      const joins = ["and", "&"].includes(tok.toLowerCase()) && !isAcronym(prev) && dayToken(prev);
      if (joins || ["on", "every", "each"].includes(tok.toLowerCase())) {
        i -= 1;
        continue;
      }
      // "Every other Monday" is not every Monday, and there is no way to say so here.
      if (["other", "second"].includes(tok.toLowerCase()) && ["every", "each"].includes(prevLower ?? "")) return null;
    }

    if (!range) {
      const r = rangeToken(tok, ctx);
      if (r) {
        if (COUNT_WORDS.has((prevLower ?? "").replace(/\.$/, ""))) break;
        range = r;
        last = "time";
        i -= 1;
        continue;
      }
      const len = lengthToken(tok);
      if (len !== null && i > 2) {
        const forWord = prevLower === "for";
        const startAt = forWord ? tokens[i - 3] : prev;
        const start = startAt && i - (forWord ? 3 : 2) >= 1 ? startToken(startAt) : null;
        if (start !== null) {
          range = { start, end: start + len };
          last = "time";
          i -= forWord ? 3 : 2;
          continue;
        }
      }
      // "7am", "18:00". With no am or pm, "3:16" could be a verse or a score, and so could "14:27".
      const c = clock(tok);
      const verse = c && !c.suffix && c.m > 0 && endsInBook(tokens.slice(0, i - 1));
      if (c && !verse && (c.suffix || (c.twentyFour && tok.includes(":") && c.m % 5 === 0))) {
        const start = readings(c)[0];
        range = { start, end: start + LONE_START_MINUTES };
        last = "time";
        i -= 1;
        continue;
      }
      const spoken = verse ? null : spokenStart(tokens, i, ctx);
      if (spoken) {
        range = { start: spoken.start, end: spoken.start + LONE_START_MINUTES };
        last = "time";
        i -= spoken.words;
        continue;
      }
    }

    const word = tok.toLowerCase();
    if (ctx?.todayISO && !date && !days && (word === "today" || word === "tomorrow") && !["for", "the", "of"].includes(prevLower ?? "")) {
      date = word === "today" ? { dateISO: ctx.todayISO, dateWord: "Today" } : { dateISO: addDaysToISO(ctx.todayISO, 1), dateWord: "Tomorrow" };
      i -= 1;
      continue;
    }

    if (date) break;
    if (word === "day" && prevLower === "every" && i > 2) {
      days = [...DAYS];
      last = "days";
      i -= 2;
      continue;
    }
    // "SAT", "SUN" in capitals are acronyms; "the Sun", "for Wednesday's…" are words.
    const lone = d1(tok);
    if (lone && (isAcronym(tok) || ["the", "for", "a", "an"].includes(prevLower ?? ""))) break;
    const d = dayToken(tok);
    if (d) {
      days = [...new Set([...(days ?? []), ...d])];
      last = "days";
      i -= 1;
      continue;
    }
    break;
  }

  if (i === tokens.length || i < 1) return null;
  // "Meet at 7-8": the connecting word belongs with the time, not the title.
  while (i > 1 && ["at", "from", "@", "on"].includes(tokens[i - 1].toLowerCase())) i -= 1;
  const kept = tokens.slice(0, i).join(" ").replace(/[\s,\-–]+$/, "");
  if (!kept) return null;
  return {
    title: kept,
    ...(range ? { startTime: inputToDisplayTime(toInput(range.start)), endTime: inputToDisplayTime(toInput(range.end)) } : {}),
    ...(days ? { days: DAYS.filter((d) => days!.includes(d)) } : {}),
    ...date,
    matched: tokens.slice(i).join(" "),
  };
}

const SHORT: Record<DayKey, string> = {
  monday: "Mo", tuesday: "Tu", wednesday: "We", thursday: "Th", friday: "Fr", saturday: "Sa", sunday: "Su",
};

/** "6:00–7:00 AM · Mo We Fr" */
export function formatTimingChip(p: ParsedTiming): string {
  const parts: string[] = p.dateWord ? [p.dateWord] : [];
  if (p.startTime && p.endTime) {
    const unpad = (t: string) => t.replace(/^0(\d)/, "$1");
    const [s, sSuf] = unpad(p.startTime).split(" ");
    const [e, eSuf] = unpad(p.endTime).split(" ");
    parts.push(sSuf === eSuf ? `${s}–${e} ${eSuf}` : `${s} ${sSuf}–${e} ${eSuf}`);
  }
  if (p.days?.length) parts.push(p.days.length === 7 ? "Every day" : p.days.map((d) => SHORT[d]).join(" "));
  return parts.join(" · ");
}
