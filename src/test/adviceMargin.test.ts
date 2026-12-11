import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildGate, buildLiveCards, type LiveCard as Card } from '../core/live';
import type { Money } from '../core/pricing';
import { replayHistory, type PolicyId, type ReplayResult } from '../core/replay';
import type { ClosedAway } from '../core/replayCharts';
import { LiveCard } from '../ui/components/LiveCard';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { liveReq, liveSession, textOf, WAKE_1H } from './liveFixtures';
import { MIN, PREFIX, PRICES, req, session } from './replayFixtures';

// Spec Behaviour 50 (Addendum 2, replaces the test in 34): advice only when smart keep-warm's replayed
// point total is more than 5% below the cheapest point total of all 5-minute, all 1-hour and fixed
// 4.5-minute pings (smart total < 0.95 x cheapest), with at least 30 non-busy away gaps. The replay is
// a real one whose policy totals are set to the literals below (Ruling 1).

afterEach(() => {
  vi.useRealTimers();
});

const exact = (point: number): Money => ({ point, low: point, high: point });

function replayWith(totals: Partial<Record<PolicyId, Money>>): ReplayResult {
  const result = replayHistory([session([req('msg_1', T0, { write1h: PREFIX }), req('msg_2', T0 + 10 * MIN, { read: PREFIX })])], PRICES);
  return { ...result, policies: result.policies.map((p) => ({ ...p, total: totals[p.id] ?? p.total })) };
}

/** Forty closed non-busy away gaps, the history of the spec's example. */
function fortyNonBusy(): ClosedAway[] {
  return Array.from({ length: 40 }, (_, k) => ({ end: T0 + (k + 1) * HOUR, durationMs: (k + 1) * MIN, busy: false }));
}

// All 1-hour is the cheapest fixed policy at $2,000.00 unless a row says otherwise.
const FIXED = { actual: exact(2_300), all5m: exact(2_100), all1h: exact(2_000), fixedPings: exact(2_050) };

describe('buildGate advice margin', () => {
  const rows: { name: string; totals: Partial<Record<PolicyId, Money>>; advised: boolean }[] = [
    { name: 'smart keep-warm is $1,997.94 against a cheapest fixed $2,000.00', totals: { ...FIXED, smartKeepWarm: exact(1_997.94) }, advised: false },
    { name: 'smart keep-warm is $1,890.00 against a cheapest fixed $2,000.00', totals: { ...FIXED, smartKeepWarm: exact(1_890) }, advised: true },
    { name: 'smart keep-warm is $1,900.00, exactly 5% below a cheapest fixed $2,000.00', totals: { ...FIXED, smartKeepWarm: exact(1_900) }, advised: false },
    { name: 'smart keep-warm is $1,899.00, more than 5% below a cheapest fixed $2,000.00', totals: { ...FIXED, smartKeepWarm: exact(1_899) }, advised: true },
    {
      name: 'smart keep-warm is $1,950.00 when fixed pings are the cheapest at $2,000.00',
      totals: { actual: exact(2_300), all5m: exact(2_100), all1h: exact(2_200), fixedPings: exact(2_000), smartKeepWarm: exact(1_950) },
      advised: false,
    },
    {
      name: 'smart keep-warm is point $1,997.94 with a low end of $1,598.35',
      totals: { ...FIXED, smartKeepWarm: { point: 1_997.94, low: 1_598.35, high: 2_497.43 } },
      advised: false,
    },
  ];

  it.each(rows)('gives advice $advised when $name', ({ totals, advised }) => {
    const gate = buildGate(replayWith(totals), fortyNonBusy());

    expect(gate.advised).toBe(advised);
  });
});

const NOW = T0 + 2 * MIN;

/** A card waiting for the user two minutes after an end of turn, with the gate built from the replay. */
function waitingCard(smart: number): Card {
  const gate = buildGate(replayWith({ ...FIXED, smartKeepWarm: exact(smart) }), fortyNonBusy());
  const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);
  const [card] = buildLiveCards([view], { 'sess-1': NOW - MIN }, { now: NOW, gate: () => gate, notifyDue: {} });
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

function render(card: Card): string {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return textOf(renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(LiveCard, { card }))));
}

describe('LiveCard advice margin', () => {
  // Behaviour 50 quotes "calculator only" for the $1,997.94 example.
  it('labels the card calculator only when smart keep-warm is $1,997.94 against $2,000.00', () => {
    const text = render(waitingCard(1_997.94));

    expect(text).toContain('calculator only');
  });

  // Behaviour 33 quotes the two advice phrases; either is advice.
  it('gives advice on the card when smart keep-warm is $1,890.00 against $2,000.00', () => {
    const text = render(waitingCard(1_890));

    expect({
      calculatorOnly: text.includes('calculator only'),
      advice: text.includes('worth returning before') || text.includes('fine to let it cool'),
    }).toEqual({ calculatorOnly: false, advice: true });
  });
});
