import { afterEach, describe, expect, it, vi } from 'vitest';
import { openConcept, type Player, stepOf, STEPS } from './conceptRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';

// Next is disabled on the last step of the last scene, with playing on or off (spec ui-declutter-and-cache-actions
// Behaviour 100). That scene is the ninth, Cache budget: "After the ninth scene the player stops and Play reads Replay"
// (ticket #109, Behaviour 1). What a press of Replay does is in conceptPlayback.test.ts.

const open: Player[] = [];

afterEach(async () => {
  for (const player of open.splice(0)) await player.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The Concept screen on the ninth scene. */
async function ninth(reduced: boolean): Promise<Player> {
  const player = await openConcept({ scene: 'cache-budget', reduced });
  open.push(player);
  return player;
}

/** Longer than the longest scene, 20 seconds. */
const PAST_THE_SCENE = 21_000;

/** The presses of Next from the first step of the ninth scene to its last. */
const PRESSES = STEPS.filter(({ scene }) => scene === 'cache-budget').length - 1;

async function pressNext(player: Player, times: number): Promise<void> {
  for (let press = 0; press < times; press++) await player.pressStep('Next');
}

function isNextDisabled(player: Player): boolean {
  const next = elementsIn(player.page.root).find((e) => e.nodeName === 'BUTTON' && [e.textContent, e.getAttribute('aria-label') ?? ''].some((name) => /^next\b/i.test(name.trim())));
  if (next === undefined) throw new Error('the player has no Next');
  return next.hasAttribute('disabled') || String(next.getAttribute('aria-disabled')) === 'true';
}

describe('Next in the ninth scene', () => {
  const ways: { how: string; reduced: boolean; reach: (player: Player) => Promise<unknown>; button: string | null }[] = [
    { how: 'on the last step with playing off', reduced: true, reach: (player) => pressNext(player, PRESSES), button: null },
    { how: 'on the last step reached with Next while playing is on', reduced: false, reach: (player) => pressNext(player, PRESSES), button: expect.stringMatching(/^(?:Play|Replay)$/) as string },
    { how: 'once the scene has played to its end, where Play reads Replay', reduced: false, reach: (player) => player.run(PAST_THE_SCENE), button: 'Replay' },
  ];

  it.each(ways)('disables Next $how', async ({ reduced, reach, button }) => {
    const player = await ninth(reduced);

    await reach(player);

    expect({ caption: player.caption(), disabled: isNextDisabled(player), button: player.button() }).toEqual({ caption: stepOf(STEPS.length - 1).caption, disabled: true, button });
  });

  it.each([{ playing: 'off', reduced: true }, { playing: 'on', reduced: false }])('leaves Next enabled on the step before the last, with playing $playing', async ({ reduced }) => {
    const player = await ninth(reduced);

    await pressNext(player, PRESSES - 1);

    expect({ caption: player.caption(), disabled: isNextDisabled(player) }).toEqual({ caption: stepOf(STEPS.length - 2).caption, disabled: false });
  });
});
