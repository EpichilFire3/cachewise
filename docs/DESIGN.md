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
| `--text-h3` | type | 18px | h3, and a Live card's sentence (semibold) |
| `--text-h2` | type | 24px | h2, and a Live card's countdown |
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

The rail shows at 60rem (960px) and above; below that it is a strip across the top whose seven items are one row that scrolls sideways. At 40rem (640px) and below every table is one block of labelled values per row, except the All sessions table, where each session is three lines with no labels and a "Sort by" select stands in for the headers; between 40rem and 60rem that table has no Project and no Requests column. At 40rem (640px) and below the
Guide's glossary is one column instead of two. The content column is at most 70rem wide. The request timeline in the Guide's Advanced section is at least 50rem (800px) wide, so its labels stay readable, and scrolls inside its panel where
the panel is narrower; a table scrolls the same way. The ranked bars of What-if ("Which setting is cheapest?") are one drawing per row, as wide as
the panel with positions as shares of its width, so they fit at any width with text at its normal size and never scroll sideways. A
bar's direction carries cheaper or dearer (a saving runs right of the centre line; a dearer option runs left, in the warning colour; each with an arrow cue). The
histogram ("How long are your breaks?") is on a time axis, logarithmic from 1 minute to 8 hours with a labelled slot at each end for
breaks beyond it: heights in pixels, positions as shares of the width, so it fits at any width and never scrolls sideways. Each bar is
one stretch of break lengths with its count above it, split into a warm part, solid, and a cold part, pale and outlined; rules mark 5
minutes and 1 hour.
The session's turn strip is the same kind of drawing: its positions are shares of its panel's width, its labels sit in lanes so none covers another, and it never scrolls sideways, at 390px included.

## Screens

Routes are fragments, so the audit opens them as `/#/live` and so on. The session is one of the demo's two
ticking sessions.

