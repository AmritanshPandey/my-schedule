/**
 * What a good plan looks like for each kind of goal, for the Assistant's plan
 * builder (assistantSchemas.ts prompts).
 *
 * Apple's on-device model is small: told only to "build up gradually", it
 * names a guitar plan's sessions after its milestones ("Play a more complex
 * song") and gives exam prep checkpoints like "Build a solid foundation".
 * A few lines about the kind of goal fix most of that: what to count, what a
 * checkpoint someone can tell they reached looks like, the usual sessions, and
 * how this kind of plan builds up safely.
 *
 * Only the one matching guide goes into a prompt, and each stage gets only its
 * own line, so the model's 4,096-token context isn't spent on the others.
 * Measured with scripts/assistant-eval (the plan cases).
 *
 * A goal with a worked example (planExamples.ts) uses that instead of the
 * kind's general lines; these cover the rest.
 *
 * Pure and React-free.
 */

import { fitCheckpoints, fitWeek, planExampleFor, type CountedFrom, type PlanExample } from "./planExamples";

export type PlanKind =
  | "weightLoss"
  | "sleep"
  | "exam"
  | "language"
  | "instrument"
  | "chess"
  | "art"
  | "writing"
  | "creator"
  | "project"
  | "cooking"
  | "mindfulness"
  | "running"
  | "strength"
  | "fitness"
  | "reading";

export interface PlanGuide {
  /** Left out when only an example fits. */
  kind?: PlanKind;
  /** What to count, for the goal step. */
  measure?: string;
  /** Checkpoints for this kind of goal, for the milestones step. */
  checkpoints: string;
  /** The usual weekly sessions, for the phases step. */
  sessions: string;
  /** Session names to fall back on when the model names one after a checkpoint. */
  names: string[];
  /** How it builds up, and its safe limits. */
  build: string;
  /** The last phase eases off before the day itself: a race, an exam. */
  taper?: boolean;
  /** The closest worked example, used in place of the lines above. */
  example?: PlanExample;
}

interface Entry extends PlanGuide {
  kind: PlanKind;
  match: RegExp;
}

