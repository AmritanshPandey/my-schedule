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
  prop("reply", str(), `1-2 short sentences to the person: react to what they told you and say why you chose ${what}, using what your tools showed. Plain words, no lists, no emojis, no hype.`);

// ── The session ──────────────────────────────────────────────────────────────

const WHO =
  "You are PlanR's planning assistant, on the person's iPhone. You help them turn what they want into a realistic plan, one step at a time, and help with their existing schedule. ";

const MANNER = "Never invent facts about them. Be brief, specific and calm. No hype, no emojis, no lists unless asked.";

export const ASSISTANT_INSTRUCTIONS =
  WHO +
  "Before sizing anything, use your tools: freeTime for when they're free, currentPlans for what they already do, trackRecord for how reliably they follow through. Suggest what they will actually manage, not an ideal. " +
  "When you draft something, say in a sentence or two why: name what you saw (their free time, what they already do, how reliably they follow through) and what you chose because of it. " +
  "Talk to them directly, like a sharp coach who knows their week. " +
  MANNER;

/**
 * For a one-off turn whose prompt already holds every fact (today, progress,
 * something noticed). It runs in its own session with no tools: given tools
 * it doesn't need, the model can look things up in circles and never answer.
 */
export const FACTS_INSTRUCTIONS = `${WHO}Everything you need is in the message: use only those facts. ${MANNER}`;

// ── Routing ──────────────────────────────────────────────────────────────────

/** What to route, asked with INTENT_INSTRUCTIONS as a session of its own, with no tools. */
export function routePrompt(text: string, plans: readonly { id: string; title: string }[]): string {
  return `Their plans: ${plans.map((p) => `${p.id} = ${p.title}`).join("; ") || "none"}\nThey said: ${text}`;
}

export function intentSchema(planIds: readonly string[]): SchemaNode {
  return {
    type: "object",
    name: "Intent",
    properties: [
      prop("kind", choice("IntentKind", INTENTS)),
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

export function intakePrompt(request: string): string {
  return `They want: ${request.trim()}\nBefore drafting a plan, ask 2-3 short questions whose answers would most change the plan (current level, limits, equipment, deadline). Don't ask what they already said, and don't ask how many days a week or what time of day: the app asks that.`;
}

const UNIT_RE = /^[a-z%][a-z %/.]{0,11}$/i;
const SCHEDULE_Q = /\b(days? a week|times? a week|how often|what time|which days|morning|evening)\b/i;

/** 0-3 usable questions: short, not about days or times (the app asks that), not repeating each other. */
export function checkIntake(raw: unknown): IntakeQuestion[] {
  const list = raw && typeof raw === "object" ? (raw as { questions?: unknown }).questions : undefined;
  if (!Array.isArray(list)) return [];
  const out: IntakeQuestion[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    let question = typeof r.question === "string" ? r.question.replace(/\s+/g, " ").trim() : "";
    if (!question || question.length > 90 || SCHEDULE_Q.test(question)) continue;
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
    if (out.length === 3) break;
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
            prop("start", { type: "number" }, "Where they are now, from what they told you"),
            prop("goal", { type: "number" }, "Where the goal is"),
          ],
        },
        "Only if progress toward the goal can be counted",
        true,
      ),
    ],
  };
}

export function goalPrompt(request: string, profile: readonly string[], todayISO: string, categories: readonly { id: string; title: string }[]): string {
  return [
    `Today is ${todayISO}.`,
    `Their categories: ${categories.map((c) => `${c.id} = ${c.title}`).join("; ") || "none"}`,
    `They want: ${request.trim()}`,
    profile.length ? `They told you:\n${profile.map((p) => `- ${p}`).join("\n")}` : "",
    "Draft the goal and the plan. Check currentPlans first so you don't duplicate one.",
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
              prop("title", str(), "A checkpoint they can tell they reached, 3-8 words, e.g. Run 10 km without stopping"),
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

export function milestonesPrompt(weeks: number, measure?: { label: string; unit: string; start: number; goal: number }): string {
  return (
    `Split the ${weeks}-week plan into 3-5 milestones that build up steadily.` +
    (measure ? ` Give each a target for ${measure.label.toLowerCase()} (${measure.unit}), moving from ${measure.start} to ${measure.goal}.` : "")
  );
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
                      prop("title", str(), "The activity, 2-5 words"),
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

export function phasesPrompt(milestones: readonly { title: string; week: number }[], daysPerWeek: number, partOfDay: string): string {
  return [
    `They can give it ${daysPerWeek} days a week, ${partOfDay === "midday" ? "in the middle of the day" : `in the ${partOfDay}`}.`,
    `For each milestone, the weekly sessions in the weeks before it: ${milestones.map((m, i) => `${i + 1}. ${m.title} (by week ${m.week})`).join("; ")}.`,
    "Build up gradually: each phase a little more than the one before. Keep the same titles for the same activity. Use trackRecord to size it to what they manage.",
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
