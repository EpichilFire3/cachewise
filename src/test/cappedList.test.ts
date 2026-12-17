import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Capped } from '../ui/components/Capped';
import { mount, type Page } from './detailsRig';
import { T0 } from './jsonl';

// ui-revision Behaviour 20 and Failure 33 at the shared capped-list control (bundle: Capped). A capped list
// shows its first `cap` items, then one quiet "Show all N" control (N the full count) that opens the rest in
// place; the control is absent when N is not above the cap. Each item is a word with no other word inside
// it, so a word in the shown text is an item shown.

const pages: Page[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NOW = T0;
const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];

function words(count: number): string[] {
  return WORDS.slice(0, count);
}

function capped(items: string[], cap: number): ReactElement {
  return createElement(Capped<string>, {
    items,
    cap,
    children: (shown: string[]) =>
      createElement(
        'ul',
        null,
        shown.map((word) => createElement('li', { key: word }, word)),
      ),
  });
}

async function listOf(count: number, cap: number): Promise<Page> {
  const page = await mount(capped(words(count), cap), NOW);
  pages.push(page);
  return page;
}

describe('Capped', () => {
  const absent: { what: string; count: number; cap: number }[] = [
    { what: 'an empty list', count: 0, cap: 3 },
    { what: 'fewer items than the cap', count: 2, cap: 3 },
    { what: 'as many items as the cap', count: 3, cap: 3 },
  ];

  it.each(absent)('shows no Show all control for $what', async ({ count, cap }) => {
    const page = await listOf(count, cap);

    expect(page.text()).not.toContain('show all');
  });

  const present: { what: string; count: number; cap: number; control: string }[] = [
    { what: 'one item over the cap', count: 4, cap: 3, control: 'show all 4' },
    { what: 'two items under a cap of 0', count: 2, cap: 0, control: 'show all 2' },
  ];

  it.each(present)('shows the control $control for $what', async ({ count, cap, control }) => {
    const page = await listOf(count, cap);

    expect(page.text()).toContain(control);
  });

  const shownRows: { count: number; cap: number; shown: string[] }[] = [
    { count: 4, cap: 3, shown: ['alpha', 'bravo', 'charlie'] },
    { count: 3, cap: 3, shown: ['alpha', 'bravo', 'charlie'] },
    { count: 2, cap: 0, shown: [] },
  ];

  it.each(shownRows)('shows the first $cap of $count items', async ({ count, cap, shown }) => {
    const page = await listOf(count, cap);

    const text = page.text();
    expect(words(count).filter((word) => text.includes(word))).toEqual(shown);
  });

  const openRows: { count: number; cap: number; control: string; shown: string[] }[] = [
    { count: 4, cap: 3, control: 'show all 4', shown: ['alpha', 'bravo', 'charlie', 'delta'] },
    { count: 2, cap: 0, control: 'show all 2', shown: ['alpha', 'bravo'] },
  ];

  it.each(openRows)('shows all $count items after Show all $count is pressed', async ({ count, cap, control, shown }) => {
    const page = await listOf(count, cap);

    await page.press(control);

    const text = page.text();
    expect(words(count).filter((word) => text.includes(word))).toEqual(shown);
  });

  // Behaviour 5 and 6 (ticket #48): a quiet button carries the class quiet on a button element.
  it('draws the Show all control as a quiet button', async () => {
    const page = await listOf(4, 3);

    const buttons = page.around('show all').filter((el) => el.tag === 'button');
    expect(buttons.flatMap((el) => el.classes)).toContain('quiet');
  });
});
