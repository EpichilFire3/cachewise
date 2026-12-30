import { afterEach, describe, expect, it, vi } from 'vitest';
import { changesOf, openConcept, type Player, type PlayerOptions, stageTextAt, stepOf, STEPS } from './conceptRig';
import { restoreStorage } from './displayModeRig';

// Ticket #102, Behaviour 74: "With reduced motion, in Accessible mode, and after Back or Next is pressed, the
// player does not play: each step is a still, and Back and Next move one step." The step the player is on is read
// from the caption it shows, and its still from core: the stage drawn alone at that moment has the text the
// screen's stage has. Accessible may word a figure in its own way, so there the caption alone is read.

const open: Player[] = [];

async function concept(options: PlayerOptions = {}): Promise<Player> {
  const player = await openConcept({ ...options, withSwitch: true });
  open.push(player);
  return player;
}

afterEach(async () => {
  for (const player of open.splice(0)) await player.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Longer than the longest scene (20 seconds), so longer than any step. */
const PAST_A_STEP = 21_000;

const captionOf = (place: number): string => stepOf(place).caption;

/** The captions shown while the clock runs on past a step. */
async function captionsAfter(player: Player): Promise<string[]> {
  const readings = await player.run(PAST_A_STEP);
  return changesOf(readings.map((r) => r.caption));
}

/** The caption shown at first and after each of `presses` presses of Next. */
async function captionsOnNext(player: Player, presses: number): Promise<string[]> {
  const captions = [player.caption()];
  for (let press = 0; press < presses; press++) {
    await player.pressStep('Next');
    captions.push(player.caption());
  }
  return captions;
}

/** Plays a second at a time until the caption shows, for no longer than a step can last; returns the caption shown then. */
async function playUntil(player: Player, caption: string): Promise<string> {
  for (let ms = 0; ms < PAST_A_STEP && player.caption() !== caption; ms += 1_000) await player.run(1_000);
  return player.caption();
}

const MODES: { what: string; on: PlayerOptions; turnOn: (player: Player) => Promise<void> }[] = [
  { what: 'reduced motion', on: { reduced: true }, turnOn: (player) => player.setReduced(true) },
  { what: 'Accessible mode', on: { storage: { kind: 'working', mode: 'accessible' } }, turnOn: (player) => player.page.press() },
];

describe('a player opened with stills only', () => {
  it.each(MODES)('stays on the first step with $what', async ({ on }) => {
    const player = await concept(on);

    expect(await captionsAfter(player)).toEqual([captionOf(0)]);
  });

  it.each(MODES)('moves one step on each Next, through all nine scenes, with $what', async ({ on }) => {
    const player = await concept(on);

    expect(await captionsOnNext(player, STEPS.length - 1)).toEqual(STEPS.map((step) => step.caption));
  });

  it.each(MODES)('moves one step back on Back with $what', async ({ on }) => {
    const player = await concept(on);
    await player.pressStep('Next');
    await player.pressStep('Next');
    await player.pressStep('Back');

    expect(await captionsAfter(player)).toEqual([captionOf(1)]);
  });

  it("draws each step's still with reduced motion", async () => {
    const player = await concept({ reduced: true });
    const first = player.text();
    await player.pressStep('Next');

    const stills = [stepOf(0), stepOf(1)].map((step): unknown => expect.stringContaining(stageTextAt(step.still)));
    expect([first, player.text()]).toEqual(stills);
  });
});

describe('a playing player', () => {
  it('stands on the still of the next step after Next', async () => {
    const player = await concept();
    await player.run(1_000);
    await player.pressStep('Next');
    const captions = await captionsAfter(player);

    expect({ captions, text: player.text() }).toEqual({ captions: [captionOf(1)], text: expect.stringContaining(stageTextAt(stepOf(1).still)) as unknown });
  });

  it('stands on the still of the step before after Back', async () => {
    const second = stepOf(1);
    const player = await concept();
    const before = await playUntil(player, second.caption);
    await player.pressStep('Back');
    const captions = await captionsAfter(player);

    expect({ before, captions, text: player.text() }).toEqual({
      before: second.caption,
      captions: [captionOf(0)],
      text: expect.stringContaining(stageTextAt(stepOf(0).still)) as unknown,
    });
  });

  it.each(MODES)('stops on the step it is on when $what is switched on', async ({ turnOn }) => {
    const player = await concept();
    await player.run(1_000);
    await turnOn(player);

    expect(await captionsAfter(player)).toEqual([captionOf(0)]);
  });

  it("changes to the step's still when reduced motion is switched on", async () => {
    const player = await concept();
    await player.run(1_000);
    await player.setReduced(true);

    expect(player.text()).toContain(stageTextAt(stepOf(0).still));
  });
});
