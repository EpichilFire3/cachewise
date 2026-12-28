// Pure: the Continue screen's card model, sort and wording from sessions and a time, never the clock or the disk (spec Behaviour 5 to 14).
import type { Money } from './pricing';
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

/** A session whose own last request is this old, and which is not pinned, is stale (Behaviour 22). */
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
  { id: 'wake', label: 'Wake cost' },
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

/**
 * The list and the Stale shelf, each in the chosen order. A dropped session is left out unless `held` names it: the screen draws its undo line where the card was.
 */
export function groupSessions(sessions: ContinueSession[], sort: ContinueSort, now: number, held: ReadonlySet<string>): { list: ContinueSession[]; shelf: ContinueSession[] } {
  const sorted = sortSessions(sessions.filter((s) => !isDropped(s) || held.has(s.id)), sort, now);
  return { list: sorted.filter((s) => !isStaleAt(s, now)), shelf: sorted.filter((s) => isStaleAt(s, now)) };
}

/** A piece of the wake sentence: words, the cost statement it opens with, or a later cost of the same tokens, which names no count again. */
export type WakePart = string | { tokens: number; cost: Money | null } | { cost: Money | null };

/** The sentence that says what waking the session costs, warm or cold. */
export function wakeParts(s: ContinueSession, now: number): WakePart[] {
  const tokens = contextOf(s);
  const cold = s.wake?.cold ?? null;
  if (!isWarmAt(s, now)) return ['Not saved: a hosted session cannot be saved. Waking it re-reads ', { tokens, cost: cold }, '.'];
  return ['Still warm: waking it now re-reads ', { tokens, cost: s.wake?.now ?? null }, ' from the cache. Once cold, it costs ', { cost: cold }, '. If it is still open in a terminal, go back to that one.'];
}

/** The characters a session id may hold for `claude --resume <id>` to be safe to paste into a terminal: a transcript's file name is foreign text. */
export const SAFE_SESSION_ID = /^[A-Za-z0-9_-]+$/;

/** What Copy puts on the clipboard: the resume command, or for an id a terminal could act on, the id alone. */
export const copyTextOf = (id: string): string => (SAFE_SESSION_ID.test(id) ? `claude --resume ${id}` : id);
