import { describe, expect, it } from 'vitest';
import { ageOf, contextOf, copyTextOf, isWarmAt, sortSessions, wakeParts, type ContinueSession } from '../core/continue';
import { costStatement, estimate } from '../core/wording';
import { COLD, NOW, UNPRICED, WARM, wakeOf } from './continueFixtures';
import { HOUR, SEC } from './jsonl';
import { MIN } from './replayFixtures';

// Ticket #75, the pure functions behind Continue: spec e5-continue-screen Behaviour 6 (the price a session is
// sorted by), 10 (the age), 11 (the context size), 12 (warm until the window ends), 13, 14 and Failure 36 (the
// wake sentence) and Failure 38 (the ids a terminal could act on). The instant the window ends is not asserted
// (ledger Ruling R2).

const DAY = 24 * HOUR;

describe('ageOf', () => {
  const rows: { name: string; ms: number; text: string }[] = [
    { name: 'no time', ms: 0, text: 'just now' },
    { name: 'one millisecond under a minute', ms: MIN - 1, text: 'just now' },
    { name: 'a minute', ms: MIN, text: '1 min ago' },
    { name: '12 minutes 59 seconds', ms: 12 * MIN + 59 * SEC, text: '12 min ago' },
    { name: 'one millisecond under an hour', ms: HOUR - 1, text: '59 min ago' },
    { name: 'an hour', ms: HOUR, text: '1 h ago' },
    { name: '26 and a half hours', ms: 26 * HOUR + 30 * MIN, text: '26 h ago' },
    { name: 'one millisecond under 48 hours', ms: 48 * HOUR - 1, text: '47 h ago' },
    { name: '48 hours', ms: 48 * HOUR, text: '2 days ago' },
    { name: 'one millisecond under 4 days', ms: 4 * DAY - 1, text: '3 days ago' },
  ];

  it.each(rows)('says $text after $name', ({ ms, text }) => {
    expect(ageOf(ms)).toBe(text);
  });
});

describe('contextOf', () => {
  // 12,345 + 434,567 + 53,088.
  it('adds uncached input, cache reads and cache writes', () => {
    expect(contextOf(COLD)).toBe(500_000);
  });
});

describe('isWarmAt', () => {
  const rows: { name: string; at: number; warm: boolean }[] = [
    { name: 'a millisecond before the window ends', at: WARM.expiresAt - 1, warm: true },
    { name: 'a millisecond after the window ends', at: WARM.expiresAt + 1, warm: false },
  ];

  it.each(rows)('is $warm $name', ({ at, warm }) => {
    expect(isWarmAt(WARM, at)).toBe(warm);
  });
});

describe('wakeParts', () => {
  /** The sentence as Regular words its parts; a later cost of the same tokens names no count (Behaviour 5). */
  const sentenceOf = (session: ContinueSession): string =>
    wakeParts(session, NOW)
      .map((part) => {
        if (typeof part === 'string') return part;
        if ('tokens' in part) return costStatement(part.tokens, part.cost);
        return part.cost === null ? 'no price' : estimate(part.cost.point);
      })
      .join('');

  // Spec ui-declutter-and-cache-actions Behaviour 2, 3 and 5. The words around the figures are those of e5-continue-screen.
  const rows: { name: string; session: ContinueSession; text: string }[] = [
    {
      name: 'cold session',
      session: COLD,
      text: 'Not saved: a hosted session cannot be saved. Waking it re-reads 500K tokens (~$30).',
    },
    {
      name: 'warm session',
      session: WARM,
      text: 'Still warm: waking it now re-reads 500K tokens (~$1.50) from the cache. Once cold, it costs ~$30. If it is still open in a terminal, go back to that one.',
    },
  ];

  it.each(rows)('words a $name', ({ session, text }) => {
    expect(sentenceOf(session)).toBe(text);
  });

  // Failure 4: "no price" and no dollar figure. How the once-cold clause goes on with no price is not in the spec.
  const unpriced: { name: string; session: ContinueSession; text: RegExp }[] = [
    { name: 'cold session with no price', session: UNPRICED, text: /^Not saved: a hosted session cannot be saved\. Waking it re-reads 500K tokens \(no price\b[^)$]*\)\.$/ },
    {
      name: 'warm session with no price',
      session: { ...WARM, wake: null },
      text: /^Still warm: waking it now re-reads 500K tokens \(no price\b[^)$]*\) from the cache\.[^$]* If it is still open in a terminal, go back to that one\.$/,
    },
  ];

  it.each(unpriced)('words a $name', ({ session, text }) => {
    const sentence = sentenceOf(session);

    expect({ sentence, counts: sentence.split('500K').length - 1 }).toEqual({ sentence: expect.stringMatching(text) as unknown, counts: 1 });
  });
});

describe('sortSessions', () => {
  // While warm it would cost $1.50, under the other's $6.00; after its window ends it costs $30.00.
  it('sorts a session by its cold price once its window has ended', () => {
    const other: ContinueSession = { ...COLD, id: 'other', tokens: { input: 0, read: 100_000, write: 0 }, wake: wakeOf(100_000, 0.3, 6) };

    const sorted = sortSessions([other, WARM], 'wake', WARM.expiresAt + SEC);

    expect(sorted.map((s) => s.id)).toEqual([WARM.id, 'other']);
  });
});

describe('copyTextOf', () => {
  const rows: { name: string; id: string; what: string; text: string }[] = [
    { name: 'letters, digits, a dash and an underscore', id: 'aZ09-b_c', what: 'the command', text: 'claude --resume aZ09-b_c' },
    { name: 'a space', id: 'a b', what: 'the id alone', text: 'a b' },
    { name: 'a semicolon', id: 'a;b', what: 'the id alone', text: 'a;b' },
    { name: 'a dot', id: 'a.b', what: 'the id alone', text: 'a.b' },
    { name: 'a command substitution', id: '$(id)', what: 'the id alone', text: '$(id)' },
    { name: 'a newline at its end', id: 'ab\n', what: 'the id alone', text: 'ab\n' },
    { name: 'an accented letter', id: 'caf\u00e9', what: 'the id alone', text: 'caf\u00e9' },
  ];

  it.each(rows)('gives $what for an id with $name', ({ id, text }) => {
    expect(copyTextOf(id)).toBe(text);
  });
});
