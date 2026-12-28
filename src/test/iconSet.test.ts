import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IconName } from '../ui/components/Icon';
import type { Route } from '../ui/lib/route';
import { Shell } from '../ui/Shell';
import { COLD, NOW, responseOf, WARM } from './continueFixtures';
import { elementsNamed, shapeIn, shapeOf } from './controlRig';
import { removeTempDirs } from './jsonl';
import { renderSeeded, textIn } from './screens';
import { SCREENS, shellScreen } from './shellScreens';
import { attrOf, readRepoFile } from './theme';

// Ticket #94, spec L1 Behaviour 19: "Icons come from the vendored set, at most 32 of them, with no icon dependency. An
// icon sits beside a visible word, except on four icon-only buttons, each with an accessible name: copy, the
// disclosure chevron, the overflow menu, and Reopen in a table row (drawn with the Continue rail icon)."

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The set as the bundle lists it; the spec's list of what it covers is drawn from these. */
const NAMES: IconName[] = [
  'activity',
  'arrow-down',
  'arrow-up',
  'archive',
  'ban',
  'bell',
  'book-open',
  'check',
  'chevron-left',
  'chevron-right',
  'clock',
  'copy',
  'ellipsis',
  'external-link',
  'flame',
  'flask-conical',
  'folder',
  'gauge',
  'house',
  'info',
  'lightbulb',
  'pause',
  'pin',
  'play',
  'radio',
  'rotate-ccw',
  'save',
  'settings',
  'snowflake',
  'split',
  'terminal',
  'triangle-alert',
];

describe('the icon set', () => {
  it('holds at most 32 icon files', () => {
    const files = readdirSync(fileURLToPath(new URL('../ui/components/icons/', import.meta.url))).filter((name) => name.endsWith('.svg'));

    expect({ some: files.length > 0, over: files.slice(32) }).toEqual({ some: true, over: [] });
  });

  it('draws every icon of the set differently', () => {
    expect(new Set(NAMES.map(shapeOf)).size).toBe(32);
  });

  it('depends on no icon package', () => {
    const manifest = JSON.parse(readRepoFile('../../package.json')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
    const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });

    expect({ read: names.includes('react'), icons: names.filter((name) => /icon|lucide|feather|phosphor|fortawesome|tabler/i.test(name)) }).toEqual({ read: true, icons: [] });
  });
});

describe('an icon with no word beside it', () => {
  const MORE: Route[] = [{ name: 'home' }, { name: 'concept' }];

  /** Every screen's markup, Continue with a cold and a warm session. */
  async function allScreens(): Promise<string[]> {
    const drawn = await Promise.all([...SCREENS.map(({ route }) => route), ...MORE].map(shellScreen));
    return [...drawn, renderSeeded([[['continue'], responseOf([COLD, WARM])]], createElement(Shell, { route: { name: 'continue' } }), NOW)];
  }

  it('leaves an icon alone only on the four named buttons, each with an accessible name', async () => {
    const screens = await allScreens();
    const rail = elementsNamed(screens[0] ?? '', ['a']).find(({ open }) => attrOf(open, 'href') === '#/continue');
    const allowed = [shapeOf('copy'), shapeOf('chevron-right'), shapeOf('ellipsis'), shapeIn(rail?.whole ?? '')];

    const alone = screens.flatMap((markup) => elementsNamed(markup, ['button'])).filter(({ whole }) => whole.includes('<svg') && textIn(whole) === '');

    expect({
      found: alone.length > 0,
      unnamed: alone.filter(({ open }) => (attrOf(open, 'aria-label') ?? '').trim() === '').map(({ open }) => open),
      others: alone.filter(({ whole }) => !allowed.includes(shapeIn(whole))).map(({ open }) => open),
    }).toEqual({ found: true, unnamed: [], others: [] });
  });
});
