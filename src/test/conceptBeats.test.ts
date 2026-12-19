import { describe, expect, it } from 'vitest';
import { type CardState, type Picture, pictureAt, type SaveCard, STILLS } from '../core/concept';

// Spec e7-concept-walkthrough Behaviour 9 to 13: what each beat draws, read from the picture core gives for a
// moment. The beats start at 0, 4, 10, 14, 19, 23, 31 and 35 seconds (Behaviour 7) and every change is
// complete half a second before its beat ends. conceptStory.test.ts holds the session card and the clock at
// the stills; conceptBeatsDrawn.test.ts holds what the screen draws. Times are milliseconds into the story.

const WALK_AWAY_STILL = STILLS[1] ?? Number.NaN;

/** A part of the picture the beat must have. */
function there<T>(part: T | null | undefined): T {
  if (part === null || part === undefined) throw new Error('the picture lacks this part at this moment');
  return part;
}

/** The picture every tenth of a second, from a moment up to and including another. */
function film(from: number, to: number): Picture[] {
  return Array.from({ length: (to - from) / 100 + 1 }, (_, k) => pictureAt(from + k * 100));
}

const falling = (values: number[]): number[] => values.toSorted((a, b) => b - a);
const rising = (values: number[]): number[] => values.toSorted((a, b) => a - b);

const holding = (words: string): unknown => expect.stringContaining(words);
const about = (value: number): unknown => expect.closeTo(value, 5);

describe('the machine strip', () => {
  const strips: { beat: string; ms: number; memory: string; disk: string }[] = [
    { beat: 'Working', ms: 0, memory: '1 session', disk: '2 older saves' },
    { beat: 'Walk away', ms: WALK_AWAY_STILL, memory: '1 session', disk: '2 older saves' },
    { beat: 'Quicksave', ms: 13_900, memory: '1 session', disk: '2 older saves' },
    { beat: 'Restore', ms: 34_900, memory: '1 session', disk: '3 saves' },
    { beat: 'Fork', ms: 40_000, memory: '2 sessions', disk: '3 saves' },
  ];

  it.each(strips)('holds $memory and $disk at the still of $beat', ({ ms, memory, disk }) => {
    const picture = pictureAt(ms);

    expect({ memory: picture.memory?.text, disk: picture.disk?.text }).toEqual({ memory: holding(memory), disk: holding(disk) });
  });

  it('holds no session and 3 saves through Hours pass', () => {
    const strip = [19_000, 22_900].map(pictureAt).map(({ memory, disk }) => ({ memory: memory?.fill, disk: disk?.text }));

    const asleep = { memory: 0, disk: holding('3 saves') };
    expect(strip).toEqual([asleep, asleep]);
  });
});

describe('the bars', () => {
  it('make memory twice as long for 2 sessions as for 1', () => {
    const one = there(pictureAt(0).memory).fill;
    const two = there(pictureAt(40_000).memory).fill;

    expect({ drawn: one > 0, ratio: two / one }).toEqual({ drawn: true, ratio: about(2) });
  });

  // The older saves are 32,000 and 64,000 tokens, and the quicksave adds 48,000.
  it('make disk half as long again for 144,000 tokens as for 96,000', () => {
    const older = there(pictureAt(0).disk).fill;
    const all = there(pictureAt(18_900).disk).fill;

    expect({ drawn: older > 0, ratio: all / older }).toEqual({ drawn: true, ratio: about(1.5) });
  });

  it('are never completely full', () => {
    const fills = film(0, 40_000).flatMap(({ memory, disk }) => [memory?.fill ?? 0, disk?.fill ?? 0]);

    expect(Math.max(...fills)).toBeLessThan(1);
  });
});

describe('the clock', () => {
  const starts: { beat: string; ms: number; clock: string }[] = [
    { beat: 'Quicksave', ms: 10_000, clock: '14:07' },
    { beat: 'Hibernate', ms: 14_000, clock: '14:07' },
    { beat: 'Hours pass', ms: 19_000, clock: '14:08' },
    { beat: 'Restore', ms: 31_000, clock: '17:40' },
    { beat: 'Fork', ms: 35_000, clock: '17:40' },
  ];

  it.each(starts)('reads $clock at the first moment of $beat', ({ ms, clock }) => {
    expect(pictureAt(ms).clock).toBe(clock);
  });

  it('still reads 17:40 at the end of Fork', () => {
    expect(pictureAt(40_000).clock).toBe('17:40');
  });

  // The spec gives the beat's range and not the reading at its still. Times of one length sort as text.
  it('stands between 14:02 and 14:07 at the still of Walk away', () => {
    const { clock } = pictureAt(WALK_AWAY_STILL);

    expect(['14:02', clock, '14:07'].toSorted()).toEqual(['14:02', clock, '14:07']);
  });
});

