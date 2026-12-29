import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import { homeOver } from './homeMarkup';
import { replayOf } from './homeRig';
import { PREFIX, PRICE, REPLAY_MODEL } from './replayFixtures';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 85: Home states the multiplier once, on the tile that says
// what a late reply costs. Writes at 1.25 and reads at 0.05 make it 25. Text is lower case (statementText.ts).

afterEach(() => {
  vi.useRealTimers();
});

const AT_25: PriceFile = { [REPLAY_MODEL]: { ...PRICE, write5mMult: 1.25, readMult: 0.05 } };

const home = (): string => said(homeOver(replayOf({ write5m: PREFIX }, AT_25)));

describe('the multiplier on Home', () => {
  it('appears once at 25', () => {
    expect(home().match(/(?<![\d.])25x/g)).toEqual(['25x']);
  });
});

describe('the tile that states the multiplier', () => {
  it('has its line under the heading', () => {
    expect(home()).toContain('a late reply costs 25x more the same message, after the cache ran out.');
  });
});
