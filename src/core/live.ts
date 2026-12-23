// Pure: the live card of a session from its view, the clock and the replay gate (spec Behaviour 23 to 25, 33, 34).
import { MINUTE, returnProbability, WINDOW_MS } from './keepWarm';
import { addMoney, NO_MONEY, priceOf, type ModelPrice, type Money, type PriceFile, type Tokens, type Window } from './pricing';
import { priceWriteOverRead, type ClosedAway } from './replayCharts';
import type { ForkSource, RequestView, RunTask, SessionView, TimelineView } from './sessions';
import type { StatusLineReport } from './statusLine';

type LiveState = 'working' | 'waiting' | 'cold';

/** What waking the session costs, from the last request's input total; output is unknown before the reply. */
export interface WakeCosts {
  /** Uncached input plus reads plus writes of the last request. */
  tokens: number;
  model: string;
  price: ModelPrice;
  now: Money;
  cold: Money;
  penalty: Money;
}

export interface Recommendation {
  worthReturning: boolean;
  /** P of a human prompt before expiry, given the time away so far. */
  probability: number;
  threshold: number;
  /** The breaks counted: away gaps that have ended with no background task running. */
  counted: number;
  /** How many of them lasted longer than the time away so far. */
  outlasted: number;
}

interface LiveRun {
  id: string;
  task: RunTask | null;
  lastTs: number;
  expiresAt: number;
}

export interface LiveCard {
  sessionId: string;
  project: string;
  /** The project's working folder, for the project name's popover; null: the log records none. */
  projectPath: string | null;
  /** The session's title and start, which name it on the card (Behaviour 52). */
  title: string | null;
  startTs: number | null;
  /** Where the session was forked from, for its name's hover; null for a session that is no fork. */
  forkedFrom: ForkSource | null;
  state: LiveState;
  /** Claude's turn ended and no prompt was sent since, so the away gap is still open; true also on a cold card, which words its sentence by it. */
  awaitsPrompt: boolean;
  lastTs: number;
  /** The last request's tokens, for the count beside the wake costs. */
  lastTokens: Tokens;
  window: Window;
  expiresAt: number;
  /** null: the last request's model has no price-file entry. */
  wake: WakeCosts | null;
  /** Only on a card that is waiting for the user. */
  recommendation: Recommendation | null;
  /** When the pending notify is due; null: none pending. */
  notifyDue: number | null;
  /** What Claude Code's status line last reported for this session; null: none kept. */
  statusLine: StatusLineReport | null;
  runs: LiveRun[];
}

/** What a fired notify shows in the tab. */
export interface Notice {
  sessionId: string;
  /** What names the session, by the title rule: its title, else its project and start time. */
  title: string | null;
  project: string;
  startTs: number | null;
  at: number;
  expiresAt: number;
  wake: WakeCosts | null;
}

/** What a rewrite alert shows on either channel; the words are made once, on the server. */
export interface RewriteAlert {
  sessionId: string;
  title: string;
  body: string;
}

/** The share of a cache window still left at `now`: 1 at the last request, 0 at expiry and after; 0 when the window is empty. */
export function computeWarmth(lastTs: number, expiresAt: number, now: number): number {
  if (expiresAt <= lastTs) return 0;
  return Math.min(1, Math.max(0, (expiresAt - now) / (expiresAt - lastTs)));
}

export const CHANNELS = ['browser', 'windows'] as const;
export type Channel = (typeof CHANNELS)[number];

/** One line of the hook log; numbers, ids and the fixed phrases of the channels' reasons, no foreign text. */
export interface HookRecord {
  kind: 'fired' | 'cancelled' | 'missed';
  sessionId: string;
  /** Start of the away gap the notify belongs to. */
  awayStart: number;
  dueAt: number;
  /** When the record was written. */
  at: number;
  /** fired: whether a tab reported that it showed the notification; null for the other kinds. */
  delivered: boolean | null;
  /** fired: whether a tab was open, to tell "no tab open" from "the tab did not show it"; null for the other kinds. */
  tabOpen: boolean | null;
  /** fired and delivered: the channel that showed it. Absent from records written before the channels existed (Failure 41). */
  channel?: Channel | null;
  /** fired and not delivered: why each channel could not. Absent from records written before the channels existed. */
  reasons?: Partial<Record<Channel, string>>;
  wakeNow: Money | null;
  wakeCold: Money | null;
}

