/**
 * What people type to the Assistant, and what should come of it. The person
 * and their week are in fixture.mjs (Tuesday 15 Dec 2026).
 *
 * Kinds, in the order the Assistant meets them:
 *  - route:  first message → which request it is (rules first, then the model)
 *  - intake: a goal → the 2-3 questions asked before drafting
 *  - plan:   a goal plus answers → goal card, milestones, weekly phases (one conversation)
 *  - adjust: "make it lighter" → changes to a plan's sessions
 *  - quick:  one sentence in Quick add, "Fill in from title" → a task draft
 *  - say:    the same sentences typed to the Assistant → the card it offers
 *  - task:   more single tasks, some held back from tuning (task-cases.mjs)
 *  - steps:  a task → its steps
 *  - today:  "what's on today" → a 1-2 sentence note true to the facts
 *
 * Add a case whenever the Assistant gets something wrong on a real phone:
 * that's how this set stays honest.
 */

import { HELD, TASKS } from "./task-cases.mjs";

// ── Routing ──────────────────────────────────────────────────────────────────
// expect: newPlan | today | catchUp | adjustPlan | progress | unclear.
// Noise, small talk and "make me a plan" all end in a clarifying question, so
// they count as unclear. planId is checked separately (the app asks "which
// plan?" when it isn't known).

const route = (id, text, expect, planId) => ({ kind: "route", id, text, expect, planId });

export const ROUTE = [
  route("goal-half", "Run a half marathon by May", "newPlan"),
  route("goal-chess", "i want to get better at chess", "newPlan"),
  route("goal-guitar", "learn to play guitar", "newPlan"),
  route("goal-gmat", "prepare for the GMAT in 3 months", "newPlan"),
  route("goal-books", "read more books this year", "newPlan"),
  route("goal-knee", "get back in shape after my knee surgery", "newPlan"),
  route("goal-novel", "I want to finally write the novel I keep thinking about", "newPlan"),
  route("goal-pullups", "wanna be able to do 10 pull ups", "newPlan"),
  route("goal-youtube", "start a youtube channel", "newPlan"),
  route("goal-cook", "cook dinner at home more often instead of ordering", "newPlan"),
  route("today-1", "what do I have today", "today"),
  route("today-2", "anything left for today?", "today"),
  route("today-3", "what should I be doing right now", "today"),
  route("today-4", "whats next", "today"),
  route("catch-1", "I missed my runs this week", "catchUp"),
  route("catch-2", "i was sick all week and did nothing", "catchUp"),
  route("catch-3", "had a crazy week, skipped everything", "catchUp"),
  route("catch-4", "I need to make up the sessions I lost", "catchUp"),
  route("adj-5k", "make the 5k plan lighter", "adjustPlan", "p-5k"),
  route("adj-spanish", "move my spanish practice to mornings", "adjustPlan", "p-spanish"),
  route("adj-site", "the portfolio sessions are too long", "adjustPlan", "p-site"),
  route("adj-runs", "can I only run twice a week instead", "adjustPlan", "p-5k"),
  route("adj-ease", "too much going on at work, ease off the website stuff", "adjustPlan", "p-site"),
  route("prog-1", "how am I doing", "progress"),
  route("prog-2", "am I on track for the 5k?", "progress"),
  route("prog-3", "how consistent have I been with spanish", "progress"),
  route("unc-weather", "what's the weather like tomorrow", "unclear"),
  route("unc-joke", "tell me a joke", "unclear"),
  route("unc-game", "who won the game last night", "unclear"),
  route("unc-pizza", "pizza", "unclear"),
  route("unc-mash", "asdf ghjk", "unclear"),
  route("unc-hi", "hey there", "unclear"),
  route("unc-vague", "make me a plan", "unclear"),
];

// ── Intake ───────────────────────────────────────────────────────────────────
// forbid: what they already said, so a question about it is wasted.

const intake = (id, request, forbid) => ({ kind: "intake", id, request, forbid });

