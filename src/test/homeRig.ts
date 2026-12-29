import { createElement } from 'react';
import { vi } from 'vitest';
import type { PriceFile } from '../core/pricing';
import { replayHistory } from '../core/replay';
import { buildSession } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { Week } from '../core/week';
import type { ReplayResponse, WeekResponse } from '../server/app';
import { settle } from './detailsRig';
import { fakeClockAndFrames } from './conceptRig';
import { type ModePage, openMode } from './displayModeRig';
import { jsonl, T0, type Usage } from './jsonl';
import { PREFIX, PRICE, REPLAY_MODEL, req } from './replayFixtures';
import { served } from './servedReplay';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Home on the fake page of displayModeRig.ts over a stand-in server that answers GET /api/week and GET /api/replay,
// fails them, or never answers, and answers GET /api/live with nothing connected. Faked at their boundaries besides:
// the clock and the frame callback. The caller unmounts its pages, then calls restoreStorage, unstubs the globals and
// restores real timers in its own afterEach.

/** $8 per million: the 100,000-token prefix reads for $0.08 and is written for $1.00 (5 minutes) or $1.60 (1 hour). */
const HOME_PRICES: PriceFile = { [REPLAY_MODEL]: { ...PRICE, inputPerM: 8 } };

const LOG_DIR = '/logs/checked-here';

/** Spec ui-declutter-and-cache-actions Behaviour 27: Home's title, why and definition, lower case as statementText.ts reads text. */
export const HOME_TITLE = "keep your agent's memory warm";
export const WHY =
  'an ai agent re-reads your whole conversation before every reply. ' +
  'a cache lets it skip what it has already read, so replies start sooner and cost a fraction. ' +
  'know when the cache runs out and you save time and money on every message.';
export const DEFINITION =
  "cache: the model's short-term memory of your conversation. it lasts 5 minutes or 1 hour after the last message. reply in time and nothing is re-read.";

export const WARM_OR_COLD = 'warm or cold';
export const LAST_WEEK = 'your last 7 days';
/** Home's section headings, in order. */
export const SECTIONS = [HOME_TITLE, WARM_OR_COLD, LAST_WEEK];

export interface Heading {
  level: string;
  text: string;
  from: number;
  to: number;
}

/** Every heading in the markup, with its level, its lower-case text and where it starts and ends. */
export function headings(markup: string): Heading[] {
  return [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({
    level: m[1] ?? '',
    text: said(m[2] ?? ''),
    from: m.index ?? 0,
    to: (m.index ?? 0) + m[0].length,
  }));
}

/** Home's section headings, in document order. */
export const sectionHeadings = (markup: string): Heading[] => headings(markup).filter((h) => SECTIONS.includes(h.text));

/** The markup between a section's heading and the next section's. */
export function sectionMarkup(markup: string, name: string): string {
  const all = sectionHeadings(markup);
  const at = all.findIndex((h) => h.text === name);
  const found = all[at];
  if (found === undefined) throw new Error(`Home has no section headed "${name}"`);
  return markup.slice(found.to, all[at + 1]?.from ?? markup.length);
}

/** GET /api/replay over one request with the usage, priced unless `prices` leaves its model out. */
export function replayOf(usage: Usage = { write5m: PREFIX }, prices: PriceFile = HOME_PRICES): ReplayResponse {
  const { view } = buildSession('sess-1', 'proj-a', parseTranscript(jsonl(req('msg_1', T0, usage))), [], prices);
  return { logDir: LOG_DIR, found: true, replay: served(replayHistory([view], prices)) };
}

/** GET /api/replay over an empty log folder, so the example numbers show: $0.05 read, $1.00 written, 1 hour. */
export const noLogsReplay = (): ReplayResponse => ({ logDir: LOG_DIR, found: false, replay: served(replayHistory([], {})) });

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
  replay?: Answer<ReplayResponse>;
  week?: Answer<WeekResponse>;
}

function answerOf(answer: Answer<unknown>): Promise<Response> {
  if (answer === 'waits') return new Promise(() => undefined);
  if (answer === 'fails') return Promise.resolve(Response.json({ error: 'qx7' }, { status: 500 }));
  return Promise.resolve(Response.json(answer));
}

export async function openHome({ replay = replayOf(), week = weekOfHome() }: HomeOptions = {}): Promise<ModePage> {
  const page = await openMode(
    { kind: 'working' },
    async () => {
      fakeClockAndFrames();
      vi.stubGlobal('fetch', (input: unknown) => {
        const path = String(input);
        if (path.endsWith('/api/week')) return answerOf(week);
        if (path.endsWith('/api/replay')) return answerOf(replay);
        if (path.endsWith('/api/live')) return answerOf(liveResponse([]));
        return Promise.reject(new Error(`the stand-in server has no answer for ${path}`));
      });
      return createElement((await import('../ui/screens/Home')).Home);
    },
    NOW,
  );

  // An answer passes through the faked clock: React Query tells its readers on a timeout of 0.
  for (let turn = 0; turn < 5; turn++) {
    await vi.advanceTimersByTimeAsync(1);
    await settle();
  }
  return page;
}
