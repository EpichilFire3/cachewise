import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Window } from '../core/pricing';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { readHeatColour } from '../ui/lib/heat';
import { T0 } from './jsonl';
import { MIN } from './replayFixtures';

// Spec e3-landing-and-setup Behaviour 10 to 18, what is left of it: the colours of a cache that is read. The time-away
// slider they were written for is gone from Home and the Guide (spec ui-declutter-and-cache-actions Behaviour 30); the
// panel that replaces it is in workedExampleCosts.test.ts.

// The ramp of themeColours.test.ts: heat-0 #2b2a6b, the coldest, heat-1 #7a2a8f, heat-4 #f6c443, the hottest.
const COLDEST = /--heat-0|#2b2a6b|rgb\(43[, ]+42[, ]+107\)/i;

describe('readHeatColour', () => {
  const ends: { end: string; warmth: number; stop: RegExp }[] = [
    { end: 'hottest stop at 0 minutes away', warmth: 1, stop: /--heat-4|#f6c443|rgb\(246[, ]+196[, ]+67\)/i },
    { end: 'second-coldest stop at the end of the window', warmth: 0, stop: /--heat-1|#7a2a8f|rgb\(122[, ]+42[, ]+143\)/i },
  ];

  it.each(ends)('is the $end', ({ warmth, stop }) => {
    expect(readHeatColour(warmth)).toMatch(stop);
  });

  it('is never the coldest stop, and moves with the warmth', () => {
    const colours = [1, 0.75, 0.5, 0.25, 0.1, 0].map((warmth) => readHeatColour(warmth));

    expect({ coldest: colours.filter((colour) => COLDEST.test(colour)), different: new Set(colours).size }).toEqual({ coldest: [], different: 6 });
  });
});

describe('RequestTimeline', () => {
  const rows: { window: Window; gap: number }[] = [
    { window: '5m', gap: 5 },
    { window: '1h', gap: 59 },
    { window: '1h', gap: 60 },
  ];

  it.each(rows)('never draws a $gap-minute gap on the $window window in the coldest colour', ({ window, gap }) => {
    const requests = [T0, T0 + gap * MIN].map((ts) => ({ ts, window }));

    expect(renderToStaticMarkup(createElement(RequestTimeline, { requests }))).not.toMatch(COLDEST);
  });
});