describe('the session card', () => {
  const starts: { beat: string; ms: number; state: CardState }[] = [
    { beat: 'Quicksave', ms: 10_000, state: 'waiting for you' },
    { beat: 'Hours pass', ms: 19_000, state: 'hibernated' },
    { beat: 'Restore', ms: 31_000, state: 'restoring' },
    { beat: 'Fork', ms: 35_000, state: 'waiting for you' },
  ];

  it.each(starts)('is "$state" at the first moment of $beat', ({ ms, state }) => {
    expect(pictureAt(ms).session?.state).toBe(state);
  });
});

describe('the fuse', () => {
  const readings: { what: string; ms: number; text: string }[] = [
    { what: 'the first moment of Walk away', ms: 4_000, text: 'quicksave, then hibernate in 5:00' },
    { what: 'its still', ms: WALK_AWAY_STILL, text: 'quicksave, then hibernate in 2:30' },
    { what: 'its end', ms: 9_900, text: 'quicksave, then hibernate in 0:00' },
  ];

  it.each(readings)('reads $text at $what', ({ ms, text }) => {
    expect(pictureAt(ms).fuse?.text).toBe(text);
  });

  it('gets shorter and counts down all through the beat', () => {
    const fuses = film(4_000, 9_500).map((picture) => there(picture.fuse));
    const shares = fuses.map((fuse) => fuse.share);
    const seconds = fuses.map((fuse) => fuse.secondsLeft);

    expect({ shares, seconds, gradual: new Set(shares).size > 10 }).toEqual({ shares: falling(shares), seconds: falling(seconds), gradual: true });
  });

  it('is there in Walk away alone', () => {
    expect(STILLS.map((still) => pictureAt(still).fuse !== null)).toEqual([false, true, false, false, false, false, false, false]);
  });
});

describe('the save icon', () => {
  const states: { what: string; ms: number; state: 'saving' | 'saved' }[] = [
    { what: 'the first moment of Quicksave', ms: 10_000, state: 'saving' },
    { what: 'its still', ms: 13_900, state: 'saved' },
  ];

  it.each(states)('reads "$state" at $what', ({ ms, state }) => {
    expect(pictureAt(ms).save).toMatchObject({ state, text: state });
  });

  it('turns while it is saving', () => {
    const turns = film(10_000, 13_900)
      .map((picture) => there(picture.save))
      .filter((save) => save.state === 'saving')
      .map((save) => save.degrees);

    expect(new Set(turns).size).toBeGreaterThan(2);
  });
});

describe('Hibernate', () => {
  it('empties the memory bar and the meter', () => {
    const pictures = film(14_000, 18_900);
    const memory = pictures.map((picture) => there(picture.memory).fill);
    const warmth = pictures.map((picture) => there(picture.session).warmth);

    expect({ memory, warmth, gradual: new Set(memory).size > 2, from: [memory[0], warmth[0]], to: [memory.at(-1), warmth.at(-1)] }).toEqual({
      memory: falling(memory),
      warmth: falling(warmth),
      gradual: true,
      from: [pictureAt(0).memory?.fill, 1],
      to: [0, 0],
    });
  });

  it('grows the disk bar from 2 older saves to 3 saves', () => {
    const disks = film(14_000, 18_900).map((picture) => there(picture.disk));
    const fills = disks.map((disk) => disk.fill);

    expect({ fills, gradual: new Set(fills).size > 2, from: disks[0]?.text, to: disks.at(-1)?.text }).toEqual({
      fills: rising(fills),
      gradual: true,
      from: holding('2 older saves'),
      to: holding('3 saves'),
    });
  });
});

describe('Restore', () => {
  it('fills the meter and the memory bar while the state is "restoring"', () => {
    const pictures = film(31_000, 34_900);
    const memory = pictures.map((picture) => there(picture.memory).fill);
    const filling = pictures.map((picture) => there(picture.session)).filter((session) => session.warmth > 0 && session.warmth < 1);

    expect({ memory, gradual: new Set(memory).size > 2, states: [...new Set(filling.map((session) => session.state))], full: memory.at(-1) }).toEqual({
      memory: rising(memory),
      gradual: true,
      states: ['restoring'],
      full: pictureAt(0).memory?.fill,
    });
  });
});

