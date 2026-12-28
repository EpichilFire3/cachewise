# Design

The values the interface is drawn with, the screens it has, and the states each screen can be in. The
visual audit (`visual-audit.py` in epf3-skills) reads the first table under Tokens and the tables under Screens
and Audit exceptions; the rest is for people. The values live in `src/ui/styles.css`; change them there first,
then here.

## Tokens

Custom properties on `:root`. Lengths are in px at the default 16px root size. Where a colour has two values,
the second is the dark scheme's.

| Name | Axis | Value | Role |
| --- | --- | --- | --- |
| `--space-1` | space | 4px | tight stacks: lists in the rail, above and below a quiet button |
| `--space-2` | space | 8px | table cells (top and bottom), controls (top and bottom), badge sides, a chart and its legend |
| `--space` | space | 12px | the base step: gaps inside a panel, cell and control sides, the rail |
| `--pad` | space | 20px | padding of a panel or card |
| `--gap` | space | 24px (2 x `--space`) | gap between panels, and the indent of a list |
| `--radius` | radius | 6px | corners of panels, controls, badges and charts |
| `--text-small` | type | 14px | captions, badges, popovers, axis labels |
| `--text` | type | 16px | body, line height 1.5 |
| `--text-h3` | type | 18px | h3, and a Live card's lead sentence (semibold) |
| `--text-h2` | type | 24px | h2 |
| `--text-h1` | type | 36px | h1 |
| `--bg` | colour | #eceef3 / #14161f | page canvas |
| `--panel` | colour | #f9fafc / #1c1f2b | panels, cards, tables, controls |
| `--head` | colour | #e0e4ec / #242838 | table headers, the rail, the empty part of the meter |
| `--line` | colour | #c5cad6 / #363b4d | hairline borders and grid lines |
| `--fg` | colour | #1b1e2b / #e6e8ef | text, and the fill of the primary button |
| `--muted` | colour | #5b6275 / #9aa1b5 | captions, control borders |
| `--accent` | colour | #0e6b74 / #5fc4cf | links, the current page, focus rings, advice |
| `--warm` | colour | #b4470c / #f6a04a | text that says a cache is warm |
| `--cold` | colour | #3b3a98 / #9d9bf0 | text that says a cache is cold |
| `--warn` | colour | #8f1d1d / #ff6f6f | warnings, and figures that cost more |
| `--uncached` | colour | #5b6275 / #9aa1b5 | text for uncached or still working |
| `--warm-tint` | colour | #f4ebe8 / #3b312f | the fill of a Warm state chip |
| `--cold-tint` | colour | #e2e3f0 / #2e3047 | the fill of a Cold state chip |
| `--uncached-tint` | colour | #e6e8ed / #2e313e | the fill of a Working state chip |
| `--heat-0` | colour | #2b2a6b | heat ramp, coldest |
| `--heat-1` | colour | #7a2a8f | heat ramp |
| `--heat-2` | colour | #c43a6e | heat ramp |
| `--heat-3` | colour | #ec7a2c | heat ramp |
| `--heat-4` | colour | #f6c443 | heat ramp, hottest |
| `--s0` | colour | #026058 / #3c9b90 | chart series 0 |
| `--s1` | colour | #803100 / #cd632d | chart series 1 |
| `--s2` | colour | #7281fb / #886de9 | chart series 2 |
| `--s3` | colour | #5937af / #e7dd23 | chart series 3 |
| `--s4` | colour | #d0750a / #eeaafe | chart series 4 |
| `--s5` | colour | #8c8c8c / #e4e4e4 | chart series 5 |
| `--stroke` | stroke | 2px | chart lines and outlines of blocks |
| `--grid-weight` | stroke | 1px | chart grid lines |

Series colours are for marks and swatches. They are held to 3:1 against the panel, not to the 4.5:1 that text
needs, so text beside a series is in `--fg`.

`shell.css` may read only ten named properties (`shellStylesheet.test.ts`), so a spacing step or the radius is a
bare value there, equal to the property.

### Type

The family is Archivo, then the system sans-serif stack. Code uses the ui-monospace stack. Headings and numeric
cells are semi-condensed (`font-stretch: 87.5%`). `themeType.test.ts` allows no size outside the five above.

### Controls

A button, a text or number input and a select are `--control` (2rem, 32px) tall with the small type size, and 2.75rem (44px) in Accessible and, for all of them, at 40rem and below. Each has a hover and a pressed style, and a disabled one is at half opacity. An on/off setting is a switch. A state chip is Working, Warm or Cold with its icon, filled with its tint, and is never a link. A disclosure's chevron turns when it opens. Every snippet and command is one code block: OS tabs where the text differs, the target file's name, a copy button, lines that never wrap, at most 20rem tall. Secondary actions of a card sit in an overflow menu. Running text is at most `--measure` (68ch) wide.

