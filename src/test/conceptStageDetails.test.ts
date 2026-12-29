import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Scene, type SceneId, SCENES, stageAt, stepIndexAt } from '../core/concept';
import { drawStage, FRAME, openConcept, type Player, stageTextAt } from './conceptRig';
import { chainAt, elementsNamed, valueAt } from './controlRig';
import { restoreStorage } from './displayModeRig';
import { textIn } from './screens';
import { attrOf, type El, elementOf, firstOpenTag } from './theme';

// Spec ui-declutter-and-cache-actions Behaviour 100, on the stage: when "Free your caches" says the person is out of quota,
// where the mock "Keep warm" button is drawn, and how wide the stage is. The suite has no layout, so the width and the
// centring are the rules that reach the stage or an element around it.

const open: Player[] = [];

afterEach(async () => {
  for (const player of open.splice(0)) await player.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function sceneOf(id: SceneId): Scene {
  const scene = SCENES.find((s) => s.id === id);
  if (scene === undefined) throw new Error(`there is no scene ${id}`);
  return scene;
}

describe('Free your caches', () => {
  const OUT = 'You are out of quota until 18:00.';

  it('says you are out of quota first in the step in which the quota bar reads 100%', () => {
    const { start, length, steps } = sceneOf('flush');
    const moments = Array.from({ length: Math.ceil(length / FRAME) }, (_, k) => k * FRAME).map((elapsed) => ({ elapsed, text: stageTextAt(start + elapsed).replace(/\s+([.%])/g, '$1') }));

    const out = moments.find(({ text }) => text.includes(OUT));
    const full = moments.find(({ text }) => /(?<!\d)100%/.test(text));
    if (out === undefined || full === undefined) throw new Error('the scene never says it, or its bar never reads 100%');

    const step = stepIndexAt('flush', full.elapsed);
    expect({ step: stepIndexAt('flush', out.elapsed), notEarlier: out.elapsed >= full.elapsed, captions: steps.slice(0, step).filter(({ caption }) => caption.includes(OUT)) }).toEqual({ step, notEarlier: true, captions: [] });
  });
});

describe('the mock Keep warm button', () => {
  const others: { id: SceneId }[] = [{ id: 'save' }, { id: 'flush' }, { id: 'auto-flush' }, { id: 'auto' }, { id: 'clean-history' }];

  /** Each run of text between two tags of the drawn stage. */
  const pieces = (markup: string): string[] => markup.replace(/<!--[\s\S]*?-->/g, '').split(/<[^>]*>/).map(textIn);

  // "Auto mode" lists five modes, one of them "Keep warm" beside one "Off", so each "Off" accounts for one "Keep warm".
  it.each(others)('draws no Keep warm button in $id', ({ id }) => {
    const drawn = sceneOf(id)
      .steps.flatMap(({ start, end }) => [start, end - 1])
      .map((elapsed) => pieces(drawStage(stageAt(id, elapsed))));

    expect(drawn.map((texts) => texts.filter((text) => text === 'Keep warm').length)).toEqual(drawn.map((texts) => texts.filter((text) => text === 'Off').length));
  });
});

describe('the stage in a window 60rem wide or wider', () => {
  /** 45rem in px. */
  const CAP = 720;

  /** The least length a value names, in px: min(45rem, 100%) is 720. */
  const leastPx = (value: string | undefined): number =>
    Math.min(...[...(value ?? '').matchAll(/(\d*\.?\d+)(rem|px)\b/g)].map((m) => Number(m[1]) * (m[2] === 'rem' ? 16 : 1)).filter((px) => px > 0));

  /** Whether the last element of the chain stands in the middle of the one around it: by its margins, or as an item placed there. */
  function isCentred(chain: El[], width: number): boolean {
    const own = (props: string[]): string => valueAt(chain, props, width) ?? '';
    const around = (props: string[]): string => valueAt(chain.slice(0, -1), props, width) ?? '';
    const sides = [own(['margin', 'margin-inline', 'margin-left', 'margin-inline-start']), own(['margin', 'margin-inline', 'margin-right', 'margin-inline-end'])];
    if (sides.every((side) => side.includes('auto'))) return true;
    if (own(['justify-self', 'place-self']).includes('center')) return true;
    const isColumn = around(['flex-direction', 'flex-flow']).includes('column');
    const placed = around(['display']).includes('flex') && isColumn ? ['align-items', 'place-items'] : ['justify-content', 'justify-items', 'place-items', 'place-content'];
    return /flex|grid/.test(around(['display'])) && placed.some((prop) => around([prop]).includes('center'));
  }

  it.each([{ width: 960 }, { width: 1440 }])('keeps the stage to 45rem and centres it at $width px', async ({ width }) => {
    const player = await openConcept({ reduced: true });
    open.push(player);
    const markup = player.page.markup();
    const tag = firstOpenTag(drawStage(stageAt('save', 0)));
    const own = attrOf(tag, 'class');
    const stage = elementsNamed(markup, [elementOf(tag).tag]).find((e) => attrOf(e.open, 'class') === own);
    if (own === undefined || stage === undefined) throw new Error('the screen does not hold the stage');

    const chain = chainAt(markup, stage.at);
    const held = chain.map((_el, k) => chain.slice(0, k + 1)).filter((part) => leastPx(valueAt(part, ['max-width', 'max-inline-size', 'width', 'inline-size'], width)) <= CAP);
    expect({ capped: held.length > 0, centred: held.some((part) => isCentred(part, width)) }).toEqual({ capped: true, centred: true });
  });
});
