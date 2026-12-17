import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveCard } from '../ui/components/LiveCard';
import { Tip } from '../ui/components/Tip';
import { removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { popovers, renderSeeded } from './screens';
import { NOW, WAITING } from './shellFixtures';
import { keyboardStops, SCREENS, shellScreen } from './shellScreens';
import { attrOf, buttonsIn } from './theme';

// Ticket #25, criterion 5 (WCAG 4.1.2, 1.3.1, 2.1.1), repaired for ticket #49 Behaviour 16: "In Regular, a
// figure's working ... open in a popover built on the browser's own popover feature. A popover opens on
// pointer hover and on keyboard focus of its trigger ... Every trigger is focusable and tied to its popover
// for assistive technology. The browser's native `title` tooltip is not used for any of this. No "Show
// details" button exists." Read from rendered markup in Regular (no stored mode): each figure's trigger,
// which names its popover in `popovertarget`, is a keyboard stop and is described by that popover, and no
// button says show details.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** An attribute's value read by name case-insensitively: HTML attribute names are, and React writes `popoverTarget`. */
function attr(openTag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(openTag)?.[1];
}

/** The opening tags of the popover triggers: elements naming their popover in `popovertarget` (any letter case). */
function triggers(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*\spopovertarget="[^"]*"[^>]*>/gi)].map((m) => m[0]);
}

/** Whether a keyboard's Tab lands on the element: a stop by the shared helper, or a non-negative tabindex in any letter case. */
function tabbable(tag: string, stops: string[]): boolean {
  if (stops.includes(tag)) return true;
  const tabindex = attr(tag, 'tabindex');
  return tabindex !== undefined && !tabindex.trim().startsWith('-');
}

/** The opening tags of the popovers. */
function popoverTags(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*\spopover(?=[\s=>/])[^>]*>/g)].map((m) => m[0]);
}

/** What is wrong with each trigger: not a keyboard stop, not described by its popover, or no popover with that id. */
function untied(markup: string): string[] {
  const stops = keyboardStops(markup).map((stop) => stop.tag);
  const ids = popoverTags(markup).map((tag) => attrOf(tag, 'id'));
  return triggers(markup).flatMap((tag) => {
    const target = attr(tag, 'popovertarget');
    const problems: string[] = [];
    if (!tabbable(tag, stops)) problems.push('not a keyboard stop');
    if (attr(tag, 'aria-describedby') !== target) problems.push('not described by its popover');
    if (target === undefined || target === '' || !ids.includes(target)) problems.push('no popover has its id');
    return problems.map((problem) => `${tag}: ${problem}`);
  });
}

/** The buttons whose text says show details. */
function showDetails(markup: string): string[] {
  return buttonsIn(markup)
    .map((b) => `${textOf(b.inner)} ${(attrOf(b.tag, 'aria-label') ?? '').toLowerCase()}`.trim())
    .filter((text) => text.includes('show details'));
}

/** Elements carrying a title attribute, a link or a button (a session's name) left out: the native tooltip. */
function titled(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
    .map((m) => m[0])
    .filter((tag) => attrOf(tag, 'title') !== undefined && !/^<(a|button)\b/.test(tag));
}

function threeFigures(): string {
  return renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      createElement(Tip, { tip: 'alpha inputs qx1', children: '12' }),
      createElement(Tip, { tip: 'bravo inputs qx2', children: '34' }),
      createElement(Tip, { tip: 'charlie inputs qx3', children: '56' }),
    ),
  );
}

describe('a figure in Regular', () => {
  it('opens its working in a popover, which holds the working', () => {
    const markup = renderToStaticMarkup(createElement(Tip, { tip: 'alpha inputs qx1', children: '12' }));

    expect(popovers(markup).some((text) => text.includes('alpha inputs qx1'))).toBe(true);
  });

  it("makes the figure's trigger a keyboard stop described by its popover", () => {
    const markup = renderToStaticMarkup(createElement(Tip, { tip: 'alpha inputs qx1', children: '12' }));

    expect({ triggers: triggers(markup).length, untied: untied(markup) }).toEqual({ triggers: 1, untied: [] });
  });

  it('gives each of three figures its own trigger, each a keyboard stop tied to its own popover', () => {
    const markup = threeFigures();
    const ids = triggers(markup).map((tag) => attr(tag, 'popovertarget'));

    expect({ triggers: ids.length, distinct: new Set(ids).size, untied: untied(markup) }).toEqual({ triggers: 3, distinct: 3, untied: [] });
  });

  it('keeps each working in a popover of its own', () => {
    const texts = popovers(threeFigures());

    expect(['alpha inputs qx1', 'bravo inputs qx2', 'charlie inputs qx3'].map((tip) => texts.filter((text) => text.includes(tip)).length)).toEqual([1, 1, 1]);
  });

  it('gives no figure a native title tooltip', () => {
    expect(titled(threeFigures())).toEqual([]);
  });

  it('draws a Show details button on no figure', () => {
    expect(showDetails(threeFigures())).toEqual([]);
  });
});

describe('a live card in Regular', () => {
  it('ties every figure trigger to a popover, draws no Show details button and uses no title tooltip', () => {
    const markup = renderSeeded([], createElement(LiveCard, { card: WAITING }), NOW);

    expect({
      figures: triggers(markup).length > 0,
      untied: untied(markup),
      buttons: showDetails(markup),
      titled: titled(markup),
    }).toEqual({ figures: true, untied: [], buttons: [], titled: [] });
  });
});

describe('on a screen in Regular', () => {
  const figured = SCREENS.filter((s) => ['Live', 'Sessions', 'Session detail', 'Replay', 'Settings'].includes(s.name));

  it.each(figured)('ties every figure trigger on $name to a popover and makes it a keyboard stop', async ({ route }) => {
    const markup = await shellScreen(route);

    expect({ figures: triggers(markup).length > 0, untied: untied(markup) }).toEqual({ figures: true, untied: [] });
  });

  it.each(figured)('draws no Show details button on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect(showDetails(markup)).toEqual([]);
  });

  it.each(figured)('uses no native title tooltip on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect(titled(markup)).toEqual([]);
  });
});
