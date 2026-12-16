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
