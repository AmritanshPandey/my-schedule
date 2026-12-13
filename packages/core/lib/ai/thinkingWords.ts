/**
 * What the Assistant shows while the model works: a rotating word for the
 * kind of thinking, and a line for each schedule tool the model really
 * calls ("Checked your evening free time"). Sharp and calm, never cute.
 *
 * Pure and React-free.
 */

export type ThinkingTopic = "route" | "intake" | "goal" | "milestones" | "phases" | "steps" | "today" | "progress" | "adjust" | "notice";

export const THINKING: Record<ThinkingTopic, readonly string[]> = {
  route: ["Reading that", "Working out what you mean", "Sorting the ask", "Listening closely"],
  intake: ["Thinking about what to ask", "Finding what matters", "Picking the right questions", "Sizing up the goal", "Reading between the lines"],
  goal: ["Framing it", "Sizing it up", "Weighing the deadline", "Shaping the goal", "Pinning down the outcome", "Making it measurable", "Checking it's realistic"],
  milestones: ["Mapping checkpoints", "Spacing the build", "Setting the markers", "Pacing the climb", "Drawing the route"],
  phases: ["Ramping the weeks", "Balancing the load", "Fitting your free time", "Building up gradually", "Pacing the sessions", "Leaving room to recover"],
  steps: ["Breaking it down", "Writing the steps", "Making each session concrete"],
  today: ["Looking at today", "Reading your day", "Lining up what's next"],
  progress: ["Reading your weeks", "Counting what got done", "Spotting the pattern", "Weighing the trend"],
  adjust: ["Rebalancing", "Reworking the week", "Finding a better fit", "Moving things around"],
  notice: ["Looking over your week", "Spotting patterns"],
};

/** The topic's words in a shuffled order, stable for one seed so a run doesn't jump around. */
export function thinkingWords(topic: ThinkingTopic, seed: number): string[] {
  const words = [...THINKING[topic]];
  let s = Math.abs(Math.floor(seed)) % 2147483647 || 1;
  for (let i = words.length - 1; i > 0; i--) {
    s = (s * 48271) % 2147483647;
    const j = s % (i + 1);
    [words[i], words[j]] = [words[j], words[i]];
  }
  return words;
}

const PART: Record<string, string> = { morning: "morning", midday: "midday", evening: "evening" };

/** A tool call the model made, as a line the person can read. */
export function toolStep(tool: string, arg?: string): string {
  const a = (arg ?? "").trim();
  switch (tool) {
    case "freeTime":
      return PART[a.toLowerCase()] ? `Checked your ${PART[a.toLowerCase()]} free time` : "Checked your free time";
    case "currentPlans":
      return a ? `Looked for plans about ${a.slice(0, 24)}` : "Looked at your current plans";
    case "trackRecord":
      return a ? `Checked your ${a.slice(0, 24)} track record` : "Checked your track record";
    default:
      return "Looked at your schedule";
  }
}
