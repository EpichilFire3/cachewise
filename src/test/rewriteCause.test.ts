import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelPrice, Window } from '../core/pricing';
import type { PrefixPart } from '../core/requestRecords';
import { rewriteOf, type Rewrite, type RewriteCause } from '../core/rewrites';
import type { RawRequest } from '../core/transcript';
import { causeLabel } from '../ui/lib/format';
import { assistant, compaction, SEC, T0 } from './jsonl';
import { MIN, PRICE, REPLAY_MODEL, req, session } from './replayFixtures';
import { recordedLines } from './requestRecords';
import { SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { hovers, popovers, textIn } from './screens';
import { COPY, fromRequests, viewMarkup } from './sessionPageRig';
import { tableHeaded } from './statementText';

// viewMarkup pins the clock.
afterEach(() => {
  vi.useRealTimers();
});

// Spec m4 Behaviour 1 to 10, Failure 21 and 24, over the pure function rewriteOf, the wording of
// causeLabel and the table cell that shows it. Rewritten tokens = what the request before it cached (reads plus writes)
// minus what this one read, never below 0 and never above what this one wrote; a rewrite is more than
// 5% of that cache and at least 2,000 tokens. PRICE: 1 per million input, write 5m x1.25, 1h x2, read x0.1.

const OTHER_MODEL = 'model-s';

const NONE: RawRequest = {
  ts: T0,
  model: REPLAY_MODEL,
  input: 0,
  read: 0,
  write5m: 0,
  write1h: 0,
  writeUnsplit: 0,
  output: 0,
  stop: 'tool_use',
  segment: 0,
};

const raw = (fields: Partial<RawRequest>): RawRequest => ({ ...NONE, ...fields });

/** A request that started at T0, replied 5 s later and wrote 100,000 tokens on the 5-minute window. */
const PREV = raw({ ts: T0 + 5 * SEC, startTs: T0, write5m: 100_000 });

/** A request a minute after PREV that read nothing and wrote 100,000, with records that show no change. */
const cur = (fields: Partial<RawRequest>): RawRequest => raw({ ts: T0 + 65 * SEC, startTs: T0 + 60 * SEC, write5m: 100_000, changed: [], ...fields });

function rewrite(prev: RawRequest, current: RawRequest, prevWindow: Window = '5m', window: Window = '5m', price: ModelPrice | undefined = PRICE): Rewrite {
  const found = rewriteOf(prev, current, prevWindow, window, price);
  if (found === null) throw new Error('rewriteOf gave no rewrite for a fixture that is one');
  return found;
}

describe('rewriteOf rewritten tokens', () => {
  it('gives 79,000 rewritten tokens after a request that read 100,000 and wrote 2,000', () => {
    const prev = raw({ ts: T0 + 5 * SEC, startTs: T0, read: 100_000, write5m: 2_000 });

    expect(rewrite(prev, cur({ read: 23_000, write5m: 82_000 })).tokens).toBe(79_000);
  });

  it('caps the rewritten tokens at the 30,000 the request wrote', () => {
    expect(rewrite(PREV, cur({ write5m: 30_000 })).tokens).toBe(30_000);
  });
});

describe('rewriteOf threshold', () => {
  // Behaviour 2: more than 5% of what was cached and at least 2,000 tokens. null: not a rewrite.
  const rows: { name: string; prev: RawRequest; current: RawRequest; prevWindow: Window; window: Window; tokens: number | null }[] = [
    { name: '1,800 of 30,000 cached, under 2,000', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write5m: 30_000 }), current: cur({ read: 28_200, write5m: 1_800 }), prevWindow: '5m', window: '5m', tokens: null },
    { name: '2,500 of 30,000 cached', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write5m: 30_000 }), current: cur({ read: 27_500, write5m: 2_500 }), prevWindow: '5m', window: '5m', tokens: 2_500 },
    { name: '2,000 of 30,000 cached, at the floor', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write5m: 30_000 }), current: cur({ read: 28_000, write5m: 2_000 }), prevWindow: '5m', window: '5m', tokens: 2_000 },
    { name: '1,999 of 30,000 cached, one under the floor', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write5m: 30_000 }), current: cur({ read: 28_001, write5m: 1_999 }), prevWindow: '5m', window: '5m', tokens: null },
    { name: '5,000 of 100,000 cached, exactly 5%', prev: PREV, current: cur({ read: 95_000, write5m: 5_000 }), prevWindow: '5m', window: '5m', tokens: null },
    { name: '5,001 of 100,000 cached, over 5%', prev: PREV, current: cur({ read: 94_999, write5m: 5_001 }), prevWindow: '5m', window: '5m', tokens: 5_001 },
    { name: '2,500 of 30,000 cached as 1-hour writes', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write1h: 30_000 }), current: cur({ read: 27_500, write5m: 2_500 }), prevWindow: '1h', window: '5m', tokens: 2_500 },
    { name: '2,500 of 30,000 cached as writes with no TTL split', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, writeUnsplit: 30_000 }), current: cur({ read: 27_500, write5m: 0, writeUnsplit: 2_500 }), prevWindow: '5m', window: '5m', tokens: 2_500 },
    { name: '2,500 of 30,000 cached as reads', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, read: 30_000 }), current: cur({ read: 27_500, write5m: 2_500 }), prevWindow: '5m', window: '5m', tokens: 2_500 },
    { name: '2,500 of 30,000 cached, written as 1-hour writes', prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write5m: 30_000 }), current: cur({ read: 27_500, write5m: 0, write1h: 2_500 }), prevWindow: '5m', window: '1h', tokens: 2_500 },
  ];

  it.each(rows)('gives $tokens for $name', ({ prev, current, prevWindow, window, tokens }) => {
    expect(rewriteOf(prev, current, prevWindow, window, PRICE)?.tokens ?? null).toBe(tokens);
  });
});

