# Architecture

## What this repo is

cachewise is a local tool that makes the memory of LLM sessions visible: it
reads the Claude Code transcripts on disk, prices every request from a dated
price file, and shows sessions, their requests, cache timelines and away gaps
in a browser dashboard. It is one TypeScript package: a Node server (Hono,
bound to 127.0.0.1) that serves the JSON API and the built UI on one port, and
a React and Vite UI. The history dashboard, the replay, the live warmth view and
the notify hook are built. The design is in `docs/PROJECT_IDEA.md`.

## Codemap

- `src/core/`: pure functions with no I/O, shared by the server and the UI.
  `transcript.ts` parses one transcript's text into numbers (requests,
  prompts, background tasks, parse counts) and, from the request records a
  newer Claude Code writes, keeps only labels: each request's start time, which
  parts of its prefix changed and any recorded miss reason, its message id, request id and Claude Code
  version; and for each compaction
  only the numbers Claude Code records with it and its trigger label; `requestRecords.ts`
  reads and compares those records for it. `rewrites.ts` is the
  one pure function that says whether a request rewrote what the request before
  it had cached and why (its rewrite cause), shared by the session view and the
  totals, which it also sums per cause for the Sessions screen, and it picks the
  rewrites that send a rewrite alert. `turnStrip.ts` and `sessionLead.ts` are the session page's opening: the marks of its own conversation in log order, their rows and labels (every position a share of the row's width), and the figures of its re-reads. The marks are also the rows of the page's Requests table (`components/RequestsTable.tsx`). `compactionCalls.ts`
  estimates the cost of each compaction's own call (warm or cold, from the numbers Claude Code
  records with the compaction) and sums those, never into a measured cost. `pricing.ts`
  prices a request from a price-file entry as a point figure or a 0.8x to 1.25x band. `sessions.ts`
  builds a session's view (title, timelines, away gaps, wakeups, costs, token
  totals) from parsed files. `replay.ts` re-prices every timeline under each policy (actual, all
  5-minute, all 1-hour, fixed pings, smart keep-warm) and under the two Claude Code settings that move part
  of the history to the 1-hour window (shown as text, never read or written), and `replayCharts.ts`
  finds the request at the median prefix and prices its read and write; `breaks.ts` lists every break (an away gap that has ended, busy ones included) by its length and whether it was a cold return, read from the rewrite of the session's next request; `breaks.ts` also counts the breaks into the bars of the What-if histogram; `leftBehind.ts` counts the caches of ended sessions and of the parts a compaction ended, for What-if; `verdict.ts` lists the settings a person can turn on, picks the one that beats what was paid by more than a 2% tie, and says what pings would have saved, so the screen only words them; `howItWorks.ts` holds the typical
  conversation Home and the Guide draw from (the median request, its timeline, the cost read or written again and the cold-to-warm price multiple); `week.ts` is the pure function behind Home's "Your last 7 days": from the away gaps that a human prompt ended in the 7 days before a given time (each a return) and the rewrite already worked out for the session's first own request after it, it counts the returns and the cold ones (cause expiry), their tokens, priced tokens and extra cost, and names the costliest; `keepWarm.ts` holds their shared
  ping arithmetic. `planUsage.ts` reads the session and week lines of Claude Code's `/usage` output and drops the rest. `live.ts` builds a live session's card (state, whether Claude's turn ended with the away gap still open, countdown,
  wake costs), the order the screen draws cards in, the cards of the sessions that are not live and went cold 30 minutes ago or less (their own list in the live state, so the rail, the exposure sum, the reports and the notify timers read the live list alone), the rule that sorts the cards above the group "Just went cold" and into it by the tab's clock, the fuse's share of a pending notify, the exposure summed over the cards that are not cold, and the hook
  snippet. `liveSentence.ts` words a card from the card and a clock: its one sentence in pieces around its cost (working, waiting and warm, or cold). `hook.ts` holds the notify hook's due-time rule (shared by the server's
  timers and the hook replay) and the hook replay over every away gap of the history. `focus.ts` reads a
  session's folder and whether VS Code started it from its transcript and builds the
  session-focus helper's address. `projects.ts` derives every project's name and full path from the
  working folders its sessions record, resolving projects that share a last folder. `continue.ts` builds the Continue screen's card of a session from its last request (its context size, window and wake costs) and holds the sort (pinned first), the idle rule (48 hours since the session's own last request, not pinned), the filter chip each session is counted under, the client a person reopens with before choosing one, the age wording, the resume command and the VS Code address, all pure functions of a session and a time. `marks.ts` holds what a person sets on a session (a name, a pin, a drop), the name's cleaning and the one function that applies a change to it. `concept.ts` holds the concept's nine scenes as data (their steps, captions, Today lines and stages) and the one pure function that gives the whole stage from a scene and the time into it. `wording.ts` holds the plain names of the five rewrite causes and the line saying what to do about each (the glossary's term stays in stored and copied data), the one format of every figure (rounded and exact token counts, dollar estimates and ranges, lengths, countdowns and clock times), the tooltip's text, the cost statement (the tokens a cost prices, then the estimate in dollars, which the screens and the notification text and rewrite alert on both channels use; the difference from what was paid, in a short and a full form, which What-if's comparison table and ranked bars share), the session name, notify text and rewrite alert text the screens and the server's Windows
  notification share.
- `src/server/`: everything that touches the disk or the network. `history.ts`
  lists the log folder, reads or reuses each file, and assembles the history.
  `parseCache.ts` is the per-file parse cache in the home folder.
  `prices.json` is the shipped price file. `app.ts` is the Hono app with the
  read-only API (`/api/week` answers Home's week summary from the current history and the present time; `GET /api/continue` serves the Continue cards, one per session with a request of its own, each with its marks; `PUT /api/marks` is the one route that changes marks). `start.ts` serves the API and the built UI; `main.ts` is the
  start command and `dev.ts` the development command with reload.
  `config.ts` reads the port, log folder and home folder, and the command line (`--port`, `--demo`).
  `demo.ts` serves `--demo`: it copies the shipped sample (`demoLogs.json`, a map of log-folder paths to text,
  rebuilt by `buildDemoLogs.ts` from the test suite's log builders, which the ticker also uses; it holds a working
  week of eight sessions with 66 away gaps, three live at 150,000 to 200,000 tokens, three idle for two days or more,
  and one rewrite of every cause, so Replay's smart keep-warm has a history to read) into new temp
  folders, moves every timestamp by one offset, and runs the ticker that appends a request to one of two demo sessions every 4 minutes. `live.ts` re-reads
  changed transcripts (file watcher plus a 5-second scan), keeps the notify
  timers, sends a rewrite alert for each new request that rewrites enough of the cache
  and pushes state to open tabs by server-sent events; its `close` settles only once the reload
  already queued or running has finished, and the server stop and the test rigs await it before
  the home folder is removed; `liveRoutes.ts`
  is its API and the hook and status line endpoints; `receipts.ts` holds the hook and status line
  receipts and the status line reports in memory; `liveSettings.ts` and `hookLog.ts` are the
  settings file and the hook log in the home folder. `windowsNotify.ts` sends and
  removes the Windows notifications and reports what has been registered for them,
  through the PowerShell step `powershell.ts` wires in (the first of the two places a process
  is started); `planUsage.ts` is the second: on a press of Check plan usage it runs Claude Code's
  `claude` from the PATH as `claude -p --no-session-persistence /usage` in the system temporary
  folder, one run at a time with a 20-second limit (a run stopped there has ended, SIGKILL after a
  500 ms grace, before the limit's answer is given), and keeps only the session and week lines
  (`core/planUsage.ts` parses them); the answer goes back to that page and is held nowhere;
  `clickTarget.ts` chooses where a click on one goes; `delivery.ts` sends a
  fired notify or a rewrite alert to the chosen channel, then the other, and removes the Windows
  notification when the away gap closes. `marks.ts` keeps the marks in `marks.json` in the home folder: read at start, a file or an entry it cannot use is left out and the file kept
  as `marks.json.bad` (or `.bad.2` and so on) before the first write, changes are applied one after another and the whole file is written to a temporary name and renamed into place; in the demo the marks are held in memory and no file is written. `homeFolder.ts` holds the
  home folder's modes (folder 0700, files 0600) and narrows what an earlier
  version left wider at start.
- `src/ui/`: the React app. `screens/` holds Home (the first screen, at `#/` and the empty fragment, and at `#/guide/how` with focus on its Warm or cold panel: the why, the cache's definition and drawing (`components/CacheDiagram.tsx`), the stakes, warm against cold and the last 7 days), Setup ("Connect Claude Code", at `#/setup`: the one screen with the setup snippets, each in `components/CodeBlock.tsx`, which draws every snippet and command, with a chip that follows the live state over the event stream, from the first post of each route; Settings shows the same chips, `components/ConnectionChip.tsx`), Live (a card for each live session with its chips, one sentence saying what to do, a countdown and meter while warm, Reopen and a Cost breakdown fold (`components/CostBreakdown.tsx`), cards with something to do first, then the group Just went cold, a fuse with Cancel while a notify is pending, a panel that points at Continue and Home when no card is live, and a closing panel Across your sessions with the exposure sentence and Check plan usage), Continue (`ContinueScreen.tsx`: the tabs Pick up, a card for each session to pick up under the filter chips, with Reopen and an overflow menu to rename, pin or archive it, and All sessions, the Sessions screen), Session detail,
  Replay, Settings and the Guide (the three states, what you can do, the screens, the glossary and a closed Advanced section), and the concept walkthrough (`screens/Concept.tsx`, a player for nine scenes drawn by `components/SceneStage.tsx`, at `#/concept`, reached from the rail, the Guide's Screens list and What-if's links to its keep-warm scene (beside what pings would have saved) and its flush scene (Cache left behind), which asks the server for nothing); `api/` the query hooks; `components/` and `lib/` the shared
  pieces, among them the tooltip on a rounded figure (`Tip.tsx`, a span that opens on hover, focus and tap; `Figure.tsx` draws each way a figure is printed, with the exact count and range in the tooltip, and in full with no tooltip in Accessible; `CostsNote.tsx` is the one line a screen with a dollar figure says about them), the display mode kept in browser storage under one key
  (`lib/displayMode.ts`, switched by `DisplayModeSwitch.tsx`) and the copy button that
  turns a re-read into a Markdown table (`lib/rewriteTable.ts`), the
  turn strip (`TurnStrip.tsx`, SVG whose positions are percentages, so it needs no measuring and never scrolls sideways; a press on a mark goes to its row in the Requests table through `ChartTips`' `onPress`), the time axis of What-if's histogram (`lib/timeAxis.ts` holds its logarithmic scale from 1 minute to 8 hours and an end slot each side; `TimeAxis.tsx` draws the axis and `BreakBars.tsx` one bar per stretch of break lengths, with positions as percentages), and the one
  capped-list control that every long list ends with (`Capped.tsx`: the first items,
  then a quiet "Show all N" that opens the rest in place). The shared controls are `StateChip.tsx` (Working, Warm, Cold), `CodeBlock.tsx` with `Tabs.tsx` (the chosen operating system kept in browser storage by `lib/codeTab.ts`), `OverflowMenu.tsx` and `Reopen.tsx` (shaped by the client choice, kept in browser storage by `lib/client.ts`; each stored choice is one `lib/storedChoice.ts`); `Icon.tsx` draws the vendored set in `icons/`. The screen is
  chosen by the URL fragment, where it scrolls to is decided in one place (`lib/useScroll.ts`), and the shell has its own stylesheet. The theme
  stylesheet `styles.css` holds the one spacing scale and the one type scale, the panel, the three
  button kinds and the matching controls, and loads the Archivo variable font
  from `fonts/`, served by cachewise itself.
- `src/test/`: the black-box suite.
- `docs/PROJECT_IDEA.md`: the design written before the build: the idea, its principles, the planned utilities,
  the interface sketch, prior art and open questions.
- `docs/CONTEXT.md`: the glossary of the terms the build uses.
- `docs/DESIGN.md`: the interface's tokens, its screens with their states, and the findings the visual audit
  accepts. The audit reads its tables, so a token, screen or state that changes is changed there too.
- `docs/MISTAKES.md`: the recurring classes of bug in this repo and what prevents each.
- `docs/images/`: the README's screenshots, taken on `--demo` data, each in a
  light and a dark version.
- `LICENSE` (MIT) and `NOTICE`: the third-party components built into
  `dist/ui` or installed beside it, with their licence texts. The Archivo
  font's OFL text ships from `src/ui/fonts/OFL.txt`.

## Boundaries and entry points

- Entry points: the `cachewise` command (`src/server/main.ts`, built to
  `dist/server/main.js` as the package's `bin`; `--port`, `--demo`, `--help`, `--version`);
  `npm start` builds the UI and runs the same file from source, serving everything
  on one port (4178 by default); `npm run dev` runs the same server with reload;
  `npm test` runs the suite. The installed package holds `dist/` (the built
  interface and the server bundle, which carries the shipped price file),
  `NOTICE` and the font's `OFL.txt`, besides what npm always adds.
- Parsing, pricing and view building in `src/core/` do no I/O; the server
  feeds them text and a price file.
- The server only reads the log folder and writes only in the cachewise home
  folder (parse cache, settings, hook log, marks), private to the user: folder 0700,
  files 0600, with two exceptions. On native Windows the modes are not enforced: the
  folder is private through the user profile's own permissions, cachewise sets no
  permissions by any other means and still starts. The other: the first Windows notification registers a
  registry entry and an icon file for the current Windows user, and a send writes
  again whichever is missing (Settings names both and the command that removes them). It binds to 127.0.0.1 and refuses
  with 403 every request whose Host is not 127.0.0.1, localhost or [::1] on its
  own port, and every state-changing request carrying another origin (DNS
  rebinding); `refuse` in `start.ts` runs ahead of every route under the start
  command and ahead of `/api/` under the development command (Vite's own
  middleware is left alone). A Host or Origin with no port means port 80. It never
  writes under the Claude Code configuration folder; the hook snippet is shown,
  not installed, and its command sends the session id and nothing else of Claude
  Code's hook payload, to 127.0.0.1 and the configured port.
- The server starts a process in two places only: the PowerShell step for Windows
  notifications, and the plan usage run, which happens only on a press of Check plan usage
  (never at start or on a timer). The plan usage command line is fixed text; on Windows
  `claude.exe` is run directly and a `claude.cmd` shim through cmd.exe, with no other shell
  anywhere. Plan usage is never stored and is not in the live state.
- `--demo` writes only inside its own two new temp folders (the copied sample and a home folder), ignores
  `CACHEWISE_LOG_DIR` and `CACHEWISE_HOME`, holds the hook route, notify and rewrite alerts off, keeps the marks in memory with no marks file, answers Check plan
  usage with made-up figures and starts no process: `main.ts` gives the server no PowerShell step, so
  Windows notifications are unavailable and `/api/live/windows` answers without starting one or reading the user's registry or files.
- Some state is held in memory only and is lost when the server stops or, for a report, when the
  session's card leaves Live: the status line reports (held by `server/receipts.ts`, kept
  per known live session from the `/api/statusline` post, and carried on each live card), the hook
  receipt and the status line receipt (the last post of each route that carried a usable session id,
  carried in the live state), and the time of each route's first such post, which Setup and Settings show as "Connected". None is written to the home folder, the hook log or the
  parse cache. Both routes refuse a body over 16 KB with 413.
- Only numbers and labels leave the parser, with three exceptions:
  a session's custom and generated titles, the working folders (`cwd`) its entries
  record (kept in the parse cache; they name the project, and the project's full path
  is served to the UI), and a subagent run's task description and agent type (read at
  the server edge from the metadata file beside its transcript, never stored in the
  parse cache). No other transcript text reaches the parse cache, the API or the UI.

## Invariants

- Nothing is committed on `main` directly. Work lands on a ticket branch,
  merges into `development`, and is promoted to `main`.
- Agent working directories (`.epf3/`, `.worktrees/`, `.trail/`,
  `graft/`, `.claude/` bar its shared settings and rules) and scratch
  folders are never committed.
- No new markdown at the repo root beyond the commit gate's allowlist;
  other documents go under `docs/`.

## Vocabulary

The terms the build uses (session, subagent run, segment, cache timeline,
request, request gap, away gap, human prompt, wakeup, background task, busy
away gap, policy, replay, price file, first write, rewrite, rewrite cause) are
defined in `docs/CONTEXT.md`. The design's own terms (the Ledger, the Warmth
Clock, the Save Catalogue, Memory Hooks and the rest) are defined in
`docs/PROJECT_IDEA.md`, section 3.

## Setup and CI

- Commit gate: `.pre-commit-config.yaml`, run by prek. Install the hooks
  once per clone with `prek install`; check the whole tree with
  `prek run --all-files`.
- Install with `npm ci`; check types with `npm run typecheck`; build with
  `npm run build`; run the suite with `npm test` (vitest).
- `vite.config.ts` gives every test and hook a 30-second default budget; a test that
  needs longer sets its own. Timing tests of a spawned command go through
  `measureFastest` in `src/test/liveFixtures.ts`.
- CI: `.github/workflows/tests.yml` (Tests) runs on every push to `main` and
  `development`, on pull requests and by hand: on Node 24 on Ubuntu,
  `npm ci --ignore-scripts`, the typecheck, the build, then the suite.