/** A record before the server stamps it with its time and the wake costs. */
export type NewRecord = Omit<HookRecord, 'at' | 'wakeNow' | 'wakeCold'>;

/** The breaks the advice is read from: recomputed when an away gap finishes. */
export interface Gate {
  /** Closed non-busy away-gap durations, ascending. */
  history: number[];
  /** Closed away gaps seen when the gate was built, to tell when one has finished since. */
  closed: number;
}

export function buildGate(closed: ClosedAway[]): Gate {
  return { history: closed.filter((g) => !g.busy).map((g) => g.durationMs).sort((a, b) => a - b), closed: closed.length };
}

interface LiveContext {
  now: number;
  /** Called only for a card waiting for the user. */
  gate: () => Gate;
  /** Due time of each session's pending notify, by session id. */
  notifyDue: Record<string, number>;
  /** The status line report kept for each session, by session id; none when left out. */
  reports?: ReadonlyMap<string, StatusLineReport>;
}

export const lastOf = (timelines: TimelineView[]): RequestView | undefined =>
  timelines.flatMap((t) => t.requests).reduce<RequestView | undefined>((last, r) => (!last || r.ts >= last.ts ? r : last), undefined);

export const windowEnd = (r: RequestView): number => r.ts + WINDOW_MS[r.window];

/** When the session's last request's window ended, so its cache went cold; null: the session has no request. */
export function coldSince(session: Pick<SessionView, 'timelines'>): number | null {
  const last = lastOf(session.timelines);
  return last ? windowEnd(last) : null;
}

/** Uncached input plus reads plus writes: what waking the cache has to carry. */
export const inputTotal = (t: Tokens): number => t.input + t.read + t.write5m + t.write1h + t.writeUnsplit;

/** The input side of the session's latest request at or before `at`, which is what a notify fired then priced; null: no request is that early (Behaviour 16). */
export function inputTokensAt(session: Pick<SessionView, 'timelines'>, at: number): number | null {
  const last = lastOf(session.timelines.map((t) => ({ ...t, requests: t.requests.filter((r) => r.ts <= at) })));
  return last ? inputTotal(last.tokens) : null;
}

/** Whether the card is cold at `now`: the server's state can be older than the clock a tab ticks from. */
export const isColdAt = (card: LiveCard, now: number): boolean => card.state === 'cold' || card.expiresAt < now;

/** How long after its window ends a card is drawn with the one-second motion of going cold; over a second, so one tick of the clock always lands in it. */
export const ENDING_MS = 1500;

/** Whether the end-of-window motion plays at `now`: the window ended no more than ENDING_MS ago (spec Behaviour 21, 22). */
export const isEnding = (card: LiveCard, now: number): boolean => now > card.expiresAt && now - card.expiresAt <= ENDING_MS;

/** The share the meter drains from when the window ends: the warmth one second before its end. */
export const lastShare = (card: LiveCard): number => computeWarmth(card.lastTs, card.expiresAt, card.expiresAt - 1000);

/** The order the screen draws the cards above the group in: waiting and warm first, the window ending soonest first; then working, then cold, each the most recent request first. */
export function sortCards(cards: LiveCard[], now: number): LiveCard[] {
  const rank = (c: LiveCard): number => (isColdAt(c, now) ? 2 : c.state === 'waiting' ? 0 : 1);
  return [...cards].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.expiresAt - b.expiresAt : b.lastTs - a.lastTs));
}

/** How long a card stays in the group "Just went cold" after its window ends. */
export const JUST_COLD_MS = 30 * MINUTE;

/** What the tab holds of the live state when it draws the screen: the two lists and the time they were made. */
export interface LiveLists {
  /** The live cards, whose rule the rail, the exposure sum, the reports and the notify timers read. */
  cards: LiveCard[];
  /** The sessions that are not live and whose window has not been over for more than 30 minutes. */
  justCold: LiveCard[];
  /** When the server made the lists. */
  now: number;
}

