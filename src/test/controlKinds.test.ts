import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Continue } from '../ui/screens/Continue';
import { cardIn, COLD, NOW, responseOf } from './continueFixtures';
import { type ContinuePage, openContinue } from './continueRig';
import { chainAt, elementsNamed, shapeOf } from './controlRig';
import { restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement } from './fakePage';
import { removeTempDirs } from './jsonl';
import { renderSeeded } from './screens';
import { SCREENS, shellScreen } from './shellScreens';
import { attrOf, elementAt, elementOf } from './theme';

// Ticket #94, spec L1 Behaviour 13: "A card or view has at most one primary button. Secondary actions sit in an
// overflow menu opened by an ellipsis icon button. ... On/off settings are switches. A select with one option is shown
// as plain text. Given a Continue card, when it is rendered, then it has one primary control and one overflow menu."

const pages: ContinuePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const card = (): string => cardIn(renderSeeded([[['continue'], responseOf([COLD])]], createElement(Continue), NOW));

/** The buttons of the markup that open a popover holding buttons: a figure's popover holds none. */
function menuButtons(markup: string): string[] {
  return elementsNamed(markup, ['button'])
    .filter(({ open }) => {
      // An attribute's name matches in any letter case in HTML, and React writes popoverTarget; the id keeps its own case.
      const id = /\spopovertarget="([^"]*)"/i.exec(open)?.[1];
      const at = id === undefined ? -1 : markup.indexOf(` id="${id}"`);
      return at >= 0 && /<button\b/.test(elementAt(markup, markup.lastIndexOf('<', at)));
    })
    .map(({ whole }) => whole);
}

describe('a Continue card', () => {
  it('has one primary control and one overflow menu', () => {
    const markup = card();

    const primaries = elementsNamed(markup, ['a', 'button']).filter(({ open }) => elementOf(open).classes.includes('primary'));
    expect({ primaries: primaries.length, menus: menuButtons(markup).length }).toEqual({ primaries: 1, menus: 1 });
  });

  it('draws an ellipsis on the button of its menu', () => {
    expect(menuButtons(card()).map((button) => button.includes(shapeOf('ellipsis')))).toEqual([true]);
  });

  it('opens the menu from an ellipsis button that has a name', async () => {
    const page = await openContinue([COLD]);
    pages.push(page);
    const all = elementsIn(page.root);
    const menuOf = (button: FakeElement): FakeElement | undefined => all.find((e) => e.hasAttribute('popover') && e.getAttribute('id') === button.getAttribute('popovertarget') && elementsIn(e).some((x) => x.nodeName === 'BUTTON'));
    const button = all.find((e) => e.nodeName === 'BUTTON' && menuOf(e) !== undefined);
    const menu = button === undefined ? undefined : menuOf(button);
    if (button === undefined || menu === undefined) throw new Error('the card has no overflow menu');
    const before = menu.matches(':popover-open');

    clickOn(button);

    expect({ name: (button.getAttribute('aria-label') ?? '').trim() !== '', before, after: menu.matches(':popover-open') }).toEqual({ name: true, before: false, after: true });
  });
});

describe('the controls of the screens', () => {
  it('draws every on/off setting as a switch', async () => {
    const markup = await shellScreen({ name: 'settings' });
    const settings = elementsNamed(markup, ['input']).filter(({ open }) => attrOf(open, 'type') === 'checkbox');

    // A switch by its role, or by the look its class gives it or the label around it.
    const bare = settings.filter(({ open, at }) => attrOf(open, 'role') !== 'switch' && !chainAt(markup, at).slice(-2).some((el) => el.classes.some((name) => /switch/.test(name))));
    expect({ found: settings.length > 0, bare: bare.map(({ open }) => open) }).toEqual({ found: true, bare: [] });
  });

  it('draws no select that has a single option', async () => {
    const screens = await Promise.all(SCREENS.map(({ route }) => shellScreen(route)));
    const selects = screens.flatMap((markup) => elementsNamed(markup, ['select']).map(({ whole }) => elementsNamed(whole, ['option']).length));

    expect({ found: selects.length > 0, single: selects.filter((options) => options < 2) }).toEqual({ found: true, single: [] });
  });
});
