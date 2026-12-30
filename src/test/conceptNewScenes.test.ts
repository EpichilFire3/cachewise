import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SceneId, SCENES } from '../core/concept';
import { type AppPlayer, firstStepOf, openApp, openConcept, type Player, type SceneControls, sceneControlsIn, stepOf } from './conceptRig';
import { pixels } from './controlRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement } from './fakePage';
import { removeTempDirs } from './jsonl';
import { givenAt, isShown } from './widthRig';

// Ticket #109, the screen around the three new scenes: Behaviour 2 (their addresses) and Failure 3 (a window 390 px
// wide). Their Today lines are read in conceptPage.test.ts, and Break preview's mock buttons in conceptScenePicks.test.ts.

const open: Player[] = [];

async function concept(scene: SceneId): Promise<Player> {
  const player = await openConcept({ scene, reduced: true });
  open.push(player);
  return player;
}

async function app(fragment: string): Promise<AppPlayer> {
  const player = await openApp(fragment, { reduced: true });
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

describe('a new scene picked by the person', () => {
  const picks: { from: keyof SceneControls; id: SceneId; place: number; hash: string }[] = [
    { from: 'track', id: 'thinner', place: 6, hash: '#/concept/thinner' },
    { from: 'track', id: 'break-preview', place: 7, hash: '#/concept/break-preview' },
    { from: 'track', id: 'cache-budget', place: 8, hash: '#/concept/cache-budget' },
    { from: 'list', id: 'thinner', place: 6, hash: '#/concept/thinner' },
    { from: 'list', id: 'break-preview', place: 7, hash: '#/concept/break-preview' },
    { from: 'list', id: 'cache-budget', place: 8, hash: '#/concept/cache-budget' },
  ];

  it.each(picks)('opens $id at its first step from the $from', async ({ from, id, place, hash }) => {
    const player = await app('#/concept');

    await player.pick(from, place);

    expect({ hash: player.hash(), caption: player.caption() }).toEqual({ hash, caption: stepOf(firstStepOf(id)).caption });
  });
});

describe('a window 390 px wide', () => {
  const WINDOW = 390;

  const px = (element: FakeElement, props: string[]): number => pixels(givenAt(element, props, WINDOW) ?? 'none');

  /** Whether something around the element cuts it off or scrolls it, so that it cannot widen the document. */
  function isHeld(element: FakeElement): boolean {
    for (let node = element.parentNode; node !== null; node = node.parentNode) {
      if (node instanceof FakeElement && /auto|scroll|hidden|clip/.test(givenAt(node, ['overflow', 'overflow-x'], WINDOW) ?? '')) return true;
    }
    return false;
  }

  /** Whether the stylesheets make the element wider than the window: by a least width, or by a width nothing limits. */
  function isTooWide(element: FakeElement): boolean {
    if (px(element, ['min-width', 'min-inline-size']) > WINDOW) return true;
    return px(element, ['width', 'inline-size']) > WINDOW && (givenAt(element, ['max-width', 'max-inline-size'], WINDOW) ?? 'none') === 'none';
  }

  /** For each of the first `steps` steps, reached by Next: its caption and the elements wider than the window. */
  async function widthsByStep(player: Player, steps: number): Promise<{ caption: string; wide: string[] }[]> {
    const seen: { caption: string; wide: string[] }[] = [];
    for (let k = 0; k < steps; k += 1) {
      if (k > 0) await player.pressStep('Next');
      const wide = elementsIn(player.page.root).filter((e) => isTooWide(e) && isShown(e, WINDOW) && !isHeld(e));
      seen.push({ caption: player.caption(), wide: wide.map((e) => `${e.nodeName} ${e.getAttribute('class') ?? ''}`) });
    }
    return seen;
  }

  // The suite has no layout, so this reads declared widths; the document's own width needs a real browser.
  it.each([{ id: 'thinner' as const }, { id: 'break-preview' as const }, { id: 'cache-budget' as const }])('gives nothing on the screen a width over 390 px in any step of $id', async ({ id }) => {
    const player = await concept(id);
    const captions = SCENES.find((scene) => scene.id === id)?.steps.map(({ caption }) => caption) ?? [];

    const seen = await widthsByStep(player, captions.length);

    expect(seen).toEqual(captions.map((caption) => ({ caption, wide: [] })));
  });

  it('shows all nine segments and all nine titles in a window 390 px wide', async () => {
    const { track, list } = sceneControlsIn((await concept('thinner')).page);

    expect({ track: track.filter((e) => isShown(e, WINDOW)).length, list: list.filter((e) => isShown(e, WINDOW)).length }).toEqual({ track: 9, list: 9 });
  });
});