/** The cards in the group "Just went cold", the most recently cold first, and the cards above it in their order, as the tab's clock sees them (spec Behaviour 24, 25, 36). */
export function groupCards({ cards, justCold, now: madeAt }: LiveLists, now: number): { above: LiveCard[]; group: LiveCard[] } {
  const above: LiveCard[] = [];
  const group: LiveCard[] = [];
  const place = (card: LiveCard, isListedLive: boolean): void => {
    if (!isColdAt(card, now) || card.runs.some((run) => run.expiresAt > now)) above.push(card);
    else if (now - card.expiresAt <= JUST_COLD_MS) group.push(card);
    // Over 30 minutes: only a live state made after them that still lists the session keeps it, as a card above.
    else if (isListedLive && madeAt - card.expiresAt > JUST_COLD_MS) above.push(card);
  };
  for (const card of cards) place(card, true);
  // One card per session: a session in both lists has made a new request since it went cold, so the live list's card wins.
  const live = new Set(cards.map((card) => card.sessionId));
  for (const card of justCold) if (!live.has(card.sessionId)) place(card, false);
  return { above: sortCards(above, now), group: group.sort((a, b) => b.expiresAt - a.expiresAt) };
}

/** The pending notify to draw as a fuse at `now`: its time and the share of the time from the last request to it that is still left; null when none is pending then (spec Behaviour 19, 20, 39). */
export function pendingFuse(card: LiveCard, now: number): { due: number; share: number } | null {
  const due = card.notifyDue;
  return due !== null && due > now && due > card.lastTs ? { due, share: computeWarmth(card.lastTs, due, now) } : null;
}

/** What a change that rewrites the cache would re-cache across the open sessions that are not cold. */
export interface Exposure {
  warm: number;
  /** Every warm card's last request, priced or not. */
  tokens: number;
  /** The tokens of the warm cards that have a price, which `extra` prices (Behaviour 5). */
  pricedTokens: number;
  /** The extra cost of the warm cards that have a price. */
  extra: Money;
  /** Warm cards whose model has no price-file entry; their tokens are in `tokens` and their cost is not in `extra`. */
  unpriced: number;
}

export function sumExposure(cards: LiveCard[], now: number): Exposure {
  const warm = cards.filter((c) => !isColdAt(c, now));
  return {
    warm: warm.length,
    tokens: warm.reduce((sum, c) => sum + inputTotal(c.lastTokens), 0),
    pricedTokens: warm.reduce((sum, c) => (c.wake ? sum + c.wake.tokens : sum), 0),
    extra: warm.reduce((sum, c) => (c.wake ? addMoney(sum, c.wake.penalty) : sum), NO_MONEY),
    unpriced: warm.filter((c) => !c.wake).length,
  };
}

/** Wake costs of one request: C x base input price x the read multiplier now, x the window's write multiplier after expiry. */
export function wakeCostsOfRequest(last: RequestView, prices: PriceFile): WakeCosts | null {
  const price = priceOf(prices, last.model);
  if (!price) return null;
  const tokens = inputTotal(last.tokens);
  const { read: now, write: cold, extra: penalty } = priceWriteOverRead(tokens, last.window, price);
  return { tokens, model: last.model, price, now, cold, penalty };
}

/** Wake costs of the session's last request. */
export function wakeCostsOf(session: SessionView): WakeCosts | null {
  const last = lastOf(session.timelines);
  return last ? wakeCostsOfRequest(last, session.prices) : null;
}

function recommend(last: RequestView, wake: WakeCosts, awayStart: number, ctx: LiveContext): Recommendation {
  const { history } = ctx.gate();
  const awayMs = ctx.now - awayStart;
  const probability = returnProbability(history, awayMs, windowEnd(last) - ctx.now);
  const { price } = wake;
  const writeMult = last.window === '5m' ? price.write5mMult : price.write1hMult;
  const threshold = price.readMult / (writeMult - price.readMult);
  return { worthReturning: probability >= threshold, probability, threshold, counted: history.length, outlasted: history.filter((d) => d > awayMs).length };
}

