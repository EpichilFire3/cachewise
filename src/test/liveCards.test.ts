import { describe, expect, it } from 'vitest';
import { buildLiveCards } from '../core/live';
import { humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec Behaviour 23 and 24, and spec L1 Behaviour 6, through buildLiveCards. Requirement 9: a request's window is the
// TTL of its cache writes, the shorter when both, inherited from the latest earlier writer when it
// wrote nothing, 1 hour with none.

describe('buildLiveCards', () => {
  it('reads agent working with 58 minutes left two minutes after a tool-use request that wrote 1-hour cache tokens', () => {
    const now = T0 + 2 * MIN;
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'tool_use')]);

    const [card] = buildLiveCards([view], { 'sess-1': T0 }, ctxAt(now));

    expect({ state: card?.state, window: card?.window, left: (card?.expiresAt ?? 0) - now }).toEqual({
      state: 'working',
      window: '1h',
      left: 58 * MIN,
    });
  });

  // Behaviour 24. The transcript last changed 1 minute before now, so every row is live.
  const stateRows: { name: string; stop: string; age: number; state: string }[] = [
    { name: 'a tool use 2 minutes ago', stop: 'tool_use', age: 2 * MIN, state: 'working' },
    { name: 'an end of turn 2 minutes ago', stop: 'end_turn', age: 2 * MIN, state: 'waiting' },
    { name: 'an end of turn exactly 60 minutes ago, not older than its window', stop: 'end_turn', age: 60 * MIN, state: 'waiting' },
    { name: 'an end of turn 60 minutes and 1 second ago', stop: 'end_turn', age: 60 * MIN + SEC, state: 'cold' },
  ];

  it.each(stateRows)('reads $state for $name', ({ stop, age, state }) => {
    const now = T0 + age;
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, stop)]);

    const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now));

    expect(card?.state).toBe(state);
  });

  // Spec L1 Behaviour 6 (ticket #81): an ended turn the person has since sent a prompt to reads as working while its window lasts.
  const afterRows: { name: string; stop: string; state: string }[] = [
    { name: 'a human prompt followed an end of turn', stop: 'end_turn', state: 'working' },
    { name: 'a human prompt followed a tool use', stop: 'tool_use', state: 'working' },
  ];

  it.each(afterRows)('reads $state when $name', ({ stop, state }) => {
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, stop), humanPrompt(T0 + 30 * SEC)]);

    const [card] = buildLiveCards([view], { 'sess-1': T0 + 30 * SEC }, ctxAt(T0 + 2 * MIN));

    expect(card?.state).toBe(state);
  });

  // Behaviour 24 with requirement 9: the countdown runs from the last request to the end of its window.
  const L = T0;
  const windowRows: { name: string; lines: string[]; window: string; expiresAt: number }[] = [
    { name: 'a 1-hour write', lines: [liveReq('msg_1', L, { write1h: 10_000 })], window: '1h', expiresAt: L + 60 * MIN },
    { name: 'a 5-minute write', lines: [liveReq('msg_1', L, { write5m: 10_000 })], window: '5m', expiresAt: L + 5 * MIN },
    {
      name: 'a request that wrote both, the shorter',
      lines: [liveReq('msg_1', L, { write5m: 10_000, write1h: 10_000 })],
      window: '5m',
      expiresAt: L + 5 * MIN,
    },
    {
      name: 'a request that wrote nothing after a 5-minute writer',
      lines: [liveReq('msg_0', L - 2 * MIN, { write5m: 10_000 }), liveReq('msg_1', L, { read: 10_000 })],
      window: '5m',
      expiresAt: L + 5 * MIN,
    },
    {
      name: 'a request that wrote nothing with no earlier writer',
      lines: [liveReq('msg_1', L, { input: 500, read: 10_000 })],
      window: '1h',
      expiresAt: L + 60 * MIN,
    },
  ];

  it.each(windowRows)('counts down to the end of the $window window of $name', ({ lines, window, expiresAt }) => {
    const view = liveSession([humanPrompt(L - 3 * MIN), ...lines]);

    const [card] = buildLiveCards([view], { 'sess-1': L }, ctxAt(L + MIN));

    expect({ window: card?.window, expiresAt: card?.expiresAt }).toEqual({ window, expiresAt });
  });

  // Behaviour 23: live when the transcript changed within the window of its last request.
  const liveRows: { window: string; age: string; usage: { write1h?: number; write5m?: number }; ageMs: number; ids: string[] }[] = [
    { window: '1-hour', age: '59 minutes', usage: { write1h: 10_000 }, ageMs: 59 * MIN, ids: ['sess-1'] },
    { window: '1-hour', age: '61 minutes', usage: { write1h: 10_000 }, ageMs: 61 * MIN, ids: [] },
    { window: '5-minute', age: '4 minutes', usage: { write5m: 10_000 }, ageMs: 4 * MIN, ids: ['sess-1'] },
    { window: '5-minute', age: '6 minutes', usage: { write5m: 10_000 }, ageMs: 6 * MIN, ids: [] },
  ];

  it.each(liveRows)('shows cards $ids when the transcript of a $window request changed $age ago', ({ usage, ageMs, ids }) => {
    const changed = T0 - ageMs;
    const view = liveSession([humanPrompt(changed - SEC), liveReq('msg_1', changed, usage)]);

    const cards = buildLiveCards([view], { 'sess-1': changed }, ctxAt(T0));

    expect(cards.map((c) => c.sessionId)).toEqual(ids);
  });

  it('shows no card with no session', () => {
    expect(buildLiveCards([], {}, ctxAt(T0))).toEqual([]);
  });

  it('orders the cards most recent first', () => {
    const older = liveSession([liveReq('msg_a', T0 - 10 * MIN, { write1h: 10_000 })], 'sess-a');
    const newer = liveSession([liveReq('msg_b', T0 - 2 * MIN, { write1h: 10_000 })], 'sess-b');

    const cards = buildLiveCards([older, newer], { 'sess-a': T0 - 10 * MIN, 'sess-b': T0 - 2 * MIN }, ctxAt(T0));

    expect(cards.map((c) => c.sessionId)).toEqual(['sess-b', 'sess-a']);
  });

  it('shows a subagent run inside its parent session card', () => {
    const view = liveSession([liveReq('msg_1', T0 - 3 * MIN, { write1h: 10_000 })], 'sess-1', [
      [liveReq('msg_a', T0 - 2 * MIN, { write1h: 5_000 })],
    ]);

    const cards = buildLiveCards([view], { 'sess-1': T0 - 2 * MIN }, ctxAt(T0));

    expect({ cards: cards.map((c) => c.sessionId), runs: cards[0]?.runs.map((r) => r.id) }).toEqual({
      cards: ['sess-1'],
      runs: ['agent-0'],
    });
  });

  // Behaviour 24 and 30: a waiting card shows the pending hook, when there is one.
  const notifyRows: { name: string; notifyDue: Record<string, number>; expected: number | null }[] = [
    { name: 'pending', notifyDue: { 'sess-1': T0 + 8 * MIN }, expected: T0 + 8 * MIN },
    { name: 'none pending', notifyDue: {}, expected: null },
  ];

  it.each(notifyRows)('carries the pending notify due time: $name', ({ notifyDue, expected }) => {
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);

    const [card] = buildLiveCards([view], { 'sess-1': T0 }, ctxAt(T0 + 2 * MIN, notifyDue));

    expect(card?.notifyDue).toBe(expected);
  });
});
