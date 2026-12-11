import { afterEach, describe, expect, it, vi } from 'vitest';
import { tokenTotal } from '../core/sessions';
import type { SessionsResponse } from '../server/app';
import { getJson, HOUR, humanPrompt, jsonl, loadFixture, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { sessionsMarkup } from './screens';
import { customTitle } from './titles';

// Spec Failure 55 (Addendum 2, fixes bug #7): a session with no requests shows its start as the time of
// its first timestamped entry, with 0 requests and 0 tokens. With no timestamped entry it shows
// "no requests" in place of a start time. It never shows the epoch (1/1/1970). A title entry carries no
// timestamp (bundle Externals), so it is first in each file without being the first timestamped entry.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const SESSION_ID = 'c0ffee12-empty';
const FILE = `proj-a/${SESSION_ID}.jsonl`;

/** Timestamped entries (two human prompts) but no request. */
const promptsOnly: Files = { [FILE]: jsonl(customTitle('Notes only', SESSION_ID), humanPrompt(T0), humanPrompt(T0 + 10 * SEC)) };

/** No timestamped entry at all: a title entry alone. */
const titleOnly: Files = { [FILE]: jsonl(customTitle('Untouched', SESSION_ID)) };

describe('GET /api/sessions', () => {
  it('starts a session with no request at its first timestamped entry with 0 requests and 0 tokens', async () => {
    const loaded = await loadFixture(promptsOnly);

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => ({ startTs: s.startTs, requests: s.requestCount, tokens: tokenTotal(s.inputs.tokens) }))).toEqual([
      { startTs: T0, requests: 0, tokens: 0 },
    ]);
  });

  it('gives a session with no timestamped entry no start time', async () => {
    const loaded = await loadFixture(titleOnly);

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => ({ startTs: s.startTs, requests: s.requestCount }))).toEqual([{ startTs: null, requests: 0 }]);
  });
});

describe('Sessions screen', () => {
  // Failure 55 quotes "no requests".
  it('shows no requests in place of the start of a session with no timestamped entry', async () => {
    const loaded = await loadFixture(titleOnly);

    expect(textOf(await sessionsMarkup(loaded, T0 + HOUR))).toContain('no requests');
  });

  const rows: { name: string; files: Files }[] = [
    { name: 'a session with timestamped entries but no request', files: promptsOnly },
    { name: 'a session with no timestamped entry', files: titleOnly },
  ];

  it.each(rows)('never shows 1970 for $name', async ({ files }) => {
    const loaded = await loadFixture(files);

    expect(textOf(await sessionsMarkup(loaded, T0 + HOUR))).not.toContain('1970');
  });
});
