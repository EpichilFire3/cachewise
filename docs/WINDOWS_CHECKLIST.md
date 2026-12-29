# Windows checklist

The suite runs on POSIX only. This list is how cachewise is checked on native Windows, by hand, in Windows PowerShell (not WSL, not Git Bash). Run each command as written and tick the line when it prints what is said. Replace `<clone>` with the folder of your local clone, for example `C:\src\cachewise`.

## Install from a local clone

- [ ] `node --version` prints `v24` or later.
- [ ] `git --version` prints a version.
- [ ] `cd <clone>`
- [ ] `npm ci` finishes with no error and creates `dist\ui\index.html` and `dist\server\main.js` (`Test-Path dist\ui\index.html, dist\server\main.js` prints `True` twice).
- [ ] `npm i -g .` finishes with no error. npm 11.21 may print `allowScripts` warnings here and during `npm ci` (for example, that cachewise's `prepare` script or esbuild's `postinstall` is not allowed). Cachewise needs its `prepare` build to have run, because that build makes the `dist` folder the `cachewise` command starts from. Check it: `Test-Path "$(npm root -g)\cachewise\dist\server\main.js"` prints `True`. That is the file `bin` in `package.json` names, and `prepare` is `vite build && npm run build:server`. A global install of a local folder links to the clone, so the file found there is the clone's own `dist`; an install from git has no such `dist` unless `prepare` ran.
- [ ] `Get-Command cachewise` names a `cachewise.cmd` or `cachewise.ps1` in the npm folder.

## Run from another folder and drive

- [ ] Check the script execution policy: `Get-ExecutionPolicy -List`. On a stock Windows machine every scope is `Undefined`, so the effective policy is `Restricted`. PowerShell then runs npm's `cachewise.ps1` in place of `cachewise.cmd` and refuses it with "running scripts is disabled on this system". Either type `cachewise.cmd` wherever this list says `cachewise`, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once. The `powershell -NoProfile -File` hook items below need the policy changed too: `cachewise.cmd` does not help them.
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
- [ ] Settings, Prices, lists the shipped prices.
- [ ] Settings, Diagnostics, open "Home folder and parse report": "Who can read it" says the folder is private through your user profile's own permissions, not through file modes.
- [ ] `icacls $env:USERPROFILE\.cachewise` lists only your user, SYSTEM and Administrators with access.

## The hook snippets

