import type { QueryKey } from '@tanstack/react-query';
import { buildLiveCards, type LiveCard } from '../core/live';
import type { ModelPrice, Money } from '../core/pricing';
import { replayHistory } from '../core/replay';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { ReplayResponse, SessionDetailResponse, SessionsResponse } from '../server/app';
import type { Route } from '../ui/lib/route';
import { COLD } from './continueFixtures';
import { weekOfHome } from './homeRig';
import { detailPath, getJson, HOUR, humanPrompt, jsonl, loadFixture, onlyId, SEC, T0 } from './jsonl';
import { ctxAt, liveReq } from './liveFixtures';
import { pricedRewrite } from './pricedMixFixtures';
import { MIN, PREFIX, PRICE, REPLAY_MODEL, req } from './replayFixtures';
import { served } from './servedReplay';
import { liveResponse, NOW } from './shellFixtures';
import { screenData } from './shellScreens';
import { brk } from './timeAxisRig';

// The example figure of spec ui-declutter-and-cache-actions, "423K tokens (~$1.06)" with the range $0.85 to $1.32,
// as a session, a live card and what each screen's API serves. Every price here is unverified, so every cost has a
// range (0.8x to 1.25x of its point) and its tooltip has both of its parts to show.

export const TOKENS = 423_152;
export const RANGED: Money = { point: 1.058, low: 0.85, high: 1.32 };
export const CONFIRMED: Money = { point: 1.058, low: 1.058, high: 1.058 };

const EXAMPLE_MODEL = 'model-example';

/** $1.25 per million input: 423,152 tokens written for 1 hour cost 1.05788, 0.846304 to 1.32235. */
const EXAMPLE_PRICE: ModelPrice = {
  inputPerM: 1.25,
  outputPerM: 6.25,
  write5mMult: 1.25,
  write1hMult: 2,
  readMult: 0.1,
  checked: '2026-11-30',
  verified: false,
};

/** A session waiting for the person, whose one request at `at` wrote 423,152 tokens to the 1-hour cache. */
export function exampleSession(at: number, id = 'sess-1'): SessionView {
  const text = jsonl(humanPrompt(at - SEC), liveReq('msg_1', at, { write1h: TOKENS, output: 0 }, 'end_turn', EXAMPLE_MODEL));
  return buildSession(id, 'proj-a', parseTranscript(text), [], { [EXAMPLE_MODEL]: EXAMPLE_PRICE }).view;
}

/** Its live card at `now`, titled, so that its name holds no start time. */
export function exampleCard(at: number, now: number, id = 'sess-1'): LiveCard {
  const [card] = buildLiveCards([exampleSession(at, id)], { [id]: now - MIN }, ctxAt(now));
  if (card === undefined) throw new Error('the example session is not live');
  return { ...card, title: `Example ${id}` };
}

export interface FigureScreens {
  data: [QueryKey, unknown][];
  /** The id of the one session in the list, for the route of its page. */
  sessionId: string;
}

/**
 * Every query the screens read, at shellFixtures.ts's NOW: two example cards on Live, a session with a rewrite, a
 * replay with a warm break and a cold one for What-if's histogram, a cold session on Continue and a cold return in Home's week. The caller removes the
 * temporary log folder and unstubs the globals.
 */
export async function figureScreens(): Promise<FigureScreens> {
  const loaded = await loadFixture(pricedRewrite);
  const sessionId = onlyId(loaded);
  const prices = { [REPLAY_MODEL]: { ...PRICE, verified: false } };
  const history = jsonl(req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 12 * MIN, { read: PREFIX }));
  const { view } = buildSession('sess-1', 'proj-a', parseTranscript(history), [], prices);
  const replay: ReplayResponse = {
    logDir: '/logs',
    found: true,
    replay: served({ ...replayHistory([view], prices), breaks: [brk(3), brk(90, { isColdReturn: true })], counts: { breaks: 2, sessions: 1 } }),
  };
  const wake = COLD.wake === null ? null : { ...COLD.wake, cold: { point: 30, low: 24, high: 36 } };
  const away = { ...COLD, startTs: NOW - 70 * HOUR, lastTs: NOW - 26 * HOUR, expiresAt: NOW - 25 * HOUR, wake };
  const week = weekOfHome({
    returns: 7,
    cold: 3,
    tokens: TOKENS,
    pricedTokens: TOKENS,
    extra: RANGED,
    costliest: { sessionId, title: 'Alpha study', project: 'proj-a', startTs: NOW - 48 * HOUR, at: NOW - 24 * HOUR, awayMs: 2 * HOUR, tokens: 120_000, extra: { point: 1.1, low: 1, high: 1.25 } },
  });
  const seeded = new Map<string, [QueryKey, unknown]>();
  const own: [QueryKey, unknown][] = [
    [['live'], liveResponse([exampleCard(T0, NOW, 'sess-a'), exampleCard(T0, NOW, 'sess-b')])],
    [['sessions'], await getJson<SessionsResponse>(loaded.app, '/api/sessions')],
    [['sessions', sessionId], await getJson<SessionDetailResponse>(loaded.app, detailPath(sessionId))],
    [['replay'], replay],
    [['continue'], { logDir: '/logs', found: true, sessions: [away] }],
    [['week'], week],
  ];
  for (const entry of [...(await screenData()), ...own]) seeded.set(JSON.stringify(entry[0]), entry);
  return { data: [...seeded.values()], sessionId };
}

/** The screens whose figures open tooltips; the concept's figures are examples and are read apart. */
export const FIGURE_SCREENS: { name: string; route: (sessionId: string) => Route }[] = [
  { name: 'Home', route: () => ({ name: 'home' }) },
  { name: 'Live', route: () => ({ name: 'live' }) },
  { name: 'Continue', route: () => ({ name: 'continue' }) },
  { name: 'All sessions', route: () => ({ name: 'sessions' }) },
  { name: 'a session', route: (id) => ({ name: 'session', id }) },
  { name: 'What-if', route: () => ({ name: 'replay' }) },
  { name: 'Settings', route: () => ({ name: 'settings' }) },
  { name: 'Guide', route: () => ({ name: 'guide' }) },
];
