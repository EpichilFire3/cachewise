import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeTempDirs } from './jsonl';
import { keyboardStops, SCREENS, shellScreen } from './shellScreens';
import { attrOf, elementAt, elementOf, firstOpenTag } from './theme';

// Ticket #25, criterion 2 (WCAG 2.4.1): on any screen, the first Tab from the top of the page reaches a
// link that moves focus to the main content, before the rail's links. Ruling (ledger): the link's href is
// "#<id>" for an element of the page; that element holds the screen's level-1 heading and carries
// tabindex -1, so focus can be moved there. The Shell is drawn on each route with every screen's data.

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** The opening tag of the first keyboard stop. */
function firstStop(markup: string): string {
  return keyboardStops(markup)[0]?.tag ?? '';
}

/** The whole element whose id is `id`; the empty string when no element carries it. */
function elementWithId(markup: string, id: string): string {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const at = new RegExp(`<[a-zA-Z][\\w-]*\\b[^>]*\\sid="${escaped}"`).exec(markup)?.index;
  return at === undefined ? '' : elementAt(markup, at);
}

describe('skip link', () => {
  it.each(SCREENS)('makes a link to an element of the page the first keyboard stop on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    const first = firstStop(markup);
    const href = attrOf(first, 'href') ?? '';
    expect({ tag: elementOf(first).tag, fragment: /^#[^/]/.test(href), target: elementWithId(markup, href.slice(1)) !== '' }).toEqual({
      tag: 'a',
      fragment: true,
      target: true,
    });
  });

  it.each(SCREENS)('points the skip link at a focusable element holding the level-1 heading on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    const target = elementWithId(markup, (attrOf(firstStop(markup), 'href') ?? '').slice(1));
    expect({ heading: /<h1\b/.test(target), tabindex: attrOf(firstOpenTag(target), 'tabindex') }).toEqual({ heading: true, tabindex: '-1' });
  });
});
