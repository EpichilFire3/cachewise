import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said, tableHeaded } from './statementText';
import { withBreaks } from './timeAxisRig';
import { costing, NAMES, responseOf, sectionUnder } from './verdictFixtures';

// Spec Behaviour 96: the caption under the ranked bars is "Bars show the saving against what you did. Longer saves
// more." Behaviour 56: the bars and the table hold "the options the person can turn on today", which a ping policy is not.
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
  it('have no row in the table, though one is the cheapest', () => {
    const { rows } = tableHeaded(sectionOf(costing({ smartKeepWarm: { cost: 80, written: 4_000_000, pings: 5 }, fixedPings: { cost: 85, written: 4_000_000, pings: 5 } })), /^vs you$/);

    expect({ rows: rows.length > 0, pings: rows.filter((row) => [NAMES.smartKeepWarm, NAMES.fixedPings].some((name) => (row[0] ?? '').includes(name)) || /\bpings?\b/.test(row[0] ?? '')) }).toEqual({ rows: true, pings: [] });
  });
});
