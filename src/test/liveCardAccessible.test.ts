import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';
import { popovers } from './screens';
import { said, tableHeaded } from './statementText';

// Spec Behaviour 36 and 39 (ticket #98): a Live card in Accessible, which shows its Cost breakdown open, mounted on the
// fake page of displayModeRig.ts as accessibleMode.test.ts mounts one. The session waits since 10:50 UTC on a 1-hour
// window, its helper run went cold at 10:05, and Claude Code's reading agrees. Text is lower case.

const pages: ModePage[] = [];

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const LAST = T0 + 50 * MIN;
const NOW = LAST + 2 * MIN;

function waitingCard(): Card {
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', LAST, WAKE_1H, 'end_turn')], 'sess-1', [[liveReq('msg_a', T0, WAKE_5M, 'end_turn')]]);
  const [card] = buildLiveCards([view], { 'sess-1': NOW - MIN }, ctxAt(NOW));
  if (card === undefined) throw new Error('the fixture session is not live');
  return {
    ...card,
    runs: card.runs.map((run) => ({ ...run, task: { description: 'Read the old logs', agentType: 'explorer' } })),
    statusLine: {
      ttl: '1h',
      warm: true,
      expiresAt: LAST + HOUR,
      requests: 12,
      misses: 0,
      lastMissAt: null,
      lastMissCause: null,
      missCauses: [],
      at: LAST + MIN,
    },
  };
}

async function openCard(): Promise<ModePage> {
  const page = await openMode(
    { kind: 'working' },
    async () => {
      const { setDisplayMode } = await import('../ui/lib/displayMode');
      setDisplayMode('accessible');
      const { LiveCard } = await import('../ui/components/LiveCard');
      return createElement(LiveCard, { card: waitingCard() });
    },
    NOW,
  );
  pages.push(page);
  return page;
}

describe('a Live card in Accessible', () => {
  it('has no closed fold', async () => {
    const page = await openCard();

    expect({ drawn: page.text().includes('warm until 11:50.'), closed: /<details\b(?![^>]*\sopen[\s=>])/.test(page.markup()) }).toEqual({ drawn: true, closed: false });
  });

  it.each([{ part: 'reply now' }, { part: 'reply after 11:50' }, { part: 'switch model now' }])('prints $part', async ({ part }) => {
    const page = await openCard();

    expect(page.text()).toContain(part);
  });

  // Behaviour 39: the row is added only when Claude Code's own reading differs.
  it('prints no Claude Code says when its reading agrees', async () => {
    const page = await openCard();

    expect(page.text()).not.toContain('claude code says');
  });

  // Behaviour 39: the columns Helper, Tokens and Cache, the last reading Cold.
  it('prints the row of the cold helper run', async () => {
    const page = await openCard();
    const { rows } = tableHeaded(page.markup(), /^helper$/);

    expect(rows.map((row) => ({ named: (row[0] ?? '').includes('read the old logs'), cache: row.at(-1) }))).toEqual([{ named: true, cache: 'cold' }]);
  });

  it('prints the sentence once', async () => {
    const page = await openCard();

    expect(page.text().split('warm until 11:50').length - 1).toBe(1);
  });

  // Spec ui-declutter Behaviour 10 and Failure 4 (ticket #93): the figure is printed in full in place of a tooltip, and
  // the fixture's price is confirmed, so one dollar figure is printed.
  it('prints the cost of the sentence in full, with no tooltip on the card', async () => {
    const page = await openCard();
    const cost = /a late reply re-reads (.+?\))/.exec(said(page.markup()))?.[1];

    expect({ cost, tooltips: popovers(page.markup()) }).toEqual({ cost: '100,000 tokens (~$0.60)', tooltips: [] });
  });
});