describe('rewriteOf never a rewrite', () => {
  // Failure 24: rewritten tokens are never negative and never more than the request wrote.
  const rows: { name: string; current: RawRequest }[] = [
    { name: 'whose context shrank to 41,500 tokens', current: cur({ read: 40_000, write5m: 1_500 }) },
    { name: 'that wrote nothing', current: cur({ input: 10, write5m: 0 }) },
    { name: 'that read 120,000, more than was cached', current: cur({ read: 120_000, write5m: 5_000 }) },
  ];

  it.each(rows)('gives no rewrite for a request $name', ({ current }) => {
    expect(rewriteOf(PREV, current, '5m', '5m', PRICE)).toBeNull();
  });
});

describe('rewriteOf cause', () => {
  // Behaviour 5 to 7: the first of compaction, expiry, model switch, early prefix change, unknown; a
  // recorded miss reason decides when compaction and expiry do not apply.
  const rows: { name: string; current: RawRequest; cause: RewriteCause }[] = [
    {
      name: 'a compaction between them, whatever else changed (Behaviour 5)',
      current: cur({ segment: 1, startTs: T0 + 10 * MIN, ts: T0 + 10 * MIN + 10 * SEC, model: OTHER_MODEL, changed: ['tools'], missReason: 'tools_changed' }),
      cause: 'compaction',
    },
    { name: 'a model change inside the window (Behaviour 5)', current: cur({ model: OTHER_MODEL }), cause: 'model switch' },
    { name: 'a model change after the window (Behaviour 5)', current: cur({ startTs: T0 + 6 * MIN, ts: T0 + 6 * MIN + 10 * SEC, model: OTHER_MODEL }), cause: 'expiry' },
    { name: 'a model change with a tools change inside the window (Behaviour 5)', current: cur({ model: OTHER_MODEL, changed: ['tools'] }), cause: 'model switch' },
    { name: 'a tools change inside the window (Behaviour 5)', current: cur({ changed: ['tools'] }), cause: 'early prefix change' },
    { name: 'no change in the records (Behaviour 5)', current: cur({}), cause: 'unknown' },
    { name: 'a recorded model_changed with nothing else changed (Behaviour 7)', current: cur({ missReason: 'model_changed' }), cause: 'model switch' },
    { name: 'a recorded tools_changed over a worked-out model switch (Behaviour 7)', current: cur({ model: OTHER_MODEL, missReason: 'tools_changed' }), cause: 'early prefix change' },
    { name: 'a recorded tools_changed after the window (Behaviour 7)', current: cur({ startTs: T0 + 6 * MIN, ts: T0 + 6 * MIN + 10 * SEC, missReason: 'tools_changed' }), cause: 'expiry' },
    { name: 'a recorded value that decides nothing (Behaviour 7)', current: cur({ missReason: 'other' }), cause: 'unknown' },
  ];

  it.each(rows)('is $cause for $name', ({ current, cause }) => {
    expect(rewrite(PREV, current).cause).toBe(cause);
  });

  // Behaviour 6 and 5.2: expiry is judged start to start on request records, on reply times when either
  // request has none, and is longer than the window the request before it wrote on.
  const timing: { name: string; prev: RawRequest; current: RawRequest; prevWindow: Window; cause: RewriteCause }[] = [
    {
      name: 'a start 9.5 minutes after the previous start and 1.5 after its 8-minute reply',
      prev: raw({ ts: T0 + 8 * MIN, startTs: T0, write5m: 100_000 }),
      current: cur({ startTs: T0 + 570 * SEC, ts: T0 + 580 * SEC }),
      prevWindow: '5m',
      cause: 'expiry',
    },
    {
      name: 'the same times with no record on this request, timed on replies',
      prev: raw({ ts: T0 + 8 * MIN, startTs: T0, write5m: 100_000 }),
      current: raw({ ts: T0 + 580 * SEC, write5m: 100_000 }),
      prevWindow: '5m',
      cause: 'unknown',
    },
    {
      name: 'the same times with no record on the request before it, timed on replies',
      prev: raw({ ts: T0 + 8 * MIN, write5m: 100_000 }),
      current: raw({ ts: T0 + 580 * SEC, startTs: T0 + 570 * SEC, write5m: 100_000 }),
      prevWindow: '5m',
      cause: 'unknown',
    },
    {
      name: 'replies 6 minutes apart with no records',
      prev: raw({ ts: T0, write5m: 100_000 }),
      current: raw({ ts: T0 + 6 * MIN, write5m: 100_000 }),
      prevWindow: '5m',
      cause: 'expiry',
    },
    { name: 'starts exactly 5 minutes apart', prev: PREV, current: cur({ startTs: T0 + 5 * MIN, ts: T0 + 5 * MIN + 10 * SEC }), prevWindow: '5m', cause: 'unknown' },
    { name: 'starts 5 minutes and 1 ms apart', prev: PREV, current: cur({ startTs: T0 + 5 * MIN + 1, ts: T0 + 5 * MIN + 10 * SEC }), prevWindow: '5m', cause: 'expiry' },
    {
      name: 'starts 10 minutes apart after a 1-hour write',
      prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write1h: 100_000 }),
      current: cur({ startTs: T0 + 10 * MIN, ts: T0 + 10 * MIN + 10 * SEC }),
      prevWindow: '1h',
      cause: 'unknown',
    },
    {
      name: 'starts 61 minutes apart after a 1-hour write',
      prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write1h: 100_000 }),
      current: cur({ startTs: T0 + 61 * MIN, ts: T0 + 61 * MIN + 10 * SEC }),
      prevWindow: '1h',
      cause: 'expiry',
    },
  ];

  it.each(timing)('is $cause for $name', ({ prev, current, prevWindow, cause }) => {
    expect(rewrite(prev, current, prevWindow, '5m').cause).toBe(cause);
  });
});

