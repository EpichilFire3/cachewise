import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { pad } from './cappedFixtures';
import { NOW, wakeOf } from './continueFixtures';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { HOUR } from './jsonl';
import {
  buttonsNamed,
  cardNamed,
  chipCounts,
  fieldIn,
  focused,
  focusOnMenu,
  hasField,
  left,
  openMarked,
  outline,
  pressInField,
  pressNamed,
  textOfField,
  toggleChip,
  typeOver,
  type MarkedPage,
} from './marksRig';
import { MIN } from './replayFixtures';
import { hovers, popovers } from './screens';

// Ticket #76 on the mounted Continue screen: spec e5-continue-screen Behaviour 6 and 19 (pins), 9 and 18 (the
// person's own name), 16 (the actions), 20 and 21 (an archived session and its undo line), and Failure 40 (80
// characters), in the words of spec L1 Behaviour 46 (the chips), 48 (Archive, "Archived. Undo", renaming) and 91 (the
// focus after a card leaves the list).
// Names are read in lower case, as marksRig.ts gives them.

const pages: MarkedPage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(...sessions: ContinueSession[]): Promise<MarkedPage> {
  const page = await openMarked(sessions);
  pages.push(page);
  return page;
}

const LENS = left('Lens study', 26 * HOUR);
const NAMED = left('Lens study', 26 * HOUR, { marks: { name: 'Dawn optics' } });

/** Alpha, Bravo and Charlie, newest first, none stale. */
const THREE = [left('Alpha', 2 * HOUR), left('Bravo', 3 * HOUR), left('Charlie', 4 * HOUR)];

/** "Session 01" to "Session n", newest first, none stale. */
const many = (count: number): ContinueSession[] => Array.from({ length: count }, (_, i) => left(`Session ${pad(i + 1, 2)}`, 2 * HOUR + (i + 1) * MIN));

/** The focus on the button of the card's menu, which offers the action (ticket #94, spec L1 Behaviour 13: secondary actions sit in an overflow menu). */
const onMenu = (action: string, card: string): object => ({
  offers: expect.arrayContaining([expect.stringMatching(new RegExp(`^${action}\\b`))]) as unknown,
  card,
  inSight: true,
});

/** The text of what has the focus, and whether it is on the card of that name. */
function focusOnName(page: MarkedPage, card: string): { text: string; onCard: boolean } {
  const at = focused(page.root);
  return { text: norm(at.textContent), onCard: cardNamed(page.root, card).contains(at) };
}

/** Opens the name field of the card:the action is named with the verb of spec L1 Behaviour 48, "while a session is being renamed". */
const openName = (page: MarkedPage, card: string): Promise<void> => pressNamed(page, cardNamed(page.root, card), /^rename\b/);

describe("the person's own name", () => {
  // Spec ui-declutter-and-cache-actions Behaviour 6: a tooltip exists only on a rounded figure, so the name has none for the title.
  it('shows the saved name with no hover holding the title', async () => {
    const page = await open(LENS);
    await openName(page, 'lens study');
    await typeOver(page, 'Dawn optics');

    await pressNamed(page, page.root, /^save\b/);

    const hover = [...hovers(page.markup()), ...popovers(page.markup())].map(norm);
    expect({ shown: outline(page.root), title: hover.filter((text) => text.includes('lens study')) }).toEqual({ shown: ['dawn optics'], title: [] });
  });

  it('saves the name on Enter', async () => {
    const page = await open(LENS);
    await openName(page, 'lens study');
    await typeOver(page, 'Dawn optics');

    await pressInField(page, 'Enter');

    expect({ shown: outline(page.root), kept: page.server.kept(LENS.id) }).toEqual({ shown: ['dawn optics'], kept: { name: 'Dawn optics' } });
  });

  it('opens an empty field with the title as its placeholder', async () => {
    const page = await open(LENS);

    await openName(page, 'lens study');

    const field = fieldIn(page.root);
    expect({ text: textOfField(field), placeholder: field.getAttribute('placeholder') }).toEqual({ text: '', placeholder: 'Lens study' });
  });

  it("opens the field with the person's own name", async () => {
    const page = await open(NAMED);

    await openName(page, 'dawn optics');

    expect(textOfField(fieldIn(page.root))).toBe('Dawn optics');
  });

  it('stores nothing when the field is saved untouched', async () => {
    const page = await open(LENS);
    await openName(page, 'lens study');

    await pressNamed(page, page.root, /^save\b/);

    expect({ field: hasField(page.root), shown: outline(page.root), kept: page.server.kept(LENS.id) }).toEqual({ field: false, shown: ['lens study'], kept: {} });
  });

  it('removes the name when an empty one is saved', async () => {
    const page = await open(NAMED);
    await openName(page, 'dawn optics');
    await typeOver(page, '');

    await pressNamed(page, page.root, /^save\b/);

    expect({ shown: outline(page.root), kept: page.server.kept(NAMED.id) }).toEqual({ shown: ['lens study'], kept: {} });
  });

  const leaving: { way: string; act: (page: MarkedPage) => Promise<void> }[] = [
    { way: 'Cancel', act: (page) => pressNamed(page, page.root, /^cancel\b/) },
    { way: 'Escape', act: (page) => pressInField(page, 'Escape') },
  ];

  it.each(leaving)('saves nothing on $way', async ({ act }) => {
    const page = await open(LENS);
    await openName(page, 'lens study');
    await typeOver(page, 'Dawn optics');

    await act(page);

    expect({ field: hasField(page.root), shown: outline(page.root), changes: page.server.changes }).toEqual({ field: false, shown: ['lens study'], changes: [] });
  });

  const closing: { way: string; act: (page: MarkedPage) => Promise<void>; card: string }[] = [
    { way: 'Save', act: (page) => pressNamed(page, page.root, /^save\b/), card: 'dawn optics' },
    { way: 'Enter', act: (page) => pressInField(page, 'Enter'), card: 'dawn optics' },
    { way: 'Cancel', act: (page) => pressNamed(page, page.root, /^cancel\b/), card: 'lens study' },
    { way: 'Escape', act: (page) => pressInField(page, 'Escape'), card: 'lens study' },
  ];

  it.each(closing)('puts the focus back on the menu that holds Rename after $way', async ({ act, card }) => {
    const page = await open(LENS);
    await openName(page, 'lens study');
    await typeOver(page, 'Dawn optics');

    await act(page);

    expect(focusOnMenu(page.root)).toEqual(onMenu('rename', card));
  });

  it('takes no more than 80 characters in the field', async () => {
    const page = await open(LENS);
    await openName(page, 'lens study');
    await typeOver(page, 'x'.repeat(81));

    await pressNamed(page, page.root, /^save\b/);

    expect(page.server.kept(LENS.id)).toEqual({ name: 'x'.repeat(80) });
  });
});

