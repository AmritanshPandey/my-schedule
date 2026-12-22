/**
 * The shapes the Assistant asks Apple's on-device model for, and what it's
 * told. Schemas are plain JSON that PlanRAssistant.swift turns into a
 * DynamicGenerationSchema, so the model returns typed values (guided
 * generation) and a new kind of card needs no Swift.
 *
 * Also the intake step: the 2-3 questions the model asks about the person
 * before drafting anything, and how their answers become profile lines.
 *
 * Pure and React-free.
 */

import { PLAN_ICONS } from "./assistantBuild";
import { INTENTS } from "./assistantIntents";
import { deadlineWeeks, type GoalFacts } from "./assistantSafety";
import { goalGuideLines, milestoneGuideLines, phaseGuideLines, type PlanGuide } from "./planGuides";

export type SchemaNode =
  | { type: "object"; name?: string; description?: string; properties: { name: string; description?: string; optional?: boolean; schema: SchemaNode }[] }
  | { type: "array"; items: SchemaNode; min?: number; max?: number }
  | { type: "string"; name?: string; description?: string; anyOf?: string[] }
  | { type: "integer"; min?: number; max?: number }
  | { type: "number" }
  | { type: "boolean" };

const str = (): SchemaNode => ({ type: "string" });
const int = (min?: number, max?: number): SchemaNode => ({ type: "integer", min, max });
const choice = (name: string, anyOf: readonly string[]): SchemaNode => ({ type: "string", name, anyOf: [...anyOf] });
const prop = (name: string, schema: SchemaNode, description?: string, optional = false) => ({ name, schema, description, optional });

/**
 * What the model says to the person next to the card, written first so it
 * streams in before the card. Checked by checkReply in assistantVoice.ts.
 */
const REPLY = (what: string) =>
  prop("reply", str(), `1-2 short sentences to the person: react to what they told you and say why you chose ${what}, using what you know of their schedule. Plain words, no lists, no emojis, no hype.`);

// ── The session ──────────────────────────────────────────────────────────────

export const ASSISTANT_INSTRUCTIONS =
  "You are PlanR's planning assistant, on the person's iPhone. You help them turn what they want into a realistic plan, one step at a time, and help with their existing schedule. " +
  "Before sizing anything, look at their schedule below: when they're free, what they already do, how reliably they follow through. Suggest what they will actually manage, not an ideal. " +
  "When you draft something, say in a sentence or two why: name what you saw (their free time, what they already do, how reliably they follow through) and what you chose because of it. " +
  "Talk to them directly, like a sharp coach who knows their week. " +
  "Never invent facts about them. Be brief, specific and calm. No hype, no emojis, no lists unless asked. " +
  "They live in India. Write Indian English (colour, programme, organise). Money is in rupees, grouped the Indian way (₹50,000, ₹1,50,000; lakh and crore are fine). " +
  "Write dates day first (21 Dec). Any example you give should feel Indian: chai, cricket, a morning walk, Diwali, exams like CAT or UPSC.";

// ── Routing ──────────────────────────────────────────────────────────────────

export function intentSchema(planIds: readonly string[], hasRoutines = false): SchemaNode {
  return {
    type: "object",
    name: "Intent",
    properties: [
      prop("kind", choice("IntentKind", hasRoutines ? [...INTENTS, "routine"] : INTENTS)),
      ...(planIds.length ? [prop("planId", choice("PlanId", planIds), "For adjustPlan: the plan to change", true)] : []),
    ],
  };
}

// ── Intake ───────────────────────────────────────────────────────────────────

export const INTAKE_KINDS = ["number", "choice", "text"] as const;
export type IntakeKind = (typeof INTAKE_KINDS)[number];

export interface IntakeQuestion {
  question: string;
  kind: IntakeKind;
  unit?: string;
  choices?: string[];
  /** The app's own questions: the answer sets the days a week or the time of day, not the model's profile. */
  key?: "days" | "part";
}

