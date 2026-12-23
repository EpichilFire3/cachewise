# cachewise glossary

Terms as cachewise uses them. Definitions only; decisions live in the issues and commit messages.

**Session.** One top-level Claude Code transcript, `~/.claude/projects/<project>/<sessionId>.jsonl`. Its file name is its session id.

**Project.** The folder a session ran in, as its log's working folder (`cwd`) records it. Not the log folder's encoded name, which cannot be decoded reliably because a dash in a folder name reads the same as a path separator. Its **project name** is the last folder of that path; when two projects share a last folder, each name also carries the folder above it (`work/app`, `oss/app`).

**Subagent run.** A conversation a session delegated, stored under `<project>/<sessionId>/subagents/`. It belongs to its parent session, has its own cache timeline, and its cost counts toward the parent.

**Fork.** A session Claude Code started as a copy of another session's conversation; each copied entry names the session it came from. The copies belong to the source session, not to the fork.

**Segment.** The part of a session or subagent run between two compactions. A compaction rewrites the conversation, so each segment starts a fresh cache.

**Prefix.** Everything a request sends ahead of the reply: the tools, the system prompt and the conversation so far, in that order. It is counted as the request's uncached input, cache reads and cache writes added up; output tokens are not part of it. The cache matches it from its start, so a change early in it makes everything after the change a new write (an early prefix change). Home and the time-away slider call it the conversation, the word a newcomer reads first.

**Cache timeline.** The ordered requests that share one cached prefix: one segment of one session or subagent run.

**Request.** One API call, seen in the log as one distinct message id with token usage. The log can repeat an assistant entry for one message id; the repeats are the same request.

**Request gap.** Wall time between two consecutive requests on the same cache timeline, from one reply to the next. Whether a rewrite was an expiry is judged from the start of one request to the start of the next, because the cache is counted from when a request starts.

**Away gap.** Wall time from an agent reply that ends its turn (it is waiting for the user) to the next human prompt in that session. Not ended by wakeups.

**Break.** The interface's plain word for an away gap that has ended. An away gap still open is not a break yet.

**Cold return.** A break whose next request in that session (the return's first request, in the session's own conversation) made a rewrite with the cause expiry: the cache ran out while the person was away, so the conversation was read again from scratch. A break longer than the cache window is not always one: a wakeup can keep the cache warm or take the rewrite itself. A return that a compaction or a wakeup came before is judged by that same request, so it is cold only when that request's own rewrite is an expiry.

**Human prompt.** A user entry typed by the person, as opposed to one the harness injected.

**Wakeup.** A request inside an away gap that no human prompt caused. Its **cause** is one of: task notification, subagent hand-back, scheduled wakeup, other.

**Background task.** Work the agent started to run without waiting on it (a background shell command, a background subagent, a monitor), from its starting tool call to its task notification.

**Busy away gap.** An away gap during which at least one background task was running.

**Near miss.** An away gap that ended after its cache went cold, but within one more window of going cold.

**Cache window.** How long a cache entry lives after the start of the request that wrote or read it: 5 minutes or 1 hour. Claude Code chooses it per request, and each request's cache write records which one it got. Not the model's context window.

**Warmth.** The share of a cache timeline's window that is still left at a given moment: 1 at its last request, 0 at expiry and after.

**First write.** The first request of a session, subagent run or fork. It has nothing to read yet, so what it writes is not a rewrite. The first request after a compaction is not a first write: it is compared with the last request before the compaction.

**Rewrite.** Tokens a request wrote to the cache that the request before it had already cached and this one did not read: the previous request on its cache timeline, or for the first request after a compaction, the last request before the compaction. Counted when they are more than 5% of what was cached and at least 2,000 tokens.

**Rewrite cause.** Why a rewrite happened: compaction, expiry, model switch, early prefix change, or unknown (each with a plain name, below). It is recorded when Claude Code's log names it, and worked out otherwise. Not the cause of a wakeup.

**Plain cause name.** What a rewrite cause is called wherever a person reads it: Conversation compacted (compaction), Cache timed out (expiry), Model changed (model switch), Start of the prompt changed (early prefix change), Cause not found (unknown). The glossary's term stays in stored data and in the copied Markdown table.

**Turn strip.** The row of marks at the top of a session's page, one for each request of its own conversation in log order, warm, cold or uncached, with the gaps between them to scale from 1 to 10 minutes.

**Compaction call.** The request Claude Code sends to summarise a conversation when it compacts. The log records its context and summary sizes but not its usage, so cachewise can only estimate its cost: warm when it started inside the window of the last request before it, cold otherwise. Started by the person (manual) or by Claude Code (auto).

**Rewrite alert.** A notification cachewise sends while a session runs, when a new request rewrites at least 20,000 tokens for a rewrite cause other than expiry or compaction.

