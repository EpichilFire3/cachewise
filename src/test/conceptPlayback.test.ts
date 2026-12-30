import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCENES, TOTAL_MS } from '../core/concept';
import { changesOf, firstStepOf, openConcept, openShell, type Player, type PlayerOptions, type ShellPlayer, stepOf, STEPS } from './conceptRig';
import { restoreStorage } from './displayModeRig';
import { removeTempDirs } from './jsonl';

// Ticket #102, Behaviour 73: "The player plays on open, from the scene its address names, else from the first. A
// scene lasts 12 to 20 seconds in 3 to 5 steps, then the next begins. While the player has focus, Space toggles play
// and the left and right arrow keys step." Ticket #109, Behaviour 1: "After the ninth scene the player stops and Play
// reads Replay." The screen is mounted on the fake page of conceptRig.ts, and the step it is on is read from the
// caption it shows.

const open: Player[] = [];

async function concept(options: PlayerOptions = {}): Promise<Player> {
  const player = await openConcept(options);
  open.push(player);
  return player;
}

async function shellAt(route: Parameters<typeof openShell>[0]): Promise<ShellPlayer> {
  const player = await openShell(route);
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

/** A whole run is about 2,940 drawn frames. */
const LONG = 90_000;

/** Longer than the longest scene, so longer than any step: a player that plays changes its caption in this time. */
const PAST_A_STEP = 21_000;

const captionOf = (place: number): string => stepOf(place).caption;

/** The caption shown at first and after each key pressed with the focus in the player. */
async function captionsOnKeys(player: Player, keys: string[]): Promise<string[]> {
  const captions = [player.caption()];
  for (const key of keys) {
    await player.key('player', key);
    captions.push(player.caption());
  }
  return captions;
}

/** The scene of the run's last step. */
const NINTH =stepOf(STEPS.length - 1).scene;

describe('playing on open', () => {
  it('shows every step of the nine scenes in order, then stops and reads Replay', async () => {
    const player = await concept();

    const readings = await player.run(TOTAL_MS + 2_000);

    expect({ captions: changesOf(readings.map((r) => r.caption)), button: player.button() }).toEqual({
      captions: changesOf(STEPS.map((step) => step.caption)),
      button: 'Replay',
    });
  }, LONG);

  it('begins the second scene 12 to 20 seconds in', async () => {
    const player = await concept();
    const second = captionOf(SCENES[0]?.steps.length ?? Number.NaN);

    const readings = await player.run(PAST_A_STEP);

    const seconds = Math.round((readings.find((r) => r.caption === second)?.ms ?? Number.NaN) / 1_000);
    expect({ seconds, inTime: seconds >= 12 && seconds <= 20 }).toMatchObject({ inTime: true });
  });

  const scenes = SCENES.map(({ id }) => ({ id }));

  it.each(scenes)('starts from the scene its address names: $id', async ({ id }) => {
    const player = await concept({ scene: id });
    const first = firstStepOf(id);
    const opened = player.caption();

    const readings = await player.run(PAST_A_STEP);

    expect({ opened, next: changesOf([opened, ...readings.map((r) => r.caption)])[1] }).toEqual({ opened: captionOf(first), next: captionOf(first + 1) });
  });

  it('stays stopped after the ninth scene', async () => {
    const player = await concept({ scene: NINTH });
    await player.run(PAST_A_STEP);

    const after = await player.run(PAST_A_STEP);

    expect({ captions: changesOf(after.map((r) => r.caption)), button: player.button() }).toEqual({ captions: [captionOf(STEPS.length - 1)], button: 'Replay' });
  });

  it('plays from the first scene again when Replay is pressed', async () => {
    const player = await concept({ scene: NINTH });
    await player.run(PAST_A_STEP);
    await player.pressPlay();

    const readings = await player.run(PAST_A_STEP);

    expect(changesOf(readings.map((r) => r.caption)).slice(0, 2)).toEqual([captionOf(0), captionOf(1)]);
  });

  it('plays from the scene of an address opened during play', async () => {
    const player = await shellAt({ name: 'concept' });
    await player.run(1_000);
    await player.go({ name: 'concept', scene: 'flush' });

    const readings = await player.run(PAST_A_STEP);

    const first = firstStepOf('flush');
    expect(changesOf(readings.map((r) => r.caption)).slice(0, 2)).toEqual([captionOf(first), captionOf(first + 1)]);
  });

  it('plays from the first scene when the screen is left and opened again', async () => {
    const player = await shellAt({ name: 'concept', scene: 'flush' });
    await player.run(1_000);
    await player.go({ name: 'sessions' });
    await player.go({ name: 'concept' });

    const readings = await player.run(PAST_A_STEP);

    expect(changesOf(readings.map((r) => r.caption)).slice(0, 2)).toEqual([captionOf(0), captionOf(1)]);
  });

  it('asks the server for nothing', async () => {
    const player = await concept();

    const readings = await player.run(PAST_A_STEP);

    expect({ asked: player.asked(), played: changesOf(readings.map((r) => r.caption)).length > 1 }).toEqual({ asked: [], played: true });
  });
});

describe('toggling play', () => {
  const ways: { what: string; toggle: (player: Player) => Promise<void> }[] = [
    { what: 'Space with the focus in the player', toggle: (player) => player.key('player', ' ') },
    { what: 'a click on the button', toggle: (player) => player.pressPlay() },
  ];

  it.each(ways)('holds the step, then plays on from it, by $what', async ({ toggle }) => {
    const player = await concept();
    await player.run(1_000);

    await toggle(player);
    const held = await player.run(PAST_A_STEP);
    await toggle(player);
    const moving = await player.run(PAST_A_STEP);

    expect({ held: changesOf(held.map((r) => r.caption)), moving: changesOf(moving.map((r) => r.caption)).slice(0, 2) }).toEqual({
      held: [captionOf(0)],
      moving: [captionOf(0), captionOf(1)],
    });
  });
});

describe('the arrow keys', () => {
  it('step forwards on right and backwards on left with the focus in the player', async () => {
    const player = await concept();

    const captions = await captionsOnKeys(player, ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft']);

    expect(captions).toEqual([captionOf(0), captionOf(1), captionOf(2), captionOf(1), captionOf(0)]);
  });

  it('do nothing with the focus outside the player', async () => {
    const player = await concept({ withSwitch: true });

    await player.key('switch', 'ArrowRight');

    expect(player.caption()).toBe(captionOf(0));
  });
});
