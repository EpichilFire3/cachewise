import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import type { StatusLineReport } from '../core/statusLine';
import { LiveCard } from '../ui/components/LiveCard';
import { Shell } from '../ui/Shell';
import { Live } from '../ui/screens/Live';
import { humanPrompt, SEC, T0 } from './jsonl';
import { headings } from './homeRig';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { live, liveResponse, NOW, WAITING } from './shellFixtures';
import { said } from './statementText';
import { buttonsIn } from './theme';

// Spec e6-live-card Behaviour 18, 20, 26, 29, Failure 38, 39 and 41 (ticket #82): the Live screen drawing the group
// "Just went cold", the panel "No live session" and the notify fuse, and the rail beside them. Live and the shell
// are rendered over a seeded live response, the clock pinned. WAITING (shellFixtures.ts) waits since T0 on a
// 1-hour window, which ends at T0 + 60 min. Text is lower case.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** A minute after WAITING's window ended. */
const AT = T0 + 61 * MIN;

/** Juliet went cold at T0 + 60 min, as the just-cold list holds it. */
const JULIET: Card = { ...live('cold-j', 'Juliet'), state: 'cold' };

/** Kilo waits since T0 + 50 min on a 1-hour window: warm at AT. */
const KILO: Card = (() => {
  const at = T0 + 50 * MIN;
  const view = liveSession([humanPrompt(at - SEC), liveReq('msg_k', at, WAKE_1H, 'end_turn')], 'warm-k');
  const [card] = buildLiveCards([view], { 'warm-k': at }, ctxAt(at + MIN));
  if (card === undefined) throw new Error('the fixture session is not live');
  return { ...card, title: 'Kilo' };
})();

function liveMarkup(cards: Card[], justCold: Card[], madeAt: number, now: number): string {
  return withoutPopovers(renderSeeded([[['live'], { ...liveResponse(cards, justCold), now: madeAt }]], createElement(Live), now));
}

const headed = (markup: string, text: string): boolean => headings(markup).some((h) => h.text === text);

/** The markup from the group's heading on. */
function fromGroup(markup: string): string {
  const at = headings(markup).find((h) => h.text === 'just went cold')?.from ?? markup.length;
  return markup.slice(at);
}

describe('the group Just went cold', () => {
  it('is headed Just went cold', () => {
    expect(headed(liveMarkup([KILO], [JULIET], AT, AT), 'just went cold')).toBe(true);
  });

  // Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 90: "its heading and its cards, with no sentence between them".
  it('has no text between its heading and its first card', () => {
    const card = said(renderSeeded([[['live'], { ...liveResponse([KILO], [JULIET]), now: AT }]], createElement(LiveCard, { card: JULIET }), AT));
    const group = said(fromGroup(liveMarkup([KILO], [JULIET], AT, AT)));

    expect({ card: card.includes('juliet'), between: group.slice(0, group.indexOf(card)).trim() }).toEqual({ card: true, between: 'just went cold' });
  });

  it('is absent with no card in it', () => {
    expect(headed(liveMarkup([KILO], [], AT, AT), 'just went cold')).toBe(false);
  });

  it('draws a just-cold card under the heading and a live card above it', () => {
    const text = said(liveMarkup([KILO], [JULIET], AT, AT));
    const at = { kilo: text.indexOf('kilo'), heading: text.indexOf('just went cold'), juliet: text.indexOf('juliet') };

    expect({ kiloAbove: at.kilo >= 0 && at.kilo < at.heading, julietUnder: at.heading >= 0 && at.juliet > at.heading }).toEqual({ kiloAbove: true, julietUnder: true });
  });

  // Failure 41: no live region is added for a card that moves to the group. Behaviour 38 (ticket #98) puts Reopen, with its
  // copy button, on a Warm card and a Cold one, so the group is compared with the same card while it was warm.
  it('adds no live region to those the card had while warm', () => {
    const regions = (markup: string): string[] => markup.match(/\saria-live="[^"]*"|\srole="(?:status|alert|log)"/g) ?? [];
    const warm = withoutPopovers(renderSeeded([], createElement(LiveCard, { card: live('cold-j', 'Juliet') }), NOW));
    const group = fromGroup(liveMarkup([KILO], [JULIET], AT, AT));
    const end = headings(group).find((h) => h.text === 'across your sessions')?.from ?? group.length;

    expect(regions(group.slice(0, end))).toEqual(regions(warm));
  });
});

