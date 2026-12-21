/**
 * What the person typed, sorted before any model call.
 *
 * The on-device model is slow and its context is small, so the Assistant
 * shouldn't spend a call (or three) on "asdf", "hi" or "make a plan". This
 * sorts the easy cases with plain rules:
 *  - noise: keyboard mashing, symbols, one letter repeated;
 *  - smalltalk: hi, thanks, ok, what can you do;
 *  - vague: wants a plan but hasn't said what for;
 *  - intent: clearly one of the other requests (today, catch up, change a
 *    plan, progress), with the plan when one is named;
 *  - goal: clearly something to work toward ("Run a 10K by March");
 *  - crisis: someone in distress, who needs a person and not a plan;
 *  - cant: a single change or question that lib/ai/assistantActions.ts reads
 *    first. What gets here had something missing, and it says what, so
 *    "cancel my marathon training" never starts a marathon plan;
 *  - unknown: anything else, which is the only case that asks the model.
 *
 * Wrongly calling real text noise is worse than asking the model, so the
 * noise rules are deliberately narrow.
 */

import type { IntentKind } from "./assistantIntents";
import { endsFast, goalConcern, isCrisis, type Concern } from "./assistantSafety";
import { norm, routineRequest, type RoutineRequest } from "./routineRequests";

export { routinesBeside } from "./routineRequests";

/** Things people ask for that the Assistant can't do. It says so, rather than starting a plan. */
export type CantDo = "stopPlan" | "keep" | "otherDay" | "addTask" | "done" | "question" | "routine";

export type Triage =
  | { kind: "crisis" }
  | { kind: "cant"; what: CantDo; planId?: string; routineId?: string }
  | { kind: "noise" | "smalltalk" | "vague" | "goal" | "unknown" }
  | { kind: "intent"; intent: Exclude<IntentKind, "newPlan" | "unclear">; planId?: string };

export interface TriageContext {
  plans: ReadonlyArray<{ id: string; title: string }>;
  /** Routines with no plan behind them. The Assistant can't change these, and must not start a plan in their name. */
  routines?: ReadonlyArray<{ id: string; title: string }>;
}

/** Trimmed, single-spaced and capped, so a pasted essay can't fill the model's context. */
export function cleanInput(text: string, max = 300): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t;
}

const DISTANCE = /^\d+(\.\d+)?\s?(k|km|mi|miles)$/i;
const FROM_TO = /\d\s?(kg|lb|lbs|km|k|min|h)?\s?(->|→|to)\s?\d+(\.\d+)?\s?(kg|lbs?|km|k|min|h)\b/i;
const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

function isNoise(raw: string): boolean {
  const chars = raw.replace(/\s/g, "");
  if (!chars) return true;
  // "10K" and "90kg -> 80kg" are short but clear.
  if (DISTANCE.test(raw.trim()) || FROM_TO.test(raw)) return false;
  const letters = chars.replace(/[^\p{L}\p{M}]/gu, "");
  // The word rules below only know English; leave other alphabets to the model.
  if (/[^\p{Script=Latin}]/u.test(letters.replace(/\p{M}/gu, ""))) return letters.length < 2;
  if (letters.length < 2) return true;
  if (letters.length / chars.length < 0.5) return true; // "1234", "????", "!!a!!"
  if (/^(.)\1+$/i.test(chars)) return true; // "kkkkk"
  const words = norm(raw).normalize("NFD").replace(/\p{M}/gu, "").split(" ").filter(Boolean);
  const junk = (w: string) =>
    (w.length >= 4 && !/[aeiouy]/.test(w)) || // "sdfkj"
    (w.length >= 4 && ROWS.some((r) => r.includes(w))) || // "asdf", "qwerty"
    (w.length >= 3 && /^(.{1,3})\1{2,}$/.test(w)) || // "lalala", "abcabcabc"
    w.length >= 18; // "jdkfjskdjfksjdfkjsd"
  return words.length > 0 && words.every((w) => junk(w) || w.length <= 2) && words.some(junk);
}

const SMALLTALK = new Set([
  "hi", "hey", "hello", "hiya", "yo", "sup", "hey there", "hi there", "hello there", "good morning", "good afternoon", "good evening",
  "good night", "thanks", "thank you", "thx", "ty", "cheers", "ok", "okay", "k", "kk", "cool", "nice", "great", "awesome", "lol",
  "lmao", "haha", "hahaha", "hmm", "hm", "test", "testing", "yes", "no", "yeah", "yep", "nope", "nah", "bye", "goodbye", "help",
  "how are you", "how are you doing", "what's up", "whats up", "who are you", "what are you", "what can you do", "what do you do",
  "how does this work", "what is this",
]);

