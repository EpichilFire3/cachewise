import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Money } from '../core/pricing';
import type { Charts } from '../core/replayCharts';
import { formatRange, shortDifference, usd } from '../core/wording';
import { LineChart } from '../ui/components/LineChart';
import { NextPingChart } from '../ui/screens/ReplayCharts';
import { textOf } from './liveFixtures';
import { PREFIX, PRICE, REPLAY_MODEL } from './replayFixtures';

// Ticket #21: a negative amount of money is written with the minus sign before the currency sign wherever money
// is formatted, and a line chart whose lowest value is negative labels that value on its axis minus first
// ("$-0.0111" was seen on the value-of-the-next-ping chart). The decimals are those of spec ui-declutter
// Behaviour 3 (ticket #93): two under $10, and a table cell's difference reads "+$1.02" or "-$2.64".

describe('usd', () => {
  const rows: { name: string; n: number; text: string }[] = [
    { name: 'a negative amount of cents with the minus first', n: -0.0111, text: '-$0.01' },
    { name: 'a negative amount of dollars with the minus first', n: -2.5, text: '-$2.50' },
    { name: 'a positive amount of cents with no sign', n: 0.0111, text: '$0.01' },
    { name: 'zero with no sign', n: 0, text: '$0.00' },
  ];

  it.each(rows)('writes $name', ({ n, text }) => {
    expect(usd(n)).toBe(text);
  });
});

describe('shortDifference', () => {
  const rows: { name: string; cost: Money; text: string }[] = [
    { name: 'a lower cost with the minus first', cost: { point: -2.64, low: -3.3, high: -2.1 }, text: '-$2.64' },
    { name: 'a higher cost with a plus', cost: { point: 1.02, low: 0.8, high: 1.3 }, text: '+$1.02' },
  ];

  it.each(rows)('writes $name', ({ cost, text }) => {
    expect(shortDifference({ tokens: 100_000, cost })).toBe(text);
  });
});

describe('formatRange', () => {
  it('writes both ends of a negative range with the minus first', () => {
    const text = formatRange({ point: -0.015, low: -0.02, high: -0.01 }) ?? '';

    expect({ low: text.includes('-$0.02'), high: text.includes('-$0.01'), misplaced: text.includes('$-') }).toEqual({ low: true, high: true, misplaced: false });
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
      createElement(LineChart, { title: 'Line', series, formatX: (x: number) => `${x} min`, formatY: (y: number) => usd(y) }),
    );

    expect(drawnText(markup)).toContain('-$0.01');
  });

  // value = P x penalty - ping cost (NextPingPoint): 0 x 0.1222 - 0.0111 = -0.0111; 0.5 x 0.1222 - 0.0111 = 0.05.
  it("labels the next-ping chart's negative axis value with the minus first", () => {
    const charts: Charts = {
      median: { tokens: PREFIX, model: REPLAY_MODEL, price: PRICE },
      zones: [],
      nextPing: [
        { minutes: 5, probability: 0, value: -0.0111 },
        { minutes: 10, probability: 0.5, value: 0.05 },
      ],
      nonBusyCount: 30,
      pingCost: 0.0111,
      penalty: 0.1222,
    };

    const text = drawnText(renderToStaticMarkup(createElement(NextPingChart, { charts })));

    expect({ minusFirst: /-\$\d/.test(text), misplaced: text.includes('$-') }).toEqual({ minusFirst: true, misplaced: false });
  });
});
