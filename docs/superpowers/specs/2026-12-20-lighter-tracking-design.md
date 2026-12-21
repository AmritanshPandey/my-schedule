# Lighter Tracking

**Why.** Tracking read as heavy: seven category rows before the first tracker, a due tracker shown
twice, and a full-size coloured chart, badge and Details button on every card.

**Goal.** Open the page, see what's due, log it. Detail is one tap away. iPhone, PWA and desktop.

## Screens
- **List.** One card, one row per tracker: name, one short status, latest figure, its target, and a
  `+`. Due trackers come first. No plan headings; a plan's name shows only when two trackers share a name.
- **Tracker page.** One big figure, its target, one verdict against the plan, a plain ink line with the
  plan dashed, then Log. Below: plan, milestone with its health, check-in rhythm, entries (closed at
  first). Edit and delete are in the header.
- **Log sheet.** Titled with the tracker. A large number field, the last entry for reference, and the
  date as a "Today" pill.
- **Last 4 weeks.** Categories sit under the trackers as plain rows; ones with nothing logged are hidden.
  The PWA has never shown categories here, and still doesn't.
- **Desktop.** List on the left, the selected tracker or category on the right.

## Rules
- A due check-in outranks every other status in the list; the tracker page leads with the plan verdict.
- The milestone's health never sits beside the figure: it judges the milestone's work too, so the two
  can honestly differ.
- Gaps are rounded to the precision the person logs in, and to whole numbers from 1,000 up.
- Green means ahead, on plan or target met. The chart is ink.

## Approaches
1. **List, then a page per tracker (chosen).** Shortest page; a chart takes one tap.
2. Keep cards, shrink the charts. Still repeats everything for every tracker.
3. Collapsible rows. Keeps one long page that jumps as rows open.

## Not changing
Stored data, how progress and check-ins are calculated, and the charts on plan pages.
