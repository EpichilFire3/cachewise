import type { ContinueSession } from '../core/continue';
import type { WakeCosts } from '../core/live';
import type { ModelPrice, Money } from '../core/pricing';
import type { ContinueResponse } from '../server/app';
import { HOUR, SEC, T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { elementAt, elementOf } from './theme';

// What GET /api/continue serves, for the tests of the Continue screen (ticket #75), and readers of its cards
// in markup. The costs are over a dollar, so they are written with two decimals (ledger Ruling R1).

export const NOW = T0 + 100 * HOUR;

/** A session id that must appear in no text, popover or title. */
export const ID = 'sess-cont-qx7';

const MODEL_NAME = 'model-quill';

/** $30 per million input tokens, verified, so a cost has no range. */
const PRICE: ModelPrice = {
  inputPerM: 30,
  outputPerM: 150,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: true,
};

const flat = (value: number): Money => ({ point: value, low: value, high: value });

export function wakeOf(tokens: number, now: number, cold: number): WakeCosts {
  return { tokens, model: MODEL_NAME, price: PRICE, now: flat(now), cold: flat(cold), penalty: flat(cold - now) };
}

/** Left 26 and a half hours ago with 500,000 tokens on a 1-hour window: $1.50 to wake warm, $30.00 cold. */
export const COLD: ContinueSession = {
  id: ID,
  project: 'orrery',
  projectPath: '/home/u/work/orrery',
  title: 'Lens study',
  startTs: NOW - 70 * HOUR,
  forkedFrom: null,
  lastTs: NOW - 26 * HOUR - 30 * MIN,
  window: '1h',
  expiresAt: NOW - 25 * HOUR - 30 * MIN,
  model: MODEL_NAME,
  tokens: { input: 12_345, read: 434_567, write: 53_088 },
  wake: wakeOf(500_000, 1.5, 30),
};

/** The same session with 3 minutes 12 seconds of its window left. */
export const WARM: ContinueSession = { ...COLD, lastTs: NOW - 57 * MIN + 12 * SEC, expiresAt: NOW + 3 * MIN + 12 * SEC };

/** The cold session on a model the price file does not hold. */
export const UNPRICED: ContinueSession = { ...COLD, wake: null };

export function responseOf(sessions: ContinueSession[]): ContinueResponse {
  return { logDir: '/logs', found: true, sessions };
}

function starts(markup: string, test: (openTag: string) => boolean): number[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].filter((m) => test(m[0])).map((m) => m.index ?? 0);
}

/** The markup of each element carrying the class, in document order. */
export function withClass(markup: string, name: string): string[] {
  return starts(markup, (tag) => elementOf(tag).classes.includes(name)).map((at) => elementAt(markup, at));
}

/** The markup of each card, in document order. */
export const cardsIn = (markup: string): string[] => withClass(markup, 'continue-card');

/** The markup of the first card. */
export function cardIn(markup: string): string {
  const [first] = cardsIn(markup);
  if (first === undefined) throw new Error('the screen shows no card');
  return first;
}

/** The titles the text holds, in the order it holds them. */
export function shownOrder(text: string, titles: string[]): string[] {
  return titles.filter((title) => text.includes(title)).sort((a, b) => text.indexOf(a) - text.indexOf(b));
}
