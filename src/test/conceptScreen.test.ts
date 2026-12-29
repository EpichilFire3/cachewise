import { afterEach, describe, expect, it, vi } from 'vitest';
import { momentAt, SCENES, type Stage, stageAt, STILLS, type Target } from '../core/concept';
import { BANNER, drawStage, openConcept, type Player, type PlayerOptions, stageTextAt } from './conceptRig';
import { restoreStorage } from './displayModeRig';
import { textIn } from './screens';

// Ticket #102, Behaviour 71: "The stage shows a title bar with a session name, a transcript, a composer and a
// status bar with the cache's state chip, countdown and size. A drawn pointer moves to mock buttons and presses
// them. No element of the stage responds to the person." The stage is drawn from a value given here, so each word
// looked for is one the test put there; the chip and the pointer have no words given, so their drawing is compared.

const open: Player[] = [];

async function concept(options: PlayerOptions = {}): Promise<Player> {
  const player = await openConcept(options);
  open.push(player);
  return player;
}

afterEach(async () => {
  for (const player of open.splice(0)) await player.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const STAGE: Stage = {
  session: 'tidy-invoices',
  lines: [
    { who: 'you', text: 'Rename the ledger module' },
    { who: 'agent', text: 'Renamed in nine files' },
  ],
  draft: 'Now run the linter',
  status: { state: 'waiting', left: 261_000, countdown: '4:21', size: '77K', note: null },
  popup: null,
  slot: null,
  picker: null,
  quota: null,
  caches: null,
  mode: null,
  rows: null,
  hasKeepWarmButton: false,
  pointer: null,
};

describe('the stage', () => {
  const parts: { part: string; words: string[] }[] = [
    { part: 'the session name', words: ['tidy-invoices'] },
    { part: 'the transcript', words: ['Rename the ledger module', 'Renamed in nine files'] },
    { part: 'what is typed in the composer', words: ['Now run the linter'] },
    { part: 'the countdown', words: ['4:21'] },
    { part: 'the size', words: ['77K'] },
  ];

  it.each(parts)('shows $part', ({ words }) => {
    const text = textIn(drawStage(STAGE));

    expect({ text, missing: words.filter((word) => !text.includes(word)) }).toEqual({ text, missing: [] });
  });

  it('draws a state chip of its own for working, waiting and cold', () => {
    const drawn = (['working', 'waiting', 'cold'] as const).map((state) => drawStage({ ...STAGE, status: { ...STAGE.status, state } }));

    expect(new Set(drawn).size).toBe(3);
  });

  const scenes = SCENES.map(({ id, start }) => ({ id, start }));

  it.each(scenes)('stands on the screen at the first moment of $id', async ({ id, start }) => {
    const player = await concept({ scene: id });

    expect(player.text()).toContain(stageTextAt(start));
  });
});

describe('the drawn pointer', () => {
  const targets: { target: Target }[] = [{ target: 'save' }, { target: 'keep-warm' }, { target: 'flush' }, { target: 'auto' }];

  /** The first stage of the run whose pointer makes for the button. */
  function makingFor(target: Target): Stage {
    for (const { id, length } of SCENES) {
      for (let elapsed = 0; elapsed < length; elapsed += 50) {
        const stage = stageAt(id, elapsed);
        if (stage.pointer?.target === target) return stage;
      }
    }
    throw new Error(`no scene sends the pointer to ${target}`);
  }

  it.each(targets)('moves to the button $target', ({ target }) => {
    const stage = makingFor(target);
    const at = (reach: number): string => drawStage({ ...stage, pointer: { target, reach, isPressed: false } });

    expect(at(0.25)).not.toBe(at(0.75));
  });

  it.each(targets)('shows the button $target pressed', ({ target }) => {
    const stage = makingFor(target);
    const at = (isPressed: boolean): string => drawStage({ ...stage, pointer: { target, reach: 1, isPressed } });

    expect(at(true)).not.toBe(at(false));
  });
});

describe('a stage that does not respond', () => {
  /** The opening tags of the elements a person could focus or work; a disabled one does not respond, nor does anything in an inert stage. */
  function working(markup: string): string[] {
    const tags = [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].map((m) => m[0]);
    if (/\sinert(?=[\s=>])/.test(tags[0] ?? '')) return [];
    return tags.filter(
      (tag) =>
        (/^<(?:a|button|input|select|textarea|summary)\b/i.test(tag) || /\s(?:tabindex="\d|contenteditable)/i.test(tag)) && !/\sdisabled(?=[\s=>])/.test(tag),
    );
  }

  it('has nothing to focus or press in any step of any scene', () => {
    const drawn = STILLS.map((still) => {
      const { scene, elapsed } = momentAt(still);
      return drawStage(stageAt(scene.id, elapsed));
    });

    expect({ drawn: drawn.length > 0 && drawn.every((markup) => markup !== ''), working: drawn.flatMap(working) }).toEqual({ drawn: true, working: [] });
  });
});

describe('the banner', () => {
  const drawn = (['regular', 'accessible'] as const).flatMap((mode) => SCENES.map(({ id }) => ({ mode, id })));

  it.each(drawn)('says nothing of this exists yet, on $id in $mode', async ({ mode, id }) => {
    const player = await concept({ scene: id, storage: { kind: 'working', mode } });

    expect(player.text()).toContain(BANNER);
  });
});
