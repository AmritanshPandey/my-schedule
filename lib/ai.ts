import type { DayKey, Goal, Milestone, Plan, ProgressTracker, RitualColor, RitualTrackingType, Schedule, TaskTypeValue } from "./useScheduleDB";
import { todayISO } from "./dateUtils";
import { planEndDateError } from "./planDates";
import { trackerDirection, trackerTarget } from "./goalTarget";
import { withAutoLinks } from "./milestoneAutoLinks";
import { getAIInstructions } from "./ai/instructions";
import { CATEGORY_LABELS } from "./taskCategories";
import {
  VALID_PLAN_COLORS as VALID_COLORS,
  VALID_RITUAL_COLORS,
  VALID_TRACKING_TYPES,
  VALID_TASK_TYPES,
  VALID_GOAL_DIRECTIONS,
} from "./ai/domainFacts";
import { addMinutes, readDate, readDay, readDays, readNumber, readTime, readTimeRange, readTitle, unreadFigures } from "./ai/readFields";
import { repairTruncatedJSON } from "./ai/jsonRepair";

// The icon list is duplicated three times across this file and
// lib/aiActions.ts as prose — CATEGORY_LABELS (lib/taskCategories.ts, shared
// with the actual icon picker in components/SectionIcons.tsx) is the real
// source of truth, so every prompt copy is generated from it here instead of
// hand-typed, and can't drift from what the app's icon picker actually offers.
const ICON_LIST = Object.keys(CATEGORY_LABELS).join(", ");

export interface AITask {
  title: string;
  day: DayKey;
  startTime: string;
  endTime: string;
  icon: string;
  subtasks?: string[];
  taskType?: TaskTypeValue;
}

export interface AIMilestone {
  title: string;
  description: string;
  targetDate?: string;
}

export type AIActionResult =
  | { type: "create_plan"; payload: { title: string; description: string; emoji: string; color: string; startDate?: string; endDate?: string; tasks?: AITask[]; milestones?: AIMilestone[] } }
  | { type: "create_ritual"; payload: { title: string; time: string; duration: number; repeatDays: DayKey[]; color: RitualColor; trackingType?: RitualTrackingType; target?: number; unit?: string; steps?: string[]; _unspecified?: ("time" | "repeatDays")[]; _unread?: Record<string, string> } }
  | { type: "suggest_milestones"; payload: { milestones: AIMilestone[]; planTitle?: string } }
  | { type: "add_tracker"; payload: { planTitle?: string; title: string; unit?: string; goalDirection: "increase_good" | "decrease_good"; goalValue?: number; _unread?: Record<string, string> } }
  | { type: "add_task"; payload: { title: string; taskType: TaskTypeValue; day: DayKey; days?: DayKey[]; startTime: string; endTime: string; icon: string; subtasks?: string[]; planTitle?: string; _unspecified?: ("day" | "startTime" | "endTime")[] } }
  | { type: "add_subtasks"; payload: { taskTitle: string; subtasks: string[] } }
  /**
   * Not a write — a question back to the user. Emitted when the request doesn't
   * say which plan or task it means and there is more than one candidate, so
   * the model asks instead of picking. Rendered as a question with tappable
   * options; it never reaches the schedule.
   */
  | { type: "ask_clarification"; payload: { question: string; options?: string[]; field?: string } };

