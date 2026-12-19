import { describe, expect, it } from 'vitest';
import type { SessionView } from '../core/sessions';
import { weekOf } from '../core/week';
import { compaction, HOUR, humanPrompt, SEC, T0, taskNotification, toolResult } from './jsonl';
import { MIN } from './replayFixtures';
import { coldReturn, copiedInto, DEAR_MODEL, leaving, reply, UNPRICED_MODEL, WEEK, weekSession } from './weekFixtures';

// Spec e3-landing-and-setup Behaviour 19 (what a return is, and the 7 x 24 hours with both ends), 20 (a cold
// return), 22 (the costliest), Failure 39 (no price) and 40 (no request, wakeups, compactions), over the pure
// function weekOf. At $1 per million, 100,000 tokens written again for 5 minutes cost 0.125 - 0.01 = 0.115 extra.

/** When the person comes back in coldReturn's default. */
const BACK = T0 + 30 * MIN;
const NOW = T0 + 2 * HOUR;

describe('the period', () => {
  const rows: { what: string; now: number; returns: number }[] = [
    { what: 'exactly 7 days before', now: BACK + WEEK, returns: 1 },
    { what: 'a millisecond more than 7 days before', now: BACK + WEEK + 1, returns: 0 },
    { what: 'at the present time', now: BACK, returns: 1 },
    { what: 'a millisecond after the present time', now: BACK - 1, returns: 0 },
  ];

  it.each(rows)('counts $returns when the prompt came $what', ({ now, returns }) => {
    expect(weekOf([weekSession(coldReturn())], now).returns).toBe(returns);
  });
});

describe('what is a return', () => {
  it('counts none from a subagent run', () => {
    const session = weekSession([humanPrompt(T0 - SEC), reply('msg_own', T0, { write5m: 100_000 }, undefined, 'tool_use')], 'sess-1', [coldReturn()]);

    expect(weekOf([session], NOW)).toMatchObject({ returns: 0, cold: 0 });
  });

  it('counts a prompt a fork copied once, for its source', () => {
    const source = weekSession(coldReturn(), 'source-1');
    const fork = weekSession([...copiedInto('fork-1', 'source-1', coldReturn()), humanPrompt(T0 + HOUR), reply('msg_fork', T0 + HOUR + SEC, { read: 100_000 })], 'fork-1');

    expect(weekOf([source, fork], NOW)).toMatchObject({ returns: 1, cold: 1 });
  });

  it('counts each return of a session that has two', () => {
    const second = T0 + 33 * MIN;
    const session = weekSession([...coldReturn(), humanPrompt(second), reply('msg_again', second + SEC, { read: 100_000 })]);

    expect(weekOf([session], NOW)).toMatchObject({ returns: 2, cold: 1 });
  });
});

describe('a cold return', () => {
  it('gives the whole week for one cold return', () => {
    const session = weekSession(coldReturn());

    expect(weekOf([session], NOW)).toEqual({
      from: NOW - 604_800_000,
      to: NOW,
      sessions: 1,
      returns: 1,
      cold: 1,
      tokens: 100_000,
      pricedTokens: 100_000,
      extra: { point: expect.closeTo(0.115, 9), low: expect.closeTo(0.115, 9), high: expect.closeTo(0.115, 9) },
      unpriced: 0,
      costliest: {
        sessionId: 'sess-1',
        title: null,
        project: session.project,
        startTs: T0,
        at: BACK,
        awayMs: 30 * MIN,
        tokens: 100_000,
        extra: { point: expect.closeTo(0.115, 9), low: expect.closeTo(0.115, 9), high: expect.closeTo(0.115, 9) },
      },
    });
  });

  // Each has one return. The 5-minute window ran out in every case but the two that say otherwise.
  const rows: { what: string; lines: string[]; cold: number; tokens: number }[] = [
    { what: 'a return inside the window', lines: [...leaving(), humanPrompt(T0 + 3 * MIN), reply('msg_back', T0 + 3 * MIN + SEC, { read: 100_000 })], cold: 0, tokens: 0 },
    { what: 'a long gap whose first request still read the cache', lines: [...leaving(), humanPrompt(BACK), reply('msg_back', BACK + SEC, { read: 100_000 })], cold: 0, tokens: 0 },
    {
      what: 'a model switch inside the window',
      lines: [...leaving(), humanPrompt(T0 + 3 * MIN), reply('msg_back', T0 + 3 * MIN + SEC, { write5m: 100_000 }, DEAR_MODEL)],
      cold: 0,
      tokens: 0,
    },
    {
      what: 'a warm first request and an expiry rewrite later in the turn',
      lines: [
        ...leaving(),
        humanPrompt(T0 + 3 * MIN),
        reply('msg_back', T0 + 3 * MIN + SEC, { read: 100_000 }, undefined, 'tool_use'),
        toolResult(T0 + 20 * MIN - SEC, 'toolu_slow'),
        reply('msg_later', T0 + 20 * MIN, { write5m: 100_000 }),
      ],
      cold: 0,
      tokens: 0,
    },
    { what: 'a prompt that got no request', lines: [...leaving(), humanPrompt(BACK)], cold: 0, tokens: 0 },
    {
      what: 'a wakeup that rewrote the cache just before the person came back',
      lines: [
        ...leaving(),
        taskNotification(BACK, 'toolu_x'),
        reply('msg_wake', BACK + SEC, { write5m: 100_000 }),
        humanPrompt(BACK + 2 * MIN),
        reply('msg_back', BACK + 2 * MIN + SEC, { read: 100_000 }),
      ],
      cold: 0,
      tokens: 0,
    },
    {
      what: 'a wakeup long before the person came back',
      lines: [
        ...leaving(),
        taskNotification(BACK, 'toolu_x'),
        reply('msg_wake', BACK + SEC, { write5m: 100_000 }),
        humanPrompt(BACK + 20 * MIN),
        reply('msg_back', BACK + 20 * MIN + SEC, { write5m: 100_000 }),
      ],
      cold: 1,
      tokens: 100_000,
    },
    {
      what: 'a compaction while the person was away',
      lines: [...leaving(), compaction(T0 + SEC), humanPrompt(BACK), reply('msg_back', BACK + SEC, { write5m: 40_000 })],
      cold: 0,
      tokens: 0,
    },
    {
      what: 'a compaction before the turn the person left',
      lines: [
        humanPrompt(T0 - 2 * MIN),
        reply('msg_before', T0 - MIN, { write5m: 100_000 }, undefined, 'tool_use'),
        compaction(T0 - 30 * SEC),
        reply('msg_left', T0, { write5m: 40_000 }),
        humanPrompt(BACK),
        reply('msg_back', BACK + SEC, { write5m: 40_000 }),
      ],
      cold: 1,
      tokens: 40_000,
    },
  ];

  it.each(rows)('is $cold of 1 given $what', ({ lines, cold, tokens }) => {
    expect(weekOf([weekSession(lines)], NOW)).toMatchObject({ returns: 1, cold, tokens });
  });
});

