import { mkdir, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard } from '../core/live';
import type { LiveSnapshot } from '../server/live';
import { startServer, type Running } from '../server/start';
import { assistant, fixtureDirs, humanPrompt, SEC, tempDir } from './jsonl';
import {
  appendLines,
  closeRigs,
  deadline,
  LIVE_NOW,
  liveOf,
  nextLive,
  openEvents,
  sendJson,
  sessionDirs,
  SESSION_ID,
  startRig,
  stopRig,
  waitingLines5m,
  workingLines,
  type LiveRig,
} from './liveFixtures';
import { MIN } from './replayFixtures';

// Spec cachewise-others Addendum 1, Behaviour 37 (POST /api/statusline keeps, for a known session, a report
// holding only ttl, warm, expires_at, requests, misses, last_miss_at, last_miss_cause, miss_causes and the
// arrival time; every other key is dropped; a report replaces the previous one, reaches open tabs with the
// live state, is dropped when the card leaves Live and forgotten on a restart; the route sits behind the same
// Host and Origin refusal as every other route), Behaviour 39 (the status line receipt: "kept" or "no such
// session"), Failure 44 (a field of the wrong type is absent), Failure 45 (an unknown session keeps no report;
// no usable session id changes nothing) and Failure 46 (over 16 KB: 413, nothing changes). prompt_cache times
// are epoch seconds (ledger Ruling S8). The clock is frozen at LIVE_NOW and runs on (Date only).

let running: Running | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await running?.close();
  running = undefined;
  await closeRigs();
});

/** A whole prompt_cache: 2026-12-08T13:00:00Z is 1,796,734,800 s; 12:00:30Z is 1,796,731,230 s. */
const PROMPT_CACHE = {
  ttl: '1h',
  warm: true,
  expires_at: 1_796_734_800,
  requests: 12,
  misses: 3,
  last_miss_at: 1_796_731_230,
  last_miss_cause: 'tools_changed',
  miss_causes: { tools_changed: 2, model_changed: 1 },
};

/** The report fields kept from PROMPT_CACHE, without the arrival time. */
const KEPT = {
  ttl: '1h',
  warm: true,
  expiresAt: Date.parse('2026-12-08T13:00:00.000Z'),
  requests: 12,
  misses: 3,
  lastMissAt: Date.parse('2026-12-08T12:00:30.000Z'),
  lastMissCause: 'tools_changed',
  missCauses: [
    { cause: 'tools_changed', count: 2 },
    { cause: 'model_changed', count: 1 },
  ],
};

function statusLineBody(sessionId: string, promptCache: unknown = PROMPT_CACHE): string {
  return JSON.stringify({ session_id: sessionId, prompt_cache: promptCache });
}

/** A log folder whose session sess-1 is live (a tool use two minutes ago, 1-hour window). */
async function liveRig(): Promise<LiveRig> {
  const last = LIVE_NOW - 2 * MIN;
  return startRig(await sessionDirs(last, ...workingLines(last)));
}

const postStatusLine = (rig: LiveRig, body: string) => sendJson(rig.app, 'POST', '/api/statusline', body);

function cardOf(cards: LiveCard[]): LiveCard {
  const card = cards.find((c) => c.sessionId === SESSION_ID);
  if (card === undefined) throw new Error('sess-1 has no live card');
  return card;
}

/** A JSON status line body of exactly `bytes` bytes (ASCII), naming sess-1, padded inside prompt_cache. */
function paddedBody(bytes: number): string {
  const bare = statusLineBody(SESSION_ID, { ...PROMPT_CACHE, pad: '' });
  return statusLineBody(SESSION_ID, { ...PROMPT_CACHE, pad: 'x'.repeat(bytes - bare.length) });
}

