import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { withBreaks } from './timeAxisRig';
import { barsIn, costing, NAMES, responseOf, sectionUnder } from './verdictFixtures';

// Spec Behaviour 96: the caption under the ranked bars is "Bars show the saving against what you did. Longer saves
// more." Behaviour 56: the comparison holds "the options the person can turn on today", which a ping policy is not; by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4) it is the bars alone.
// Actual costs $100 in a costing() history. Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

const BARS = 'which setting is cheapest?';
const CAPTION = 'bars show the saving against what you did. longer saves more.';

const sectionOf = (result: ReplayResult): string => sectionUnder(renderSeeded([[['replay'], responseOf(withBreaks(result))]], createElement(Replay), NOW), BARS);

describe('the caption of the ranked bars', () => {
  const histories: { history: string; result: () => ReplayResult }[] = [
    { history: 'an option that wins', result: () => costing({ all1h: { cost: 90, written: 4_000_000 } }) },
    { history: 'no option that wins', result: () => costing({}) },
    { history: 'a ping policy cheaper than every option', result: () => costing({ smartKeepWarm: { cost: 80, written: 4_000_000, pings: 5 }, all1h: { cost: 90, written: 4_000_000 } }) },
  ];

  it.each(histories)('says what the bars show, with $history', ({ result }) => {
    expect(said(sectionOf(result()))).toContain(CAPTION);
  });
});

describe('the ping policies', () => {
  // The bars are the whole comparison by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4).
  it('have no bar, though one is the cheapest', () => {
    const bars = barsIn(sectionOf(costing({ smartKeepWarm: { cost: 80, written: 4_000_000, pings: 5 }, fixedPings: { cost: 85, written: 4_000_000, pings: 5 } }))).map(said);

    expect({ bars: bars.length > 0, pings: bars.filter((bar) => [NAMES.smartKeepWarm, NAMES.fixedPings].some((name) => bar.includes(name.toLowerCase())) || /\bpings?\b/.test(bar)) }).toEqual({ bars: true, pings: [] });
  });
});
