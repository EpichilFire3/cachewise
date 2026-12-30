import { afterEach, describe, expect, it, vi } from 'vitest';
import { type SceneId, SCENES } from '../core/concept';
import { entryOf, openConcept, type Player, sceneControlsIn, stageTextAt } from './conceptRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, type FakeElement } from './fakePage';
import { textIn } from './screens';
import { attrOf } from './theme';

// Ticket #102, what stands around the stage: Behaviour 72 (the scene list, the scene's title under the stage) and 75
// (one banner, one Today line a scene with a link, at most 150 visible words outside the stage and captions). The
// screen is read as it opens, at its scene's first moment.

const open: Player[] = [];

async function concept(scene?: SceneId): Promise<Player> {
  const player = await openConcept(scene === undefined ? {} : { scene });
  open.push(player);
  return player;
}

afterEach(async () => {
  for (const player of open.splice(0)) await player.page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The nine scenes in the order they play (ticket #109, Behaviour 1). */
const SCENE_ROWS: { id: SceneId; title: string }[] = [
  { id: 'save', title: 'Save on idle' },
  { id: 'keep-warm', title: 'Keep warm until' },
  { id: 'flush', title: 'Free your caches' },
  { id: 'auto-flush', title: 'Flush on summary' },
  { id: 'auto', title: 'Auto mode' },
  { id: 'clean-history', title: 'Ping-free history' },
  { id: 'thinner', title: 'Thinner' },
  { id: 'break-preview', title: 'Break preview' },
  { id: 'cache-budget', title: 'Cache budget' },
];

const TITLES = SCENE_ROWS.map(({ title }) => title);

/** The Today lines of ticket #102's six scenes. */
const TODAY_ROWS: { id: SceneId; today: string; href: string }[] = [
  { id: 'save', today: 'A hosted cache cannot be saved. A late return re-reads everything.', href: '#/continue' },
  { id: 'keep-warm', today: 'What-if prices what pings would have cost. Nothing sends them.', href: '#/replay' },
  { id: 'flush', today: 'What-if shows the cache your finished sessions left behind.', href: '#/replay' },
  { id: 'auto-flush', today: 'After a summary, the old cache sits until it expires.', href: '#/replay' },
  { id: 'auto', today: 'What-if finds the best setting from your history. You set it by hand.', href: '#/replay' },
  { id: 'clean-history', today: 'A ping sent today would stay in the conversation for good.', href: '#/replay' },
];

const occurrences = (text: string, words: string): number => text.split(words).length - 1;

/** The screen's text before and after its stage, which stands at the scene's first moment. */
function aroundStage(player: Player, id: SceneId): { before: string; after: string } {
  const stage = stageTextAt(SCENES.find((scene) => scene.id === id)?.start ?? Number.NaN);
  const text = player.text();
  const at = text.indexOf(stage);
  if (stage === '' || at < 0) throw new Error(`the screen does not show the first moment of ${id}`);
  return { before: text.slice(0, at), after: text.slice(at + stage.length) };
}

describe('the Concept screen', () => {
  it('says once what it is and that none of it exists yet', async () => {
    const text = (await concept()).text();

    expect({ title: text.includes('If your agent managed its cache'), banner: occurrences(text, 'Illustration only. None of this exists yet.') }).toEqual({ title: true, banner: 1 });
  });

  it.each(SCENE_ROWS)('shows at most 150 words outside the stage and the caption on $id', async ({ id }) => {
    const player = await concept(id);
    const { before, after } = aroundStage(player, id);
    const words = `${before} ${after}`.replace(player.caption(), ' ').split(/\s+/).filter((word) => word !== '');

    expect(words.length).toBeLessThanOrEqual(150);
  });
});

/** Whether the entry shows the number, as text of its own or as an item of an ordered list. */
const isNumbered = (entry: FakeElement, number: number): boolean =>
  new RegExp(`(?<!\\d)${number}(?!\\d)`).test(entry.textContent) || (entry.nodeName === 'LI' && entry.parentNode?.nodeName === 'OL');

/** Whether the element draws an SVG, built as an element or set as text: the fake page keeps innerHTML as a plain string. */
const drawsIcon = (element: FakeElement): boolean => {
  const inner: unknown = Reflect.get(element, 'innerHTML');
  return element.nodeName.toLowerCase() === 'svg' || (typeof inner === 'string' && /<svg\b/i.test(inner));
};

/** What the entry's icon draws: the shapes of its SVG and where they lie, with ids and classes left out. */
const drawingOf = (entry: FakeElement): string =>
  elementsIn(entry)
    .filter(drawsIcon)
    .map((icon) => {
      const inner: unknown = Reflect.get(icon, 'innerHTML');
      const shapes = elementsIn(icon).map((shape) => {
        const drawn = [...shape.attributes].filter(([name]) => !['id', 'class', 'style', 'key'].includes(name) && !name.startsWith('aria-') && !name.startsWith('data-'));
        return `${shape.nodeName} ${drawn.map(([name, value]) => `${name}=${value}`).join(' ')}`;
      });
      return `${shapes.join('|')}${typeof inner === 'string' ? inner : ''}`;
    })
    .join('/');

describe('the progress track', () => {
  it('has nine segments', async () => {
    expect(sceneControlsIn((await concept()).page).track).toHaveLength(9);
  });
});

describe('the scene list', () => {
  it('gives each of the nine scenes an icon that no other scene uses', async () => {
    const drawings = sceneControlsIn((await concept()).page).list.map((control) => drawingOf(entryOf(control)));

    expect({ blank: drawings.filter((drawing) => drawing === '').length, different: new Set(drawings).size }).toEqual({ blank: 0, different: 9 });
  });

  it('shows nine titles in order, each with its number and an icon', async () => {
    const entries = sceneControlsIn((await concept()).page).list.map(entryOf);

    const shown = entries.map((entry, k) => ({
      title: TITLES.find((title) => entry.textContent.includes(title)),
      numbered: isNumbered(entry, k + 1),
      icon: elementsIn(entry).some(drawsIcon),
    }));
    expect(shown).toEqual(TITLES.map((title) => ({ title, numbered: true, icon: true })));
  });
});

describe('what stands with a scene', () => {
  it.each(SCENE_ROWS)('is its title, besides the one in the scene list: $id', async ({ id, title }) => {
    const { before, after } = aroundStage(await concept(id), id);

    expect(occurrences(`${before} ${after}`, title)).toBeGreaterThanOrEqual(2);
  });

  it.each(TODAY_ROWS)('is one Today line under the stage: $id', async ({ id, today }) => {
    const { before, after } = aroundStage(await concept(id), id);

    expect({ lines: occurrences(`${before} ${after}`, 'Today:'), said: after.includes(`Today: ${today}`) }).toEqual({ lines: 1, said: true });
  });

  it.each(TODAY_ROWS)('has a link in its Today line to $href: $id', async ({ id, href }) => {
    const markup = (await concept(id)).page.markup();
    const link = /<a\b[^>]*>[\s\S]*?<\/a>/.exec(markup.slice(markup.indexOf('Today:')))?.[0] ?? '';

    expect({ href: attrOf(link, 'href')?.slice(0, href.length), named: textIn(link) !== '' }).toEqual({ href, named: true });
  });
});
