/**
 * Days, times and lengths said anywhere in a sentence: "dentist tuesday at 3",
 * "gym mon wed fri at 7am", "move it to the 22nd for half an hour".
 *
 * lib/taskTiming.ts reads what is typed at the end of a task's title as it's
 * typed, and is strict so titles stay titles. This reads a request, where the
 * words about when can be anywhere and bare hours ("at 3") are normal. What it
 * understood is always shown on a card before anything happens.
 *
 * `rest` is the sentence with the words it understood taken out.
 */

import { DAYS, type DayKey } from "../scheduleConstants";
import { addDaysToISO, localISODate } from "../dateUtils";

export type DayPart = "morning" | "afternoon" | "evening";

export interface When {
  rest: string;
  /** Every single date named, in the order said. */
  dates: string[];
  /** The last date named: "from friday to saturday" ends on Saturday. */
  dateISO?: string;
  /** Weekdays it repeats on. */
  days?: DayKey[];
  /** It repeats. */
  every?: boolean;
  interval?: number;
  unit?: "day" | "week" | "month";
  dayOfMonth?: number;
  /** Minutes from midnight. */
  start?: number;
  end?: number;
  minutes?: number;
  part?: DayPart;
  /** "an hour later" (60), "30 minutes earlier" (-30). */
  shift?: number;
  /** "by March", "in 8 weeks": something to reach, not a day to do it on. */
  deadline?: boolean;
}

const DAY_WORD: Record<string, DayKey> = {
  mon: "monday", monday: "monday", tue: "tuesday", tues: "tuesday", tuesday: "tuesday", wed: "wednesday", weds: "wednesday", wednesday: "wednesday",
  thu: "thursday", thur: "thursday", thurs: "thursday", thursday: "thursday", fri: "friday", friday: "friday",
  sat: "saturday", saturday: "saturday", sun: "sunday", sunday: "sunday",
};
const DAY = "(?:mon|tues?|wed(?:s|nes)?|thu(?:rs?)?|fri|satur|sun)day|mon|tues?|weds?|thu(?:rs?|r)?|fri|sat|sun";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, sixty: 60, ninety: 90, half: 0.5, "half an": 0.5, "half a": 0.5, "a couple of": 2, "a couple": 2 };
const N = "\\d+(?:\\.\\d+)?|half an?|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty-five|forty|sixty|ninety|a couple(?: of)?";
const CLOCK = "(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm|a\\.m\\.?|p\\.m\\.?)?";

const num = (s: string) => NUM[s.toLowerCase()] ?? Number(s);
const dayIndex = (iso: string) => (new Date(`${iso}T12:00:00`).getDay() + 6) % 7;
export const dayOfISO = (iso: string): DayKey => DAYS[dayIndex(iso)];

/** The next (or last) date on a weekday; today counts. */
export function dateOnDay(day: DayKey, fromISO: string, toward: "future" | "past" = "future"): string {
  const gap = DAYS.indexOf(day) - dayIndex(fromISO);
  return addDaysToISO(fromISO, toward === "future" ? (gap + 7) % 7 : -((7 - gap) % 7));
}

function realDate(y: number, m: number, d: number): string | null {
  const date = new Date(y, m, d, 12);
  return date.getMonth() === m && date.getDate() === d ? localISODate(date) : null;
}

type Suffix = "am" | "pm" | undefined;

/** Minutes for a clock reading. A bare 1–6 is afternoon, 7–11 morning, 12 noon. */
function clock(h: string, m: string | undefined, s: string | undefined, hint: DayPart | undefined): number | null {
  let hour = Number(h);
  const min = Number(m ?? 0);
  if (hour > 24 || min > 59) return null;
  const suffix = s?.toLowerCase().replace(/\./g, "") as Suffix;
  if (suffix) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (suffix === "pm" ? 12 : 0);
  } else if (hour >= 1 && hour <= 12 && !/^0/.test(h)) {
    if (hint === "morning") hour %= 12;
    else if (hint === "evening") hour = hour === 12 ? 0 : hour + 12;
    else if (hint === "afternoon" || hour <= 6) hour = (hour % 12) + 12;
  }
  return (hour % 24) * 60 + min;
}

