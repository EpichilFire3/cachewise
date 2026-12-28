import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionsResponse } from '../server/app';
import { Sessions } from '../ui/screens/Sessions';
import { mount, type Page } from './detailsRig';
import { getJson, HOUR, jsonl, loadFixture, removeTempDirs, T0, type Files } from './jsonl';
import { PRICED, requestLine } from './rewriteTotalsFixtures';
import { customTitle } from './titles';

// Spec e2-tokens-first Behaviour 8: the cost column sorts by cost. Its heading no longer says "at API prices"
// (spec ui-declutter-and-cache-actions Behaviour 8). The direction of the first press is not stated, so the test
// asserts the session that sits between the others in either direction.

const pages: Page[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

/**
 * Costs on claude-sonnet-5-5: mike 2,000 input tokens, 0.004; alpha 100,000 read, 0.01; zulu 10,000 output, 0.1.
 * Only by cost is alpha in the middle: it has the most tokens, the earliest start and the first title.
 */
const threeSessions: Files = {
  'proj-a/sess-a.jsonl': jsonl(customTitle('Alpha', 'sess-a'), requestLine('msg_a', T0, { read: 100_000 }, PRICED)),
  'proj-a/sess-m.jsonl': jsonl(customTitle('Mike', 'sess-m'), requestLine('msg_m', T0 + HOUR, { input: 2_000 }, PRICED)),
  'proj-a/sess-z.jsonl': jsonl(customTitle('Zulu', 'sess-z'), requestLine('msg_z', T0 + 2 * HOUR, { output: 10_000 }, PRICED)),
};

describe('Sessions cost heading', () => {
  it('sorts by cost when the Cost heading is pressed', async () => {
    const sessions = await getJson<SessionsResponse>((await loadFixture(threeSessions)).app, '/api/sessions');
    const page = await mount(createElement(Sessions, { onOpen: () => undefined }), T0 + 6 * HOUR, [[['sessions'], sessions]]);
    pages.push(page);

    await page.press('cost');

    const text = page.tables()[0]?.text ?? '';
    const order = ['alpha', 'mike', 'zulu'].sort((a, b) => text.indexOf(a) - text.indexOf(b));
    expect({ listed: order.filter((title) => text.includes(title)).length, middle: order[1] }).toEqual({ listed: 3, middle: 'alpha' });
  });
});
