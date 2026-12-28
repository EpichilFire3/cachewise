// Pure: the Continue screen's card model, sort and wording from sessions and a time, never the clock or the disk (spec Behaviour 5 to 14).
import { MINUTE } from './keepWarm';
import { lastOf, wakeCostsOfRequest, windowEnd, type WakeCosts } from './live';
import type { Mark } from './marks';
import type { Window } from './pricing';
import type { ForkSource, SessionView } from './sessions';

/** What one session's card is drawn from: the session's names, and the facts of its own last request. */
export interface ContinueSession {
  id: string;
  project: string;
  /** The project's working folder; null: the log records none. */
  projectPath: string | null;
  title: string | null;
  startTs: number | null;
  forkedFrom: ForkSource | null;
  /** The session ran in the VS Code extension; absent otherwise. */
  isVsCode?: true;
  /** The session's own last request, which a subagent's never replaces. */
  lastTs: number;
  window: Window;
  expiresAt: number;
  /** The model as the log names it. */
  model: string;
  /** The input side of the last request; the context size is their sum. */
  tokens: { input: number; read: number; write: number };
  /** null: the model has no price-file entry. */
  wake: WakeCosts | null;
  /** What the person set on the session; absent when nothing is set. */
  marks?: Mark;
}

/** The card of a session with at least one request of its own; null for one with none, which a subagent-only session is. */
export function continueSessionOf(session: SessionView): ContinueSession | null {
  const last = lastOf(session.timelines);
  if (!last) return null;
  const { input, read, write5m, write1h, writeUnsplit } = last.tokens;
  return {
    id: session.id,
    project: session.project,
    projectPath: session.projectPath,
    title: session.title,
    startTs: session.startTs,
    forkedFrom: session.forkedFrom,
    ...(session.isVsCode && { isVsCode: true as const }),
    lastTs: last.ts,
    window: last.window,
    expiresAt: windowEnd(last),
    model: last.model,
    tokens: { input, read, write: write5m + write1h + writeUnsplit },
    wake: wakeCostsOfRequest(last, session.prices),
  };
}

/** Every input token of the last request: uncached input, cache reads and cache writes. */
export const contextOf = ({ tokens }: Pick<ContinueSession, 'tokens'>): number => tokens.input + tokens.read + tokens.write;

/** The cache window of the last request is still open; its last instant counts, as everywhere (isColdAt). */
export const isWarmAt = (s: Pick<ContinueSession, 'expiresAt'>, now: number): boolean => now <= s.expiresAt;

const HOUR = 60 * MINUTE;

/** A session whose own last request is this old, and which is not pinned, is idle. */
const STALE_MS = 48 * HOUR;

type Marked = Pick<ContinueSession, 'marks'>;
export const isPinned = (s: Marked): boolean => s.marks?.pinned === true;
export const isDropped = (s: Marked): boolean => s.marks?.droppedAt !== undefined;
export const isStaleAt = (s: Marked & Pick<ContinueSession, 'lastTs'>, now: number): boolean => !isPinned(s) && now - s.lastTs >= STALE_MS;

/** How long ago the person left: whole units rounded down, "just now" under a minute, minutes under an hour, hours under 48 of them, then days. */
export function ageOf(ms: number): string {
  if (ms < MINUTE) return 'just now';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min ago`;
  if (ms < 48 * HOUR) return `${Math.floor(ms / HOUR)} h ago`;
  return `${Math.floor(ms / (24 * HOUR))} days ago`;
}

export const SORTS = [
  { id: 'recent', label: 'Most recent' },
  { id: 'wake', label: 'Re-read cost' },
  { id: 'context', label: 'Context size' },
] as const;
export type ContinueSort = (typeof SORTS)[number]['id'];

/** The price of waking now when warm and when cold otherwise; null for a model with no price, which sorts after every priced one. */
const wakePrice = (s: ContinueSession, now: number): number | null => (s.wake ? (isWarmAt(s, now) ? s.wake.now.point : s.wake.cold.point) : null);

/** Pinned sessions first under every choice, then the largest first by the chosen key, a tie going to the newer request; "Most recent" is the newest last request first. A new array: the input is not touched. */
export function sortSessions(sessions: ContinueSession[], sort: ContinueSort, now: number): ContinueSession[] {
  const byRecent = (a: ContinueSession, b: ContinueSession): number => b.lastTs - a.lastTs;
  const byKey = (key: (s: ContinueSession) => number | null) => (a: ContinueSession, b: ContinueSession): number => {
    const [x, y] = [key(a), key(b)];
    if (x === y) return byRecent(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return y - x;
  };
  const compare = sort === 'recent' ? byRecent : sort === 'wake' ? byKey((s) => wakePrice(s, now)) : byKey(contextOf);
  return [...sessions].sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)) || compare(a, b));
}

/** The filter chips of Pick up, in the order a session is counted: it goes under the first that fits, Archived, Idle, Warm, then Cold. */
export const CHIPS = [
  { id: 'warm', label: 'Warm' },
  { id: 'cold', label: 'Cold' },
  { id: 'idle', label: 'Idle' },
  { id: 'archived', label: 'Archived' },
] as const;
export type Chip = (typeof CHIPS)[number]['id'];

/** A working session counts as Warm, whatever its last request's window says. */
export function chipOf(s: ContinueSession, now: number, isWorking: boolean): Chip {
  if (isDropped(s)) return 'archived';
  if (isStaleAt(s, now)) return 'idle';
  return isWorking || isWarmAt(s, now) ? 'warm' : 'cold';
}

/** Where a person uses Claude Code, which shapes how a session is reopened. */
export const CLIENTS = [
  { id: 'terminal', label: 'Terminal' },
  { id: 'vscode', label: 'VS Code' },
  { id: 'app', label: 'Claude app' },
] as const;
export type Client = (typeof CLIENTS)[number]['id'];

/** The client before the person has chosen one: that of the session with the newest request. */
export function firstClient(sessions: ContinueSession[]): Client {
  const latest = sessions.reduce<ContinueSession | undefined>((a, b) => (a && a.lastTs >= b.lastTs ? a : b), undefined);
  return latest?.isVsCode ? 'vscode' : 'terminal';
}

/** The characters a session id may hold for `claude --resume <id>` to be safe to paste into a terminal: a transcript's file name is foreign text. */
export const SAFE_SESSION_ID = /^[A-Za-z0-9_-]+$/;

/** null: an id a terminal could act on has no command. */
export const resumeCommandOf = (id: string): string | null => (SAFE_SESSION_ID.test(id) ? `claude --resume ${id}` : null);

/** The VS Code extension's own address for a session; null for an id with no resume command either. */
export const vsCodeAddressOf = (id: string): string | null => (SAFE_SESSION_ID.test(id) ? `vscode://anthropic.claude-code/open?session=${id}` : null);
