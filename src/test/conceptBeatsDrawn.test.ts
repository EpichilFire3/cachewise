import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BeatId, type Picture, pictureAt, STILLS } from '../core/concept';
import { StoryPicture } from '../ui/components/StoryPicture';
import { Concept } from '../ui/screens/Concept';
import { squash, triggersIn } from './chartTipsRig';
import { clockIn, LABEL, openConcept, STORY_BEATS, type StoryOptions, type Walkthrough } from './conceptRig';
import { restoreStorage } from './displayModeRig';
import { focusOnto } from './fakePage';
import { popovers, renderSeeded, textIn, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { bothSheets, declared, elementAt, elementOf, rulesCovering } from './theme';

// Spec e7-concept-walkthrough Behaviour 10 to 13, 19, 22 and 35 as the screen draws them. The stage is the first
// element with the class panel, as in conceptScreen.test.ts, and its picture starts with the story's clock
// (Behaviour 8), so what stands before the clock (the slider, the button, the caption) is left out. The fake
// page keeps attributes and no inline styles, so lengths, turns and the line are read from StoryPicture
// rendered to markup. Times are milliseconds into the story.

const WALK_AWAY_STILL = STILLS[1] ?? Number.NaN;
const CONTINUE_STILL = 30_900;
const ENDING = 'illustrative, not measured on your machine';

const open: Walkthrough[] = [];

async function concept(options: StoryOptions = {}): Promise<Walkthrough> {
  const story = await openConcept(options);
  open.push(story);
  return story;
}

afterEach(async () => {
  for (const story of open.splice(0)) await story.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function there<T>(part: T | null | undefined): T {
  if (part === null || part === undefined) throw new Error('the picture lacks this part at this moment');
  return part;
}

function still(beat: BeatId): string {
  return renderSeeded([], createElement(Concept, { beat }), NOW);
}

/** The text of the stage from its clock on, popovers left out, with no space before a comma or a full stop. */
function pictureText(markup: string): string {
  const shown = withoutPopovers(markup);
  const panel = [...shown.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].find((m) => elementOf(m[0]).classes.includes('panel'));
  if (panel === undefined) throw new Error('the screen shows no panel');
  const stage = elementAt(shown, panel.index ?? 0);
  const text = textIn(stage).replace(/\s+([,.])/g, '$1');
  return text.slice(text.indexOf(clockIn(stage)));
}

function draw(picture: Picture): string {
  return renderSeeded([], createElement(StoryPicture, { picture }), NOW);
}

describe('the still of a beat', () => {
  const stills: { id: BeatId; shown: string[]; gone: string[] }[] = [
    { id: 'working', shown: ['13:58', 'refactor-auth', 'local-8B-q4', 'agent working', 'in memory', '1 session', '2 older saves'], gone: ['hibernate in', 'restored'] },
    { id: 'walk-away', shown: ['refactor-auth', 'waiting for you', 'quicksave, then hibernate in 2:30', '1 session', '2 older saves'], gone: ['agent working'] },
    { id: 'quicksave', shown: ['14:07', 'refactor-auth', 'waiting for you', 'saved', '1 session', '2 older saves'], gone: ['saving', 'hibernate in'] },
    { id: 'hibernate', shown: ['14:08', 'refactor-auth', 'hibernated', 'on disk only', '3 saves'], gone: ['2 older saves', 'waiting for you'] },
    { id: 'hours-pass', shown: ['17:40', 'refactor-auth', 'hibernated', 'on disk only', '3 saves'], gone: ['2 older saves', 'waiting for you'] },
    { id: 'restore', shown: ['17:40', 'refactor-auth', 'waiting for you', 'in memory', 'restored', '1 session', '3 saves'], gone: ['hibernated', 'restoring'] },
    {
      id: 'fork',
      shown: ['17:40', 'Quicksave 14:07', 'waiting for you', 'refactor-auth, second approach', 'from the same save', '2 sessions', '3 saves'],
      gone: ['hibernated', 'restoring'],
    },
  ];

  it.each(stills)('shows its objects and state words on $id', ({ id, shown, gone }) => {
    const text = pictureText(still(id));

    expect({ text, missing: shown.filter((words) => !text.includes(words)), left: gone.filter((words) => text.includes(words)) }).toEqual({ text, missing: [], left: [] });
  });

  it('shows two cards waiting for you on fork', () => {
    expect(pictureText(still('fork')).match(/waiting for you/g)).toHaveLength(2);
  });
});

describe('the story moving', () => {
  const moments: { ms: number; shown: string }[] = [
    { ms: 4_000, shown: 'quicksave, then hibernate in 5:00' },
    { ms: 9_900, shown: 'quicksave, then hibernate in 0:00' },
    { ms: 10_000, shown: 'saving' },
    { ms: 13_900, shown: 'saved' },
    { ms: 14_000, shown: '2 older saves' },
    { ms: 18_900, shown: '3 saves' },
    { ms: 31_000, shown: 'restoring' },
  ];

  it.each(moments)('shows "$shown" at $ms ms', async ({ ms, shown }) => {
    const story = await concept();

    await story.drag(ms);

    expect(pictureText(story.page.markup())).toContain(shown);
  });
});

describe('the drawing', () => {
  // One field of the picture is changed and nothing else, so a drawing that stays the same does not show it.
  const parts: { what: string; ms: number; change: (picture: Picture, to: number) => Picture }[] = [
    { what: "the fuse's length", ms: WALK_AWAY_STILL, change: (picture, to) => ({ ...picture, fuse: { ...there(picture.fuse), share: to } }) },
    { what: "the save icon's turn", ms: 10_000, change: (picture, to) => ({ ...picture, save: { ...there(picture.save), degrees: to * 180 } }) },
    { what: "the memory bar's length", ms: 0, change: (picture, to) => ({ ...picture, memory: { ...there(picture.memory), fill: to } }) },
    { what: "the disk bar's length", ms: 0, change: (picture, to) => ({ ...picture, disk: { ...there(picture.disk), fill: to } }) },
    { what: "the warmth meter's length", ms: 0, change: (picture, to) => ({ ...picture, session: { ...there(picture.session), warmth: to } }) },
    { what: "the fork's line", ms: 40_000, change: (picture, to) => ({ ...picture, fork: { ...there(picture.fork), progress: to } }) },
  ];

  it.each(parts)('changes with $what', ({ ms, change }) => {
    const picture = pictureAt(ms);

    expect(draw(change(picture, 0.25))).not.toBe(draw(change(picture, 0.75)));
  });
});

describe('the save cards', () => {
  /** The text of each card after its leading "Wake in", the stage's own closing label and note cut off. */
  function cards(): string[] {
    const text = pictureText(still('continue'));
    return text
      .slice(0, text.lastIndexOf(LABEL))
      .split('Wake in ')
      .slice(1)
      .map((card) => card.trim());
  }

  const saves: { place: number; kind: string; wake: string; facts: string[] }[] = [
    {
      place: 0,
      kind: 'Quicksave',
      wake: '4 s, or 3 min 5 s to read it all again',
      facts: ['refactor-auth', '14:07', '48,000 tokens', 'local-8B-q4', 'Overwrites the last quicksave.'],
    },
    {
      place: 1,
      kind: 'Named save',
      wake: '3 s, or 2 min 3 s to read it all again',
      facts: ['before the refactor', '11:30', '32,000 tokens', 'A moment you labelled to come back to.'],
    },
    {
      place: 2,
      kind: 'Checkpoint before risk',
      wake: '5 s, or 4 min 6 s to read it all again',
      facts: ['before compacting', '13:20', '64,000 tokens', 'Made just before something hard to undo.'],
    },
  ];

  it.each(saves)('lead with the wake cost and end with the simulation label: $kind', ({ place, kind, wake, facts }) => {
    const drawn = cards();
    const card = drawn[place] ?? '';

    expect({ cards: drawn.length, lead: card.slice(0, wake.length), end: card.slice(-LABEL.length), missing: [kind, ...facts].filter((fact) => !card.includes(fact)) }).toEqual({
      cards: 3,
      lead: wake,
      end: LABEL,
      missing: [],
    });
  });

  it('stand in place of the session card and the machine strip', () => {
    const text = pictureText(still('continue'));

    expect(['in memory', 'on disk only', 'hibernated', '3 saves'].filter((words) => text.includes(words))).toEqual([]);
  });
});

describe('the panel "What this needs"', () => {
  // Item 35 (Addendum 1): it also ends with the label, as its last line, in every beat and in both display
  // modes. The panel opens with the label too (Behaviour 5), so it holds the label twice.
  const drawn = (['regular', 'accessible'] as const).flatMap((mode) => STORY_BEATS.map(({ id }) => ({ mode, id })));

  it.each(drawn)('ends with the simulation label on $id in $mode', async ({ mode, id }) => {
    const story = await concept({ beat: id, storage: { kind: 'working', mode } });
    const shown = withoutPopovers(story.page.markup());
    const panels = [...shown.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].filter((m) => elementOf(m[0]).classes.includes('panel')).map((m) => textIn(elementAt(shown, m.index ?? 0)));
    const text = panels.find((panel) => panel.includes('What this needs')) ?? '';

    expect({ end: text.slice(-LABEL.length), labels: text.split(LABEL).length - 1 }).toEqual({ end: LABEL, labels: 2 });
  });
});

describe('the workings', () => {
  // Walk away has the fuse's time; each of the three save cards has its size and its two times.
  const counts: { id: BeatId; count: number }[] = [
    { id: 'walk-away', count: 1 },
    { id: 'continue', count: 9 },
  ];

  it.each(counts)('are $count on $id in Regular', ({ id, count }) => {
    const workings = popovers(still(id)).filter((text) => text.toLowerCase().replace(/\.$/, '').endsWith(ENDING));

    expect(workings).toHaveLength(count);
  });

  it.each(counts)('are all $count printed on $id in Accessible', async ({ id, count }) => {
    const story = await concept({ beat: id, storage: { kind: 'working', mode: 'accessible' } });

    expect(story.page.text().split(ENDING)).toHaveLength(count + 1);
  });

  const figures: { what: string; beat: BeatId; working: () => string }[] = [
    { what: "the fuse's time", beat: 'walk-away', working: () => there(pictureAt(WALK_AWAY_STILL).fuse).working },
    { what: "a save's size", beat: 'continue', working: () => there(pictureAt(CONTINUE_STILL).saves?.[0]).sizeWorking },
    { what: "a save's restore time", beat: 'continue', working: () => there(pictureAt(CONTINUE_STILL).saves?.[0]).restoreWorking },
    { what: "a save's re-read time", beat: 'continue', working: () => there(pictureAt(CONTINUE_STILL).saves?.[0]).rereadWorking },
  ];

  it.each(figures)('open on focus of $what', async ({ beat, working }) => {
    const story = await concept({ beat, storage: { kind: 'working', mode: 'regular' } });
    const { element, popover } = there(triggersIn(story.page.root).find((trigger) => squash(trigger.popover.textContent).includes(squash(working()))));
    const before = popover.matches(':popover-open');

    focusOnto(element);
    await story.run(100);

    expect({ before, focused: popover.matches(':popover-open') }).toEqual({ before: false, focused: true });
  });
});

describe('a paused story', () => {
  // A moment inside each beat, while its change is under way.
  const moments: { ms: number }[] = [{ ms: 1_500 }, { ms: 6_000 }, { ms: 11_000 }, { ms: 15_500 }, { ms: 20_500 }, { ms: 26_000 }, { ms: 32_000 }, { ms: 36_500 }];

  it.each(moments)('draws the same stage 5 seconds later at $ms ms', async ({ ms }) => {
    const story = await concept();
    await story.drag(ms);
    const before = story.page.markup();

    await story.run(5_000);

    expect(story.page.markup()).toBe(before);
  });

  // "The picture at a moment comes from one pure function. Rules out: animations with a clock of their own."
  it.each(moments)('has no element the stylesheets animate at $ms ms', ({ ms }) => {
    const tags = [...draw(pictureAt(ms)).matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].map((m) => m[0]);
    const animated = tags.filter(
      (tag) =>
        /^<animate/i.test(tag) ||
        declared(
          rulesCovering(
            elementOf(tag),
            () => true,
            () => true,
            bothSheets,
          ),
          ['animation', 'animation-name'],
        ).some((value) => value !== 'none'),
    );

    expect({ drawn: tags.length > 0, animated }).toEqual({ drawn: true, animated: [] });
  });
});
