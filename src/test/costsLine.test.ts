import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Route, routeFragment } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { figureScreens } from './figureScreens';
import { removeTempDirs } from './jsonl';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 8 (ticket #93): a screen that shows a dollar figure says "Costs are
// estimates at API prices." once, followed by the link "How costs are estimated" to the price table in Settings; the
// words "at API prices" appear nowhere else on it. Settings and the concept do not carry the line. All sessions, a
// session, What-if and the Guide are read by sessionsCosts, sessionDetailCosts, replayCosts and guideScreen.
// Text is lower case (statementText.ts). Live has two cards.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

async function markupOf(route: Route): Promise<string> {
  const { data } = await figureScreens();
  return renderSeeded(data, createElement(Shell, { route }), NOW);
}

const LINE = 'costs are estimates at api prices.';

describe('the line about costs', () => {
  const carrying: { name: string; route: Route }[] = [
    { name: 'Live with two cards', route: { name: 'live' } },
    { name: 'Continue', route: { name: 'continue' } },
    { name: 'Home', route: { name: 'home' } },
  ];

  it.each(carrying)('is said once on $name, with its link to the price table', async ({ route }) => {
    const markup = await markupOf(route);

    const text = said(markup);
    const link = /<a\b[^>]*\shref="([^"]*)"[^>]*>(?:(?!<\/a>)[\s\S])*how costs are estimated/i.exec(markup)?.[1];
    expect({ mentions: text.split('at api prices').length - 1, line: text.includes(`${LINE} how costs are estimated`), link }).toEqual({
      mentions: 1,
      line: true,
      link: expect.stringContaining(routeFragment({ name: 'settings', section: 'prices' })),
    });
  });

  const without: { name: string; route: Route; shown: string }[] = [
    // Behaviour 67: under the price table, "Prices last checked <date>. Costs are estimates."
    { name: 'Settings', route: { name: 'settings' }, shown: 'prices last checked' },
    { name: 'the concept', route: { name: 'concept' }, shown: 'if your agent managed its cache' },
  ];

  it.each(without)('is not on $name', async ({ route, shown }) => {
    const text = said(await markupOf(route));

    expect({ drawn: text.includes(shown), line: text.includes(LINE) }).toEqual({ drawn: true, line: false });
  });
});
