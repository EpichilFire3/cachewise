import { afterEach, describe, expect, it, vi } from 'vitest';
import { openConcept, STORY_BEATS, type StoryOptions, type Walkthrough } from './conceptRig';
import { restoreStorage } from './displayModeRig';

// Spec e7-concept-walkthrough Behaviour 14, 15 and 21 (a play in stills stops on reaching beat 8, and Play at
// the end shows beat 1's still at once), 19 (while paused nothing moves, except to a still) and Failure 32
// (switched off again during play, the story moves on from where it stands), each where reduced motion or
// Accessible mode changes while the screen is open. Beat 8 starts 35 seconds into the story. 3.6 seconds in,
// the moving picture reads 14:02 and beat 1's still reads 13:58, as conceptPlayback.test.ts explains. With
// stills only, a dragged moment becomes its beat's still (Data flow, Scrubbing).

const open: Walkthrough[] = [];

async function concept(options: StoryOptions): Promise<Walkthrough> {
  const story = await openConcept({ ...options, withSwitch: true });
  open.push(story);
  return story;
}

afterEach(async () => {
  for (const story of open.splice(0)) await story.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const WALK_AWAY_STILL = STORY_BEATS[1]?.still ?? Number.NaN;

interface Mode {
  what: string;
  /** Opens the screen with the mode already on. */
  on: StoryOptions;
  turnOn: (story: Walkthrough) => Promise<void>;
  turnOff: (story: Walkthrough) => Promise<void>;
}

const MODES: Mode[] = [
  { what: 'reduced motion', on: { reduced: true }, turnOn: (story) => story.setReduced(true), turnOff: (story) => story.setReduced(false) },
  {
    what: 'Accessible mode',
    on: { storage: { kind: 'working', mode: 'accessible' } },
    turnOn: (story) => story.page.press(),
    turnOff: (story) => story.page.press(),
  },
];

/** The story playing with motion on, one second into beat 8. */
async function playingInBeat8(): Promise<Walkthrough> {
  const story = await concept({});
  await story.drag(35_000);
  await story.pressPlay();
  await story.run(1_000);
  return story;
}

describe('a mode switched on while beat 8 plays', () => {
  it.each(MODES)("stops the story on beat 8's still with $what", async ({ turnOn }) => {
    const story = await playingInBeat8();
    const before = story.button();
    await turnOn(story);

    await story.run(1_000);

    expect({ before, after: story.state() }).toEqual({ before: 'Pause', after: { at: 40_000, spoken: 'Beat 8 of 8: Fork', button: 'Play' } });
  });

  it.each(MODES)("shows beat 1's still at once when Play is pressed after the stop with $what", async ({ turnOn }) => {
    const story = await playingInBeat8();
    await turnOn(story);
    await story.run(1_000);
    await story.pressPlay();

    await story.run(100);

    expect({ ...story.state(), clock: story.clock() }).toEqual({ at: 0, spoken: 'Beat 1 of 8: Working', button: 'Pause', clock: '13:58' });
  });
});

describe('a mode switched off while the story is paused', () => {
  it.each(MODES)('leaves the still of a dragged moment in place with $what', async ({ on, turnOff }) => {
    const story = await concept(on);
    await story.drag(3_600);
    const before = { ...story.state(), clock: story.clock() };
    await turnOff(story);
    const after = { ...story.state(), clock: story.clock() };

    await story.run(10_000);

    const still = { at: 0, spoken: 'Beat 1 of 8: Working', button: 'Play', clock: '13:58' };
    expect({ before, after, later: { ...story.state(), clock: story.clock() } }).toEqual({ before: still, after: still, later: still });
  });

  // The moment was dragged to with motion on. The spec does not say whether the slider moves with the picture here, so only the picture is read.
  it.each(MODES)('leaves the still that $what changed the picture to', async ({ turnOn, turnOff }) => {
    const story = await concept({});
    await story.drag(3_600);
    await turnOn(story);
    const before = story.clock();
    await turnOff(story);
    const after = story.clock();

    await story.run(10_000);

    expect({ before, after, later: story.clock() }).toEqual({ before: '13:58', after: '13:58', later: '13:58' });
  });
});

describe('a mode switched off while the story plays', () => {
  // 9 seconds is inside Walk away and past its still, so a story that kept the dragged moment would pass 9 seconds at once.
  it.each(MODES)('moves on from the still of beat 2 and not from the dragged moment with $what', async ({ on, turnOff }) => {
    const story = await concept(on);
    await story.drag(9_000);
    await story.pressPlay();
    await story.run(1_000);
    await turnOff(story);

    await story.run(1_000);

    const { at, spoken, button } = story.state();
    expect({ at, movedOn: at > WALK_AWAY_STILL && at <= WALK_AWAY_STILL + 1_100, spoken, button }).toMatchObject({
      movedOn: true,
      spoken: 'Beat 2 of 8: Walk away',
      button: 'Pause',
    });
  });
});