// First match wins, so the more specific kinds come first: "lose 5 kg by
// running" is weight loss, "write my novel" is writing, not reading.
const GUIDES: Entry[] = [
  {
    kind: "weightLoss",
    match: /\b(lose|losing|lost|drop|shed)\b.*\b(weight|kg|kgs|kilos?|pounds|lbs|fat|belly)\b|\b(weight loss|fat loss|slim down|get lean)\b/i,
    measure: "Body weight in kg, from their weight now to their goal weight.",
    checkpoints: "Checkpoints are a weight or a habit they can tick off, like 'Weigh 80 kg' or 'Walk 8,000 steps a day for 2 weeks'.",
    sessions: "Usual sessions: Brisk walk, Strength workout, Cardio workout, Weekly meal prep.",
    names: ["Brisk walk", "Strength workout", "Cardio workout", "Weekly meal prep"],
    build: "Plan on losing about 0.5 kg a week, never more than 1 kg. Mix strength and cardio, and keep one session for planning meals.",
  },
  {
    kind: "sleep",
    match: /\b(sleep\w*|bed ?time|in bed by|insomnia|wake up earlier|waking up|night owl)\b/i,
    checkpoints: "Checkpoints are bedtimes held for a stretch, like 'In bed by 12:30 for a week', ending at their goal time.",
    sessions: "Usual sessions: Wind-down routine, Screens off, Morning light walk.",
    names: ["Wind-down routine", "Screens off", "Morning light walk"],
    build: "Move bedtime 15-30 minutes earlier each phase, and keep the same wake-up time every day.",
  },
  {
    kind: "exam",
    taper: true,
    match: /\b(exams?|(?:the|for|crack|clear|ace) cat|gmat|gre|upsc|jee|neet|gate|ielts|toefl|sat|ca inter|ca final|boards?|entrance|certification|certified|aws|azure|cfa|test prep|mock tests?)\b/i,
    measure: "Mock test score (percentile or %), if they gave a score now.",
    checkpoints: "Checkpoints are a part of the syllabus finished or a mock score reached, like 'Finish Quant syllabus once' or 'Score 80 percentile in a full mock'.",
    sessions: "Name sessions by section or topic, like Quant practice, Verbal practice, Sectional test, Full mock test, Mock review, Revision.",
    names: ["Topic practice", "Revision", "Sectional test", "Mock review"],
    build: "Cover the syllabus first and give the weakest section the most time. Add sectional tests, then a full mock every 1-2 weeks near the end, each followed by a review.",
  },
  {
    kind: "language",
    match: /\b(spanish|french|german|japanese|korean|mandarin|chinese|italian|portuguese|arabic|russian|hindi|tamil|telugu|kannada|marathi|bengali|urdu|english speaking|language|fluent|fluency|conversational|duolingo)\b/i,
    checkpoints: "Checkpoints are things they can do in the language, like 'Order food in Spanish' or 'Hold a 10-minute conversation'.",
    sessions: "Usual sessions: Vocabulary practice, Listening practice, Speaking practice, Grammar lesson, Conversation with a tutor.",
    names: ["Vocabulary practice", "Listening practice", "Speaking practice", "Grammar lesson", "Conversation with a tutor"],
    build: "Short sessions on most days beat one long one. Speak from the first phase, and give later phases more conversation.",
  },
  {
    kind: "instrument",
    match: /\b(guitar|piano|keyboard|violin|ukulele|drums?|flute|cello|bass guitar|sitar|tabla|harmonium|singing|sing|vocals|instrument)\b/i,
    measure: "Songs they can play all the way through, only if they named a number.",
    checkpoints: "Checkpoints are skills they can hear, like 'Switch between G, C and D cleanly' or 'Play one full song with the recording'.",
    sessions: "Usual sessions: Chord changes, Strumming patterns, Scales and finger exercises, Learn a song, Play along.",
    names: ["Chord changes", "Strumming patterns", "Scales and finger exercises", "Learn a song", "Play along"],
    build: "15-45 minutes on most days. Technique first, then songs; each phase adds a harder chord, pattern or song.",
  },
  {
    kind: "chess",
    match: /\b(chess|elo|lichess|chess\.com|rating)\b/i,
    measure: "Their rating, from now to the goal.",
    checkpoints: "Checkpoints are a rating reached or a skill shown, like 'Reach 1000 rating' or 'Solve 20 puzzles a day without hints'.",
    sessions: "Usual sessions: Tactics puzzles, Play rapid games, Review my games, Opening study, Endgame practice.",
    names: ["Tactics puzzles", "Play rapid games", "Review my games", "Opening study", "Endgame practice"],
    build: "Tactics on most days. Play longer games and review every loss; add openings and endgames in later phases.",
  },
  {
    kind: "art",
    match: /\b(draw\w*|sketch\w*|paint\w*|portraits?|illustrat\w*|calligraph\w*|watercolou?r|digital art|art)\b/i,
    checkpoints: "Checkpoints are pieces or skills they can show, like 'Draw a face in correct proportions' or 'Finish a portrait from a photo'.",
    sessions: "Usual sessions: Line and shape drills, Proportion studies, Shading practice, Draw from a photo, Finish a piece.",
    names: ["Line and shape drills", "Proportion studies", "Shading practice", "Draw from a photo", "Finish a piece"],
    build: "Short drills first, then studies of one feature at a time, then whole pieces.",
  },
  {
    kind: "writing",
    match: /\b(write|writing|novel|manuscript|first draft|blog|essays?|screenplay|memoir|poems?|poetry|thesis|dissertation)\b/i,
    measure: "Words written, if they gave a length. Plan on 2,000-4,000 words a week, so the plan is long enough.",
    checkpoints: "Checkpoints are parts finished or word counts, like 'Finish the outline' or 'Reach 20,000 words'.",
    sessions: "Usual sessions: Writing session, Outline the next chapter, Revise yesterday's pages.",
    names: ["Writing session", "Outline the next chapter", "Revise yesterday's pages"],
    build: "Write at the same time on most days with a word target per session. Editing comes after the draft is done.",
  },
  {
    kind: "creator",
    match: /\b(youtube|channel|videos?|vlogs?|podcasts?|instagram|reels|tiktok|newsletter|content)\b/i,
    measure: "Videos or episodes published, starting from 0. Plan on one every 1-2 weeks, so the plan is long enough.",
    checkpoints: "Checkpoints are things published, like 'Publish the first video' or 'Post 6 videos'.",
    sessions: "Usual sessions: Plan video ideas, Script and record, Edit the video, Upload and thumbnail.",
    names: ["Plan video ideas", "Script and record", "Edit the video", "Upload and thumbnail"],
    build: "Start with one video every 2 weeks, then weekly. Each video goes through planning, recording, editing and publishing.",
  },
  {
    kind: "project",
    match: /\b(app|ship|launch|side project|startup|website|portfolio|saas|mvp|coding|code|programming|build (a|an|my) (\w+ )?(tool|game|bot|product|prototype))\b/i,
    checkpoints: "Checkpoints are parts that work or a release, like 'Sign-up and data saving work', 'Beta with 5 users', 'Live in the App Store'.",
    sessions: "Usual sessions: Build features, Fix bugs and test, Design screens, Release prep.",
    names: ["Build features", "Fix bugs and test", "Design screens", "Release prep"],
    build: "Finish one small working part at a time. Leave the last phase for testing, fixing and release.",
  },
  {
    kind: "cooking",
    match: /\b(cook\w*|meals?|dinners?|recipes?|ordering in|order(ing)? food|eat at home|meal prep)\b/i,
    checkpoints: "Checkpoints are habits or dishes, like 'Cook dinner 3 nights a week' or 'Learn 5 new recipes'.",
    sessions: "Usual sessions: Cook dinner, Weekly meal plan and groceries, Learn a new recipe, Meal prep.",
    names: ["Cook dinner", "Weekly meal plan and groceries", "Learn a new recipe", "Meal prep"],
    build: "Start from the dishes they already cook. Add a night a week or a new dish each phase.",
  },
  {
    kind: "mindfulness",
    match: /\b(meditat\w*|mindful\w*|breathwork|breathing|pranayama|calm|stress|anxiety|journal\w*)\b/i,
    checkpoints: "Checkpoints are streaks or lengths, like 'Meditate 10 minutes 6 days in a row'.",
    sessions: "Usual sessions: Guided meditation, Breathing practice, Evening journal.",
    names: ["Guided meditation", "Breathing practice", "Evening journal"],
    build: "Start at 5-10 minutes a day and add a few minutes each phase.",
  },
  {
    kind: "running",
    taper: true,
    match: /\b(run|runs|running|runner|jog\w*|marathon|half marathon|5k|10k|21k|42k|ultra|race)\b/i,
    measure: "Longest run in km, from their longest run now to the race distance.",
    checkpoints: "Checkpoints are distances run, like 'Run 3 km without stopping' or 'Long run of 15 km'.",
    sessions: "Usual sessions: Easy run, Long run, Tempo or interval run, Run-walk (for beginners), Strength for runners.",
    names: ["Easy run", "Long run", "Tempo or interval run", "Run-walk", "Strength for runners"],
    build: "Keep most running easy, with one long run a week growing by 1-2 km. Raise weekly time by about 10% a phase. Beginners start with run-walk; no speed work until they run 5 km comfortably.",
  },
  {
    kind: "strength",
    match: /\b(pull-?ups?|chin-?ups?|push-?ups?|squats?|deadlifts?|bench|strength|strong\w*|muscle|gym|lift\w*|weights|plank|calisthenics)\b/i,
    measure: "Max reps in one set, or the weight lifted, from now to the goal.",
    checkpoints: "Checkpoints are reps or weights, like 'Do 5 pull-ups in a row' or 'Squat 60 kg for 5 reps'.",
    sessions: "Name sessions by the work, like Upper body pull, Lower body strength, Full body strength, Negatives and hangs.",
    names: ["Full body strength", "Upper body strength", "Lower body strength"],
    build: "2-4 sessions a week with a rest day between sessions for the same muscles. Add a rep or a little weight each phase.",
  },
  {
    kind: "fitness",
    match: /\b(fit|fitter|fitness|in shape|exercise|workouts?|active|stamina|cardio|yoga|cycl\w*|swim\w*|steps)\b/i,
    checkpoints: "Checkpoints are things they can do, like 'Walk 5 km in under 50 minutes' or 'Do 20 push-ups'.",
    sessions: "Usual sessions: Brisk walk, Full body strength, Cardio workout, Yoga or mobility.",
    names: ["Brisk walk", "Full body strength", "Cardio workout", "Yoga or mobility"],
    build: "Start easy if they don't exercise now: short sessions, then longer ones. Mix cardio and strength.",
  },
  {
    kind: "reading",
    match: /\b(read|reading|books?|audiobooks?|pages)\b/i,
    measure: "Books finished, starting from 0.",
    checkpoints: "Checkpoints are books finished, like 'Finish 5 books'.",
    sessions: "Usual sessions: Read a book, Audiobook on the commute.",
    names: ["Read a book", "Audiobook on the commute"],
    build: "Read at a fixed time, 20-30 minutes a day; that's about a book every 2-3 weeks.",
  },
];

