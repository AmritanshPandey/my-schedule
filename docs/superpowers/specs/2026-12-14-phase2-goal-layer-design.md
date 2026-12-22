# Phase 2 design: Goal Layer

Status: draft 2026-12-14. Source of truth: the "PlanR Phase 2 plan: Goal Layer (v2)" doc (https://claude.ai/artifact/CxtDZYDf46iEcSzmpf5uZo). This file is its repo copy for implementers. It builds on `2026-12-13-core-model-design.md`.

## Naming
- **M0 to M4**: the core model steps in `2026-12-13-core-model-design.md`. M0 (version gate) is merged.
- **Phase 1, 2, 4, 5**: product phases. Phase 2 starts when M4 merges.

## Objective
Every active goal shows how far along it is and whether this week's work keeps it on pace.

| Metric | Definition | Target |
| --- | --- | --- |
| Goal-linked work | % of active routines and plans attached to a goal | ≥ 70% |
| Finish lines | % of active goals with a finish line or ≥ 2 milestones | ≥ 60% |
| Weekly Review completion | % of weekly active users who finish a review that week | ≥ 35% |
| Review habit | % of new users who finish 4 reviews in their first 6 weeks | ≥ 20% |
| Review time | Median minutes, start to finish, full review | ≤ 3 |
| WCU | See below | +10% vs the same users' previous 8 weeks |
| Week-4 retention | After launch, once analytics exist | +5 points |

**WCU.** Week = Monday to Sunday, local time. A user counts if they had ≥ 3 eligible occurrences, completed ≥ 70% of them (at Min or Target, Done late included), on ≥ 2 distinct days. Vacation days and occurrences under a paused goal are not eligible. A streak freeze does not remove a miss. Baseline: computed from existing completion history.

## Workstream 1: Milestones and pace
1. Goal: title, a one-line "why" (the existing `description`, relabelled), optional target date, finish line (M3), status. Stored statuses stay `active | completed | paused | archived`; UI labels Active, Achieved, Paused, Dropped.
2. Milestones stay on plans. A milestone completes when every target it sets is met: tracker figure (exists), consistency target (exists), **count target (new)**: N completions of a linked task or routine; none set = ticked by hand (exists).
3. Creating a routine or plan asks "Which goal does this serve?". "No goal" allowed; shown as unlinked.
4. One-off plan tasks count toward the milestone whose dates they fall in; never toward routine streaks.
5. Pace from `paceHealth()` (M4): On pace, Behind, Off track, plus No date. Expected progress follows milestone target dates where set, a straight line only where not. Each state carries a one-line reason ("about 2 milestones behind"; "needs 1.4 kg a week, averaging 0.6").
6. Goal page: finish-line progress, plans and milestones, linked routines with this week's consistency, pace + reason, one-tap Replan next to Behind and Off track.
7. "This week for your goals" on Overview: per active goal, this week's scheduled tasks and routines that serve it.
8. 5 to 8 starter goal templates (Run a 10K, Learn Python basics, Read 12 books, …) with finish line, plan and milestones.

Acceptance: G-1 goal with finish line or ≥ 1 milestone in < 60 s (5 of 6 testers). G-2 a 12-week goal with 6 evenly dated milestones shows Behind at week 6 with 1 done, reason "about 2 milestones behind"; milestones dated at weeks 6 and 12 show On pace at week 2 with none done. G-3 count target 20 linked to Study completes on the 20th completion, same day.

## Workstream 2: Weekly Review
Flow: 1 Look back (per goal: routines' consistency %, milestones completed, pace change) · 2 Carry over (unfinished one-off tasks and moved future occurrences: Keep, Move, Drop) · 3 Adjust (≤ 2 coach suggestions: Accept, Edit, Dismiss) · 4 Plan next week (confirm, pick one focus goal) · 5 Close (one-line summary, e.g. "3 of 4 routines on track. Python milestone 3 done.").

- Median ≤ 3 minutes; every step skippable.
- A review belongs to one Monday–Sunday week; opens Friday, open until end of Monday (a Monday review covers the week just ended).
- Missed review → next open offers Quick Review (steps 1 and 4), no penalty, no "you missed" wording.
- Drop never edits the past: only unfinished one-off tasks and future occurrences. Past misses can be dismissed (as Needs attention does) but stay in history and consistency.
- One reminder at a user-set time via existing reminders. Default proposal: Sunday 19:00 local.
- Full review on both surfaces; desktop gets a wider look-back.
- Saved as a WeeklyReview record in the synced schedule.

Acceptance: R-1 5 of 6 testers (2 goals, 4 routines) finish in < 3 min. R-2 Move updates next week; Drop removes the future occurrence, past misses untouched. R-3 focus goal at top of Today and Overview the following week.

## Workstream 3: Coach rules through the Assistant
New insight kinds in `lib/intelligence/patterns.ts`, shown in review step 3 and as the Assistant's opening notice.

| Rule | Trigger | Suggestion | If accepted |
| --- | --- | --- | --- |
| Split | Task or routine moved ≥ 3 times in 14 days | "Try two shorter sessions" | Duration halved, +1 session a week, never past daily; editable |
| Move day | Same weekday missed in 3 of the last 4 weeks | "Move this to a day that works better" | Recurrence edited |
| Behind | Goal Behind or Off track in 2 reviews in a row | "Push the date, cut a milestone, or add a session" | Goal, plan or milestone edited |

Later (not Phase 2 build): Rightsize, Level up, Link.
Guardrails: ≤ 2 per review; ≤ 1 outside the review per week, counting the Assistant's own notices; every suggestion shows "Why you're seeing this" + Accept/Edit/Dismiss; dismissed rule silent for that item 4 weeks; thresholds in one config.

## Workstream 4: Streak and completion rules
| Topic | Rule |
| --- | --- |
| Day cutoff | A day closes at the Settings day start (same as auto-miss). |
| Min and Target | `Task.amount.min?` beside `target`. Min = done for streaks and consistency. |
| Miss | Current streak → 0; next completion → 1; best never resets. |
| Freeze | Automatic, 1 per routine per 4 weeks, covers the first miss in the window, streak only. App says "Freeze used". Derived from history, not stored. |
| Done late | Marking a missed day done after cutoff: counts for consistency and milestones, not streak. |
| Recovery | Rescheduling a miss keeps the miss; completing the rescheduled task is a normal completion and +1 recovery count. |
| Days off / paused goal | No miss, no streak break. |

## Workstream 5: CSV export and MCP spike
- CSV export of goals, milestones, routines, completion history (JSON backup exists).
- 3-day spike: MCP server, read tools (list goals, get this week, get pace) + one write (log a completion), reusing the Assistant's context builder. Output: go/no-go for Phase 3 + auth model. Nothing ships.

## Data model
| Entity | Change |
| --- | --- |
| Milestone | `countTarget? { itemId, count }` |
| Task | `amount.min?` |
| WeeklyReview | new: `id, weekStart, mode, startedAt, completedAt?, focusGoalId?, kept, moved, dropped` |
| Event log | milestone completed, routine linked, review started/completed, suggestion shown/accepted/edited/dismissed, task moved (freezes are derived, so no event) |
| Preferences | `silencedRules` |

Every shape change: migration + `MODEL_VERSION` bump.

## Measurement
Beta: opted-in users' synced schedules, read by a script; interview after each of 2 review cycles. Guardrails (directional): Behind users keep opening the app; median review ≤ 3 min; notification opt-outs don't rise. Retention A/B experiments after launch only.

## Open decisions
- Min toward count targets: full or half (proposed: full).
- Pace weighting: equal or user weights (proposed: equal).
- Show "Ahead" as a fourth state?
- Default review time (proposed Sunday 19:00).
- Analytics tool + consent wording.
- Phase 4 gate signal.
