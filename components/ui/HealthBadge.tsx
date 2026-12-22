"use client";

import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleDashed,
  IconCircleDot,
  IconPlayerPause,
  type IconProps,
} from "@tabler/icons-react";
import type { ComponentType } from "react";
import { HEALTH_LABEL } from "@/lib/health";
import type { GoalHealth } from "@/lib/goalProgress";

/**
 * The one health badge in the app.
 *
 * Plans, milestones and goals all get their verdict from lib/health.ts, in one
 * set of words, and every surface shows it through this badge, so the same plan
 * can't read one way here and another there. `no_plans` and `paused` aren't
 * verdicts: a goal with nothing to measure is an empty form, not a failing one.
 */
/**
 * Icons rather than emoji, and a distinct *shape* per state rather than a
 * coloured dot: the colour already carries the ramp, so a badge that varies
 * only by hue says nothing to anyone reading it in greyscale or with a colour
 * vision deficiency. The label remains the accessible name — the icon is
 * decorative reinforcement, which is why it stays aria-hidden.
 */
export const HEALTH_BADGE: Record<
  GoalHealth,
  { Icon: ComponentType<IconProps>; label: string; className: string }
> = {
  done:        { Icon: IconCircleCheck,   label: HEALTH_LABEL.done,        className: "bg-neutral-100 text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-400" },
  not_started: { Icon: IconCircleDashed,  label: HEALTH_LABEL.not_started, className: "bg-neutral-100 text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-400" },
  no_plans:    { Icon: IconCircleDashed,  label: "Not set up",             className: "bg-neutral-100 text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-400" },
  paused:      { Icon: IconPlayerPause,   label: "Paused",                 className: "bg-neutral-100 text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-400" },
  too_early:   { Icon: IconCircleDot,     label: HEALTH_LABEL.too_early,   className: "bg-neutral-100 text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-400" },
  on_pace:     { Icon: IconCircleCheck,   label: HEALTH_LABEL.on_pace,     className: "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-400" },
  behind:      { Icon: IconAlertTriangle, label: HEALTH_LABEL.behind,      className: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400" },
  off_track:   { Icon: IconAlertCircle,   label: HEALTH_LABEL.off_track,   className: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400" },
};

/** The fill colour a progress bar should use for a given health. */
export const HEALTH_FILL: Record<GoalHealth, string> = {
  done: "bg-neutral-400 dark:bg-neutral-500",
  not_started: "bg-neutral-300 dark:bg-neutral-600",
  no_plans: "bg-neutral-300 dark:bg-neutral-600",
  paused: "bg-neutral-300 dark:bg-neutral-600",
  too_early: "bg-neutral-400 dark:bg-neutral-500",
  on_pace: "bg-emerald-500",
  behind: "bg-amber-500",
  off_track: "bg-rose-500",
};

export default function HealthBadge({
  health,
  size = "sm",
}: {
  health: GoalHealth;
  size?: "sm" | "md";
}) {
  const cfg = HEALTH_BADGE[health];
  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-bold ${cfg.className} ${
        size === "md" ? "px-2.5 py-1 text-[12px]" : "px-2 py-0.5 text-[10.5px]"
      }`}
    >
      <Icon size={size === "md" ? 14 : 12} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
      {cfg.label}
    </span>
  );
}