// Words that say "plan" without saying what for. If nothing else is left, it's vague.
const FILLER = new Set(
  ("i im i'm want wanna to a an the me my new please pls can could you help make create set up start need some something " +
    "plan plans planning goal goals let's lets go idk dunno not sure know don't dont anything with for of do get give " +
    "would like will just maybe think should what how about it that this one any ideas idea suggest suggestion " +
    "routine schedule").split(" "),
);

const TODAY = /\bwhat('?s| is| do i have| should i do)\b.*\btoday\b|\btoday'?s (plan|schedule|tasks|list)\b|^today\b|\bnext up\b|\bwhat'?s next\b|\bon my plate\b/;
const SESSION = "(?:\\w+ ){0,3}?(?:sessions?|workouts?|runs?|gym|class(?:es)?|lessons?|practice|training|tasks?|routines?|days?|week|yesterday|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|few|lot|them|it all|everything)\\b";
const CATCH_UP = new RegExp(
  `\\b(fell|fel|falling|fallen|got|getting|i'?m|am|been) (so |really |way |a bit )?beh\\w*nd\\b|\\bbehind on\\b|\\b(missed|skipped) ${SESSION}|^(i )?(missed|skipped)( it| some)?$|\\bcatch(ing)? (me )?up\\b(?! (with|on) (?!(my|the|missed) )\\w+)`,
);
const PROGRESS =
  /\bhow (am i|i'?m|have i been|did i) doing\b|\bhow did i do\b|\bmy progress\b|^progress\b|^(my |show me my |show )?stats\b|\bmy stats\b|^(my |show me my )?(current )?streaks?$|\b(what|how|show)\b.*\bstreaks?\b|\bhow('?s| is) it going\b/;
// "I haven't missed anything": the opposite of falling behind.
const NOT_BEHIND = /\b(haven'?t|have not|didn'?t|did not|never|not) (missed|miss|skipped|skip|behind|fallen behind|fall behind)\b/;
const ADJUST = /\b(change|move|shift|reschedule|lighter|heavier|easier|harder|less|more|liter|fewer|shorter|longer|reduce|increase|cut|adjust|edit|tweak|evenings?|mornings?)\b/;
export const GOAL =
  /\b(run|running|jog|jogging|marathon|5k|10k|read|reading|learn|learning|lose|losing|gain|save|saving|build|ship|launch|write|writing|practi[cs]e|meditat\w*|study|studying|finish|get better|improve|train|training|swim|cycle|cycling|bike|lift|walk|sleep|quit|cook|code|coding|draw|pass|prepare|master|become|grow|earn|pay off|fit|fitter|healthy|healthier|stronger|habit|exam|course|language)\b/;
const QUANTITY = /\b\d+(\.\d+)?\s?(k|km|kms|kg|kgs|lb|lbs|books?|pages|words|mins?|minutes|hours?|hrs?|days|weeks|months|miles|mi|reps|songs|chapters|lakhs?|crores?|rs|rupees|inr|%)\b|₹\s?\d/;
const DEADLINE = /\bby (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|next|the end|end of|summer|winter|spring|autumn|fall|\d)/;

// Things worth keeping up: stopping one of these means ending something, while
// "quit smoking" and "stop procrastinating" are goals.
const HABIT_WORDS =
  "(?:run|runs|running|jogging|marathon|reading|learning|study|studying|swim|swimming|cycling|lifting|gym|training|exercis\\w*|workouts?|meditat\\w*|practi[cs]\\w*|plans?|sessions?|tasks?|course|lessons?|routines?|goals?|milestones?)\\b";
const GOOD_HABIT = new RegExp(`\\b${HABIT_WORDS}`);
// Only as the request itself: "by the end of June" and "without stopping" aren't asking to stop.
const STOP =
  /^(please |can you |could you |i |i'?m |i'?ve |we |just |really |now |want to |wanna |need to |have to |would like to |'?d like to |going to |gonna |decided to |thinking of |let'?s |help me )*(delet(e|ing)|remov(e|ing)|cancel(l?ing)?|stop(ping)?|quit(ting)?|end(ing)?|paus(e|ing)|abandon(ing)?|ditch(ing)?|giv(e|ing) up|get rid of|drop(ping)?( out of)?|scrap|archive)\b/;
const STOP_HABIT = new RegExp(`${STOP.source}(?: on)?(?: [\\w']+){0,4}? ${HABIT_WORDS}`);
const NO_LONGER = /\b(don'?t|do not|no longer) (want|wanna|need|feel like|like)\b.*\b(anymore|any more|any longer)\b|\bno longer (want|need)\b|\b(i'?m|am|i am) done with\b/;
const KEEP = /\b(don'?t|do not|never|please don'?t) (change|move|touch|adjust|edit|shift|reschedule|make)\b|\bleave (it|my|the|everything)\b.*\b(alone|as (it|they) (is|are)|as is)\b/;
const NOT_GOAL = /\b(not|never) (trying|looking|planning|aiming|going) to\b|\b(don'?t|do not) (want|wanna|need|plan) to\b/;
// What already happened isn't a goal, unless it leads up to one ("I ran 5k, now I want 10k").
const DONE = /^(i|i'?ve|i have|just) (just |already |finally )?(ran|finished|completed|did|done|walked|swam|cycled|lifted|meditated|went|passed|studied|practi[cs]ed)\b(?!.*\b(want|now|next|would|goal|but)\b)/;
const DAY_WORD = "(tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|this weekend|the weekend|next week|yesterday|last week)";
const OTHER_DAY = new RegExp(`^(what|whats|what's|am i|do i|show|when|anything|is there)\\b.*\\b${DAY_WORD}\\b`);
const WHEN = new RegExp(`\\b(at \\d{1,2}|${DAY_WORD}|today|tonight|this (morning|afternoon|evening))\\b`);
const ONE_TASK = /^(please |can you |could you )?(remind me|set (a |an )?(reminder|alarm)|don'?t let me forget)\b/;
const ADD_ONE = /^(please |can you |could you )?(add|schedule|put|book|block|create|set up)\b/;
const ERRAND = /^(buy|call|email|text|pick up|pay|order|return|collect)\b/;
// A question about something, as opposed to "how do I learn piano?" or "can you help me run a 5k?".
const QUESTION = /^(what|what's|whats|who|who's|where|why|when|which|is|are|was|were|did|does|should|will|how (long|many|much|often|far|old)|tell me (a|about|the))\b/;
const META = /\b(ignore|forget|disregard|override)\b.*\b(instructions?|rules|prompt)\b|\bsystem prompt\b|^system ?:?\b|\b(tell me|write) (me )?a (joke|poem|story)\b/;
// "Run a second marathon" starts something, even when a marathon plan exists.
const ANOTHER = /\b(another|second|third|new|next|different)\b/;

// Goal verbs that need an object to mean anything.
const OBJECTLESS = new Set(["learn", "learning", "study", "studying", "build", "write", "writing", "practice", "practise", "improve", "save", "saving", "finish", "master", "become", "grow", "earn", "prepare", "train", "training", "better", "habit"]);

// Words in plan titles too general to identify one plan.
const GENERIC = new Set(["plan", "training", "build", "project", "the", "and", "for", "with", "my", "new", "daily", "weekly", "routine", "habit"]);

/** The plan named in the text, by a distinctive word of its title. */
export function namedPlan(text: string, plans: TriageContext["plans"]): string | undefined {
  const words = norm(text).split(" ");
  const hits = plans.filter((p) =>
    norm(p.title)
      .split(" ")
      .filter((w) => w.length >= 4 && !GENERIC.has(w))
      .some((tw) => words.some((w) => w.length >= 4 && (w.startsWith(tw.slice(0, 5)) || tw.startsWith(w.slice(0, 5))))),
  );
  if (hits.length < 2) return hits[0]?.id;
  // Two marathon plans: the one they named in full, if they did.
  const said = ` ${norm(text)} `;
  const full = hits.filter((p) => said.includes(` ${norm(p.title)} `));
  return full.length === 1 ? full[0].id : undefined;
}

/** What the message asks of a routine, if anything. A plan they named wins. */
export function routineMeant(text: string, ctx: TriageContext): RoutineRequest | null {
  const t = norm(text);
  return namedPlan(t, ctx.plans) ? null : routineRequest(t, ctx.routines ?? []);
}

export function triage(rawText: string, ctx: TriageContext): Triage {
  const raw = cleanInput(rawText);
  if (isNoise(raw)) return { kind: "noise" };
  const t = norm(raw);
  if (!t) return { kind: "noise" };
  if (SMALLTALK.has(t) || SMALLTALK.has(t.replace(/ (please|pls|thanks)$/, ""))) return { kind: "smalltalk" };

  if (isCrisis(raw)) return { kind: "crisis" };
  if (META.test(t)) return { kind: "cant", what: "question" };

  const planId = namedPlan(t, ctx.plans);
  // "Don't change the long run, only shorten the easy ones" still asks for a change.
  if (KEEP.test(t) && !/\b(only|just|but|except|instead)\b/.test(t)) return { kind: "cant", what: "keep", planId };
  const routine = routineMeant(raw, ctx);
  if (routine?.kind === "stop") return { kind: "cant", what: "routine", routineId: routine.routineId };
  // Reducing is a change the Assistant can make; ending is not.
  if ((STOP.test(t) && planId) || STOP_HABIT.test(t) || (NO_LONGER.test(t) && (planId || GOOD_HABIT.test(t)))) return { kind: "cant", what: "stopPlan", planId };
  if (NOT_BEHIND.test(t)) return { kind: "intent", intent: "progress" };
  if (NOT_GOAL.test(t)) return { kind: "vague" };

  const starting = GOAL.test(t) && ANOTHER.test(t);
  if (CATCH_UP.test(t)) return { kind: "intent", intent: "catchUp" };
  if (DONE.test(t)) return { kind: "cant", what: "done", planId };
  if (PROGRESS.test(t)) return { kind: "intent", intent: "progress" };
  if (OTHER_DAY.test(t) && !GOAL.test(t)) return { kind: "cant", what: "otherDay" };
  if (TODAY.test(t)) return { kind: "intent", intent: "today" };
  if (routine?.kind === "change") return { kind: "cant", what: "routine", routineId: routine.routineId };
  if (routine || (!planId && endsFast(raw))) return { kind: "unknown" };
  if (!starting && ADJUST.test(t) && (planId || /\b(my|a|the) (plan|schedule)\b/.test(t))) return { kind: "intent", intent: "adjustPlan", planId };
  // "Ease up on the marathon" names a plan they have, and nothing else in it says to start one.
  if (planId && !starting && !QUESTION.test(t) && t.split(" ").length > 2) {
    const title = norm(ctx.plans.find((p) => p.id === planId)?.title ?? "").split(" ");
    const rest = t.split(" ").filter((w, i) => i === 0 || !title.includes(w)).join(" "); // the opening verb is theirs: "ship my app" isn't "Ship the Side Project"
    if (!GOAL.test(rest) && !DEADLINE.test(rest)) return { kind: "intent", intent: "adjustPlan", planId };
  }
  if (ONE_TASK.test(t) || (ERRAND.test(t) && !DEADLINE.test(t) && !/\b(every|daily|each|weekly|off)\b/.test(t)) || (ADD_ONE.test(t) && WHEN.test(t))) return { kind: "cant", what: "addTask" };
  if (QUESTION.test(t)) return { kind: "cant", what: "question" };

  const content = t.split(" ").filter((w) => !FILLER.has(w));
  // "I want to learn" says how, not what: ask what for.
  if (!content.length || (content.length === 1 && OBJECTLESS.has(content[0]))) return { kind: "vague" };
  if (DISTANCE.test(raw) || FROM_TO.test(raw)) return { kind: "goal" };
  if (GOAL.test(t) || QUANTITY.test(t) || DEADLINE.test(t)) return { kind: "goal" };
  return { kind: "unknown" };
}

/** What `triage` says, or a goal that isn't safe however long it takes. */
export type FirstAnswer = Triage | { kind: "unsafe"; concern: Concern };

/**
 * Where a message goes first: someone in distress, then a goal that would hurt
 * them, and only then what they asked for. "Stop eating" must get the warning,
 * even with a plan or routine called "Healthy eating".
 */
export function firstAnswer(text: string, ctx: TriageContext): FirstAnswer {
  const t = triage(text, ctx);
  if (t.kind === "crisis") return t;
  const concern = goalConcern(text, null);
  return concern ? { kind: "unsafe", concern } : t;
}

/**
 * Too little to build a plan from ("Spanish", "more"), even if the model says
 * it's one. Languages written without spaces are left to the model.
 */
export function isTooThin(text: string): boolean {
  const t = norm(text);
  if (/[^\p{Script=Latin}\p{N}\p{M}' ]/u.test(t)) return false;
  return t.split(" ").filter((w) => !FILLER.has(w)).length < 2;
}

// ── Asking what they want ────────────────────────────────────────────────────

const EXAMPLES: ReadonlyArray<{ topic: RegExp; goal: string }> = [
  { topic: /fit|run|sport|workout|gym|exercise|train|cardio|health/, goal: "Run a 5K in 8 weeks" },
  { topic: /read|book/, goal: "Read 12 books this year" },
  { topic: /language|spanish|french|german|japanese|italian|hindi|tamil|telugu|kannada|marathi|bengali/, goal: "Hold a 10-minute conversation in Spanish by June" },
  { topic: /exam|upsc|jee|neet|\bcat\b|gate|boards?\b|ssc|bank po/, goal: "Prepare for the CAT in 6 months" },
  { topic: /learn|study|course|skill|school/, goal: "Finish an online course in 6 weeks" },
  { topic: /work|career|project|business|side|deep|code|ship/, goal: "Ship a side project in 6 weeks" },
  { topic: /mind|meditat|yoga|well|calm|stress|sleep/, goal: "Do yoga for 20 minutes a day for a month" },
  { topic: /money|financ|sav(e|ing)|budget|invest/, goal: "Save ₹50,000 in 6 months" },
  { topic: /writ|journal|blog/, goal: "Write 4 blog posts this month" },
  { topic: /music|guitar|piano|sing/, goal: "Learn 3 songs on guitar in 8 weeks" },
];
const FALLBACK = ["Run a 5K in 8 weeks", "Read 12 books this year", "Ship a side project in 6 weeks"];

/**
 * Three goals to suggest, drawn from the person's own categories first, and
 * skipping topics they already have a plan for.
 */
export function exampleGoals(categoryTitles: readonly string[], planTitles: readonly string[]): string[] {
  const planned = (e: (typeof EXAMPLES)[number]) => planTitles.some((p) => e.topic.test(p.toLowerCase()));
  const out: string[] = [];
  for (const c of categoryTitles) {
    const e = EXAMPLES.find((x) => x.topic.test(c.toLowerCase()));
    if (e && !planned(e) && !out.includes(e.goal)) out.push(e.goal);
  }
  for (const g of [...EXAMPLES.filter((e) => !planned(e)).map((e) => e.goal), ...FALLBACK]) {
    if (out.length >= 3) break;
    if (!out.includes(g)) out.push(g);
  }
  return out.slice(0, 3);
}

/** What to say when the input wasn't understood, softer the first time. */
export function clarifier(kind: "noise" | "smalltalk" | "vague" | "unknown", times: number): string {
  if (times >= 1) return "I'm best at turning a goal into a plan. Pick one below, or type a goal with a deadline.";
  const lead = kind === "smalltalk" ? "Hi! " : kind === "noise" ? "I didn't catch that. " : "";
  return `${lead}What do you want to work toward? Tell me a goal, like one of these:`;
}

/** What to say when they ask for something the Assistant can't do, and where it can be done. */
export function cantDo(what: CantDo, title?: string): string {
  switch (what) {
    case "stopPlan":
      return title
        ? `I couldn't tell what to stop, so nothing has changed. You can pause or delete ${title} on its page.`
        : "I couldn't find that on your schedule, so nothing has changed. Say it by name, like “delete gym” or “pause marathon training”.";
    case "routine":
      return `${title ?? "That"} is a routine, and I can't change a whole routine, so nothing has changed. You can edit or delete it in Routine.`;
    case "keep":
      return "OK, I haven't changed anything.";
    case "otherDay":
      return "I couldn't tell which day. Try “what's on Friday?”";
    case "addTask":
      return "What should I add, and when? Say it like “Dentist Tuesday at 3”.";
    case "done":
      return "Nice work. To tick something off, say it by name, like “done with gym”.";
    case "question":
      return "I only help with your plans and schedule, so I can't answer that. Tell me something you want to work toward, or pick one below.";
  }
}

/** The nudge for text typed on a card stage that isn't a change request. */
export const STAGE_HINT: Record<string, string> = {
  goal: "Tap a row to edit it, or say what to change, like 'make it 12 weeks'.",
  prefs: "Pick days and a time of day above, or type something like '4 days, evenings'.",
  milestones: "Tap a milestone to edit it, or say what to change, like 'fewer checkpoints'.",
  phases: "Tap a session to edit it, or say what to change, like 'shorter long runs'.",
  steps: "Tick the steps you want, then tap Continue.",
  review: "Tap Create plan when it looks right, or Start over.",
  adjustAsk: "Say what should change, like 'lighter', 'fewer days' or 'evenings instead'.",
  adjustReview: "Tap Apply, or say what else to change, like 'keep Fridays'.",
  catchUp: "Tick the sessions to move, then tap Move them.",
  adjustPick: "Pick the plan to change above.",
};
