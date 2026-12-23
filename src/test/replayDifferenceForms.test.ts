import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { inMode } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { chartsOf, nonBusyGaps } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { elementAt, elementOf } from './theme';
import { costing, responseOf, sectionUnder } from './verdictFixtures';

// Spec e2-tokens-first Behaviour 7 over the Replay epic's "difference" (ticket #86, the owner's ruling): a panel that
// prints several differences says "at API prices" once, with the first, and the rest are plain. The panels are read as
// replayCosts.test.ts reads them, popovers out; the bars also in Accessible, where the values table prints each whisker's
// range. A working is not counted: in Accessible a sentence's working list (dl.working, the popovers of Regular) and a price
// line ("<model> at API prices: ...") are left out. Text is lower case (statementText.ts).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const BARS = 'which policy is cheapest?';
const BUILD_UP = 'when did the difference build up?';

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

/** How often a text says "at API prices", price lines aside, and whether it says it before its first dollar figure or inside the cost statement that holds it. */
function apiPricesIn(shown: string): { mentions: number; isWithFirstFigure: boolean } {
  const text = shown.replace(/at api prices:/g, 'price line:');
  const phrase = 'at api prices';
  const at = text.indexOf(phrase);
  const figure = text.indexOf('$');
  const open = text.lastIndexOf('(', figure);
  const isInStatement = figure !== -1 && open > text.lastIndexOf(')', figure) && at > open && at < text.indexOf(')', figure);
  return { mentions: text.split(phrase).length - 1, isWithFirstFigure: at !== -1 && (figure === -1 || at < figure || isInStatement) };
}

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

  // Mounting the whole screen on the fake page loads the application afresh: over 5 s on a busy machine (#69).
  it('under "Which policy is cheapest?" in Accessible, its values table printing each whisker\'s range', async () => {
    const markup = await inMode('accessible', async () => createElement((await import('../ui/screens/Replay')).Replay), (page) => page.markup(), [[['replay'], responseOf(spread())]]);
    const shown = markup.replace(/<dl\b[^>]*\bclass="working"[^>]*>[\s\S]*?<\/dl>/g, '');

    expect({ whiskers: shown.includes('Price range of the difference'), ...apiPricesIn(said(sectionUnder(shown, BARS))) }).toEqual({ whiskers: true, ...ONCE });
  }, 30_000);
});
