import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { HOUR, humanPrompt, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';
import { popovers, renderSeeded } from './screens';
import { attrOf } from './theme';

// Ticket #25, criterion 1 (WCAG 4.1.2): the warmth meter's value text carries the reading its hover
// carries, "<n>% of the <window> window left; expires at <clock time>". The card's last request is at
// T0; half the window is left at T0 + 150 s for a 5-minute write and at T0 + 30 min for a 1-hour one.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function cardOf(usage: Usage, now: number): Card {
  const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, usage, 'end_turn')]);
  const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

function meterOf(markup: string): string {
  return /<[a-zA-Z][\w-]*\b[^>]*\srole="meter"[^>]*>/.exec(markup)?.[0] ?? '';
}

describe('meter value text', () => {
  const windows: { window: string; usage: Usage; now: number }[] = [
    { window: '5-minute', usage: WAKE_5M, now: T0 + 150 * SEC },
    { window: '1-hour', usage: WAKE_1H, now: T0 + HOUR / 2 },
  ];

  it.each(windows)('carries the hover reading of the $window window in the value text', ({ window, usage, now }) => {
    const markup = renderSeeded([], createElement(LiveCard, { card: cardOf(usage, now) }), now);

    const lead = `50% of the ${window} window left; expires at `;
    // Behaviour 16 (ticket #49): in Regular the meter's hover is a popover.
    const popover = popovers(markup).find((text) => text.includes(lead));
    const reading = popover === undefined ? `no popover holds "${lead}"` : popover.slice(popover.indexOf(lead));
    const valueText = attrOf(meterOf(markup), 'aria-valuetext') ?? '';
    expect({ lead: valueText.includes(lead), reading: valueText.includes(reading) }).toEqual({ lead: true, reading: true });
  });
});
