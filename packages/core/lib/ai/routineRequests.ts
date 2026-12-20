/**
 * Whether a message asks to stop or change one of the person's routines. The
 * Assistant can't do that, so it says so; but a new goal that only shares a word
 * with a routine ("I want to walk more") has to stay a goal.
 *
 * So the request must be aimed: a verb that stops or changes something, then the
 * routine's name, with nothing between but small words. What follows may be any
 * time or amount. If anything else follows, the rules can't tell what is meant
 * ("cut down my reading list"), and the model is asked.
 *
 * Pure and React-free.
 */

export interface NamedRoutine {
  id: string;
  title: string;
}

export type RoutineRequest =
  /** Stop or change it. No id when the words fit more than one routine. */
  | { kind: "stop" | "change"; routineId?: string }
  /** Aimed at one, but it says more than these rules can read. */
  | { kind: "unsure" };

export const norm = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const set = (words: string) => new Set(words.split(" "));

// ── The verb ─────────────────────────────────────────────────────────────────

const LEAD =
  /^(?:(?:please|pls|can|could|would|will|you|we|i|i'm|i've|i'd|i'll|just|really|now|maybe|ok|okay|hey|so|want|wanna|need|have|had|like|love|going|gonna|decided|thinking|of|to|let's|let|me|help|should|better|try|trying) )+/;
const STOP =
  /^(?:delet(?:e|ing)|remov(?:e|ing)|cancel(?:l?ing)?|stop(?:ping)?|quit(?:ting)?|end(?:ing)?|paus(?:e|ing)|abandon(?:ing)?|ditch(?:ing)?|giv(?:e|ing) up(?: on)?|get(?:ting)? rid of|drop(?:ping)?(?: out of)?|scrap(?:ping)?|archiv(?:e|ing)|tak(?:e|ing) (?:a |an |one |two |\d+ )?(?:\w+ )?(?:break|weeks?|months?|days?) (?:off )?from)(?: (?:doing|having|going to))? /;
const CHANGE =
  /^(?:chang(?:e|ing)|mov(?:e|ing)|shift(?:ing)?|reschedul(?:e|ing)|adjust(?:ing)?|edit(?:ing)?|tweak(?:ing)?|short(?:en|ening)|length(?:en|ening)|lighten(?:ing)?|extend(?:ing)?|reduc(?:e|ing)|increas(?:e|ing)|lower(?:ing)?|cut(?:ting)?|skip(?:ping)?|postpon(?:e|ing)|push(?:ing)?|swap(?:ping)?|halve|double|eas(?:e|ing) (?:up|off)(?: on)?|go(?:ing)? (?:easy|easier) on|tak(?:e|ing) it easy on|(?:scal|dial)(?:e|ing)? back|slow(?:ing)? down|hold(?:ing)? off(?: on)?|add (?:another )?\d+ (?:more )?(?:mins?|minutes?|hours?|days?|sessions?) (?:more )?(?:to|onto)|(?:do|have) (?:less|fewer|shorter|lighter|easier)|less|fewer|shorter|lighter|easier)(?: (?:doing|going to))? /;
/** Says nothing on its own: "make yoga" needs "shorter". */
const MAKE = /^(?:mak(?:e|ing)|set|keep|put|switch|turn) /;
// Wishing for a change is as often a new goal: "I want to change my diet".
const WISHED = /\b(?:want|wanna|need|like|love|help)\b/;
const OPEN_ENDED = /^(?:chang|increas|extend|lengthen)/;
const NO_LONGER = /^(?:i )?(?:(?:don't|dont|do not|no longer) (?:want|wanna|need|feel like|like)(?: to)?(?: (?:do|doing|have|having))?|(?:(?:i'm|am) )?(?:done|finished) with) /;

// ── Around the name ──────────────────────────────────────────────────────────

/** May stand between the verb and the name. */
const BEFORE = set(
  "the my our all of on off from out down back some this that a bit little daily weekly regular usual whole entire today's tomorrow's tonight's " +
    "monday's tuesday's wednesday's thursday's friday's saturday's sunday's morning evening afternoon night lunchtime " +
    "min mins minute minutes hour hours day days session sessions",
);
const COMPARED = "lighter easier shorter longer harder heavier less more fewer earlier later";
/** Times, amounts and small words: what may follow the name and leave the request clear. */
const AFTER = set(
  `${COMPARED} a an the my our for to by at on in of off from until till til every each per next this that coming last end start and or then now please pls thanks ` +
    "today tonight tomorrow weekday weekdays weekend weekends morning mornings evening evenings afternoon afternoons night nights noon midday lunch lunchtime breakfast dinner before after " +
    "monday mondays tuesday tuesdays wednesday wednesdays thursday thursdays friday fridays saturday saturdays sunday sundays mon tue tues wed thu thur thurs fri sat sun " +
    "january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec " +
    "summer winter spring autumn fall christmas new year years " +
    "one two three four five six seven eight nine ten twelve fifteen twenty thirty forty half twice once couple few " +
    "min mins minute minutes hour hours hr hrs day days week weeks month months time times session sessions am pm o'clock " +
    "bit little slightly much lot again only just instead altogether completely entirely totally forever anymore any it away while temporarily permanently " +
    "hold pause down up back out routine plan schedule as well too long possible if i'm am",
);
const CHANGED = new RegExp(`\\b(?:${COMPARED.replaceAll(" ", "|")}|hold|pause|off)\\b|^(?:to|for|at|on|from) `);
const THEN_IT = /\b(?:make|move|change|shift|cut|pause|skip|stop|shorten|drop|cancel|reduce|edit) (?:it|this|them)\b/;

// Too common to say which routine is meant. Such a title counts only in full.
const WEAK = set(
  "morning evening afternoon night bedtime work weight time life home body health healthy good better best stress money food week weekend day " +
    "daily weekly plan routine habit training build project and the for with my new",
);

const GLUE = set("the a an my our and for with of to in at on");

/** "No smoking": stopping what it names is the goal, not the routine. */
const ABOUT_STOPPING = /^(?:no|not|quit|quitting|stop|stopping|without|less|avoid) /;

/** How many words from `at` on name the routine, or 0. */
function nameAt(words: readonly string[], at: number, title: readonly string[]): number {
  if (title.every((w, i) => words[at + i] === w)) return title.length > 1 || !WEAK.has(title[0]) ? title.length : 0;
  const key = (w: string) => w.length >= 4 && !WEAK.has(w);
  const matches = (w: string | undefined) =>
    !!w && key(w) && title.some((tw) => key(tw) && (w.startsWith(tw.slice(0, 5)) || tw.startsWith(w.slice(0, 5))));
  let end = at;
  while (matches(words[end])) end++;
  return end - at;
}

/**
 * Whether the words only resemble part of a longer name: "drinking" for "Drink
 * water". "Stop drinking" is a goal, so that isn't enough to say which is meant.
 */
function isLoose(said: readonly string[], all: readonly string[], title: readonly string[]): boolean {
  const same = (a: string, b: string) => a.replace(/s$/, "") === b.replace(/s$/, "");
  if (said.some((w) => title.some((tw) => same(w, tw)))) return false;
  // One unsaid word is the one they resemble; another means the name is longer.
  return title.filter((tw) => !GLUE.has(tw) && !all.some((w) => same(w, tw))).length > 1;
}

type Reading = "stop" | "change" | "unsure" | null;

function read(text: string, title: readonly string[]): Reading {
  const lead = text.match(LEAD)?.[0] ?? "";
  const request = text.slice(lead.length);
  const all = text.split(" ");
  let loose = false;
  /** What follows the name, when the words start with it; null when they don't. */
  const afterName = (words: readonly string[]): string[] | null => {
    let at = 0;
    for (;;) {
      const n = nameAt(words, at, title);
      if (n) {
        loose = isLoose(words.slice(at, at + n), all, title);
        return words.slice(at + n);
      }
      if (at >= words.length || !(BEFORE.has(words[at]) || /^\d+$/.test(words[at]) || title.includes(words[at]))) return null;
      at++;
    }
  };
  const readable = (rest: readonly string[]) => !loose && rest.every((w) => AFTER.has(w) || /^\d+(?:am|pm|min|h)?$/.test(w));
  const take = (re: RegExp, from: string) => {
    const verb = from.match(re)?.[0];
    const rest = verb === undefined ? null : afterName(from.slice(verb.length).split(" "));
    return rest && { verb: verb!, rest };
  };

  const ended = take(NO_LONGER, text) ?? take(STOP, request);
  if (ended) return readable(ended.rest) ? "stop" : "unsure";

  const changed = take(CHANGE, request);
  if (changed) return readable(changed.rest) && !(OPEN_ENDED.test(changed.verb) && !changed.rest.length && WISHED.test(lead)) ? "change" : "unsure";

  const made = take(MAKE, request);
  if (made) return made.rest.length && readable(made.rest) && CHANGED.test(made.rest.join(" ")) ? "change" : "unsure";

  // The name first: "my diet is too strict, make it easier", "I want to do yoga less".
  const rest = afterName(request.replace(/^(?:do|doing|have) /, "").split(" "));
  if (!rest) return null;
  const after = rest.join(" ");
  if (THEN_IT.test(after)) return "change";
  return /\btoo\b/.test(after) || (readable(rest) && /\b(?:less|fewer|shorter|lighter|easier)\b/.test(after)) ? "unsure" : null;
}

/** The request a message makes of a routine, or null when it makes none. `t` is already `norm`ed. */
export function routineRequest(t: string, routines: readonly NamedRoutine[]): RoutineRequest | null {
  const found: { id: string; title: string; reading: Exclude<Reading, null> }[] = [];
  for (const r of routines) {
    const title = norm(r.title);
    if (!title || ABOUT_STOPPING.test(title)) continue;
    const reading = read(t, title.split(" "));
    if (reading) found.push({ id: r.id, title, reading });
  }
  // Two that share a word: the one named in full, if one is.
  const full = found.filter((f) => ` ${t} `.includes(` ${f.title} `));
  const meant = found.length > 1 && full.length === 1 ? full : found;
  const clear = meant.find((f) => f.reading !== "unsure");
  if (!clear) return meant.length ? { kind: "unsure" } : null;
  return { kind: clear.reading as "stop" | "change", routineId: meant.length === 1 ? clear.id : undefined };
}

/** The routines a word on a draft can mean: a word the draft uses itself means the draft. */
export function routinesBeside<R extends NamedRoutine>(routines: readonly R[], shown: readonly (string | undefined)[]): R[] {
  const words = shown.map((s) => norm(s ?? "").split(" "));
  return routines.filter((r) => {
    const title = norm(r.title).split(" ");
    return !words.some((w) => w.some((_, at) => nameAt(w, at, title) > 0));
  });
}
