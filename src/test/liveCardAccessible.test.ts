import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';
import { popovers } from './screens';
import { said } from './statementText';

// Spec e6-live-card Behaviour 7 and 15 (ticket #81): a Live card in Accessible, mounted on the fake page of
// displayModeRig.ts as accessibleMode.test.ts mounts one. The session waits since 10:50 UTC on a 1-hour window, its
// subagent run went cold at 10:05, and Claude Code's reading agrees. Text is lower case.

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
  it('has no fold', async () => {
    const page = await openCard();

    expect({ drawn: page.text().includes('reply by 11:50'), fold: page.markup().includes('<details') }).toEqual({ drawn: true, fold: false });
  });

  it.each([{ part: 'wake cost now' }, { part: 'switching model here now' }, { part: 'claude code says' }, ])('prints $part', async ({ part }) => {
    const page = await openCard();

    expect(page.text()).toContain(part);
  });

  // Behaviour 14 and 15: the cold run is today's folded line "N subagent runs cold"; its own name shows only after
  // "Show all N", which is a fold of its own and not the Details fold the Accessible card drops.
  it('prints the line of the cold subagent run', async () => {
    const page = await openCard();

    expect(page.text()).toMatch(/1 subagent runs? cold/);
  });

  it('prints the lead once', async () => {
    const page = await openCard();

    expect(page.text().split('reply by 11:50 to stay warm').length - 1).toBe(1);
  });

  // Spec ui-declutter Behaviour 10 and Failure 4 (ticket #93): the figure is printed in full in place of a tooltip, and
  // the fixture's price is confirmed, so one dollar figure is printed.
  it('prints the cost of the sentence in full, with no tooltip on the card', async () => {
    const page = await openCard();
    const cost = /after that the next message reads (.+?) from scratch/.exec(said(page.markup()))?.[1];

    expect({ cost, tooltips: popovers(page.markup()) }).toEqual({ cost: '100,000 tokens (~$0.60)', tooltips: [] });
  });
});
