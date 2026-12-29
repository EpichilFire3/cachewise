import { createElement, Fragment, type ReactElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { vi } from 'vitest';
import { momentAt, type SceneId, SCENES, type Stage, stageAt, STILLS } from '../core/concept';
import { SceneStage } from '../ui/components/SceneStage';
import type { Route } from '../ui/lib/route';
import { settle } from './detailsRig';
import { type ModePage, openMode, type StorageSetup } from './displayModeRig';
import { clickOn, elementsIn, FakeElement, type FakeEvent, focusOnto, pressKey } from './fakePage';
import { textIn, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// The Concept player mounted on the fake page of displayModeRig.ts and worked as a person does: its buttons
// clicked, keys pressed where the focus is. Where the player stands is read from the caption it shows. Faked at
// their boundaries: the clock, the frame callback and matchMedia, whose answer can change while the page is open.
// The caller unmounts its pages, then calls restoreStorage, unstubs the globals and restores real timers, as
// displayModeSwitch.test.ts does; a caller of openShell also removes the temporary folders.

/** One drawn frame. */
export const FRAME = 50;

export const TITLE = 'If your agent managed its cache';
export const BANNER = 'Illustration only. None of this exists yet.';

export interface PlayerStep {
  scene: SceneId;
  caption: string;
  /** The step's still, in milliseconds into the run of all six scenes. */
  still: number;
}

/** Every step of the six scenes, in the order they play. */
export const STEPS: PlayerStep[] = SCENES.flatMap((scene) => scene.steps.map(({ caption }) => ({ scene: scene.id, caption }))).map((step, k) => ({
  ...step,
  still: STILLS[k] ?? Number.NaN,
}));

/** A step by its place in the run, 0 first. */
export function stepOf(place: number): PlayerStep {
  const step = STEPS[place];
  if (step === undefined) throw new Error(`the scenes have no step ${place}`);
  return step;
}

/** The place in the run of a scene's first step. */
export function firstStepOf(scene: SceneId): number {
  return STEPS.findIndex((step) => step.scene === scene);
}

/** The step captions a text holds, each once, in the order they play. */
export function captionsIn(text: string): string[] {
  return [...new Set(STEPS.map((step) => step.caption))].filter((caption) => text.includes(caption));
}

/** The mock window drawn alone, as markup. */
export function drawStage(stage: Stage): string {
  return renderToStaticMarkup(createElement(SceneStage, { stage }));
}

/** The text of the mock window at a moment of the run of all six scenes. */
export function stageTextAt(ms: number): string {
  const { scene, elapsed } = momentAt(ms);
  return textIn(withoutPopovers(drawStage(stageAt(scene.id, elapsed))));
}

/** The values with each run of equal ones told once. */
export function changesOf(values: string[]): string[] {
  return values.filter((value, k) => k === 0 || value !== values[k - 1]);
}

/** What the screen shows after a frame; `ms` counts from the start of the run. */
export interface Reading {
  ms: number;
  caption: string;
}

export interface Player {
  page: ModePage;
  /** The caption shown; more than one at once are joined by a slash. */
  caption: () => string;
  /** The word the play button reads: Play, Pause or Replay; null when none is drawn, as with playing off (Behaviour 99). */
  button: () => string | null;
  /** The text on the page, popovers left out. */
  text: () => string;
  /** Runs the clock on frame by frame. */
  run: (ms: number) => Promise<Reading[]>;
  /** Clicks the play button. */
  pressPlay: () => Promise<void>;
  /** Clicks Back or Next. */
  pressStep: (name: 'Back' | 'Next') => Promise<void>;
  /** A key pressed with the focus in the player, on its play button or on Next when none is drawn, or outside it, on the display mode switch. */
  key: (on: 'player' | 'switch', key: string) => Promise<void>;
  /** Switches the operating system's reduced motion setting. */
  setReduced: (reduced: boolean) => Promise<void>;
  /** The paths asked of the server since the mount. */
  asked: () => string[];
}

/** matchMedia over one reduced motion setting; a change reaches each query's listeners with that query's own answer. */
export function stubMotion(start: boolean): (reduced: boolean) => void {
  let reduced = start;
  const queries: { media: string; events: EventTarget }[] = [];
  const matchesOf = (media: string): boolean => {
    if (/prefers-reduced-motion\s*:\s*no-preference/.test(media)) return !reduced;
    if (/prefers-reduced-motion/.test(media)) return reduced;
    return /hover\s*:\s*hover|pointer\s*:\s*fine/.test(media);
  };
  vi.stubGlobal('matchMedia', (media: string) => {
    const events = new EventTarget();
    queries.push({ media, events });
    const query = {
      media,
      get matches(): boolean {
        return matchesOf(media);
      },
      onchange: null as ((event: Event) => void) | null,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      addListener: (listener: EventListener) => events.addEventListener('change', listener),
      removeListener: (listener: EventListener) => events.removeEventListener('change', listener),
      dispatchEvent: events.dispatchEvent.bind(events),
    };
    events.addEventListener('change', (event) => query.onchange?.(event));
    return query;
  });
  return (next) => {
    reduced = next;
    for (const { media, events } of [...queries]) events.dispatchEvent(Object.assign(new Event('change'), { media, matches: matchesOf(media) }));
  };
}

/** What a browser's own handling of a key does to a range input when no handler cancels it. */
const RANGE_KEYS: Record<string, (value: number, step: number, min: number, max: number) => number> = {
  ArrowRight: (value, step) => value + step,
  ArrowUp: (value, step) => value + step,
  ArrowLeft: (value, step) => value - step,
  ArrowDown: (value, step) => value - step,
  PageUp: (value, _step, min, max) => value + (max - min) / 10,
  PageDown: (value, _step, min, max) => value - (max - min) / 10,
  Home: (_value, _step, min) => min,
  End: (_value, _step, _min, max) => max,
};

/** The range slider on a mounted page. */
export function sliderIn(page: ModePage): FakeElement {
  const found = elementsIn(page.root).find((e) => e.nodeName === 'INPUT' && (e.type === 'range' || e.getAttribute('type') === 'range'));
  if (found === undefined) throw new Error('the screen shows no slider');
  return found;
}

/** The Play or Pause button on a mounted page. */
export function playButtonIn(page: ModePage): FakeElement {
  const found = elementsIn(page.root).find((e) => e.nodeName === 'BUTTON' && /\b(play|pause)\b/i.test(e.textContent));
  if (found === undefined) throw new Error('the screen shows no Play or Pause button');
  return found;
}

/** Fakes the clock and the frame callback: a frame is FRAME milliseconds of the faked clock. */
export function fakeClockAndFrames(): void {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: NOW });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), FRAME));
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
}

