import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LengthBin } from '../core/breaks';
import { BreakBars } from '../ui/components/BreakBars';
import { AXIS_TICKS, axisShare, OVER_LABEL, SLOTS, UNDER_LABEL } from '../ui/lib/timeAxis';
import { axisStart, fillsAt, standingAt } from './timeAxisRig';

// Spec Behaviour 59: the histogram of break lengths stands "on the existing time axis, with each bar split Warm and Cold
// and marks at 5 minutes and 1 hour". The axis is spec e4-replay-and-session-pages Behaviour 11's: "logarithmic from 1
// minute to 8 hours, ticks at 1, 5, 15, 60 and 240 minutes, and a labelled slot at each end for breaks under 1 minute
// and over 8 hours". Positions are shares of the chart's width.

const barsOf = (bins: LengthBin[]): string => renderToStaticMarkup(createElement(BreakBars, { title: 'Breaks', bins }));

describe('the time axis', () => {
  // ln(minutes) / ln(480), the axis running from 1 minute to 480; a shorter length and a longer one are at its ends.
  const places: { minutes: number; along: number }[] = [
    { minutes: 0, along: 0 },
    { minutes: 0.99, along: 0 },
    { minutes: 1, along: 0 },
    { minutes: 5, along: 0.2607 },
    { minutes: 60, along: 0.6632 },
    { minutes: 240, along: 0.8877 },
    { minutes: 480, along: 1 },
    { minutes: 6_000, along: 1 },
  ];

  it.each(places)('puts $minutes minutes at its share of a logarithmic axis', ({ minutes, along }) => {
    expect((axisShare(minutes) - SLOTS.under.to) / (SLOTS.over.from - SLOTS.under.to)).toBeCloseTo(along, 3);
  });

  it('draws the five ticks and labels both slots on the break bars', () => {
    // A label is the whole text of its element: "5 min" is not read out of "15 min".
    const written = [...barsOf([{ fromMin: 1, toMin: 5, warm: 3, cold: 2 }]).matchAll(/>([^<]+)</g)].map((m) => m[1] ?? '');

    expect({
      ticks: AXIS_TICKS.filter((tick) => written.includes(tick.label)).map((tick) => tick.minutes),
      slots: [UNDER_LABEL, OVER_LABEL].filter((label) => written.includes(label)),
    }).toEqual({ ticks: [1, 5, 15, 60, 240], slots: ['under 1 min', 'over 8 h'] });
  });

  // Each of the five ticks is drawn the same way, so a mark is what stands at its length besides the tick. The one bar
  // starts at 1 minute, so it stands at neither.
  it('draws a mark at 5 minutes and at 1 hour', () => {
    const markup = barsOf([{ fromMin: 1, toMin: 5, warm: 3, cold: 2 }]);

    const standing = (minutes: number): number => standingAt(markup, axisShare(minutes));
    expect({ five: standing(5) > standing(15), hour: standing(60) > standing(240) }).toEqual({ five: true, hour: true });
  });
});

describe('the two parts of a bar', () => {
  it('have two fills', () => {
    const [warm, cold] = [barsOf([{ fromMin: 5, toMin: 15, warm: 4, cold: 0 }]), barsOf([{ fromMin: 5, toMin: 15, warm: 0, cold: 4 }])];

    expect(fillsAt(warm, axisStart(warm))).not.toBe(fillsAt(cold, axisStart(cold)));
  });
});
