import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SceneId } from '../core/concept';
import { firstStepOf, openApp, openConcept, type Player, type PlayerOptions, stageTextAt, stepOf } from './conceptRig';
import { restoreStorage } from './displayModeRig';
import { removeTempDirs } from './jsonl';

// Spec ui-declutter-and-cache-actions Behaviour 99: with playing off for reduced motion or Accessible mode, a line stands
// where the Play button was, and a title in the scene list shows that scene's first still, "which is how a person starts
// again". The segments are in conceptScenePicks.test.ts.

const open: Player[] = [];

afterEach(async () => {
  for (const player of open.splice(0)) await player.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const LINE = 'Motion is off: step with Back and Next.';

const MODES: { what: string; on: Pick<PlayerOptions, 'storage' | 'reduced'> }[] = [
  { what: 'reduced motion', on: { reduced: true } },
  { what: 'Accessible mode', on: { storage: { kind: 'working', mode: 'accessible' } } },
];

async function concept(options: PlayerOptions): Promise<Player> {
  const player = await openConcept(options);
  open.push(player);
  return player;
}

describe('the place of the Play button', () => {
  it.each(MODES)('opens with the line and no Play button with $what', async ({ on }) => {
    const player = await concept(on);

    expect({ button: player.button(), line: player.text().includes(LINE) }).toEqual({ button: null, line: true });
  });

  it('has the Pause button and no line while it plays', async () => {
    const player = await concept({});

    expect({ button: player.button(), line: player.text().includes(LINE) }).toEqual({ button: 'Pause', line: false });
  });
});

describe('a title in the scene list with playing off', () => {
  // The player opens on the second scene and stands on its second step when the title is pressed.
  const picks: { scene: SceneId; place: number }[] = [
    { scene: 'keep-warm', place: 1 },
    { scene: 'auto', place: 4 },
  ];
  const cases = MODES.flatMap((mode) => picks.map((pick) => ({ ...mode, ...pick })));

  it.each(cases)('shows the first still of $scene when its title is pressed with $what', async ({ on, scene, place }) => {
    const player = await openApp('#/concept/keep-warm', on);
    open.push(player);
    await player.pressStep('Next');
    const before = player.caption();

    await player.pick('list', place);

    const first = stepOf(firstStepOf(scene));
    expect({ before, caption: player.caption(), text: player.text(), button: player.button() }).toEqual({
      before: stepOf(firstStepOf('keep-warm') + 1).caption,
      caption: first.caption,
      text: expect.stringContaining(stageTextAt(first.still)) as unknown,
      button: null,
    });
  });
});