describe('the sums', () => {
  it('counts a cold return with no price in the tokens and not in the priced tokens', () => {
    const priced = weekSession(coldReturn(), 'sess-priced');
    const unpriced = weekSession(coldReturn({ tokens: 160_000, model: UNPRICED_MODEL }), 'sess-unpriced');

    const week = weekOf([priced, unpriced], NOW);

    expect({ returns: week.returns, cold: week.cold, tokens: week.tokens, pricedTokens: week.pricedTokens, extra: week.extra.point, unpriced: week.unpriced }).toEqual({
      returns: 2,
      cold: 2,
      tokens: 260_000,
      pricedTokens: 100_000,
      extra: expect.closeTo(0.115, 9),
      unpriced: 1,
    });
  });

  it('is zero everywhere given no session', () => {
    expect(weekOf([], NOW)).toEqual({
      from: NOW - 604_800_000,
      to: NOW,
      sessions: 0,
      returns: 0,
      cold: 0,
      tokens: 0,
      pricedTokens: 0,
      extra: { point: 0, low: 0, high: 0 },
      unpriced: 0,
      costliest: null,
    });
  });
});

describe('the costliest', () => {
  // Extra: cheap 200,000 tokens 0.23; dear 50,000 tokens 0.575. Later returns come 10 minutes after the others.
  const cheap = (): SessionView => weekSession(coldReturn({ tokens: 200_000 }), 'cheap');
  const dear = (): SessionView => weekSession(coldReturn({ tokens: 50_000, model: DEAR_MODEL }), 'dear');
  const unpriced = (id: string, tokens: number, leftAt = T0): SessionView => weekSession(coldReturn({ tokens, leftAt, model: UNPRICED_MODEL }), id);
  const early = (): SessionView => weekSession(coldReturn(), 'early');
  const late = (): SessionView => weekSession(coldReturn({ leftAt: T0 + 10 * MIN }), 'late');

  const rows: { what: string; sessions: () => SessionView[]; expected: string | null }[] = [
    { what: 'a dear return and a cheap one with more tokens', sessions: () => [dear(), cheap()], expected: 'dear' },
    { what: 'a priced return and an unpriced one with more tokens', sessions: () => [cheap(), unpriced('unpriced', 900_000)], expected: 'cheap' },
    { what: 'none priced, the larger first', sessions: () => [unpriced('large', 90_000), unpriced('small', 80_000)], expected: 'large' },
    { what: 'a tie in cost, the later first', sessions: () => [late(), early()], expected: 'late' },
    { what: 'a tie in cost, the later last', sessions: () => [early(), late()], expected: 'late' },
    { what: 'a tie in tokens with none priced', sessions: () => [unpriced('late', 80_000, T0 + 10 * MIN), unpriced('early', 80_000)], expected: 'late' },
    { what: 'a return that was not cold', sessions: () => [weekSession([...leaving(), humanPrompt(T0 + 3 * MIN), reply('msg_back', T0 + 3 * MIN + SEC, { read: 100_000 })])], expected: null },
  ];

  it.each(rows)('is $expected given $what', ({ sessions, expected }) => {
    expect(weekOf(sessions(), NOW).costliest?.sessionId ?? null).toBe(expected);
  });

  it('has no extra cost when its model has no price', () => {
    expect(weekOf([unpriced('large', 90_000)], NOW).costliest).toMatchObject({ tokens: 90_000, extra: null });
  });
});

describe('the sessions of the period', () => {
  const rows: { what: string; lines: string[]; now: number; sessions: number }[] = [
    { what: 'a request in the period and no return', lines: leaving(), now: NOW, sessions: 1 },
    { what: 'requests only before the period', lines: leaving(), now: T0 + WEEK + HOUR, sessions: 0 },
    { what: 'a return in the period whose requests were all before it', lines: [...leaving(), humanPrompt(BACK)], now: BACK + WEEK, sessions: 1 },
  ];

  it.each(rows)('counts $sessions given $what', ({ lines, now, sessions }) => {
    expect(weekOf([weekSession(lines)], now).sessions).toBe(sessions);
  });
});
