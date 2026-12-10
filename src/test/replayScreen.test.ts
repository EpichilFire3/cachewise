import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { buildCharts } from '../core/replayCharts';
import { replayHistory } from '../core/replay';
import { CumulativeChart, HistogramChart } from '../ui/screens/ReplayCharts';
import { T0 } from './jsonl';
import { MIN, PREFIX, PRICES, REPLAY_MODEL, req, session } from './replayFixtures';

// Spec Behaviour 21 and 18: the Replay screen draws the cumulative cost per policy with the
// "no caching" reference line, and the away-gap histogram with non-busy and busy series.

function replay() {
  return replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 10 * MIN, { read: PREFIX })])], PRICES);
}

describe('Replay charts markup', () => {
  it('draws a cumulative line for every policy', () => {
    const result = replay();

    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: result }));

    expect(result.policies.filter((p) => !markup.includes(p.label)).map((p) => p.id)).toEqual([]);
  });

  it('draws the no caching reference line on the cumulative chart', () => {
    const markup = renderToStaticMarkup(createElement(CumulativeChart, { replay: replay() }));

    expect(markup.toLowerCase()).toContain('no caching');
  });

  it('draws a non-busy series on the histogram', () => {
    const closed = [
      { end: T0 + 10 * MIN, durationMs: 10 * MIN, busy: false },
      { end: T0 + 60 * MIN, durationMs: 20 * MIN, busy: true },
    ];
    const charts = buildCharts(closed, [{ prefix: PREFIX, model: REPLAY_MODEL }], PRICES);

    const markup = renderToStaticMarkup(createElement(HistogramChart, { charts }));

    expect(markup.toLowerCase()).toContain('non-busy');
  });
});
