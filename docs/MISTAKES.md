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

## wall-clock-bound-on-subprocess-test: a test bounds a child command's run time by an absolute figure

Pattern:  a test asserts a command it starts (sh, curl, node) finishes under a fixed number of milliseconds, so the start-up of each process on a busy runner is counted against a limit that was meant for one step inside the command
Where:    src/test/hookRoute.test.ts; src/test/statusLineSnippet.test.ts (ticket #88); any later test that times a spawned command
Origin:   implementation
Instead:  measure against the same command run in the same test against a case with no wait (a refused port), and bound the difference; keep a test timeout to catch a missing limit
Seen:     #69 2026-12-23
Status:   candidate
