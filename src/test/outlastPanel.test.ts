import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { OVER_LABEL, UNDER_LABEL } from '../ui/lib/timeAxis';
import { Replay } from '../ui/screens/Replay';
import { inMode, unread } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { replay } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { elementAt } from './theme';
import { axisStart, brk } from './timeAxisRig';
import { responseOf, sectionUnder } from './verdictFixtures';

// Spec Behaviour 59: ""How long are your breaks?" is one histogram of break lengths on the existing time axis, with each
// bar split Warm and Cold". The table under it is in zones.test.ts. Text is lower case.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const HEADING = 'how long are your breaks?';

/** Three warm breaks and two cold ones of one length, so one bar holds them all; replay()'s own history has no break. */
const fiveBreaks = (): ReplayResult => {
  const cold = { isColdReturn: true, tokens: 40_000 };
  return { ...replay(), breaks: [brk(10), brk(10), brk(10, { busy: true }), brk(10, cold), brk(10, cold)], counts: { breaks: 5, sessions: 1 } };
};

describe('the breaks panel', () => {
  it('draws one histogram on the time axis', () => {
    const section = sectionUnder(renderSeeded([[['replay'], responseOf(fiveBreaks())]], createElement(Replay), NOW), HEADING);
    const onAxis = [...section.matchAll(/<svg\b/g)].filter((m) => elementAt(section, m.index ?? 0).includes(UNDER_LABEL));

    expect({ drawings: onAxis.length, bothSlots: elementAt(section, axisStart(section)).includes(OVER_LABEL) }).toEqual({ drawings: 1, bothSlots: true });
  });

  // The table under the histogram says cold too, so what stands before it is read.
  it('names the two parts of a bar, warm and cold', () => {
    const section = sectionUnder(renderSeeded([[['replay'], responseOf(fiveBreaks())]], createElement(Replay), NOW), HEADING);
    const text = said(section.split('<table')[0] ?? '');

    expect({ warm: /\bwarm\b/.test(text), cold: /\bcold\b/.test(text) }).toEqual({ warm: true, cold: true });
  });

  it('counts the breaks of the loaded history in the values table in Accessible', async () => {
    const build = async () => createElement((await import('../ui/screens/Replay')).Replay);
    const found = await inMode(
      'accessible',
      build,
      (page) => {
        const rows = [...sectionUnder(page.markup(), HEADING).matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => said(m[0]));
        return { counted: rows.some((row) => /\b3\b/.test(row) && /\b2\b/.test(row)), unread: unread(page.root, ['warm', 'cold']) };
      },
      [[['replay'], responseOf(fiveBreaks())]],
    );

    expect(found).toEqual({ counted: true, unread: [] });
  });
});
