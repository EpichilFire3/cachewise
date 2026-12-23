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
import { apiPricesIn, said } from './statementText';
import { elementAt, elementOf } from './theme';
import { costing, responseOf, sectionUnder } from './verdictFixtures';

// Spec e2-tokens-first Behaviour 7 over the Replay epic's "difference" (ticket #86, the owner's ruling; spec e4 Addendum 2,
// Behaviour 50 and 51): a panel that prints several differences says "at API prices" once, with the first, and the rest are
// plain. In Regular the panels are read as replayCosts.test.ts reads them, popovers out. In Accessible every printed working
// is read too: a working's term repeats its figure, so on Replay it is the plain form (ticket #84, the owner's ruling), and the
// bars' values table prints each whisker's range. Text is lower case (statementText.ts).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const BARS = 'which policy is cheapest?';
const BUILD_UP = 'when did the difference build up?';
const NOTIFY = 'notify before cold';

/** Smart keep-warm cheapest, all 1-hour also beating actual and all 5-minute dearer: two differences in the verdict, two in the build-up. */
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

const ONCE = { mentions: 1, isWithFirstFigure: true };

describe('a panel of several differences says "at API prices" once, with its first dollar figure', () => {
  it('in the verdict, naming a ping policy and then the cheapest cache window', () => {
    expect(apiPricesIn(said(panelsOf(screenOf(spread()))[0] ?? ''))).toEqual(ONCE);
  });

  it.each([
    { history: 'naming the lowest and the highest', result: spread },
    { history: 'when no policy moved more than 2%', result: level },
  ])('under "When did the difference build up?", $history', ({ result }) => {
    expect(apiPricesIn(said(sectionUnder(screenOf(result()), BUILD_UP)))).toEqual(ONCE);
  });

  const accessible: { panel: string; read: (markup: string) => string }[] = [
    { panel: 'the verdict', read: (markup) => panelsOf(markup)[0] ?? '' },
    { panel: '"Which policy is cheapest?"', read: (markup) => sectionUnder(markup, BARS) },
    { panel: '"When did the difference build up?"', read: (markup) => sectionUnder(markup, BUILD_UP) },
    { panel: '"Notify before cold"', read: (markup) => sectionUnder(markup, NOTIFY) },
  ];

  it.each(accessible)('in Accessible, in $panel, its printed workings read with it', async ({ read }) => {
    const data = { ...responseOf(spread()), hook: HOOK };
    const panel = read(await inMode('accessible', async () => createElement((await import('../ui/screens/Replay')).Replay), (page) => page.markup(), [[['replay'], data]]));

    expect({ printed: panel.includes('class="working"'), ...apiPricesIn(said(panel)) }).toEqual({ printed: true, ...ONCE });
  });
});