describe('the actions of a card', () => {
  const rows: { state: string; marks: ContinueSession['marks']; pin: string; counts: { pin: number; unpin: number } }[] = [
    { state: 'not pinned', marks: undefined, pin: 'Pin', counts: { pin: 1, unpin: 0 } },
    { state: 'pinned', marks: { pinned: true }, pin: 'Unpin', counts: { pin: 0, unpin: 1 } },
  ];

  it.each(rows)('offers $pin on a card that is $state', async ({ marks, counts }) => {
    const page = await open(left('Lens study', 26 * HOUR, marks === undefined ? {} : { marks }));

    const card = cardNamed(page.root, 'lens study');
    const count = (label: RegExp): number => buttonsNamed(card, label).length;
    // The copy button is that of Reopen's code block (spec L1 Behaviour 42).
    expect({ copy: count(/^copy\b/), rename: count(/^rename\b/), archive: count(/^archive\b/), pin: count(/^pin\b/), unpin: count(/^unpin\b/) }).toEqual({
      copy: 1,
      rename: 1,
      archive: 1,
      ...counts,
    });
  });
});

describe('a pin', () => {
  // The pinned session is the oldest, the cheapest to wake and the smallest, so each sort alone would put it last.
  const pinned = left('Pinned', 72 * HOUR, { marks: { pinned: true }, tokens: { input: 0, read: 10_000, write: 0 }, wake: wakeOf(10_000, 0.03, 0.6) });
  const small = left('Small', 2 * HOUR, { tokens: { input: 0, read: 100_000, write: 0 }, wake: wakeOf(100_000, 0.3, 6) });
  const large = left('Large', 3 * HOUR);
  const sorts: { label: string; expected: string[] }[] = [
    { label: 'Most recent', expected: ['pinned', 'small', 'large'] },
    { label: 'Re-read cost', expected: ['pinned', 'large', 'small'] },
    { label: 'Context size', expected: ['pinned', 'large', 'small'] },
  ];

  it.each(sorts)('puts a pinned old session first by $label', async ({ label, expected }) => {
    const page = await open(small, large, pinned);

    await page.sortBy(label);

    expect(outline(page.root)).toEqual(expected);
  });

  it('moves a pinned card to the top with the focus on the menu that holds Unpin', async () => {
    const page = await open(...THREE);

    await pressNamed(page, cardNamed(page.root, 'charlie'), /^pin\b/);

    expect({ shown: outline(page.root), focus: focusOnMenu(page.root) }).toEqual({ shown: ['charlie', 'alpha', 'bravo'], focus: onMenu('unpin', 'charlie') });
  });

  it('moves an unpinned card back to its place with the focus on the menu that holds Pin', async () => {
    const page = await open(left('Alpha', 2 * HOUR), left('Bravo', 3 * HOUR), left('Charlie', 4 * HOUR, { marks: { pinned: true } }));

    await pressNamed(page, cardNamed(page.root, 'charlie'), /^unpin\b/);

    expect({ shown: outline(page.root), focus: focusOnMenu(page.root) }).toEqual({ shown: ['alpha', 'bravo', 'charlie'], focus: onMenu('pin', 'charlie') });
  });

  // Spec L1 Behaviour 46: a session is Idle when idle for 2 days or more and not pinned, and Idle is off at first.
  // Addendum 1, Behaviour 91: when Unpin removes a card from the list, the focus "moves to the name of the next card".
  it('sends an unpinned old card to Idle, which is off, with the focus on the name of the next card', async () => {
    const page = await open(left('Alpha', 2 * HOUR), left('Old', 72 * HOUR, { marks: { pinned: true } }));
    const before = { shown: outline(page.root), idle: chipCounts(page.root).idle };

    await pressNamed(page, cardNamed(page.root, 'old'), /^unpin\b/);

    expect({ before, after: { shown: outline(page.root), idle: chipCounts(page.root).idle }, focus: focusOnName(page, 'alpha') }).toEqual({
      before: { shown: ['old', 'alpha'], idle: 0 },
      after: { shown: ['alpha'], idle: 1 },
      focus: { text: 'alpha', onCard: true },
    });
  });

  it('keeps an unpinned old card in the list while Idle is on, with the focus on the menu that holds Pin', async () => {
    const page = await open(left('Alpha', 2 * HOUR), left('Old', 72 * HOUR, { marks: { pinned: true } }));
    await toggleChip(page, 'idle');

    await pressNamed(page, cardNamed(page.root, 'old'), /^unpin\b/);

    expect({ shown: outline(page.root), focus: focusOnMenu(page.root) }).toEqual({ shown: ['alpha', 'old'], focus: onMenu('pin', 'old') });
  });

  it('opens the whole list when an unpinned card lands past its cut', async () => {
    const sessions = many(51).map((s): ContinueSession => (s.title === 'Session 51' ? { ...s, marks: { pinned: true } } : s));
    const page = await open(...sessions);

    await pressNamed(page, cardNamed(page.root, 'session 51'), /^unpin\b/);

    const shown = outline(page.root);
    expect({ count: shown.length, last: shown.at(-1), focus: focusOnMenu(page.root) }).toEqual({ count: 51, last: 'session 51', focus: onMenu('pin', 'session 51') });
  });
});

