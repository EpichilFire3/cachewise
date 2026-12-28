import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Replay } from '../ui/screens/Replay';
import { replay } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { tableHeaded } from './statementText';
import { responseOf, sectionUnder } from './verdictFixtures';

// Spec Behaviour 59: under the histogram "a three-row table Break / Do this / Cost per return reads "Under 5 min /
// Nothing", "5 min to 1 h / 1-hour cache" and "Over 1 h / Let it go cold", each with its estimate". The form of the
// estimate is in replayChartCosts.test.ts. Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

const HEADING = 'how long are your breaks?';

describe('the break table', () => {
  it('says what to do for each length of break', () => {
    const { headings, rows } = tableHeaded(sectionUnder(renderSeeded([[['replay'], responseOf(replay())]], createElement(Replay), NOW), HEADING), /^do this$/);

    expect({ headings, rows }).toEqual({
      headings: ['break', 'do this', 'cost per return'],
      rows: [
        ['under 5 min', 'nothing', expect.stringContaining('$')],
        ['5 min to 1 h', '1-hour cache', expect.stringContaining('$')],
        ['over 1 h', 'let it go cold', expect.stringContaining('$')],
      ],
    });
  });
});

// "What-if has no zone strip, no dot strip, no notify table, no build-up chart and no next-ping chart", and the answer
// carries no field that nothing reads.
describe('the replay answer', () => {
  it('carries none of the fields of the removed charts', () => {
    expect(Object.keys(replay()).filter((field) => ['charts', 'cumulative'].includes(field))).toEqual([]);
  });
});
