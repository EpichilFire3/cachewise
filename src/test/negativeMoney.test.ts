import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Charts } from '../core/replayCharts';
import { LineChart } from '../ui/components/LineChart';
import { formatMoney, usd } from '../ui/lib/format';
import { NextPingChart } from '../ui/screens/ReplayCharts';
import { textOf } from './liveFixtures';
import { PREFIX, PRICE, REPLAY_MODEL } from './replayFixtures';

// Ticket #21 (no spec, the ticket body is the authority): a negative amount of money is written with
// the minus sign before the currency sign, "-$0.0111" for -0.0111 at four decimals, wherever money is
// formatted, and a positive or zero amount as before. A line chart whose lowest value is negative labels
// that value on its axis minus first ("$-0.0111" was seen on the value-of-the-next-ping chart). Positive
// and zero figures are the ticket's own "$-0.0111" with the sign set aside (Ruling in the ledger).

describe('usd', () => {
  const rows: { name: string; n: number; decimals: number; text: string }[] = [
    { name: 'a negative amount at 4 decimals with the minus first', n: -0.0111, decimals: 4, text: '-$0.0111' },
    { name: 'a negative amount at 2 decimals with the minus first', n: -2.5, decimals: 2, text: '-$2.50' },
    { name: 'a positive amount at 4 decimals unchanged', n: 0.0111, decimals: 4, text: '$0.0111' },
    { name: 'zero at 4 decimals unchanged', n: 0, decimals: 4, text: '$0.0000' },
  ];

  it.each(rows)('writes $name', ({ n, decimals, text }) => {
    expect(usd(n, decimals)).toBe(text);
  });
});

describe('formatMoney', () => {
  it('writes a negative single figure with the minus first', () => {
    expect(formatMoney({ point: -0.0111, low: -0.0111, high: -0.0111 }, 4)).toBe('-$0.0111');
  });

  it('writes both ends of a negative range with the minus first', () => {
    const text = formatMoney({ point: -0.015, low: -0.02, high: -0.01 }, 4);

    expect({ low: text.includes('-$0.0200'), high: text.includes('-$0.0100'), misplaced: text.includes('$-') }).toEqual({
      low: true,
      high: true,
      misplaced: false,
    });
  });
});

/** The text a reader sees on the drawing, its hover titles left out. */
function drawnText(markup: string): string {
  return textOf(markup.replace(/<title[^>]*>[\s\S]*?<\/title>/g, ''));
}

describe('charts', () => {
  it('labels the lowest negative value of a line chart with the minus first', () => {
    const series = [
      {
        id: 'value',
        label: 'Value',
        points: [
          { x: 0, y: -0.0111, tip: 'POINT-A' },
          { x: 10, y: 0.05, tip: 'POINT-B' },
        ],
      },
    ];

    const markup = renderToStaticMarkup(
      createElement(LineChart, { title: 'Line', series, formatX: (x: number) => `${x} min`, formatY: (y: number) => usd(y, 4) }),
    );

    expect(drawnText(markup)).toContain('-$0.0111');
  });

  // value = P x penalty - ping cost (NextPingPoint): 0 x 0.1222 - 0.0111 = -0.0111; 0.5 x 0.1222 - 0.0111 = 0.05.
  it("labels the next-ping chart's negative axis value with the minus first", () => {
    const median = { tokens: PREFIX, model: REPLAY_MODEL, price: PRICE };
    const charts: Charts = {
      histogram: [],
      median,
      breakEven: [],
      awayMarks: [],
      awayBeyondRange: 0,
      nextPing: [
        { minutes: 5, probability: 0, value: -0.0111 },
        { minutes: 10, probability: 0.5, value: 0.05 },
      ],
      nonBusyCount: 30,
      pingCost: 0.0111,
      penalty: 0.1222,
    };

    const text = drawnText(renderToStaticMarkup(createElement(NextPingChart, { charts, median })));

    expect({ minusFirst: /-\$\d/.test(text), misplaced: text.includes('$-') }).toEqual({ minusFirst: true, misplaced: false });
  });
});