| Route | Purpose | States | How each state is reached |
| --- | --- | --- | --- |
| `/#/` | persuade (title Keep your agent's memory warm): the why, the cache definition and its drawing, two stakes tiles, Warm or cold in two columns, the last 7 days as four tiles, one button to Setup | default, replay-loading, week-loading, live-loading, error | replay-loading: intercept /api/replay loading; week-loading: intercept /api/week loading; live-loading: intercept /api/live loading |
| `/#/setup` | operate (Connect Claude Code): two numbered steps, each with its instruction, connection chip and snippet, step 1 also with a version badge | default, loading, error | loading: intercept /api/live loading |
| `/#/live` | operate: one card per running session with its name, project and state chips, a countdown and labelled meter while warm, one sentence (nothing while Claude works, warm until a time, cold since a time, with what would be re-read), a warning row with its fuse and Cancel while a notify is pending, Reopen (primary when cold) and a Cost breakdown fold, waiting cards first, then a Just went cold group for the cards whose window ended 30 minutes ago or less (faded chip once as the window ends, no motion in Accessible or under reduced motion); the last panel, Across your sessions, holds what a tools or plugin change would re-read now and Check plan usage, drawn as labelled bars | default, loading, error | loading: intercept /api/live loading |
| `/#/continue` | operate: the tabs Pick up and All sessions; Pick up has the client choice (Terminal, VS Code, Claude app), the filter chips Warm, Cold, Idle and Archived and the sort, then one card for each session that made a request of its own, with its state, what it costs to re-read, one Reopen control and a menu to rename, pin or archive it | default, loading, no-logs, error | loading: intercept /api/continue loading; no-logs: intercept /api/continue empty |
| `/#/sessions` | All sessions: every past session with its state, last activity, cost and a Reopen icon button, sortable (by a "Sort by" select at 40rem and below), over why the cache was re-read, showing the names you gave and an Archived mark with Restore, as the second tab of Continue | default, loading, no-logs, error | loading: intercept /api/sessions loading; no-logs: intercept /api/sessions empty |
| `/#/sessions/3f1c9a7e-5b2d-4c8e-9a11-0d7e6b4a2c01` | one session: breadcrumb, header values with Reopen, the figures of its re-reads and the turn strip, one Requests table (25 to a page, Re-reads, Breaks or All, technical columns off), notifications, helper runs | default, loading, not-found, error | loading: intercept /api/sessions/ loading; not-found: url /#/sessions/no-such-session |
| `/#/replay` | operate (What-if): one sentence naming a cheaper setting with the setting to copy, or a card saying nothing needs changing; ranked bars and a table of the settings (folded away with nothing to change); a histogram of break lengths with what to do for each; the cache left behind by finished sessions and compactions | default, loading, no-logs, error | loading: intercept /api/replay loading; no-logs: intercept /api/replay empty |
| `/#/settings` | operate: five sections of label, control and help line: Notifications, Connection, Prices, Display, Diagnostics (closed) | default, loading, live-loading, error | loading: intercept /api/settings loading; live-loading: intercept /api/live loading |
| `/#/settings/prices` | operate: Settings opened with the price table at the top of the window | default | |
| `/#/guide` | read: the three states, what you can do, the screens, ten terms and a closed Advanced section | default, loading, no-logs, error | loading: intercept /api/replay loading; no-logs: intercept /api/replay empty |
| `/#/concept` | persuade: a player for nine scenes of a mock agent window that manages its own cache; it plays on open and steps still by still | default, keep-warm, flush, auto-flush, auto, clean-history, thinner, break-preview, cache-budget | keep-warm: url /#/concept/keep-warm; flush: url /#/concept/flush; auto-flush: url /#/concept/auto-flush; auto: url /#/concept/auto; clean-history: url /#/concept/clean-history; thinner: url /#/concept/thinner; break-preview: url /#/concept/break-preview; cache-budget: url /#/concept/cache-budget |
| `/#/no-such-page` | the screen for a fragment that names no page: "No such page" and a link to Home | default | |

`error` has no way on purpose. A failed request is retried after 1, 2 and 4 seconds, and the screen says loading
until the last one fails. The audit takes its picture once the network has been quiet for half a second, so an
`intercept ... error` rule would give a picture of the loading state under the name error.

States that exist but that the audit cannot reach, because it can answer a request only with `[]`, an error or
silence:

- Home with no logs (one stakes tile, the built-in example, no last 7 days), and its last 7 days with no return or with returns that were all in time. The audit's `[]` is a shape the server never sends. The demo's own week, with late returns and the worst break linked to its session, is the default state and the audit renders it.
- Home's cold returns with some or no price: the extra cost is only the priced part, and a return with no price says so. The demo's returns all have a price.
- Setup after a first report: a chip reading "Connected HH:MM", and the warning for a post from a session the log folder does not hold. The audit's demo server takes no post. The demo's own screen, with "Sample data" chips and the Copy buttons, is the default state and the audit renders it.
- Setup on a server that has had no report and is not the demo: both chips read "Not connected" and each snippet has its Copy button. The audit runs on `--demo`.
- Setup's snippet whose clipboard is refused: the text selected in its block, with a line that says to copy it by hand. The audit presses nothing.
- Home with the live state failing: a line in place of the closing button to Setup says the live state could not be loaded, and the rest shows.
- Home with the replay or the week failing: that section says what could not be loaded and the rest shows.
- Live with no logs: a "No logs were found" panel. The audit's `[]` is a shape the server never sends, and the
  rail's Live now list fails on it, so the page goes blank.
- Live with logs but no running session: a "No live session" panel that links to Continue and Home; the Just went cold group follows when it has a card. The demo's ticking sessions go cold between requests, so the audit's picture shows the group only while one is.
- Continue with logs but no session that made a request of its own: "No session has made a request yet", and a link to All sessions.
- Continue with no session under the chips that are on (it says so), the undo line after Archive and a failed save ("Could not save" beside the button pressed) are reached by pressing a button, which the audit cannot do.
- Sessions with a log folder that holds no session.
- Session detail when there are no logs at all.
- Settings with no logs: the usual panels under a "No logs were found" panel.
- What-if charts with nothing to draw: each chart is replaced by one sentence. The Guide's Advanced section is closed, so its states show only when it is opened.
- What-if with nothing to change, the comparison folded away: the demo has a winner.
- The Accessible display mode, which prints every figure in full and enlarges the controls.

## Audit exceptions

| Selector | Check | Reason |
| --- | --- | --- |
| `details:not([open]) > :not(summary), details:not([open]) > :not(summary) *` | overlap | a folded section's content is not drawn, but the audit still measures its boxes; with every section open there is no overlap |
| `details:not([open]) > :not(summary), details:not([open]) > :not(summary) *` | target-size | as above: not drawn, so nothing to press |
| `/#/` | not-reached | the error text shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/setup` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/live` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/continue` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/sessions` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/sessions/3f1c9a7e-5b2d-4c8e-9a11-0d7e6b4a2c01` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/replay` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/settings` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `/#/guide` | not-reached | the error screen shows only after about 7 seconds of retries, later than the audit's picture |
| `.code-folder bdi` | overlap | a folder that does not fit is cut with an ellipsis from its left end, on purpose |
| `.command-row pre` | overlap | the resume command scrolls sideways inside its block; what is scrolled out lies under the button but is not drawn |
| `.sr-only` | clipping | text for screen readers, clipped to one pixel on purpose |
| `p span.tip, li span.tip` | target-size | a figure inside a sentence, as tall as its line (the inline exception of WCAG 2.5.8) |
| `p span.tip, li span.tip` | overlap | a figure that wraps with its sentence has one box round both of its lines, which meets its neighbours' |
