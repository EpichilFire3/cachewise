import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { inMode } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { OPTION_NAMES } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { elementAt, elementOf } from './theme';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf, sectionUnder } from './verdictFixtures';

// Ticket #93 Behaviour 3, 8 and 10 over What-if's opening sentence and its comparison (spec Behaviour 54 and 56): in
// Regular a difference is one estimate, and in Accessible its range; and the screen says "at API prices" once, in its
// line on estimates, so no panel says it. In a costing() history actual costs $100, $80 to $125. Text is lower case.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const BARS = 'which setting is cheapest?';

/** Everything on 1-hour cheapest, at $64 to $100: $16 to $25 less. Main chat at $76 to $118.75: $4.00 to $6.25 less. */
const spread = (): ReplayResult => withBreaks(costing({ all1h: { cost: 80, written: 4_000_000 }, mainOn1h: { cost: 95, written: 4_500_000 } }));

/** No option more than 2% from actual. */
const level = (): ReplayResult => withBreaks(costing({ all1h: { cost: 99, written: 4_900_000 } }));

const screenOf = (result: ReplayResult): string => renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW);

/** The first panel of the screen, which opens with the sentence. */
function firstPanel(markup: string): string {
  const at = [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].find((m) => elementOf(m[0]).classes.includes('panel'));
  if (at === undefined) throw new Error('the screen has no panel');
  return elementAt(markup, at.index ?? 0);
}

const mentions = (markup: string): number => said(markup).split('at api prices').length - 1;

/** The figures the text lacks. */
const lacking = (markup: string, figures: string[]): string[] => figures.filter((figure) => !said(markup).includes(figure));

describe('a saving and the differences beside it', () => {
  const regular: { panel: string; read: (markup: string) => string; figures: string[] }[] = [
    { panel: 'the opening sentence', read: firstPanel, figures: [`${OPTION_NAMES.all1h} would have saved ~$20 (20%)`] },
    { panel: '"Which setting is cheapest?"', read: (markup) => sectionUnder(markup, BARS), figures: ['~$20 less', '~$5.00 less'] },
  ];

  // By the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4) a difference is read in its bar, in words.
  it.each(regular)('are one estimate each in $panel', ({ read, figures }) => {
    const panel = read(screenOf(spread()));

    expect({ lacking: lacking(panel, figures), ranges: said(panel).match(/\$[\d.,]+ to \$[\d.,]+/g) }).toEqual({ lacking: [], ranges: null });
  });

  it.each([
    { history: 'when an option wins', result: spread },
    { history: 'when none does', result: level },
  ])('leave "at API prices" to the one line of the screen, $history', ({ result }) => {
    expect(mentions(screenOf(result()))).toBe(1);
  });

  const accessible: { panel: string; read: (markup: string) => string; figures: string[] }[] = [
    { panel: 'the opening sentence', read: firstPanel, figures: ['$16 to $25'] },
    { panel: '"Which setting is cheapest?"', read: (markup) => sectionUnder(markup, BARS), figures: ['$16', '$25', '$4.00', '$6.25'] },
  ];

  it.each(accessible)('print their range in Accessible, in $panel, with no working', async ({ read, figures }) => {
    const markup = await inMode('accessible', async () => createElement((await import('../ui/screens/Replay')).Replay), (page) => page.markup(), [[['replay'], responseOf(spread())]]);
    const panel = read(markup);

    expect({ lacking: lacking(panel, figures), working: panel.includes('class="working"'), mentions: mentions(markup) }).toEqual({ lacking: [], working: false, mentions: 1 });
  });
});
