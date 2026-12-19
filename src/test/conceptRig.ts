import { createElement, Fragment, type ReactElement, useState } from 'react';
import { vi } from 'vitest';
import { type BeatId, STILLS } from '../core/concept';
import type { Route } from '../ui/lib/route';
import { settle } from './detailsRig';
import { type ModePage, openMode, type StorageSetup } from './displayModeRig';
import { clickOn, elementsIn, type FakeElement, focusOnto } from './fakePage';
import { textIn } from './screens';
import { NOW } from './shellFixtures';
import { screenData } from './shellScreens';

// The Concept walkthrough mounted on the fake page of displayModeRig.ts and worked as a person does: Play
// and Pause clicked, the slider dragged, keys pressed where the focus is. Faked at their boundaries: the
// clock, the frame callback and matchMedia, whose answer can change while the page is open. The caller
// unmounts its pages, then calls restoreStorage, unstubs the globals and restores real timers, as
// displayModeSwitch.test.ts does; a caller of openShell also removes the temporary folders.

/** Spec Behaviour 7: the story's length. */
const STORY = 40_000;

/** One drawn frame. A play of the whole story is 800 of them. */
export const FRAME = 50;

export interface StoryBeat {
  id: BeatId;
  caption: string;
  /** Spec Behaviour 18: the slider's visible and spoken value. */
  value: string;
  /** The still, in milliseconds into the story. */
  still: number;
}

/**
 * Spec Behaviour 7's table. "Its end" is a tenth of a second before the next beat starts. Walk away's still is given as
 * "fuse at 2:30" and not as a time, so it is read from core; conceptStory.test.ts holds it to 2:30.
 */
export const STORY_BEATS: StoryBeat[] = [
  {
    id: 'working',
    caption: 'You and the agent are working. The model holds the session in memory, so each turn is quick.',
    value: 'Beat 1 of 8: Working',
    still: 0,
  },
  {
    id: 'walk-away',
    caption: 'The agent stops and you walk away. A fuse lights: quicksave, then hibernate in 5:00.',
    value: 'Beat 2 of 8: Walk away',
    still: Math.round(STILLS[1] ?? Number.NaN),
  },
  { id: 'quicksave', caption: 'You did not come back, so a quicksave writes the session to disk.', value: 'Beat 3 of 8: Quicksave', still: 13_900 },
  { id: 'hibernate', caption: 'Hibernate: the memory is freed, and the session now lives only on disk.', value: 'Beat 4 of 8: Hibernate', still: 18_900 },
  { id: 'hours-pass', caption: 'Hours pass. Nothing runs, and nothing is lost.', value: 'Beat 5 of 8: Hours pass', still: 22_900 },
  { id: 'continue', caption: 'You come back to a Continue screen. Each save says what it costs to wake.', value: 'Beat 6 of 8: Continue', still: 30_900 },
  { id: 'restore', caption: 'Restore: the save loads in seconds, and the session is warm again.', value: 'Beat 7 of 8: Restore', still: 34_900 },
  { id: 'fork', caption: 'Fork: a second session starts from the same save, to try another approach.', value: 'Beat 8 of 8: Fork', still: 40_000 },
];

export const LABEL = 'Simulation: nothing here is measured or running';
export const NOTE = 'The names, times and sizes are made up to illustrate it.';
export const TITLE = 'Where this is going: saves for local models';

/** Where a slider stands as milliseconds into the story, whatever unit it counts in: it covers the whole story. */
export function storyMs(value: string, min: string | null | undefined, max: string | null | undefined): number {
  const from = Number(min ?? '0');
  return Math.round(((Number(value) - from) / (Number(max ?? '100') - from)) * STORY);
}

/** The story's clock in the markup: the first hh:mm a reader meets, since the picture starts with it. */
export function clockIn(markup: string): string {
  return /\b\d{2}:\d{2}\b/.exec(textIn(markup))?.[0] ?? 'no clock';
}

/** The values with each run of equal ones told once. */
export function changesOf(values: string[]): string[] {
  return values.filter((value, k) => k === 0 || value !== values[k - 1]);
}

