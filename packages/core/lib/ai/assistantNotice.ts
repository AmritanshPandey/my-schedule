/**
 * What the Assistant brings up on its own when you open it: one observation
 * from your real schedule, with the change it suggests, if any.
 *
 * In order of what's most worth saying:
 *  1. the top risk from the pattern engine (a task that keeps slipping, a plan
 *     gone quiet, a week heavier than you finish), with its fix when there's
 *     one that can be applied;
 *  2. sessions missed in the last week that can be moved into free time;
 *  3. a progress check-in that's due;
 *  4. a win worth naming (a streak, a best week);
 *  5. what's next today.
 *
 * Built only from facts the app computed, so it costs no model call; the
 * model may reword it, checked against `fact`. Pure and React-free.
 */

import type { Schedule } from "../scheduleTypes";
import { localISODate } from "../dateUtils";
import { isListedPlan } from "../goalTarget";
import { analyzeExecution } from "../intelligence/patterns";
import type { Insight } from "../intelligence/types";
import { isAppliable } from "../intelligence/types";
import { dueCheckIns } from "../trackerCadence";
import { catchUpMoves, todayFacts } from "./assistantIntents";

export type NoticeAction =
  | { kind: "apply"; label: string }
  | { kind: "catchUp"; label: string }
  /** `planId` is "" when the tracker's plan has no page: it is logged in Tracking. */
  | { kind: "checkIn"; label: string; planId: string }
  | { kind: "today"; label: string }
  | { kind: "routine"; label: string };

export interface Notice {
  /** Stable for the same subject on the same day, so it isn't shown twice. */
  id: string;
  /** What the Assistant says, from the app's own facts. */
  text: string;
  /** The facts behind it, for checking a reworded version. */
  fact: string;
  insight?: Insight;
  action?: NoticeAction;
}

export const NOTICE_PROMPT =
  "Say this observation about their schedule to them in 1-2 short, direct sentences, in your own words. " +
  "Use only the facts given; no new numbers. If a change is offered, end by asking if they want it. No greeting, no emojis.";

export function noticePrompt(n: Notice): string {
  const offer = n.action ? `\nThe change you can offer: ${n.action.label}.` : "";
  return `${NOTICE_PROMPT}\nObservation: ${n.text}\nFacts: ${n.fact}${offer}`;
}

const lowerFirst = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

function fromInsight(i: Insight): Notice {
  const apply = i.suggestion && isAppliable(i.suggestion) ? { kind: "apply" as const, label: i.suggestion.label } : undefined;
  const ask = apply ? ` Want me to ${lowerFirst(apply.label)}?` : "";
  return { id: `insight:${i.id}`, text: `${i.title}. ${i.detail}${ask}`, fact: `${i.fact} ${i.detail}`, insight: i, action: apply };
}

/** The one thing worth saying now that isn't in `seen`, or null. */
export function pickNotice(schedule: Schedule, now: Date = new Date(), seen: readonly string[] = []): Notice | null {
  const todayISO = localISODate(now);
  const skip = new Set(seen);
  const candidates: (() => Notice | null)[] = [];

  let report: ReturnType<typeof analyzeExecution> | null = null;
  const getReport = () => (report ??= analyzeExecution(schedule, now));

  candidates.push(() => {
    const top = getReport().insights.find((i) => i.tone !== "win" && !skip.has(`insight:${i.id}`));
    return top ? fromInsight(top) : null;
  });

  candidates.push(() => {
    const moves = catchUpMoves(schedule, now);
    if (!moves.length) return null;
    const n = moves.length;
    const names = [...new Set(moves.map((m) => m.title))].slice(0, 2).join(" and ");
    const fact = `${n} missed ${n === 1 ? "task" : "tasks"} in the last week: ${names}. Free time found to make ${n === 1 ? "it" : "them"} up.`;
    return {
      id: `catchup:${todayISO}`,
      text: `You missed ${n === 1 ? "a task" : `${n} tasks`} in the last week (${names}). I found free time to make ${n === 1 ? "it" : "them"} up. Want to see?`,
      fact,
      action: { kind: "catchUp", label: n === 1 ? "Make it up" : "Make them up" },
    };
  });

  candidates.push(() => {
    const due = dueCheckIns(schedule.progressTrackers ?? [], schedule.metricEntries ?? [], todayISO, schedule.preferences?.startDate, schedule.plans)[0];
    if (!due) return null;
    const plan = schedule.plans.find((p) => p.id === due.tracker.planId);
    const where = plan ? ` for ${plan.title}` : "";
    const text = due.state.overdue
      ? `${due.tracker.title}${where} hasn't been logged in a while. A quick check-in keeps the trend honest.`
      : `${due.tracker.title}${where} is due a check-in.`;
    return { id: `checkin:${due.tracker.id}:${due.state.periodStart}`, text, fact: text, action: { kind: "checkIn", label: "Log it", planId: plan && isListedPlan(plan) ? plan.id : "" } };
  });

  candidates.push(() => {
    const win = getReport().wins.find((i) => !skip.has(`insight:${i.id}`));
    return win ? { id: `insight:${win.id}`, text: `${win.title}. ${win.detail}`, fact: `${win.fact} ${win.detail}`, insight: win } : null;
  });

  candidates.push(() => {
    const facts = todayFacts(schedule, now);
    if (!facts.tasks.length || facts.tasks.every((t) => t.completed)) return null;
    const text = facts.lines.slice(0, 2).join(". ") + ".";
    return { id: `today:${todayISO}`, text, fact: facts.lines.join(". "), action: { kind: "today", label: "Open Today" } };
  });

  for (const make of candidates) {
    const n = make();
    if (n && !skip.has(n.id)) return n;
  }
  return null;
}
