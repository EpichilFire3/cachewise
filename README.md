# cachewise

A local tool that makes the memory of your LLM sessions visible: what it is worth, how long it lasts, and what it costs in money and waiting to rebuild. It reads your Claude Code transcripts, prices every request from a dated price file, and shows the result in a browser dashboard.

Built:

- the history dashboard: sessions, their requests, cache timelines and away gaps;
- the replay: every session re-priced under each keep-warm policy;
- the live view: one card per live session with its cache countdown and a recommendation;
- the notify hook: a hook snippet and a notification when a session's cache is about to expire.

## Install

Needs Node 24 or later and git. It runs on macOS, Linux, WSL and native Windows.

```
npx github:EpichilFire3/cachewise
```

That runs cachewise from the git repository without installing it. A global install from git, `npm i -g github:EpichilFire3/cachewise`, is unverified on npm 11 until the repository is public: it has not been tried, and the one trial made, a global install from a local git URL (`npm i -g git+file://<clone>`), failed on npm 11.19.1. The route that works today is to install from a clone:

```
git clone git@github.com:EpichilFire3/cachewise.git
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

It reads the Claude Code log folder and keeps its own files in its own home folder; the Windows notification channel also writes a registry entry and an icon file (see "What it touches" below). It does not open a browser: open the printed URL. The environment variables are `CACHEWISE_PORT` (the port, which `--port` overrides), `CACHEWISE_LOG_DIR` and `CACHEWISE_HOME`.

### Try it on demo data

`cachewise --demo` serves a made-up sample log folder that ships with cachewise (made-up projects, titles and prompts), and combines with `--port`. At startup it copies the sample into a new folder in your system's temp folder, moves every timestamp by one offset so the newest entry falls 3 minutes before startup, and reads the copy with a second new temp folder as its home folder. It ignores `CACHEWISE_LOG_DIR` and `CACHEWISE_HOME`, so it never reads your own logs. A ticker adds a made-up request to one of two demo sessions at startup and every 4 minutes, so Live always has a warm card. The rail says "Demo data"; the hook route and notifications are off, Check plan usage shows made-up figures, and nothing starts a process or leaves 127.0.0.1, so it spends no tokens. To rebuild the sample when Claude Code's log format changes, run `npx tsx src/server/buildDemoLogs.ts`: it uses the test suite's log builders.

### Paste the hook snippet

Settings shows two hook snippets: "macOS, Linux, WSL, Git Bash" and "Windows PowerShell". Copy the one for where Claude Code runs and paste its `hooks` entries into Claude Code's settings file (`~/.claude/settings.json`, or `%USERPROFILE%\.claude\settings.json` on Windows), merging them with any `hooks` you already have. cachewise never writes that file. Each snippet sends the session id and nothing else of the hook payload to 127.0.0.1 and your port. The Windows PowerShell snippet's hook entry sets its shell to PowerShell, so it needs no Git Bash. Settings offers the Windows notification channel only where `powershell.exe` can be found: on native Windows, and under WSL.

#### Paste the status line snippet

Settings also shows a status line snippet: a `statusLine` entry for the same settings file. Paste it in to see Claude Code's own reading of the cache beside cachewise's on each live card ("Claude Code says ...", with a mark when the two differ). The command is one `node -e` line, the same for sh, Git Bash, PowerShell and cmd. It prints a short line in the status line (for example "cache warm, 4 min left") and sends the session id and Claude Code's `prompt_cache` to 127.0.0.1 and your port, and nothing else of the status line input. There is no switch in Settings: pasting the snippet is what turns it on, and a stopped cachewise costs the status line no noticeable time. The report is kept in memory only. It needs Claude Code 2.1.251 or later (miss causes 2.1.260 or later), reports the main conversation only, and was checked in the terminal CLI; the VS Code extension's panel has not been checked. Claude Code takes one status line per settings file, so pasting this replaces one you already have. Settings shows the last hook and the last status line report cachewise received, so you can tell the routes work apart from the log watcher.

The steps to check an install on native Windows are in `docs/WINDOWS_CHECKLIST.md`.

## Run it from a clone

```
npm ci            # install
npm start         # build the interface and serve everything on one port
npm run dev       # the same server, with reload on change
npm test          # run the suite
```

The tool serves on 127.0.0.1, port 4178 by default (`CACHEWISE_PORT` or `--port` changes the port). Open `http://127.0.0.1:4178`.

## What it touches

With `--demo` it reads and writes only inside its own two new temp folders. Otherwise it only reads the Claude Code log folder (`~/.claude/projects` by default) and keeps its own files in its own home folder (`~/.cachewise` by default): the parse cache, the settings file and the hook log. The Windows notification channel also writes a registry entry under HKCU and an icon file in your local app data folder (Settings shows both and the command that removes them). It never writes under the Claude Code configuration folder. The home folder is private to you: folder mode 0700 and files 0600, except on native Windows, where file modes are not enforced and the folder is private through your user profile's own permissions.

## Design

Start with `docs/PROJECT_IDEA.md`, and `docs/ARCHITECTURE.md` for the layout of the code. Note that the name also matches a 2026 research paper called CacheWise, which is a different thing (see section 10 of `docs/PROJECT_IDEA.md`).
