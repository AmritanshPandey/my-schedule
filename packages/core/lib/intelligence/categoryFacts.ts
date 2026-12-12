/**
 * Fact lines for the two notes the phone's on-device model words: a short
 * note on one category's analysis page, and the weekly review on Overview.
 *
 * Same contract as progressFacts.ts: the app works out every number here, the
 * template writes a complete note from them, and the model may only reword
 * the same facts — `validateSummary` rejects a draft with any number that is
 * not in these lines.
 *
 * Pure and React-free.
 */

import { formatDelta, type CategoryAnalysis, type CategorySummary } from "../categoryAnalysis";
import type { ProgressFacts } from "./progressFacts";

export interface NoteFacts {
  lines: string[];
  nextSteps: string[];
  hasSignal: boolean;
}

function withDelta(stat: { label: string; value: string; delta: number | null }, points: boolean): string {
  const d = formatDelta(stat.delta, points);
  return d ? `${stat.label.toLowerCase()}: ${stat.value} (${d} vs the period before)` : `${stat.label.toLowerCase()}: ${stat.value}`;
}

// ── One category ─────────────────────────────────────────────────────────────

export function categoryFacts(a: CategoryAnalysis): NoteFacts {
  const lines: string[] = [];
  if (a.empty) return { lines, nextSteps: [], hasSignal: false };

  lines.push(`category: ${a.category.title}, last ${a.weeks} weeks`);
  for (const s of a.stats) if (s.value !== "–") lines.push(withDelta(s, s.label === "Done rate"));

  if (a.kind === "strength") {
    for (const e of a.exercises.slice(0, 3)) {
      const change = e.latest - e.start;
      const move = change > 0 ? `up ${change} ${e.unit} from ${e.start} ${e.unit}` : change < 0 ? `down ${-change} ${e.unit} from ${e.start} ${e.unit}` : "level";
      lines.push(`${e.name}: top weight ${e.latest} ${e.unit}, ${move}${e.records ? `, ${e.records} new record${e.records === 1 ? "" : "s"}` : ""}`);
    }
  } else if (a.kind === "general") {
    const sorted = a.tasks.filter((t) => t.rate !== null).sort((x, y) => (x.rate ?? 0) - (y.rate ?? 0));
    const weakest = sorted[0];
    const strongest = sorted[sorted.length - 1];
    if (strongest) lines.push(`most reliable: ${strongest.title}, ${Math.round((strongest.rate ?? 0) * 100)}% done`);
    if (weakest && weakest !== strongest && (weakest.rate ?? 1) < 0.6) {
      lines.push(`slipping: ${weakest.title}, ${weakest.completed} of ${weakest.resolved} done`);
    }
  }

  const thisWeek = a.weekly[a.weekly.length - 1];
  if (thisWeek && thisWeek.done + thisWeek.missed > 0) lines.push(`this week so far: ${thisWeek.done} done, ${thisWeek.missed} missed`);
  return { lines, nextSteps: [], hasSignal: lines.length > 1 };
}

export function templateCategoryNote(a: CategoryAnalysis, facts: NoteFacts): string {
  if (!facts.hasSignal) return "";
  // The same headline the Tracking row shows: volume for weights, else the first figure there is.
  const lead = a.kind === "strength" && a.stats[1]?.value !== "–" ? a.stats[1] : a.stats.find((s) => s.value !== "–");
  const sentences: string[] = [];
  if (lead) {
    const d = formatDelta(lead.delta, lead.label === "Done rate");
    sentences.push(`${lead.label}: ${lead.value} over ${a.weeks} weeks${d ? `, ${d} on the weeks before` : ""}.`);
  }
  const record = a.exercises.find((e) => e.records > 0);
  if (record) sentences.push(`${record.name} is up to ${record.latest} ${record.unit}.`);
  return sentences.join(" ");
}

export const CATEGORY_NOTE_PROMPT = `You write a 2-sentence note about one area of someone's routine, speaking to them as "you".
Rules:
- Use only the facts given. Copy every number exactly as written. Never invent numbers, reasons or feelings.
- Say what moved most, then one thing to keep or fix.
- No greeting, no lists, no markdown. Do not start with "I".
- Calm, direct and specific, like a good coach. Never hyped.`;

// ── The weekly review ────────────────────────────────────────────────────────

export function weeklyReviewFacts(summaries: CategorySummary[], progress: ProgressFacts): NoteFacts {
  const lines = [...progress.lines];
  for (const s of summaries) {
    if (s.empty) continue;
    const d = formatDelta(s.delta, s.kind === "general");
    lines.push(`${s.category.title}: ${s.label.split(" · ")[0].toLowerCase()} ${s.headline}${d ? ` (${d})` : ""} over 4 weeks`);
  }
  return { lines, nextSteps: progress.nextSteps.slice(0, 1), hasSignal: progress.hasSignal && lines.length > 0 };
}

export function templateWeeklyReview(summaries: CategorySummary[], progress: ProgressFacts, progressNote: string): string {
  const active = summaries.filter((s) => !s.empty);
  const up = active.filter((s) => (s.delta ?? 0) > 0).map((s) => s.category.title);
  const down = active.filter((s) => (s.delta ?? 0) < 0).map((s) => s.category.title);
  const sentences = [progressNote];
  if (up.length) sentences.push(`Moving up: ${up.slice(0, 3).join(", ")}.`);
  if (down.length) sentences.push(`Worth a look: ${down.slice(0, 3).join(", ")}.`);
  if (progress.nextSteps[0]) sentences.push(`Next: ${progress.nextSteps[0]}.`);
  return sentences.filter(Boolean).join(" ");
}

export const WEEKLY_REVIEW_PROMPT = `You write someone's weekly review of their routine: 3-4 sentences of plain prose, speaking to them as "you".
Rules:
- Use only the facts given. Copy every number exactly as written. Never invent numbers, tasks, reasons or feelings.
- Start with how the week went overall, then the area that moved up most, then the one that needs attention, then the suggested next step if one is given.
- No greeting, no lists, no markdown, no headings. Do not start with "I".
- Calm, direct and specific, like a good coach. Never hyped or preachy.`;

export function buildNoteUserMessage(facts: NoteFacts, ask: string): string {
  const parts = [`Facts:\n${facts.lines.map((l) => `- ${l}`).join("\n")}`];
  if (facts.nextSteps.length) parts.push(`Suggested next step:\n${facts.nextSteps.map((l) => `- ${l}`).join("\n")}`);
  parts.push(ask);
  return parts.join("\n\n");
}
