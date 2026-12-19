import { describe, expect, it } from 'vitest';
import { beatIndexAt, BEATS, type CardState, pictureAt, STILLS, STORY_MS } from '../core/concept';

// Spec e7-concept-walkthrough Behaviour 7 (eight beats in order, 40 seconds in all; a beat runs from its
// first moment up to, and not including, the next one's; the stills; every change complete half a second
// before the beat ends), 8 (the session card and the clock), 9 (the warmth meter) and 19 (the same moment
// gives the same picture by any route). Times are milliseconds into the story.

describe('the beats', () => {
  it('are the eight of the story, in order, with their names and captions', () => {
    expect(BEATS.map(({ id, name, caption }) => ({ id, name, caption }))).toEqual([
      { id: 'working', name: 'Working', caption: 'You and the agent are working. The model holds the session in memory, so each turn is quick.' },
      { id: 'walk-away', name: 'Walk away', caption: 'The agent stops and you walk away. A fuse lights: quicksave, then hibernate in 5:00.' },
      { id: 'quicksave', name: 'Quicksave', caption: 'You did not come back, so a quicksave writes the session to disk.' },
      { id: 'hibernate', name: 'Hibernate', caption: 'Hibernate: the memory is freed, and the session now lives only on disk.' },
      { id: 'hours-pass', name: 'Hours pass', caption: 'Hours pass. Nothing runs, and nothing is lost.' },
      { id: 'continue', name: 'Continue', caption: 'You come back to a Continue screen. Each save says what it costs to wake.' },
      { id: 'restore', name: 'Restore', caption: 'Restore: the save loads in seconds, and the session is warm again.' },
      { id: 'fork', name: 'Fork', caption: 'Fork: a second session starts from the same save, to try another approach.' },
    ]);
  });

  it('last 40 seconds in all', () => {
    expect(STORY_MS).toBe(40_000);
  });

  // The seconds 4, 6, 4, 5, 4, 8, 4 and 5 put the first moments at 0, 4, 10, 14, 19, 23, 31 and 35 seconds.
  const moments: { ms: number; beat: number }[] = [
    { ms: 0, beat: 1 },
    { ms: 3_999, beat: 1 },
    { ms: 4_000, beat: 2 },
    { ms: 9_999, beat: 2 },
    { ms: 10_000, beat: 3 },
    { ms: 13_999, beat: 3 },
    { ms: 14_000, beat: 4 },
    { ms: 18_999, beat: 4 },
    { ms: 19_000, beat: 5 },
    { ms: 22_999, beat: 5 },
    { ms: 23_000, beat: 6 },
    { ms: 30_999, beat: 6 },
    { ms: 31_000, beat: 7 },
    { ms: 34_999, beat: 7 },
    { ms: 35_000, beat: 8 },
    { ms: 40_000, beat: 8 },
  ];

  it.each(moments)('put the moment $ms in beat $beat alone', ({ ms, beat }) => {
    expect({ index: beatIndexAt(ms), picture: pictureAt(ms).beat }).toEqual({ index: beat - 1, picture: beat - 1 });
  });
});

describe('the stills', () => {
  it('stand at the first moment, at the ends of the beats, and at the end of the story', () => {
    expect(STILLS.map((still, k) => (k === 1 ? 'fuse at 2:30' : still))).toEqual([0, 'fuse at 2:30', 13_900, 18_900, 22_900, 30_900, 34_900, 40_000]);
  });

  it('show the fuse at 2:30 for Walk away', () => {
    expect(pictureAt(STILLS[1] ?? Number.NaN).fuse?.secondsLeft).toBeCloseTo(150, 0);
  });

  it('lie each inside its own beat', () => {
    expect(STILLS.map(beatIndexAt)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  const ends: { name: string; end: number }[] = [
    { name: 'Working', end: 4_000 },
    { name: 'Walk away', end: 10_000 },
    { name: 'Quicksave', end: 14_000 },
    { name: 'Hibernate', end: 19_000 },
    { name: 'Hours pass', end: 23_000 },
    { name: 'Continue', end: 31_000 },
    { name: 'Restore', end: 35_000 },
    { name: 'Fork', end: 40_000 },
  ];

  it.each(ends)('are finished pictures: $name changes nothing in its last half second', ({ end }) => {
    expect(pictureAt(end - 500)).toEqual(pictureAt(end - 1));
  });
});

describe('the picture at a moment', () => {
  const cards: { what: string; ms: number; state: CardState; turns: number; warmth: number; place: string; clock: string }[] = [
    { what: 'the first moment', ms: 0, state: 'agent working', turns: 3, warmth: 1, place: 'in memory', clock: '13:58' },
    { what: 'the end of Working', ms: 3_900, state: 'agent working', turns: 6, warmth: 1, place: 'in memory', clock: '14:02' },
    { what: 'the first moment of Walk away', ms: 4_000, state: 'waiting for you', turns: 6, warmth: 1, place: 'in memory', clock: '14:02' },
    { what: 'the end of Walk away', ms: 9_900, state: 'waiting for you', turns: 6, warmth: 1, place: 'in memory', clock: '14:07' },
    { what: 'the still of Quicksave', ms: 13_900, state: 'waiting for you', turns: 6, warmth: 1, place: 'in memory', clock: '14:07' },
    { what: 'the still of Hibernate', ms: 18_900, state: 'hibernated', turns: 6, warmth: 0, place: 'on disk only', clock: '14:08' },
    { what: 'the still of Hours pass', ms: 22_900, state: 'hibernated', turns: 6, warmth: 0, place: 'on disk only', clock: '17:40' },
    { what: 'the still of Restore', ms: 34_900, state: 'waiting for you', turns: 6, warmth: 1, place: 'in memory', clock: '17:40' },
  ];

  it.each(cards)('holds the session card and the clock of $what', ({ ms, clock, state, turns, warmth, place }) => {
    const picture = pictureAt(ms);

    expect({ clock: picture.clock, session: picture.session }).toMatchObject({
      clock,
      session: { name: 'refactor-auth', model: 'local-8B-q4', state, turns, warmth, place },
    });
  });

  it('adds a restored turn by the still of Restore and has none before it', () => {
    expect([22_900, 34_900].map((ms) => pictureAt(ms).session?.hasRestoredTurn)).toEqual([false, true]);
  });

  it('has a session card and a machine strip in every beat but Continue', () => {
    const present = STILLS.map(pictureAt).map((picture) => ({ card: picture.session !== null, memory: picture.memory !== null, disk: picture.disk !== null }));
    const both = { card: true, memory: true, disk: true };

    expect(present).toEqual([both, both, both, both, both, { card: false, memory: false, disk: false }, both, both]);
  });

  it('reads 17:40 through Continue', () => {
    expect([23_000, 30_900].map((ms) => pictureAt(ms).clock)).toEqual(['17:40', '17:40']);
  });

  // Behaviour 19: reached by playing forwards, or by stepping backwards from the end.
  it('is the same whether the moments before it or after it were drawn first', () => {
    const moments = Array.from({ length: 161 }, (_, k) => k * 250);

    const forwards = moments.map(pictureAt);
    const backwards = moments.toReversed().map(pictureAt).toReversed();

    expect(backwards).toEqual(forwards);
  });
});
