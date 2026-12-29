import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPARE_ID, guideHeadingId, PRICES_ID, routeFragment } from '../ui/lib/route';
import { sessionsOf } from './cappedFixtures';
import { sceneControlsIn } from './conceptRig';
import { NOW as CONTINUE_NOW, responseOf } from './continueFixtures';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, type FakeElement } from './fakePage';
import { HOME_TITLE } from './homeRig';
import { HOUR, removeTempDirs } from './jsonl';
import { left } from './marksRig';
import { BOTTOM, openTab, type Tab, type TabOptions } from './scrollRig';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 81 (where a screen is shown from) and 83 (the how-it-works
// address). The App runs in the faked browser tab of scrollRig.ts, whose window is 400 px tall over rows of 20 px. A
// section may stand a few elements before its title, so a title within 100 px of the top is at the top.

const tabs: Tab[] = [];

afterEach(async () => {
  for (const tab of tabs.splice(0)) await tab.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

async function open(fragment: string, options?: TabOptions): Promise<Tab> {
  const tab = await openTab(fragment, options);
  tabs.push(tab);
  return tab;
}

/** Settings, scrolled to its bottom. */
async function atBottomOfSettings(): Promise<Tab> {
  const tab = await open('#/settings');
  await tab.scroll(BOTTOM);
  return tab;
}

const titles = (tab: Tab): FakeElement[] => elementsIn(tab.page.root).filter((e) => e.nodeName === 'H1');

/** The level-1 headings, lower case, each with whether it is inside the window. */
const titlesShown = (tab: Tab): { text: string; inWindow: boolean }[] => titles(tab).map((title) => ({ text: norm(title.textContent), inWindow: tab.isInWindow(title) }));

function elementWithId(tab: Tab, id: string): FakeElement {
  const found = elementsIn(tab.page.root).find((e) => e.getAttribute('id') === id);
  if (found === undefined) throw new Error(`the screen has no element with the id ${id}`);
  return found;
}

/** Whether the title with this id stands at the top of the window. */
function isAtTop(tab: Tab, id: string): boolean {
  const { top } = tab.boxOf(elementWithId(tab, id));
  return top >= 0 && top <= 100;
}

describe('a screen opened from the bottom of another', () => {
  const ways: { way: string; go: (tab: Tab) => Promise<void> }[] = [
    { way: 'a press of its rail item', go: (tab) => tab.follow(tab.railLink('#/replay')) },
    { way: 'a typed address', go: (tab) => tab.type('#/replay') },
  ];

  it.each(ways)('is shown from its top by $way', async ({ go }) => {
    const tab = await atBottomOfSettings();
    const wasDown = tab.scrolled() > 0;

    await go(tab);

    expect({ wasDown, scrolled: tab.scrolled(), titles: titlesShown(tab) }).toEqual({ wasDown: true, scrolled: 0, titles: [{ text: 'what-if', inWindow: true }] });
  });
});

describe("the browser's history", () => {
  it('restores where Settings was left on Back', async () => {
    const tab = await atBottomOfSettings();
    const leftAt = tab.scrolled();
    await tab.follow(tab.railLink('#/replay'));

    await tab.back();

    expect({ wasDown: leftAt > 0, hash: tab.hash(), scrolled: tab.scrolled() }).toEqual({ wasDown: true, hash: '#/settings', scrolled: leftAt });
  });

  it('restores where What-if was left on Forward', async () => {
    const tab = await open('#/settings');
    await tab.follow(tab.railLink('#/replay'));
    await tab.scroll(160);
    await tab.back();

    await tab.forward();

    expect({ hash: tab.hash(), scrolled: tab.scrolled() }).toEqual({ hash: '#/replay', scrolled: 160 });
  });

  it("restores where a section's entry was left, not the section, on Back", async () => {
    const tab = await open('#/guide/screens');
    const section = tab.scrolled();
    await tab.scroll(section + 200);
    await tab.follow(tab.railLink('#/settings'));

    await tab.back();

    expect({ hash: tab.hash(), scrolled: tab.scrolled() }).toEqual({ hash: '#/guide/screens', scrolled: section + 200 });
  });
});

describe('an address that names a section', () => {
  const PRICES = routeFragment({ name: 'settings', section: 'prices' });

  /** The link to the Guide's section in its contents list, the first with that address. */
  function contentsLink(tab: Tab, href: string): FakeElement {
    const link = elementsIn(tab.page.root).find((e) => e.nodeName === 'A' && e.getAttribute('href') === href);
    if (link === undefined) throw new Error(`the Guide has no link to ${href}`);
    return link;
  }

  const rows: { section: string; from: string; start: string; go: (tab: Tab) => Promise<void>; id: string }[] = [
    { section: 'Screens', from: "the Guide's contents list", start: '#/guide', go: (tab) => tab.follow(contentsLink(tab, '#/guide/screens')), id: guideHeadingId('screens') },
    { section: 'Screens', from: 'another section of the Guide', start: '#/guide/glossary', go: (tab) => tab.type('#/guide/screens'), id: guideHeadingId('screens') },
    { section: 'Screens', from: 'another screen', start: '#/settings', go: (tab) => tab.type('#/guide/screens'), id: guideHeadingId('screens') },
    { section: 'Prices', from: 'another screen', start: '#/replay', go: (tab) => tab.type(PRICES), id: PRICES_ID },
    { section: 'Prices', from: 'the top of Settings', start: '#/settings', go: (tab) => tab.type(PRICES), id: PRICES_ID },
    { section: 'Prices', from: 'a new tab', start: PRICES, go: () => Promise.resolve(), id: PRICES_ID },
  ];

  it.each(rows)('puts $section at the top from $from', async ({ start, go, id }) => {
    const tab = await open(start);

    await go(tab);

    expect({ isDown: tab.scrolled() > 0, atTop: isAtTop(tab, id) }).toEqual({ isDown: true, atTop: true });
  });
});

describe('an address that stays on its screen', () => {
  it('leaves the scroll where it is when a concept scene is picked', async () => {
    const tab = await open('#/concept');
    const place = 3;
    const pick = (): FakeElement => {
      const control = sceneControlsIn(tab.page).list[place];
      if (control === undefined) throw new Error('the scene list has no fourth title');
      return control;
    };
    await tab.scrollTo(pick());
    const before = tab.scrolled();

    await tab.follow(pick());

    expect({ wasDown: before > 0, hash: tab.hash(), scrolled: tab.scrolled() }).toEqual({ wasDown: true, hash: '#/concept/auto-flush', scrolled: before });
  });

  it('leaves the scroll where it is when Continue turns to All sessions', async () => {
    const sessions = Array.from({ length: 20 }, (_, k) => left(`Alpha ${k + 1}`, (k + 2) * HOUR));
    const tab = await open('#/continue', {
      now: CONTINUE_NOW,
      data: [
        [['continue'], responseOf(sessions)],
        [['sessions'], sessionsOf(51)],
      ],
    });
    const allSessions = elementsIn(tab.page.root).find((e) => e.getAttribute('role') === 'tab' && norm(e.textContent) === 'all sessions');
    if (allSessions === undefined) throw new Error('Continue has no tab named All sessions');
    await tab.scrollTo(allSessions);
    const before = tab.scrolled();

    await tab.follow(allSessions);

    expect({ wasDown: before > 0, hash: tab.hash(), scrolled: tab.scrolled() }).toEqual({ wasDown: true, hash: '#/sessions', scrolled: before });
  });
});

describe('the how-it-works address', () => {
  it('opens Home with Warm or cold at the top of the window and no Guide', async () => {
    const tab = await open('#/guide/how');

    expect({ titles: titles(tab).map((title) => norm(title.textContent)), isDown: tab.scrolled() > 0, atTop: isAtTop(tab, COMPARE_ID) }).toEqual({ titles: [HOME_TITLE], isDown: true, atTop: true });
  });
});