/** The guide for what they asked for and told the Assistant, with the closest example, or null when none fits. */
export function planGuideFor(request: string, profile: readonly string[] = [], { examples = true } = {}): PlanGuide | null {
  const guide = generalGuide(request, profile);
  const example = examples ? planExampleFor(request) : null;
  if (!example) return guide;
  return { kind: guide?.kind, measure: example.measure, checkpoints: "", sessions: "", names: example.sessions.map((s) => s[0]), build: example.build, taper: example.taper, example };
}

function generalGuide(request: string, profile: readonly string[]): PlanGuide | null {
  // The request decides; what they told the Assistant only breaks a tie.
  for (const text of [request, [request, ...profile].join(". ")]) {
    const hit = GUIDES.find((g) => g.match.test(text));
    if (hit) {
      const { match: _match, ...guide } = hit;
      return guide;
    }
  }
  return null;
}

// ── The lines each stage adds ────────────────────────────────────────────────

/** For every plan: checkpoints and sessions the person can act on. */
export const CHECKPOINT_RULE = "Each checkpoint is something they can check they did, with a number or a clear test. Never vague ones like 'Build a foundation', 'Improve skills' or 'Final prep'.";
export const SESSION_RULE = "Name each session after what they do in it. A session is never named after a milestone. Every session works toward this goal: leave out activities from their other plans.";

