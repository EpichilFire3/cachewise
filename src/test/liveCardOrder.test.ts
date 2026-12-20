import { describe, expect, it } from 'vitest';
import { buildLiveCards, sortCards, type LiveCard as Card } from '../core/live';
import { humanPrompt, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec e6-live-card Behaviour 24 (ticket #81), without the Just went cold group, which is another ticket's: waiting and
// warm first, the window ending soonest first; then working, then cold, each the most recent request first. Every card
// is built at T0 from a session named by what it is.

const HOUR_WRITE: Usage = { write1h: 100_000 };
const MINUTES_WRITE: Usage = { write5m: 100_000 };

/** The card, at T0, of a session whose last request was `ago` before it. */
function cardOf(id: string, ago: number, usage: Usage, stop: string): Card {
  const view = liveSession([humanPrompt(T0 - ago - SEC), liveReq(`msg_${id}`, T0 - ago, usage, stop)], id);
  const [card] = buildLiveCards([view], { [id]: T0 - SEC }, ctxAt(T0));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

// The 5-minute window ends in 3 minutes, the 1-hour one in 50, although its request is the older.
const waitingSoon = cardOf('waiting-soon', 2 * MIN, MINUTES_WRITE, 'end_turn');
const waitingLater = cardOf('waiting-later', 10 * MIN, HOUR_WRITE, 'end_turn');
const workingNew = cardOf('working-new', MIN, HOUR_WRITE, 'tool_use');
const workingOld = cardOf('working-old', 20 * MIN, HOUR_WRITE, 'tool_use');
// The newer request's 5-minute window ended first, 25 minutes ago; the older one's 1-hour window 10 minutes ago.
const coldNew = cardOf('cold-new', 30 * MIN, MINUTES_WRITE, 'end_turn');
const coldOld = cardOf('cold-old', 70 * MIN, HOUR_WRITE, 'end_turn');

const ids = (cards: Card[]): string[] => cards.map((card) => card.sessionId);

describe('sortCards', () => {
  const rows: { name: string; cards: Card[]; now: number; order: string[] }[] = [
    { name: 'an older waiting session before a newer working one', cards: [workingNew, waitingLater], now: T0, order: ['waiting-later', 'working-new'] },
    { name: 'the waiting window that ends soonest first', cards: [waitingLater, waitingSoon], now: T0, order: ['waiting-soon', 'waiting-later'] },
    { name: 'the most recent working request first', cards: [workingOld, workingNew], now: T0, order: ['working-new', 'working-old'] },
    { name: 'the most recent cold request first', cards: [coldOld, coldNew], now: T0, order: ['cold-new', 'cold-old'] },
    {
      name: 'waiting, then working, then cold',
      cards: [coldOld, workingOld, waitingLater, coldNew, workingNew, waitingSoon],
      now: T0,
      order: ['waiting-soon', 'waiting-later', 'working-new', 'working-old', 'cold-new', 'cold-old'],
    },
    // The tab's clock is past the 5-minute window the card was built in.
    { name: 'a waiting card that has gone cold since after a working one', cards: [waitingSoon, workingOld], now: T0 + 4 * MIN, order: ['working-old', 'waiting-soon'] },
    { name: 'no cards', cards: [], now: T0, order: [] },
  ];

  it.each(rows)('puts $name', ({ cards, now, order }) => {
    expect(ids(sortCards(cards, now))).toEqual(order);
  });
});
