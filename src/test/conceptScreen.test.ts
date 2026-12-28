import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BeatId } from '../core/concept';
import { Concept } from '../ui/screens/Concept';
import { clockIn, LABEL, NOTE, openConcept, STORY_BEATS, type Walkthrough } from './conceptRig';
import { restoreStorage, type StorageSetup } from './displayModeRig';
import { renderSeeded, textIn, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { elementAt, elementOf, openAncestors } from './theme';

// Spec e7-concept-walkthrough Behaviour 5 (the simulation label), 8 and 9 (the stage: the clock, then the
// session card), 20 (the controls and the caption above the picture), 22 (neither mode shows something the
// other lacks), 23 and 24 (the two lists). A panel is an element with the class panel, as in panels.test.ts;
// the stage is the first of the three, the lists standing below it.

const open: Walkthrough[] = [];

afterEach(async () => {
  for (const story of open.splice(0)) await story.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function opened(beat: BeatId, storage: StorageSetup): Promise<Walkthrough> {
  const story = await openConcept({ beat, storage });
  open.push(story);
  return story;
}

function screen(beat: BeatId = 'working'): string {
  return renderSeeded([], createElement(Concept, { beat }), NOW);
}

/** The text of each panel that stands in no other panel, popovers left out, in document order. */
function panelTexts(markup: string): string[] {
  const shown = withoutPopovers(markup);
  return panelsOf(shown).map(textIn);
}

function panelsOf(markup: string): string[] {
  return [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
    .filter((m) => elementOf(m[0]).classes.includes('panel') && !openAncestors(markup, m.index ?? 0).some((e) => e.classes.includes('panel')))
    .map((m) => elementAt(markup, m.index ?? 0));
}

const MODES: { mode: string; storage: StorageSetup }[] = [
  { mode: 'Regular', storage: { kind: 'working', mode: 'regular' } },
  { mode: 'Accessible', storage: { kind: 'working', mode: 'accessible' } },
];

describe('the simulation label', () => {
  // Behaviour 5: "It is visible text in every beat and in both display modes." Five places at least: the first
  // line of each panel, the foot of the stage, and the end of "What this needs" (item 35, Addendum 1).
  const drawn = MODES.flatMap(({ mode, storage }) => STORY_BEATS.map(({ id }) => ({ mode, storage, id })));

  it.each(drawn)('is the first line of all three panels and stands at the foot of the stage on $id in $mode', async ({ id, storage }) => {
    const story = await opened(id, storage);

    const panels = panelTexts(story.page.markup());

    const foot = (panels[0] ?? '').slice((panels[0] ?? '').lastIndexOf(LABEL));
    expect({
      first: panels.map((text) => text.slice(0, LABEL.length)),
      foot: foot.replace(LABEL, '').replace(/^[\s.]+/, ''),
      shown: story.page.text().split(LABEL.toLowerCase()).length - 1 >= 5,
    }).toEqual({ first: [LABEL, LABEL, LABEL], foot: NOTE, shown: true });
  });
});

describe('the stage', () => {
  const cards: { id: BeatId; state: string; place: string; clock: string }[] = [
    { id: 'working', state: 'agent working', place: 'in memory', clock: '13:58' },
    { id: 'quicksave', state: 'waiting for you', place: 'in memory', clock: '14:07' },
    { id: 'hibernate', state: 'hibernated', place: 'on disk only', clock: '14:08' },
    { id: 'hours-pass', state: 'hibernated', place: 'on disk only', clock: '17:40' },
    { id: 'restore', state: 'waiting for you', place: 'in memory', clock: '17:40' },
  ];

  it.each(cards)('shows the clock at $clock and then the session card, "$state" and "$place", on $id', ({ id, state, place, clock }) => {
    const stage = panelTexts(screen(id))[0] ?? '';
    const card = stage.slice(stage.indexOf(clock));

    expect({ clock: clockIn(stage), missing: ['refactor-auth', 'local-8B-q4', state, place].filter((word) => !card.includes(word)) }).toEqual({ clock, missing: [] });
  });

  it('shows the clock at 17:40 on Continue', () => {
    expect(clockIn(panelTexts(screen('continue'))[0] ?? '')).toBe('17:40');
  });

  // Behaviour 9: "It shows no countdown". Quicksave has no fuse, so no m:ss stands on its stage.
  it('shows no countdown beside the warmth meter', () => {
    const stage = panelTexts(screen('quicksave'))[0] ?? '';

    expect({ meter: stage.includes('in memory'), countdowns: stage.match(/\b\d:\d{2}\b/g) ?? [] }).toEqual({ meter: true, countdowns: [] });
  });

  it('puts the slider, the Play button and the caption above the picture', () => {
    const markup = screen('working');
    const picture = markup.indexOf('13:58');
    const places = [markup.search(/<input\b[^>]*type="range"/), markup.search(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*Play/), markup.indexOf('You and the agent are working.')];

    expect({ picture: picture >= 0, above: places.map((place) => place >= 0 && place < picture) }).toEqual({ picture: true, above: [true, true, true] });
  });
});

describe('the display modes', () => {
  const beats: { id: BeatId }[] = [{ id: 'walk-away' }, { id: 'continue' }];

  // #93 Behaviour 10: "In Accessible mode every rounded figure is printed in full instead", so a save's rounded
  // size in Regular is looked for in Accessible as its exact count.
  const inFull = new Map([
    ['48k', '48,000'],
    ['32k', '32,000'],
    ['64k', '64,000'],
  ]);

  it.each(beats)('print in Accessible every word that Regular shows or holds in a popover on $id', async ({ id }) => {
    // A word ends in a letter or digit: "48,000" and "14:07" stay whole, a comma or colon after a word is left out.
    const wordsIn = (markup: string): string[] => textIn(markup).toLowerCase().match(/[\w:,-]*\w/g) ?? [];
    const regular = wordsIn(screen(id)).map((word) => inFull.get(word) ?? word);
    vi.useRealTimers();
    const story = await opened(id, { kind: 'working', mode: 'accessible' });

    const accessible = new Set(wordsIn(withoutPopovers(story.page.markup())));

    expect({ drawn: regular.length > 0, missing: regular.filter((word) => !accessible.has(word)) }).toEqual({ drawn: true, missing: [] });
  });
});

describe('the two lists', () => {
  // The markers are the names Behaviour 23 and 24 give, matched in any case.
  const lists: { title: string; items: number; markers: RegExp[] }[] = [
    {
      title: 'What exists today, for hosted sessions',
      items: 3,
      markers: [/clock/i, /\bcold\b/i, /wake cost/i, /next message/i, /notif/i, /provider/i, /Claude/],
    },
    { title: 'What this needs', items: 2, markers: [/local model server/i, /\bsav/i, /\bdisk\b/i, /restor/i, /measure/i, /your machine/i, /faster/i] },
  ];

  it.each(lists)('holds $items items under "$title"', ({ title, items, markers }) => {
    const panel = panelsOf(screen()).find((markup) => textIn(markup).includes(title)) ?? '';
    // The label holds "measured", so it is set aside before the markers are looked for.
    const text = textIn(panel).replaceAll(LABEL, '');

    expect({ items: [...panel.matchAll(/<(?:li|dt)\b/g)].length, missing: markers.filter((marker) => !marker.test(text)).map(String) }).toEqual({ items, missing: [] });
  });
});