const HINDI_NUM: Record<string, number> = { ek: 1, do: 2, teen: 3, char: 4 };
const HINDI_DAY: Record<string, string> = { somvar: "monday", somwar: "monday", mangalvar: "tuesday", mangalwar: "tuesday", budhvar: "wednesday", budhwar: "wednesday", guruvar: "thursday", guruwar: "thursday", shukravar: "friday", shukrawar: "friday", shanivar: "saturday", shaniwar: "saturday", ravivar: "sunday", raviwar: "sunday" };

/** "kal subah 10 baje" → "tomorrow in the morning at 10": Hindi words for when, as people type them in English. */
function fromHindi(text: string, toward: "future" | "past"): string {
  if (!/\b(?:kal|aaj|parson?|subah|dopahar|sha+m|raat|baje|har roz|rozana|gh?ant[ae]|\w+[vw]a+r)\b/i.test(text)) return text;
  // "Kal ho na ho tonight": they've said the day, so "kal" is part of a name.
  const dayWord = new RegExp(`\\b(?:today|tonight|tomorrow|yesterday|${DAY})\\b`, "i").test(text);
  const day = (word: string) => (said: string) => (dayWord ? said : word);
  return text
    .replace(/\b(?:har roz|rozana)\b/gi, "every day")
    .replace(/\bparson?\b/gi, day(toward === "past" ? "day before yesterday" : "day after tomorrow"))
    .replace(/\bkal\b/gi, day(toward === "past" ? "yesterday" : "tomorrow"))
    .replace(/\baaj\b/gi, day("today"))
    .replace(/\ba+dh[ae] gh?ant[ae]\b(?: (?:ke liye|tak))?/gi, "for 30 minutes")
    .replace(/\bdedh gh?ant[ae]\b(?: (?:ke liye|tak))?/gi, "for 90 minutes")
    .replace(/\b(\d+(?:\.\d+)?|ek|do|teen|cha+r) gh?ant[ae]\b(?: (?:ke liye|tak))?/gi, (_m, n: string) => `for ${HINDI_NUM[n.toLowerCase().replace(/a+/g, "a")] ?? n} hours`)
    .replace(/ hai$/i, "")
    .replace(/\bsubah\b(?: ko)?/gi, "in the morning")
    .replace(/\bdopahar\b(?: ko)?/gi, "in the afternoon")
    .replace(/\bsha+m\b(?: ko)?/gi, (m, at: number, all: string) => (/^shaam/i.test(m) || / ko$/i.test(m) || /(?:today|tomorrow) $/i.test(all.slice(0, at)) ? "in the evening" : m))
    .replace(/\braat\b(?: ko)?/gi, "at night")
    .replace(/\bsa+dhe (\d{1,2}) baje\b/gi, "at $1:30")
    .replace(/\b(?:at )?(\d{1,2}(?:[:.]\d{2})?) baje\b/gi, "at $1")
    .replace(/\b(\w+[vw]a+r)\b( ko\b)?/gi, (all, w: string) => HINDI_DAY[w.toLowerCase().replace(/a+r$/, "ar")] ?? all);
}

