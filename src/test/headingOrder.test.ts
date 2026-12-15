import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeTempDirs } from './jsonl';
import { SCREENS, shellScreen } from './shellScreens';
import { attrOf, elementOf } from './theme';

// Ticket #25, criterion 3 (WCAG 1.3.1, 2.4.6): on any screen, the headings listed in document order
// start with the screen's level-1 heading and skip no level; the not-found page has a level-1 heading.
// The rail shows its "Live now" group (three live sessions are seeded), so its heading is in the list
// wherever the Shell draws it. Headings are h1 to h6 and elements with role "heading" (aria-level,
// 2 by default).

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

function levelOf(openTag: string): number | null {
  const h = /^h([1-6])$/.exec(elementOf(openTag).tag)?.[1];
  if (h !== undefined) return Number(h);
  return attrOf(openTag, 'role') === 'heading' ? Number(attrOf(openTag, 'aria-level') ?? '2') : null;
}

/** The level of every heading in document order. */
function headingLevels(markup: string): number[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].map((m) => levelOf(m[0])).filter((level): level is number => level !== null);
}

/** Each place a heading goes more than one level deeper than the one before it, as "h<a> then h<b>". */
function levelJumps(levels: number[]): string[] {
  return levels.slice(1).flatMap((level, i) => {
    const before = levels[i] ?? 0;
    return level > before + 1 ? [`h${before} then h${level}`] : [];
  });
}

describe('heading order', () => {
  it.each(SCREENS)('puts the level-1 heading first on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect(headingLevels(markup)[0]).toBe(1);
  });

  it.each(SCREENS)('skips no heading level on $name', async ({ route }) => {
    const markup = await shellScreen(route);

    expect(levelJumps(headingLevels(markup))).toEqual([]);
  });
});