describe('an archived session', () => {
  // Addendum 1, Behaviour 91: after Archive "keyboard focus moves to the name of the next card".
  it('leaves a line "Archived. Undo" in the place of its card, with the focus on the name of the next card', async () => {
    const page = await open(...THREE);

    await pressNamed(page, cardNamed(page.root, 'bravo'), /^archive\b/);

    expect({ shown: outline(page.root), focus: focusOnName(page, 'charlie') }).toEqual({
      shown: ['alpha', 'archived.', 'charlie'],
      focus: { text: 'charlie', onCard: true },
    });
  });

  it('brings the card back with its name and pin on Undo', async () => {
    const page = await open(left('Alpha', 2 * HOUR), left('Lens study', 26 * HOUR, { marks: { name: 'Dawn optics', pinned: true } }));
    await pressNamed(page, cardNamed(page.root, 'dawn optics'), /^archive\b/);
    const archived = outline(page.root);

    await pressNamed(page, page.root, /^undo\b/);

    expect({ archived, shown: outline(page.root), kept: page.server.kept(LENS.id), focus: focusOnMenu(page.root) }).toEqual({
      archived: ['archived.', 'alpha'],
      shown: ['dawn optics', 'alpha'],
      kept: { name: 'Dawn optics', pinned: true },
      focus: onMenu('archive', 'dawn optics'),
    });
  });

  it('keeps the line when the list is fetched again', async () => {
    const page = await open(...THREE);
    await pressNamed(page, cardNamed(page.root, 'bravo'), /^archive\b/);
    await page.pass(MIN);
    const before = page.server.asked;

    await page.refocus();

    expect({ fetched: page.server.asked > before, shown: outline(page.root) }).toEqual({ fetched: true, shown: ['alpha', 'archived.', 'charlie'] });
  });

  it('shows neither the line nor the card after leaving the screen', async () => {
    const page = await open(...THREE);
    await pressNamed(page, cardNamed(page.root, 'bravo'), /^archive\b/);

    await page.leaveAndReturn();

    expect(outline(page.root)).toEqual(['alpha', 'charlie']);
  });

  it('counts no undo line toward the 50', async () => {
    const page = await open(...many(51));

    await pressNamed(page, cardNamed(page.root, 'session 01'), /^archive\b/);

    const shown = outline(page.root);
    expect({ first: shown[0], count: shown.length, last: shown.at(-1), control: buttonsNamed(page.root, /^show all\b/).length }).toEqual({
      first: 'archived.',
      count: 51,
      last: 'session 51',
      control: 0,
    });
  });

  it('keeps a dropped session off the list after a new request', async () => {
    const page = await open(left('Alpha', 2 * HOUR), left('Bravo', MIN, { marks: { droppedAt: NOW - HOUR } }));

    expect(outline(page.root)).toEqual(['alpha']);
  });
});
