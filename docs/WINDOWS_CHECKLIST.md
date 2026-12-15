# Windows checklist

The suite runs on POSIX only. This list is how cachewise is checked on native Windows, by hand, in Windows PowerShell (not WSL, not Git Bash). Run each command as written and tick the line when it prints what is said. Replace `<clone>` with the folder of your local clone, for example `C:\Users\sahil\src\cachewise`.

## Install from a local clone

- [ ] `node --version` prints `v24` or later.
- [ ] `git --version` prints a version.
- [ ] `cd <clone>`
- [ ] `npm ci` finishes with no error and creates `dist\ui\index.html` and `dist\server\main.js` (`Test-Path dist\ui\index.html, dist\server\main.js` prints `True` twice).
- [ ] `npm i -g .` finishes with no error.
- [ ] `Get-Command cachewise` names a `cachewise.cmd` or `cachewise.ps1` in the npm folder.

## Run from another folder and drive

- [ ] `cd $env:TEMP` (or `D:\`, when the machine has a second drive).
- [ ] `cachewise --version` prints `0.1.0` and `$LASTEXITCODE` prints `0`.
- [ ] `cachewise --help` lists `--port`, `--help`, `--version` and `CACHEWISE_PORT`, `CACHEWISE_LOG_DIR`, `CACHEWISE_HOME`.
- [ ] `cachewise --port abc` prints an error naming `abc`, then the help text, and `$LASTEXITCODE` prints `1`.
- [ ] `cachewise` prints `cachewise on http://127.0.0.1:4178`, then the log folder (`C:\Users\<you>\.claude\projects`) and the home folder (`C:\Users\<you>\.cachewise`). It does not open a browser. Leave it running.
- [ ] In a second PowerShell window, `cachewise` prints an error naming port 4178, `--port` and `CACHEWISE_PORT`, and `$LASTEXITCODE` prints `1`.
- [ ] In that second window, `cachewise --port 4179` starts a second server. Stop it with Ctrl+C.

## The dashboard

- [ ] Open `http://127.0.0.1:4178`. The interface loads, with no blank page.
- [ ] Sessions lists your Claude Code sessions, with costs.
- [ ] Settings, Price file, lists the shipped prices.
- [ ] Settings, Home folder, says the folder is private through your user profile's own permissions, not through file modes.
- [ ] `icacls $env:USERPROFILE\.cachewise` lists only your user, SYSTEM and Administrators with access.

## The hook snippets

- [ ] Settings shows two snippets, labelled "macOS, Linux, WSL, Git Bash" and "Windows PowerShell".
- [ ] Paste the "Windows PowerShell" snippet's `hooks` entries into `%USERPROFILE%\.claude\settings.json` (merge with any `hooks` already there), turn on "Claude Code hook route" in Settings, and restart Claude Code.
- [ ] Run a short turn in Claude Code. The Live card for that session updates when the turn ends.
- [ ] `Get-Content $env:USERPROFILE\.cachewise\hook-log.jsonl -Tail 3` holds the session id and none of your prompt text.
- [ ] Stop cachewise, run another turn: Claude Code shows no hook error and no delay of more than a second.
- [ ] To check the hook command by hand, with cachewise stopped: paste the snippet's `command` text into `powershell -NoProfile -Command "<command>"` after `'{"session_id":"abc-1"}' |`; it prints nothing and `$LASTEXITCODE` prints `0`.

## Windows notification and click

- [ ] Settings, "Notify channel", lists Browser and Windows.
- [ ] Choose Windows, switch on the notify hook, and set 1 minute before cold. After a turn in Claude Code, a Windows notification appears with the session name and the wake cost.
- [ ] Click it. With the session-focus helper installed in `%USERPROFILE%\.vscode\extensions` and the session started from VS Code, VS Code focuses that session. With the helper in neither that folder nor `%USERPROFILE%\.vscode-server\extensions`, your browser opens the session's page in cachewise.
- [ ] Remove what the notification wrote: run the command Settings shows under the Windows channel, then reload Settings; it says nothing has been written.