/** The card of a session with at least one request; liveness is the caller's. */
function buildCard(session: SessionView, ctx: LiveContext): LiveCard | null {
  const last = lastOf(session.timelines);
  if (!last) return null;
  const expiresAt = windowEnd(last);
  const openGap = session.awayGaps.findLast((g) => g.end === null);
  // A turn that ended and then got a prompt closed its away gap: the session is Claude's again, a stop that is not end of turn reads as working too.
  const awaitsPrompt = last.stop === 'end_turn' && openGap !== undefined;
  const state: LiveState = ctx.now > expiresAt ? 'cold' : awaitsPrompt ? 'waiting' : 'working';
  const wake = wakeCostsOf(session);
  return {
    sessionId: session.id,
    project: session.project,
    projectPath: session.projectPath,
    title: session.title,
    startTs: session.startTs,
    forkedFrom: session.forkedFrom,
    state,
    awaitsPrompt,
    lastTs: last.ts,
    lastTokens: last.tokens,
    window: last.window,
    expiresAt,
    wake,
    recommendation: state === 'waiting' && wake && openGap ? recommend(last, wake, openGap.start, ctx) : null,
    notifyDue: openGap ? (ctx.notifyDue[session.id] ?? null) : null,
    statusLine: ctx.reports?.get(session.id) ?? null,
    runs: session.subagents.flatMap((run) => {
      const r = lastOf(run.timelines);
      return r ? [{ id: run.id, task: run.task, lastTs: r.ts, expiresAt: windowEnd(r) }] : [];
    }),
  };
}

/**
 * One card per live session, most recent first. A session is live when its transcript or a subagent run file
 * changed within the window of its last request; `activity` is the newest modification time per session id.
 */
export function buildLiveCards(sessions: SessionView[], activity: Record<string, number>, ctx: LiveContext): LiveCard[] {
  return sessions
    .flatMap((s) => {
      const card = buildCard(s, ctx);
      return card && (activity[s.id] ?? 0) >= ctx.now - WINDOW_MS[card.window] ? [card] : [];
    })
    .sort((a, b) => b.lastTs - a.lastTs);
}

/**
 * The cards of the sessions that are not in `live` and whose window has not been over for more than 30 minutes, the most recently cold first.
 * One that stopped counting as live a moment before its window ended is in it too, so no session is absent between being live and being just cold.
 */
export function buildJustColdCards(sessions: SessionView[], live: LiveCard[], ctx: LiveContext): LiveCard[] {
  const liveIds = new Set(live.map((c) => c.sessionId));
  return sessions
    .flatMap((s) => {
      const since = coldSince(s);
      const card = since !== null && ctx.now - since <= JUST_COLD_MS && !liveIds.has(s.id) ? buildCard(s, ctx) : null;
      return card ? [card] : [];
    })
    .sort((a, b) => b.expiresAt - a.expiresAt);
}

export function buildNotice(session: SessionView, at: number): Notice | null {
  const last = lastOf(session.timelines);
  return last ? { sessionId: session.id, title: session.title, project: session.project, startTs: session.startTs, at, expiresAt: windowEnd(last), wake: wakeCostsOf(session) } : null;
}

/**
 * The hook command: posts the session id alone to the local server, never the rest of Claude Code's hook payload (prompt text, folders),
 * gives up after a second and always exits 0 so a stopped server never blocks Claude Code. The id is held to a safe alphabet because it is
 * spliced into a JSON body and a shell word; a payload without one makes no request. The connect has its own quarter-second limit: on
 * Windows (Git Bash) a refused connect to 127.0.0.1 takes about 2 s, because the stack resends the SYN after the reset, and older curl
 * waits that out, so a stopped server would otherwise cost the whole second on every hook.
 */
const hookCommand = (port: number): string =>
  `id=$(sed -n 's/.*"session_id" *: *"\\([A-Za-z0-9_-][A-Za-z0-9_-]*\\)".*/\\1/p'); ` +
  `case "$id" in ?*) curl -s --connect-timeout 0.25 -m 1 -X POST -H 'content-type: application/json' -d '{"session_id":"'"$id"'"}' http://127.0.0.1:${port}/api/hook >/dev/null 2>&1;; esac; exit 0`;

