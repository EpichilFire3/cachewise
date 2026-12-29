import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement, focusOnto, pointerOff, pointerOnto, pressKey, tapOn } from './fakePage';
import { NOW } from './shellFixtures';

// Ticket #93 Behaviour 7: a figure's tooltip opens on hover, on keyboard focus and on a touch tap, and "It closes on
// Escape, when the pointer leaves, and on a tap outside." A mouse click pins nothing. A Tip is mounted in
// Regular (the stored mode "regular") on the fake page of
// displayModeRig.ts beside a plain button, the outside a tap lands on. Its popover is the element with
// the `popover` attribute; its trigger the element whose `aria-describedby` names that popover's id. Open
// means the browser's `:popover-open` state, which the fake page keeps for the browser's popover feature.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface Mounted {
  trigger: FakeElement;
  elsewhere: FakeElement;
  /** Whether the Tip's popover is shown. */
  open: () => boolean;
  /** Escape pressed where the focus is. */
  escape: () => void;
}

async function tipInRegular(): Promise<Mounted> {
  const page = await openMode(
    { kind: 'working', mode: 'regular' },
    async () => {
      const { Tip } = await import('../ui/components/Tip');
      return createElement(
        Fragment,
        null,
        createElement(Tip, { tip: 'alpha inputs qx1', children: '12' }),
        createElement('button', { type: 'button' }, 'elsewhere qx9'),
      );
    },
    NOW,
  );
  pages.push(page);
  const elements = elementsIn(page.root);
  const popover = elements.find((e) => e.hasAttribute('popover'));
  const id = popover?.getAttribute('id') ?? null;
  const trigger = elements.find((e) => id !== null && (e.getAttribute('aria-describedby') ?? '').split(/\s+/).includes(id));
  const elsewhere = elements.find((e) => e.nodeName === 'BUTTON' && e.textContent === 'elsewhere qx9');
  const shownOn = page.root.ownerDocument;
  if (popover === undefined || trigger === undefined || elsewhere === undefined || shownOn === null) {
    throw new Error('the Tip draws no popover with a trigger described by it');
  }
  return { trigger, elsewhere, open: () => popover.matches(':popover-open'), escape: () => pressKey(shownOn, 'Escape') };
}

describe("a Tip's popover in Regular", () => {
  it('opens on pointer hover of its trigger', async () => {
    const tip = await tipInRegular();
    const before = tip.open();

    pointerOnto(tip.trigger);
    await settle();

    expect({ before, hovered: tip.open() }).toEqual({ before: false, hovered: true });
  });

  it('opens on keyboard focus of its trigger', async () => {
    const tip = await tipInRegular();
    const before = tip.open();

    focusOnto(tip.trigger);
    await settle();

    expect({ before, focused: tip.open() }).toEqual({ before: false, focused: true });
  });

  it('closes when the pointer leaves, after a mouse click on its trigger too', async () => {
    const tip = await tipInRegular();

    pointerOnto(tip.trigger);
    await settle();
    const hovered = tip.open();
    // The click leaves the focus where it was, so only a pin could keep the popover open.
    clickOn(tip.trigger, false);
    await settle();
    pointerOff(tip.trigger);
    await settle();

    expect({ hovered, left: tip.open() }).toEqual({ hovered: true, left: false });
  });

  it('closes on Escape while the pointer is still on its trigger', async () => {
    const tip = await tipInRegular();

    pointerOnto(tip.trigger);
    await settle();
    const hovered = tip.open();
    tip.escape();
    await settle();

    expect({ hovered, escaped: tip.open() }).toEqual({ hovered: true, escaped: false });
  });

  it('opens on a tap of its trigger and closes on a tap outside', async () => {
    const tip = await tipInRegular();

    tapOn(tip.trigger);
    await settle();
    const tapped = tip.open();
    tapOn(tip.elsewhere);
    await settle();

    expect({ tapped, tappedOutside: tip.open() }).toEqual({ tapped: true, tappedOutside: false });
  });
});