### Layout

The rail shows at 60rem (960px) and above; below that it is a strip across the top whose seven items are one row that scrolls sideways. At 40rem (640px) and below every table is one block of labelled values per row. At 40rem (640px) and below the
Guide's glossary is one column instead of two. The content column is at most 70rem wide. A line chart is at least 50rem (800px) wide, so its labels stay readable, and scrolls inside its panel where
the panel is narrower; a table scrolls the same way. The ranked bars of Replay ("Which policy is cheapest?") are one drawing per row, as wide as
the panel with positions as shares of its width, so they fit at any width with text at its normal size and never scroll sideways. A
bar's direction carries cheaper or dearer (left of the centre line, an arrow cue), the series colour is only the mark's fill, and a ping
policy's bar is an outline. The zones ("What should I do for a gap this long?") and the breaks ("How often do I outlast the cache?")
share one time axis, logarithmic from 1 minute to 8 hours with a labelled slot at each end for breaks beyond it, and are drawn the same way: heights in
pixels, positions as shares of the width, so they fit at any width with text at its normal size and never scroll sideways. A zone's fill is
the warm end of the heat ramp where the cache is warm, its cold end for "Let it go cold", and an outline for pings; its name is written
only from 40rem up and only where it fits. A break is a dot at its length, stacked upward so none covers another (past 12 rows the dots
and rows shrink together): a filled circle for a warm return, a filled diamond for a cold return, an outlined square for a busy break.
The notify table of Replay has seven columns and fits at 1440 wide; at 40rem and below each row is a block of labelled values.
The session's turn strip is the same kind of drawing: its positions are shares of its panel's width, its labels sit in lanes so none covers another, and it never scrolls sideways, at 390px included.

## Screens

Routes are fragments, so the audit opens them as `/#/live` and so on. The session is one of the demo's two
ticking sessions.

| Route | Purpose | States | How each state is reached |
| --- | --- | --- | --- |
| `/#/` | orient, then operate: what cachewise is, the time-away slider, the last 7 days of returns, setup in two steps, three links | default, replay-loading, week-loading, live-loading, error | replay-loading: intercept /api/replay loading; week-loading: intercept /api/week loading; live-loading: intercept /api/live loading |
| `/#/setup` | the same screen as `/#/`, with focus on the setup heading | default | |
| `/#/live` | operate: one card per running session that opens with a sentence saying what to do (nothing while Claude works, reply by a time while warm, what the next message reads from scratch once cold), then the meter and countdown, a fuse with Cancel while a notify is pending, and a Details fold, waiting cards first, then a Just went cold group for the cards whose window ended 30 minutes ago or less (drained meter and faded chip once as the window ends, no motion in Accessible or under reduced motion); the last panel, Across your sessions, holds what a cache rewrite would cost now and Check plan usage | default, loading, error | loading: intercept /api/live loading |
| `/#/continue` | operate: one card for each session that made a request of its own, with how long ago you left it, its context size, whether its cache is warm and what waking it costs, and a button that copies the command that reopens it, buttons to name, pin or drop it, and below the list a Stale shelf of sessions idle for two days or more that asks "Keep or drop?" | default, loading, no-logs, error | loading: intercept /api/continue loading; no-logs: intercept /api/continue empty |
| `/#/sessions` | All sessions: every past session with its cost, sortable, showing the names you gave and a dropped mark with Undo, with a link back to Continue | default, loading, no-logs, error | loading: intercept /api/sessions loading; no-logs: intercept /api/sessions empty |
| `/#/sessions/3f1c9a7e-5b2d-4c8e-9a11-0d7e6b4a2c01` | one session: when it went cold, the turn strip, rewrites, requests, away gaps, notifications, subagent runs | default, loading, not-found, error | loading: intercept /api/sessions/ loading; not-found: url /#/sessions/no-such-session |
| `/#/replay` | operate (What-if): a verdict sentence, ranked bars of each policy's difference from what was paid, the Totals table, then one panel per question: zones on a time axis, breaks as dots, notify before cold, the build-up and the value of a ping | default, loading, no-logs, error | loading: intercept /api/replay loading; no-logs: intercept /api/replay empty |
| `/#/settings` | display mode, live switches, hook snippets, prices, parse report | default, loading, live-loading, error | loading: intercept /api/settings loading; live-loading: intercept /api/live loading |
| `/#/guide` | how to use cachewise, the glossary, how caching works | default, loading, no-logs, error | loading: intercept /api/replay loading; no-logs: intercept /api/replay empty |
| `/#/concept` | persuade: a simulation of saves for local models, in eight captioned beats, with what exists today and what the idea needs | default, walk-away, quicksave, hibernate, hours-pass, continue, restore, fork | walk-away: url /#/concept/walk-away; quicksave: url /#/concept/quicksave; hibernate: url /#/concept/hibernate; hours-pass: url /#/concept/hours-pass; continue: url /#/concept/continue; restore: url /#/concept/restore; fork: url /#/concept/fork |
| `/#/no-such-page` | the screen for a fragment that names no page: "No such page" and a link to Home | default | |

