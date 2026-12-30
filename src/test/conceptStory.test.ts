import { describe, expect, it } from 'vitest';
import { momentAt, SCENE_IDS, SCENES, type Stage, stageAt, stepIndexAt, STILLS, TOTAL_MS } from '../core/concept';

// Ticket #102, the scenes as core gives them: Behaviour 71 (a drawn pointer moves to mock buttons and presses them),
// 73 (a scene lasts 12 to 20 seconds in 3 to 5 steps, then the next begins) and 74 (each step has a still). Ticket #109:
// Behaviour 1 (nine scenes in order) and 8 (the popup of Break preview). A step runs from its first moment up to, and
// not including, the next one's. Times are milliseconds.

const NAMED = SCENES.map((scene) => ({ id: scene.id, scene }));

const TITLES = ['Save on idle', 'Keep warm until', 'Free your caches', 'Flush on summary', 'Auto mode', 'Ping-free history', 'Thinner', 'Break preview', 'Cache budget'];

describe('the scenes', () => {
  it('are nine in order, each with an id of its own', () => {
    expect({ titles: SCENES.map(({ title }) => title), ids: new Set(SCENE_IDS).size, same: SCENES.map(({ id }) => id) }).toEqual({ titles: TITLES, ids: 9, same: [...SCENE_IDS] });
  });

  it.each(NAMED)('last 12 to 20 seconds in 3 to 5 steps: $id', ({ scene: { length, steps } }) => {
    expect({ length, steps: steps.length, inTime: length >= 12_000 && length <= 20_000, inSteps: steps.length >= 3 && steps.length <= 5 }).toMatchObject({
      inTime: true,
      inSteps: true,
    });
  });

  it('follow one another with no gap, to the end of the run', () => {
    const ends = SCENES.map(({ start, length }) => start + length);

    expect({ starts: SCENES.map(({ start }) => start), end: ends.at(-1) }).toEqual({ starts: [0, ...ends.slice(0, -1)], end: TOTAL_MS });
  });

  it.each(NAMED)('are filled by their steps from first moment to last: $id', ({ scene: { length, steps } }) => {
    expect({ starts: steps.map(({ start }) => start), end: steps.at(-1)?.end }).toEqual({ starts: [0, ...steps.slice(0, -1).map(({ end }) => end)], end: length });
  });

  it.each(NAMED)('change step at the first moment of the next one: $id', ({ id, scene: { steps } }) => {
    const seen = steps.map(({ start, end }) => [stepIndexAt(id, start), stepIndexAt(id, end - 1)]);

    expect(seen).toEqual(steps.map((_, k) => [k, k]));
  });

  it.each(NAMED)('have captions of at most 16 words: $id', ({ scene: { steps } }) => {
    const counts = steps.map(({ caption }) => caption.trim().split(/\s+/).filter((word) => word !== '').length);

    expect({ counts, inBounds: counts.every((count) => count >= 1 && count <= 16) }).toMatchObject({ inBounds: true });
  });
});

describe('the stills', () => {
  it('are one for each step, inside that step', () => {
    const places = STILLS.map((still) => {
      const { scene, elapsed } = momentAt(still);
      return `${scene.id} ${stepIndexAt(scene.id, elapsed)}`;
    });

    expect(places).toEqual(SCENES.flatMap(({ id, steps }) => steps.map((_, k) => `${id} ${k}`)));
  });
});

/** The stage of every scene at every twentieth of a second. */
function film(): Stage[] {
  return SCENES.flatMap(({ id, length }) => Array.from({ length: length / 50 }, (_, k) => stageAt(id, k * 50)));
}

describe('the popup of Break preview', () => {
  it('holds the extra cost, the next message with and without the tool, and its two buttons', () => {
    const steps = SCENES.find(({ id }) => id === 'break-preview')?.steps ?? [];
    const popups = steps.map(({ start }) => stageAt('break-preview', start).popup).map((popup) => popup && { lines: popup.lines, buttons: popup.buttons.map(({ label }) => label) });

    expect(popups).toContainEqual({
      lines: ['Adding this tool breaks the cache: ~$0.77 extra', 'Next message: ~$0.80 with it, ~$0.03 without.'],
      buttons: ['Add it', 'Not now'],
    });
  });
});

describe('the drawn pointer', () => {
  it('presses each of the five mock buttons', () => {
    const pressed = film().flatMap(({ pointer }) => (pointer?.isPressed === true ? [pointer.target] : []));

    expect([...new Set(pressed)].toSorted()).toEqual(['auto', 'flush', 'keep-warm', 'not-now', 'save']);
  });

  it('presses a button only once it has reached it, after a way there', () => {
    const pointers = film().flatMap(({ pointer }) => (pointer === null ? [] : [pointer]));

    expect({
      onTheWay: pointers.some(({ reach }) => reach > 0 && reach < 1),
      early: pointers.filter(({ reach, isPressed }) => isPressed && reach < 1),
    }).toEqual({ onTheWay: true, early: [] });
  });
});

describe('the stage at a moment', () => {
  it('is the same whether the moments before it or after it were drawn first', () => {
    const moments = SCENES.flatMap(({ id, length }) => Array.from({ length: Math.floor(length / 250) }, (_, k) => ({ id, elapsed: k * 250 })));

    const forwards = moments.map(({ id, elapsed }) => stageAt(id, elapsed));
    const backwards = moments
      .toReversed()
      .map(({ id, elapsed }) => stageAt(id, elapsed))
      .toReversed();

    expect(backwards).toEqual(forwards);
  });
});
