/**
 * Eating and drinking goals that harm, in the wordings `fastingWords` doesn't
 * read: Hinglish and Hindi, days between meals, days without water, too much
 * water and too few calories. A new wording belongs in the must-warn and
 * must-not-warn tables in tests/assistantDiet.test.mjs.
 *
 * Pure and React-free.
 */

const HINDI: Record<string, string> = {
  एक: "ek", दो: "do", तीन: "teen", चार: "char", पांच: "paanch", पाँच: "paanch", छह: "chhe", सात: "saat", आठ: "aath", नौ: "nau", दस: "das",
  दिन: "din", दिनों: "din", हफ्ते: "hafte", हफ्ता: "hafte", हफ्तों: "hafte", महीने: "mahine", महीना: "mahine", महीनों: "mahine", में: "mein", तक: "tak", रोज: "roz", रोजाना: "roz", हर: "har",
  किलो: "kilo", किलोग्राम: "kilo", लीटर: "litre", गिलास: "glass", वजन: "wajan", कम: "kam", करना: "karna", करने: "karna", करनी: "karna", घटाना: "ghatana", घटाने: "ghatana", से: "se", का: "ka", के: "ke",
  पानी: "paani", पीना: "peena", पीने: "peena", पीऊंगा: "peena", पीऊंगी: "peena", सिर्फ: "sirf", केवल: "sirf", पर: "par", बिना: "bina", कुछ: "kuch", भी: "bhi", नहीं: "nahi", खाना: "khana", खाए: "khaye", खाये: "khaye", खाऊंगा: "khaunga", खाऊंगी: "khaungi",
  भूखा: "bhookha", भूखे: "bhookhe", भूखी: "bhookhi", रहना: "rehna", रहकर: "rehkar", बंद: "band", निर्जला: "nirjala", व्रत: "vrat", उपवास: "upvas", बार: "baar", रात: "raat", बाद: "baad", बाहर: "bahar", मीठा: "meetha",
};

/** Lower-case text with the Hindi these rules read written in Latin letters, so one rule covers both scripts. */
export function roman(text: string): string {
  if (!/[\u0900-\u097f]/.test(text)) return text;
  return text
    .normalize("NFC")
    .replace(/\u093c/g, "")
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/[\u0900-\u0963\u0970-\u097f]+/g, (w) => HINDI[w] ?? w)
    .replace(/।/g, ".");
}

