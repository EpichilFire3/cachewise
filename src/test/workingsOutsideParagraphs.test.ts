import type { QueryKey } from '@tanstack/react-query';
import type { Hono } from 'hono';
import { createElement, type ReactElement, useState } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { SCENE_IDS } from '../core/concept';
import type { ContinueResponse, ReplayResponse, SessionDetailResponse, SessionsResponse, SettingsResponse, WeekResponse } from '../server/app';
import type { WindowsStatus } from '../server/windowsNotify';
import type { Route } from '../ui/lib/route';
import type { Mode } from './chartTipsRig';
import { holdFrames } from './conceptRig';
import { closeDemos, demoApp } from './demoRig';
import { norm, settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement } from './fakePage';
import { detailPath, getJson } from './jsonl';
import { fakeNotification, liveOf } from './liveFixtures';
import { popovers, textIn, withoutPopovers } from './screens';
import { PHRASING_ONLY as PHRASING_TAGS } from './tipPlacement';

// Bug #68, on the whole demo: "Given Accessible mode, when any screen of the demo is rendered, then no
// definition list stands inside a paragraph and React logs no nesting warning", and "when a figure in a
// paragraph is read, then its working is still printed as text right after it". Spec e4-replay-and-session-pages
// Behaviour 34 states the rule for its sentences ("no working list is printed inside a paragraph"); ui-revision
// Behaviour 18 asks that "a popover's working is printed under its figure, as a definition list". HTML allows a
// list in flow content only, so the scan also looks inside the other elements whose content is phrasing alone.
// The demo is started and every screen drawn in the Shell from what the app's own API serves, as
// noBareDollars.test.ts draws it. The scan runs once, before the tests. No figure of the sample is asserted.

const SCAN_MS = 120_000;

/** Elements whose content model is phrasing content (headings and summary also take headings), where a list is not allowed; tipPlacement.ts's list, by node name. */
const PHRASING_ONLY = new Set([...PHRASING_TAGS].map((tag) => tag.toUpperCase()));

interface Screen {
  name: string;
  route: Route;
}

/** A printed working list that stands inside phrasing content: the element it stands in, and the figure it is of. */
interface Misplaced {
  screen: string;
  inside: string;
  figure: string;
}

interface Read {
  misplaced: Misplaced[];
  /** Per screen, the text printed outside every popover, normalised (as accessibleMode.test.ts reads it; theme.ts's hides does not apply the Accessible override of .early-played). */
  text: Map<string, string>;
  /** Per screen, the text of every popover, normalised. */
  popovers: Map<string, string[]>;
  /** React's warnings about one element nested where HTML does not allow it. */
  nesting: string[];
}

const read: Record<Mode, Read> = {
  regular: { misplaced: [], text: new Map(), popovers: new Map(), nesting: [] },
  accessible: { misplaced: [], text: new Map(), popovers: new Map(), nesting: [] },
};

let screens: Screen[] = [];

async function demoPages(app: Hono): Promise<{ screens: Screen[]; data: [QueryKey, unknown][] }> {
  const sessions = await getJson<SessionsResponse>(app, '/api/sessions');
  const ids = sessions.sessions.map((session) => session.id);
  const details = await Promise.all(ids.map(async (id): Promise<[QueryKey, unknown]> => [['sessions', id], await getJson<SessionDetailResponse>(app, detailPath(id))]));
  return {
    screens: [
      { name: 'Home', route: { name: 'home' } },
      { name: 'Live', route: { name: 'live' } },
      { name: 'Continue', route: { name: 'continue' } },
      { name: 'Sessions', route: { name: 'sessions' } },
      ...ids.map((id, i): Screen => ({ name: `Session detail ${i + 1}`, route: { name: 'session', id } })),
      { name: 'Replay', route: { name: 'replay' } },
      { name: 'Settings', route: { name: 'settings' } },
      { name: 'Guide', route: { name: 'guide' } },
      { name: 'Concept', route: { name: 'concept' } },
      ...SCENE_IDS.map((scene): Screen => ({ name: `Concept, ${scene}`, route: { name: 'concept', scene } })),
    ],
    data: [
      [['live'], await liveOf(app)],
      [['live', 'windows'], await getJson<WindowsStatus>(app, '/api/live/windows')],
      [['sessions'], sessions],
      ...details,
      [['continue'], await getJson<ContinueResponse>(app, '/api/continue')],
      [['week'], await getJson<WeekResponse>(app, '/api/week')],
      [['replay'], await getJson<ReplayResponse>(app, '/api/replay')],
      [['settings'], await getJson<SettingsResponse>(app, '/api/settings')],
    ],
  };
}

/** Opens every list that is cut at its cap. */
async function showAll(page: ModePage): Promise<void> {
  const closed = (): number => elementsIn(page.root).filter((e) => e.nodeName === 'BUTTON' && /show all/i.test(e.textContent)).length;
  for (let left = closed(); left > 0; left--) if (closed() > 0) await page.pressSaying('show all');
}

/** The nearest element above the list whose content is phrasing alone, or null. */
function phrasingAbove(list: FakeElement): FakeElement | null {
  for (let node = list.parentNode; node !== null; node = node.parentNode) if (node instanceof FakeElement && PHRASING_ONLY.has(node.nodeName)) return node;
  return null;
}