`error` has no way on purpose. A failed request is retried after 1, 2 and 4 seconds, and the screen says loading
until the last one fails. The audit takes its picture once the network has been quiet for half a second, so an
`intercept ... error` rule would give a picture of the loading state under the name error.

States that exist but that the audit cannot reach, because it can answer a request only with `[]`, an error or
silence:

- Home's last 7 days with no logs ("No logs were found"), with no session in the period, with sessions but no return, and with returns that were all warm. The audit's `[]` is a shape the server never sends. The demo's own week, with cold returns and the costliest linked to its session, is the default state and the audit renders it.
- Home's slider moved past the window: the sentence, the first row of blocks and the marker on the graph are all cold. The audit never moves the slider.
- Home's cold returns with some or no price: the extra cost is only the priced part, and a return with no price says so. The demo's returns all have a price.
- Home's setup section after a first report: a step reading "connected at", the one done line with its link to Settings (and the opening's setup link gone), the warning for a post from a session the log folder does not hold, the warning for refused notifications, and the error beside "Turn on the notification". The audit's demo server takes no post and its notification stays off. The demo's own setup, with its line, both snippets and no button, is the default state and the audit renders it.
- Home's setup section on a server that has had no report and is not the demo: both steps read "waiting for the first report since cachewise started at HH:MM", each with its Copy button, with the "Turn on the notification" button and the line about keeping a tab open. The audit runs on `--demo`, where those are replaced by "nothing to connect in the demo", so it never renders this state.
- Home's snippet whose clipboard is refused: the text selected in its block, with a line that says to copy it by hand. The audit presses nothing.
- Home with the live state failing: the setup section says what could not be loaded and shows no snippet; the opening keeps its link.
- Home with the replay or the week failing: that section says what could not be loaded and the rest shows.
- Live with no logs: a "No logs were found" panel. The audit's `[]` is a shape the server never sends, and the
  rail's Live now list fails on it, so the page goes blank.
- Live with logs but no running session: a "No live session" panel that links to Continue and Home; the Just went cold group follows when it has a card. The demo's ticking sessions go cold between requests, so the audit's picture shows the group only while one is.
- Continue with logs but no session that made a request of its own: "No session has made a request yet", and a link to All sessions.
- Continue with nothing recent (the list says there is nothing recent to pick up and the Stale shelf follows) and with every session dropped (it says so and links to All sessions), each with its undo lines; these and a failed save ("Could not save" beside the button pressed) are reached by pressing a button, which the audit cannot do.
- Sessions with a log folder that holds no session.
- Session detail when there are no logs at all.
- Settings with no logs: the usual panels under a "No logs were found" panel.
- Replay and Guide charts with nothing to draw: each chart is replaced by one sentence.
- The Accessible display mode, which prints every figure in full and enlarges the controls.

## Audit exceptions

| Selector | Check | Reason |
| --- | --- | --- |
| `details:not([open]) > :not(summary), details:not([open]) > :not(summary) *` | overlap | a folded section's content is not drawn, but the audit still measures its boxes; with every section open there is no overlap |
| `details:not([open]) > :not(summary), details:not([open]) > :not(summary) *` | target-size | as above: not drawn, so nothing to press |
| `.reveal` | contrast | the Copy button is transparent until its row is hovered or focused; on a touch screen and in Accessible it always shows |
| `/#/` | not-reached | the error text shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/live` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/continue` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/sessions` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/sessions/3f1c9a7e-5b2d-4c8e-9a11-0d7e6b4a2c01` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/replay` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/settings` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/guide` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `.sr-only` | clipping | text for screen readers, clipped to one pixel on purpose |
| `p span.tip, li span.tip` | target-size | a figure inside a sentence, as tall as its line (the inline exception of WCAG 2.5.8) |
| `p span.tip, li span.tip` | overlap | a figure that wraps with its sentence has one box round both of its lines, which meets its neighbours' |