- [ ] Setup (`http://127.0.0.1:4178/#/setup`, or the "Set up" link in Settings, Connection) shows the hook snippet in step 2, with the tabs "macOS / Linux" and "Windows".
- [ ] Paste the "Windows" tab's `hooks` entries into `%USERPROFILE%\.claude\settings.json` (merge with any `hooks` already there), turn on "Instant updates" in Settings, and restart Claude Code.
- [ ] Run a short turn in Claude Code. The Live card for that session updates when the turn ends. This does not by itself prove the hook reached the server: the card also refreshes when the log watcher sees the log folder change, with no hook configured. The hook did reach it when Settings, Connection, reads "Connected <time>" in the Hook row (Setup's step 2 shows the same chip). That is the first post since cachewise started, and it says the same with "Instant updates" off. No screen shows what became of the post, so read the receipt: `(Invoke-RestMethod http://127.0.0.1:4178/api/live).receipts.hook` prints the last post, with the session's name in `sessionName` and `outcome` as `read early` (with "Instant updates" off, `ignored, route off`). Before any post the Hook row reads "Not connected" and the command prints nothing.
- [ ] With the execution policy still `Restricted` (undo `RemoteSigned` first, with `Set-ExecutionPolicy -Scope CurrentUser Undefined`), run a turn that uses the real `"shell": "powershell"` hook and watch for a hook error in Claude Code. Whether Claude Code's runner is blocked by `Restricted` is not known: report what you see, either way. Put `RemoteSigned` back afterwards if the hook was blocked.
- [ ] Stop cachewise, run another turn: Claude Code shows no hook error and no noticeable delay (the hook gives up within about half a second; the next item measures it).
- [ ] The items from here to the end of this section run `powershell -NoProfile -File`, so they need the execution policy step above (`RemoteSigned`, not `Restricted`). To check the hook command by hand, with cachewise stopped, first save the snippet's command as a script. In `%USERPROFILE%\.claude\settings.json` it is stored with JSON escapes, so read it back through the JSON parser: `(Get-Content $env:USERPROFILE\.claude\settings.json -Raw | ConvertFrom-Json).hooks.Stop.hooks | Where-Object shell -eq powershell | Select-Object -First 1 -ExpandProperty command | Set-Content $env:TEMP\cw-hook.ps1`. Then `Get-Content $env:TEMP\cw-hook.ps1` prints one line starting `try { $id =` with plain quotes and no backslash before them.
- [ ] Start a throwaway listener on the snippet's port (4178 by default), which prints what it receives and answers 204:

  ```powershell
  $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 4178); $l.Start(); $b = New-Object byte[] 8192; do { $c = $l.AcceptTcpClient(); $s = $c.GetStream(); $n = $s.Read($b, 0, 8192); if ($n -eq 0) { $c.Close() } } while ($n -eq 0); Start-Sleep -Milliseconds 500; if ($s.DataAvailable) { $n += $s.Read($b, $n, 8192 - $n) }; [Text.Encoding]::UTF8.GetString($b, 0, $n); $r = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 204 No Content`r`nConnection: close`r`n`r`n"); $s.Write($r, 0, $r.Length); $c.Close(); $l.Stop()
  ```

  It waits for one request. The hook first opens a connection that sends nothing, to check that the port answers, so the listener skips any connection that closes without sending and prints the first one that carries a request.
- [ ] In a second PowerShell window, send a payload that carries more than the id: `'{"session_id":"abc-1","prompt":"secret words"}' | powershell -NoProfile -File $env:TEMP\cw-hook.ps1`. It prints nothing and `$LASTEXITCODE` prints `0`.
- [ ] The listener window prints a `POST /api/hook` request whose body is exactly `{"session_id":"abc-1"}`: the id is there and `secret words` is not anywhere in the request. A form that posted the whole payload fails here.
- [ ] With the listener stopped (it ends after one request), run the same `'{"session_id":"abc-1"}' | powershell -NoProfile -File $env:TEMP\cw-hook.ps1` again: it prints nothing and `$LASTEXITCODE` prints `0`. Then time it against a bare PowerShell start: `(Measure-Command { '{"session_id":"abc-1"}' | powershell -NoProfile -File $env:TEMP\cw-hook.ps1 }).TotalSeconds` and `(Measure-Command { powershell -NoProfile -Command 'exit 0' }).TotalSeconds`. Run each three times: the hook is no more than half a second slower than the bare start (it waited out a full second or more before #44).

## The status line snippet

- [ ] Paste the status line snippet from Setup, step 1, into `%USERPROFILE%\.claude\settings.json` (it replaces a `statusLine` already there) and restart a terminal CLI Claude Code. Run a turn: the status line shows a line such as "cache warm, 4 min left", the Live card's "Cost breakdown" shows a "Claude Code says (at <time>): ..." row only when Claude Code's reading differs from cachewise's, and ends with a "Claude Code counts ..." line when the report names a miss count, and the Status line row of Settings, Connection, reads "Connected <time>". `(Invoke-RestMethod http://127.0.0.1:4178/api/live).receipts.statusLine` shows the session's name in `sessionName` and `outcome` as `kept`.
- [ ] Stop cachewise and run another turn: the status line still shows its cache line and there is no visible delay.
- [ ] Save the snippet's command so it can be run by hand: `(Get-Content $env:USERPROFILE\.claude\settings.json -Raw | ConvertFrom-Json).statusLine.command | Set-Content $env:TEMP\cw-status.txt`. It is one line starting `node -e "let d=''`.
- [ ] Start the throwaway listener of the hook items above on the snippet's port. Under PowerShell run the snippet's program with a sample input on node's stdin (`Invoke-Expression` does not pass piped input on to the `node` it starts, so take the program out of the saved command and give it to `node -e`): `$p = (Get-Content $env:TEMP\cw-status.txt -Raw).Trim() -replace '^node -e "(.*)"$', '$1'`, then `$in = '{"session_id":"abc-1","cwd":"C:/secret","transcript_path":"C:/secret/t.jsonl","prompt_cache":{"warm":true,"ttl":"5m","expires_at":4102444800}}'`, then `$in | node -e $p` and `$LASTEXITCODE`. It prints a "cache warm, <n> min left" line and `$LASTEXITCODE` prints `0`; the listener prints a `POST /api/statusline` request whose body holds `session_id` and `prompt_cache` and neither `C:/secret` path.
- [ ] Run the same command with the same input under cmd (`cmd /c` with the saved text pasted after `echo ... |`, or from a `.cmd` file) and under Git Bash (`echo '<input>' | sh -c "$(cat /tmp/cw-status.txt)"` with the command saved there): the same line prints and the listener receives only `session_id` and `prompt_cache`.
- [ ] With nothing listening, run each of the three again and time it against `node -e 0` (in PowerShell, `(Measure-Command { $in | node -e $p }).TotalSeconds` and `(Measure-Command { node -e 0 }).TotalSeconds`): each is within 300 ms of the bare `node -e 0`, prints its line and exits 0 (the connect gives up after 250 ms, where a refused loopback connect would otherwise take about 2 s).

## Plan usage

- [ ] With Claude Code installed natively (`Get-Command claude` names a `claude.exe`) and cachewise running, open Live and press Check plan usage. The button reads "Checking plan usage..." and is disabled for a few seconds, then Live shows "Plan usage as of" a time, a "Session <n>%, resets <date and time>" bar and an "All models <n>%, resets <date and time>" bar for the week, no bar for one model's week limit, and no line naming a skill or a subagent.
- [ ] Where Claude Code is also installed through npm (`Get-Command claude -All` lists a `claude.cmd`), take the native `claude.exe` off the PATH for this item, restart cachewise and press Check plan usage again: the same bars show. This is the `claude.cmd` run through cmd.exe.
- [ ] With a stand-in `claude.cmd` that waits longer than 20 seconds. In a PowerShell window, `New-Item -ItemType Directory $env:TEMP\cw-slow -Force`, then `Set-Content $env:TEMP\cw-slow\claude.cmd -Encoding ascii -Value '@echo off','ping -n 61 127.0.0.1 >nul'` (the stand-in waits about 60 seconds), then `$env:Path = "$env:TEMP\cw-slow;$env:Path"` with the native `claude.exe` off the PATH as in the item above, and start `cachewise` from that window. Press Check plan usage and time it: at 20 seconds Live says "plan usage did not answer within 20 s". Task Manager (Details tab) shows one `ping.exe`, the process behind the stand-in: stopping the 20 s run ends `cmd.exe` only, and the process behind it is left to finish on its own. Press Check plan usage again before the `ping.exe` has ended (`Get-Process ping` still lists it): Live says the same text again and `Get-Process ping` still lists one `ping.exe`, not two. Once `Get-Process ping` lists none (about 60 seconds after the first press), press once more: the button reads "Checking plan usage..." and a new `ping.exe` starts, so the press ran again. Remove the stand-in afterwards with `Remove-Item -Recurse $env:TEMP\cw-slow`.
- [ ] Start cachewise from a PowerShell window whose PATH has no `claude` (`$env:Path = 'C:\Windows\System32'`, then `cachewise`) and press Check plan usage: Live says "Claude Code's `claude` command is not on the PATH cachewise runs with".

## Windows notification and click

- [ ] Start clean. Open Settings, Diagnostics, open "Home folder and parse report" and check that it says nothing has been written for Windows notifications. If it names the registry entry (`HKCU:\Software\Classes\AppUserModelId\cachewise`) and the icon (`%LOCALAPPDATA%\cachewise-icon.png`), run the removal command shown there, then reload Settings, open it again and check it says nothing has been written. WSL and native Windows share the same Windows user registry and `%LOCALAPPDATA%`, so a notification sent earlier from a WSL install leaves both behind.

  Note: with the Windows channel and "Alert on unexpected re-reads" on (the default), a rewrite alert registers the entry and icon even while "Warn me before the cache goes cold" is off. This is expected: the name and icon are registered the first time a notification is sent.
- [ ] Settings, Notifications, "Channel", lists Browser and Windows.
- [ ] Choose Windows, switch on "Warn me before the cache goes cold", and set "Lead time" to 1 min. Claude Code caches for an hour by default, so the notification would come about 59 minutes after a turn. To test in minutes, start the test Claude Code session from a PowerShell window with `$env:FORCE_PROMPT_CACHING_5M = '1'` set first: the cache then expires in about 5 minutes. It affects only that session and writes nothing under the `.claude` folder. After a turn in that session, about 4 minutes later a Windows notification appears with the session name and the wake cost.
- [ ] Click it. With the session-focus helper installed in `%USERPROFILE%\.vscode\extensions` and the session started from VS Code, VS Code focuses that session. With the helper in neither that folder nor `%USERPROFILE%\.vscode-server\extensions`, your browser opens the session's page in cachewise.
- [ ] `Get-Content $env:USERPROFILE\.cachewise\hook-log.jsonl -Tail 3` holds the session id and none of your prompt text. This item sits here, after the warning is on, because `hook-log.jsonl` only receives notify records (`fired`, `cancelled`, `missed`). The hook route itself writes nothing to it: with notifications off the file does not exist, however many turns have run.
- [ ] Remove what the notification wrote: run the removal command in Settings, Diagnostics, "Home folder and parse report", then reload Settings and open it again; it says nothing has been written.