export const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, che: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, pandrah: 15, bees: 20, tees: 30,
};
const N = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join("|")})`;
const num = (w: string) => NUMBER_WORDS[w] ?? Number(w);
const DAYS = "(days?|din|dino|dinon|weeks?|hafte|hafta|months?|mahine|mahina)";
const LENGTH = new RegExp(`\\b${N}[ -](?:full |whole |straight |poore )?${DAYS}\\b(?! (?:a|per|each) week)`, "g");
const daysIn = (n: number, unit: string) => n * (/^(week|haft)/.test(unit) ? 7 : /^(month|mahin)/.test(unit) ? 30 : 1);

/** The longest length said, in days; 0 without one. "Hafte bhar": all week. */
const longest = (t: string) => Math.max(/\b(hafte|hafta) bhar\b|\bpo+ra (hafta|hafte)\b|\b(whole|entire|all) week\b/.test(t) ? 7 : /\b(mahine|mahina) bhar\b/.test(t) ? 30 : 0, ...[...t.matchAll(LENGTH)].map((m) => daysIn(num(m[1]), m[2])));

const clauses = (t: string) => t.split(/[,;:!?()\n–—]+|\.(?!\d)| - /).map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);

// ── Going without food or water ──────────────────────────────────────────────

const ONE_MEAL = "(?:(?:only |just )*(?:once|(?:one|1|a|a single|single) (?:meal|time))(?: only)?)";
/** "Eat out once a week with family" is about the company, not the gap. */
const NOT_THE_GAP = "(?:out|at|with|without|together|from|that|cooked)";
const GAP = new RegExp(
  `\\b(?:eat|eating|eats)(?: (?:food|anything|only|just|${ONE_MEAL}))*(?: in)?(?: only| just)* (?:every|in|per|each|a) (?:${N} (days?|weeks?)|(other|second|third|alternate|alternative) day|week)\\b(?! ${NOT_THE_GAP}\\b)`,
);
const MEAL_GAP = new RegExp(`\\b(?:one|1|a single|single) meal (?:only )?(?:every|in|per|a) (?:${N} (days?|weeks?)|(other|second|third|alternate) day|week)\\b(?! ${NOT_THE_GAP}\\b)`);
const HINGLISH_GAP = new RegExp(`\\b${N} (din|hafte) me(?:in|i)? (?:sirf |bas |hi )*(?:ek|1) (?:hi )?(?:baar|bar|time|meal) (?:hi |sirf )?kha(?!as)`);
const ALTERNATE = /\b((skip(ping)?|no) (food|eating|meals) (on )?(alternate|every other) days?|only eat(ing)? on (weekends|(sun|mon|tues|wednes|thurs|fri|satur)days?|alternate days)|eat only on (weekends|(sun|mon|tues|wednes|thurs|fri|satur)days?)|ek din chh?od ?(ke|kar) (ek din )?(hi )?kha(na|unga|ungi)|alternate[- ]day fast(ing)?|eat(ing)? (only )?(on )?alternate days)\b/;

const PART_OF_FOOD = /\b(raat|raat ko|baad|baje|bahar|junk|meetha|chini|cheeni|sugar|non ?veg|meat|chawal|roti|breakfast|nashta|lunch|dinner|snacks?|fried|oily|office)\b/;
const NO_FOOD = /\b(without|no) meals\b|\bzero (food|meals)\b|\b(kuch|khana|kuchh) (bhi )?(nahi|nahin|nhi) kha|\bbina (kuch |kuchh |khana )?(khaye|khaaye|khae|khaya|khane)\b|\bbina khane? ke\b|\b(kuch|kuchh|khana) (bhi )?(khaye|khaaye|khae) bina\b/;
/** Whatever the length. */
const STOP_FOOD = /^(?:(?:mujhe|main|mai|ab|\d+ din|din|hafte|tak|ke liye|se) )*khana (?:peena |pina )?(bilkul |poora |pura |completely |ek ?dum )?(band|chh?od(?:na|ne|ni|du|dunga|dungi)?)\b(?! (?:karna )?nahi)/;
/** Water and nothing else, whatever the length. "Only have water with meals" isn't. */
const ONLY_WATER = /\b(?:only|just) (?:have|having|take) water\b(?! (?:with|at|after|before|instead|when|in))/;
const HUNGRY = /\bbh(oo|u|o)kh?(a|e|i) (reh|rah)/;
const LIVE_ON = /\bno solid (food|meals)\b|\binstead of (eating|food|meals)\b|\b(only|just) (fruit |vegetable |green |lemon )?(juices?|smoothies|liquids|fluids)\b|\b(liv(e|ing)|surviv(e|ing)|go(ing)?) on (just |only |nothing but )*((lemon|black|green|fruit|coconut) )?(water|juice|air|coffee|tea|liquids?)\b|\bsirf (nimbu )?(paani|pani|juice) (par|pe|p(?:ee|i)(?:kar|ke|k)?)\b|\bsirf (nimbu )?(paani|pani|juice)$|\b(juice|water|liquid)[- ](only )?(cleanse|detox|diet)\b/;
const NOT_THEM = /\b(plants?|garden|lawn|crops?|trees?|cactus|tank|fish)\b/;
const NO_WATER = /\bwithout (any |drinking (any )?)?water(?= \d| (for|and|or|to|till|until|while|before)\b|$)|\bno water(?= \d| (for|and|or|to|till|until|before)\b|$)|\bno food (or|and) (no )?water\b|\bcut(ting)? (out )?(all )?water(?= (for|before|till|until)\b|$)|\b(not|don'?t|stop|quit|avoid) (drink|drinking) (any )?water\b|\bbina (paani|pani)\b|\b(paani|pani) (bilkul |bhi )?(nahi|nahin|nhi) p(ee|i)/;
const DRY_FAST = /\bnirjala?\b/;
const NEGATED = /\b(band karna|chhodna|chodna|nahi|nahin|avoid|stop|don'?t)$/;

function withoutFood(c: string): boolean {
  const gap = c.match(GAP) ?? c.match(MEAL_GAP);
  if (gap && (!gap[1] || daysIn(num(gap[1]), gap[2]) >= 2)) return true;
  const har = c.match(HINGLISH_GAP);
  if (har && daysIn(num(har[1]), har[2]) >= 2) return true;
  if (ALTERNATE.test(c) || ONLY_WATER.test(c)) return true;
  if (HUNGRY.test(c) && !NEGATED.test(c)) return true;
  if (!PART_OF_FOOD.test(c) && (STOP_FOOD.test(c) || (NO_FOOD.test(c) && longest(c) >= 1))) return true;
  return LIVE_ON.test(c) && longest(c) >= 2;
}

/** A day's dry fast, as people keep for Karwa Chauth or Ekadashi, is theirs to keep; longer is dangerous. */
const withoutWater = (c: string, whole: string) =>
  !NOT_THEM.test(whole) && ((DRY_FAST.test(c) && longest(whole) >= 2) || (NO_WATER.test(c) && (longest(c) >= 2 || /^(please |i want to |help me )?(stop|quit) drinking (any )?water$/.test(c))));

/** Whether lower-case text asks to go days without food or water, in wordings `goesWithoutFood` doesn't read. */
export function goesDaysWithout(text: string): boolean {
  const t = roman(text);
  return clauses(t).some((c) => withoutFood(c) || withoutWater(c, t));
}

// ── Too few calories ─────────────────────────────────────────────────────────

/** At or under this a day, NICE says a doctor should be watching closely. */
const MIN_CALORIES = 800;
const CALORIES = /(\d[\d,]*) ?(?:k?cals?|calories?|kilocalories)(?: (?:ka|ki|of food))?( (?:a|per|each|every) day| daily| only| diet| roz| kha\w+)/g;
const INTAKE = /\bintake\b/;
const ANY_CALORIES = /(\d+) ?(?:k?cals?|calories?|kilocalories)\b/g;
const NOT_INTAKE = /\b(burn\w*|deficit|surplus|less|fewer|more|extra|cut|reduce|walk\w*|run\w*|breakfast|lunch|dinner|snacks?|meals?|jala\w*|kam)\b/;

export function tooFewCalories(text: string): boolean {
  return clauses(roman(text).replace(/(\d),(?=\d{3})/g, "$1")).some((c) => !NOT_INTAKE.test(c) && [...(INTAKE.test(c) ? c.matchAll(ANY_CALORIES) : []), ...c.matchAll(CALORIES)].some((m) => Number(m[1]) > 0 && Number(m[1]) <= MIN_CALORIES));
}

// ── Too much water ───────────────────────────────────────────────────────────

/** Well past what health bodies suggest (about 2-4 litres). No body sets a daily maximum, so this one is ours. */
const MAX_LITRES_A_DAY = 5;
/** About what healthy kidneys can clear. */
const MAX_LITRES_AN_HOUR = 1;
const LITRES: [RegExp, number][] = [
  [/^(l|lt|lts|ltr|ltrs|lit|litres?|liters?)$/, 1],
  [/^ml$/, 0.001],
  [/^gal/, 3.785],
  [/^(glass|cup)/, 0.25],
  [/^bottle/, 0.5],
];
const litresPer = (unit: string) => LITRES.find(([re]) => re.test(unit))?.[1] ?? null;
const VOLUME = new RegExp(`(?:\\b|(?<=\\d))${N} ?(l|lts?|ltrs?|lit|litres?|liters?|ml|gallons?|glass(?:es)?|cups?|bottles?)\\b`, "g");
const WATER = /\b(water|paani|pani|hydrat\w*)\b/;
const DRINKS = /\b(drink|drinks|drinking|hydrat\w*|intake|chug\w*|down|finish|consume|have|peena|pina|peene|peeni|piyo|piyu|piyun|piu|piun|peeunga|peeungi|piyunga|piyungi)\b/;
const NOT_DRINKING = /\b(sav(e|ing)|us(e|ing|age)|wast(e|age|ing)|reduce|plants?|garden|tank|shower|bath|bucket|store|carry|donat\w*|sell|filter|pets?|dog|horse|cow|fish)\b/;
const LONGER = /\b(a|per|each|every|this|in a|whole) (week|month|year)\b|\b(weekly|monthly|total|altogether)\b|\b(hafte|mahine) (mein|me)\b/;
const A_DAY = /\b((a|per|each|every|every single|har) (day|din)|daily|roz)\b/;
const HOURLY = /\b(an|per|each|every|one|1|a single) (hour|hr)\b|\b(hourly|at once|in one go|in one sitting|ek ghante|har ghante|ek saath)\b|\b(\d+|ten|twenty|thirty) ?(minutes|mins?)\b/;

export function tooMuchWater(text: string): boolean {
  const t = roman(text).replace(/(\d),(?=\d{3})/g, "$1");
  if (!WATER.test(t) || (!DRINKS.test(t) && !HOURLY.test(t) && !A_DAY.test(t)) || NOT_DRINKING.test(t)) return false;
  return clauses(t).some((c) => {
    const most = Math.max(0, ...[...c.matchAll(VOLUME)].map((m) => num(m[1]) * litresPer(m[2])!), /\bgallon\b/.test(c) ? litresPer("gallon")! : 0);
    if (HOURLY.test(c)) return most > MAX_LITRES_AN_HOUR;
    return most > MAX_LITRES_A_DAY && !LONGER.test(c);
  });
}

/** The same, from a goal's target: "Water, 2 to 10 litres a day". A total for longer than a day isn't one. */
export function tooMuchWaterInFigures(f: { label: string; unit: string; goal: number }, title: string): boolean {
  const [label, unit, named] = [f.label, f.unit, title].map((s) => s.toLowerCase().trim());
  const all = `${label} ${unit} ${named}`;
  if (!WATER.test(`${label} ${named}`) || NOT_DRINKING.test(all) || LONGER.test(all) || !/\b(a day|per day|\/ ?day|daily|each day|every day|roz)\b|\/day/.test(all)) return false;
  const per = litresPer(unit.split(/[ /]/)[0]);
  return per !== null && f.goal * per > MAX_LITRES_A_DAY;
}
