/**
 * How the Assistant talks.
 *
 *  - `checkReply`: the model's own 1-2 sentences next to a card, accepted only
 *    if they're short, plain and quote no number that isn't in what it was
 *    given or what it drafted. Otherwise the app's own sentence is used.
 *  - `line`: the app's fixed sentences, in a few wordings each, picked by a
 *    seed so they don't read as the same canned text every time. No model.
 *
 * Pure and React-free.
 */

export const REPLY_MAX_CHARS = 220;
const HYPE = /\b(amazing|awesome|incredible|crush(?:ing)?|epic|let'?s go|you'?ve got this|super excited|fantastic)\b/i;
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;

function numbersIn(text: string): string[] {
  // "1,50,000" and "150,000" are one number each.
  return (text.match(/\d{1,3}(?:,\d{2})*,\d{3}(?:\.\d+)?|\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, ""))));
}

/** Every number in what the model was given or drafted, as allowed strings. */
export function allowedNumbers(...sources: unknown[]): Set<string> {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "number") out.add(String(v));
    else if (typeof v === "string") numbersIn(v).forEach((n) => out.add(n));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  sources.forEach(walk);
  return out;
}

/**
 * The model's reply, cleaned, or null when it can't be shown: empty, a list,
 * hype or emoji, more than two sentences, or a number it made up.
 */
export function checkReply(raw: unknown, allowed: ReadonlySet<string>): string | null {
  if (typeof raw !== "string") return null;
  let text = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim()
    .replace(/^["'“]+|["'”]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length < 8) return null;
  if (/^\s*([-*•]|\d+[.)])\s/.test(text) || /\n\s*[-*•]/.test(raw)) return null;
  if (HYPE.test(text) || EMOJI.test(text)) return null;
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g) ?? [text];
  if (sentences.length > 2) text = sentences.slice(0, 2).join("").trim();
  if (text.length > REPLY_MAX_CHARS) return null;
  if (numbersIn(text).some((n) => !allowed.has(n))) return null;
  if (!/[.!?]$/.test(text)) text += ".";
  return text;
}

// ── The app's own lines ──────────────────────────────────────────────────────

export const LINES = {
  goalIntro: ["Here's how I'd frame it. Tap anything to change it.", "This is the shape I'd give it. Tap a row to change it.", "Here's a first take. Change anything that's off."],
  goalChanged: ["Changed it:", "Updated:", "Reworked it:"],
  milestonesIntro: ["Checkpoints along the way. Tap one to change it:", "Here are the markers to aim for:", "The route, in checkpoints:"],
  milestonesChanged: ["Updated the milestones:", "Moved the checkpoints:"],
  phasesChanged: ["Updated the weeks:", "Reworked the build-up:"],
  prefsAsk: ["How many days a week can you give it, and when suits you?", "How often can you fit it in, and what time of day works?"],
  catchUpDone: ["Done. They're on your Today list on those days.", "Moved. You'll see them on Today."],
  actReady: ["Here it is. Nothing changes until you tap.", "Ready when you are:", "Like this?"],
  catchUpSkip: ["OK, left as they are.", "Fine, nothing moved."],
  adjustDone: ["Changed. Anything else?", "Done. Anything else to tweak?"],
  adjustCancel: ["Left it as it was.", "No change made."],
  backToDraft: ["Back to your plan draft:", "Picking up where we were:"],
  nothingToChange: ["That wouldn't change anything I can see. Say it another way?", "I couldn't see what to change there. Try it another way?"],
} as const satisfies Record<string, readonly string[]>;

export type LineKey = keyof typeof LINES;

/** One wording of a fixed line. The same seed always gives the same wording. */
export function line(key: LineKey, seed: number): string {
  const options = LINES[key];
  return options[Math.abs(Math.floor(seed)) % options.length];
}

/** A small number from a string, for seeding `line` with a message id. */
export function seedOf(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** The opener's greeting for the time of day. */
export function greeting(now: Date = new Date()): string {
  const h = now.getHours();
  return h < 5 ? "Working late." : h < 12 ? "Morning." : h < 17 ? "Afternoon." : "Evening.";
}
