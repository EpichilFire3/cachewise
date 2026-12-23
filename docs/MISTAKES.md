# Mistakes

Recurring classes of bug in this repo, one entry per class. Each bug's own root cause is in its
fix commit (`git log --grep '^Root cause:'`). Maintained by `diagnose`. Correct an entry's
`Instead` line by hand when it is wrong; leave `Seen` alone.

Status: `candidate` (seen once), `recurring` (seen twice or more, mechanism pending), `encoded`
(a type, lint rule, helper, check or test now fails on it).

## windows-loopback-refused-connect-slow: a stopped local server costs the whole timeout on Windows

Pattern:  a Windows-side client of the local server limits only the whole request, assuming a stopped server fails at once; on Windows a refused connect to 127.0.0.1 takes about 2 s (the SYN is resent after the reset), so every call waits out the full limit
Where:    src/core/live.ts (hookCommand, powerShellHookCommand); any later snippet or script that calls the local server from Windows
Origin:   environment
Instead:  give the connect its own limit well under a second (a TcpClient ConnectAsync(...).Wait(250) probe in PowerShell, curl --connect-timeout 0.25), and time the stopped-server case on native Windows, since a Linux test cannot see it
Seen:     #44 2026-12-16
Status:   candidate

## abort-error-before-exit: a stopped child process is treated as gone when the stop is only sent

Pattern:  a process started by spawn with `signal` settles on its 'error' event, which Node emits in the same tick as the kill, so the caller answers while the child still runs
Where:    src/server/planUsage.ts (run); src/server/powershell.ts; any later spawn or execFile with `signal`
Origin:   implementation
Instead:  when what follows needs the process to be gone, settle a stopped run on the child's 'exit', bounded: SIGTERM can be ignored and a kill can fail, so after a short grace send SIGKILL, wait once more, then go on regardless (planUsage.ts run, STOP_GRACE_MS); a spawn that failed to start has no pid and errors at once. In a test, check the pid in the same turn as the answer, since any awaited step gives Node time to reap it
Seen:     #55 2026-12-17
Status:   candidate

## close-before-async-work-stops: a close or stop returns while the work it owns still runs

Pattern:  a close or stop function clears its timers and listeners and returns at once, but work it already queued (a promise chain, a write in flight) keeps running afterwards and writes into state the caller is about to remove
Where:    src/server/live.ts (startLive close, the exclusive reload chain); src/server/start.ts (Running.close); src/server/demo.ts (stopTicker); src/test/demoRig.ts (closeDemos); src/test/liveFixtures.ts (stopRig, closeRigs); any later close, stop or dispose that owns async work
Origin:   implementation
Instead:  a close that owns async work returns a promise that settles once that work has stopped (wait for the queue to drain, and make queued items return at once once closed), and every caller, test rigs included, awaits it before removing what the work writes to
Seen:     #69 2026-12-23
Status:   candidate

## wall-clock-bound-on-subprocess-test: a test bounds a child command's run time by a figure taken from one run

Pattern:  a test asserts a command it starts (sh, curl, node) finishes within a bound measured from a single run, either an absolute number of milliseconds or one run of a baseline, so one stalled process start on a busy runner fails it while the command behaves correctly
Where:    src/test/hookRoute.test.ts; src/test/statusLineSnippet.test.ts; src/test/liveFixtures.ts (the helper); any later test that times a spawned command
Origin:   implementation
Instead:  time spawned commands only through measureFastest in src/test/liveFixtures.ts (fastest of three runs for the bound, every run checked for its outcome), against a baseline of the same command in the same test, and keep a test timeout to catch a missing limit
Seen:     #69 2026-12-23; #88 2026-12-23
Status:   encoded: measureFastest in src/test/liveFixtures.ts, with every timing test in hookRoute and statusLineSnippet moved onto it

## api-prices-once-per-panel: a reworded panel loses the one "at API prices" its dollar figures need

Pattern:  a later epic rewrites a panel's heading or opening sentence that carried "at API prices" (the costs epic's once-per-panel rule, e2-tokens-first Behaviour 7) and puts nothing in its place, so the panel shows a dollar figure before anything says the prices are API prices; the rule lives in another epic's frozen spec and a test that only checks the phrase appears somewhere on the screen does not see it
Where:    src/ui/screens/Replay.tsx; src/ui/screens/ReplaySentences.tsx; src/test/replayCosts.test.ts (chart panels); any panel, card or notification whose heading or first sentence changes
Origin:   spec gap
Instead:  when a heading or sentence that says "at API prices" is reworded, move the phrase into the heading or the sentence above the chart in the same change, and keep a per-panel test that counts it once and finds it before or with the panel's first dollar figure (replayCosts.test.ts, chart panels)
Seen:     #84 2026-12-23
Status:   candidate

## working-list-in-phrasing-content: an Accessible working prints as a list inside a paragraph

Pattern:  a Tip placed in phrasing-only content (p, small, span, summary, h1-h3, figcaption text) with no Sentence, WithWorkings or TipRow above it prints its Accessible working as a <dl> right there, which HTML does not allow and React warns about
Where:    src/ui/components/Tip.tsx (the no-collector Accessible branch); every screen and card that puts a Tip in a paragraph or heading: src/ui/screens/, src/ui/components/
Origin:   spec gap
Instead:  wrap the element in Sentence (a paragraph) or WithWorkings (a heading, a summary's whole details, figcaption content); src/test/tipPlacement.test.ts names any miss
Seen:     #68 2026-12-23
Status:   encoded: src/test/tipPlacement.test.ts reads every .tsx under src/ui and fails on a Tip in phrasing-only content with no Sentence, WithWorkings or TipRow above it, drawn or not; src/test/workingsOutsideParagraphs.test.ts checks the rendered demo. Not seen by the source check: a Tip returned from a local function (ReplaySentences ZonesSentence's edge), and a WorkingList, Sentence or WithWorkings in phrasing content under an outer collector, which prints its own list where it stands