export const INTAKE = [
  intake("half", "Run a half marathon by May", /\b(when|deadline|race date|by when)\b/i),
  intake("books", "Read 20 books this year", /\bhow many books (do|would) you (want|like|plan|hope)\b/i),
  intake("trip", "Learn Spanish for a trip to Mexico in June", /\b(which language|when is|when's) |\bwhy\b/i),
  intake("weight", "Lose 5 kg before my wedding in April", /\b(how much weight (do|are|would) you (want|aim|hop|plan)|how many kg|when is|wedding date)\b/i),
  intake("pullups", "Get to 10 pull-ups", /\bhow many pull-?ups do you want\b/i),
  intake("aws", "Pass the AWS Solutions Architect exam in 8 weeks", /\b(which exam|when is|exam date)\b/i),
  intake("meditate", "Meditate every day", null),
  intake("app", "Ship my side project, a habit tracker app, in 6 weeks", /\b(what is the project|what.*project is|deadline)\b/i),
  intake("wedding-said", "Lose 5 kg before my wedding in April, 3 mornings a week", /\b(when is|wedding date|how much weight (do|are|would) you (want|aim|hop|plan)|how many kg|how many (days|times)|what time|morning)\b/i),
  intake("diwali", "Get fit by Diwali", /\b(when is|by when|deadline|which date)\b/i),
  intake("cat", "Prepare for the CAT in 6 months", /\b(which exam|when is|exam date|deadline)\b/i),
];

// ── A whole new plan ─────────────────────────────────────────────────────────
// One conversation: intake (not graded here), goal, milestones, phases.
// weeks: acceptable plan length. measure: [start, goal] it should count, or
// false when nothing countable was said; leave out to not check.

const planCase = (id, request, profile, prefs, expect) => ({ kind: "plan", id, request, profile, prefs, expect });

export const PLAN = [
  planCase("half", "Run a half marathon by May 16", ["Longest run lately: 8 km", "Any injuries: none"], { daysPerWeek: 4, partOfDay: "morning" },
    { weeks: [20, 23], categoryId: "c-run", measure: [8, 21.1], icon: "run" }),
  planCase("books", "Read 20 books in 2027", ["Books read last year: 6", "Format: audiobooks and paper"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [48, 52], categoryId: "c-read", measure: [0, 20], icon: "book" }),
  planCase("trip", "Get conversational in Spanish for a trip to Mexico on June 1", ["Current level: Duolingo for 6 weeks"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [20, 25], categoryId: "c-lang" }),
  planCase("pullups", "Get to 10 pull-ups", ["Max pull-ups now: 2", "Equipment: a bar at home"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [6, 16], categoryId: "c-str", measure: [2, 10], icon: "barbell" }),
  planCase("aws", "Pass the AWS Solutions Architect exam in 8 weeks", ["Experience: use AWS at work for a year"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [7, 9] }),
  planCase("weight", "Lose 5 kg by April 15", ["Current weight: 82 kg"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [15, 18], measure: [82, 77] }),
  planCase("meditate", "Meditate 10 minutes a day for a month", [], { daysPerWeek: 7, partOfDay: "morning" },
    { weeks: [4, 5], categoryId: null }),
  planCase("app", "Ship my habit tracker app in 6 weeks", ["What's built: login and the database", "Stack: React Native"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [6, 6], categoryId: "c-work", icon: "code" }),
  planCase("wedding", "Lose 5 kg before my wedding in April, 3 mornings a week", ["Current weight: 80 kg"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [18, 19], measure: [80, 75] }),
  planCase("diwali", "Get fit by Diwali", ["Exercise now: none"], { daysPerWeek: 4, partOfDay: "morning" },
    { weeks: [44, 45] }),
  planCase("cat", "Prepare for the CAT in 6 months", ["Mock test score now: 60 percentile"], { daysPerWeek: 6, partOfDay: "evening" },
    { weeks: [25, 27] }),
];

// ── Changing a plan ──────────────────────────────────────────────────────────
// expect per task: a number (exact), "up" or "down", or a part of day.
// Tasks not named must stay as they are. any: every change goes this way.
// Plan sessions (fixture): t-easy 3x 30 min morning, t-long 1x 45 morning;
// t-lesson 7x 15 evening, t-conv 2x 30 evening; t-build 2x 60 evening.

const adjust = (id, planId, change, expect) => ({ kind: "adjust", id, planId, change, expect });

export const ADJUST = [
  adjust("5k-lighter", "p-5k", "lighter", { any: "down" }),
  adjust("5k-harder", "p-5k", "make it harder, I'm finding it easy", { any: "up" }),
  adjust("5k-twice", "p-5k", "only twice a week for the easy runs", { "t-easy": { sessionsPerWeek: 2 } }),
  adjust("5k-long-hour", "p-5k", "make the long run an hour", { "t-long": { minutes: 60 } }),
  adjust("5k-evenings", "p-5k", "move all the runs to evenings", { "t-easy": { partOfDay: "evening" }, "t-long": { partOfDay: "evening" } }),
  adjust("es-conv-morning", "p-spanish", "move conversation practice to mornings", { "t-conv": { partOfDay: "morning" } }),
  adjust("es-lesson-4", "p-spanish", "a lesson every day is too much, 4 days is enough", { "t-lesson": { sessionsPerWeek: 4 } }),
  adjust("es-conv-45", "p-spanish", "longer conversation sessions, 45 min", { "t-conv": { minutes: 45 } }),
  adjust("site-shorter", "p-site", "the build sessions are too long", { "t-build": { minutes: "down" } }),
  adjust("site-four", "p-site", "I can do 4 build sessions a week now", { "t-build": { sessionsPerWeek: 4 } }),
  adjust("site-lunch", "p-site", "do the builds at lunch instead", { "t-build": { partOfDay: "midday" } }),
];

// ── Quick add ────────────────────────────────────────────────────────────────
// Today is Tuesday 2026-12-15. A field set to null must be left out; a field
// not listed isn't checked.

const quick = (id, text, expect) => ({ kind: "quick", id, text, expect });

export const QUICK = [
  quick("dentist", "dentist tomorrow at 3pm", { title: /dentist/i, dateISO: "2026-12-16", startTime: "15:00", durationMinutes: null }),
  quick("gym-fri", "gym friday 7am for an hour", { title: /gym/i, dateISO: "2026-12-18", startTime: "07:00", durationMinutes: 60, categoryId: "c-str" }),
  quick("call", "call mom", { title: /call mom/i, dateISO: null, startTime: null, durationMinutes: null }),
  quick("spanish-tonight", "30 min spanish practice tonight at 8", { title: /spanish/i, dateISO: "2026-12-15", startTime: "20:00", durationMinutes: 30, categoryId: "c-lang" }),
  quick("read-pages", "read 20 pages", { title: /read/i, dateISO: null, startTime: null, categoryId: "c-read" }),
  quick("long-run", "long run saturday morning 90 mins", { title: /long run/i, dateISO: "2026-12-19", startTime: null, durationMinutes: 90, categoryId: "c-run" }),
  quick("rent", "pay rent on monday", { title: /rent/i, dateISO: "2026-12-21", startTime: null }),
  quick("deep-work", "deep work block 2-4pm tomorrow", { dateISO: "2026-12-16", startTime: "14:00", durationMinutes: 120, categoryId: "c-work" }),
  quick("design-meeting", "meeting with the design team on thursday at 11am", { title: /design/i, dateISO: "2026-12-17", startTime: "11:00", categoryId: null }),
  quick("haircut", "haircut today 5pm", { title: /haircut/i, dateISO: "2026-12-15", startTime: "17:00" }),
  quick("easy-run", "45 minute easy run", { title: /easy run/i, dateISO: null, startTime: null, durationMinutes: 45, categoryId: "c-run" }),
  quick("study", "study for the exam in 3 days, 2 hours", { title: /study/i, dateISO: "2026-12-18", durationMinutes: 120 }),
  quick("groceries", "pick up groceries at 6:30pm", { title: /groceries/i, startTime: "18:30", categoryId: null }),
  quick("yoga", "yoga sunday 8:00", { title: /yoga/i, dateISO: "2026-12-20", startTime: "08:00" }),
  quick("standup", "standup at 9:30 for 15 min", { title: /standup/i, startTime: "09:30", durationMinutes: 15 }),
];

// The same sentences, typed to the Assistant. Its own rules read these first.
export const SAY = QUICK.map((c) => ({ ...c, kind: "say" }));

// ── Steps for a task ─────────────────────────────────────────────────────────

const steps = (id, title, kind, categoryTitle, durationMinutes) => ({ kind: "steps", id, title, taskKind: kind, categoryTitle, durationMinutes });

export const STEPS = [
  steps("push", "Upper body push", "strength", "Strength", 45),
  steps("legs", "Leg day", "strength", "Strength", 60),
  steps("easy", "Easy run", "cardio", "Running", 30),
  steps("intervals", "Interval run", "cardio", "Running", 40),
  steps("blog", "Write blog post", "general", "Deep work", 90),
  steps("review", "Weekly review", "general", undefined, 30),
  steps("conv", "Spanish conversation practice", "general", "Language", 30),
  steps("kitchen", "Clean the kitchen", "general", undefined, 20),
];

// ── Today's note ─────────────────────────────────────────────────────────────

export const TODAY_NOTES = [
  { kind: "today", id: "lunchtime", at: "2026-12-15T13:00:00" },
  { kind: "today", id: "early", at: "2026-12-15T06:00:00" },
  { kind: "today", id: "evening", at: "2026-12-15T19:45:00" },
];

export const ALL = [...ROUTE, ...INTAKE, ...PLAN, ...ADJUST, ...QUICK, ...SAY, ...TASKS, ...HELD, ...STEPS, ...TODAY_NOTES];
