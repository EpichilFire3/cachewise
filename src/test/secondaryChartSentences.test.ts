import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import type { Charts } from '../core/replayCharts';
import { BuildUpSentence, PingWorthSentence } from '../ui/screens/ReplaySentences';
import { inMode } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { awaySession, chartsOf, MIN, nonBusyGaps, replay } from './replayFixtures';
import { said, tableHeaded } from './statementText';
import { costing, NAMES, replayed } from './verdictFixtures';

// Spec e4 Behaviour 22 and 23: the sentences over "When did the difference build up?" and "How long were pings
// worth sending?", and which way each line of the first runs. In a costing() history actual costs $100 ($80 to
// $125) and writes 5,000,000 tokens. Text is lower case.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const buildUpOf = (result: ReplayResult): string => said(renderToStaticMarkup(createElement(BuildUpSentence, { replay: result })));

const PINGS_SENTENCE = 'cachewise does not send pings';

describe('the build-up sentence', () => {
  // All 1-hour 90 is $72 to $112.50, all 5-minute 110 is $88 to $137.50.
  it('names the lowest and the highest policy, each with its difference', () => {
    const text = buildUpOf(costing({ all1h: { cost: 90, written: 4_000_000 }, all5m: { cost: 110, written: 6_000_000 } }));

    expect([NAMES.all1h, 'lowest', 'wrote 1,000,000 fewer tokens to the cache (about $8.00 to $12.50 less', NAMES.all5m, 'highest', 'wrote 1,000,000 more tokens to the cache (about $8.00 to $12.50 more'].filter((part) => !text.includes(part))).toEqual([]);
    expect(text).not.toContain('among the');
    expect(text).not.toContain(PINGS_SENTENCE);
  });

  it('leaves out the side with none', () => {
    const text = buildUpOf(costing({ all1h: { cost: 90, written: 4_000_000 } }));

    expect({ lowest: text.includes('lowest'), highest: text.includes('highest') }).toEqual({ lowest: true, highest: false });
  });

  const ties: { side: string; result: () => ReplayResult; names: string[] }[] = [
    { side: 'lowest', result: () => costing({ all1h: { cost: 90, written: 4_000_000 }, all5m: { cost: 91, written: 4_500_000 } }), names: [NAMES.all1h, NAMES.all5m] },
    { side: 'highest', result: () => costing({ all1h: { cost: 110, written: 6_000_000 }, all5m: { cost: 109, written: 5_500_000 } }), names: [NAMES.all1h, NAMES.all5m] },
  ];

  it.each(ties)('names each of two tied as among the $side', ({ side, result, names }) => {
    const text = buildUpOf(result());

    expect([...names, `among the ${side}`].filter((part) => !text.includes(part))).toEqual([]);
  });

  it('says that no policy moved more than 2% when none did', () => {
    expect(buildUpOf(costing({ all1h: { cost: 98, written: 4_000_000 }, all5m: { cost: 102, written: 6_000_000 } }))).toContain('no policy moved more than 2% away from what was paid');
  });

  it('says that cachewise does not send pings after naming a ping policy', () => {
    const text = buildUpOf(costing({ fixedPings: { cost: 80, written: 3_000_000, pings: 5 } }));

    expect(text).toMatch(new RegExp(`lowest[\\s\\S]*${PINGS_SENTENCE}`));
  });

  it('names no ping policy that sent no ping', () => {
    expect(buildUpOf(costing({ smartKeepWarm: { cost: 80, written: 3_000_000, pings: 0 } }))).not.toContain(NAMES.smartKeepWarm);
  });

  // One break, so smart keep-warm sends no ping and costs what all 5-minute does. Actual 0.2 + 0.01 = 0.21. All
  // 5-minute after 2 minutes 0.125 + 0.01 = 0.135; after 10 minutes 0.125 twice = 0.25.
  const pingless: { side: string; minutes: number }[] = [
    { side: 'lowest', minutes: 2 },
    { side: 'highest', minutes: 10 },
  ];

  it.each(pingless)('names all 5-minute as among the $side, without the smart keep-warm that ties with it and sent no ping', ({ side, minutes }) => {
    const text = buildUpOf(replayed(awaySession([minutes * MIN])));

    expect([NAMES.all5m, `among the ${side}`].filter((part) => !text.includes(part))).toEqual([]);
    expect(text).not.toContain(NAMES.smartKeepWarm);
  });

  it('names no settings row, which has no line on the chart', () => {
    expect(buildUpOf(costing({ mainOn1h: { cost: 80, written: 3_000_000 } }))).toContain('no policy moved more than 2%');
  });
});

describe('the build-up chart', () => {
  // replay(): at the read all 5-minute has cost 0.25 and fixed pings 0.1551 against actual's 0.21.
  const directions: { what: string; value: RegExp }[] = [
    { what: 'a policy that has cost more as more', value: /\+\$0\.0400(?!\d)|\$0\.0400 more/ },
    { what: 'a policy that has cost less as less', value: /-\$0\.0549(?!\d)|\$0\.0549 less/ },
  ];

  it.each(directions)('gives $what', async ({ value }) => {
    const chart = async (): Promise<ReactElement> => createElement((await import('../ui/screens/ReplayCharts')).CumulativeChart, { replay: replay() });

    const cells = await inMode('accessible', chart, (page) => tableHeaded(page.markup(), /./).rows.flat());

    expect(cells).toContainEqual(expect.stringMatching(value));
  });
});

describe('the pings sentence', () => {
  /** The charts of forty breaks with the value of the next ping set by hand. */
  function chartsWith(...values: [number, number][]): Charts {
    return { ...chartsOf(nonBusyGaps()).charts, nextPing: values.map(([minutes, value]) => ({ minutes, value, probability: 0.5 })) };
  }

  const cases: { what: string; charts: () => Charts; says: RegExp }[] = [
    { what: 'the time away at which a ping stops being worth it', charts: () => chartsWith([5, 0.04], [42, 0], [480, -0.01]), says: /\b42 min/ },
    { what: 'that a ping was never worth its cost', charts: () => chartsWith([5, -0.01], [480, -0.01]), says: /\bnever worth\b/ },
    { what: 'that a ping stayed worth it for the full 8 hours', charts: () => chartsWith([5, 0.04], [480, 0.01]), says: /\b8 hours\b/ },
  ];

  it.each(cases)('says $what, then that cachewise does not send pings', ({ charts, says }) => {
    const text = said(renderToStaticMarkup(createElement(PingWorthSentence, { charts: charts() })));

    expect(text).toMatch(new RegExp(`${says.source}[\\s\\S]*${PINGS_SENTENCE}`));
  });
});
