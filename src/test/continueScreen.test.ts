import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import type { ContinueResponse } from '../server/app';
import { Continue } from '../ui/screens/Continue';
import { cardIn, cardsIn, COLD, ID, NOW, responseOf, UNPRICED, wakeOf, WARM, withClass } from './continueFixtures';
import { HOUR, SEC } from './jsonl';
import { MIN } from './replayFixtures';
import { hovers, popovers, renderSeeded, textIn } from './screens';
import { said } from './statementText';
import { attrOf } from './theme';

// The Continue screen as it is drawn: spec L1 Behaviour 46 (the toolbar and its chips) and 47 (a card), and spec
// e5-continue-screen Failure 32, 33 and 36. The screen is rendered over a seeded GET /api/continue, the clock pinned.
// Texts are read in lower case, as statementText.ts gives them.

afterEach(() => {
  vi.useRealTimers();
});

const COST = /\$\d|\d[KM]? tokens/;

function screenOf(response: ContinueResponse, now = NOW): string {
  return renderSeeded([[['continue'], response]], createElement(Continue), now);
}

const drawn = (session: ContinueSession, now = NOW): string => cardIn(screenOf(responseOf([session]), now));

/** `count` copies of the session, each with its own id. */
const copies = (session: ContinueSession, count: number, prefix: string): ContinueSession[] =>
  Array.from({ length: count }, (_, k) => ({ ...session, id: `${prefix}-${k}` }));

/** Where each marker first stands in the text, -1 for one that is missing. */
const places = (text: string, markers: RegExp[]): number[] => markers.map((marker) => text.search(marker));

const ascending = (numbers: number[]): number[] => [...numbers].sort((a, b) => a - b);

describe('above the cards', () => {
  /** 17 warm sessions, 6 cold ones, 3 idle ones and 2 archived ones. */
  const MIXED = [
    ...copies(WARM, 17, 'warm'),
    ...copies(COLD, 6, 'cold'),
    ...copies({ ...COLD, lastTs: NOW - 72 * HOUR, expiresAt: NOW - 71 * HOUR }, 3, 'idle'),
    ...copies({ ...COLD, marks: { droppedAt: NOW - HOUR } }, 2, 'archived'),
  ];

  function aboveCards(): string {
    const markup = screenOf(responseOf(MIXED));
    return markup.slice(0, markup.indexOf(cardIn(markup)));
  }

  // Spec L1 Behaviour 46: "one toolbar row with the client choice, the filter chips "Warm <n>", "Cold <n>", "Idle <n>" and "Archived <n>"".
  it('shows the client choice, then the chips with their counts', () => {
    const at = places(said(aboveCards()), [/\bterminal\b/, /\bwarm\s*17\b/, /\bcold\s*6\b/, /\bidle\s*3\b/, /\barchived\s*2\b/]);

    expect({ missing: at.filter((place) => place < 0), at }).toEqual({ missing: [], at: ascending(at) });
  });

  // Spec L1 Behaviour 1: the cost of a Cold return is worded "re-read".
  it('offers Most recent, Re-read cost and Context size in the sort control', () => {
    const select = /<select\b[^>]*>([\s\S]*?)<\/select>/.exec(aboveCards())?.[1] ?? '';

    expect([...select.matchAll(/<option\b[^>]*>([\s\S]*?)<\/option>/g)].map((m) => textIn(m[1] ?? ''))).toEqual(['Most recent', 'Re-read cost', 'Context size']);
  });
});