**Exposure.** What a change that rewrites the cache would cost if made now: for a model switch, the session it is made in; for a tools or plugin change, every warm session at once. An upper bound, since some changes (deferred MCP tools) rewrite nothing.

**Hook receipt.** The server's in-memory note of the last hook post it received: when, from which session, and what it did with it (read early, ignored because the hook route is off, or no such session). Only the hook route produces one, so it shows the hook works where the log watcher would refresh the page anyway. Lost when cachewise stops.

**Status line report.** The cache state Claude Code hands its status line command, as the status line snippet forwards it: the session id and Claude Code's `prompt_cache` reading (window, warm, expiry, its count of misses and their causes). Held in memory for a live session only. Claude Code's miss is its own count by its own rules; it is not a rewrite, and its causes are not rewrite causes.

**Plan usage.** How much of the subscription's session and weekly limits is used, and when each resets, as Claude Code's `/usage` command prints it. Read only when the person asks, never stored.

**Policy.** A rule for what happens to a cache timeline across gaps (for example: always the 5-minute window, always the 1-hour window, keep-warm pings). Replays compare policies.

**Replay.** Re-pricing a set of past cache timelines as if a given policy had been in force.

**Verdict.** One sentence that answers a screen's question from the loaded history and names how much history it rests on. It says what happened or what would have happened, never what will.

**Tie.** Two policies whose costs over the loaded history differ by no more than 2% of what was actually paid. A verdict never names a winner inside a tie.

**Price file.** The dated, editable table of per-model prices and cache multipliers that every cost figure is computed from.

**Cost statement.** How a cost is worded wherever it is shown: the tokens it prices first, then the dollars, as in "80,812 tokens (about $0.15 to $0.24 at API prices)". The token count covers exactly what the dollars price. A difference between two prices is worded the same way, with "more".

**At API prices.** What the same tokens would cost on Anthropic's pay-per-token API, from the price file. On a subscription it is not a bill; it is a yardstick for comparing one choice with another.

**Working.** The inputs and arithmetic behind a figure: the token counts, prices and multipliers it was computed from. Every figure carries its working; where it shows depends on the display mode.

**Display mode.** How the interface presents the same information, chosen by one switch and kept per browser. **Regular** may carry information by icon, hover-revealed action, colour paired with a shape, and a popover holding a figure's working. **Accessible** carries the same information as visible text: icons with labels, actions always shown, colour cues with their word, working printed under its figure. Neither mode hides information the other shows.

**Demo data.** The made-up sample log folder committed with cachewise and opened by `--demo`. Its timestamps are moved to the present at startup and a ticker adds made-up requests while it runs, all in a temporary copy; it contains no real project, title or prompt, and it never reads the person's own logs.

**Wake cost.** What the next request of a session has to carry: every input token of its last request, priced as a cache read while the cache is warm and as a cache write once it is cold. Worded as a cost statement.

**Resume command.** The line that reopens a session in a terminal: `claude --resume <session id>`.

**Mark.** What the person has set on a session in cachewise: a **name** of their own, a **pin**, a **drop**. Kept in cachewise's home folder, never in Claude Code's files.

**Pin.** A mark that keeps a session off the Stale shelf and ahead of the others on Continue.

**Drop.** A mark that hides a session from Continue until it is undone. The session, its log and its row in All sessions stay.

**Stale.** Said of a session whose own last request was 48 hours ago or more and which is not pinned. Not the same as cold, which happens when the cache window ends, minutes or an hour after the last request.

**Save.** What a session's model has already read, kept as a file on disk so a local model server can load it again instead of reading the conversation from the start. An idea only: cachewise makes no saves, and the one place it shows them is the concept walkthrough. A **quicksave** overwrites the last one, a **named save** is labelled by the person, and a **checkpoint before risk** is made just before something hard to undo.

**Hibernate.** Save a session, then free the memory it held. An idea only, shown in the concept walkthrough.

**Fork from a save.** A second session started from a save, so both share what was read up to it. An idea only, shown in the concept walkthrough. Not a fork, which is a copy Claude Code makes.

**Concept walkthrough.** The screen that plays a simulation of saves for local models. Nothing in it is measured or running.

**Beat.** One step of the concept walkthrough, with its own caption and its own address.

**Return.** The human prompt that ends an away gap: the moment the person comes back to a waiting session.

**Read from scratch.** How Home, the time-away slider and the first sentence of a Live card say, in plain words, what the next message after the cache went cold does to the conversation. The technical term is rewrite. Not "re-read", which is the cheap read of a warm cache.

**Just went cold.** Said of a session whose cache window ended 30 minutes ago or less and which has no subagent run still warm. Live keeps its card, in a group of that name, until the 30 minutes are over.

**Fuse.** The thin line on a Live card that burns down to the moment a pending notification is sent: full at the session's last request, empty when it fires.

**Connected.** What a setup step is once its route has received a post since cachewise started: the status line report for step one, the hook post for step two. Held in memory, so a restart waits for the next post.
