import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement, focusOnto, pointerOff, pointerOnto, pressKey } from './fakePage';
import { NOW } from './shellFixtures';

// Spec Behaviour 16: "A popover opens on pointer hover and on keyboard focus of its trigger; a click or
// tap pins it open until Escape or a click elsewhere. Every trigger is focusable and tied to its popover
// for assistive technology." A Tip is mounted in Regular (the stored mode "regular") on the fake page of
// displayModeRig.ts beside a plain button, the elsewhere a click lands on. Its popover is the element with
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

  it('stays open after a click on its trigger once the pointer leaves', async () => {
    const tip = await tipInRegular();

    pointerOnto(tip.trigger);
    await settle();
    // The click leaves the focus where it was, so only the pin can keep the popover open.
    clickOn(tip.trigger, false);
    await settle();
    pointerOff(tip.trigger);
    await settle();

    expect(tip.open()).toBe(true);
  });

  it('closes a pinned popover on Escape', async () => {
    const tip = await tipInRegular();

    pointerOnto(tip.trigger);
    await settle();
    clickOn(tip.trigger);
    await settle();
    pointerOff(tip.trigger);
    await settle();
    const pinned = tip.open();
    tip.escape();
    await settle();

    expect({ pinned, escaped: tip.open() }).toEqual({ pinned: true, escaped: false });
  });

  it('closes a pinned popover on a click elsewhere', async () => {
    const tip = await tipInRegular();

    pointerOnto(tip.trigger);
    await settle();
    clickOn(tip.trigger);
    await settle();
    pointerOff(tip.trigger);
    await settle();
    const pinned = tip.open();
    pointerOnto(tip.elsewhere);
    clickOn(tip.elsewhere);
    await settle();

    expect({ pinned, clickedElsewhere: tip.open() }).toEqual({ pinned: true, clickedElsewhere: false });
  });
});
