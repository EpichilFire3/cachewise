import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Details, DetailsButton } from '../ui/components/Details';
import { LiveCard } from '../ui/components/LiveCard';
import { Tip } from '../ui/components/Tip';
import { removeTempDirs } from './jsonl';
import { textOf } from './liveFixtures';
import { renderSeeded } from './screens';
import { NOW, WAITING } from './shellFixtures';
import { keyboardStops, SCREENS, shellScreen } from './shellScreens';
import { attrOf, buttonsIn, elementAt, elementOf } from './theme';

// Ticket #25, criterion 5 (WCAG 4.1.2, 1.3.1, 2.1.1) under the owner's rulings: a figure is no longer its
// own keyboard stop; there is one "show details" control per table, and one per section for the figures
// outside any table, and no control's name claims chart values. Read from rendered markup: the keyboard
// stops, and the buttons whose text says show details. What pressing a control shows, and which table's
// figures it shows, is in figureDetailsPress.test.ts.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const NATIVE = ['a', 'button', 'input', 'select', 'textarea'];

/** The buttons whose text says show details. */
function showDetails(markup: string): string[] {
  return buttonsIn(markup)
    .map((b) => textOf(b.inner).trim())
    .filter((text) => text.includes('show details'));
}

/** The name a screen reader gives each Show details button: its text and its aria-label, lower case. */
function showDetailsNames(markup: string): string[] {
  return buttonsIn(markup)
    .filter((b) => textOf(b.inner).includes('show details'))
    .map((b) => `${textOf(b.inner)} ${(attrOf(b.tag, 'aria-label') ?? '').toLowerCase()}`.trim());
}

/** Each chart's own control: the button right after a figure that draws a chart, with that chart's title and the button's name. */
function chartControls(markup: string): { title: string; name: string }[] {
  const chartThenButton = /<figure\b[^>]*>(?:(?!<\/figure>)[\s\S])*<\/figure>(<button\b[^>]*>[\s\S]*?<\/button>)/g;
  return [...markup.matchAll(chartThenButton)].flatMap((m) => {
    const title = /<svg\b[^>]*\srole="img"[^>]*>/.exec(m[0])?.[0];
    const button = buttonsIn(m[1] ?? '')[0];
    if (title === undefined || button === undefined) return [];
    return [
      {
        title: (attrOf(title, 'aria-label') ?? '').toLowerCase(),
        name: `${textOf(button.inner)} ${(attrOf(button.tag, 'aria-label') ?? '').toLowerCase()}`.trim(),
      },
    ];
  });
}

/** Where each figure's hover target starts: an opening tag with a title attribute, the warmth meter's left out. */
function figureHovers(markup: string): number[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
    .filter((m) => attrOf(m[0], 'title') !== undefined && attrOf(m[0], 'role') !== 'meter')
    .map((m) => m.index ?? 0);
}

/** The controls the owner's ruling asks of the markup: one per table holding a figure, and one for the figures outside any table. */
function controlsRuled(markup: string): number {
  const tables = [...markup.matchAll(/<table\b/g)].map((m) => {
    const start = m.index ?? 0;
    return { start, end: start + elementAt(markup, start).length };
  });
  const inTable = (at: number) => tables.some((t) => at > t.start && at < t.end);
  const hovers = figureHovers(markup);
  const figuredTables = tables.filter((t) => hovers.some((at) => at > t.start && at < t.end)).length;
  return figuredTables + (hovers.some((at) => !inTable(at)) ? 1 : 0);
}

/**
 * Figure hover targets (elements carrying a title attribute, not a native control) that are keyboard stops.
 * The warmth meter (role meter) is not a figure's hover target: it is part two of the ticket, its reading in
 * its value text, so it is left out.
 */
function focusableHovers(markup: string): string[] {
  return keyboardStops(markup)
    .map((stop) => stop.tag)
    .filter(
      (tag) =>
        attrOf(tag, 'title') !== undefined && attrOf(tag, 'role') !== 'meter' && !NATIVE.includes(elementOf(tag).tag),
    );
}

function threeFigures(): string {
  const figures = createElement(
    Fragment,
    null,
    createElement(DetailsButton, { of: 'Costs' }),
    createElement(Tip, { tip: 'alpha inputs qx1', children: '12' }),
    createElement(Tip, { tip: 'bravo inputs qx2', children: '34' }),
    createElement(Tip, { tip: 'charlie inputs qx3', children: '56' }),
  );
  return renderToStaticMarkup(createElement(Details, { children: figures }));
}

describe('keyboard stops', () => {
  it('makes no keyboard stop of a figure outside any Details', () => {
    const markup = renderToStaticMarkup(createElement(Tip, { tip: 'alpha inputs qx1', children: '12' }));

    expect(keyboardStops(markup)).toEqual([]);
  });

  it('makes the Show details button the one keyboard stop of a Details with three figures', () => {
    const markup = threeFigures();

    expect({ stops: keyboardStops(markup).map((stop) => elementOf(stop.tag).tag), details: showDetails(markup).length }).toEqual({
      stops: ['button'],
      details: 1,
    });
  });

  // A live card on its own is one section (Ruling in the ledger).
  it('draws one Show details button per table of a live card and one for its figures outside a table', () => {
    const markup = renderSeeded([], createElement(LiveCard, { card: WAITING }), NOW);

    expect({ figures: figureHovers(markup).length > 0, controls: showDetails(markup).length }).toEqual({
      figures: true,
      controls: controlsRuled(markup),
    });
  });

  const figured = SCREENS.filter((s) => ['Live', 'Sessions', 'Session detail', 'Replay', 'Settings'].includes(s.name));

  it.each(figured)('leaves no hover target its own keyboard stop on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect(focusableHovers(markup)).toEqual([]);
  });

  // Partial: where a section starts on a screen is not in the bundle, so at least one control per screen is
  // asserted here; each table's own control is proved by pressing it, in figureDetailsPress.test.ts.
  it.each(figured)('draws a Show details button on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect({ shown: showDetails(markup).length >= 1 }).toEqual({ shown: true });
  });

  // Since #32 each chart has its own control, which opens that chart's values and is named after its title.
  // Any other control must not claim chart values.
  it.each(figured)('gives no Show details button on $name besides a chart\'s own a name that claims chart values', async ({ route }) => {
    const markup = await shellScreen(route);

    const others = showDetailsNames(markup);
    const charts = chartControls(markup);
    for (const chart of charts) {
      const at = others.indexOf(chart.name);
      if (at >= 0) others.splice(at, 1);
    }
    expect({
      named: others.length + charts.length > 0,
      chartNamedAfterTitle: charts.filter((chart) => !chart.name.endsWith(`: ${chart.title}`)),
      claimsChart: others.filter((name) => name.includes('chart')),
    }).toEqual({ named: true, chartNamedAfterTitle: [], claimsChart: [] });
  });
});
