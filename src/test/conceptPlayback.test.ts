import { afterEach, describe, expect, it, vi } from 'vitest';
import { changesOf, openConcept, openShell, type ShellWalkthrough, STORY_BEATS, type StoryOptions, type Walkthrough } from './conceptRig';
import { restoreStorage, type StorageSetup } from './displayModeRig';
import { removeTempDirs } from './jsonl';

// Spec e7-concept-walkthrough Behaviour 2 (an address opened while the story plays), 14 to 19 (playing,
// pausing, dragging, keys, the caption's announcement, nothing moving while paused), 21 (stills under
// reduced motion and in Accessible mode) and Failure 29 to 34. The screen is mounted on the fake page of
// conceptRig.ts; moments are milliseconds into the story. Working's clock runs from 13:58 to 14:02
// (Behaviour 10) and is done half a second before the beat ends (Behaviour 7), so 3.6 seconds in, the
// moving picture reads 14:02 and the beat's still, its first moment, reads 13:58.

const open: Walkthrough[] = [];

async function concept(options: StoryOptions = {}): Promise<Walkthrough> {
  const story = await openConcept(options);
  open.push(story);
  return story;
}

async function shellAt(route: Parameters<typeof openShell>[0]): Promise<ShellWalkthrough> {
  const story = await openShell(route);
  open.push(story);
  return story;
}

