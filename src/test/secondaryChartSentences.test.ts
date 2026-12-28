import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Replay } from '../ui/screens/Replay';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf } from './verdictFixtures';

// Spec Behaviour 59: "What-if has ... no build-up chart and no next-ping chart". The history has forty breaks and a ping
// policy cheaper than actual, with which both were drawn. Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

describe('the two secondary charts of What-if', () => {
  const gone: { chart: string; words: RegExp }[] = [
    { chart: 'build-up', words: /when did the difference build up|\bbuild-up\b/ },
    { chart: 'next-ping', words: /how long were pings worth sending|\bnext ping\b/ },
  ];

  it.each(gone)('leave no $chart chart on the screen', ({ words }) => {
    const result = withBreaks(costing({ smartKeepWarm: { cost: 80, written: 3_000_000, pings: 5 }, all1h: { cost: 90, written: 4_000_000 } }));

    const text = said(renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW));

    expect({ drawn: text.includes('how long are your breaks?'), left: words.exec(text)?.[0] }).toEqual({ drawn: true, left: undefined });
  });
});
