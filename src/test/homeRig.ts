import { createElement } from 'react';
import { vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import { replayHistory } from '../core/replay';
import { buildSession } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { Week } from '../core/week';
import type { ReplayResponse, WeekResponse } from '../server/app';
import { settle } from './detailsRig';
import { clickPlay, dragSliderTo, fakeClockAndFrames, playButtonIn, pressKeyOn, runFrames, sliderIn, stubMotion } from './conceptRig';
import { type ModePage, openMode, type StorageSetup } from './displayModeRig';
import { jsonl, T0, type Usage } from './jsonl';
import { PREFIX, PRICE, REPLAY_MODEL, req } from './replayFixtures';
import { NOW } from './shellFixtures';

// Home, or the Guide's How it works, on the fake page of displayModeRig.ts over a stand-in server that answers
// GET /api/week and GET /api/replay, fails them, or never answers. Faked at their boundaries besides: the clock,
// the frame callback and matchMedia. The caller unmounts its pages, then calls restoreStorage, unstubs the
// globals and restores real timers in its own afterEach.

/** $8 per million: the 100,000-token prefix reads for $0.08 and is written for $1.00 (5 minutes) or $1.60 (1 hour). */
const SLIDER_PRICES: PriceFile = { [REPLAY_MODEL]: { ...PRICE, inputPerM: 8 } };

export const LOG_DIR = '/logs/checked-here';

/** GET /api/replay over one request with the usage, priced unless `prices` leaves its model out. */
export function replayOf(usage: Usage = { write5m: PREFIX }, prices: PriceFile = SLIDER_PRICES): ReplayResponse {
  const { view } = buildSession('sess-1', 'proj-a', parseTranscript(jsonl(req('msg_1', T0, usage))), [], prices);
  return { logDir: LOG_DIR, found: true, replay: replayHistory([view], prices), hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } } };
}

/** The same request with no price for its model, so the example numbers show: $0.05 read, $1.00 written, 1 hour. */
export const unpricedReplay = (): ReplayResponse => replayOf({ write5m: PREFIX }, {});

/** GET /api/week: two sessions and no return, with the fields given. */
export function weekOfHome(week: Partial<Week> = {}, found = true): WeekResponse {
  return {
    logDir: LOG_DIR,
    found,
    week: { from: NOW - 604_800_000, to: NOW, sessions: 2, returns: 0, cold: 0, tokens: 0, pricedTokens: 0, extra: { point: 0, low: 0, high: 0 }, unpriced: 0, costliest: null, ...week },
  };
}

type Answer<T> = T | 'fails' | 'waits';

export interface HomeOptions {
  screen?: 'home' | 'how it works';
  replay?: Answer<ReplayResponse>;
  week?: Answer<WeekResponse>;
  storage?: StorageSetup;
  /** Whether the operating system asks for reduced motion. */
  reduced?: boolean;
}

export interface HomePage {
  page: ModePage;
  minutes: () => number;
  /** "Play" or "Pause", as the button reads. */
  button: () => string;
  dragTo: (minutes: number) => Promise<void>;
  /** A key pressed with the focus on the slider. */
  key: (key: string) => Promise<void>;
  pressPlay: () => Promise<void>;
  /** Runs the clock on frame by frame and returns where the slider stood after each. */
  run: (ms: number) => Promise<number[]>;
}

function answerOf(answer: Answer<unknown>): Promise<Response> {
  if (answer === 'waits') return new Promise(() => undefined);
  if (answer === 'fails') return Promise.resolve(Response.json({ error: 'qx7' }, { status: 500 }));
  return Promise.resolve(Response.json(answer));
}

export async function openHome({ screen = 'home', replay = replayOf(), week = weekOfHome(), storage = { kind: 'working' }, reduced = false }: HomeOptions = {}): Promise<HomePage> {
  const page = await openMode(
    storage,
    async () => {
      fakeClockAndFrames();
      vi.stubGlobal('fetch', (input: unknown) => {
        const path = String(input);
        if (path.endsWith('/api/week')) return answerOf(week);
        if (path.endsWith('/api/replay')) return answerOf(replay);
        return Promise.reject(new Error(`the stand-in server has no answer for ${path}`));
      });
      stubMotion(reduced);
      if (screen === 'home') return createElement((await import('../ui/screens/Home')).Home);
      return createElement((await import('../ui/screens/HowItWorks')).HowItWorks);
    },
    NOW,
  );

  // An answer passes through the faked clock: React Query tells its readers on a timeout of 0.
  for (let turn = 0; turn < 5; turn++) {
    await vi.advanceTimersByTimeAsync(1);
    await settle();
  }

  const minutes = (): number => Number(sliderIn(page).value);

  return {
    page,
    minutes,
    button: () => /\b(play|pause)\b/i.exec(playButtonIn(page).textContent)?.[0] ?? '',
    dragTo: (to) => dragSliderTo(sliderIn(page), to),
    key: (key) => pressKeyOn(sliderIn(page), key, true),
    pressPlay: () => clickPlay(page),
    run: (ms) => runFrames(ms, minutes),
  };
}