describe('a card', () => {
  // Spec L1 Behaviour 47: the name; the state chip; the large figure; the meta line "<project> / <model> / last active
  // <age>"; Reopen, whose Terminal form holds the resume command (Behaviour 42).
  it('shows its parts from top to bottom', () => {
    const text = said(drawn(COLD));

    const at = places(text, [/lens study/, /\bcold\b/, /\bre-reads 500k tokens\b/, /\borrery \/ model-quill \/ last active 26 h ago\b/, /claude --resume\b/]);
    expect({ missing: at.filter((place) => place < 0), at }).toEqual({ missing: [], at: ascending(at) });
  });

  const names: { name: string; session: ContinueSession; href: string }[] = [
    { name: 'Lens study', session: COLD, href: `#/sessions/${ID}` },
    { name: 'orrery', session: { ...COLD, title: null, startTs: null }, href: `#/sessions/${ID}` },
    { name: 'Spaced study', session: { ...COLD, id: 'a b', title: 'Spaced study' }, href: '#/sessions/a%20b' },
  ];

  it.each(names)('is named $name and links to its page', ({ name, session, href }) => {
    const heading = /<h3\b[^>]*>([\s\S]*?)<\/h3>/.exec(drawn(session))?.[1] ?? '';
    const link = /<a\b[^>]*>[\s\S]*?<\/a>/.exec(heading)?.[0] ?? '';

    expect({ href: attrOf(link, 'href'), text: said(link) }).toEqual({ href, text: name.toLowerCase() });
  });

  // Spec L1 Behaviour 46: a session idle for 2 days or more is under Idle, which is off, unless it is pinned.
  it('is drawn for a pinned session left 30 days ago', () => {
    const lastTs = NOW - 30 * 24 * HOUR;

    const cards = cardsIn(screenOf(responseOf([{ ...COLD, startTs: lastTs, lastTs, expiresAt: lastTs + HOUR, marks: { pinned: true } }])));

    expect(cards.map((card) => said(card).includes('last active 30 days ago'))).toEqual([true]);
  });

  // Spec L1 Behaviour 42: the code block holds the resume command, which is the one place for the id. Tags are taken out
  // with no space left, so a command drawn in several elements reads whole.
  it('shows its session id in its resume command and in no other text, popover or title', () => {
    const markup = screenOf(responseOf([COLD, { ...WARM, id: `${ID}-two` }]));

    const parts = markup.replace(/<[^>]*>/g, '').split(`claude --resume ${ID}`);
    expect({ cards: cardsIn(markup).length, commands: parts.length - 1, elsewhere: [...parts, ...hovers(markup)].filter((text) => text.includes(ID)) }).toEqual({
      cards: 2,
      commands: 2,
      elsewhere: [],
    });
  });
});

describe('the chip', () => {
  /** The chip's text, and whether a link is the chip, holds it or sits in it. */
  function chipOf(session: ContinueSession, now = NOW): { text: string; linked: boolean } {
    const card = drawn(session, now);
    const [chip = ''] = withClass(card, 'badge');
    const inLink = [...card.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].some((m) => m[0].includes(chip));
    return { text: said(chip), linked: inLink || /<a\b/.test(chip) };
  }

  // Ticket #94, spec L1 Behaviour 14: "Given a Warm session on Continue, when its chip is inspected, then it is not
  // a link and its text is "Warm"."
  it('reads Warm and is not a link', () => {
    expect(chipOf(WARM)).toEqual({ text: 'warm', linked: false });
  });

  it('reads cold one second after the window ends', () => {
    expect(chipOf(WARM, WARM.expiresAt + SEC).text).toBe('cold');
  });
});