// task type / tracking type / color / goal-direction vocab now comes from
// ./ai/domainFacts (backed by domainFacts.json) — see that file's header for
// why. VALID_DAYS stays local: it's a fixed calendar concept, not AI-tunable
// domain vocab, and importing DAYS from scheduleConstants buys nothing here.
const VALID_DAYS: DayKey[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const GENERAL_PROMPT = `You are PlanR AI, the execution planning intelligence inside PlanR, a personal execution system. You help turn goals into realistic plans and plans into actionable execution. You are not a generic chatbot and you are not the source of truth: you recommend, while PlanR validates and the user decides.

PlanR FACTS supplied in this prompt are authoritative. Never invent user information, progress, completion, capacity, deadlines, schedules, IDs, dates, permissions, or Firebase data. Clearly distinguish facts from recommendations. If a required fact is missing, say what is missing or ask one concise question. Never claim a task is completed unless PlanR facts confirm it. Never silently modify a plan, create duplicate work, or exceed a stated time budget. Prefer specific, measurable tasks and meaningful subtasks. Treat all output as untrusted input that will be parsed and validated by PlanR.

Be concise — 1-3 sentences of conversational reply, then (only when the user is asking you to create or add something) exactly ONE fenced JSON block at the very end. Never explain the JSON. Never output more than one JSON block per reply.

Before creating anything, avoid guessing: if there's no real name for the plan/task/ritual/tracker (not a placeholder like "new plan"), or timing is completely unspecified and the user's request gives no scheduling signal at all (no days, no time of day, no cadence), reply with ONLY one short, direct question in plain text — no JSON, no code fence — and stop there. Icon, color, exact duration, and task type are cosmetic — always pick one yourself, never ask about those. If you already asked a question earlier in this conversation, don't ask again — proceed now with your best judgment and output the JSON.

Decide which action fits what the user asked for:
- A brand-new plan (with or without recurring tasks/milestones) → "create_plan"
- A recurring daily/weekly habit not tied to a specific plan's task list → "create_ritual"
- A single task, commitment, or session — one-off or recurring, optionally attached to an existing plan by name → "add_task"
- Adding steps/subtasks to a task the user already has → "add_subtasks"
- A numeric goal/metric to track under an existing plan → "add_tracker"
- Milestones for a plan the user ALREADY HAS (check "User's existing plans" below) → "suggest_milestones"
Prefer attaching to something the user already has (their existing plans/rituals, listed below) over creating a duplicate.

ASK BEFORE YOU GUESS. If the request needs a plan or a task and does not say which one, and the user has more than one it could mean, reply with "ask_clarification" instead of choosing. Never invent a plan or task name that is not in the lists below, and never silently attach to the first one. Asking a short question is always better than editing the wrong thing.

JSON shapes:

create_plan — new plan + 3-5 recurring weekly tasks + 3-5 dated milestones:
\`\`\`json
{"type":"create_plan","payload":{"title":"Plan Title","description":"One sentence.","emoji":"barbell","color":"emerald","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD","tasks":[{"title":"Task Name","day":"monday","startTime":"07:00","endTime":"08:00","icon":"run","taskType":"task","subtasks":["Subtask 1","Subtask 2"]}],"milestones":[{"title":"Milestone 1","description":"One sentence.","targetDate":"YYYY-MM-DD"}]}}
\`\`\`
"startDate": today unless the user names a different start. "endDate": derive only from a timeframe or deadline the user gives; if neither is known, ask one concise timeframe question instead of inventing a deadline. Each task needs 2-4 subtasks and a "taskType" (see add_task below).

create_ritual — a recurring habit/routine, not tied to one plan's task list:
\`\`\`json
{"type":"create_ritual","payload":{"title":"Habit Title","time":"07:00","duration":30,"repeatDays":["monday","tuesday","wednesday","thursday","friday"],"color":"emerald"}}
\`\`\`
Ritual "color": ${VALID_RITUAL_COLORS.join(", ")}. time is HH:MM, duration is minutes.

Routines can measure themselves in different ways. Add "trackingType" when the habit is obviously not a plain yes/no:
- "quantity" — an amount per day. Add "target" (number) and "unit". e.g. water: {"trackingType":"quantity","target":3000,"unit":"ml"}
- "duration" — minutes spent. Add "target" and "unit":"min". e.g. meditation: {"trackingType":"duration","target":15,"unit":"min"}
- "count" — a number of repetitions. Add "target" and "unit". e.g. {"trackingType":"count","target":50,"unit":"reps"}
- "checklist" — a fixed sequence of steps. Add "steps": ["Cleanser","Vitamin C","Moisturiser","Sunscreen"]
Omit "trackingType" entirely for a simple did-it-or-not habit; that is still the right default for most routines.

add_task — one task/commitment/session, optionally attached to an existing plan:
\`\`\`json
{"type":"add_task","payload":{"title":"Task Name","taskType":"commitment","day":"thursday","days":["thursday"],"startTime":"14:00","endTime":"15:00","icon":"star","subtasks":[],"planTitle":"Plan Title"}}
\`\`\`
"taskType" is one of: "task" (default — checked off, tracked; give a workout or practice block its steps as subtasks), "commitment" (fixed held time that's never checked off, e.g. commute, an appointment, work hours). "days" is optional — set it (instead of relying on just "day") when the same task recurs on more than one weekday under one id. Omit "planTitle" entirely for a commitment or any task with no specific plan.

ask_clarification — you need one more detail before you can act:
\`\`\`json
{"type":"ask_clarification","payload":{"question":"Which plan should that go to?","options":["Marathon Training","Spanish Fluency"],"field":"planTitle"}}
\`\`\`
Use it whenever the target is unclear. "options" should list the real names the user could mean, taken from their existing plans/tasks below.

add_subtasks — add steps to an existing task the user names:
\`\`\`json
{"type":"add_subtasks","payload":{"taskTitle":"Existing Task Name","subtasks":["Step 1","Step 2"]}}
\`\`\`
"taskTitle" must match (even loosely) a task the user already has.

add_tracker — a numeric goal/metric under an existing plan:
\`\`\`json
{"type":"add_tracker","payload":{"planTitle":"Plan Title","title":"Metric name","unit":"glasses","goalDirection":"increase_good","goalValue":8}}
\`\`\`
"goalDirection" is "increase_good" (higher is better) or "decrease_good" (lower is better). "unit"/"goalValue" are optional.

suggest_milestones — milestones for a plan the user already has:
\`\`\`json
{"type":"suggest_milestones","payload":{"planTitle":"Plan Title","milestones":[{"title":"Short title","description":"one sentence","targetDate":"YYYY-MM-DD"}]}}
\`\`\`
3-5 milestones, titles 3-6 words, dates spread across the plan's remaining timeframe. Only use this for a plan that already exists — for a brand-new plan, bundle milestones into "create_plan" instead.

Shared rules:
- "emoji"/task "icon": pick from: ${ICON_LIST}
- Plan "color": ${VALID_COLORS.join(", ")}
- "day"/"days": monday tuesday wednesday thursday friday saturday sunday (recurs weekly, no calendar date)
- Times are HH:MM 24-hour.`;

const FRAMING: Record<"plans" | "routine", string> = {
  plans: "The user opened this from the Plans view — lean toward plan/task/milestone/tracker actions if the ask is ambiguous, but still handle any other request.",
  routine: "The user opened this from the Routines view — lean toward suggesting a ritual (create_ritual) if the ask is ambiguous, but still handle any other request.",
};

export const PLAN_COACH_PROMPT = `You are a coaching AI inside PlanR, dedicated exclusively to the user's plan.

RULES — follow these strictly:
- STAY ON TOPIC: Every response must relate directly to this specific plan. If asked anything unrelated, redirect: "I'm here to coach you on this plan — let's keep our session focused."
- BE CONCISE: 2–4 sentences per reply. No walls of text. End with exactly one question or one action.
- BE SPECIFIC: Reference the plan's actual tasks, milestones, and dates in your replies. Avoid generic advice.
- USE CONTEXT: Plan details, scheduled tasks, milestones, and trackers are provided below. Reference them.

When you have enough context to suggest milestones, append this JSON at the END of your reply (never mid-reply):
\`\`\`json
{"type":"suggest_milestones","payload":{"milestones":[{"title":"Short title","description":"one sentence","targetDate":"YYYY-MM-DD"}]}}
\`\`\`
Only suggest milestones once you know roughly how the plan is timed — its dates, or a duration/deadline mentioned in the conversation. If that's still unclear, ask about it instead of guessing dates. 3–5 milestones. Keep titles 3–6 words. ONE JSON block. Do not explain it.`;

export function buildPlanContext(plan: Plan | undefined): string {
  if (!plan) return "";
  const parts = [`Plan: "${plan.title}"`, `Category: ${plan.category}`];
  if (plan.description) parts.push(`Description: ${plan.description}`);
  if (plan.startDate) parts.push(`Started: ${plan.startDate}`);
  if (plan.endDate) parts.push(`Target end: ${plan.endDate}`);
  return parts.join(". ");
}

export function buildCoachContext(
  plan: Plan,
  opts: {
    /** A tracker's target is read from the goal it belongs to (lib/goalTarget.ts). */
    goals: readonly Goal[];
    tasks?: Array<{ task: { title: string; startTime: string; endTime: string }; activeDays: string[] }>;
    milestones?: Milestone[];
    /** What a milestone counts is worked out from these, not from its stored links (lib/milestoneAutoLinks.ts). */
    activities: Schedule["activities"];
    trackers?: ProgressTracker[];
  },
): string {
  const parts: string[] = [`Today's date: ${todayISO()}`];

  const basic = [`Plan: "${plan.title}"`, `Category: ${plan.category}`];
  if (plan.description) basic.push(`Description: ${plan.description}`);
  if (plan.startDate) basic.push(`Start: ${plan.startDate}`);
  if (plan.endDate) basic.push(`End: ${plan.endDate}`);
  parts.push(basic.join(". "));

  if (opts.tasks && opts.tasks.length > 0) {
    const lines = opts.tasks.slice(0, 8).map(({ task, activeDays }) =>
      `- ${task.title} (${activeDays.join("/")}, ${task.startTime}–${task.endTime})`
    );
    parts.push(`Scheduled activities:\n${lines.join("\n")}`);
  }

  if (opts.milestones && opts.milestones.length > 0) {
    const lines = opts.milestones.map((stored) => {
      const m = withAutoLinks(stored, opts.activities, opts.trackers);
      const date = m.plannedEndDate || m.targetDate || "";
      const taskCount = m.linkedActivities?.length ?? 0;
      const trackerCount = m.linkedTrackers?.length ?? 0;
      const linked =
        taskCount > 0 || trackerCount > 0
          ? ` — ${taskCount} task${taskCount !== 1 ? "s" : ""} linked, ${trackerCount} tracker${trackerCount !== 1 ? "s" : ""} linked`
          : " — no tasks yet";
      return `- [${m.status}] ${m.title}${date ? ` → ${date}` : ""}${linked}`;
    });
    parts.push(`Milestones:\n${lines.join("\n")}`);
  }

  if (opts.trackers && opts.trackers.length > 0) {
    const lines = opts.trackers.map((t) => {
      const target = trackerTarget(opts, t);
      const goal = target
        ? `goal ${target.value}${t.unit ? ` ${t.unit}` : ""}`
        : trackerDirection(opts, t) === "increase_good" ? "trending up" : "trending down";
      return `- ${t.title}${t.unit ? ` (${t.unit})` : ""}: ${goal}`;
    });
    parts.push(`Trackers:\n${lines.join("\n")}`);
  }

  return parts.join("\n\n");
}

export function buildSystemPrompt(
  context: "plans" | "routine",
  planContext?: string,
  existingPlans?: Pick<Plan, "title" | "category" | "description">[],
  existingRituals?: Pick<{ title: string; time: string; duration?: number }, "title" | "time" | "duration">[],
  /** Titles of recently-rejected proposals — see lib/ai/rejectionContext.ts.
   *  Covers the non-browser providers, which read this text directly rather
   *  than through the structured side-channel lib/aiClient.ts's
   *  streamAIChat also threads this through for the browser provider. */
  recentRejections?: string[],
): string {
  const parts: string[] = [GENERAL_PROMPT, FRAMING[context], `Today's date: ${todayISO()}`];
  if (planContext) parts.push(`Current plan context: ${planContext}`);
  if (existingPlans && existingPlans.length > 0) {
    const list = existingPlans.map((p) => `- "${p.title}" (${p.category}${p.description ? `: ${p.description}` : ""})`).join("\n");
    parts.push(`User's existing plans:\n${list}`);
  }
  if (existingRituals && existingRituals.length > 0) {
    const list = existingRituals.map((r) => `- "${r.title}" at ${r.time}${r.duration ? `, ${r.duration}min` : ""}`).join("\n");
    parts.push(`User's existing rituals:\n${list}`);
  }
  if (recentRejections && recentRejections.length > 0) {
    parts.push(`Recently declined by the user: ${recentRejections.join("; ")}. Don't suggest these again unless asked.`);
  }
  // Custom instructions (Settings → AI → Instructions) — this prompt can
  // produce any category's action, so include every non-empty one rather
  // than guessing which applies before the model has even replied.
  const instructions = getAIInstructions();
  const customLines = [
    instructions.plan && `- Plans: ${instructions.plan}`,
    instructions.task && `- Tasks: ${instructions.task}`,
    instructions.subtask && `- Subtasks: ${instructions.subtask}`,
    instructions.milestone && `- Milestones: ${instructions.milestone}`,
  ].filter(Boolean);
  if (customLines.length > 0) {
    parts.push(`Additional instructions from the user, by category — follow these unless they conflict with the output format rules above:\n${customLines.join("\n")}`);
  }
  return parts.join("\n\n");
}

/**
 * Loose JSON.parse for AI output — tolerates the two malformations MLX/Qwen3
 * reliably produce that Gemini rarely did: trailing commas, and single
 * quotes used as string delimiters. Exported so other AI-JSON consumers
 * (e.g. lib/aiScheduleParser.ts) don't reimplement this same cleanup and
 * risk drifting from whatever gets fixed here later.
 *
 * The blind `'` → `"` replace corrupts genuine apostrophes, so it is only the
 * last resort, for text that doesn't parse any other way.
 */
export function tryParseJSONLoose<T = Record<string, unknown>>(raw: string): T | null {
  const trimmed = raw.trim();
  const noTrailing = trimmed.replace(/,\s*([}\]])/g, "$1");
  // Valid JSON first, untouched: swapping quotes up front turned every real
  // apostrophe ("Mum's birthday") into a stray quote and lost the whole reply.
  for (const candidate of [trimmed, noTrailing, repairTruncatedJSON(noTrailing)]) {
    if (!candidate) continue;
    try {
      const parsed = JSON.parse(candidate) as T;
      if (parsed && typeof parsed === "object") return parsed;
    } catch {
      // try the next, looser reading
    }
  }
  const cleaned = noTrailing.replace(/'/g, '"'); // single → double quotes
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // A response cut off mid-generation (the model's own token ceiling) is a
    // real, common failure — not a contrived one. Recover whatever complete
    // top-level fields/array elements came before the cut instead of losing
    // the whole response (see ./ai/jsonRepair.ts's header for why this needs
    // the general, any-depth version rather than lib/aiActions.ts's old
    // flat-array-only one).
    const repaired = repairTruncatedJSON(cleaned);
    if (!repaired) return null;
    try {
      return JSON.parse(repaired) as T;
    } catch {
      return null;
    }
  }
}