/** The frame callback of a page that draws no further frame: a player that plays on open stands at its first moment. */
export function holdFrames(): void {
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
}

/** A key pressed with the focus on `target`; on a range input a key no handler cancels moves it as a browser does. */
export async function pressKeyOn(target: FakeElement, key: string, range: boolean): Promise<void> {
  focusOnto(target);
  const down = target.fire('keydown', key);
  const byDefault = RANGE_KEYS[key];
  if (range && !down.defaultPrevented && byDefault !== undefined) {
    const min = Number(target.getAttribute('min') ?? '0');
    const max = Number(target.getAttribute('max') ?? '100');
    const step = Number(target.getAttribute('step') ?? '1') || (max - min) / 100;
    target.edit((value) => String(Math.min(max, Math.max(min, byDefault(Number(value), step, min, max)))));
  }
  target.fire('keyup', key);
  await settle();
}

/** A drag of the slider to `value`, as the input counts it. */
export async function dragSliderTo(input: FakeElement, value: number): Promise<void> {
  input.fire('pointerdown');
  focusOnto(input);
  input.edit(() => String(value));
  input.fire('pointerup');
  input.fire('change');
  await settle();
}

/** Clicks the Play or Pause button. */
export async function clickPlay(page: ModePage): Promise<void> {
  clickOn(playButtonIn(page));
  await settle();
}

/** Runs the clock on frame by frame for `ms` and returns what `read` gave after each, given the frame's index. */
export async function runFrames<T>(ms: number, read: (frame: number) => T): Promise<T[]> {
  const { flushSync } = await import('react-dom');
  const values = Array.from({ length: Math.ceil(ms / FRAME) }, (_, k) => {
    flushSync(() => {
      vi.advanceTimersByTime(FRAME);
    });
    return read(k);
  });
  await settle();
  return values;
}

interface Control {
  element: FakeElement;
  word: string;
}

/** A button of the player by the word its name starts with, whether the name is its text or its label; null when none is drawn. */
function findControl(page: ModePage, name: RegExp): Control | null {
  for (const element of elementsIn(page.root)) {
    if (element.nodeName !== 'BUTTON') continue;
    for (const given of [element.textContent, element.getAttribute('aria-label') ?? '']) {
      const word = name.exec(given.trim())?.[0];
      if (word !== undefined) return { element, word };
    }
  }
  return null;
}

/** The same button, which the caller needs drawn. */
function controlIn(page: ModePage, name: RegExp): Control {
  const found = findControl(page, name);
  if (found === null) throw new Error(`the screen shows no button named ${String(name)}`);
  return found;
}

const PLAY = /^(?:play|pause|replay)\b/i;
const STEP = { Back: /^back\b/i, Next: /^next\b/i };

