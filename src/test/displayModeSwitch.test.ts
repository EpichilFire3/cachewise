import { createElement, Fragment, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Route } from '../ui/lib/route';
import { listsIn, type ModePage, openMode, restoreStorage, type StorageSetup } from './displayModeRig';
import { removeTempDirs } from './jsonl';
import { NOW } from './shellFixtures';
import { keyboardStops, screenData, shellScreen } from './shellScreens';
import { attrOf } from './theme';

// Spec Behaviour 15: "One switch, labelled "Accessible mode", selects the display mode. It sits ... in Settings
// at every width" (no longer in the rail: ticket #94, spec L1 Behaviour 23). "The choice is kept per browser
// in browser storage and applies to every screen at once, without a reload. The default is Regular."
// Failure 29: "Browser storage is unavailable or refuses a write: the page starts in Regular, the switch
// still changes the mode for the open page, and no error is shown." Data flow, display mode, steps 1 and 3.
// The bundle: the storage key cachewise.displayMode holds the DisplayMode strings, and data-mode on the
// element with class shell carries the mode. Pages are mounted on the fake page of displayModeRig.ts, each
// a fresh visit (ledger Ruling B); browser storage is localStorage (Ruling A).

const pages: ModePage[] = [];

async function open(storage: StorageSetup, build: () => Promise<ReactElement>, withData = true): Promise<ModePage> {
  const page = await openMode(storage, build, NOW, withData ? await screenData() : []);
  pages.push(page);
  return page;
}

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const SESSIONS: Route = { name: 'sessions' };
/** The screen that holds the switch (ticket #94). */
const SETTINGS: Route = { name: 'settings' };

/** The Shell on a route, as the page draws it. */
function shellOn(route: Route): () => Promise<ReactElement> {
  return async () => {
    const { Shell } = await import('../ui/Shell');
    return createElement(Shell, { route });
  };
}

/** The switch and a figure, on one page. */
async function switchBesideFigure(): Promise<ReactElement> {
  const { DisplayModeSwitch } = await import('../ui/components/DisplayModeSwitch');
  const { Tip } = await import('../ui/components/Tip');
  return createElement(Fragment, null, createElement(DisplayModeSwitch), createElement(Tip, { tip: 'alpha inputs qx1', children: '12' }));
}

/** Where the main content starts: the element the skip link, the first keyboard stop, moves to. */
function mainAt(markup: string): number {
  const href = attrOf(keyboardStops(markup)[0]?.tag ?? '', 'href') ?? '';
  return markup.indexOf(` id="${href.slice(1)}"`);
}

describe('the Accessible mode switch', () => {
  // Ticket #94, spec L1 Behaviour 23: "The rail has no Accessible mode switch."
  it('is not in the rail', async () => {
    const markup = await shellScreen({ name: 'settings' });
    const main = mainAt(markup);
    const rail = markup.slice(0, main);

    expect({ rail: rail.includes('href="#/settings"'), inRail: rail.includes('Accessible mode'), inSettings: markup.slice(main).includes('Accessible mode') }).toEqual({
      rail: true,
      inRail: false,
      inSettings: true,
    });
  });

  it('is a control labelled Accessible mode on Settings', async () => {
    const page = await open({ kind: 'working' }, async () => {
      const { Settings } = await import('../ui/screens/Settings');
      return createElement(Settings);
    });

    expect(page.switches()).toBe(1);
  });

  it('starts in Regular when browser storage holds no mode', async () => {
    const page = await open({ kind: 'working' }, shellOn(SESSIONS));

    expect(page.mode()).toBe('regular');
  });

  it('starts in Accessible when browser storage holds accessible from an earlier visit', async () => {
    const page = await open({ kind: 'working', mode: 'accessible' }, shellOn(SESSIONS));

    expect(page.mode()).toBe('accessible');
  });

  it('turns the shell to Accessible without a reload when pressed', async () => {
    const page = await open({ kind: 'working' }, shellOn(SETTINGS));

    await page.press();

    expect(page.mode()).toBe('accessible');
  });

  it("prints a figure's working on the same page once pressed", async () => {
    const page = await open({ kind: 'working' }, switchBesideFigure, false);

    await page.press();

    expect(listsIn(page.root)).toEqual([{ terms: ['12'], definitions: ['alpha inputs qx1'] }]);
  });

  it('keeps accessible in browser storage under cachewise.displayMode once pressed', async () => {
    const page = await open({ kind: 'working' }, shellOn(SETTINGS));

    await page.press();

    expect(page.held()).toBe('accessible');
  });

  it('turns the shell back to Regular when pressed in Accessible', async () => {
    const page = await open({ kind: 'working', mode: 'accessible' }, shellOn(SETTINGS));

    await page.press();

    expect(page.mode()).toBe('regular');
  });

  it('keeps regular in browser storage when pressed in Accessible', async () => {
    const page = await open({ kind: 'working', mode: 'accessible' }, shellOn(SETTINGS));

    await page.press();

    expect(page.held()).toBe('regular');
  });
});

describe('browser storage that fails', () => {
  const unread: { what: string; storage: StorageSetup }[] = [
    { what: 'unavailable', storage: { kind: 'unavailable' } },
    { what: 'unreadable', storage: { kind: 'unreadable' } },
  ];

  it.each(unread)('starts in Regular when browser storage is $what', async ({ storage }) => {
    const page = await open(storage, shellOn(SESSIONS));

    expect(page.mode()).toBe('regular');
  });

  const failing: { what: string; storage: StorageSetup }[] = [
    { what: 'refuses the write', storage: { kind: 'refusing writes' } },
    { what: 'is unreadable', storage: { kind: 'unreadable' } },
    { what: 'is unavailable', storage: { kind: 'unavailable' } },
  ];

  it.each(failing)('still changes the mode for the open page when browser storage $what', async ({ storage }) => {
    const page = await open(storage, shellOn(SETTINGS));

    await page.press();

    expect(page.mode()).toBe('accessible');
  });

  // Ledger Ruling L: the spec quotes no error text, so an error is an alert or a word of failure the press adds.
  it('shows no error when browser storage refuses the write', async () => {
    const page = await open({ kind: 'refusing writes' }, shellOn(SETTINGS));
    const before = page.text();

    await page.press();

    const after = page.text();
    const added = ['error', 'failed', 'could not', 'unavailable'].filter((word) => after.includes(word) && !before.includes(word));
    expect({ alerts: page.alerts(), added }).toEqual({ alerts: 0, added: [] });
  });
});
