import { describe, expect, it } from 'vitest';
import { buildLiveCards, type Gate } from '../core/live';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN, times } from './replayFixtures';

// Spec Behaviour 57 (Addendum 2, card states left as built): a card whose last request stopped for any
// reason other than end of turn (tool use, max tokens or another stop reason) reads "agent working";
// "cold since" applies to either once the last request is older than its window (1 hour here). Spec L1
// Behaviour 6 (ticket #81): an ended turn the person has since sent a prompt to reads as working.

describe('card states as built', () => {
  const rows: { name: string; stop: string; age: number; state: string }[] = [
    { name: 'a request that stopped at max tokens 2 minutes ago', stop: 'max_tokens', age: 2 * MIN, state: 'working' },
    { name: 'a request that stopped at a stop sequence 2 minutes ago', stop: 'stop_sequence', age: 2 * MIN, state: 'working' },
    { name: 'a tool use 61 minutes ago', stop: 'tool_use', age: 61 * MIN, state: 'cold' },
  ];

  it.each(rows)('reads $state for $name', ({ stop, age, state }) => {
    const now = T0 + age;
    const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, WAKE_1H, stop)]);

    const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now));

    expect(card?.state).toBe(state);
  });

  // A human prompt after the end of turn closes its away gap; the gate holds enough breaks to advise if asked.
  it('reads working with no recommendation on a card whose away gap a human prompt closed', () => {
    const history = [...times(3, 10 * MIN), ...times(37, 10 * HOUR)];
    const gate: Gate = { history, closed: history.length };
    const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn'), humanPrompt(T0 + 30 * SEC)]);

    const [card] = buildLiveCards([view], { 'sess-1': T0 + 30 * SEC }, ctxAt(T0 + 2 * MIN, gate));

    expect({ state: card?.state, recommendation: card?.recommendation }).toEqual({ state: 'working', recommendation: null });
  });
});