export function goalGuideLines(guide: PlanGuide | null, hasDeadline = false): string[] {
  return [
    guide?.measure ? `To measure: ${guide.measure}` : guide?.example ? "Progress toward this goal isn't a number: leave out the measure." : "",
    guide?.example && !hasDeadline ? `A plan like this usually takes about ${guide.example.weeks} weeks: less if they're nearly there, more if they're far off.` : "",
  ].filter(Boolean);
}

/** With no length given, never under half of what a plan like this takes: two weeks can't hold a sleep plan's checkpoints. */
export const shortestForGuide = (guide: PlanGuide | null): number => Math.ceil((guide?.example?.weeks ?? 0) / 2);

/**
 * Is what the model wants to count worth a tracker? Asked to wake up at 6, it
 * counts kilometres. Where the example counts nothing, or only a number they
 * gave, it has to be in what they said: "50 classes". Body weight always stays:
 * the safety checks read it, on this draft and on every edit after it.
 */
export function worthCounting(guide: PlanGuide | null, measure: CountedFrom, request: string): boolean {
  const e = guide?.example;
  if (/^(kgs?|kilos?|kilograms?|lbs?|pounds?|stones?)$/i.test(measure.unit.trim())) return true;
  if (!e || (e.measure && !/\bonly if\b|\bif they gave\b/.test(e.measure))) return true;
  if (e.count?.unit.test(measure.unit.trim()) && /\d/.test(request)) return true;
  const unit = measure.unit.trim().toLowerCase().replace(/s$/, "").replace(/[^a-z₹]/g, "");
  return !!unit && new RegExp(`\\b${measure.goal} ?(\\w+ )?${unit}`, "i").test(request.replace(/(\d),(?=\d)/g, "$1"));
}