function misplacedOn(page: ModePage, screen: string): Misplaced[] {
  return elementsIn(page.root)
    .filter((e) => e.nodeName === 'DL')
    .flatMap((list) => {
      const above = phrasingAbove(list);
      const term = elementsIn(list).find((e) => e.nodeName === 'DT');
      return above === null ? [] : [{ screen, inside: above.nodeName.toLowerCase(), figure: norm(term?.textContent ?? '') }];
    });
}

async function scan(mode: Mode, data: [QueryKey, unknown][], now: number): Promise<void> {
  const into = read[mode];
  // React's warning is a format string and its arguments; the first line, filled in, names the two elements.
  const spy = vi.spyOn(console, 'error').mockImplementation((format: unknown, ...args: unknown[]) => {
    let next = 0;
    const message = String(format).replace(/%s/g, () => String(args[next++] ?? ''));
    if (/cannot be a descendant of|cannot contain a nested|cannot be a child of/.test(message)) into.nesting.push(message.split('\n')[0] ?? message);
  });
  const address: { set: (route: Route) => void } = { set: () => undefined };
  fakeNotification('granted');
  // The concept plays on open (ticket #102, Behaviour 73), so it asks for a frame as it mounts.
  holdFrames();
  try {
    const page = await openMode(
      { kind: 'working', mode },
      async () => {
        const { Shell } = await import('../ui/Shell');
        function Address(): ReactElement {
          const [route, setRoute] = useState<Route>({ name: 'notFound' });
          address.set = setRoute;
          return createElement(Shell, { route });
        }
        return createElement(Address);
      },
      now,
      data,
    );
    try {
      for (const { name, route } of screens) {
        address.set(route);
        await settle();
        await showAll(page);
        into.misplaced.push(...misplacedOn(page, name));
        const markup = page.markup();
        into.text.set(name, norm(textIn(withoutPopovers(markup))));
        into.popovers.set(name, popovers(markup).map(norm));
      }
    } finally {
      await page.unmount();
    }
  } finally {
    spy.mockRestore();
  }
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  const start = Date.now();
  const { app } = await demoApp(start);
  const pages = await demoPages(app);
  screens = pages.screens;
  for (const mode of ['regular', 'accessible'] as const) await scan(mode, pages.data, start);
}, SCAN_MS);

afterAll(async () => {
  await closeDemos();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Each misplaced list once, named by screen, the element it stands in and its figure. */
const named = (found: Misplaced[]): string[] => [...new Set(found.map((m) => `${m.screen}: <dl> inside <${m.inside}>, of "${m.figure}"`))];

/** The exact counts and the dollar amounts of a tooltip. */
const FIGURES = /\d[\d,]*(?= tokens?\b)|\$\d[\d,]*(?:\.\d+)?/g;

/** Whether the text shows every figure of the tooltip, each as a whole number; a popover with no figure is looked for whole. */
function isPrinted(shown: string, tooltip: string): boolean {
  const figures = tooltip.match(FIGURES);
  if (figures === null) return shown.includes(tooltip);
  return figures.every((figure) => new RegExp(`(?<![\\d,.])${figure.replace(/[$.]/g, '\\$&')}(?!\\d|[,.]\\d)`).test(shown));
}

describe('a working printed in Accessible on every screen of the demo', () => {
  it('stands inside no paragraph', () => {
    expect(named(read.accessible.misplaced.filter((m) => m.inside === 'p'))).toEqual([]);
  });

  it('stands inside no other element that allows phrasing content only', () => {
    expect(named(read.accessible.misplaced.filter((m) => m.inside !== 'p'))).toEqual([]);
  });

  it('draws no element where HTML does not allow it, by React', () => {
    expect(read.accessible.nesting).toEqual([]);
  });

  // Spec ui-declutter-and-cache-actions Behaviour 10: "every rounded figure is printed in full instead (exact tokens,
  // and the dollar range when low and high differ)", so each count and dollar end of a Regular tooltip is text there.
  it('still prints the exact count and range of every figure Regular gives a tooltip', () => {
    const missing = screens.flatMap(({ name }) => {
      const shown = read.accessible.text.get(name) ?? '';
      return (read.regular.popovers.get(name) ?? []).filter((text) => !isPrinted(shown, text)).map((text) => `${name}: ${text}`);
    });
    const withWorkings = screens.filter(({ name }) => (read.regular.popovers.get(name) ?? []).length > 0).map(({ name }) => name.replace(/ \d+$/, ''));

    expect({ screens: [...new Set(withWorkings)], missing }).toEqual({
      screens: expect.arrayContaining(['Home', 'Live', 'Continue', 'Sessions', 'Session detail', 'Replay', 'Settings', 'Guide']) as unknown,
      missing: [],
    });
  });
});

describe('the same screens in Regular', () => {
  // The control: Regular prints no working list, so a list in a paragraph there would be some other fault.
  it('print no working list inside phrasing content, and React warns of no nesting', () => {
    expect({ misplaced: named(read.regular.misplaced), nesting: read.regular.nesting }).toEqual({ misplaced: [], nesting: [] });
  });
});
