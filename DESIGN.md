---
name: PlanR
description: Mission Control for personal execution — plan, then actually do it.
colors:
  momentum-green: "#00A63E"
  momentum-green-accent: "#2FD46E"
  streak-green: "#00C950"
  green-pressed: "#008236"
  ink: "#0A0A0A"
  ink-soft: "#171717"
  surface-light: "#FAFAFA"
  surface-dark: "#0A0A0A"
  card-dark: "#171717"
  muted: "#737373"
# Type sizes mirror the --text-* ladder in app/globals.css. Category colour is
# not listed here: it belongs to the user's TaskCategory records, not the theme.
typography:
  display:
    fontFamily: "Nunito, ui-sans-serif, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Nunito, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.1
  title:
    fontFamily: "Nunito, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
  body:
    fontFamily: "Nunito, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.5
  label:
    fontFamily: "Nunito, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.08em"
rounded:
  sm: "6px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  full: "9999px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
components:
  # Full spec in §5 Buttons. Every button and icon button is a pill/circle.
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "#FFFFFF"
    rounded: "{rounded.full}"
    height: "48px"
  button-cta:
    backgroundColor: "{colors.green-pressed}"
    textColor: "#FFFFFF"
    rounded: "{rounded.full}"
    height: "48px"
  button-secondary:
    backgroundColor: "#F5F5F5"
    textColor: "#171717"
    rounded: "{rounded.full}"
    height: "48px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "#525252"
    rounded: "{rounded.full}"
    height: "48px"
  button-destructive:
    backgroundColor: "#E11D48"
    textColor: "#FFFFFF"
    rounded: "{rounded.full}"
    height: "48px"
  card:
    backgroundColor: "{colors.card-dark}"
    textColor: "#FFFFFF"
    rounded: "{rounded.lg}"
    padding: "16px 20px"
  input:
    backgroundColor: "{colors.card-dark}"
    textColor: "#FFFFFF"
    rounded: "{rounded.xl}"
    padding: "14px"
---

# Design System: PlanR

## 1. Overview

**Creative North Star: "Mission Control"**

PlanR is a dark-first command surface for people running their own execution OS. Every
screen is an instrument panel: the day's tasks, the week's bars, the streak, the trend —
all live readouts, with the next action never more than one tap away. The system is calm
under its energy. Motivation is real and earned (you executed; the streak proves it), not
manufactured with confetti. Color is a signal, not decoration. The interface is
native-fast: it renders instantly from local data, responds to every press, and never
makes you wait.

The aesthetic is **precise and native-fast** — crisp hairline borders, near-flat cards,
instant feedback, restraint over flourish. Surfaces are quiet so the content (your
progress) carries the energy. It draws from instrument panels and well-built native iOS
apps, not from marketing dashboards. The bar for every screen: it reads in a glance and
moves under your thumb. If a pixel isn't reporting state or inviting the next action, it's
noise — cut it.

This system explicitly rejects four things, carried from PRODUCT.md: the **gamified,
childish habit app** (no mascots, confetti spam, or badge-spam); the **cluttered
enterprise PM tool** (no Jira-dense gray panel overload); the **generic AI-SaaS template**
(no purple gradients, tracked uppercase eyebrows on every section, hero-metric clichés);
and the **sterile corporate calendar** (no lifeless Outlook grid).

**Key Characteristics:**
- Dark-mode-first; both themes are first-class, never an afterthought.
- One confident accent (Momentum Green) on a disciplined neutral base.
- Near-flat, border-defined surfaces — depth from hairlines and tonal layering, not shadow.
- Single typeface (Nunito) carrying the whole hierarchy through weight and scale.
- Motion is feedback, not choreography: fast, purposeful, reduced-motion-safe.

## 2. Colors

A disciplined neutral system carrying one confident green accent, with a tightly-scoped
set of category and status hues for data.