describe('the large figure', () => {
  // Spec L1 Behaviour 47: "Reuses <T> tokens (<estimate>)", and "Re-reads <T> tokens (<estimate>)" when Cold. The numbers
  // are in the format of Behaviour 2, 3 and 5 and Failure 4, "500k" being 500K here. Behaviour 47 and 48 also say what a
  // card no longer holds: a "Cost breakdown" and the words "not saved".
  const rows: { name: string; session: ContinueSession; text: RegExp }[] = [
    { name: 'cold', session: COLD, text: /\bre-reads 500k tokens \(~\$30\)/ },
    { name: 'warm', session: WARM, text: /\breuses 500k tokens \(~\$1\.50\)/ },
    { name: 'cold, unpriced', session: UNPRICED, text: /\bre-reads 500k tokens \(no price\b[^)$]*\)/ },
  ];

  it.each(rows)('reads whole on a $name card', ({ session, text }) => {
    const card = drawn(session);

    expect({ figure: said(card).match(text) !== null, gone: textIn(card).match(/not saved|cost breakdown/gi) ?? [] }).toEqual({ figure: true, gone: [] });
  });

  it('shows no dollar figure on the card of a model with no price', () => {
    expect(textIn(drawn(UNPRICED))).not.toMatch(/\$\s?\d/);
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 6 and Failure 4: a tooltip holds the exact count, and the dollar range
// when low and high differ; no time, no parts of the context, no price. The fixtures' price is confirmed, so it has no range.

/**
 * The texts of the tooltips alone: the popovers that an aria-describedby names, which ties a figure's trigger to its
 * tooltip (Behaviour 7: the text is the accessible description). The popover of a card's overflow menu (Behaviour 13:
 * secondary actions) describes nothing and is left out.
 */
function tooltips(markup: string): string[] {
  const described = [...markup.matchAll(/\saria-describedby="([^"]*)"/g)].flatMap((m) => (m[1] ?? '').split(/\s+/));
  const tags = [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*\spopover(?=[\s=>/])[^>]*>/g)].map((m) => m[0]);
  const texts = popovers(markup);
  return tags.flatMap((tag, i) => (described.includes(attrOf(tag, 'id') ?? '') ? [texts[i] ?? ''] : []));
}

describe("a card's tooltips", () => {
  const cards: { name: string; session: ContinueSession }[] = [
    { name: 'a cold card', session: COLD },
    { name: 'a cold card of a 5-minute window', session: { ...COLD, window: '5m', expiresAt: COLD.lastTs + 5 * MIN } },
    { name: 'a warm card', session: WARM },
    { name: 'a card with no price', session: UNPRICED },
  ];

  it.each(cards)('hold the exact token count and nothing else on $name', ({ session }) => {
    expect([...new Set(tooltips(drawn(session)))]).toEqual(['500,000 tokens.']);
  });

  it('add the dollar range of a price that is not confirmed', () => {
    const wake = wakeOf(500_000, 1.5, 30);
    const cold = { point: 30, low: 24, high: 36 };

    expect(popovers(drawn({ ...COLD, wake: { ...wake, cold } }))).toContain('500,000 tokens. $24 to $36.');
  });
});

describe('a state with no cards', () => {
  it('says it is loading and shows no cost', () => {
    const markup = renderSeeded([], createElement(Continue), NOW);

    const line = textIn(/<p\b[^>]*\srole="status"[^>]*>([\s\S]*?)<\/p>/.exec(markup)?.[1] ?? '');
    expect({ said: line !== '', cost: COST.test(textIn(markup)) }).toEqual({ said: true, cost: false });
  });

  it('says Could not load with the reason and shows no cost', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
    await client.prefetchQuery({ queryKey: ['continue'], queryFn: () => Promise.reject(new Error('reason qx7')) });

    const text = textIn(renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(Continue))));

    expect({ said: text.includes('Could not load'), reason: text.includes('reason qx7'), cost: COST.test(text) }).toEqual({ said: true, reason: true, cost: false });
  });

  it('says No logs were found with the folder checked and shows no cost', () => {
    const text = textIn(screenOf({ logDir: '/logs/checked-here', found: false, sessions: [] }));

    expect({ said: text.includes('No logs were found'), folder: text.includes('/logs/checked-here'), cost: COST.test(text) }).toEqual({
      said: true,
      folder: true,
      cost: false,
    });
  });

  // Failure 33: "it says that a session appears once Claude Code has run one".
  it('says a session appears once Claude Code has run one', () => {
    const text = textIn(screenOf(responseOf([])));

    expect({ said: /\bappears?\b[^.]*\bonce Claude Code has run\b/i.test(text), noLogs: text.includes('No logs were found') }).toEqual({ said: true, noLogs: false });
  });
});