describe('rewriteOf changed parts', () => {
  // Behaviour 7 and 8: an early prefix change names each part; the rewrite's changed list is empty for
  // every other cause.
  const rows: { name: string; current: RawRequest; changed: string[] }[] = [
    { name: 'a tools change', current: cur({ changed: ['tools'] }), changed: ['tools'] },
    { name: 'a tools and a settings change', current: cur({ changed: ['tools', 'settings'] }), changed: ['settings', 'tools'] },
    {
      name: 'a change to all four parts',
      current: cur({ changed: ['system prompt', 'earlier messages', 'tools', 'settings'] }),
      changed: ['earlier messages', 'settings', 'system prompt', 'tools'],
    },
    { name: 'a recorded system_changed', current: raw({ ts: T0 + 65 * SEC, startTs: T0 + 60 * SEC, write5m: 100_000, missReason: 'system_changed' }), changed: ['system prompt'] },
    { name: 'a recorded tools_changed', current: raw({ ts: T0 + 65 * SEC, startTs: T0 + 60 * SEC, write5m: 100_000, missReason: 'tools_changed' }), changed: ['tools'] },
    { name: 'a recorded messages_changed', current: raw({ ts: T0 + 65 * SEC, startTs: T0 + 60 * SEC, write5m: 100_000, missReason: 'messages_changed' }), changed: ['earlier messages'] },
    { name: 'a model switch', current: cur({ model: OTHER_MODEL }), changed: [] },
  ];

  it.each(rows)('names $changed for $name', ({ current, changed }) => {
    expect([...rewrite(PREV, current).changed].sort()).toEqual(changed);
  });
});