describe('the panel No live session', () => {
  it('says what Live shows and where to go', () => {
    expect(said(liveMarkup([], [JULIET], AT, AT))).toContain(
      'nothing is running now. pick up a past session on continue, or see what your breaks cost on home. a card appears here while a claude code session is working or its cache is warm.',
    );
  });

  it('is followed by the group when it has a card', () => {
    const all = headings(liveMarkup([], [JULIET], AT, AT)).map((h) => h.text);

    expect({ panel: all.indexOf('no live session') >= 0, before: all.indexOf('no live session') < all.indexOf('just went cold') }).toEqual({ panel: true, before: true });
  });

  // Behaviour 29: "No live card" means that no card is drawn above the group. The server's list, made a minute before
  // the window ended, still holds WAITING; the tab draws it in the group.
  it('shows when the only live card is drawn in the group', () => {
    expect(headed(liveMarkup([WAITING], [], T0 + 59 * MIN, AT), 'no live session')).toBe(true);
  });
});

describe('the fuse', () => {
  // WAITING's last request was at T0 (10:00 UTC); the notify is due at T0 + 8 min, so T0 + 4 min is halfway.
  const DUE = T0 + 8 * MIN;

  // Behaviour 37 (ticket #98): "Warning at <HH:MM>", the fuse and Cancel.
  it('says Warning at 10:08 halfway to the notify', () => {
    expect(said(liveMarkup([{ ...WAITING, notifyDue: DUE }], [], T0 + 4 * MIN, T0 + 4 * MIN))).toContain('warning at 10:08');
  });

  const gone: { name: string; notifyDue: number; now: number }[] = [
    { name: 'at the notify time', notifyDue: DUE, now: DUE },
    { name: 'after the notify time', notifyDue: DUE, now: DUE + MIN },
    // Failure 39.
    { name: 'for a notify due at the last request', notifyDue: T0, now: T0 + 4 * MIN },
  ];

  it.each(gone)('draws no line, words or Cancel $name', ({ notifyDue, now }) => {
    const markup = liveMarkup([{ ...WAITING, notifyDue }], [], now, now);

    expect({ words: said(markup).includes('warning at'), cancel: buttonsIn(markup).some((b) => said(b.inner) === 'cancel') }).toEqual({ words: false, cancel: false });
  });

  // Behaviour 37 and 39 (ticket #98): the warning row, and a "Claude Code says" row when the readings differ. No spec line
  // orders the two. A 5-minute reading against the card's 1-hour window differs.
  it('shows the warning beside a reading that differs', () => {
    const statusLine: StatusLineReport = {
      ttl: '5m',
      warm: true,
      expiresAt: T0 + 60 * MIN,
      requests: 12,
      misses: 3,
      lastMissAt: T0 + 30 * SEC,
      lastMissCause: 'tools_changed',
      missCauses: [{ cause: 'tools_changed', count: 3 }],
      at: T0 + MIN,
    };
    const text = said(liveMarkup([{ ...WAITING, notifyDue: DUE, statusLine }], [], T0 + 4 * MIN, T0 + 4 * MIN));

    expect(['warning at 10:08', 'claude code says'].filter((words) => !text.includes(words))).toEqual([]);
  });
});

describe('the exposure sum', () => {
  // Failure 38 and 33: a session that stopped counting as live a moment before its window ended is warm and in the
  // just-cold list only; the exposure sum reads the live list.
  it('leaves out a warm session that is in the just-cold list only', () => {
    expect(said(liveMarkup([], [WAITING], NOW, NOW))).toContain('no warm sessions');
  });
});

describe('the rail Live now', () => {
  const MIKE = live('rail-m', 'Mike');
  const rows: { name: string; cards: Card[]; justCold: Card[]; named: boolean }[] = [
    { name: 'a session in the live list', cards: [MIKE], justCold: [], named: true },
    { name: 'no session that is in the just-cold list only', cards: [], justCold: [MIKE], named: false },
  ];

  it.each(rows)('names $name', ({ cards, justCold, named }) => {
    const markup = renderSeeded([[['live'], liveResponse(cards, justCold)]], createElement(Shell, { route: { name: 'replay' } }), NOW);

    expect(said(markup).includes('mike')).toBe(named);
  });
});