describe('the saves of Continue', () => {
  // Re-read at 260 tokens a second: 48,000 is 184.6 s, 32,000 is 123.1 s, 64,000 is 246.2 s. Restore at
  // 48,000 tokens in 4 s: 4 s, 2.67 s and 5.33 s. Each is rounded to the second.
  it('stand in order with their kinds, names, times and wake costs', () => {
    const saves = there(pictureAt(30_900).saves);

    expect(saves.map(({ kind, name, left, what, wake }) => ({ kind, name, left, what, wake }))).toEqual([
      {
        kind: 'Quicksave',
        name: 'refactor-auth',
        left: '14:07',
        what: 'Overwrites the last quicksave.',
        wake: 'Wake in 4 s, or 3 min 5 s to read it all again',
      },
      {
        kind: 'Named save',
        name: 'before the refactor',
        left: '11:30',
        what: 'A moment you labelled to come back to.',
        wake: 'Wake in 3 s, or 2 min 3 s to read it all again',
      },
      {
        kind: 'Checkpoint before risk',
        name: 'before compacting',
        left: '13:20',
        what: 'Made just before something hard to undo.',
        wake: 'Wake in 5 s, or 4 min 6 s to read it all again',
      },
    ]);
  });

  it('give the quicksave the model of the session it saved', () => {
    expect(there(pictureAt(30_900).saves)[0]?.model).toBe('local-8B-q4');
  });
});

describe('Fork', () => {
  it('joins "Quicksave 14:07" to a second session from the same save', () => {
    const picture = pictureAt(40_000);

    expect(picture).toMatchObject({
      session: { name: 'refactor-auth', state: 'waiting for you', place: 'in memory' },
      fork: {
        block: 'Quicksave 14:07',
        second: { name: 'refactor-auth, second approach', state: 'waiting for you', place: 'in memory', note: 'from the same save' },
      },
    });
  });

  it('draws the line out from the save', () => {
    const progress = film(35_000, 39_500).map((picture) => there(picture.fork).progress);

    expect({ progress, gradual: new Set(progress).size > 2 }).toEqual({ progress: rising(progress), gradual: true });
  });
});

describe('the workings', () => {
  const ENDING = /illustrative, not measured on your machine\.?$/i;
  const save = (index: number): SaveCard => there(there(pictureAt(30_900).saves)[index]);

  // The markers are the inputs Behaviour 13 names. A restore's rate is 48,000 tokens in 4 seconds for every save.
  const workings: { what: string; working: () => string; inputs: RegExp[] }[] = [
    { what: "the fuse's time", working: () => there(pictureAt(WALK_AWAY_STILL).fuse).working, inputs: [/idea document/i, /\b5 min/i] },
    { what: "the quicksave's size", working: () => save(0).sizeWorking, inputs: [/made up/i] },
    { what: "the named save's size", working: () => save(1).sizeWorking, inputs: [/made up/i] },
    { what: "the checkpoint's size", working: () => save(2).sizeWorking, inputs: [/made up/i] },
    { what: "the quicksave's restore time", working: () => save(0).restoreWorking, inputs: [/48,000/, /\b4 s/i] },
    { what: "the named save's restore time", working: () => save(1).restoreWorking, inputs: [/32,000/, /48,000/, /\b4 s/i] },
    { what: "the checkpoint's restore time", working: () => save(2).restoreWorking, inputs: [/64,000/, /48,000/, /\b4 s/i] },
    { what: "the quicksave's re-read time", working: () => save(0).rereadWorking, inputs: [/48,000/, /260 tokens a second/i, /paper/i, /laptop/i] },
    { what: "the named save's re-read time", working: () => save(1).rereadWorking, inputs: [/32,000/, /260 tokens a second/i, /paper/i, /laptop/i] },
    { what: "the checkpoint's re-read time", working: () => save(2).rereadWorking, inputs: [/64,000/, /260 tokens a second/i, /paper/i, /laptop/i] },
  ];

  it.each(workings)('give the inputs of $what and end "illustrative, not measured on your machine"', ({ working, inputs }) => {
    const text = working().trim();

    expect({ text, missing: [...inputs, ENDING].filter((marker) => !marker.test(text)).map(String) }).toEqual({ text, missing: [] });
  });
});
