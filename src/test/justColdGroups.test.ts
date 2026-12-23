import { describe, expect, it } from 'vitest';
import { buildJustColdCards, buildLiveCards, ENDING_MS, groupCards, isEnding, lastShare, pendingFuse, type LiveCard as Card } from '../core/live';
import type { SessionView } from '../core/sessions';
import { humanPrompt, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec e6-live-card Behaviour 19, 20, 24, 25, 27, Failure 33, 34, 37 and 39 (ticket #82): the group "Just went
// cold", the 30-minute rule and the notify fuse, through the core functions the tab and the server share.
// Session x waits since T0 on a 1-hour window, which ends at T0 + 60 min; y waits since T0 + 10 min, its window
// ending at T0 + 70 min. Every time below is an offset from T0.

const HOUR_WRITE: Usage = { write1h: 100_000 };
const MINUTES_WRITE: Usage = { write5m: 100_000 };

const END_X = T0 + 60 * MIN;

function viewOf(id: string, at: number, usage: Usage = HOUR_WRITE, runs: string[][] = []): SessionView {
  return liveSession([humanPrompt(at - SEC), liveReq(`msg_${id}`, at, usage, 'end_turn')], id, runs);
}

/** The live card of the session as the server built it at `at`, its file changed a second before. */
function liveCardOf(view: SessionView, at: number): Card {
  const [card] = buildLiveCards([view], { [view.id]: at - SEC }, ctxAt(at));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

const viewX = viewOf('x', T0);
const viewY = viewOf('y', T0 + 10 * MIN);

/** x as a live card, built two minutes after its last request. */
const liveX = liveCardOf(viewX, T0 + 2 * MIN);
/** x as the just-cold list holds it, built a minute after its window ended. */
const coldX: Card = { ...liveX, state: 'cold' };
const coldY: Card = { ...liveCardOf(viewY, T0 + 12 * MIN), state: 'cold' };

/** x after a new request at T0 + 65 min, a live card again. */
const againX = liveCardOf(
  liveSession(
    [humanPrompt(T0 - SEC), liveReq('msg_x1', T0, HOUR_WRITE, 'end_turn'), humanPrompt(T0 + 65 * MIN - SEC), liveReq('msg_x2', T0 + 65 * MIN, HOUR_WRITE, 'end_turn')],
    'x',
  ),
  T0 + 66 * MIN,
);

/** p's own 5-minute window ended at T0 + 5 min; its subagent run, at T0 + 2 min on a 1-hour window, stays warm until T0 + 62 min. */
const coldP: Card = {
  ...liveCardOf(viewOf('p', T0, MINUTES_WRITE, [[liveReq('msg_run', T0 + 2 * MIN, HOUR_WRITE, 'end_turn')]]), T0 + 3 * MIN),
  state: 'cold',
};

const ids = (cards: Card[]): string[] => cards.map((card) => card.sessionId);

describe('groupCards', () => {
  const rows: { name: string; cards: Card[]; justCold: Card[]; madeAt: number; now: number; above: string[]; group: string[] }[] = [
    { name: 'a live card whose window has not ended above the group', cards: [liveX], justCold: [], madeAt: T0 + 2 * MIN, now: T0 + 30 * MIN, above: ['x'], group: [] },
    // Behaviour 25 and Failure 38: the server's list still holds it; the tab's clock says its window ended a second ago.
    { name: 'a live card whose window ended a second ago, in the group', cards: [liveX], justCold: [], madeAt: END_X - SEC, now: END_X + SEC, above: [], group: ['x'] },
    { name: 'a just-cold card a minute after its window ended, in the group', cards: [], justCold: [coldX], madeAt: END_X + MIN, now: END_X + MIN, above: [], group: ['x'] },
    { name: 'a just-cold card 29 minutes after, in the group', cards: [], justCold: [coldX], madeAt: END_X + MIN, now: END_X + 29 * MIN, above: [], group: ['x'] },
    { name: 'a just-cold card exactly 30 minutes after, in the group', cards: [], justCold: [coldX], madeAt: END_X + MIN, now: END_X + 30 * MIN, above: [], group: ['x'] },
    { name: 'a just-cold card 30 minutes and 1 second after, nowhere', cards: [], justCold: [coldX], madeAt: END_X + MIN, now: END_X + 30 * MIN + SEC, above: [], group: [] },
    // Failure 34: the server stopped; its last list was made before the 30 minutes were over.
    { name: 'a live card from a list made before the 30 minutes were over, nowhere after them', cards: [liveX], justCold: [], madeAt: END_X - SEC, now: END_X + 30 * MIN + SEC, above: [], group: [] },
    // Behaviour 24, second case: its file changed long after it went cold, and a list made after the 30 minutes still has it.
    { name: 'a live card from a list made after the 30 minutes, above the group', cards: [liveX], justCold: [], madeAt: END_X + 31 * MIN, now: END_X + 40 * MIN, above: ['x'], group: [] },
    // Behaviour 24, first case, and 25.
    { name: 'a cold card whose subagent run is still warm, above the group', cards: [], justCold: [coldP], madeAt: T0 + 10 * MIN, now: T0 + 10 * MIN, above: ['p'], group: [] },
    // Behaviour 27 and Failure 37: the new request's card is drawn once, as a live card.
    { name: 'a session in both lists after a new request, once above the group', cards: [againX], justCold: [coldX], madeAt: T0 + 66 * MIN, now: T0 + 66 * MIN, above: ['x'], group: [] },
    // Failure 33: it stopped counting as live a moment before its window ended and is drawn by its state until then.
    { name: 'a just-cold card still warm, above the group', cards: [], justCold: [liveX], madeAt: END_X - 2 * SEC, now: END_X - SEC, above: ['x'], group: [] },
    { name: 'no cards', cards: [], justCold: [], madeAt: T0, now: T0, above: [], group: [] },
  ];

  it.each(rows)('draws $name', ({ cards, justCold, madeAt, now, above, group }) => {
    const drawn = groupCards({ cards, justCold, now: madeAt }, now);

    expect({ above: ids(drawn.above), group: ids(drawn.group) }).toEqual({ above, group });
  });

  // x went cold at T0 + 60 min, y at T0 + 70 min.
  it('orders the group the most recently cold first', () => {
    const drawn = groupCards({ cards: [], justCold: [coldX, coldY], now: T0 + 75 * MIN }, T0 + 75 * MIN);

    expect(ids(drawn.group)).toEqual(['y', 'x']);
  });
});

describe('buildJustColdCards', () => {
  const rows: { name: string; live: Card[]; now: number; listed: string[] }[] = [
    { name: 'a session a minute after its window ended', live: [], now: END_X + MIN, listed: ['x'] },
    { name: 'a session 29 minutes after its window ended', live: [], now: END_X + 29 * MIN, listed: ['x'] },
    { name: 'a session exactly 30 minutes after its window ended', live: [], now: END_X + 30 * MIN, listed: ['x'] },
    { name: 'no session 30 minutes and 1 second after its window ended', live: [], now: END_X + 30 * MIN + SEC, listed: [] },
    { name: 'no session that is in the live list', live: [liveX], now: END_X + MIN, listed: [] },
    // Failure 33: it stopped counting as live a moment before its window ended.
    { name: 'a session not live whose window has not ended yet', live: [], now: END_X - SEC, listed: ['x'] },
  ];

  it.each(rows)('lists $name', ({ live, now, listed }) => {
    expect(ids(buildJustColdCards([viewX], live, ctxAt(now)))).toEqual(listed);
  });

  it('lists the most recently cold first', () => {
    expect(ids(buildJustColdCards([viewX, viewY], [], ctxAt(T0 + 75 * MIN)))).toEqual(['y', 'x']);
  });

  // L1 constraint: each just-cold session has the same shape as a live card.
  it("gives each card the session's last request and window", () => {
    const [card] = buildJustColdCards([viewX], [], ctxAt(END_X + MIN));

    expect({ id: card?.sessionId, lastTs: card?.lastTs, window: card?.window, expiresAt: card?.expiresAt, state: card?.state }).toEqual({
      id: 'x',
      lastTs: T0,
      window: '1h',
      expiresAt: END_X,
      state: 'cold',
    });
  });
});

// Behaviour 22: the motion plays over about a second after the window ends, once, at the moment the window ends; a
// session already cold when the page opened shows none. Behaviour 36: at the exact instant a window ends the session is
// still warm, so nothing is ending then.
describe('isEnding', () => {
  const rows: { name: string; now: number; ending: boolean }[] = [
    { name: 'not before the window ends', now: END_X - SEC, ending: false },
    { name: 'not at the instant the window ends', now: END_X, ending: false },
    { name: 'just after the window ends', now: END_X + 1, ending: true },
    // The clock ticks once a second, so one tick always lands in the second after the end.
    { name: 'a second after the window ended', now: END_X + SEC, ending: true },
    { name: 'ENDING_MS after the window ended', now: END_X + ENDING_MS, ending: true },
    { name: 'not a millisecond after ENDING_MS', now: END_X + ENDING_MS + 1, ending: false },
    { name: 'not a minute after the window ended, as on a page opened on a cold session', now: END_X + MIN, ending: false },
  ];

  it.each(rows)('is $ending for $name', ({ now, ending }) => {
    expect(isEnding(liveX, now)).toBe(ending);
  });

  it('plays for about a second, not for several', () => {
    expect(isEnding(liveX, END_X + 10 * SEC)).toBe(false);
  });
});

// Behaviour 22: the last of the meter's fill drains to nothing; the fill left a second before the end is the share of
// the window still left then: 1 second of 3600 on a 1-hour window, 1 second of 300 on a 5-minute one.
describe('lastShare', () => {
  const fiveMinutes = liveCardOf(viewOf('m', T0, MINUTES_WRITE), T0 + MIN);
  const rows: { name: string; card: Card; share: number }[] = [
    { name: 'a 1-hour window', card: liveX, share: 1 / 3600 },
    { name: 'a 1-hour window of a request made 10 minutes later', card: liveCardOf(viewY, T0 + 12 * MIN), share: 1 / 3600 },
    { name: 'a 5-minute window', card: fiveMinutes, share: 1 / 300 },
  ];

  it.each(rows)('is the share left a second before the end of $name', ({ card, share }) => {
    expect(lastShare(card)).toBeCloseTo(share, 9);
  });
});

describe('pendingFuse', () => {
  // x's last request was at T0; the notify is due at T0 + 8 min unless the row says otherwise.
  const DUE = T0 + 8 * MIN;
  const share = (value: number): unknown => expect.closeTo(value, 9);
  const rows: { name: string; notifyDue: number | null; now: number; fuse: { due: number; share: unknown } | null }[] = [
    { name: 'a full line at the last request', notifyDue: DUE, now: T0, fuse: { due: DUE, share: share(1) } },
    { name: 'a half line halfway to the notify', notifyDue: DUE, now: T0 + 4 * MIN, fuse: { due: DUE, share: share(0.5) } },
    { name: 'one second of 480 a second before the notify', notifyDue: DUE, now: DUE - SEC, fuse: { due: DUE, share: share(1 / 480) } },
    { name: 'no fuse at the notify time', notifyDue: DUE, now: DUE, fuse: null },
    { name: 'no fuse after the notify time', notifyDue: DUE, now: DUE + MIN, fuse: null },
    { name: 'no fuse with none pending', notifyDue: null, now: T0 + 4 * MIN, fuse: null },
    // Failure 39.
    { name: 'no fuse for a notify due at the last request', notifyDue: T0, now: T0, fuse: null },
    { name: 'no fuse for a notify due before the last request', notifyDue: T0 - MIN, now: T0 + SEC, fuse: null },
  ];

  it.each(rows)('gives $name', ({ notifyDue, now, fuse }) => {
    const got = pendingFuse({ ...liveX, notifyDue }, now);

    expect(got).toEqual(fuse);
  });
});
