import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Details, DetailsButton } from '../ui/components/Details';
import { LiveCard } from '../ui/components/LiveCard';
import { Tip } from '../ui/components/Tip';
import { mount, norm, type Page } from './detailsRig';
import { NOW, WAITING } from './shellFixtures';
import { declared, rulesCovering, type El } from './theme';

// Ticket #25, criterion 5 (WCAG 4.1.2, 1.3.1, 2.1.1) under the owner's ruling A: each card or table gets
// one "show details" control that reveals the inputs of all its figures, visibly and to assistive
// technology. The tree is mounted on a fake page (detailsRig.ts) and the control is clicked, as Enter on
// a focused button does. Shown means page text outside any hidden or aria-hidden element and outside any
// element the theme's stylesheet hides; a title attribute is not page text.

const pages: Page[] = [];

async function open(tree: Parameters<typeof mount>[0]): Promise<Page> {
  const page = await mount(tree, NOW);
  pages.push(page);
  return page;
}

afterEach(async () => {
  // Each page unmounts and settles before the globals it stubbed are removed.
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ALPHA = 'alpha inputs qx1';
const BRAVO = 'bravo inputs qx2';
const CHARLIE = 'charlie inputs qx3';

/** One Details: its control and a figure for each tip. */
function card(name: string, tips: string[]) {
  const children = createElement(
    Fragment,
    null,
    createElement(DetailsButton, { of: name }),
    ...tips.map((tip, i) => createElement(Tip, { key: tip, tip, children: String(10 + i) })),
  );
  return createElement(Details, { children });
}

/** Whether the element is kept from a reader: hidden, aria-hidden, or hidden by a rule of the theme. */
function hides(el: El): boolean {
  const covering = rulesCovering(el);
  return (
    el.attrs.includes('hidden') ||
    el.attrs.includes('aria-hidden') ||
    declared(covering, ['display']).includes('none') ||
    declared(covering, ['visibility']).includes('hidden') ||
    declared(covering, ['clip', 'clip-path']).some((v) => !['auto', 'none'].includes(v))
  );
}

describe('Show details', () => {
  it("shows each figure's inputs as page text once Show details is pressed", async () => {
    const page = await open(card('Costs', [ALPHA, BRAVO]));
    const before = page.text();

    await page.press('show details');

    const after = page.text();
    expect({ before: [ALPHA, BRAVO].filter((tip) => before.includes(tip)), after: [ALPHA, BRAVO].filter((tip) => after.includes(tip)) }).toEqual({
      before: [],
      after: [ALPHA, BRAVO],
    });
  });

  it('keeps the shown inputs out of hidden or visually hidden elements', async () => {
    const page = await open(card('Costs', [ALPHA]));

    await page.press('show details');

    const around = page.around(ALPHA);
    expect({ found: around.length > 0, hiding: around.filter(hides) }).toEqual({ found: true, hiding: [] });
  });

  it('shows the inputs of its own Details only', async () => {
    const page = await open(createElement(Fragment, null, card('Costs', [ALPHA]), card('Tokens', [CHARLIE])));

    await page.press('show details', 0);

    const text = page.text();
    expect({ own: text.includes(ALPHA), other: text.includes(CHARLIE) }).toEqual({ own: true, other: false });
  });

  it('shows every hover of a live card as page text once its Show details is pressed', async () => {
    const page = await open(createElement(LiveCard, { card: WAITING }));
    const hovers = page
      .titles()
      .filter((t) => t.role !== 'meter')
      .map((t) => norm(t.title));

    await page.press('show details');

    const text = page.text();
    expect({ hovers: hovers.length > 0, unshown: hovers.filter((hover) => !text.includes(hover)) }).toEqual({ hovers: true, unshown: [] });
  });
});
