import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { inMode } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { chartsOf, nonBusyGaps } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { HOOK } from './shellScreens';
import { said } from './statementText';
import { elementAt, elementOf } from './theme';
import { costing, responseOf, sectionUnder } from './verdictFixtures';

// Ticket #93 Behaviour 3, 8 and 10 over the Replay epic's "difference": in Regular each difference is one estimate,
// "~$20 less", and in Accessible its range; and the screen says "at API prices" once, in its line on estimates, so no
// panel says it. In Regular the panels are read as replayCosts.test.ts reads them, popovers out. In a costing()
// history actual costs $100, $80 to $125. Text is lower case (statementText.ts).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const BARS = 'which policy is cheapest?';
const BUILD_UP = 'when did the difference build up?';
const NOTIFY = 'notify before cold';

/**
 * Smart keep-warm cheapest, all 1-hour also beating actual and all 5-minute dearer: two differences in the verdict, two
 * in the build-up. Smart keep-warm is $64 to $100, so $16 to $25 less; all 1-hour $76 to $118.75, $4 to $6.25 less;
 * all 5-minute $88 to $137.50, $8 to $12.50 more.
 */
const spread = (): ReplayResult => ({
  ...costing({ smartKeepWarm: { cost: 80, written: 4_000_000, pings: 5 }, all1h: { cost: 95, written: 4_500_000 }, all5m: { cost: 110, written: 6_000_000 } }),
  charts: chartsOf(nonBusyGaps()).charts,
});

/** No policy more than 2% from actual: the build-up sentence holds no figure, its chart does. */
const level = (): ReplayResult => ({ ...costing({ all1h: { cost: 99, written: 4_900_000 } }), charts: chartsOf(nonBusyGaps()).charts });

const screenOf = (result: ReplayResult): string => renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW);

/** The panels of the screen, in order, as replayPanels.test.ts finds them. */
const panelsOf = (markup: string): string[] =>
  [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].filter((m) => elementOf(m[0]).classes.includes('panel')).map((m) => elementAt(markup, m.index ?? 0));

const mentions = (markup: string): number => said(markup).split('at api prices').length - 1;

/** The figures the text lacks. */
const lacking = (markup: string, figures: string[]): string[] => figures.filter((figure) => !said(markup).includes(figure));

describe('a panel of several differences', () => {
  const regular: { panel: string; read: (markup: string) => string; differences: string[] }[] = [
    { panel: 'the verdict, naming a ping policy and then the cheapest cache window', read: (markup) => panelsOf(markup)[0] ?? '', differences: ['~$20 less', '~$5.00 less'] },
    { panel: '"When did the difference build up?", naming the lowest and the highest', read: (markup) => sectionUnder(markup, BUILD_UP), differences: ['~$20 less', '~$10 more'] },
  ];

  it.each(regular)('gives each as one estimate in $panel', ({ read, differences }) => {
    const panel = read(screenOf(spread()));

    expect({ lacking: lacking(panel, differences), ranges: said(panel).match(/\$[\d.,]+ to \$[\d.,]+/g) }).toEqual({ lacking: [], ranges: null });
  });

  it.each([
    { history: 'when a policy moved more than 2%', result: spread },
    { history: 'when no policy moved more than 2%', result: level },
  ])('leaves "at API prices" to the one line of the screen, $history', ({ result }) => {
    expect(mentions(screenOf(result()))).toBe(1);
  });

  // The notify table's tokens are all priced, at a confirmed price: its counts are the figures a range would stand beside.
  const accessible: { panel: string; read: (markup: string) => string; figures: string[] }[] = [
    { panel: 'the verdict', read: (markup) => panelsOf(markup)[0] ?? '', figures: ['1,000,000 fewer tokens', '$16 to $25 less', '500,000 fewer tokens', '$4.00 to $6.25 less'] },
    { panel: '"Which policy is cheapest?"', read: (markup) => sectionUnder(markup, BARS), figures: ['$16', '$25'] },
    { panel: '"When did the difference build up?"', read: (markup) => sectionUnder(markup, BUILD_UP), figures: ['$16 to $25 less', '$8.00 to $13 more'] },
    { panel: '"Notify before cold"', read: (markup) => sectionUnder(markup, NOTIFY), figures: ['2,300,000', '5,100,000'] },
  ];

  it.each(accessible)('prints its figures in full in Accessible, in $panel, with no working', async ({ read, figures }) => {
    const data = { ...responseOf(spread()), hook: HOOK };
    const markup = await inMode('accessible', async () => createElement((await import('../ui/screens/Replay')).Replay), (page) => page.markup(), [[['replay'], data]]);
    const panel = read(markup);

    expect({ lacking: lacking(panel, figures), working: panel.includes('class="working"'), mentions: mentions(markup) }).toEqual({ lacking: [], working: false, mentions: 1 });
  });
});
