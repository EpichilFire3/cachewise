import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelPrice, PriceFile } from '../core/pricing';
import type { ReplayResponse } from '../server/app';
import { homeOver } from './homeMarkup';
import { LAST_WEEK, noLogsReplay, replayOf } from './homeRig';
import { PREFIX, PRICE, REPLAY_MODEL } from './replayFixtures';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 29, Home's two stakes tiles, and Failure 1, the one left with no logs.
// Each history is one request. Text is lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const LATE = 'a late reply costs';
const SAVED = 'the cache saved you';

const pricedAt = (change: Partial<ModelPrice>): PriceFile => ({ [REPLAY_MODEL]: { ...PRICE, ...change } });

describe('what a late reply costs', () => {
  const rows: { what: string; replay: () => ReplayResponse; text: string }[] = [
    { what: 'the 5-minute window, writes at 1.25 and reads at 0.05', replay: () => replayOf({ write5m: PREFIX }, pricedAt({ write5mMult: 1.25, readMult: 0.05 })), text: 'a late reply costs 25x more' },
    // The same price table has 1.25 for the other window.
    { what: 'the 1-hour window, writes at 2 and reads at 0.1', replay: () => replayOf({ write1h: PREFIX }), text: 'a late reply costs 20x more' },
  ];

  it.each(rows)('reads "$text" given $what', ({ replay, text }) => {
    expect(said(homeOver(replay()))).toContain(text);
  });
});

describe('what the cache saved', () => {
  // At $8 per million: 80,000 tokens read at 0.1 are $0.064 and 20,000 written at 1.25 are $0.20, so $0.264 was paid.
  // The 100,000 tokens uncached are $0.80, and 1 - 0.264 / 0.80 is 67%.
  it('says the share the cache saved, with what was paid and the uncached cost', () => {
    const text = said(homeOver(replayOf({ read: 80_000, write5m: 20_000 })));

    expect({ share: text.includes('the cache saved you 67%'), costs: text.includes('~$0.26 instead of ~$0.80') }).toEqual({ share: true, costs: true });
  });

  // "The second tile is not drawn when what was paid is not below the uncached cost."
  const unsaved: { what: string; replay: () => ReplayResponse }[] = [
    // $1.00 paid, $0.80 uncached.
    { what: 'above the uncached cost', replay: () => replayOf({ write5m: PREFIX }) },
    // At $16 per million, 62,500 tokens are $1: $0.50 read and $1.50 written, $2 uncached.
    { what: 'equal to the uncached cost', replay: () => replayOf({ read: 62_500, write5m: 62_500 }, pricedAt({ inputPerM: 16, write5mMult: 1.5, readMult: 0.5 })) },
  ];

  it.each(unsaved)('leaves out the saving when what was paid is $what', ({ replay }) => {
    const text = said(homeOver(replay()));

    expect({ late: text.includes(LATE), saved: text.includes(SAVED) }).toEqual({ late: true, saved: false });
  });
});

describe('the stakes with no logs', () => {
  // The built-in example writes at 2 and reads at 0.1 (bundle).
  it('is one tile beside the example panel given no logs', () => {
    const text = said(homeOver(noLogsReplay()));

    expect({ late: text.includes('a late reply costs 20x more'), saved: text.includes(SAVED), panel: text.includes('back in time') && text.includes('back late'), week: text.includes(LAST_WEEK) }).toEqual({
      late: true,
      saved: false,
      panel: true,
      week: false,
    });
  });
});
