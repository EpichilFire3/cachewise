# cachewise: project idea

Status: idea stage, nothing built. Written 2026-12-08. Updated 2026-12-10: added Memory Hooks (3.10) and Smart Keep-Warm (3.11).
Companion research: "AI / Agents / Inference: Project Ideas and Prior Art" (https://claude.ai/artifact/Gk1dTicruAqYphPEE8RvWx), where this idea started as ideas I1 (trace replay and KV simulator) and I7 (cache-aware router).

Citations look like [S12] and point to the numbered list in section 12. Where a number is a measurement, it is labelled with who measured it. Where it is my own arithmetic, it says so.

---

## 0. The idea in one paragraph

When you talk to a language model for a long time, the model builds up a working memory of the conversation. That memory is expensive to build, quick to lose, and completely invisible to you. cachewise makes it visible and gives you a say in it. It shows what your session's memory is worth right now, how long it will last, and what it will cost in money and waiting to rebuild it. It then gives you the controls a good video game gives you: a save catalogue, a quicksave, a "continue" screen, a few reflexes that quietly look after the boring parts, and hooks that carry out your choices after you have walked away ("once the agent stops, save this if I haven't replied in 5 minutes"). It does not try to out-engineer the serving systems that already exist. It tries to help one person decide what to do with each idle session.

---

## 1. The problem, said plainly

### 1.1 Remembering versus re-reading

A model does not remember your conversation between messages. Each time you send a message, the whole conversation so far is read again from the top. To avoid paying full price for that every time, serving systems keep a computed copy of what they already read (the KV cache, or "prompt cache" on hosted APIs). If the copy is still there, the model skips ahead. If it is gone, the model has to re-read everything.

Think of a reader who keeps a bookmark and margin notes. With the notes, they pick up where they stopped. Without them, they start the chapter over. The notes are valuable, but they sit on a desk that gets cleared on a schedule.

### 1.2 Three invisible things

1. **The memory.** Which of your sessions currently has its notes on the desk, and how big are they?
2. **The clock.** When does the desk get cleared? On hosted APIs this is a timer measured in minutes [S1][S4]. On a local server it is memory pressure or a restart.
3. **The toll.** If the notes are gone, what does rebuilding cost you in dollars and in seconds of waiting?

Nobody shows you any of these in the place where you work. People discover them from an invoice or a sudden slowdown. One user traced a surprise 9% budget spike to resuming a session after 13 idle hours [S9]. Another filed a request asking for an expiry countdown and a warning before a prompt hits a cold cache [S8]. Others wrote hooks to warn themselves [S10]. The demand for visibility is already visible.

### 1.3 Why it is worth a project

The mechanisms exist and are getting better. What is thin is the layer that answers the human question: "I'm about to walk away for three hours. What should happen to this session?" The answer depends on the model, the hardware, the gap, the price, and what you plan to do next. That is a decision, not an engine feature.

---

## 2. Principles

These are the commitments the project makes. When a design question is unclear, these should settle it.

**P1. Memory is perishable and has weight.** A session's working memory is a physical thing: it occupies space, it costs to make, and it decays. The interface should treat it that way, as something with a size, a temperature and a price, not as an abstraction.

**P2. You cannot look after what you cannot see.** Visibility comes before optimisation. A person who can see the clock and the toll will often make good choices without any automation. The first deliverable is awareness.

**P3. Mechanism is cheap; wisdom is policy.** Saving and restoring a cache is a solved problem with several tools [S18][S19][S20][S21]. Knowing when it is worth doing is the open part. cachewise builds on the mechanisms and spends its effort on the "when".

**P4. Reflexes and decisions are different things.** A body breathes without asking and decides consciously about the things that matter. The same split applies here. Cheap, reversible, private actions can be reflexes. Anything that spends money, throws information away, or touches privacy is a decision, and the person makes it (section 4).

**P5. Honest numbers, honest doubt.** Estimates are shown as ranges with their assumptions visible. A measured number is marked as measured, an estimate as an estimate. The tool never invents precision. If it does not know, it says so. Several figures in the research are self-reported by the people selling or sharing the tool [S19][S43], and the tool treats published numbers as hypotheses to be re-measured on your machine.

**P6. The person holds the save button.** No dark autopilot. Every automatic action leaves a visible trace and can be turned off. Advice always comes with its reasoning one click away.

**P7. Frugality is a courtesy.** Wasted tokens are wasted money, battery, disk and waiting. A tool that saves a person a few dollars and a few minutes a day is modest but real, and modesty is acceptable. The project should never promise more than the evidence supports. Published estimates of keep-alive savings are single digits on average [S4].

**P8. A cache is a conversation in another form.** A saved cache can contain everything you discussed. Saves stay local by default, are labelled as sensitive, can be purged in one action, and never leave the machine without an explicit choice.

**P9. Measure first, and be willing to stop.** The first milestone is a measurement. If restoring a save does not clearly beat re-reading on the hardware that matters, the local half of the project is shelved and the hosted half stands on its own (section 9).

---

## 3. The utilities

Each utility is described by the human situation it serves, what it does, and what it refuses to do.

### 3.1 The Ledger: knowing what things cost

**The situation.** You send a message and have no idea whether it will cost a fraction of a cent or a dollar, or take one second or two minutes.

**What it does.** Next to the send button it shows a price tag in money and time for the next message in two cases: if the session is warm, and if it is cold. After the message it shows what actually happened and whether the estimate was right. Over time it keeps a running total and a "what you would have paid without caching" comparison.

**What it refuses to do.** It does not pretend to know provider prices it has not been told. Prices live in a plain editable table, with the date they were last checked, because pricing changes. The multipliers reported in public sources (a write premium of 1.25x for a 5-minute window and 2x for a 1-hour window, reads at 0.1x) are starting values, not facts the tool hard-codes [S6][S7].

### 3.2 The Warmth Clock: knowing how long it lasts

**The situation.** The desk is cleared at a time you cannot see.

**What it does.** Each session shows a warmth gauge. On hosted APIs it is a countdown from the last request to the end of the retention window [S1]. For local servers it is a different instrument: a "pressure" gauge showing how likely the memory is to survive given loaded models, free RAM and restarts. The two worlds work differently (section 6), so the gauge changes meaning rather than faking a clock where none exists.

**What it refuses to do.** It does not claim to read provider internals. It infers warmth from the last request time and the provider's documented rules, and says so.

### 3.3 The Save Catalogue: the save-game idea

This is the human centre of the project. Games solved this problem long ago. You never fear leaving a game because the save system tells you where you are, what you will return to, and how to get back.

**Slots.** A session can have several kinds of save:

- **Quicksave.** One keypress, overwrites the previous quicksave. Cheap and disposable.
- **Autosave.** Happens on its own at sensible moments (end of a long answer, before you go idle), within a disk budget. A small icon shows when it is writing, the way games show it.
- **Named save.** You label a moment you want to come back to ("before the refactor", "context loaded, repo mapped").
- **Checkpoint before risk.** An automatic save right before something hard to undo: compacting the conversation, switching models, running a long job.
- **Fork.** Start a new session from a save, the way New Game+ starts from a finished one. Useful for trying two approaches from the same loaded context.

**The Continue screen.** Each save is a card, like a game's load screen: title, when you left, how big the context is, which model, and the one number that matters, the **wake cost**. For a local save the wake cost is restore time against re-read time. For a hosted session it is the money and latency of re-warming, because on a hosted API you cannot copy the provider's cache. The honest card for a hosted session says so: "This session is not saved. It will cost about X to wake."

**Safety.** A save made for one model and one set of settings is only valid for that model and those settings. The catalogue marks incompatible saves as such and never loads them blindly. One existing tool already checks this compatibility metadata at load time [S19], and cachewise follows the same discipline.

**What it refuses to do.** It never silently deletes a save you named or protected, and it never loads a save it cannot verify.

### 3.4 The Idle Advisor: what should happen when you walk away

**The situation.** You are about to leave for five minutes, an hour, a night.

**What it does.** For each idle session it weighs four actions:

- **Keep warm.** Pay to keep the memory alive. Sensible for short gaps.
- **Hibernate.** Save to disk, free the memory, restore later. Sensible for longer gaps on local models.
- **Compact.** Summarise the conversation to shrink it. Cheap to carry, but it loses detail and changes the text, which cancels the existing cache.
- **Drop.** Let it go. Sensible when the session will not be resumed.

It recommends one, shows the break-even gap where the advice would flip, and shows how confident it is. The break-even is calculated from your own history of how long your gaps tend to be, not from a generic assumption. The evidence that this matters: one study of keep-alive pings found average savings, but higher costs in nearly half of long sessions [S4]. An average policy hurts many people. A per-session decision can do better, though that remains a hypothesis until the replay engine (3.8) tests it.

**What it refuses to do.** It does not run keep-alive pings by default. Pings spend money, so they are either a button with a budget and an expiry, or an opt-in policy that pings only while the next ping is worth more than it costs (3.11).

### 3.5 The Dispatch Pact: handing off a long job

**The situation.** You hand a task to an agent that will take three hours. During that time the conversation sits idle, and by the time the result arrives the memory is long gone.

**What it does.** At the moment of dispatch it makes a checkpoint (a save, or for hosted APIs a note of what re-warming will cost) and tells you the plan: "Saving now. When the job finishes, the result will be appended to the saved session, so only the new text needs reading." Appending to the end keeps the saved prefix valid, which is why this shape works. Durable-execution tools already keep long jobs alive across crashes and restarts [S40][S41][S42], but they save the agent's state and re-send the context. I found no tool that also restores the model's memory, which is why this is listed as a gap and not as a certainty.

**What it refuses to do.** It does not run the job. It is the part that looks after the conversation while something else does the work.

### 3.6 The Switch Toll: the price of changing your mind

**The situation.** You want to move a session to a different model: cheaper, faster, or better at the next step. Each model has its own cache, so switching means re-reading everything to the new one.

**What it does.** It shows the toll before you switch: the re-read cost at your current context size, in money and time, and the break-even point (how many more turns it takes for the cheaper model to pay the toll back). It suggests good moments to switch: a new task, right after a compaction, or at the start of a subagent. Claude Code already asks for confirmation before some changes while the cache is warm [S1], and a write-up notes that switching models breaks prefix alignment [S43b], so cachewise generalises something users are already being shown.

**What it refuses to do.** It does not pick models for you. It prices the decision.

### 3.7 Foundations: reusable starting points

**The situation.** Many sessions begin with the same material: a system prompt, tool definitions, a map of the repository. Reading it fresh each time is wasteful.

**What it does.** A "foundation" is a save of just that stable opening. New sessions, and subagents, can start from it. This is the same practice people already hand-roll; one builder reported cutting time-to-first-token from about two minutes to twenty seconds by snapshotting the prefix of their agents to disk [S27]. The hard part is knowing when the foundation has gone stale (the repository changed, a tool was added), so cachewise tracks what a foundation was built from and flags it when that changes.

**What it refuses to do.** It does not pretend a stale foundation is fine.

### 3.8 The Time Machine: replaying what you actually did

**The situation.** Advice is cheap. Evidence is better.

**What it does.** It reads your own past session logs and replays them under different policies: "what if I had always kept the 1-hour window", "what if I had hibernated every gap over twenty minutes", "what if I had switched models at the third turn". It draws the results as lines on a graph so you can see the policies compete on your own behaviour. It is also the project's way of checking itself: the advisor's advice is only trusted to the degree the replay shows it would have helped.

Datacenter research already does something like this for serving fleets [S30][S31][S32][S33]. The difference is the viewpoint: one person's sessions, one laptop, real prices.

**What it refuses to do.** It does not generalise your results to other people.

### 3.9 The Cellar: looking after the saves

**The situation.** Saves are large. At about 128 KiB per token for an 8B-class model with a 16-bit cache (my arithmetic: 32 layers x 8 KV heads x 128 dimensions x 2 for K and V x 2 bytes), a 32K-token session is roughly 4 GiB. Measured sizes differ by model; one tool's benchmark reports about 57 KB per token for a 7B model with a quantised weight format [S20].

**What it does.** It keeps a disk budget, shows what each save costs in space against the time it saves, offers to prune the least valuable first, and has a "forget everything" button for privacy (P8). Saves older than a chosen age are offered for removal, never removed silently if protected.

### 3.10 Memory Hooks: deciding in advance

**The situation.** Every utility above acts when you ask it to. "Save this, I'm leaving" only works if you are there at the moment you leave. Often you are not. The agent finishes and waits for your reply while you are in a meeting, and by the time you notice, the memory has gone cold. What you want is to decide ahead of time: "once the agent stops for my input, if I haven't replied in 5 minutes, save this."

**What it does.** A hook is a small rule with three parts: a **trigger**, a **wait**, and an **action**.

*Triggers* are moments cachewise can observe:

- **Agent stops.** The agent ends its turn and waits for you.
- **Agent asks.** The agent pauses partway through a turn for approval, such as a permission prompt.
- **Job done.** A dispatched job (3.5) or a subagent finishes.
- **Clock low.** The warmth clock (3.2) drops below a threshold.
- **Before risk.** Just before a compaction or model switch, the moments 3.3 already checkpoints.
- **Session ends.** The session closes, or the machine is about to sleep.

*The wait* is either "immediately", "after N minutes with no input", or "at a set time". Anything you do in that session cancels a pending wait: typing, sending, or opening the session card. This is the core rule. A hook acts on your absence, never on top of you.

*Actions* are the same verbs used everywhere else in cachewise: quicksave, named save, hibernate, keep warm, compact, drop and notify. An action can start a second wait, so hooks can be chained: "hibernate after 5 minutes; if still idle after 8 hours, delete the unprotected autosaves."

Examples, written as the plain rules the Settings screen would show:

```
when agent stops,  after 5m idle    -> quicksave, then hibernate              (local)
when agent stops,  after 4m idle    -> notify "cools in ~1m, wake cost ~$X"   (hosted, 5-min window)
when agent stops,  after 4m idle    -> smart keep-warm: max $0.50, end after 1h          (hosted)
when agent asks,   after 10m idle   -> notify, then checkpoint
when job done                       -> restore save, append result, notify
when session ends                   -> named save "end of <date>" if context > 16K tokens
```

The numbers are there to show the shape of a rule. They are not recommendations.

**Hosted and local differ here too.** On a hosted API the retention clock runs from the last request [S1], which is usually the moment the agent stopped. There, "minutes after the agent stopped" and "the warmth clock" are the same clock. A hook that fires 4 minutes into a 5-minute window catches the last moment when a cheap choice is still open. Local sessions have no countdown, so a local hook is about freeing memory and disk, not about beating a timer.

**How it fits P4.** Writing a hook is the decision. Firing it is cachewise carrying out that decision for you. So hook actions follow the same split as section 4. A hook can quicksave or notify freely. A hook that spends money must carry a budget and an end time. A hook that throws things away cannot touch named or protected saves. A hook that compacts makes a checkpoint first. Every pending hook appears as a countdown on its session card ("hibernating in 3:40, cancel"), and every hook that fires leaves a line in the session timeline (P6). Hooks are off until you create one. The Idle Advisor (3.4) can suggest one ("after the agent stops you usually leave for over an hour; add 'hibernate after 10 minutes'?"), but it never installs one by itself.

**Where the trigger comes from.** cachewise has to know when the agent stopped. There are two routes. A thin proxy sees the end of each response. Alternatively, the harness's own lifecycle hooks can tell cachewise; Claude Code, for example, can run a command when the agent finishes a turn or sends a notification [S45]. People already use harness hooks to warn themselves before expiry [S10]. cachewise adds a timer and an action to that warning. The Dispatch Pact (3.5) is really one ready-made hook ("on job done, restore and append").

**Testing a hook.** The Time Machine (3.8) can replay your logs as if a hook had been on. That is how to choose "5 minutes" from your own evidence instead of guessing.

**What it refuses to do.** It never fires while you are active in the session. It never resolves a clash between hooks in silence: if two hooks would act on the same session at once, the one that spends less and discards less runs, and the other shows up as skipped. It never takes an action through a hook that it would not allow through a button.

### 3.11 Smart Keep-Warm: pinging only when it pays

**The situation.** A keep-alive ping is a tiny request sent while you are away, so a hosted cache does not expire. Pinging blindly saves a little on average and loses money in nearly half of long sessions [S4]. The losses come from pinging for someone who is not coming back soon. Never pinging is safe, but it gives up real savings when you step away for twenty minutes.

**What it does.** Smart keep-warm is an opt-in policy. Before each ping it asks one question: "Is this next ping worth more than it costs?" It pings only if the answer is yes, and it stops the moment the answer turns to no.

The arithmetic, using the starting multipliers from 3.1 (my derivation, not a published method):

- **Cost of one ping.** One cache read of the whole context (about 0.1x the base input price), plus a few output tokens.
- **What a ping protects.** If you return to a cold cache, the next message pays a cache write (about 1.25x for the 5-minute window) instead of a read (0.1x). The penalty is roughly 1.15x the base price of the context, plus the extra seconds of waiting.
- **The rule.** Ping now if *P(you return before the next expiry, given you have already been gone this long)* x *penalty* > *ping cost*. With the multipliers above, the threshold is roughly a 9% chance of returning within the next window (0.1 / 1.15).

*Worked example (my arithmetic, using an example price, not a quoted one).* A 100K-token context at an example $3 per million input tokens. One ping costs about $0.03. A cold return costs about $0.375 instead of $0.03, a penalty of about $0.345. That is worth about 11 pings, or roughly 50 minutes of pings sent every 4.5 minutes. If you are sure to be back within 50 minutes, pinging wins. If you might be gone all afternoon, it loses, and the rule stops early because your chance of returning in any one window falls below 9%.

**Where the probability comes from.** It comes from your own idle-gap history (the histogram in 5.3), conditioned on how long you have been gone so far. If people who have been gone 30 minutes usually stay gone for hours, the rule stops pinging at around 30 minutes. Other signals sharpen it where cachewise has them: you said "back in 20 minutes", a dispatched job (3.5) has an expected finish time, or it is the time of day you usually stop for the evening. A three-hour job is a good example of where the advisor should say no: about 40 pings to protect a single write.

**It only pings if every one of these holds:**

- The best alternative is worse. Letting the cache go cold, and (where the provider offers it) moving the session to the 1-hour window, are priced in the same calculation. Whether a single ping can move a session to the 1-hour window, and what that costs, has to be checked in the docs [S2] before it is modelled.
- It is within the session's budget and end time. Both are always set, so P4 still holds.
- The price table has been checked recently. If the dated prices in Settings are stale, smart pings fall back to asking you.
- The previous ping was a cache read. A ping only helps if it re-sends the exact cached prefix. If a ping's response reports a cache write, the prefix has changed, so every further ping would pay full price. Smart keep-warm stops and tells you.
- You are not active in the session. Your next real message makes pings unnecessary.

**What you see.** While it runs, the session card shows "keeping warm: 3 pings, $0.09 so far, stops at about 14:40 unless you return", and each ping appears in the timeline. When it stops, it says why ("return now unlikely", "budget reached", "prefix changed"). The ping response is thrown away and never added to the conversation.

**Testing it.** The replay (3.8) runs four policies over your logs: never ping, fixed 4.5-minute pings (the published test [S4]), the 1-hour window, and smart keep-warm. Smart keep-warm is only worth offering if it beats all three on your own history. Until then it is a hypothesis.

**What it refuses to do.** It is off unless you turn it on. It never pings without a budget and an end time, or on a guess it cannot show. Every decision to ping, or not to, has its probability, its prices and its threshold one click away (P5, P6).

---

## 4. Reflexes and buttons

The test for whether something is automatic: is it **reversible**, **free**, and **private**? If all three, it can be a reflex. If any fails, it is a decision.

| Action | Mode | Reason |
|---|---|---|
| Warn when an edit will break the cached prefix | Reflex (warning only) | Free, informs, changes nothing |
| Restore a matching save before a request (local) | Reflex, can be turned off | Reversible, verified compatible, saves time |
| Autosave after a response (local) | Reflex within a disk budget | Bounded cost; visible in the catalogue |
| Evict oldest unprotected saves over budget | Reflex, announced | Protected and named saves are immune |
| Suggest 5-minute or 1-hour retention | Suggestion; automatic only if opted in | Spends money |
| Keep-warm pings | Button, with a budget and an end time | Spends money and may backfire [S4] |
| Smart keep-warm (3.11) | Opt-in policy; each ping goes out on its own only while its expected saving beats its cost, within a budget and end time | Spends money, so turning it on is the decision; each ping is a calculation you can inspect |
| Hibernate a session | Button, or accept the suggestion | Changes where the memory lives |
| Compact the conversation | Button, with an automatic checkpoint first | Loses detail |
| Drop a session | Button with confirmation | Discards the memory |
| Switch models | Button showing the toll | Costs a full re-read |
| Dispatch a long job | Button | Starts something that runs without you |
| Named save or fork | Button | Your intent, not ours |
| Build or refresh a foundation | Button; staleness check is a reflex | Choice of what counts as stable |
| Purge saves | Button with confirmation | Permanent |
| Create a memory hook | Button | Writing the rule is the decision |
| Hook fires a free, private action (quicksave, notify) | Runs on its own once you create the hook | Same test as any reflex |
| Hook fires an action that spends or discards (keep warm, drop) | Runs only within the budget, end time and protections set on the hook | Spends money or loses information |

The internal-routing part of the idea belongs to the reflexes: choosing which local slot or loaded model serves a request, restoring the longest matching save, and routing a request toward where its memory already lives. That mirrors what fleet routers do across many machines [S36][S37], scaled down to one person's laptop and a few models. A word of caution from the fleet world: routing by cache can overload a favoured machine [S39], so even a reflex router needs a load check.

---

## 5. The window: a dynamic visual interface

### 5.1 Stance

An instrument panel, not a wall of charts. At a glance it must answer three questions: **Is my session warm? What will the next message cost? What should I do if I leave?** Everything else is one click deeper. Existing observability tools show cache hit rate as a chart after the fact [S12][S13][S14]. Two precedents do something closer to what we want: one draws each model's actual hit rate next to the highest rate its own call cadence could reach, with a marker at the break-even point [S15]; another puts a cache-state badge on every call in a trace timeline [S16]. cachewise builds on those ideas but puts them in front of the person while they work, not in an operations dashboard.

### 5.2 Screens

1. **Cockpit.** The live view of the current session: warmth gauge, price tag on the send button, a rolling timeline of turns with a badge for warm, cold or restored, and a one-line recommendation if you go idle.
2. **Catalogue.** The save cards, with filters, sort by wake cost or size, and a disk-budget bar.
3. **Time Machine.** Replay graphs and policy comparison.
4. **Lab.** The calibration screen: measure restore versus re-read on this machine at several context sizes, and keep the results. This is what turns published numbers into your numbers.
5. **Settings.** Prices (editable, dated), policies, budgets, memory hooks (3.10), and every reflex with an off switch.

### 5.3 Graphs, and the question each answers

| Graph | The question it answers |
|---|---|
| Warmth gauge and countdown | How long until this goes cold? |
| Price tag: warm vs cold, next message | What will this message cost? |
| Break-even curve: cost against idle gap for keep-warm, 1-hour window, hibernate, drop, with your actual gaps marked on the axis | What should I do for a gap of this length? |
| Idle-gap histogram from your history | How do I actually work? |
| Value of the next ping against time away, with the zero line where pinging stops | Is the next ping still worth it? |
| Cumulative cost over time, one line per policy (replay) | Which policy would have saved me the most? |
| Restore time against re-read time by context size, with the measured points and a fitted band | On this machine, when does saving beat re-reading? |
| Per-turn latency breakdown (re-read, restore, generation) | Where did the waiting go? |
| Disk used per save against time saved | Which saves are worth their space? |
| Switch toll by turn across a session | When is the cheapest moment to switch models? |
| Estimate vs actual, per message | Can I trust the price tag? |

### 5.4 Interaction motifs

- **Warmth as glow.** A session card is warm (glowing) while its memory is live and cools toward grey as the clock runs. Never colour alone: the gauge always shows the number and the unit, so the meaning does not depend on being able to see colour.
- **The price tag on send.** A small line under the input: warm about X and Y seconds, cold about X' and Y' seconds.
- **The autosave icon.** A small spinner while a save writes, then a quiet tick, borrowed from games.
- **Scrub the timeline.** Drag across a session's history to see its warmth and costs at that moment, and to ask "what if I had acted here".
- **Hooks as fuses.** A pending hook shows as a short burning fuse under the warmth gauge, with its countdown, its action and a cancel button. Typing in the session puts it out.
- **Show the math.** Every number has a hover that shows its inputs and assumptions.
- **Ranges, not points.** Estimates are bands. A narrow band means measured; a wide band means assumed.

### 5.5 A rough sketch

```
+----------------------------------------------------------------------+
|  Session: refactor-auth     model: local-8B-q4        [Quicksave][...]|
|                                                                      |
|  Warmth  [#########-------]  hosted: 3m10s left   ~ or ~  local: safe|
|                                                                      |
|  Turn timeline:  [W][W][W][C][R][W][W]    W warm  C cold  R restored |
|                                                                      |
|  Next message   warm ~$0.03 / 1.4s     cold ~$0.62 / 38s             |
|  If you leave:  <1h  keep warm (~$0.20)   >1h  hibernate (free, 4s)  |
|  Hook: stopped 1m20s ago -> quicksave, hibernate in 3:40   [Cancel]  |
|                                                                      |
|  [ type a message ...........................................] [Send]|
+----------------------------------------------------------------------+
```

The numbers in the sketch are made up to show layout. None are measurements.

---

## 6. Two worlds: hosted and local

The same ideas land differently depending on where the model runs.

| | Hosted API | Local model |
|---|---|---|
| Can you copy the cache? | No. You choose a retention window and pay to keep it alive | Yes, via slot save and restore in llama.cpp [S18] and similar |
| What does "save" mean? | A transcript plus an honest wake-cost estimate | A real file you can load again |
| What is the clock? | A documented timer | Memory pressure and restarts |
| What does "wake" cost? | Money and a slow first message | Seconds of restore, or minutes of re-read |
| Biggest lever | Choosing retention and avoiding cache-breaking edits | Hibernating long gaps |
| Main risk | Keep-alive pings that cost more than they save [S4]; smart keep-warm (3.11) is the guard | Saves that are wrong for the loaded model, and disk use |

Why the local side matters more on modest hardware: one paper measured Apple Silicon processing about 260 tokens a second against more than 10,000 on a datacenter GPU, a gap of roughly 40 times that recurs on every switch [S28]. Where re-reading is slow, saving is worth more. One tool reports restores 71 times faster at 8K tokens and 201 times faster at 64K on a high-end laptop, self-reported [S19]. Your machine will differ, and the Lab screen exists to find out by how much.

---

## 7. What already exists, and what this is not

This is a map, not a verdict. I read the search snippets listed in section 12 and did not verify every claim on the source pages.

**Already covered, so cachewise does not rebuild it:**

- Saving and restoring a local cache: llama.cpp's slot API, plus wrappers that automate it [S18][S19][S20], a fork with a multi-tier SSD cache [S21], disk persistence in an Apple-silicon engine [S22][S23], and enterprise storage backends [S24]. One maintainer discussion records that automatic persistence in llama.cpp itself was closed as not planned [S25].
- Cache hit-rate monitoring and alerts for hosted APIs [S12][S13][S14][S17].
- Break-even calculators for retention windows [S6][S7].
- Datacenter simulators and routers: agent-serving simulators [S30][S31], a coding-agent KV management paper [S34], a simulator of hierarchical caches [S33], and cache-aware routers [S36][S37][S38]. A serving-layer policy for preserving, swapping or discarding KV across tool pauses already exists (InferCept, cited in [S30]).
- Edge multi-agent cache persistence: one paper covers evicting and reloading caches on a laptop-class device [S28].

**The gap cachewise targets, with the strength of evidence stated:**

1. A per-session decision tool driven by your own logs, for hosted sessions. Evidence: published tools compute averages from traffic rates; one study shows averages hide losers [S4]. Medium confidence.
2. A policy layer for local persistence (when to save, evict, hibernate), not just the mechanism. Evidence: tools I found save after every response with a disk-budget prune [S19]. Medium-low confidence; I did not read their code.
3. Model-switch pricing for users. Evidence: I found a warning in Claude Code [S1] but no pricing tool. Low confidence; absence of search results is weak evidence.
4. A snapshot-aware dispatch flow for long jobs. Evidence: durable-execution tools save agent state, not model memory [S40][S41][S42]. Low confidence.
5. One interface that shows hosted and local side by side. I found none. Low confidence.
6. Timed hooks that act after the agent stops (wait N minutes, then save, hibernate or notify). Evidence: people write hooks that warn before expiry [S10], but I did not search specifically for tools that add timers and actions. Low confidence.

---

## 8. Where this could be wrong

- **The gap may be small.** A miss on a very large prompt cost about $1.06 in one provider-side analysis [S5]. That is real but modest per event. The market for this is individuals and small teams, not enterprises that already own monitoring suites. This is a strong portfolio piece and a useful open-source tool; it is unlikely to be a business.
- **Restore may not beat re-read on your hardware at your context sizes.** That would end the local half. Hence the Lab (3.9, 5.2) and P9.
- **Prices and retention rules change.** The tool must treat them as data with a date, and the research already shows they have moved: public posts describe a retention default change that surprised users [S10].
- **Log availability.** The replay engine needs your harness to record timestamps, context sizes and cache token counts. Check before building.
- **"Idle" is a guess.** Reading a long reply produces no input, so a hook may fire while you are still there. A local hibernate is cheap to undo, so that mistake costs little. Paid keep-warm hooks are the case to guard, hence their budget and end time.
- **Smart keep-warm needs the exact prefix.** A ping helps only if it re-sends exactly what was cached, which in practice means cachewise must sit in the request path as a proxy. If it can only see harness hooks, smart keep-warm cannot ping, and it can only advise.
- **Your return is hard to predict.** The rule is only as good as the probability of your return. With little history it should ping less, not more.
- **Compaction and cache-breaking edits are hard to model.** The replay will start by assuming simple cases and say so.
- **A name collision.** See section 10.

**Kill criteria**, decided now so they are not argued later:

- If a replay of two weeks of your own logs shows no policy beating a fixed 1-hour window by a meaningful margin, the Idle Advisor is reduced to a calculator.
- If restore does not clearly win at 16K tokens on your laptop, drop the Catalogue's local half.
- If smart keep-warm does not beat never pinging, fixed pings and the 1-hour window on two weeks of your logs, it is not offered as a policy, and pings stay a button.
- If the first usable version takes more than six weeks of spare time, cut scope to the Ledger and Time Machine.

---

## 9. Staging, given the constraints

Constraints: a laptop, no GPU, optional free-tier notebooks. The hosted half is arithmetic and needs no GPU. The local half needs a small model that runs on the CPU.

- **Phase 0, a weekend: measure.** Run llama-server with a slot-save path. Save and restore at 4K, 16K and 32K tokens and compare against a cold read. Record sizes and times. This decides P9.
- **Phase 1, about two weeks: the Ledger and the replay engine.** Parse your own logs. Compute gaps, cache misses and costs under fixed policies, plus smart keep-warm (3.11), which is pure arithmetic and needs no GPU. Produce static graphs. This is useful even if nothing else ships.
- **Phase 2, about two weeks: the Catalogue for local models.** Save, restore, compatibility checks, budget and prune. The first memory hook belongs here: "when the agent stops, after N minutes idle, quicksave and hibernate". Build on existing wrappers rather than from scratch where licences allow.
- **Phase 3, about two weeks: the live window.** The Cockpit, Catalogue, and Time Machine screens, with the graphs in 5.3. Pending-hook countdowns, and notify hooks for hosted sessions.
- **Phase 4, open-ended: the advisor and routing.** The Idle Advisor, the Switch Toll, Dispatch, Foundations. Each is judged by what the replay says it would have saved.

These time estimates are my guesses for evenings and weekends, not measurements.

Success looks like: a measured table for your laptop, a replay report on your own logs with an honest comparison against simple baselines, and a working window that shows the price tag and the save cards.

---

## 10. A note on the name

"cachewise" is also the name of a 2026 research paper on KV-cache management for coding-agent serving [S34]. It is a different thing (a serving-system paper, not a user tool), but anyone searching the name will find it first. Options are to keep the name and write "not the CacheWise paper" in the README, or to rename. Alternative names that fit the save-game theme: **embers** (memory that cools), **keepsake**, **waypoint**, **hearthside**. One existing package is already called hearth [S20], so avoid that one.

---

## 11. Open questions

1. Which harness logs do you want to replay first, and do they record cache token counts and timestamps?
2. Is the first target hosted sessions (arithmetic, immediate) or local ones (needs Phase 0)?
3. Which local model and quantisation will you actually use day to day? Save files are specific to both.
4. Should the interface be a local web page, a terminal interface, or an editor panel? A local web page is the easiest place for the graphs.
5. How should cachewise observe a live session: read logs after the fact, or sit in front of the model as a thin proxy? A proxy gives live gauges but touches the request path.
6. What does "good enough" evidence look like to you before something becomes a reflex instead of a button?
7. For memory hooks: should cachewise learn that the agent stopped from the harness's own hooks or from the proxy? And should "idle" mean no input to that session, or no input to the machine at all?
8. For smart keep-warm: should the waiting time of a cold start count in the decision, and if so, what is a minute of your waiting worth? The default could be zero, so the rule weighs money only.

---

## 12. Sources

Status key: **snippet** means I read the search-result text in this session, not necessarily the whole page. **url only** means the link came from earlier research notes and I have not re-read it. **self-reported** means the numbers come from the tool's own authors. Verify before relying on any figure.

### Hosted caching behaviour, prices and user pain

- [S1] Claude Code docs, prompt caching. https://code.claude.com/docs/en/prompt-caching (snippet: cache warm for one TTL after the last request; confirmation asked before changes while warm)
- [S2] Anthropic API docs, prompt caching. https://platform.claude.com/docs/en/build-with-claude/prompt-caching (url only)
- [S3] Anthropic engineering blog, "Lessons from building Claude Code: prompt caching is everything". https://claude.com/blog/lessons-from-building-claude-code-prompt-caching-is-everything (url only)
- [S4] The New Stack, on Claude Code cache settings and a keep-alive test by Requesty (4.5-minute resend; about 8-9% net savings; higher cost in 43-52% of long sessions in simulations). https://thenewstack.io/?p=22845521 (snippet)
- [S5] Requesty, "Claude 5-minute prompt cache" (a 5-30 minute pause misses 81% of the time on a median 207,000-token prompt; $1.06 write cost; $0.86 expected per break). https://requesty.ai/blog/claude-5-minute-prompt-cache (snippet; provider-side analysis)
- [S6] Write and read multipliers, break-even hit rates. https://www.truefoundry.com/blog/claude-prompt-caching-cost-math and https://www.openaitoolshub.org/en/tools/prompt-caching-cost-calculator (snippet)
- [S7] Break-even and retention-window calculators. https://apicostcalc.com/prompt-cache-ttl-hit-rate-calculator.html , https://dev.to/0xadityaa/does-prompt-caching-always-save-h1m , https://intuitionlabs.ai/articles/llm-prompt-caching-cost-savings (snippet)
- [S8] User issue asking for an expiry countdown and a cold-cache warning. https://claudeissues.com/issue/51218-bug-prompt-cache-expires-during-active-session-causing-massive-token-spikes-on-n (snippet)
- [S9] A user debugging a budget spike after 13 idle hours. https://medium.com/@luongnv89/how-i-debugged-claude-codes-9-cache-spike-in-one-prompt-9ec4e6932d6e (snippet)
- [S10] Hooks that warn before cache expiry, and a retention-change discussion. https://dev.to/gentic_news/anthropics-silent-cache-ttl-cut-4g8 (snippet)
- [S11] Together AI, on harness and engine roles in long agent sessions. https://www.together.ai/blog/making-open-models-work-for-long-horizon-agentic-workloads (snippet)
- [S43b] Model switches breaking prefix alignment. https://fast.io/resources/claude-code-cache-ttl/ (snippet)
- [S45] Claude Code docs, hooks (lifecycle events such as the agent finishing a turn, or sending a notification). https://code.claude.com/docs/en/hooks (url only; not re-read in this session, so check the event names before building on them)

### Observability and interface precedents

- [S12] Datadog, monitoring prompt caching. https://www.datadoghq.com/blog/monitor-prompt-caching-optimize-token-usage (snippet)
- [S13] Grafana, agent observability cost optimisation. https://grafana.com/docs/grafana-cloud/observe-and-act/agent-observability/observe-and-troubleshoot/cost-optimization/ (snippet)
- [S14] LiteLLM prompt caching alerts. https://docs.litellm.ai/blog/prompt-caching-alerts (snippet)
- [S15] Latitude cost dashboard (achievable hit rate and break-even marker). https://docs.latitude.so/observability/cost (snippet)
- [S16] Inkeep, cache-state badge on trace timelines. https://docs.inkeep.com/guides/observability/prompt-caching (snippet)
- [S17] cachebench, regressions found from the invoice. https://dev.to/mukundakatta/cachebench-stop-finding-out-about-prompt-cache-regressions-from-the-invoice-j7m (snippet)

### Local persistence and edge inference

- [S18] llama.cpp server README and slot-persistence tutorials. https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md (url only); https://github.com/ggml-org/llama.cpp/discussions/13606 and https://github.com/ggml-org/llama.cpp/discussions/18244 (snippet)
- [S19] stillwarm. https://raw.githubusercontent.com/vimalnakrani08/stillwarm/main/README.md (snippet; self-reported 71x, 159x, 201x on one laptop; compatibility metadata check; prune by budget)
- [S20] hearth-llm. https://pypi.org/project/hearth-llm/ (snippet; self-reported; about 56.9 KB per token for a 7B model on one setup)
- [S21] CachyLLaMA. https://github.com/fewtarius/CachyLLaMA and https://0dev.duckdns.org/en/posts/cachyllama-a-llama-cpp-fork-with-persistent-ssd-backed-kv-cache-for (snippet)
- [S22] LM Studio, MLX engine for agentic workloads. https://lmstudio.ai/blog/mlx-engine-agentic-workloads (snippet)
- [S23] mlx-lm pull request on persisting the prompt cache. https://github.com/ml-explore/mlx-lm/pull/1405 (snippet)
- [S24] MinIO MemKV with llama.cpp. https://docs.min.io/memkv/integrate/llama-cpp/ (snippet)
- [S25] Blog noting the auto-persist feature request closed as not planned. https://ai-muninn.com/en/blog/kv-cache-disk-restore-7x (snippet)
- [S26] A coding-agent issue describing manual progress files as a workaround. https://github.com/QwenLM/qwen-code/issues/5760 (snippet)
- [S27] X post describing a prefix-snapshot hook (time-to-first-token about 2 min to 20 s, self-reported, search snippet only). https://x.com/TweetToWhom/status/2129032555240231257
- [S28] "Agent Memory Below the Prompt", edge multi-agent KV persistence. https://arxiv.org/html/2603.04428v1 (snippet)
- [S29] LMCache and its paper. https://github.com/LMCache/LMCache and https://arxiv.org/pdf/2510.09665 (url only)

### Serving research, simulators and routers

- [S30] AgentServeSim. https://arxiv.org/abs/2606.09613 (snippet; cites InferCept, Abhyankar et al., 2024; no separate link fetched)
- [S31] Vidur-Agent and GAIATrace. https://arxiv.org/html/2606.01725 (snippet)
- [S32] LLMServingSim 2.0. https://arxiv.org/pdf/2602.23036 (snippet)
- [S33] Compositional performance modelling of inference clusters with hierarchical KV caching. https://arxiv.org/pdf/2610.15366 (snippet)
- [S34] "CacheWise: Understanding Workloads and Optimizing KVCache Management for Efficiently Serving LLM Coding Agents", arXiv 2606.16824. https://huggingface.co/papers/2606.16824.md (snippet)
- [S36] llm-d, KV-cache-aware routing. https://developers.redhat.com/articles/2025/10/07/master-kv-cache-aware-routing-llm-d-efficient-ai-inference (snippet)
- [S37] AMD Infera, KV-aware routing. https://rocm.docs.amd.com/projects/infera/en/latest/features/kv_aware_routing.html (snippet)
- [S38] NVIDIA Dynamo, KV cache offloading. https://docs.nvidia.com/dynamo/dev/backends/v-llm/kv-cache-offloading (snippet)
- [S39] BanaServe, on load imbalance from cache-aware routers. https://arxiv.org/pdf/2510.13223 (snippet)

### Long-running and durable agents

- [S40] Cloudflare Agents, long-running agents and durable execution. https://developers.cloudflare.com/agents/concepts/long-running-agents/ and https://developers.cloudflare.com/agents/runtime/execution/durable-execution/ (snippet)
- [S41] Google ADK, long-running agents that pause and resume. https://developers.googleblog.com/build-long-running-ai-agents-that-pause-resume-and-never-lose-context-with-adk/ (snippet)
- [S42] Temporal and Mastra on durable agents. https://dev.to/jangwook_kim_e31e7291ad98/temporal-for-ai-agents-durable-execution-guide-2026-1f2o and https://mastra.ai/blog/what-are-durable-ai-agents (snippet)

### Where the idea started, and adjacent work

- [S43] Earlier research notes and posts behind ideas I1 and I7: SGLang low-latency mode on a trace replay (https://digg.com/ai/kc7ilxop), DeepSeek's DeepInfer retention figures (https://latent.space/p/ainews-deepseek-deepinfer-open-source; self-reported), a post about forked subagents and prompt caching (https://x.com/mstockton/status/2122487516393554130). All aggregator or social sources; urls only.
- [S44] Adjacent, from the earlier "architecture-aware agent" research: INFRAMIND (https://arxiv.org/pdf/2606.11440) and VISTA (https://arxiv.org/pdf/2606.30005). Not used for claims above; listed as reading.

---

## 13. Research to do next

In a sensible order:

1. Read the llama.cpp slot-persistence tutorial [S18] and the stillwarm and hearth sources [S19][S20] end to end. Decide what to build on and what to leave.
2. Read AgentServeSim, CacheWise and the edge-persistence paper [S30][S34][S28]. Check whether any already does the replay or the policy and, if so, narrow the gap.
3. Read the two Anthropic pieces [S2][S3] for the authoritative rules on retention and what invalidates a cache.
4. Read the keep-alive analysis [S4][S5] closely, including the method, since principle P7 and the Idle Advisor lean on it.
5. Check what your own harness logs record (timestamps, context sizes, cache read and write counts).
6. Look at the interface precedents [S15][S16] for how they draw break-even and cache state, then sketch the Cockpit.
7. Run Phase 0.
