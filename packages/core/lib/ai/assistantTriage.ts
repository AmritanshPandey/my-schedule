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
 *  - unknown: anything else, which is the only case that asks the model.
 *
 * Wrongly calling real text noise is worse than asking the model, so the
 * noise rules are deliberately narrow.
 */

import type { IntentKind } from "./assistantIntents";

export type Triage =
  | { kind: "noise" | "smalltalk" | "vague" | "goal" | "unknown" }
  | { kind: "intent"; intent: Exclude<IntentKind, "newPlan" | "unclear">; planId?: string };

export interface TriageContext {
  plans: ReadonlyArray<{ id: string; title: string }>;
}

/** Trimmed, single-spaced and capped, so a pasted essay can't fill the model's context. */
export function cleanInput(text: string, max = 300): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t;
}

const norm = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

function isNoise(raw: string): boolean {
  const chars = raw.replace(/\s/g, "");
  if (!chars) return true;
  const letters = chars.replace(/[^a-zA-Z]/g, "");
  if (letters.length < 2) return true;
  if (letters.length / chars.length < 0.5) return true; // "1234", "????", "!!a!!"
  if (/^(.)\1+$/i.test(chars)) return true; // "kkkkk"
  const words = norm(raw).split(" ").filter(Boolean);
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
const CATCH_UP = /\b(fell|falling|fallen|got|getting|i'?m|am|been) behind\b|\bbehind on\b|\bmissed\b|\bcatch(ing)? up\b|\bskipped\b/;
const PROGRESS = /\bhow (am i|i'?m|have i been|did i) doing\b|\bhow did i do\b|\bmy progress\b|^progress\b|\bstats\b|\bstreak\b|\bhow('?s| is) it going\b/;
const ADJUST = /\b(change|move|shift|reschedule|lighter|heavier|easier|harder|less|more|fewer|shorter|longer|reduce|increase|cut|adjust|edit|tweak|evenings?|mornings?)\b/;
const GOAL =
  /\b(run|running|jog|jogging|marathon|5k|10k|read|reading|learn|learning|lose|losing|gain|save|saving|build|ship|launch|write|writing|practi[cs]e|meditat\w*|study|studying|finish|get better|improve|train|training|swim|cycle|cycling|bike|lift|walk|sleep|quit|cook|code|coding|draw|pass|prepare|master|become|grow|earn|pay off|fit|fitter|healthy|healthier|stronger|habit|exam|course|language)\b/;
const QUANTITY = /\b\d+(\.\d+)?\s?(k|km|kms|kg|kgs|lb|lbs|books?|pages|words|mins?|minutes|hours?|hrs?|days|weeks|months|miles|mi|reps|songs|chapters|%)\b/;
const DEADLINE = /\bby (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|next|the end|end of|summer|winter|spring|autumn|fall|\d)/;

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
  return hits.length === 1 ? hits[0].id : undefined;
}

export function triage(rawText: string, ctx: TriageContext): Triage {
  const raw = cleanInput(rawText);
  if (isNoise(raw)) return { kind: "noise" };
  const t = norm(raw);
  if (!t) return { kind: "noise" };
  if (SMALLTALK.has(t) || SMALLTALK.has(t.replace(/ (please|pls|thanks)$/, ""))) return { kind: "smalltalk" };

  if (CATCH_UP.test(t)) return { kind: "intent", intent: "catchUp" };
  if (PROGRESS.test(t)) return { kind: "intent", intent: "progress" };
  if (TODAY.test(t)) return { kind: "intent", intent: "today" };
  const planId = namedPlan(t, ctx.plans);
  if (ADJUST.test(t) && (planId || /\b(my|a|the) (plan|schedule)\b/.test(t))) return { kind: "intent", intent: "adjustPlan", planId };

  const content = t.split(" ").filter((w) => !FILLER.has(w));
  // "I want to learn" says how, not what: ask what for.
  if (!content.length || (content.length === 1 && OBJECTLESS.has(content[0]))) return { kind: "vague" };
  if (GOAL.test(t) || QUANTITY.test(t) || DEADLINE.test(t)) return { kind: "goal" };
  return { kind: "unknown" };
}

// ── Asking what they want ────────────────────────────────────────────────────

const EXAMPLES: ReadonlyArray<{ topic: RegExp; goal: string }> = [
  { topic: /fit|run|sport|workout|gym|exercise|train|cardio|health/, goal: "Run a 5K in 8 weeks" },
  { topic: /read|book/, goal: "Read 12 books this year" },
  { topic: /language|spanish|french|german|japanese|italian/, goal: "Hold a 10-minute conversation in Spanish by June" },
  { topic: /learn|study|course|skill|school|exam/, goal: "Finish an online course in 6 weeks" },
  { topic: /work|career|project|business|side|deep|code|ship/, goal: "Ship a side project in 6 weeks" },
  { topic: /mind|meditat|well|calm|stress|sleep/, goal: "Meditate 10 minutes a day for a month" },
  { topic: /money|financ|save|budget/, goal: "Save $1,000 in 3 months" },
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
