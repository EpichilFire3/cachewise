import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { parseRoute, type Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { chainAt, elementsNamed, fillAt, type Placed, shapeIn, valueAt } from './controlRig';
import { HOUR, removeTempDirs, SEC, T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { cardAt, live, liveResponse, NOW } from './shellFixtures';
import { shellScreen } from './shellScreens';
import { attrOf } from './theme';

// Ticket #94, spec L1 Behaviour 21 (the rail's seven items), 22 (one scrolling row below 60rem), 23 (the Live now
// entries and the demo marker) and 24 (What-if at the address that showed Replay). The items' addresses and which one
// is current are in shellMarkup.test.ts and conceptRoute.test.ts. The suite has no layout, so one row that scrolls is
// read as the rules that make it (controlRig.ts).

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

function shell(route: Route, response: LiveResponse = liveResponse([]), now = NOW): string {
  return renderSeeded([[['live'], response]], createElement(Shell, { route }), now);
}

/** What stands before a screen's main content. */
const frameOf = (markup: string): string => markup.slice(0, markup.search(/<main\b/));

/** The rail's items: its links to screens. With no live session it holds no other. */
const itemsIn = (markup: string): Placed[] => elementsNamed(frameOf(markup), ['a']).filter(({ open }) => (attrOf(open, 'href') ?? '').startsWith('#/'));

describe('the items of the rail', () => {
  it('names the seven items in order', () => {
    expect(itemsIn(shell({ name: 'live' })).map(({ whole }) => textIn(whole))).toEqual(['Home', 'Guide', 'Live', 'Continue', 'What-if', 'Reimagined agents', 'Settings']);
  });

  it('draws a different icon on each of the seven items', () => {
    const shapes = itemsIn(shell({ name: 'live' })).map(({ whole }) => shapeIn(whole));

    expect({ drawn: shapes.filter((shape) => shape !== '').length, different: new Set(shapes).size }).toEqual({ drawn: 7, different: 7 });
  });

  it('fills the background of the current item', () => {
    const markup = shell({ name: 'live' });
    const fills = itemsIn(markup).map(({ open, at }) => ({ current: attrOf(open, 'aria-current') === 'page', fill: fillAt(chainAt(markup, at)) }));

    const current = fills.filter((item) => item.current).map(({ fill }) => fill);
    const others = fills.filter((item) => !item.current).map(({ fill }) => fill);
    expect({ items: current.length, filled: current.every((fill) => fill !== null), shared: others.some((fill) => fill === current[0]) }).toEqual({ items: 1, filled: true, shared: false });
  });

  // 60rem is 960 px.
  const widths: { width: number }[] = [{ width: 390 }, { width: 959 }];

  it.each(widths)('lays the items on one scrolling row at $width px', ({ width }) => {
    const markup = shell({ name: 'live' });
    const link = chainAt(markup, itemsIn(markup)[0]?.at ?? 0);
    const around = link.slice(0, -1).map((_el, i) => link.slice(0, i + 1));
    const row = around.filter((chain) => chain.at(-1)?.tag !== 'li').at(-1) ?? [];

    const flow = [valueAt(row, ['flex-wrap', 'flex-flow'], width), valueAt(row, ['flex-direction', 'flex-flow'], width)].join(' ');
    expect({
      row: /flex/.test(valueAt(row, ['display'], width) ?? ''),
      stacks: /\bcolumn/.test(flow),
      wraps: /\bwrap\b/.test(flow),
      scrolls: around.some((chain) => /^(?:auto|scroll)\b/.test(valueAt(chain, ['overflow', 'overflow-x'], width) ?? '')),
    }).toEqual({ row: true, stacks: false, wraps: false, scrolls: true });
  });
});

describe('the Live now entries', () => {
  // The session wrote a 1-hour cache at T0, so 2:32 is left 57 minutes and 28 seconds later.
  it("shows a Warm session's name and 2:32 in an entry that links to Live", () => {
    const now = T0 + HOUR - 2 * MIN - 32 * SEC;
    const markup = frameOf(shell({ name: 'settings' }, { ...liveResponse([live('live-a', 'Lens study', cardAt('end_turn', now))]), now }, now));

    const entries = elementsNamed(markup, ['a']).filter(({ whole }) => textIn(whole).includes('Lens study'));

    expect(entries.map(({ open, whole }) => ({ href: attrOf(open, 'href'), text: textIn(whole) }))).toEqual([{ href: '#/live', text: expect.stringMatching(/\bLens study\b.*(?<![\d:])2:32(?![\d:])/) }]);
  });
});

describe('the demo marker', () => {
  it('draws the demo marker as a tinted pill with an icon', () => {
    const markup = shell({ name: 'notFound' }, { ...liveResponse([]), demo: true });
    const text = frameOf(markup).indexOf('Demo data');
    // The smallest element around the words that also holds an icon.
    const pill = elementsNamed(markup, ['[a-z][\\w-]*']).filter(({ at, whole }) => at < text && at + whole.length > text && whole.includes('<svg')).at(-1);
    if (pill === undefined) throw new Error('the rail shows no demo marker with an icon');
    const chain = chainAt(markup, pill.at);

    expect({ words: textIn(pill.whole), tinted: fillAt(chain) !== null, rounded: valueAt(chain, ['border-radius']) !== undefined }).toEqual({ words: 'Demo data', tinted: true, rounded: true });
  });
});

describe('the words of the frame', () => {
  it('shows the title What-if at the address that showed Replay', async () => {
    const headings = elementsNamed(await shellScreen(parseRoute('#/replay')), ['h1']).map(({ whole }) => textIn(whole));

    expect(headings).toEqual(['What-if']);
  });

  // Behaviour 1 lists the words. Each screen's own sentences belong to that screen's ticket.
  it('uses none of the retired words in the frame every screen shares', () => {
    const retired = /\b(?:rewrites?|prefix|wake cost|exposure|hosted session|stale shelf|away gap|near miss|ceiling|not saved|read from scratch|policy|tie|verdict)\b/gi;
    const text = textIn(frameOf(shell({ name: 'replay' }, { ...liveResponse([live('live-a', 'Alpha')]), demo: true })));

    expect({ drawn: text.includes('What-if'), retired: text.match(retired) ?? [] }).toEqual({ drawn: true, retired: [] });
  });
});
