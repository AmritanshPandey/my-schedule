# Chart visuals

Status: approved by the user on 2026-12-24 (mockup, then "PlanR green").

**Why.** The user shared a chart dashboard as a reference and asked for the app's data visuals to
follow it. Our reading: the charts should be richer and easier to read than the plain grey ones.

**What the reference gives us:** a scale with light dashed gridlines, a dark value bubble with a dashed
line to its point, one strong bar among pale ones, a soft fill under lines, stacked bars, a thicker ring
with gaps, and one card header (small grey label, bold figure, hairline).

| Chart | Change | Where |
|---|---|---|
| Task completion trend | Pale green bars, this week strong, % scale, bubble | Web desktop |
| This week / Weekly progress | Bars stacked by outcome: done, partly done, missed, to go | Web, iPhone |
| Tracker and plan charts | Green line, soft fill, scale, bubble | Web, iPhone |
| Where the day goes | Thicker ring with gaps, share of the day in the middle | Web desktop |
| Category pages | Same bars as the trend | Web, iPhone |
| Active tracking lines | Same green line; a worsening one stays rose | Web, iPhone |

**Unchanged:** goal progress bars, routine dots, the "Your day" strip, all data and all maths behind the
figures. **Left out:** pies, bubbles, candlesticks, the tinted page background, purple.

**Constraints:** WCAG AA in both themes; colour is never the only reading (every day keeps its count, every
outcome is named and counted); charts still read by touch, pointer and arrow keys; the bubble sits above
the plot so it never covers a point; reduced motion honoured; web and iPhone match.

**Approaches.** Restyle in PlanR green (picked: green already means progress), or take the reference's
purple and blue (closer to the picture, but purple is the Language category and DESIGN.md rules it out).
A charting library was not considered worth its weight: the charts are small and already hand-drawn.