export const INTAKE_SCHEMA: SchemaNode = {
  type: "object",
  name: "Intake",
  properties: [
    REPLY("these questions"),
    prop(
      "questions",
      {
        type: "array",
        min: 2,
        max: 3,
        items: {
          type: "object",
          name: "IntakeQuestion",
          properties: [
            prop("question", str(), "One short question, under 12 words"),
            prop("kind", choice("IntakeKind", INTAKE_KINDS), "number for an amount, choice for a few options, text otherwise"),
            prop("unit", str(), "For number: the unit, e.g. km, minutes, pages", true),
            prop("choices", { type: "array", items: str(), min: 2, max: 4 }, "For choice: 2-4 short options", true),
          ],
        },
      },
      "What you need to know to make the plan fit them: their current level, limits, equipment or deadline",
    ),
  ],
};

/** What the request already settles, in words for the model. */
export function knownLines(f: GoalFacts): string[] {
  return [
    f.weeks ? `Their deadline: ${f.weeks} weeks from now` : "",
    f.target ? `What they're aiming for: ${f.target}` : "",
    f.level ? `Where they are now: ${f.level}` : "",
  ].filter(Boolean);
}

export function intakePrompt(request: string, facts?: GoalFacts, max = 3): string {
  const known = facts ? knownLines(facts) : [];
  return (
    `They want: ${request.trim()}\n` +
    (known.length ? `Already known, so don't ask:\n${known.map((k) => `- ${k}`).join("\n")}\n` : "") +
    `Before drafting a plan, ask up to ${max} short questions whose answers would most change the plan (current level, limits, equipment${facts?.weeks ? "" : ", deadline"}). ` +
    `Don't ask what they already said, and don't ask how many days a week or what time of day: the app asks that.`
  );
}

const ASKS_DEADLINE = /\b(deadline|by when|when do you (want|need|plan|hope)|what date|timeline|time ?frame|how (long|many weeks|many months) do you have|when is|how soon)\b/i;
const ASKS_TARGET = /\b(target|aim(ing)?|want to (lose|save|read|run|reach|gain|finish|learn)|hoping to|goal (amount|weight|distance)|how (much|many) .*\b(lose|save|read|gain|in total)\b)/i;
const ASKS_LEVEL = /\b(current(ly)?|right now|so far|already|at the moment|these days|today|now)\b/i;

/** Questions about what the request already settles: they'd make them say it twice. */
export function asksWhatsKnown(question: string, facts: GoalFacts): boolean {
  if (facts.weeks && ASKS_DEADLINE.test(question)) return true;
  if (facts.target && ASKS_TARGET.test(question) && !ASKS_LEVEL.test(question)) return true;
  if (facts.level && ASKS_LEVEL.test(question)) return true;
  return false;
}

/** The app's own questions, for the days a week and time of day they didn't say. */
export function scheduleQuestions(facts: GoalFacts, suggested?: "morning" | "midday" | "evening" | null): IntakeQuestion[] {
  const out: IntakeQuestion[] = [];
  if (!facts.daysPerWeek) out.push({ question: "How many days a week can you give it?", kind: "choice", choices: ["2 days", "3 days", "4 days", "5 days"], key: "days" });
  if (!facts.partOfDay && !suggested) out.push({ question: "What time of day suits you?", kind: "choice", choices: ["Mornings", "Midday", "Evenings"], key: "part" });
  return out;
}

const UNIT_RE = /^[a-z%][a-z %/.]{0,11}$/i;
const SCHEDULE_Q = /\b(days? a week|times? a week|how often|what time|which days|morning|evening|how much time|hours? (a|per|each) (week|day)|time (do you have|can you (give|spare|commit))|(each|per|a) week)\b/i;

