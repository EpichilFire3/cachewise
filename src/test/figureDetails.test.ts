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
import { attrOf, buttonsIn, elementOf } from './theme';

// Ticket #25, criterion 5 (WCAG 4.1.2, 1.3.1, 2.1.1) under the owner's ruling A: a figure is no longer its
// own keyboard stop; each card or table gets one "show details" control. Read from rendered markup: the
// keyboard stops, and the buttons whose text says show details. What pressing the control shows is in
// figureDetailsPress.test.ts.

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

  it('draws one Show details button on a live card', () => {
    const markup = renderSeeded([], createElement(LiveCard, { card: WAITING }), NOW);

    expect(showDetails(markup)).toHaveLength(1);
  });

  const figured = SCREENS.filter((s) => ['Live', 'Sessions', 'Session detail', 'Replay', 'Settings'].includes(s.name));

  it.each(figured)('leaves no hover target its own keyboard stop on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect(focusableHovers(markup)).toEqual([]);
  });

  // Partial: how many cards and tables each screen draws is not in the bundle, so one control per screen
  // at least is asserted; the one-per-card count is proved on the live card above.
  it.each(figured)('draws a Show details button on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect({ shown: showDetails(markup).length >= 1 }).toEqual({ shown: true });
  });
});