/** What the screen shows after a frame; `ms` counts from the start of the run. */
export interface Reading {
  ms: number;
  /** Where the slider stands, in milliseconds into the story. */
  at: number;
  /** The slider's spoken value. */
  spoken: string;
  /** The text inside the page's live regions. */
  announced: string;
}

export interface State {
  at: number;
  spoken: string;
  button: string;
}

export interface Walkthrough {
  page: ModePage;
  state: () => State;
  /** "Play" or "Pause", as the button reads. */
  button: () => string;
  clock: () => string;
  /** Runs the clock on frame by frame. */
  run: (ms: number) => Promise<Reading[]>;
  /** Clicks the Play or Pause button. */
  pressPlay: () => Promise<void>;
  /** Drags the slider to a moment of the story. */
  drag: (ms: number) => Promise<void>;
  /** A key pressed with the focus on the slider or on the Play button. */
  key: (on: 'slider' | 'play', key: string) => Promise<void>;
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

const LIVE_REGION = new Set(['polite', 'assertive']);

async function mountStory(storage: StorageSetup, reduced: boolean, build: () => Promise<ReactElement>, data: Parameters<typeof openMode>[3]): Promise<Walkthrough> {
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

  const slider = (): FakeElement => sliderIn(page);
  const playButton = (): FakeElement => playButtonIn(page);
  const at = (): number => {
    const input = slider();
    return storyMs(input.value, input.getAttribute('min'), input.getAttribute('max'));
  };
  const spoken = (): string => slider().getAttribute('aria-valuetext') ?? '';
  const button = (): string => /\b(play|pause)\b/i.exec(playButton().textContent)?.[0] ?? '';
  const announced = (): string =>
    elementsIn(page.root)
      .filter((e) => LIVE_REGION.has(e.getAttribute('aria-live') ?? '') || e.getAttribute('role') === 'status')
      .map((e) => e.textContent)
      .join(' ');

  return {
    page,
    state: () => ({ at: at(), spoken: spoken(), button: button() }),
    button,
    clock: () => clockIn(page.markup()),
    run: (ms) => runFrames(ms, (k) => ({ ms: (k + 1) * FRAME, at: at(), spoken: spoken(), announced: announced() })),
    pressPlay: () => clickPlay(page),
    drag: async (ms) => {
      const input = slider();
      const min = Number(input.getAttribute('min') ?? '0');
      const max = Number(input.getAttribute('max') ?? '100');
      await dragSliderTo(input, min + (ms * (max - min)) / STORY);
    },
    key: (on, key) => pressKeyOn(on === 'slider' ? slider() : playButton(), key, on === 'slider'),
    setReduced: async (next) => {
      motion.set(next);
      await settle();
    },
    asked: () => asked,
  };
}

export interface StoryOptions {
  beat?: BeatId;
  storage?: StorageSetup;
  /** Whether the operating system asks for reduced motion when the page opens. */
  reduced?: boolean;
  /** Puts the Accessible mode switch on the page beside the screen. */
  withSwitch?: boolean;
}

/** The Concept screen alone, no query seeded. */
export function openConcept({ beat, storage = { kind: 'working' }, reduced = false, withSwitch = false }: StoryOptions = {}): Promise<Walkthrough> {
  return mountStory(
    storage,
    reduced,
    async () => {
      const { Concept } = await import('../ui/screens/Concept');
      const { DisplayModeSwitch } = await import('../ui/components/DisplayModeSwitch');
      const screen = createElement(Concept, beat === undefined ? {} : { beat });
      return withSwitch ? createElement(Fragment, null, createElement(DisplayModeSwitch), screen) : screen;
    },
    [],
  );
}

export interface ShellWalkthrough extends Walkthrough {
  /** Draws the Shell on another route, as a change of the fragment does. */
  go: (route: Route) => Promise<void>;
}

/** The Shell on a route, with every screen's data seeded. */
export async function openShell(start: Route): Promise<ShellWalkthrough> {
  const address: { set: (route: Route) => void } = { set: () => undefined };
  const story = await mountStory(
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
    ...story,
    go: async (route) => {
      address.set(route);
      await settle();
    },
  };
}
