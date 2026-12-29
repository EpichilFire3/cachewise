import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shell } from '../ui/Shell';
import { chainAt, elementsNamed, inheritedAt, pixels, valueAt } from './controlRig';
import { restoreStorage } from './displayModeRig';
import { removeTempDirs } from './jsonl';
import { renderSeeded, textIn } from './screens';
import { openTab, type Tab } from './scrollRig';
import { live, liveResponse, NOW } from './shellFixtures';
import { attrOf, type El } from './theme';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 82: the rail below 60rem scrolls its current item into view,
// its links are 44 px tall at 40rem and below, and a Live now name is cut before its countdown. The scrolling is read in
// the faked tab of scrollRig.ts, where each of the seven links is 100 px wide; sizes and cuts are the rules that make
// them (controlRig.ts).

const tabs: Tab[] = [];

afterEach(async () => {
  for (const tab of tabs.splice(0)) await tab.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

async function openOnPhone(fragment: string): Promise<Tab> {
  const tab = await openTab(fragment, { width: 390 });
  tabs.push(tab);
  return tab;
}

describe('the current item of the rail at 390 px', () => {
  const rows: { what: string; start: string; go: (tab: Tab) => Promise<void>; item: string }[] = [
    { what: 'Settings, opened in a new tab', start: '#/settings', go: () => Promise.resolve(), item: '#/settings' },
    { what: 'Settings, opened from Home', start: '#/', go: (tab) => tab.type('#/settings'), item: '#/settings' },
    { what: 'Home, opened from Settings', start: '#/settings', go: (tab) => tab.type('#/'), item: '#/' },
  ];

  it.each(rows)('is wholly inside the window: $what', async ({ start, go, item }) => {
    const tab = await openOnPhone(start);

    await go(tab);

    const { left, right } = tab.boxOf(tab.railLink(item));
    expect({ left: left >= 0, right: right <= 390 }).toEqual({ left: true, right: true });
  });
});

/** The rail's markup over one live session of this name. */
const railOver = (name: string): string => {
  const markup = renderSeeded([[['live'], liveResponse([live('live-a', name)])]], createElement(Shell, { route: { name: 'settings' } }), NOW);
  return markup.slice(0, markup.search(/<main\b/));
};

describe('a rail link', () => {
  /** The height the rules give: the larger of a height and a least height; 0 when they give neither. */
  function heightOf(chain: El[], width: number): number {
    const sizes = [valueAt(chain, ['height', 'block-size'], width), valueAt(chain, ['min-height', 'min-block-size'], width)];
    return Math.max(0, ...sizes.filter((size) => size !== undefined).map(pixels).filter(Number.isFinite));
  }

  // 40rem is 640 px.
  it.each([{ width: 390 }, { width: 640 }])('is 44 px tall at $width px', ({ width }) => {
    const markup = railOver('Alpha');
    const link = elementsNamed(markup, ['a']).find(({ open }) => attrOf(open, 'href') === '#/settings');
    if (link === undefined) throw new Error('the rail has no link to Settings');

    expect(heightOf(chainAt(markup, link.at), width)).toBe(44);
  });
});

describe('a Live now entry', () => {
  // The session wrote a 1-hour cache 2 minutes before NOW, so its countdown reads 58:00.
  it('cuts its name with an ellipsis, the countdown outside the cut', () => {
    const name = 'Alpha '.repeat(20).trim();
    const markup = railOver(name);
    const entry = elementsNamed(markup, ['a']).find(({ whole }) => textIn(whole).includes(name));
    if (entry === undefined) throw new Error('the rail has no entry of that name');

    const cut = elementsNamed(entry.whole, ['[a-z][\\w-]*'])
      .map(({ at, whole }) => ({ chain: chainAt(markup, entry.at + at), text: textIn(whole) }))
      .filter(({ chain, text }) => text.includes(name) && valueAt(chain, ['text-overflow']) === 'ellipsis');

    expect({
      countdown: textIn(entry.whole).includes('58:00'),
      cut: cut.map(({ chain, text }) => ({
        text,
        hidden: /\b(?:hidden|clip)\b/.test(valueAt(chain, ['overflow', 'overflow-x']) ?? ''),
        oneLine: /\bnowrap\b/.test(inheritedAt(chain, ['white-space', 'text-wrap']) ?? ''),
      })),
    }).toEqual({ countdown: true, cut: [{ text: name, hidden: true, oneLine: true }] });
  });
});