/** A key pressed and let go on a button, reaching the window too; Space clicks the button, as a browser does, unless a handler cancels it. */
async function keyOnButton(target: FakeElement, key: string): Promise<void> {
  const page = target.ownerDocument;
  if (page === null) throw new Error('the button is not on a page');
  focusOnto(target);
  const events: FakeEvent[] = [];
  const keep = (event: FakeEvent): void => {
    events.push(event);
  };
  page.addEventListener('keydown', keep);
  page.addEventListener('keyup', keep);
  pressKey(page, key);
  page.removeEventListener('keydown', keep);
  page.removeEventListener('keyup', keep);
  if (key === ' ' && !events.some((event) => event.defaultPrevented)) target.fire('click');
  await settle();
}

async function mountPlayer(storage: StorageSetup, reduced: boolean, build: () => Promise<ReactElement>, data: Parameters<typeof openMode>[3]): Promise<Player> {
  const asked: string[] = [];
  const motion: { set: (reduced: boolean) => void } = { set: () => undefined };
  const page = await openMode(
    storage,
    () => {
      fakeClockAndFrames();
      vi.stubGlobal('fetch', (input: unknown) => {
        asked.push(String(input));
        return Promise.reject(new Error('no server answers in this test'));
      });
      motion.set = stubMotion(reduced);
      return build();
    },
    NOW,
    data,
  );

  const caption = (): string => captionsIn(page.root.textContent).join(' / ');
  const click = async (name: RegExp): Promise<void> => {
    clickOn(controlIn(page, name).element);
    await settle();
  };
  const switchControl = (): FakeElement => {
    // openConcept puts the switch before the screen, so its control is the page's first.
    const found = elementsIn(page.root).find((e) => e.nodeName === 'BUTTON' || e.nodeName === 'INPUT');
    if (found === undefined || page.switches() === 0) throw new Error('the page has no display mode switch');
    return found;
  };

  return {
    page,
    caption,
    button: () => findControl(page, PLAY)?.word ?? null,
    text: () => textIn(withoutPopovers(page.markup())),
    run: (ms) => runFrames(ms, (k) => ({ ms: (k + 1) * FRAME, caption: caption() })),
    pressPlay: () => click(PLAY),
    pressStep: (name) => click(STEP[name]),
    key: (on, key) => keyOnButton(on === 'player' ? (findControl(page, PLAY) ?? controlIn(page, STEP.Next)).element : switchControl(), key),
    setReduced: async (next) => {
      motion.set(next);
      await settle();
    },
    asked: () => asked,
  };
}

export interface PlayerOptions {
  scene?: SceneId;
  storage?: StorageSetup;
  /** Whether the operating system asks for reduced motion when the page opens. */
  reduced?: boolean;
  /** Puts the Accessible mode switch on the page before the screen. */
  withSwitch?: boolean;
}

/** The Concept screen alone, no query seeded. */
export function openConcept({ scene, storage = { kind: 'working' }, reduced = false, withSwitch = false }: PlayerOptions = {}): Promise<Player> {
  return mountPlayer(
    storage,
    reduced,
    async () => {
      const { Concept } = await import('../ui/screens/Concept');
      const { DisplayModeSwitch } = await import('../ui/components/DisplayModeSwitch');
      const screen = createElement(Concept, scene === undefined ? {} : { scene });
      return withSwitch ? createElement(Fragment, null, createElement(DisplayModeSwitch), screen) : screen;
    },
    [],
  );
}

/** The six segments of the progress track and the six entries of the scene list, each in document order. */
export interface SceneControls {
  track: FakeElement[];
  list: FakeElement[];
}

/** Whether the element or one around it is inert, so nothing in it responds. */
function isInert(element: FakeElement): boolean {
  for (let node: FakeElement['parentNode'] = element; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && node.hasAttribute('inert')) return true;
  }
  return false;
}

/**
 * The controls that pick a scene. The spec names no label for a segment, so they are found by what it does say: on
 * the Concept screen, besides Play, Back, Next and the Today line's link, a person can press six segments and six
 * titles. The six whose text holds the titles are the list. The player is found by Next, which is drawn whether or not
 * playing is off (Behaviour 99).
 */
