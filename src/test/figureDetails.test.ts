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

// Ticket #25, criterion 5 (WCAG 4.1.2, 1.3.1, 2.1.1), Behaviour 16, and spec ui-declutter Behaviour 6 and 7 (ticket
// #93): a rounded figure's tooltip "opens on hover and on keyboard focus" and "its text is also the figure's
// accessible description". Read from rendered markup in Regular (no stored mode): a trigger is the element whose
// `aria-describedby` names a popover, every popover that holds text has one, and Tab stops on it. A chart's marks
// share one popover, and Tab stops on the first of them alone. The browser's native `title` tooltip is not used,
// and no button says show details.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** An attribute's value read by name case-insensitively: HTML attribute names are, and React writes `popoverTarget`. */
function attr(openTag: string, name: string): string | undefined {
  return new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(openTag)?.[1];
}

/** Each popover trigger, an element whose `aria-describedby` names a popover on the page: its opening tag and that popover's id. */
function triggers(markup: string): { tag: string; popover: string }[] {
  const ids = popoverTags(markup).map((tag) => attrOf(tag, 'id'));
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*\saria-describedby="[^"]*"[^>]*>/g)].flatMap((m) => {
    const tag = m[0];
    const popover = (attrOf(tag, 'aria-describedby') ?? '').split(/\s+/).find((id) => ids.includes(id));
    return popover === undefined ? [] : [{ tag, popover }];
  });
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

/** What is wrong with each popover: it holds text and describes no element, or no element it describes is a keyboard stop. */
function untied(markup: string): string[] {
  const stops = keyboardStops(markup).map((stop) => stop.tag);
  const all = triggers(markup);
  const texts = popovers(markup);
  return popoverTags(markup).flatMap((popover, i) => {
    const own = all.filter((trigger) => trigger.popover === attrOf(popover, 'id'));
    if (own.length === 0) return (texts[i] ?? '') === '' ? [] : [`${popover}: describes no element`];
    return own.some(({ tag }) => tabbable(tag, stops)) ? [] : [`${popover}: its trigger is not a keyboard stop`];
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
    const ids = triggers(markup).map((trigger) => trigger.popover);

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