/**
 * The same command for Windows PowerShell: the id is read from the parsed payload and held to the same alphabet (`\z`, because `$` also
 * matches before a trailing newline), and every failure, a stopped server included, ends in exit 0 with nothing printed. The request is sent
 * only after a connect to the port succeeds within a quarter second: a refused connect to 127.0.0.1 on Windows takes about 2 s (the SYN is
 * resent after the reset), and `-TimeoutSec` counts whole seconds, so without it a stopped server costs the whole second on every hook.
 */
const powerShellHookCommand = (port: number): string =>
  `try { $id = [string]([Console]::In.ReadToEnd() | ConvertFrom-Json).session_id; ` +
  `if ($id -match '^[A-Za-z0-9_-]+\\z') { $t = [Net.Sockets.TcpClient]::new(); if ($t.ConnectAsync('127.0.0.1', ${port}).Wait(250)) { $t.Dispose(); ` +
  `Invoke-RestMethod -Method Post -Uri http://127.0.0.1:${port}/api/hook -ContentType application/json -Body ('{"session_id":"' + $id + '"}') -TimeoutSec 1 -ErrorAction Stop | Out-Null } } } catch {}; exit 0`;

const snippetOf = (entry: object): string => JSON.stringify({ hooks: { Stop: entry, UserPromptSubmit: entry } }, null, 2);

/** The snippet to paste into Claude Code's settings; the tool never writes it there. */
export const hookSnippet = (port: number): string => snippetOf([{ hooks: [{ type: 'command', command: hookCommand(port) }] }]);

/** The snippet for Claude Code on native Windows, whose hook entry sets its shell to PowerShell. */
export const hookSnippetPowerShell = (port: number): string => snippetOf([{ hooks: [{ type: 'command', shell: 'powershell', command: powerShellHookCommand(port) }] }]);

/**
 * The status line command: a one-line `node -e` program, the same text for sh, Git Bash, PowerShell and cmd, because it holds no `$`, backtick,
 * double quote, `%` or backslash for any of them to rewrite inside the double quotes. It prints its line from the input alone, so the line is the
 * same with cachewise stopped, then posts the session id and `prompt_cache` as it came, whatever it holds, since the server reads what it can
 * (Behaviour 35), and nothing else of the input (the working folder and transcript path stay home). The connect has its own quarter-second
 * limit and the whole request a second, and every failure ends in exit 0: a refused connect to 127.0.0.1 takes about 2 s on Windows and the
 * status line runs on every update (docs/MISTAKES.md, windows-loopback-refused-connect-slow).
 */
const statusLineProgram = (port: number): string =>
  [
    "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{",
    "let i={};try{i=JSON.parse(d)||{}}catch(e){}",
    "const p=i.prompt_cache,o=typeof p=='object'&&p!==null&&!Array.isArray(p)?p:{},e=o.expires_at,t=typeof e=='number'?e*1000-Date.now():0;",
    "console.log(o.warm===false?'cache cold':o.warm===true&&typeof e=='number'?t<=0?'cache cold':t<60000?'cache warm, under 1 min left':'cache warm, '+Math.floor(t/60000)+' min left':'cache: no data yet');",
    "if(p===undefined||typeof i.session_id!='string')return;",
    `const q=require('http').request({host:'127.0.0.1',port:${port},path:'/api/statusline',method:'POST',agent:false,headers:{'content-type':'application/json'}},r=>r.resume());`,
    "const c=setTimeout(()=>q.destroy(),250);q.on('error',()=>clearTimeout(c));",
    "q.on('socket',s=>s.connecting?s.once('connect',()=>clearTimeout(c)):clearTimeout(c));",
    "setTimeout(()=>q.destroy(),1000).unref();",
    "q.end(JSON.stringify({session_id:i.session_id,prompt_cache:p}))",
    "}catch(e){}})",
  ].join('');

/** The `statusLine` entry to paste into Claude Code's settings; the tool never writes it there. */
export const statusLineSnippet = (port: number): string =>
  JSON.stringify({ statusLine: { type: 'command', command: `node -e "${statusLineProgram(port)}"` } }, null, 2);