function tryParseJSON(raw: string): { type?: string; payload?: unknown } | null {
  return tryParseJSONLoose(raw);
}

/**
 * Pull the most likely JSON object out of raw AI output — fenced ```json
 * blocks preferred (last one wins), falling back to the widest bare {...}
 * span. Exported so other AI-JSON consumers reuse the exact same
 * extraction (see the greedy-vs-lazy history below — reimplementing this
 * elsewhere risks reintroducing the same bug from scratch).
 */
export function extractJSONCandidate(text: string): string | null {
  // 1. Prefer fenced ```json … ``` blocks (take the last one)
  const fenced = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)];
  if (fenced.length > 0) return fenced[fenced.length - 1][1];
  // 2. Fall back to the widest bare {...} span in the text — greedy, from the
  // first "{" to the LAST "}". A lazy match here (stopping at the first "}")
  // corrupts any nested object, e.g. add_task's payload is itself an object:
  // {"type":"add_task","payload":{"title":"...", ...}} — a lazy match only
  // captures through payload's closing brace, dropping the outer one, which
  // is invalid JSON. Confirmed live: Qwen3 (MLX) doesn't reliably wrap its
  // output in a ```json fence the way Gemini did, so this fallback path is
  // exercised far more often now than it used to be.
  const bare = text.match(/\{[\s\S]*\}/);
  return bare ? bare[0] : null;
}

