import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SceneId } from '../core/concept';
import { type AppPlayer, changesOf, entryOf, firstStepOf, openApp, type SceneControls, sceneControlsIn, stageTextAt, stepOf } from './conceptRig';
import { settle } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement } from './fakePage';
import { removeTempDirs } from './jsonl';

// Ticket #102, Behaviour 71 (no element of the stage responds to the person), 72 (a pressed segment or title starts
// its scene and plays it, paused or not, unless playing is off), 73 (an arrow key steps) and 75 (the address changes
// when the person picks a scene and not as scenes advance on their own). Ticket #104, Behaviour 99: with playing off for
// reduced motion or Accessible mode no Play button is drawn, a line stands in its place, and a pressed segment or title
// shows its scene's first still. The whole App is mounted on a fake address.

const open: AppPlayer[] = [];

async function app(...given: Parameters<typeof openApp>): Promise<AppPlayer> {
  const player = await openApp(...given);
  open.push(player);
  return player;
}

afterEach(async () => {
  for (const player of open.splice(0)) await player.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/** Longer than the longest scene (20 seconds), so longer than any step. */
const PAST_A_STEP = 21_000;

const captionOf = (scene: SceneId, step = 0): string => stepOf(firstStepOf(scene) + step).caption;

async function captionsAfter(player: AppPlayer): Promise<string[]> {
  const readings = await player.run(PAST_A_STEP);
  return changesOf(readings.map((r) => r.caption));
}

describe('a picked scene', () => {
  const ways: { from: keyof SceneControls; was: string; before: (player: AppPlayer) => Promise<void> }[] = [
    { from: 'track', was: 'playing', before: () => Promise.resolve() },
    { from: 'track', was: 'paused', before: (player) => player.pressPlay() },
    { from: 'list', was: 'playing', before: () => Promise.resolve() },
    { from: 'list', was: 'paused', before: (player) => player.pressPlay() },
  ];

  it.each(ways)('plays from its first step and is written to the address: the fourth of the $from, $was', async ({ from, before }) => {
    const player = await app('#/concept/keep-warm');
    await player.run(1_000);
    await before(player);
    await player.pick(from, 3);
    const picked = { hash: player.hash(), caption: player.caption(), button: player.button() };

    expect({ ...picked, played: (await captionsAfter(player)).slice(0, 2) }).toEqual({
      hash: '#/concept/auto-flush',
      caption: captionOf('auto-flush'),
      button: 'Pause',
      played: [captionOf('auto-flush'), captionOf('auto-flush', 1)],
    });
  });

  it('starts again from its first step when it is the scene shown', async () => {
    const player = await app('#/concept/keep-warm');
    await player.pressStep('Next');
    const before = player.caption();
    await player.pick('track', 1);

    expect({ before, after: player.caption(), button: player.button() }).toEqual({ before: captionOf('keep-warm', 1), after: captionOf('keep-warm'), button: 'Pause' });
  });

  const scenes: { id: SceneId; place: number }[] = [
    { id: 'save', place: 0 },
    { id: 'keep-warm', place: 1 },
    { id: 'flush', place: 2 },
    { id: 'auto-flush', place: 3 },
    { id: 'auto', place: 4 },
    { id: 'clean-history', place: 5 },
  ];

  const MOTION_OFF = 'Motion is off: step with Back and Next.';

  /** What the player shows over the time of a whole scene with playing off, then the captions Next and Back lead to. */
  async function shownWithPlayingOff(player: AppPlayer): Promise<object> {
    const captions = await captionsAfter(player);
    const text = player.text();
    const button = player.button();
    await player.pressStep('Next');
    const next = player.caption();
    await player.pressStep('Back');
    return { captions, text, isLineShown: text.includes(MOTION_OFF), button, next, back: player.caption() };
  }

  const firstStill = (id: SceneId): object => ({
    captions: [captionOf(id)],
    text: expect.stringContaining(stageTextAt(stepOf(firstStepOf(id)).still)) as unknown,
    isLineShown: true,
    button: null,
    next: captionOf(id, 1),
    back: captionOf(id),
  });

  it.each(scenes)('stands on the first step of $id and does not play with reduced motion', async ({ id, place }) => {
    const player = await app('#/concept', { reduced: true });
    await player.pick('track', place);

    expect({ hash: player.hash(), ...(await shownWithPlayingOff(player)) }).toEqual({ hash: `#/concept/${id}`, ...firstStill(id) });
  });

  it('stands on its first step and does not play in Accessible mode', async () => {
    const player = await app('#/concept', { storage: { kind: 'working', mode: 'accessible' } });
    await player.pick('track', 3);

    expect(await shownWithPlayingOff(player)).toEqual(firstStill('auto-flush'));
  });
});

describe('the scene list', () => {
  /** Every attribute of each entry and of what it holds: the spec names no marker for the current one. */
  const entries = (player: AppPlayer): string[] =>
    sceneControlsIn(player.page).list.map((control) => JSON.stringify(elementsIn(entryOf(control)).map((e) => [e.nodeName, ...e.attributes])));

  it('moves its mark from the second title to the fifth when the fifth is pressed', async () => {
    const player = await app('#/concept/keep-warm', { reduced: true });
    const before = entries(player);
    await player.pick('list', 4);
    const after = entries(player);

    expect(before.map((entry, k) => entry !== after[k])).toEqual([false, true, false, false, true, false, false, false, false]);
  });
});

describe('the address while scenes play on', () => {
  const starts: { fragment: string; next: SceneId }[] = [
    { fragment: '#/concept', next: 'keep-warm' },
    { fragment: '#/concept/flush', next: 'auto-flush' },
  ];

  it.each(starts)('stays $fragment when the next scene begins', async ({ fragment, next }) => {
    const player = await app(fragment);

    const captions = await captionsAfter(player);

    expect({ reached: captions.includes(captionOf(next)), hash: player.hash() }).toEqual({ reached: true, hash: fragment });
  });
});

describe('the right arrow key', () => {
  it('stops a playing player on the next step', async () => {
    const player = await app('#/concept');
    await player.run(1_000);
    await player.key('player', 'ArrowRight');

    expect({ button: player.button(), captions: await captionsAfter(player) }).toEqual({ button: 'Play', captions: [captionOf('save', 1)] });
  });
});

describe('a mock button pressed by the person', () => {
  /** The innermost element whose whole text is the button's name, stepping on with Next until one is drawn. */
  async function mockButton(player: AppPlayer, name: string): Promise<FakeElement> {
    for (let step = 0; step < 5; step++) {
      const found = elementsIn(player.page.root).findLast((e) => e.textContent.trim() === name);
      if (found !== undefined) return found;
      await player.pressStep('Next');
    }
    throw new Error(`no step of the scene draws a button ${name}`);
  }

  const buttons: { name: string; scene: SceneId }[] = [
    { name: 'Save', scene: 'save' },
    { name: 'Not now', scene: 'save' },
    { name: 'Keep warm', scene: 'keep-warm' },
    { name: 'Flush 3 caches', scene: 'flush' },
    { name: 'Auto', scene: 'auto' },
    // Ticket #109, Failure 4.
    { name: 'Add it', scene: 'break-preview' },
    { name: 'Not now', scene: 'break-preview' },
  ];

  it.each(buttons)('changes nothing: $name', async ({ name, scene }) => {
    const player = await app(`#/concept/${scene}`, { reduced: true });
    const button = await mockButton(player, name);
    const state = (): object => ({ markup: player.page.markup(), hash: player.hash() });
    const before = state();
    clickOn(button);
    await settle();

    expect(state()).toEqual(before);
  });
});
