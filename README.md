# cachewise

[![Tests](https://github.com/EpichilFire3/cachewise/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/EpichilFire3/cachewise/actions/workflows/tests.yml)

A local dashboard for Claude Code's prompt cache. It reads your Claude Code transcripts, prices every request from a dated price file, and shows what each session's cache is worth, when it expires and what a cold resume would cost.

cachewise is an independent project, not affiliated with or endorsed by Anthropic.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/site/live-dark.png">
  <img src="docs/images/site/live-light.png" alt="The Live screen on demo data: two warm sessions, each with a countdown, a bar of the time left, a sentence such as Warm until 13:45, a late reply re-reads 157K tokens, and the command that reopens it; a third session says Claude is working, nothing to do.">
</picture>

*The Live screen, on the demo data that ships with cachewise.*

Why the project exists, on one page: [epichilfire3.github.io/cachewise](https://epichilfire3.github.io/cachewise/).

```mermaid
flowchart LR
    subgraph yours["Your computer"]
        you[You] --> code[Claude Code]
    end
    code -- "API, warm: only what is new is read" --> model
    code == "API, cold: the whole conversation is read again" ==> model
    subgraph theirs["Anthropic's servers"]
        model[Model] --- cache["Cache (5 minutes or 1 hour)"]
    end
```

## Why

Claude Code keeps what it has already read in a prompt cache, so each new request only pays a small fraction of the normal input price for the conversation so far. The cache does not last. It expires 5 minutes or 1 hour after the last request that read or wrote it, and Claude Code picks the window for each request. Leave a session idle past that and the next prompt has to write the whole conversation into the cache again, at a price above the normal input price, and you wait while it does.

None of that shows where you work. You find out from a bill or a slow reply. cachewise shows it:

- which of your sessions are warm right now, and how long each has left;
- what your next prompt costs if you send it now, and what it costs if the cache has gone cold;
- what you have spent so far, and how much of it went on writing a conversation into the cache again after it expired, was compacted or was changed;
- what a different policy would have cost on your own history, such as always using the 1-hour window or sending a keep-warm ping.

If you paste in the status line snippet, each live card also shows Claude Code's own reading of the cache, in its Cost breakdown, when it differs from cachewise's.

## Try it on demo data

You do not need any Claude Code logs of your own:

```
npx github:EpichilFire3/cachewise --demo
```

Then open <http://127.0.0.1:4178>. Demo mode serves a made-up sample, never reads your own logs and never touches your Claude Code folder.

## What you get

The interface has six screens, and opens on Home.

- **Home**: what a cache is, with a drawing; what a late reply costs and what the cache has saved; the same conversation warm and cold side by side; and the last 7 days (late returns, tokens re-read, extra cost and the worst break). New here? "Connect Claude Code" (at `#/setup`) shows the status line and notification snippets, each with a Copy button and a chip that changes to Connected when its first report arrives; see [Paste the hook snippet](#paste-the-hook-snippet).
- **Live** (the live view): one card for each session running now, with its project and state, and one sentence: nothing to do while Claude works, the clock time the cache is warm until, or the time it went cold, with what a late reply or the next message re-reads. A warm card adds a countdown and a meter. Warm and cold cards carry Reopen. A Cost breakdown fold holds a table of what replying now, replying late and switching model cost, and a table of the helper runs. A pending notification shows as a row reading "Warning at" and the time, with a thin fuse line burning down and a Cancel button. Cards with something to do come first. A session whose cache went cold stays on the screen for 30 minutes, under "Just went cold" (it survives a reload and a restart; the state fades once as it goes). With no live card the screen says "No live session" and links to Continue and Home. The last panel, Across your sessions, says what a tools or plugin change would re-read and holds Check plan usage, drawn as labelled bars.
- **Continue**: two tabs, Pick up and All sessions. Pick up has one card for each past session that made a request of its own, with what it costs to re-read, how long ago you left it and one way to reopen it, shaped by where you use Claude: the `claude --resume` command for the terminal, a link for VS Code, or the session's name for the Claude app. cachewise never runs the command. The cards are filtered by the chips Warm, Cold, Idle (48 hours or more since the last request, and not pinned) and Archived. A card can be renamed, pinned or archived, and an archived one restored. The names, pins and archived marks are kept in the marks file in cachewise's home folder (`marks.json`), never in Claude Code's folder; in the demo they are kept in memory only.
- **All sessions** (the history dashboard, the second tab of Continue): every past session with its state and cost, and for each one its re-reads, breaks and requests, 25 to a page. It shows the names you gave, and marks each archived session with Restore.
- **What-if** (the replay): every session priced again under each keep-warm policy, against what you actually paid: a sentence naming a cheaper setting with the setting to copy (or saying nothing needs changing), ranked bars of each setting's difference, how long your breaks are and what to do for each length, and the cache left behind by finished sessions and compactions.
- **Settings**: notifications, the state of the two connections, prices, Accessible mode, and diagnostics (the home folder and the parse report).
- **Guide**: the three states, what you can do, the screens, a short glossary and, under Advanced, why the start of a conversation matters.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/site/whatif-dark.png">
  <img src="docs/images/site/whatif-light.png" alt="The What-if screen on demo data: a sentence saying a 1-hour cache for the main chat would have saved about 2 dollars 56, the setting to copy, the settings ranked as bars against what you did, a chart of how long the breaks were, and the cache left behind.">
</picture>

*What-if, on demo data: the cheaper setting with the line to copy, the settings ranked against what you did, your breaks by length, and the cache left behind.*

The notify hook is the part that works while you are away. When a session's turn ends, a hook tells cachewise at once, and cachewise can send a notification a few minutes before that session's cache goes cold, with what waking it would cost. See [Paste the hook snippet](#paste-the-hook-snippet).

## Where this is going

The idea behind cachewise is that an agent could manage its own cache: save it while you are away, keep it warm until you are back and free what it no longer needs. The Reimagined agents screen plays nine scenes of that as a simulation: nothing in it is measured or running, and nothing is saved or restored. Open it from the rail or at `#/concept`, with Back and Next to step through the scenes still by still.

## What it reads and writes

It reads the Claude Code log folder (`~/.claude/projects` by default) and nothing else of yours. It writes only in its own home folder (`~/.cachewise` by default): a parse cache, its settings, a hook log and the marks file (the names, pins and archived marks you set on Continue). It never writes under Claude Code's configuration folder, so pasting a hook snippet into `settings.json` is always your step. It serves on 127.0.0.1 and does not open a browser.

cachewise itself makes no requests to the internet. The one thing it runs is Claude Code, and only when you press Check plan usage on Live: `claude -p --no-session-persistence /usage`, to show your plan's usage limits. [What it touches](#what-it-touches) lists the rest, including the Windows notification channel.

## Install

Needs Node 24 or later and git. It runs on macOS, Linux, WSL and native Windows.

```
npx github:EpichilFire3/cachewise
```

That runs cachewise from the git repository without installing it. A global install from git, `npm i -g github:EpichilFire3/cachewise`, is unverified on npm 11 until the repository is public: it has not been tried, and the one trial made, a global install from a local git URL (`npm i -g git+file://<clone>`), failed on npm 11.19.1. The route that works today is to install from a clone:

```
git clone https://github.com/EpichilFire3/cachewise.git
cd cachewise
npm ci
npm i -g .
```

The install builds the interface and the server, and leaves a `cachewise` command on your PATH. Run it from any directory (on Windows, from any drive):

```
cachewise            # serve on 127.0.0.1, port 4178; prints the URL, the log folder and the home folder
cachewise --port 5000
cachewise --demo     # serve made-up demo data, to see the app without Claude Code logs
cachewise --help     # the options and the environment variables
cachewise --version
```

On native Windows, PowerShell's default execution policy (`Restricted`) can block the `cachewise` command with "running scripts is disabled on this system". Run `cachewise.cmd` instead, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

cachewise reads the Claude Code log folder and writes its own files in its own home folder; the Windows notification channel also writes a registry entry and an icon file (see [What it touches](#what-it-touches)). It does not open a browser: open the printed URL. The environment variables are `CACHEWISE_PORT` (the port, which `--port` overrides), `CACHEWISE_LOG_DIR` and `CACHEWISE_HOME`.

### Demo data in detail

`cachewise --demo` serves a made-up sample log folder that ships with cachewise (made-up projects, titles and prompts), and combines with `--port`. At startup it copies the sample into a new folder in your system's temp folder, moves every timestamp by one offset so the newest entry falls 3 minutes before startup, and reads the copy with a second new temp folder as its home folder. It ignores `CACHEWISE_LOG_DIR` and `CACHEWISE_HOME`, so it never reads your own logs. The sample is a working week of eight sessions: three live ones at 150,000 to 200,000 tokens (one waiting for you, one about to go cold, one working on the 1-hour window), a lunch break and an overnight resume that each end in a cold rewrite, three sessions idle for two days or more, and one rewrite of every cause. Its 66 away gaps are enough for What-if's smart keep-warm to send pings and for the screen to draw its charts. A ticker adds a made-up request to one of two demo sessions at startup and every 4 minutes, so Live always has a warm card. The rail says "Demo data"; the hook route and notifications are off, Check plan usage shows made-up figures, and nothing starts a process or leaves 127.0.0.1, so it spends no tokens. To rebuild the sample when Claude Code's log format changes, run `npx tsx src/server/buildDemoLogs.ts`: it uses the test suite's log builders.

### Paste the hook snippet

"Connect Claude Code" (`#/setup`) shows the hook snippet with two tabs, "macOS / Linux" (also WSL and Git Bash) and "Windows" (PowerShell). Press Copy on the tab for where Claude Code runs and paste its `hooks` entries into Claude Code's settings file (`~/.claude/settings.json`, or `%USERPROFILE%\.claude\settings.json` on Windows), merging them with any `hooks` you already have. cachewise never writes that file. Each snippet sends the session id and nothing else of the hook payload to 127.0.0.1 and your port. The Windows PowerShell snippet's hook entry sets its shell to PowerShell, so it needs no Git Bash. Settings offers the Windows notification channel only where `powershell.exe` can be found: on native Windows, and under WSL.

#### Paste the status line snippet

The same screen shows the status line snippet: a `statusLine` entry for the same settings file. Paste it in to see Claude Code's own reading of the cache ("Claude Code says ...") in a live card's Cost breakdown when it differs from cachewise's. The command is one `node -e` line, the same for sh, Git Bash, PowerShell and cmd. It prints a short line in the status line (for example "cache warm, 4 min left") and sends the session id and Claude Code's `prompt_cache` to 127.0.0.1 and your port, and nothing else of the status line input. There is no switch in Settings: pasting the snippet is what turns it on, and a stopped cachewise costs the status line no noticeable time. The report is kept in memory only. It needs Claude Code 2.1.251 or later (miss causes 2.1.260 or later), reports the main conversation only, and was checked in the terminal CLI; the VS Code extension's panel has not been checked. Claude Code takes one status line per settings file, so pasting this replaces one you already have. Each step reads "Not connected" until its route gets a post, then "Connected" and the time of the first one, as do the Status line and Hook rows of Settings, so you can tell the routes work apart from the log watcher. The warning itself and "Instant updates" (the hook) are switches in Settings. In `--demo` the chips read "Sample data" and the snippets, which carry the demo's port, keep their Copy buttons.

The steps to check an install on native Windows are in [docs/WINDOWS_CHECKLIST.md](docs/WINDOWS_CHECKLIST.md).

## Run it from a clone

```
npm ci            # install
npm start         # build the interface and serve everything on one port
npm run dev       # the same server, with reload on change
npm test          # run the suite
```

The tool serves on 127.0.0.1, port 4178 by default (`CACHEWISE_PORT` or `--port` changes the port). Open `http://127.0.0.1:4178`.

## What it touches

With `--demo` it reads and writes only inside its own two new temp folders. Otherwise it only reads the Claude Code log folder (`~/.claude/projects` by default) and keeps its own files in its own home folder (`~/.cachewise` by default): the parse cache, the settings file, the hook log and the marks file. The Windows notification channel also writes a registry entry under HKCU and an icon file in your local app data folder (Settings' Diagnostics shows both and the command that removes them). It never writes under the Claude Code configuration folder. The home folder is private to you: folder mode 0700 and files 0600, except on native Windows, where file modes are not enforced and the folder is private through your user profile's own permissions.

## Design

Start with [docs/PROJECT_IDEA.md](docs/PROJECT_IDEA.md) for the idea and the reasoning, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the layout of the code. Note that the name also matches a 2026 research paper called CacheWise, which is a different thing (see section 10 of `docs/PROJECT_IDEA.md`).

## Licence

MIT, see [LICENSE](LICENSE). Third-party notices are in [NOTICE](NOTICE).