export function readWhen(said: string, now: Date, toward: "future" | "past" = "future"): When {
  const text = fromHindi(said, toward);
  const today = localISODate(now);
  const year = now.getFullYear();
  let s = ` ${text.replace(/[’`]/g, "'").replace(/\s+/g, " ").trim()} `;
  const out: When = { rest: "", dates: [] };
  /** Reads every match, and takes out the ones `use` accepted. */
  const take = (re: RegExp, use: (m: string[], at: number) => boolean | void) => {
    s = s.replace(new RegExp(re.source, "gi"), (...a) => {
      const at = a.findIndex((x, i) => i > 0 && typeof x === "number") as number;
      return use(a.slice(0, at) as string[], a[at] as number) === false ? (a[0] as string) : " ";
    });
  };
  const found: { at: number; iso: string }[] = [];
  const date = (iso: string | null, at: number) => {
    if (!iso) return false;
    found.push({ at, iso });
  };

  // "By March" and "in 8 weeks" are when to get there, not when to do it.
  if (new RegExp(`\\bby (?:the )?(?:end|${MONTH}|next|summer|winter|spring|autumn|fall|christmas|${DAY}|tomorrow|\\d)|\\b(?:in|within|for|over) (?:the next )?(?:${N}) (?:weeks?|months?|years?)\\b|\\bthis (?:month|year)\\b|\\b(?:next|this) (?:summer|winter|spring|autumn|fall)\\b`, "i").test(s)) out.deadline = true;

  // ── Part of the day ──
  const part = (p: DayPart) => void (out.part = p);
  if (/\b(tonight|evenings?|at night|last night|dinner|supper|after work|bedtime|to bed)\b/i.test(s)) part("evening");
  else if (/\bafternoons?\b/i.test(s)) part("afternoon");
  else if (/\b(mornings?|breakfast|wake up|get up)\b/i.test(s)) part("morning");

  // ── Moving by an amount ──
  take(new RegExp(`\\b(back|forward|later|earlier)? ?(?:by )?(${N}) ?(hours?|hrs?|minutes?|mins?) (later|earlier|back|forward|sooner)\\b`), (m) => {
    out.shift = (/earlier|forward|sooner/i.test(m[4]) ? -1 : 1) * num(m[2]) * (/^h/i.test(m[3]) ? 60 : 1);
  });
  if (out.shift === undefined)
    take(new RegExp(`\\b(back|later|earlier|forward)? ?\\bby (${N}) ?(hours?|hrs?|minutes?|mins?)\\b|\\b(back) (${N}) ?(hours?|hrs?|minutes?|mins?)\\b`), (m) => {
      const unit = m[3] ?? m[6];
      out.shift = (/earlier|forward/i.test(m[1] ?? "") ? -1 : 1) * num(m[2] ?? m[5]) * (/^h/i.test(unit) ? 60 : 1);
    });

  // ── Repeats ──
  const days = new Set<DayKey>();
  const repeat = (unit: When["unit"], interval = 1) => {
    out.every = true;
    out.unit = unit;
    out.interval = interval;
  };
  const gapOf = (g: string | undefined) => (!g ? 1 : /other|second/i.test(g) ? 2 : num(g));
  take(/\b(?:(?:every|each|on) )?(?:weekdays?|working days?|work days?)\b/, (m) => {
    if (/^(weekday|working day|work day)$/i.test(m[0])) return false;
    for (const d of DAYS.slice(0, 5)) days.add(d);
    repeat("week");
  });
  take(/\b(?:every |each |on )?weekends\b|\b(?:every|each) weekend\b/, () => {
    days.add("saturday").add("sunday");
    repeat("week");
  });
  take(new RegExp(`\\b(${DAY})(?: ?[-–] ?| to | through | thru )(${DAY})\\b`), (m) => {
    // "From Friday to Saturday" is a move; "Mon to Fri" without "from" is a run of days.
    const [a, b] = [DAYS.indexOf(DAY_WORD[m[1].toLowerCase()]), DAYS.indexOf(DAY_WORD[m[2].toLowerCase()])];
    if (b - a < 2 || /\b(move|shift|reschedule|push|change|switch)\b/i.test(text)) return false;
    for (const d of DAYS.slice(a, b + 1)) days.add(d);
    repeat("week");
  });
  take(new RegExp(`\\b(?:every|each) (other |second |(?:${N}) )?(days?|nights?|mornings?|evenings?|afternoons?)\\b|\\b(daily|nightly|everyday)\\b`), (m) => {
    repeat("day", gapOf(m[1]?.trim()));
  });
  take(/\b(?:on )?the (\d{1,2})(?:st|nd|rd|th)? (?:of )?(?:every|each) month\b|\b(?:every|each) month(?: on the (\d{1,2})(?:st|nd|rd|th)?)?\b|\bmonthly(?: on the (\d{1,2})(?:st|nd|rd|th)?)?\b/, (m) => {
    const d = Number(m[1] ?? m[2] ?? m[3] ?? 0);
    if (d > 31) return false;
    repeat("month");
    out.dayOfMonth = d || Number(today.slice(8, 10));
  });
  take(new RegExp(`\\b(?:every|each) (other |second |(?:${N}) )?weeks?\\b|\\b(?:once a week|weekly)\\b`), (m) => repeat("week", gapOf(m[1]?.trim())));
  take(new RegExp(`\\b(?:every|each) (other |second )?(${DAY})s?\\b`), (m) => {
    days.add(DAY_WORD[m[2].toLowerCase()]);
    repeat("week", m[1] ? 2 : out.interval ?? 1);
  });
  take(new RegExp(`\\b(?:on )?((?:mon|tues|wednes|thurs|fri|satur|sun)day)s\\b`), (m) => {
    days.add(DAY_WORD[m[1].toLowerCase()]);
    if (!out.every) repeat("week");
  });

  // ── Dates ──
  const ahead = (y: number | undefined, m: number, d: number) => {
    const iso = realDate(y ?? year, m, d);
    if (!iso || y) return iso;
    if (toward === "future" && iso < today) return realDate(year + 1, m, d);
    if (toward === "past" && iso > today) return realDate(year - 1, m, d);
    return iso;
  };
  const monthOf = (w: string) => MONTHS.indexOf(w.slice(0, 3).toLowerCase());
  const dayBefore = `(?:(?:on|for) )?(?:(?:${DAY}),? )?(?:the )?`;
  take(new RegExp(`\\b${dayBefore}(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTH})(?:,? (20\\d\\d))?\\b`), (m, at) => date(ahead(m[3] ? Number(m[3]) : undefined, monthOf(m[2]), Number(m[1])), at));
  take(new RegExp(`\\b(?:(?:on|for) )?(?:(?:${DAY}),? )?(${MONTH}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (20\\d\\d))?\\b(?! ?[ap]\\.?m)`), (m, at) => date(ahead(m[3] ? Number(m[3]) : undefined, monthOf(m[1]), Number(m[2])), at));
  take(new RegExp(`\\b(?:on |for )?(?:(?:${DAY}),? )?the (\\d{1,2})(?:st|nd|rd|th)\\b`), (m, at) => {
    const d = Number(m[1]);
    const month = now.getMonth() + (toward === "future" ? (d < now.getDate() ? 1 : 0) : d > now.getDate() ? -1 : 0);
    const base = new Date(year, month, 1);
    return date(realDate(base.getFullYear(), base.getMonth(), d), at);
  });
  take(/\b(?:on )?(\d{1,2})(?:st|nd|rd|th)(?= (?:at|from|around|@) ?\d| $)/, (m, at) => {
    const d = Number(m[1]);
    const base = new Date(year, now.getMonth() + (toward === "future" ? (d < now.getDate() ? 1 : 0) : d > now.getDate() ? -1 : 0), 1);
    return date(realDate(base.getFullYear(), base.getMonth(), d), at);
  });
  take(/\b(?:on )?(20\d\d)-(\d\d)-(\d\d)\b/, (m, at) => date(realDate(Number(m[1]), Number(m[2]) - 1, Number(m[3])), at));
  take(/\bthe day after tomorrow\b|\bday after tomorrow\b/, (_m, at) => date(addDaysToISO(today, 2), at));
  take(/\bthe day before yesterday\b/, (_m, at) => date(addDaysToISO(today, -2), at));
  take(new RegExp(`\\bin (${N}) days?\\b`), (m, at) => date(addDaysToISO(today, Math.round(num(m[1]))), at));
  take(new RegExp(`\\b(${N}) days ago\\b`), (m, at) => date(addDaysToISO(today, -Math.round(num(m[1]))), at));
  take(new RegExp(`\\bin (${N}) ?(hours?|hrs?|minutes?|mins?)\\b`), (m, at) => {
    const t = new Date(now.getTime() + num(m[1]) * (/^h/i.test(m[2]) ? 60 : 1) * 60_000);
    out.start = Math.ceil((t.getHours() * 60 + t.getMinutes()) / 5) * 5 % 1440;
    return date(localISODate(t), at);
  });
  const partTail = "(?: (?:in the )?(?:morning|afternoon|evening|night))?";
  take(new RegExp(`\\b(?:for |on )?(tomorrow|tmrw|tmr|tomorow|tommorow|tommorrow|yesterday|today)(?:'s)?${partTail}\\b`), (m, at) => {
    const w = m[1].toLowerCase();
    return date(w === "today" ? today : addDaysToISO(today, w === "yesterday" ? -1 : 1), at);
  });
  take(/\b(tonight|this (?:morning|afternoon|evening))(?:'s)?\b/, (_m, at) => date(today, at));
  take(/\blast night\b/, (_m, at) => date(addDaysToISO(today, -1), at));
  take(/\b(?:on |for )?(?:this|the|next) weekend\b/, (m, at) => {
    const sat = dayIndex(today) === 6 ? today : dateOnDay("saturday", today);
    const iso = /next/i.test(m[0]) && dayIndex(today) < 5 ? addDaysToISO(sat, 7) : sat;
    return date(iso, at);
  });
  if (!out.deadline) take(/\b(?:early |sometime )?next week\b/, (_m, at) => (new RegExp(`\\b(?:${DAY})\\b`, "i").test(s) ? undefined : date(addDaysToISO(today, 7 - dayIndex(today)), at)));

  take(/\b(?:later |some ?time )?this week\b/, () => undefined);

  // Bare weekdays. "Sat" and "sun" are also words, so they need company.
  const nextWeek = /\bnext week\b/i.test(text);
  take(new RegExp(`\\b(on |for |this |next |last |coming )?(${DAY})(?:'s)?${partTail}\\b`), (m, at) => {
    const w = m[2].toLowerCase();
    const lead = m[1]?.trim().toLowerCase();
    const after = s.slice(at + m[0].length);
    if ((w === "sat" || w === "sun") && !lead && !new RegExp(`(?:\\b(?:${DAY}|to|from|and|or)|[,/]) ?$`, "i").test(s.slice(0, at)) && !new RegExp(`^ ?(?:$|[,/]|at\\b|\\d|and\\b|or\\b|(?:${DAY})\\b)`, "i").test(after)) return false;
    const day = DAY_WORD[w];
    if (out.every && (days.size || out.unit === "week")) return void days.add(day);
    let iso = dateOnDay(day, today, lead === "last" ? "past" : toward);
    if (lead === "last" && iso === today) iso = addDaysToISO(iso, -7);
    // "Next Tuesday" is next week's, not tomorrow.
    if (lead === "next" || nextWeek) iso = addDaysToISO(today, 7 - dayIndex(today) + DAYS.indexOf(day));
    return date(iso, at);
  });

  // ── Lengths ──
  take(new RegExp(`\\b(?:for |of )?(${N}) ?(hours?|hrs?|h)(?: (?:and )?(half|an? half|\\d{1,2})(?: ?(?:minutes?|mins?|m))?)\\b`), (m) => {
    out.minutes = num(m[1]) * 60 + (/half/i.test(m[3]) ? 30 : Number(m[3]));
  });
  take(new RegExp(`\\b(?:for )?(?:about |around )?(${N})[ -]?(hours?|hrs?|h|minutes?|mins?|min)\\b(?: long)?(?: of(?= ))?`), (m) => {
    const n = num(m[1]) * (/^h/i.test(m[2]) ? 60 : 1);
    if (!(n > 0) || n > 24 * 60) return false;
    out.minutes = Math.round(n);
  });

  // ── Times ──
  const named = (w: string) => (/noon|midday|lunch/i.test(w) ? 12 * 60 : 0);
  take(/\b(?:at |around )?(noon|midday|midnight|lunch ?time)\b/, (m) => void (out.start = named(m[1])));
  take(/\b(?:at )?(half|quarter) (past|to) (\d{1,2})\b/, (m) => {
    const h = clock(m[3], undefined, undefined, out.part);
    if (h === null) return false;
    out.start = h + (m[1].toLowerCase() === "half" ? 30 : /past/i.test(m[2]) ? 15 : -15);
  });
  // A range needs a sign that it's a time: "read pages 10-20" isn't one.
  take(new RegExp(`\\b(from |at |between )?${CLOCK} ?(?:-|–|to|until|till|and) ?${CLOCK}(?![\\d%]|\\w)`), (m, at) => {
    const [, lead, h1, m1, s1, h2, m2, s2] = m;
    // "Tomorrow 11-12" or "sunday 10 to 1" at the end, with a day named, is one too.
    const joined = /[-–]/.test(m[0]) || (/\b(?:to|until|till)\b/i.test(m[0]) && Number(h1) <= 12 && Number(h2) <= 12);
    const closing = found.length > 0 && joined && !s.slice(at + m[0].length).trim() && !/\b(?:pages?|chapters?|weeks?|sets?|reps?|units?|lessons?|levels?|parts?) ?$/i.test(s.slice(0, at));
    if (!lead && !m1 && !m2 && !s1 && !s2 && !closing) return false;
    if (/and/i.test(m[0].replace(lead ?? "", "")) && !/between/i.test(lead ?? "")) return false;
    const e = clock(h2, m2, s2, out.part);
    let b = clock(h1, m1, s1 ?? undefined, out.part);
    if (b === null || e === null) return false;
    // "2-4pm" and "11-1pm": the half of the day that makes the shorter block.
    if (!s1 && s2 && Number(h1) <= 12) b = [clock(h1, m1, "am", undefined), clock(h1, m1, "pm", undefined)].filter((x): x is number => x !== null && x < e).sort((x, y) => y - x)[0] ?? b;
    let end = e;
    if (end <= b && !s2 && Number(h2) <= 12) end = (end + 720) % 1440;
    out.start = b;
    out.end = end <= b ? end + 1440 : end;
  });
  if (out.start === undefined) {
    const start = (h: string, m: string | undefined, sfx: string | undefined) => {
      const v = clock(h, m, sfx, out.part);
      if (v === null) return false;
      out.start = v;
    };
    take(new RegExp(`(?:\\b(?:at|around|from|@) ?|@ ?)${CLOCK}(?: ?o'?clock)?(?![\\d%:]|\\w)`), (m) => start(m[1], m[2], m[3]));
    if (out.start === undefined) take(/\b(\d{1,2})(?:[:.](\d{2}))? ?(am|pm|a\.m\.?|p\.m\.?)(?!\w)/, (m) => start(m[1], m[2], m[3]));
    if (out.start === undefined) take(/\b(\d{1,2}):(\d{2})\b/, (m) => start(m[1], m[2], undefined));
    if (out.start === undefined) take(/\b(\d{1,2}) o'?clock\b/, (m) => start(m[1], undefined, undefined));
    // "Gym tomorrow 7", "to saturday 9": a lone number after a day is a time.
    if (out.start === undefined && found.length) take(/ (\d{1,2}) $/, (m) => start(m[1], undefined, undefined));
  }
  take(/\b(?:in the |on the |every |each )?(?:mornings?|afternoons?|evenings?)\b|\bat night\b|\bafter work\b/, (m) => /^(?:mornings?|afternoons?|evenings?)$/i.test(m[0].trim()) ? false : undefined);
  if (out.end !== undefined && out.start !== undefined) out.minutes = out.end - out.start;

  // ── Put together ──
  found.sort((a, b) => a.at - b.at);
  out.dates = [...new Set(found.map((f) => f.iso))];
  // "Mon wed fri" is every week; "friday to saturday" and "tuesday or wednesday" aren't.
  if (!out.every && out.dates.length >= 2 && toward === "future" && !/\b(from|to|or|instead|not)\b/i.test(text.replace(/\bremind me to\b|\bneed to\b|\bhave to\b|\bwant to\b/gi, "")) && new RegExp(`(?:${DAY}),?(?: and| &|,)? *(?:${DAY})`, "i").test(text)) {
    for (const d of out.dates) days.add(dayOfISO(d));
    repeat("week");
    out.dates = [];
  }
  if (out.unit === "week" && !days.size && out.dates.length) for (const d of out.dates) days.add(dayOfISO(d));
  if (days.size) out.days = DAYS.filter((d) => days.has(d));
  if (out.every) out.dates = [];
  out.dateISO = out.dates[out.dates.length - 1];
  out.rest = s
    .replace(/\s+/g, " ")
    .replace(/ ([,.!?])/g, "$1")
    .replace(/(?:[\s,&]|\band\b|\bor\b)+$/i, "")
    .trim();
  return out;
}