describe('rewriteOf recorded', () => {
  // Behaviour 7 and 9: recorded by Claude Code or worked out by cachewise.
  const rows: { name: string; current: RawRequest; isRecorded: boolean }[] = [
    { name: 'a recorded model_changed', current: cur({ missReason: 'model_changed' }), isRecorded: true },
    { name: 'a recorded system_changed', current: cur({ missReason: 'system_changed' }), isRecorded: true },
    { name: 'a recorded messages_changed', current: cur({ missReason: 'messages_changed' }), isRecorded: true },
    { name: 'a recorded value that decides nothing over a tools change', current: cur({ missReason: 'other', changed: ['tools'] }), isRecorded: false },
    { name: 'no recorded reason over a tools change', current: cur({ changed: ['tools'] }), isRecorded: false },
  ];

  it.each(rows)('gives isRecorded $isRecorded for $name', ({ current, isRecorded }) => {
    expect(rewrite(PREV, current).isRecorded).toBe(isRecorded);
  });
});

describe('rewriteOf second change', () => {
  // Behaviour 9: any other change that also applied.
  it('names a model switch after the window as a second change', () => {
    expect(rewrite(PREV, cur({ startTs: T0 + 6 * MIN, ts: T0 + 6 * MIN + 10 * SEC, model: OTHER_MODEL })).also).toContain('model switch');
  });

  it('names a prefix part changed with a model switch as a second change', () => {
    expect(rewrite(PREV, cur({ model: OTHER_MODEL, changed: ['tools'] })).also).toContain('tools');
  });

  it('names no second change for a model switch alone', () => {
    expect(rewrite(PREV, cur({ model: OTHER_MODEL })).also).toEqual([]);
  });

  // Behaviour 9 across a compaction inside the window, same model: the cause is compaction and any other
  // part that also changed is a second change. Behaviour 5.1: after a compaction the earlier messages
  // differ by definition, so that alone is no second change.
  const compacted: { part: PrefixPart }[] = [{ part: 'tools' }, { part: 'system prompt' }, { part: 'settings' }];

  it.each(compacted)('names a $part change across a compaction as a second change', ({ part }) => {
    const found = rewrite(PREV, cur({ segment: 1, changed: [part] }));

    expect({ cause: found.cause, hasPart: found.also.includes(part) }).toEqual({ cause: 'compaction', hasPart: true });
  });

  it('names no second change across a compaction whose only change is the earlier messages', () => {
    const found = rewrite(PREV, cur({ segment: 1, changed: ['earlier messages'] }));

    expect({ cause: found.cause, also: found.also }).toEqual({ cause: 'compaction', also: [] });
  });
});

describe('rewriteOf unknown', () => {
  // Behaviour 10: unknown lacks the detail when either request has no record.
  const rows: { name: string; prev: RawRequest; current: RawRequest; isDetailMissing: boolean }[] = [
    { name: 'this request has no record', prev: PREV, current: raw({ ts: T0 + 65 * SEC, write5m: 100_000 }), isDetailMissing: true },
    { name: 'the request before it has no record', prev: raw({ ts: T0 + 5 * SEC, write5m: 100_000 }), current: cur({}), isDetailMissing: true },
    { name: 'both records show no change', prev: PREV, current: cur({}), isDetailMissing: false },
  ];

  it.each(rows)('gives isDetailMissing $isDetailMissing when $name', ({ prev, current, isDetailMissing }) => {
    const found = rewrite(prev, current);

    expect({ cause: found.cause, isDetailMissing: found.isDetailMissing }).toEqual({ cause: 'unknown', isDetailMissing });
  });
});

describe('rewriteOf extra cost', () => {
  // Behaviour 4: 100,000 rewritten tokens at the write price of the window this request wrote on, less
  // the read price, at 1 per million: 5m 100,000 x (1.25 - 0.1) = 0.115; 1h 100,000 x (2 - 0.1) = 0.19.
  // Unverified: the band 0.8x to 1.25x of the point, as priceRequest gives every cost (requestPricing.test.ts).
  const rows: { name: string; prev: RawRequest; prevWindow: Window; current: RawRequest; window: Window; price: ModelPrice; point: number; low: number; high: number }[] = [
    {
      name: 'a 5-minute write after a 1-hour write',
      prev: raw({ ts: T0 + 5 * SEC, startTs: T0, write1h: 100_000 }),
      prevWindow: '1h',
      current: cur({}),
      window: '5m',
      price: PRICE,
      point: 0.115,
      low: 0.115,
      high: 0.115,
    },
    { name: 'a 1-hour write', prev: PREV, prevWindow: '5m', current: cur({ write5m: 0, write1h: 100_000 }), window: '1h', price: PRICE, point: 0.19, low: 0.19, high: 0.19 },
    { name: 'a 5-minute write at an unverified price', prev: PREV, prevWindow: '5m', current: cur({}), window: '5m', price: { ...PRICE, verified: false }, point: 0.115, low: 0.092, high: 0.14375 },
  ];

  it.each(rows)('prices $name at $point', ({ prev, prevWindow, current, window, price, point, low, high }) => {
    expect(rewrite(prev, current, prevWindow, window, price).extra).toEqual({ point: expect.closeTo(point, 9), low: expect.closeTo(low, 9), high: expect.closeTo(high, 9) });
  });

  it('gives no extra cost for a model with no price-file entry', () => {
    // rewriteOf is called directly: the local rewrite() helper turns an explicit undefined price into PRICE.
    const found = rewriteOf(PREV, cur({}), '5m', '5m', undefined);

    expect({ isRewrite: found !== null, extra: found?.extra }).toEqual({ isRewrite: true, extra: null });
  });
});