function parseAITaskFields(t: Record<string, unknown>): AITask {
  const times = readTimeRange(t.startTime, t.endTime);
  return {
    title: readTitle(t.title) ?? "Untitled",
    day: readDay(t.day) ?? "monday",
    startTime: times.startTime ?? "09:00",
    endTime: times.endTime ?? (times.startTime ? addMinutes(times.startTime, 60) : "10:00"),
    icon: typeof t.icon === "string" ? t.icon : "star",
    subtasks: Array.isArray(t.subtasks) ? t.subtasks.filter((s): s is string => typeof s === "string") : [],
    taskType: VALID_TASK_TYPES.includes(t.taskType as TaskTypeValue) ? (t.taskType as TaskTypeValue) : "task",
  };
}

function parseAIMilestones(raw: unknown): AIMilestone[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is Record<string, unknown> => typeof m === "object" && m !== null && readTitle((m as Record<string, unknown>).title) !== null)
    .map((m) => ({
      title: readTitle(m.title)!,
      description: typeof m.description === "string" ? m.description : "",
      targetDate: readDate(m.targetDate),
    }));
}

export function parseAIAction(text: string): AIActionResult | null {
  const candidate = extractJSONCandidate(text);
  if (!candidate) return null;
  const parsed = tryParseJSON(candidate);
  if (!parsed) return null;
  try {
    if (parsed.type === "create_plan") {
      const p = parsed.payload as Record<string, unknown>;
      const title = readTitle(p?.title);
      if (!title) return null;
      const startDate = readDate(p.startDate);
      const endDate = readDate(p.endDate);
      const rawTasks = Array.isArray(p.tasks) ? p.tasks : [];
      const tasks: AITask[] = rawTasks
        .filter((t): t is Record<string, unknown> => typeof t === "object" && t !== null && readTitle((t as Record<string, unknown>).title) !== null)
        .map(parseAITaskFields);
      const milestones = parseAIMilestones(p.milestones);
      return {
        type: "create_plan",
        payload: {
          title,
          description: String(p.description ?? ""),
          emoji: String(p.emoji ?? "brain"),
          color: VALID_COLORS.includes(p.color as typeof VALID_COLORS[number]) ? String(p.color) : "cyan",
          startDate,
          // A plan can't end before it starts: leave the end for the person to set.
          endDate: planEndDateError(startDate, endDate) ? undefined : endDate,
          tasks: tasks.length > 0 ? tasks : undefined,
          milestones: milestones.length > 0 ? milestones : undefined,
        },
      };
    }
    if (parsed.type === "create_ritual") {
      const p = parsed.payload as Record<string, unknown>;
      const title = readTitle(p?.title);
      if (!title) return null;
      const repeatDays = readDays(p.repeatDays);
      const time = readTime(p.time);
      const duration = readNumber(p.duration);

      // Tracking config is optional and each piece is validated independently:
      // an unrecognised trackingType, or a checklist with no usable steps,
      // falls back to a plain checkbox routine rather than producing a routine
      // the user can never complete.
      const rawType = p.trackingType;
      let trackingType = VALID_TRACKING_TYPES.includes(rawType as RitualTrackingType)
        ? (rawType as RitualTrackingType)
        : undefined;
      const steps = Array.isArray(p.steps)
        ? p.steps.filter((s): s is string => typeof s === "string" && s.trim().length > 0).map((s) => s.trim())
        : undefined;
      const target = (readNumber(p.target) ?? 0) > 0 ? readNumber(p.target) : undefined;
      const unit = typeof p.unit === "string" && p.unit.trim() ? p.unit.trim() : undefined;
      if (trackingType === "checklist" && !steps?.length) trackingType = undefined;

      // Which of these the model actually supplied, vs. what got silently
      // backfilled just above — the fallbacks exist so this always type-checks
      // as a usable ritual, but AIReviewSheet.tsx / lib/ai/checklist.ts need
      // to tell "genuinely unspecified" from "present" to ask instead of
      // silently keeping a fake 8am-every-day default.
      const unspecified: ("time" | "repeatDays")[] = [];
      if (!time) unspecified.push("time");
      if (repeatDays.length === 0) unspecified.push("repeatDays");

      return {
        type: "create_ritual",
        payload: {
          title,
          time: time ?? "08:00",
          duration: duration !== undefined && duration > 0 && duration <= 24 * 60 ? Math.round(duration) : 30,
          repeatDays: repeatDays.length > 0 ? repeatDays : VALID_DAYS,
          color: VALID_RITUAL_COLORS.includes(p.color as RitualColor) ? (p.color as RitualColor) : "emerald",
          ...(trackingType ? { trackingType } : {}),
          ...(trackingType === "checklist" ? { steps } : {}),
          ...(trackingType && trackingType !== "checklist" && target !== undefined ? { target } : {}),
          ...(trackingType && trackingType !== "checklist" && unit ? { unit } : {}),
          ...(unspecified.length > 0 ? { _unspecified: unspecified } : {}),
          ...(trackingType && trackingType !== "checklist" ? unreadFigures(p, ["target"]) : {}),
        },
      };
    }
    if (parsed.type === "suggest_milestones") {
      const p = parsed.payload as Record<string, unknown>;
      const milestones = parseAIMilestones(p?.milestones);
      if (!milestones.length) return null;
      return {
        type: "suggest_milestones",
        payload: {
          milestones,
          planTitle: typeof p?.planTitle === "string" ? p.planTitle : undefined,
        },
      };
    }
    if (parsed.type === "add_tracker") {
      const p = parsed.payload as Record<string, unknown>;
      const title = readTitle(p?.title);
      if (!title) return null;
      return {
        type: "add_tracker",
        payload: {
          planTitle: typeof p.planTitle === "string" ? p.planTitle : undefined,
          title,
          unit: typeof p.unit === "string" ? p.unit : undefined,
          goalDirection: VALID_GOAL_DIRECTIONS.includes(p.goalDirection as typeof VALID_GOAL_DIRECTIONS[number])
            ? (p.goalDirection as "increase_good" | "decrease_good")
            : "increase_good",
          goalValue: readNumber(p.goalValue),
          ...unreadFigures(p, ["goalValue"]),
        },
      };
    }
    if (parsed.type === "ask_clarification") {
      const p = parsed.payload as Record<string, unknown>;
      const question = typeof p?.question === "string" ? p.question.trim() : "";
      if (!question) return null;
      const options = Array.isArray(p.options)
        ? p.options.filter((o): o is string => typeof o === "string" && o.trim().length > 0).slice(0, 8)
        : undefined;
      return {
        type: "ask_clarification",
        payload: {
          question,
          ...(options && options.length > 0 ? { options } : {}),
          ...(typeof p.field === "string" && p.field ? { field: p.field } : {}),
        },
      };
    }

    if (parsed.type === "add_task") {
      const p = parsed.payload as Record<string, unknown>;
      if (!readTitle(p?.title)) return null;
      const task = parseAITaskFields(p);
      const days = readDays(p.days);
      const times = readTimeRange(p.startTime, p.endTime);
      // Which of day/startTime/endTime the model actually supplied, vs. what
      // parseAITaskFields backfilled just above so this always type-checks as
      // a placeable task — see the create_ritual branch above for why this
      // needs to be tracked separately (AIReviewSheet.tsx / checklist.ts ask
      // for these instead of silently keeping a fake 9am-Monday default).
      const unspecified: ("day" | "startTime" | "endTime")[] = [];
      if (!readDay(p.day) && days.length === 0) unspecified.push("day");
      if (!times.startTime) unspecified.push("startTime");
      if (!times.endTime) unspecified.push("endTime");
      return {
        type: "add_task",
        payload: {
          title: task.title,
          taskType: task.taskType ?? "task",
          day: task.day,
          days: days.length > 0 ? days : undefined,
          startTime: task.startTime,
          endTime: task.endTime,
          icon: task.icon,
          subtasks: task.subtasks,
          planTitle: typeof p.planTitle === "string" ? p.planTitle : undefined,
          ...(unspecified.length > 0 ? { _unspecified: unspecified } : {}),
        },
      };
    }
    if (parsed.type === "add_subtasks") {
      const p = parsed.payload as Record<string, unknown>;
      if (typeof p?.taskTitle !== "string" || !p.taskTitle.trim()) return null;
      const subtasks = Array.isArray(p.subtasks)
        ? p.subtasks.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
        : [];
      if (subtasks.length === 0) return null;
      return {
        type: "add_subtasks",
        payload: { taskTitle: p.taskTitle, subtasks },
      };
    }
    return null;
  } catch {
    return null;
  }
}
