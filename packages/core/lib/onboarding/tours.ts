/** One spotlight step: the element it points at, and what it says. */
export interface CoachMarkStep {
  /** The tour target id — `data-tour="<id>"` on web, a registered target on
   *  native — looked up fresh on every step change, so a step can point at a
   *  control mounted by a different part of the tree. */
  target: string;
  title: string;
  body: string;
}

/**
 * Central registry of every guided-tour id in the app — the single source of
 * truth Settings' "Replay guided tours" reads to reset all of them at once.
 * Kept deliberately short per page (2 steps): the job is fast orientation on
 * the one action that matters, not an exhaustive feature walkthrough.
 *
 * Overview isn't here — it already has its own dedicated "Getting started"
 * checklist card, and a second onboarding moment on the same page would be
 * ceremony, not help. Settings isn't here either — its rows are already
 * labeled plainly; a tour would explain the obvious.
 */
export const TOUR_IDS = ["today", "plans", "routine", "tracking"] as const;

export type TourId = (typeof TOUR_IDS)[number];

export const TOUR_STEPS: Record<TourId, CoachMarkStep[]> = {
  today: [
    {
      target: "today-timeline",
      title: "Your day, block by block",
      body: "Every task and block for today lands here in order. Tap one to see the details or mark it done.",
    },
    {
      target: "new-item-button",
      title: "Add to your day",
      body: "Put a new task on the schedule from here. Plans and routines each have their own add button.",
    },
  ],
  plans: [
    {
      target: "plans-list",
      title: "Goals say what you want",
      body: "Each goal lists the plans and routines that get you there, so you can see what is moving it.",
    },
    {
      target: "new-item-button",
      title: "Start with a goal",
      body: "Say what you want, then add a plan or a routine for it. A plan on its own works too.",
    },
  ],
  routine: [
    {
      target: "routine-view",
      title: "Habits you repeat",
      body: "Routine is for the small things you do on a schedule — track them daily and watch the streak build.",
    },
    {
      target: "new-item-button",
      title: "Add a habit",
      body: "Set how often it repeats, and it'll show up right where it belongs.",
    },
  ],
  // Only one step: Tracking has no create action of its own — a tracker is made
  // on its plan — so there is no "new-item-button" to point at here.
  tracking: [
    {
      target: "tracking-view",
      title: "Log it the moment it happens",
      body: "Tap + to log a number. Tap a tracker to see how it's moving against your plan.",
    },
  ],
};
