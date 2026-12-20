import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { costing, replayed, responseOf, sectionUnder, unpricedWrites } from './verdictFixtures';

// Spec e4-replay-and-session-pages Behaviour 48 and Failure 49 (Addendum 1): the caption under the ranked bars says
// what the two ping policies do, and what a ping is "when the verdict panel did not explain a ping". The verdict's own
// explanation, Behaviour 47, is in replayVerdictSentence.test.ts. Actual costs $100 in a costing() history.

afterEach(() => {
  vi.useRealTimers();
});

const BARS = 'which policy is cheapest?';
const PING = 'a ping is a tiny request sent while you are away, only to keep the cache from running out.';
const POLICIES = 'fixed pings go out every 4.5 minutes while you are away. smart keep-warm sends one only while your past breaks make it likely to pay for itself.';

const screenOf = (result: ReplayResult): string => renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW);

describe('the caption of the ranked bars', () => {
  it('says under the bars what the two ping policies do, and not again what a ping is', () => {
    const section = said(sectionUnder(screenOf(costing({ smartKeepWarm: { cost: 86, written: 4_000_000, pings: 5 } })), BARS));

    expect({ policies: section.includes(POLICIES), ping: section.includes(PING) }).toEqual({ policies: true, ping: false });
  });

  const unexplained: { verdict: string; result: () => ReplayResult }[] = [
    { verdict: 'names a window', result: () => costing({ all1h: { cost: 90, written: 4_000_000 } }) },
    { verdict: 'names no choice', result: () => costing({}) },
    { verdict: 'names the window that ties with a ping policy', result: () => costing({ fixedPings: { cost: 90, written: 4_000_000, pings: 5 }, all1h: { cost: 91, written: 4_500_000 } }) },
  ];

  it.each(unexplained)('opens the caption with what a ping is when the verdict $verdict', ({ result }) => {
    expect(said(sectionUnder(screenOf(result()), BARS))).toContain(`${PING} ${POLICIES}`);
  });

  it('says nothing of pings with no priced request', () => {
    const text = said(screenOf(replayed(unpricedWrites())));

    expect({ drawn: text.includes(BARS), said: [PING, POLICIES].filter((sentence) => text.includes(sentence)) }).toEqual({ drawn: true, said: [] });
  });
});