/** 0-3 usable questions: short, not about days or times (the app asks that), not repeating each other. */
export function checkIntake(raw: unknown, facts?: GoalFacts, max = 3): IntakeQuestion[] {
  const list = raw && typeof raw === "object" ? (raw as { questions?: unknown }).questions : undefined;
  if (!Array.isArray(list)) return [];
  const out: IntakeQuestion[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    let question = typeof r.question === "string" ? r.question.replace(/\s+/g, " ").trim() : "";
    if (!question || question.length > 90 || SCHEDULE_Q.test(question) || (facts && asksWhatsKnown(question, facts))) continue;
    if (!question.endsWith("?")) question += "?";
    const key = question.toLowerCase().replace(/[^a-z ]/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    let kind: IntakeKind = (INTAKE_KINDS as readonly string[]).includes(r.kind as string) ? (r.kind as IntakeKind) : "text";
    const q: IntakeQuestion = { question: question.charAt(0).toUpperCase() + question.slice(1), kind };
    if (kind === "number") {
      const unit = typeof r.unit === "string" ? r.unit.trim() : "";
      if (unit && UNIT_RE.test(unit)) q.unit = unit.toLowerCase();
    }
    if (kind === "choice") {
      const choices = Array.isArray(r.choices) ? [...new Set(r.choices.filter((c): c is string => typeof c === "string").map((c) => c.trim().slice(0, 28)).filter(Boolean))] : [];
      if (choices.length >= 2) q.choices = choices.slice(0, 4);
      else kind = q.kind = "text";
    }
    out.push(q);
    if (out.length >= max) break;
  }
  return out;
}

/** "Longest run lately? → 8 km" becomes "Longest run lately: 8 km". */
export function profileLine(q: IntakeQuestion, answer: string): string {
  return `${q.question.replace(/\?$/, "")}: ${answer.trim()}${q.kind === "number" && q.unit && !answer.includes(q.unit) ? ` ${q.unit}` : ""}`;
}

// ── Goal ─────────────────────────────────────────────────────────────────────

export function goalSchema(categoryIds: readonly string[]): SchemaNode {
  return {
    type: "object",
    name: "GoalPlan",
    properties: [
      REPLY("this goal and length"),
      prop("goalTitle", str(), "The outcome they want, 3-8 words"),
      prop("planTitle", str(), "The plan that gets there, 2-5 words"),
      prop("summary", str(), "One plain sentence on what the plan works on"),
      prop("weeks", int(2, 52), "A realistic length in weeks; use their deadline if they gave one"),
      ...(categoryIds.length ? [prop("categoryId", choice("CategoryId", categoryIds), "One of their categories, only if it clearly fits", true)] : []),
      prop("icon", choice("PlanIcon", PLAN_ICONS), "The kind of work"),
      prop(
        "measure",
        {
          type: "object",
          name: "Measure",
          properties: [
            prop("label", str(), "What is measured, 1-3 words, e.g. Longest run, Books finished"),
            prop("unit", str(), "e.g. km, books, minutes, words"),
            prop("start", { type: "number" }, "Where they are on this measure today, from what they told you; 0 for a count that starts now, like books read or money saved"),
            prop("goal", { type: "number" }, "Where the goal is"),
          ],
        },
        "Only if progress toward the goal can be counted",
        true,
      ),
    ],
  };
}

/** `guide`: what a good plan for this kind of goal looks like (planGuides.ts). */
export function goalPrompt(
  request: string,
  profile: readonly string[],
  todayISO: string,
  categories: readonly { id: string; title: string }[],
  guide: PlanGuide | null = null,
): string {
  const weeks = deadlineWeeks(request, todayISO);
  return [
    `Today is ${todayISO}.`,
    `Their categories: ${categories.map((c) => `${c.id} = ${c.title}`).join("; ") || "none"}`,
    `They want: ${request.trim()}`,
    profile.length ? `They told you:\n${profile.map((p) => `- ${p}`).join("\n")}` : "",
    weeks ? `Their deadline is ${weeks} weeks from now.` : "",
    ...goalGuideLines(guide, !!weeks || profile.some((p) => deadlineWeeks(p, todayISO))),
    "Draft the goal and the plan. Don't duplicate a plan they already have.",
  ]
    .filter(Boolean)
    .join("\n");
}

// ── Milestones and phases ────────────────────────────────────────────────────

export function milestonesSchema(weeks: number, measured: boolean): SchemaNode {
  return {
    type: "object",
    name: "Roadmap",
    properties: [
      REPLY("these checkpoints"),
      prop(
        "milestones",
        {
          type: "array",
          min: 3,
          max: 5,
          items: {
            type: "object",
            name: "MilestoneItem",
            properties: [
              prop("title", str(), "A checkpoint they can tell they reached, 3-8 words"),
              prop("week", int(1, weeks), "Week of the plan it is reached by"),
              ...(measured ? [prop("target", { type: "number" } as SchemaNode, "Where the measure should be by then", true)] : []),
            ],
          },
        },
        "In order; the last one is the goal itself, in the final week",
      ),
    ],
  };
}

export function milestonesPrompt(weeks: number, measure?: { label: string; unit: string; start: number; goal: number }, guide: PlanGuide | null = null): string {
  return [
    `Split the ${weeks}-week plan into 3-5 milestones that build up steadily.` +
      (measure ? ` Give each a target for ${measure.label.toLowerCase()} (${measure.unit}), moving from ${measure.start} to ${measure.goal}.` : ""),
    ...milestoneGuideLines(guide, weeks, measure),
  ].join("\n");
}

export function phasesSchema(count: number): SchemaNode {
  return {
    type: "object",
    name: "Phases",
    properties: [
      REPLY("this build-up"),
      prop(
        "phases",
        {
          type: "array",
          min: count,
          max: count,
          items: {
            type: "object",
            name: "Phase",
            properties: [
              prop(
                "sessions",
                {
                  type: "array",
                  min: 1,
                  max: 3,
                  items: {
                    type: "object",
                    name: "Session",
                    properties: [
                      prop("title", str(), "What they do in the session, 2-5 words"),
                      prop("sessionsPerWeek", int(1, 7), "Times a week"),
                      prop("minutes", int(10, 180), "Minutes per session"),
                    ],
                  },
                },
                "The weekly sessions in this phase",
              ),
            ],
          },
        },
        "One phase per milestone, in order",
      ),
    ],
  };
}

export function phasesPrompt(milestones: readonly { title: string; week: number }[], daysPerWeek: number, partOfDay: string, guide: PlanGuide | null = null): string {
  return [
    `They can give it ${daysPerWeek} days a week, ${partOfDay === "midday" ? "in the middle of the day" : `in the ${partOfDay}`}.`,
    `For each milestone, the weekly sessions in the weeks before it: ${milestones.map((m, i) => `${i + 1}. ${m.title} (by week ${m.week})`).join("; ")}.`,
    `Build up gradually: each phase a little more than the one before. Keep the same titles for the same activity. Size it to what they manage. At most ${daysPerWeek} sessions a week in total, across all titles. Don't list rest as a session.`,
    ...phaseGuideLines(guide, daysPerWeek),
  ].join("\n");
}

// ── Adjusting a plan ─────────────────────────────────────────────────────────

export function changesSchema(taskIds: readonly string[]): SchemaNode {
  return {
    type: "object",
    name: "PlanChanges",
    properties: [
      REPLY("this change"),
      prop(
        "changes",
        {
          type: "array",
          min: 1,
          max: Math.max(1, Math.min(6, taskIds.length)),
          items: {
            type: "object",
            name: "TaskChange",
            properties: [
              prop("taskId", choice("TaskId", taskIds)),
              prop("sessionsPerWeek", int(1, 7), undefined, true),
              prop("minutes", int(5, 240), undefined, true),
              prop("partOfDay", choice("PartOfDay", ["morning", "midday", "evening"]), undefined, true),
            ],
          },
        },
      ),
    ],
  };
}

/** A change typed in the person's words, against what they were shown. */
export function revisionPrompt(shown: string, change: string): string {
  return `You suggested:\n${shown}\nThey want this changed: ${change.trim()}\nGive the full revised answer.`;
}
