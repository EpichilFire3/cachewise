import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { replayHistory } from '../core/replay';
import { LineChart } from '../ui/components/LineChart';
import { buildSession } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { SEC, T0 } from './jsonl';
import { PRICES, req } from './replayFixtures';

// Bug #8: taking a minimum or maximum by spreading an array into call arguments overflows the
// stack once the array holds a history's worth of values.
const REQUESTS = 200_000;

describe('a history of any size', () => {
  const lines = Array.from({ length: REQUESTS }, (_, i) => req(`msg_${i}`, T0 + i * SEC, i === 0 ? { write1h: 1_000 } : { read: 1_000 }));
  // jsonl(...lines) would itself spread 200,000 arguments.
  const big = buildSession('big', 'proj-a', parseTranscript(lines.map((line) => `${line}\n`).join('')), [], PRICES).view;

  it('starts the session at its first request', () => {
    expect(big.startTs).toBe(T0);
  });

  it('replays every request, across all policies, into its totals and cumulative series', () => {
    const result = replayHistory([big], PRICES);

    expect({ points: result.cumulative.length, actual: result.policies.find((p) => p.id === 'actual')?.total.point }).toEqual({
      points: 241,
      actual: expect.any(Number),
    });
  });

  it('draws a line chart of that many points', () => {
    const points = Array.from({ length: REQUESTS }, (_, i) => ({ x: i, y: i % 7 }));
    const markup = renderToStaticMarkup(
      createElement(LineChart, { title: 'Big', series: [{ id: 'a', label: 'A', points: points.map((p) => ({ ...p, tip: '' })) }], formatX: String, formatY: String }),
    );

    expect(markup).toContain('aria-label="Big"');
  });
});