export function sceneControlsIn(page: ModePage): SceneControls {
  const next = controlIn(page, STEP.Next).element;
  const titles = SCENES.map(({ title }) => title);
  const screen = elementsIn(page.root)
    .filter((e) => e.contains(next) &&[TITLE, 'Today:', ...titles].every((words) => e.textContent.includes(words)))
    .at(-1);
  if (screen === undefined) throw new Error('no element holds the title, the player, the six scene titles and the Today line');
  const isTransport = (e: FakeElement): boolean =>
    [e.textContent, e.getAttribute('aria-label') ?? ''].some((name) => [PLAY, STEP.Back, STEP.Next].some((word) => word.test(name.trim())));
  const picks = elementsIn(screen).filter((e) => {
    if (e.hasAttribute('disabled') || isInert(e)) return false;
    if (e.nodeName === 'A') return (e.getAttribute('href') ?? '').startsWith('#/concept/');
    return (e.nodeName === 'BUTTON' || ['button', 'tab', 'link'].includes(e.getAttribute('role') ?? '')) && !isTransport(e);
  });
  if (picks.length !== 12) throw new Error(`the screen has ${picks.length} controls that pick a scene, not six segments and six titles`);
  const [first, last] = [picks.slice(0, 6), picks.slice(6)];
  const isList = (six: FakeElement[]): boolean => six.every((e, k) => e.textContent.includes(titles[k] ?? TITLE));
  if (isList(last)) return { track: first, list: last };
  if (isList(first)) return { track: last, list: first };
  throw new Error('no six controls in a row show the six titles in order');
}

/** The list item around a title's control, or the control itself where there is none. */
export function entryOf(control: FakeElement): FakeElement {
  for (let node = control.parentNode; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && node.nodeName === 'LI') return node;
  }
  return control;
}

const ORIGIN = 'http://127.0.0.1:4179/';

/** The page's address as a browser keeps it: a new hash is told to the window, a history call is not. */
function fakeAddress(start: string): { hash: string } {
  let hash = start;
  const move = (url: string, isTold: boolean): void => {
    const next = new URL(url, `${ORIGIN}${hash}`).hash;
    if (next === hash) return;
    hash = next;
    const win: { dispatchEvent?: (event: Event) => boolean } = globalThis;
    if (isTold) queueMicrotask(() => win.dispatchEvent?.(new Event('hashchange')));
  };
  const address = {
    origin: 'http://127.0.0.1:4179',
    pathname: '/',
    search: '',
    get hash(): string {
      return hash;
    },
    set hash(value: string) {
      move(`#${value.replace(/^#/, '')}`, true);
    },
    get href(): string {
      return `${ORIGIN}${hash}`;
    },
    set href(value: string) {
      move(value, true);
    },
    assign: (url: string | URL) => move(String(url), true),
    replace: (url: string | URL) => move(String(url), true),
  };
  const write = (_state: unknown, _title: string, url?: string | URL | null): void => {
    if (url !== undefined && url !== null) move(String(url), false);
  };
  vi.stubGlobal('location', address);
  vi.stubGlobal('history', { state: null, length: 1, pushState: write, replaceState: write });
  return address;
}

export interface AppPlayer extends Player {
  /** The fragment of the page's address. */
  hash: () => string;
  /** Clicks a segment of the track or a title of the list, 0 first; an uncancelled click on a link follows it. */
  pick: (from: keyof SceneControls, place: number) => Promise<void>;
}

/** The whole App opened at a fragment, with every screen's data seeded; the caller removes the temporary folders. */
export async function openApp(fragment: string, { storage = { kind: 'working' }, reduced = false }: Pick<PlayerOptions, 'storage' | 'reduced'> = {}): Promise<AppPlayer> {
  const held: { address: { hash: string } } = { address: { hash: '' } };
  const player = await mountPlayer(
    storage,
    reduced,
    async () => {
      held.address = fakeAddress(fragment);
      return createElement((await import('../ui/App')).App);
    },
    await screenData(),
  );
  return {
    ...player,
    hash: () => held.address.hash,
    pick: async (from, place) => {
      const control = sceneControlsIn(player.page)[from][place];
      const page = control?.ownerDocument;
      if (control === undefined || page === null || page === undefined) throw new Error(`the ${from} has no control ${place}`);
      const clicks: FakeEvent[] = [];
      const keep = (event: FakeEvent): void => {
        clicks.push(event);
      };
      page.addEventListener('click', keep);
      clickOn(control);
      page.removeEventListener('click', keep);
      if (control.nodeName === 'A' && !clicks.some((event) => event.defaultPrevented)) held.address.hash = control.getAttribute('href') ?? '';
      await settle();
    },
  };
}

export interface ShellPlayer extends Player {
  /** Draws the Shell on another route, as a change of the fragment does. */
  go: (route: Route) => Promise<void>;
}

/** The Shell on a route, with every screen's data seeded. */
export async function openShell(start: Route): Promise<ShellPlayer> {
  const address: { set: (route: Route) => void } = { set: () => undefined };
  const player = await mountPlayer(
    { kind: 'working' },
    false,
    async () => {
      const { Shell } = await import('../ui/Shell');
      function Address(): ReactElement {
        const [route, setRoute] = useState<Route>(start);
        address.set = setRoute;
        return createElement(Shell, { route });
      }
      return createElement(Address);
    },
    await screenData(),
  );
  return {
    ...player,
    go: async (route) => {
      address.set(route);
      await settle();
    },
  };
}