// An example shows what the longer rules describe, so it goes without them:
// the whole conversation has to fit in 4,096 tokens.

export function milestoneGuideLines(guide: PlanGuide | null, weeks: number, measure?: CountedFrom): string[] {
  if (guide?.example) {
    const shown = fitCheckpoints(guide.example, weeks, measure).map((c) => `"${c.title}" in week ${c.week}`).join(", ");
    return [`Good checkpoints for this goal: ${shown}. Use these, changed only where what they told you calls for it.`];
  }
  return [guide?.checkpoints, CHECKPOINT_RULE].filter((x): x is string => !!x);
}

const sayWeek = (sessions: ReturnType<typeof fitWeek>) => sessions.map((s) => `${s.title} ${s.sessionsPerWeek}x ${s.minutes} min`).join(", ");

export function phaseGuideLines(guide: PlanGuide | null, daysPerWeek: number): string[] {
  if (guide?.example) {
    const [first, last] = (["early", "late"] as const).map((part) => sayWeek(fitWeek(guide.example!, daysPerWeek, part)));
    return [`A good week in the first phase: ${first}. In the last: ${last}. Use these session names, and move from one to the other step by step.`, guide.build];
  }
  return [guide?.sessions, guide?.build, SESSION_RULE].filter((x): x is string => !!x);
}

// ── Checks on what came back ─────────────────────────────────────────────────

const LITTLE = new Set(["a", "an", "the", "of", "to", "and", "for", "in", "on", "at", "with", "your", "my"]);
const titleWords = (t: string) =>
  t
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !LITTLE.has(w));

/**
 * A session named after a checkpoint: "Run 10 km" for "Run 10 km without
 * stopping". "Long run" for "Long run of 10 km" is a real weekly session.
 */
export function copiesCheckpoint(session: string, checkpoint: string): boolean {
  const s = titleWords(session);
  const c = titleWords(checkpoint);
  const shared = s.filter((w) => c.includes(w)).length;
  if (s.length < 2) return false;
  if (shared === s.length && s.length >= c.length * 0.75) return true;
  return shared >= 3 && shared / s.length >= 0.75;
}

/**
 * Sessions named after a checkpoint take one of the guide's names, or the name
 * of an activity from another phase. The length and times a week stay.
 */
export function renameCopiedSessions<T extends { title: string }>(phases: { sessions: T[] }[], checkpoints: readonly { title: string }[], guide: PlanGuide | null): { sessions: T[] }[] {
  const copied = (t: string) => checkpoints.some((c) => copiesCheckpoint(t, c.title));
  const kept = [...new Set(phases.flatMap((p) => p.sessions.map((s) => s.title)).filter((t) => !copied(t)))];
  const names = [...new Set([...(guide?.names ?? []), ...kept])].filter((t) => !copied(t));
  const given = new Map<string, string>();
  return phases.map((p) => {
    const taken = new Set(p.sessions.map((s) => s.title.toLowerCase()));
    return {
      sessions: p.sessions.map((s) => {
        if (!copied(s.title)) return s;
        const free = names.filter((n) => !taken.has(n.toLowerCase()));
        const before = given.get(s.title);
        const mine = titleWords(s.title);
        const title = free.find((n) => n === before) ?? free.find((n) => titleWords(n).some((w) => mine.includes(w))) ?? free[0];
        if (!title) return s;
        taken.add(title.toLowerCase());
        given.set(s.title, title);
        return { ...s, title };
      }),
    };
  });
}