const rw = (fields: Partial<Rewrite>): Rewrite => ({
  tokens: 100_000,
  cause: 'unknown',
  changed: [],
  isRecorded: false,
  also: [],
  isDetailMissing: false,
  extra: null,
  ...fields,
});

describe('causeLabel', () => {
  // Behaviour 10 quotes both reasons; ticket #73, Behaviour 32 puts "Cause not found: " before them.
  const rows: { name: string; rewrite: Rewrite; label: string }[] = [
    { name: 'an unknown cause with a record missing', rewrite: rw({ isDetailMissing: true }), label: 'cause not found: the log lacks the detail' },
    { name: 'an unknown cause with both records and no change', rewrite: rw({ isDetailMissing: false }), label: 'cause not found: nothing in the request changed' },
  ];

  it.each(rows)('reads "$label" for $name', ({ rewrite: r, label }) => {
    expect(causeLabel(r).toLowerCase()).toContain(label);
  });
});

// Ticket #93 Behaviour 6: "A tooltip exists only on a rounded figure", and every cell of a table but its one figure is
// plain text, so a cause has none. Spec ui-declutter-and-cache-actions Behaviour 52: the cause is read in the column
// "Why re-read" of the page's one Requests table, which opens on the re-reads. Each cause's own words are proved by
// plainCauseNames.test.ts.
describe('the Why re-read cell', () => {
  const write = (id: string, at: number, tokens = 40_000): string => req(id, at, { write5m: tokens });
  /** Two requests a minute apart, the second with more tools. */
  const toolsChanged = (): string[] =>
    recordedLines([
      { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 40_000 }, model: REPLAY_MODEL },
      { id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 40_000 }, model: REPLAY_MODEL, shape: 'more tools' },
    ]);

  // The second request of each session is its one re-read.
  const causes: { cause: RewriteCause; name: string; lines: string[] }[] = [
    { cause: 'compaction', name: 'Conversation summarised', lines: [write('msg_1', T0), compaction(T0 + 30 * SEC), write('msg_2', T0 + MIN, 30_000)] },
    { cause: 'expiry', name: 'Cache timed out', lines: [write('msg_1', T0), write('msg_2', T0 + 6 * MIN)] },
    { cause: 'model switch', name: 'Model changed', lines: [write('msg_1', T0), assistant({ id: 'msg_2', at: T0 + MIN, model: SWITCHED_MODEL, usage: { write5m: 40_000 } })] },
    { cause: 'early prefix change', name: 'Start of the prompt changed', lines: toolsChanged() },
    { cause: 'unknown', name: 'Cause not found', lines: [write('msg_1', T0), write('msg_2', T0 + MIN)] },
  ];

  /** The markup of the cell in the one row the session's Requests table opens on, its popovers kept. */
  function whyCell(lines: string[]): string {
    const markup = viewMarkup(session(lines));
    const at = tableHeaded(markup, /why re-read/).headings.findIndex((heading) => heading.startsWith('why re-read'));
    const [table = ''] = fromRequests(markup).split('</table>');
    const rows = [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].slice(1);
    if (rows.length !== 1) throw new Error(`the Requests table opens on ${rows.length} rows, not on the one re-read`);
    return [...(rows[0]?.[0] ?? '').matchAll(/<(td|th)\b[^>]*>([\s\S]*?)<\/\1>/g)][at]?.[2] ?? '';
  }

  /** The texts that are not the label of the re-read's copy button (Behaviour 53), which may stand in any cell. */
  const besideCopy = (texts: string[]): string[] => texts.filter((text) => !COPY.test(text.toLowerCase()));

  it.each(causes)('gives $cause no tooltip', ({ name, lines }) => {
    const cell = whyCell(lines);

    expect({ isNamed: textIn(cell).includes(name), tooltips: besideCopy(popovers(cell)), hovers: besideCopy(hovers(cell)) }).toEqual({ isNamed: true, tooltips: [], hovers: [] });
  });
});