describe('POST /api/statusline', () => {
  it('answers 200 ok to a status line post for a known session', async () => {
    const rig = await liveRig();

    const response = await postStatusLine(rig, statusLineBody(SESSION_ID));

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({ status: 200, body: { ok: true } });
  });

  // Behaviour 37: only the listed fields and the time the report arrived.
  it('keeps only the listed fields of prompt_cache with times in ms', async () => {
    const rig = await liveRig();
    const before = Date.now();
    await postStatusLine(rig, statusLineBody(SESSION_ID, { ...PROMPT_CACHE, context_tokens: 999, model: 'model-w' }));
    const after = Date.now();

    const report = cardOf((await liveOf(rig.app)).cards).statusLine;

    const { at, ...kept } = report ?? { at: Number.NaN };
    expect({ kept, arrivedDuringThePost: at >= before && at <= after }).toEqual({ kept: KEPT, arrivedDuringThePost: true });
  });

  // Behaviour 37: "Every other prompt_cache key is dropped on arrival", seen in the JSON the tab receives.
  it('drops every other prompt_cache key on arrival', async () => {
    const rig = await liveRig();
    await postStatusLine(rig, statusLineBody(SESSION_ID, { ...PROMPT_CACHE, context_tokens: 999, cwd: '/work/my app' }));

    const response = await rig.app.request('/api/live');

    const body = (await response.json()) as { cards: { sessionId: string; statusLine: Record<string, unknown> | null }[] };
    const report = body.cards.find((c) => c.sessionId === SESSION_ID)?.statusLine ?? {};
    expect(Object.keys(report).sort()).toEqual(['at', 'expiresAt', 'lastMissAt', 'lastMissCause', 'missCauses', 'misses', 'requests', 'ttl', 'warm']);
  });

  // Failure 44: every field of the wrong type is treated as absent.
  it('keeps every field of the wrong type as not named', async () => {
    const rig = await liveRig();
    const wrong = { ttl: 5, warm: 'yes', expires_at: 'soon', requests: '12', misses: '3', last_miss_at: false, last_miss_cause: 7, miss_causes: 'tools_changed' };
    await postStatusLine(rig, statusLineBody(SESSION_ID, wrong));

    const report = cardOf((await liveOf(rig.app)).cards).statusLine;

    // The arrival time is asserted in "keeps only the listed fields"; here only the fields are the concept.
    expect(report).toEqual({
      ttl: null,
      warm: null,
      expiresAt: null,
      requests: null,
      misses: null,
      lastMissAt: null,
      lastMissCause: null,
      missCauses: [],
      at: expect.any(Number),
    });
  });

  // Behaviour 37: "A report replaces the session's previous one." The second report names no misses, so a
  // merge would keep the first one's count.
  it("replaces the session's report with the next post", async () => {
    const rig = await liveRig();
    await postStatusLine(rig, statusLineBody(SESSION_ID, { ...PROMPT_CACHE, ttl: '5m' }));
    const second = { ttl: '1h', warm: true, expires_at: 1_796_734_800 };
    await postStatusLine(rig, statusLineBody(SESSION_ID, second));

    const report = cardOf((await liveOf(rig.app)).cards).statusLine;

    expect({ ttl: report?.ttl, misses: report?.misses, lastMissCause: report?.lastMissCause }).toEqual({ ttl: '1h', misses: null, lastMissCause: null });
  });

  // Behaviour 39: the outcome "kept" when the session is known.
  it('records a kept status line receipt for a known session', async () => {
    const rig = await liveRig();
    const before = Date.now();
    await postStatusLine(rig, statusLineBody(SESSION_ID));
    const after = Date.now();

    const receipt = (await liveOf(rig.app)).receipts.statusLine;

    expect({
      sessionId: receipt?.sessionId,
      outcome: receipt?.outcome,
      arrivedDuringThePost: receipt !== null && receipt.at >= before && receipt.at <= after,
    }).toEqual({ sessionId: SESSION_ID, outcome: 'kept', arrivedDuringThePost: true });
  });

  // Failure 45: "A status line post for a session cachewise does not know is not kept as a report, and the
  // status line receipt records it as "no such session"."
  it('records no such session and keeps no report for an unknown session', async () => {
    const rig = await liveRig();
    await postStatusLine(rig, statusLineBody('no-such-session'));

    const body = await liveOf(rig.app);

    expect({
      receipt: { sessionId: body.receipts.statusLine?.sessionId, outcome: body.receipts.statusLine?.outcome },
      reports: body.cards.map((c) => c.statusLine),
    }).toEqual({ receipt: { sessionId: 'no-such-session', outcome: 'no such session' }, reports: [null] });
  });

  // Failure 45: "A post with no usable session id (missing, or not letters, digits, `_` and `-`) changes
  // nothing." Ledger Ruling S4: an empty id is not usable.
  const unusable: { name: string; body: string }[] = [
    { name: 'no session_id key', body: JSON.stringify({ prompt_cache: PROMPT_CACHE }) },
    { name: 'a null session_id', body: JSON.stringify({ session_id: null, prompt_cache: PROMPT_CACHE }) },
    { name: 'a numeric session_id', body: JSON.stringify({ session_id: 42, prompt_cache: PROMPT_CACHE }) },
    { name: 'an empty session_id', body: statusLineBody('') },
    { name: 'a session_id holding a space', body: statusLineBody('sess 1') },
    { name: 'a session_id holding a slash', body: statusLineBody('sess/1') },
    { name: 'a body that is not JSON', body: 'not json{' },
    { name: 'an array body', body: '[]' },
  ];

  it.each(unusable)('changes nothing for a status line post with $name', async ({ body }) => {
    const rig = await liveRig();
    await postStatusLine(rig, body);

    const live = await liveOf(rig.app);

    expect({ receipt: live.receipts.statusLine, reports: live.cards.map((c) => c.statusLine) }).toEqual({ receipt: null, reports: [null] });
  });

  // Behaviour 37: the report "reaches open tabs with the live state".
  it('pushes the status line report to an open tab with the live state', async () => {
    const rig = await liveRig();
    const events = await openEvents(rig.app);
    const pushed = events.next((e) => e.event === 'live' && (JSON.parse(e.data) as LiveSnapshot).cards.some((c) => c.statusLine !== null));

    await postStatusLine(rig, statusLineBody(SESSION_ID));
    const event = await deadline(2_000, pushed, 'the live event after a status line post');

    const report = cardOf((JSON.parse(event.data) as LiveSnapshot).cards).statusLine;
    expect({ ttl: report?.ttl, expiresAt: report?.expiresAt, misses: report?.misses }).toEqual({
      ttl: '1h',
      expiresAt: Date.parse('2026-12-08T13:00:00.000Z'),
      misses: 3,
    });
  });

  // Behaviour 37: "is dropped when the session's card leaves Live". Ledger Ruling S7: the 5-minute card leaves
  // Live once its transcript has gone unchanged past its window; the drop is seen when a new turn brings the
  // session back.
  it("drops the report once the session's card has left Live", async () => {
    const end = LIVE_NOW - 4 * MIN;
    const rig = await startRig(await sessionDirs(end, ...waitingLines5m(end)));
    await postStatusLine(rig, statusLineBody(SESSION_ID));
    const back = LIVE_NOW + 2 * MIN;
    vi.setSystemTime(back);
    await liveOf(rig.app);
    const returned = nextLive(rig.live, (s) => s.cards.some((c) => c.sessionId === SESSION_ID && c.lastTs === back));

    await appendLines(rig, back, humanPrompt(back - 5 * SEC), assistant({ id: 'msg_again', at: back, stop: 'end_turn', usage: { write5m: 100_000 } }));
    const snapshot = await deadline(5_000, returned, 'the card after the session came back');

    expect(cardOf(snapshot.cards).statusLine).toBeNull();
  }, 15_000);

  // Behaviour 37: "A restart forgets every report."
  it('forgets the status line report after a restart', async () => {
    const rig = await liveRig();
    await postStatusLine(rig, statusLineBody(SESSION_ID));
    stopRig(rig);
    const restarted = await startRig(rig);

    const live = await liveOf(restarted.app);

    expect({ report: cardOf(live.cards).statusLine, receipt: live.receipts.statusLine }).toEqual({ report: null, receipt: null });
  });
});