### Primary
- **Momentum Green** (#00A63E): The single brand accent. CTAs, success, completion checks,
  streak/progress signals. In dark mode it lightens to **Momentum Green Accent** (#2FD46E)
  for contrast against near-black surfaces. **Streak Green** (#00C950) is the brighter dot
  for live streak indicators; **Green Pressed** (#008236) is the pressed/active state.

### Secondary
- **Ink** (#0A0A0A) / **Ink Soft** (#171717): The *neutral* primary action color. The
  default UI button is ink, not green — green is reserved for affirmative/progress moments.
  Ink Soft also serves as the dark-mode card surface.

### Tertiary (data accents — scoped to timeline blocks & plan icons)
- **Cardio Orange** (#FF6900), **Health Lime** (#5EA500), **Focus Blue** (#155DFC),
  **Craft Amber** (#E17100), **Signal Pink** (#EC003F), **Strategy Purple** (#AD46FF),
  **Stream Cyan** (#00A6F4): Per-plan category accents. They exist to color-code plans and
  timeline blocks so the eye can sort the day by plan — nothing else. Never general UI
  chrome, never a substitute for Momentum Green on a CTA.

### Status (functional only)
- **Danger Red** (#FB2C36): Missed occurrences, destructive actions.
- **At-Risk Amber** (#E17100) and **Behind Rose** (#FB2C36) pair with green on the status
  ramp for the instruments. **Info Blue** (#155DFC): links and informational accents.

### Neutral
- **Surface Light** (#FAFAFA): Light-theme body background.
- **Surface Dark** (#0A0A0A): Dark-theme body background (neutral-950).
- **Card Dark** (#171717): Dark-theme card/surface (neutral-900).
- **Muted** (#737373): Secondary text, labels, inactive icons (neutral-500). Hairline
  borders are `neutral-200/70` (light) and `white/[0.07]` (dark).

### Named Rules
**The One Signal Rule.** Momentum Green means progress: done, success, streak, the
next-step CTA. It never appears as decoration. If green isn't reporting forward motion, it
shouldn't be on screen.

**The Ink-First Rule.** The default action button is ink (#0A0A0A), not green. Green is
spent on completing work (Mark done, Done, Complete). Creating, adding and saving are ink.
Two green buttons competing on one screen is a bug.

## 3. Typography

**Display / Body / Label Font:** Nunito (with `ui-sans-serif, system-ui, sans-serif`)

**Character:** One warm, rounded humanist sans carries the entire system. Hierarchy comes
from weight (500 → 800) and scale, never from a second typeface. Nunito's rounded
terminals keep the dense, data-heavy screens feeling approachable rather than clinical —
the friendliness that offsets all the numbers.

### Hierarchy
- **Display** (800, 40px, line-height 1, -0.01em): The single big number on a card — the
  week's completion %, the streak count. One per card, maximum.
- **Headline** (800, 22px, 1.1): Page titles ("Overview"), large stat values.
- **Title** (700, 15px, 1.3): Card headers ("This Week", "Active Tracking"), task titles,
  list-row primary text.
- **Body** (500, 13px, 1.5): Supporting copy, descriptions, secondary row text. Cap long
  prose at 65–75ch.
- **Label** (700, 11px, 0.08em, UPPERCASE): Stat captions ("TASKS DONE"), section eyebrows.
  Reserved for short captions only — never a sentence.

### iPhone app scale
The iPhone app (Avenir Next) reads at arm's length, so it runs larger than the desktop:
- **Row and card titles** 17px, 600 to 700. **Body and fields** 16 to 17px.
- **Supporting line** 15px, 500. One per row; anything more belongs on the detail page.
- **Section labels and captions** 14px, 600, sentence case. No uppercase labels.
- **Badges, tab labels, column heads** 13px. **AM/PM, version line, small table heads** 12px.
- Nothing is set under 12px (`apps/native/__tests__/readableText.test.ts` checks this).

### Named Rules
**The One Big Number Rule.** Display size is for a single headline metric per card. If two
numbers fight for Display weight, neither is the headline; demote one to Title.

**The Sentence-Case Rule.** Body and titles are sentence case. Uppercase is for Labels of
≤4 words only. No ALL-CAPS sentences, ever.

## 4. Elevation

Near-flat by doctrine. Depth is carried by **hairline borders and tonal layering**, not by
shadow. Cards are defined by a 1px border (`neutral-200/70` light, `white/[0.07]` dark)
over a surface one tonal step from the background — not by a drop shadow. Shadows exist
only for genuinely floating layers (nav bar, popovers/sheets), and even then they're
whisper-soft.

### Shadow Vocabulary

Four tokens in `app/globals.css`, and nothing else. Each resolves through a
theme-switched var, because a shadow tuned for white is invisible on `#0A0A0A`.

- **`shadow-nav`** — the floating bottom nav / app shell.
- **`shadow-popover`** — bottom sheets, menus, anything overlaying content.
- **`shadow-hero`** — the two designated hero moments (streak banner, primary
  dashboard metric). Not for ordinary cards.
- **`shadow-now`** — the current-task ring. A *signal*, not depth: it is the one
  place a shadow is allowed to spend Momentum Green.

There is deliberately **no card shadow**. A resting card is a hairline over a
tonal surface; see the rule directly below. Any element using one of these must
carry `data-glass`, or `tests/e2e/schedule-smoke.spec.ts` fails the build.

### Named Rules
**The Border-Before-Shadow Rule.** A resting surface is defined by its border and tone, not
a shadow. Reach for shadow only when an element genuinely floats above the page (nav,
sheet, popover). Stacked shadows on flat cards are forbidden.

## 5. Components

The feel across all components is **precise and native-fast**: crisp borders, near-flat
fills, instant `active:scale` feedback, restraint over flourish.

### Buttons

One vocabulary on both surfaces. Web: `components/ui/Button.tsx` and
`components/ui/IconButton.tsx`. Native: the same files under `apps/native/src/components/ui/`,
with the same variant and size names. Never hand-roll a `<button>` / `Pressable` that looks
like a button; if a case isn't covered, extend the component.

**Shape.** Every button is a pill (`rounded-full`); every icon button is a circle. No
`rounded-xl` buttons, no square icon buttons. The shape is how you know it's pressable.

**Variants** (`Button` and `IconButton` share the names and colours):

| Variant | Light | Dark | Use it for |
|---|---|---|---|
| `primary` | Ink #0A0A0A fill, white label | White fill, ink label | The main action of a sheet, card or empty state: Create, Add, Save, Reschedule, Continue, Go to. The default. |
| `cta` (Button only) | #008236 fill, white (4.95:1) | #2FD46E fill, ink (10.2:1) | Completing work and nothing else: Mark done, Done, Complete session, Complete goal. Never two on one screen. Adding or creating is `primary`, not green. Where **Start** leads (a task with a time or steps, today), it is `primary` and Done beside it is `secondary`. |
| `secondary` | `black/5%` wash, neutral-900 label | `white/8%` wash, neutral-100 label | Alternatives beside a primary ("Cancel", "Skip"), standing tools like Add / Edit / Duplicate, and an action repeated down a list (each row's "+ Log"). The everyday icon button. |
| `ghost` | Transparent, neutral-600 (7.8:1) | Transparent, neutral-300 (12:1) | Low-emphasis and inline actions: "Clear", "Show all", toolbar icons, header icons on glass. |
| `destructive` | #E11D48 fill, white (4.70:1) | same | The confirm step of a destructive action ("Delete plan" in a ConfirmSheet). |
| `destructiveSecondary` | Rose 10% wash, #BE123C label (5.5:1) | Rose 14% wash, #FB7185 (5.9:1) | The entry point to a destructive action in a list or settings row ("Delete account…", "Reset data"), which then confirms. |

IconButton's `destructive` is quiet: neutral icon at rest, rose wash and #BE123C / #FB7185 on
hover, focus and press. A trash icon already says what it does, and a column of red icons is
noise. Its `primary` is for a toggle's on state; pass `selected` and the button switches to
ink with `aria-pressed`.

The washes are translucent on purpose: `secondary` and `ghost` read the same on a white card,
the #FAFAFA page, a sheet and the liquid-glass header.

**Sizes.** Visual height, with the hit area always at least 44px:

| Button | Height | Padding | Label | Icon | Hit area |
|---|---|---|---|---|---|
| `sm` | 36px | 14px | 13px semibold | 15px | 44px (`tap-target` / `hitSlop`) |
| `md` | 44px | 16px | 14px semibold | 16px | 44px |
| `lg` (default) | 48px | 20px | 16px semibold | 18px | 48px |

| IconButton | Size | Icon | Hit area |
|---|---|---|---|
| `xs` | 24px | 14px | 44px |
| `sm` | 32px | 16px | 44px |
| `md` (default) | 40px | 18px | 44px |
| `lg` | 44px | 20–22px | 44px |

Use `lg` for full-width and sheet-footer actions, `md` for actions inside cards and empty states, `sm` for dense desktop toolbars and in-row actions. A
Button's icon sits before its label (`+ Add`, not `Add +`) and takes the label's colour; the
one exception is a navigation chevron after the label (`trailingIcon`: "Today ›").
Buttons side by side share a size. Next to an IconButton, match heights: IconButton `lg`
(44px) sits with Button `md` (44px), IconButton `sm` (32px) with nothing smaller than
Button `sm`.

**States.**
- **Hover** (pointer only): one step darker fill (`primary` → neutral-800 / neutral-200,
  `secondary` → `black/9%` / `white/14%`, `ghost` gains the `secondary` wash).
- **Pressed:** the hover fill plus `scale(0.97)`, 150ms. Paired with a light haptic on native.
  Reduced motion keeps the colour change and drops the scale.
- **Focus-visible:** 2px ring, 2px offset, #008236 (light, 4.95:1 on white) / #2FD46E (dark,
  10.2:1 on #0A0A0A). Never `outline: none` without it.
- **Disabled:** 40% opacity, no hover or press, `cursor: not-allowed`, `aria-disabled`.
  Prefer explaining why over disabling.
- **Loading:** `loading` swaps the leading icon for a spinner in the label colour, keeps the
  width, sets `aria-busy`, and ignores presses. The label may change to the present
  participle ("Saving…").
- **Selected** (IconButton toggles): `primary` fill and `aria-pressed="true"`.

**Not buttons.** Chips, segmented tabs, day pickers, list rows and checkboxes have their own
patterns (below). `AddRowButton`, the dashed full-width row that ends a repeatable list, is the
one add affordance that isn't a Button; anywhere else, adding is a `secondary` Button with a
`+` icon ("+ Add") or a `secondary` / glass-header IconButton.

### Chips / Pills
- **Style:** `rounded-full`, hairline border, muted by default. Active state fills with ink
  (`bg-neutral-900 text-white`) — a small inversion, not a color shift.
- **Choice chips** (a pick in a form: a start time, a duration, a weekday): 44px tall,
  `px-4`, `text-[14px] font-semibold` (`ui/FormChips` `ChoiceChip`; 40px / 13px on desktop).
  Display-only tags and badges may stay smaller.

### Cards / Containers
- **Corner Style:** `rounded-2xl` (16px).
- **Background:** White (light) / Card Dark #171717 (dark).
- **Shadow Strategy:** Border-defined; see Elevation. Resting cards usually carry no shadow.
- **Border:** 1px hairline — `neutral-200/70` light, `white/[0.07]` dark.
- **Internal Padding:** 16–20px (`px-5 py-4` is the house default).
- **Nesting:** Inner panels use a tonal wash (`neutral-50` / `white/[0.04]`), never a second
  bordered card. Nested cards are forbidden.

### Inputs / Fields
- **Style:** `rounded-2xl`, surface fill, `font-size: ≥16px` on mobile (prevents iOS zoom).
- **Focus:** Accent border shift (`border-emerald-500/70`), no heavy glow.
- **Affordance:** Monospace is used for structured paste/template input where alignment
  matters.

### Forms (create / edit sheets)
One mobile-first pattern for every create and edit sheet (task, plan, AI plan, milestone,
routine, goal), on the PWA and iOS alike. The kit is `ui/FormChips` on both platforms.
- **Labels above, never beside.** A field's label sits on top of it (`FieldLabel` / the
  eyebrow); no cramped left-hand label column. A row of quick-picks under a field takes a
  quieter sentence-case label ("Start at", "Duration") rather than another eyebrow.
- **44px everything.** Fields, chips, day buttons, swatches (a 32px dot in a 44px target)
  and icon tiles. Text in fields is ≥16px.
- **One line per row of choices.** A chip row scrolls sideways (`ChipRow`), bleeding to the
  sheet edge, instead of wrapping into a crowded second line. The week is seven equal
  buttons on one row, with "Every day" as its own chip above it.
- **Rhythm.** 28px between sections, 20px between fields in a section, 8px label → control.
- **Long forms are full height** (`BottomSheet` `fullHeight`), the only way an iOS sheet
  scrolls the focused field clear of the keyboard. A form that fits above it can stay short.
- **The primary action is pinned.** Save / Create sits in the sheet's footer, above the
  keyboard: TrueSheet's footer on iOS (`BottomSheet` `footer`), `STICKY_SHEET_FOOTER` with
  `scroll-pb-24` on the web, so a focused field scrolls clear of it.
- **Native pickers for dates and times.** `ui/DateInput` / `ui/TimeInput`: the system
  calendar and time wheels on iOS, `<input type="date|time">` on touch in the PWA. The
  custom calendar and typed time field remain for a mouse and for Android's time.

### Navigation
- **Style:** Floating bottom nav (mobile) with the Nav shadow; left sidebar (desktop).
  Active item uses ink/green; inactive is Muted. Tap targets ≥44px.

### Bottom Sheet & Modal
The same component, two registers — it knows where it is.
- **Mobile:** A bottom sheet that springs up from the bottom edge (`rounded-t-[32px]`, a
  10×4px drag handle, `bg-black/40` backdrop). Motion is a real spring (stiffness 380,
  damping 30, mass 0.9), not a linear slide — it should feel grabbed and released.
- **Desktop:** A centered modal (`rounded-2xl`, ≤520px) that scales in from 0.97 over a
  `bg-black/50 backdrop-blur-[3px]` scrim, 180ms on an `[0.22, 1, 0.36, 1]` ease.
- **Shared:** The Popover shadow, scroll-locked body, Esc-to-close, and safe-area padding.

### Segmented Tabs
- **Style:** A pill track (`bg-neutral-100` / `white/[0.05]`, `rounded-xl`, 4px inset). The
  active segment is a raised white chip with a 1px ring and the Card shadow; inactive
  segments are Muted text only. Switching modes (Single / Bulk), not navigating between
  pages.

### Timeline Block (Week Grid)
The colored task block on the desktop week grid (and its taller mobile list twin).
- **Identity = category color.** The block carries its plan's category hue three ways at
  once: a 1px full border in the hue, an 8% tint wash of the hue across the whole block
  (18% in dark), and a 3px `inset` left rail (`box-shadow: inset 3px 0 0`) reinforcing the
  edge. The time text and duration pill are the same hue. **This is the one sanctioned
  exception to the side-stripe ban** — the rail is legal here because the *entire* block is
  saturated in the color (border + tint + text), so the rail reinforces an identity rather
  than being a lone stripe on a neutral card.
- **Shape:** `rounded-[8px]` (grid) / `rounded-[18px]` (list). Surface is white / neutral-900
  under the tint.
- **Content:** plan eyebrow (8px uppercase), title, then a bottom-pinned time row in the
  category hue with a hairline duration pill.
- **Checkbox:** 18–22px, `rounded-[5px]`; fills Streak Green when done/partial, Rose when
  missed. Resolved blocks drop to 60% opacity with a strikethrough.
- **Hover (grid):** lifts 1px with a soft `0 6px 16px -6px rgba(0,0,0,0.25)` shadow.
- **The now-line:** a 1.5px Rose (#FB2C36) rule with a 7px dot, ticking every minute on
  today's column only.

### Signature Component — The Instruments
Three live readouts are the system's signature, all reading on one status ramp (green ≥70%,
amber 40–69%, rose <40%) so a glance answers "on track / at risk / behind":
- **Week bars:** Seven thin pills, height = completion, today ringed in green.
- **Consistency ring:** A 44px SVG `stroke-dasharray` ring with the percentage in a punched-out
  center (tabular-nums). The fill color is the status ramp; the track is `neutral-200`.
- **Execution trend:** The 8-week chart on the Weekly Progress card.

These are the instruments of Mission Control: never decorative, always reporting real state.

### Tracking
A list, then a page. Each tracker is one row in one card: name, one short status, latest figure, its
target, and a round `+`. Due trackers come first. Charts never appear in the list. The tracker's page
carries one big figure, one verdict against the plan, and a quiet chart: an ink line with an end dot,
the plan dashed in gray, and only the first and last dates. No grid, area fill or value axis. The
milestone's health sits on its own labelled row, never beside the figure. On desktop the page opens to
the right of the list. Gaps are rounded to the precision the person logs in
(`packages/core/lib/trackerDisplay.ts`). Category pages use the same ink: bars are slim, with only the
current week solid.

### The Overview
One set of selectors (`lib/overview.ts`) feeds every surface, so the numbers match everywhere.
Execution comes first; strategy follows.
- **Desktop:** header with date and streak pill → Today's plan · Today's routine · Active
  tracking → Where the day goes · Goals & milestones → Weekly progress (with the Mon–Sun line)
  · Routine consistency · Task completion trend.
- **Phone (PWA and iOS):** Today's plan as the hero, with the streak chip in its corner →
  Today's routine → Active tracking (3 rows) → Goals & milestones → Weekly progress
  (numbers only). The day donut, routine dots and completion trend stay on desktop.
- **The hero is a white card.** Green appears only on the progress bar and the checked boxes.
- **The phone's streak chip is the one gradient:** rose `#E11D48` to amber `#B85C00`, deep enough
  for its white text to stay above 4.5:1 all the way across.
  Checking a row is the one-tap "mark done".
- **Needs-attention items fold into the card they belong to.** There is no separate list:
  - A slipping milestone gets an amber callout with "Update plan" under its goal.
  - A due check-in gets a "Due" badge on its tracker row, and due trackers sort first.
  - A routine whose streak ends tonight says so on its own row.

### Named Rules
**The Native-Register Rule.** Motion matches the surface. Mobile overlays use springs (they
feel physical, grabbed-and-released); desktop overlays use short eased curves (≤200ms,
`[0.22, 1, 0.36, 1]`). Page-level transitions are feedback, never choreography — no
orchestrated entrances, no scroll-driven sequences. Every motion has a
`prefers-reduced-motion` fallback (crossfade or instant).

## 6. Do's and Don'ts

### Do:
- **Do** keep Momentum Green (#00A63E) for progress only — CTAs, completion, streaks, the
  next action. Let its rarity make it mean something (The One Signal Rule).
- **Do** make the default action button ink (#0A0A0A), spending green only on the
  action that completes work (The Ink-First Rule).
- **Do** define resting surfaces with 1px hairline borders and tonal layering; reach for
  shadow only when an element truly floats (The Border-Before-Shadow Rule).
- **Do** carry the whole type hierarchy with Nunito weight + scale; one Display number per
  card.
- **Do** build every button from `Button` / `IconButton` (pill / circle, press scale, haptics on mobile); keep
  tap targets ≥44px.
- **Do** match motion to the surface: springs for mobile sheets, short eased curves for
  desktop modals (The Native-Register Rule).
- **Do** drive every progress instrument (bars, ring, trend) off the one status ramp
  (green ≥70 / amber 40–69 / rose <40) so they read consistently at a glance.
- **Do** ship every state in both light and dark, and give every animation a
  `prefers-reduced-motion` fallback.

### Don't:
- **Don't** build the gamified/childish habit-app look: no mascots, confetti spam, or
  badge-spam. Reward is the honest streak, not a cartoon.
- **Don't** drift toward a cluttered enterprise PM tool: no Jira-dense gray panel overload.
  Show what matters now.
- **Don't** use the generic AI-SaaS template: no purple gradients, no `background-clip:text`
  gradient text, no tracked uppercase eyebrow above every section, no hero-metric cliché.
- **Don't** ship a sterile corporate calendar grid with zero warmth.
- **Don't** put a `border-left`/`border-right` greater than 1px as a colored accent stripe
  on cards or rows. Use full hairline borders or a tonal wash instead. (The one exception is
  the Timeline Block, where the whole block is saturated in the category hue — border, tint,
  and text — so the rail reinforces an identity rather than standing alone.)
- **Don't** nest a bordered card inside another bordered card; use a tonal inner panel.
- **Don't** stack drop shadows on flat resting cards, or use ALL-CAPS sentences.
- **Don't** spend a category accent (Cardio Orange, Focus Blue, etc.) on UI chrome or a
  CTA. They color-code plans only; completing work is always Momentum Green.
- **Don't** linear-slide a mobile sheet or skip the drag handle — it should spring, and it
  must look grabbable.