afterEach(async () => {
  for (const story of open.splice(0)) await story.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** A whole play is 800 drawn frames. */
const LONG = 30_000;

const VALUES = STORY_BEATS.map((beat) => beat.value);
const WALK_AWAY_STILL = STORY_BEATS[1]?.still ?? Number.NaN;

/** Each beat the story moved to, with the second it did. */
function steps(readings: { ms: number; spoken: string }[], from: string): { spoken: string; second: number }[] {
  return readings.filter((r, k) => r.spoken !== (readings[k - 1]?.spoken ?? from)).map((r) => ({ spoken: r.spoken, second: Math.round(r.ms / 1_000) }));
}

describe('playing the story', () => {
  it('does not move before Play is pressed', async () => {
    const story = await concept();

    const readings = await story.run(6_000);

    expect({ at: [...new Set(readings.map((r) => r.at))], button: story.button() }).toEqual({ at: [0], button: 'Play' });
  });

  it('shows beats 1 to 8 in order after one press', async () => {
    const story = await concept();
    await story.pressPlay();

    const readings = await story.run(42_000);

    expect(changesOf(readings.map((r) => r.spoken))).toEqual(VALUES);
  }, LONG);

  it('stops at the end after 39 to 41 seconds', async () => {
    const story = await concept();
    await story.pressPlay();

    const readings = await story.run(43_000);

    const ms = readings.find((r) => r.at === 40_000)?.ms ?? Number.NaN;
    expect({ ms, inTime: ms >= 39_000 && ms <= 41_000, end: story.state() }).toMatchObject({ inTime: true, end: { at: 40_000, button: 'Play' } });
  }, LONG);

  it('reads Pause on the button while it plays', async () => {
    const story = await concept();

    await story.pressPlay();

    expect(story.button()).toBe('Pause');
  });

  it('starts again from the first moment when Play is pressed at the end', async () => {
    const story = await concept({ beat: 'fork' });
    await story.pressPlay();

    await story.run(1_000);

    expect(story.state()).toMatchObject({ spoken: 'Beat 1 of 8: Working', button: 'Pause' });
  });

  // Beat 1's caption stands before anything changes, so whether the live region already holds it is not asked.
  it('announces each caption once, when the beat changes to its own', async () => {
    const story = await concept();
    await story.pressPlay();

    const readings = await story.run(42_000);

    expect(changesOf(readings.map((r) => r.announced)).slice(1)).toEqual(STORY_BEATS.slice(1).map((beat): unknown => expect.stringContaining(beat.caption)));
  }, LONG);

  it('asks the server for nothing', async () => {
    const story = await concept();
    await story.pressPlay();

    await story.run(5_000);

    expect({ asked: story.asked(), spoken: story.state().spoken }).toEqual({ asked: [], spoken: 'Beat 2 of 8: Walk away' });
  });
});

describe('stopping the story', () => {
  it('holds where it stands when Pause is pressed', async () => {
    const story = await concept();
    await story.pressPlay();
    await story.run(3_000);
    await story.pressPlay();
    const held = story.state();

    const after = await story.run(6_000);

    expect({ partWay: held.at > 2_000 && held.at < 4_000, button: held.button, at: [...new Set(after.map((r) => r.at))] }).toEqual({
      partWay: true,
      button: 'Play',
      at: [held.at],
    });
  });

  const stops: { what: string; stop: (story: Walkthrough) => Promise<void>; at: number }[] = [
    { what: 'the slider is dragged', stop: (story) => story.drag(20_000), at: 20_000 },
    { what: 'a beat key is pressed on the slider', stop: (story) => story.key('slider', 'ArrowRight'), at: WALK_AWAY_STILL },
    { what: 'a beat key is pressed on the button', stop: (story) => story.key('play', 'ArrowRight'), at: WALK_AWAY_STILL },
  ];

  it.each(stops)('holds at the resulting moment when $what', async ({ stop, at }) => {
    const story = await concept();
    await story.pressPlay();
    await story.run(2_000);
    await stop(story);

    const after = await story.run(6_000);

    expect({ at: [...new Set(after.map((r) => r.at))], button: story.button() }).toEqual({ at: [at], button: 'Play' });
  });

  it('moves to the still of another beat, paused, when its address is opened during play', async () => {
    const story = await shellAt({ name: 'concept' });
    await story.pressPlay();
    await story.run(2_000);
    await story.go({ name: 'concept', beat: 'restore' });

    const after = await story.run(2_000);

    expect({ at: [...new Set(after.map((r) => r.at))], state: story.state() }).toEqual({
      at: [34_900],
      state: { at: 34_900, spoken: 'Beat 7 of 8: Restore', button: 'Play' },
    });
  });

  it('opens on beat 1, paused, after the screen was left during play', async () => {
    const story = await shellAt({ name: 'concept' });
    await story.pressPlay();
    await story.run(5_000);
    await story.go({ name: 'sessions' });
    await story.go({ name: 'concept' });

    const after = await story.run(2_000);

    expect({ at: [...new Set(after.map((r) => r.at))], state: story.state() }).toEqual({
      at: [0],
      state: { at: 0, spoken: 'Beat 1 of 8: Working', button: 'Play' },
    });
  });
});

describe('moving by key', () => {
  // Behaviour 17 and Failure 30, from the still of a beat.
  const keys: { on: 'slider' | 'play'; key: string; from: StoryOptions['beat']; to: string; at: number }[] = [
    { on: 'slider', key: 'ArrowRight', from: 'quicksave', to: 'Beat 4 of 8: Hibernate', at: 18_900 },
    { on: 'slider', key: 'ArrowUp', from: 'quicksave', to: 'Beat 4 of 8: Hibernate', at: 18_900 },
    { on: 'slider', key: 'PageUp', from: 'quicksave', to: 'Beat 4 of 8: Hibernate', at: 18_900 },
    { on: 'slider', key: 'ArrowLeft', from: 'hibernate', to: 'Beat 3 of 8: Quicksave', at: 13_900 },
    { on: 'slider', key: 'ArrowDown', from: 'hibernate', to: 'Beat 3 of 8: Quicksave', at: 13_900 },
    { on: 'slider', key: 'PageDown', from: 'hibernate', to: 'Beat 3 of 8: Quicksave', at: 13_900 },
    { on: 'slider', key: 'Home', from: 'hibernate', to: 'Beat 1 of 8: Working', at: 0 },
    { on: 'slider', key: 'End', from: 'hibernate', to: 'Beat 8 of 8: Fork', at: 40_000 },
    { on: 'play', key: 'ArrowRight', from: 'quicksave', to: 'Beat 4 of 8: Hibernate', at: 18_900 },
    { on: 'play', key: 'ArrowLeft', from: 'hibernate', to: 'Beat 3 of 8: Quicksave', at: 13_900 },
    { on: 'slider', key: 'ArrowLeft', from: 'working', to: 'Beat 1 of 8: Working', at: 0 },
    { on: 'slider', key: 'ArrowRight', from: 'fork', to: 'Beat 8 of 8: Fork', at: 40_000 },
    { on: 'play', key: 'ArrowLeft', from: 'working', to: 'Beat 1 of 8: Working', at: 0 },
    { on: 'play', key: 'ArrowRight', from: 'fork', to: 'Beat 8 of 8: Fork', at: 40_000 },
  ];

  it.each(keys)('shows the still of "$to" on $key from $from with the focus on the $on control', async ({ on, key, from, to, at }) => {
    const story = await concept(from === undefined ? {} : { beat: from });

    await story.key(on, key);

    expect(story.state()).toEqual({ at, spoken: to, button: 'Play' });
  });

  // Failure 31: "Right in the middle of beat 3 goes to beat 4's still."
  const partWay: { key: string; to: string; at: number }[] = [
    { key: 'ArrowRight', to: 'Beat 4 of 8: Hibernate', at: 18_900 },
    { key: 'ArrowLeft', to: 'Beat 2 of 8: Walk away', at: WALK_AWAY_STILL },
  ];

  it.each(partWay)('shows the still of "$to" on $key from the middle of beat 3', async ({ key, to, at }) => {
    const story = await concept();
    await story.drag(12_000);

    await story.key('slider', key);

    expect(story.state()).toEqual({ at, spoken: to, button: 'Play' });
  });
});

const STILLS_ONLY: { what: string; options: StoryOptions }[] = [
  { what: 'reduced motion', options: { reduced: true } },
  { what: 'Accessible mode', options: { storage: { kind: 'working', mode: 'accessible' } } },
];

describe('dragging', () => {
  // Failure 34: an unreadable or absent stored mode is Regular, whose picture moves within a beat.
  const regular: { what: string; storage: StorageSetup }[] = [
    { what: 'no mode is stored', storage: { kind: 'working' } },
    { what: 'the stored mode is not a mode', storage: { kind: 'working', mode: 'qx7' } },
    { what: 'browser storage is unreadable', storage: { kind: 'unreadable' } },
    { what: 'browser storage is unavailable', storage: { kind: 'unavailable' } },
  ];

  it.each(regular)('draws the moment under the pointer when $what', async ({ storage }) => {
    const story = await concept({ storage });

    await story.drag(3_600);

    expect({ spoken: story.state().spoken, clock: story.clock() }).toEqual({ spoken: 'Beat 1 of 8: Working', clock: '14:02' });
  });

  it.each(STILLS_ONLY)('draws the still of the beat under the pointer with $what', async ({ options }) => {
    const story = await concept(options);

    await story.drag(3_600);

    expect({ spoken: story.state().spoken, clock: story.clock() }).toEqual({ spoken: 'Beat 1 of 8: Working', clock: '13:58' });
  });
});

describe('playing in stills', () => {
  it.each(STILLS_ONLY)('steps from beat 1 to beat 8 at 5-second steps and stops there with $what', async ({ options }) => {
    const story = await concept(options);
    await story.pressPlay();

    const readings = await story.run(42_000);

    expect({ steps: steps(readings, 'Beat 1 of 8: Working'), button: story.button() }).toEqual({
      steps: [
        { spoken: 'Beat 2 of 8: Walk away', second: 5 },
        { spoken: 'Beat 3 of 8: Quicksave', second: 10 },
        { spoken: 'Beat 4 of 8: Hibernate', second: 15 },
        { spoken: 'Beat 5 of 8: Hours pass', second: 20 },
        { spoken: 'Beat 6 of 8: Continue', second: 25 },
        { spoken: 'Beat 7 of 8: Restore', second: 30 },
        { spoken: 'Beat 8 of 8: Fork', second: 35 },
      ],
      button: 'Play',
    });
  }, LONG);

  it.each(STILLS_ONLY)("shows beat 1's still at once when played at the end, and beat 2's 5 seconds later, with $what", async ({ options }) => {
    const story = await concept({ ...options, beat: 'fork' });
    await story.pressPlay();

    const readings = await story.run(6_000);

    expect(steps(readings, 'Beat 8 of 8: Fork')).toEqual([
      { spoken: 'Beat 1 of 8: Working', second: 0 },
      { spoken: 'Beat 2 of 8: Walk away', second: 5 },
    ]);
  });
});

describe('a mode switched on part way through a beat', () => {
  const switches: { what: string; turnOn: (story: Walkthrough) => Promise<void> }[] = [
    { what: 'reduced motion', turnOn: (story) => story.setReduced(true) },
    { what: 'Accessible mode', turnOn: (story) => story.page.press() },
  ];

  it.each(switches)("changes a paused picture to the beat's still with $what", async ({ turnOn }) => {
    const story = await concept({ withSwitch: true });
    await story.drag(3_600);
    const before = story.clock();

    await turnOn(story);

    expect({ before, after: story.clock(), button: story.button() }).toEqual({ before: '14:02', after: '13:58', button: 'Play' });
  });

  it.each(switches)("changes a playing picture to the beat's still at once with $what", async ({ turnOn }) => {
    const story = await concept({ withSwitch: true });
    await story.pressPlay();
    await story.run(3_700);
    const before = story.clock();

    await turnOn(story);

    expect({ before, after: story.clock(), button: story.button() }).toEqual({ before: '14:02', after: '13:58', button: 'Pause' });
  });

  it.each(switches)('goes on playing to the next still 5 seconds later with $what', async ({ turnOn }) => {
    const story = await concept({ withSwitch: true });
    await story.pressPlay();
    await story.run(3_700);
    await turnOn(story);

    const readings = await story.run(6_000);

    expect({ steps: steps(readings, 'Beat 1 of 8: Working'), button: story.button() }).toEqual({
      steps: [{ spoken: 'Beat 2 of 8: Walk away', second: 5 }],
      button: 'Pause',
    });
  });

  it('moves on from where the story stands when reduced motion is switched off during play', async () => {
    const story = await concept({ reduced: true });
    await story.pressPlay();
    await story.run(6_000);
    await story.setReduced(false);

    await story.run(1_000);

    const { at, button } = story.state();
    expect({ at, movedOn: at > WALK_AWAY_STILL && at <= WALK_AWAY_STILL + 1_100, button }).toMatchObject({ movedOn: true, button: 'Pause' });
  });
});