describe('POST /api/statusline body size', () => {
  // Failure 46: "A body over 16 KB on /api/statusline or /api/hook gets status 413"; the bundle's answer shape.
  it('answers 413 body too large to a status line body of 16,385 bytes', async () => {
    const rig = await liveRig();

    const response = await postStatusLine(rig, paddedBody(16_385));

    expect({ status: response.status, body: (await response.json()) as unknown }).toEqual({ status: 413, body: { error: 'body too large' } });
  });

  // Failure 46: "... and changes nothing (no report, no receipt, no re-read)."
  it('records nothing for a status line body of 16,385 bytes', async () => {
    const rig = await liveRig();
    await postStatusLine(rig, paddedBody(16_385));

    const live = await liveOf(rig.app);

    expect({ receipt: live.receipts.statusLine, report: cardOf(live.cards).statusLine }).toEqual({ receipt: null, report: null });
  });

  it('accepts a status line body of 16,000 bytes', async () => {
    const rig = await liveRig();

    const response = await postStatusLine(rig, paddedBody(16_000));

    const live = await liveOf(rig.app);
    expect({ status: response.status, outcome: live.receipts.statusLine?.outcome }).toEqual({ status: 200, outcome: 'kept' });
  });
});

/** Sends one request to the running server over node:http, which sends the Host header named here. */
function send(port: number, host: string, origin: string | undefined, body: string): Promise<number> {
  const headers: Record<string, string> = { Host: host, Connection: 'close', 'Content-Type': 'application/json' };
  if (origin !== undefined) headers['Origin'] = origin;
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/api/statusline', headers, agent: false }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body);
  });
}

describe('POST /api/statusline from a foreign page', () => {
  // Behaviour 37: "The route sits behind the same Host and Origin refusal as every other route", which
  // refuses with 403 (foreignRequests.test.ts).
  const foreign: { name: string; host: (port: number) => string; origin?: string }[] = [
    { name: "a foreign Host on the server's port", host: (port) => `evil.example:${port}` },
    { name: 'a foreign Origin and Host 127.0.0.1', host: (port) => `127.0.0.1:${port}`, origin: 'http://evil.example' },
  ];

  it.each(foreign)('refuses a status line POST with $name', async ({ host, origin }) => {
    const dirs = await fixtureDirs({});
    const uiDir = join(await tempDir(), 'ui');
    await mkdir(uiDir, { recursive: true });
    await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>cachewise</title>');
    running = await startServer({ port: 0, ...dirs }, uiDir);

    const status = await send(running.port, host(running.port), origin, statusLineBody(SESSION_ID));

    expect(status).toBe(403);
  });
});
