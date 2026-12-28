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

// Ticket #75, the Continue screen as it is drawn: spec e5-continue-screen Behaviour 4 (the panel), 5 and 8 to 15
// (a card), Failure 32, 33 and 36, and the constraint that a session id is in no visible text, popover or title.
// The screen is rendered over a seeded GET /api/continue, the clock pinned. Texts are read in lower case, as
// statementText.ts gives them; continueModel.test.ts reads the wake sentence letter for letter.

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

describe('the first panel', () => {
  /** 17 warm sessions and 6 cold ones. */
  const MIXED = [...copies(WARM, 17, 'warm'), ...copies(COLD, 6, 'cold')];

  function firstPanel(): string {
    const markup = screenOf(responseOf(MIXED));
    const [panel] = withClass(markup.slice(0, markup.indexOf('<article')), 'panel');
    if (panel === undefined) throw new Error('no panel stands before the first card');
    return panel;
  }

  it('explains warm, cold and wake, then counts, then sorts, then links to All sessions', () => {
    const text = said(firstPanel());

    const explained = places(text, [/\bwarm\b/, /\bcold\b/, /\bwak(?:e|es|ing)\b/]);
    const rest = [text.search(/\b23\b/), text.indexOf('sort by'), text.lastIndexOf('all sessions')];
    const order = [Math.max(...explained), ...rest];
    expect({ missing: [...explained, ...rest].filter((at) => at < 0), order }).toEqual({ missing: [], order: ascending(order) });
  });

  it('links to All sessions', () => {
    const links = [...firstPanel().matchAll(/<a\b[^>]*>/g)].map((m) => attrOf(m[0], 'href'));

    expect(links).toContain('#/sessions');
  });

  it('counts the sessions in the list and the warm ones', () => {
    const numbers: string[] = said(firstPanel()).match(/\b\d+\b/g) ?? [];

    expect({ all: numbers.includes('23'), warm: numbers.includes('17') }).toEqual({ all: true, warm: true });
  });

  it('offers Most recent, Wake cost and Context size under Sort by', () => {
    const label = [...firstPanel().matchAll(/<label\b[^>]*>([\s\S]*?)<\/label>/g)].map((m) => m[1] ?? '').find((inner) => inner.includes('<select')) ?? '';

    const options = [...label.matchAll(/<option\b[^>]*>([\s\S]*?)<\/option>/g)].map((m) => textIn(m[1] ?? ''));
    expect({ named: textIn(label).startsWith('Sort by'), options }).toEqual({ named: true, options: ['Most recent', 'Wake cost', 'Context size'] });
  });
});

describe('a card', () => {
  // Behaviour 8: name and chip; project, age and model; context size; wake sentence; actions.
  it('shows its parts from top to bottom', () => {
    const text = said(drawn(COLD));

    const at = places(text, [/lens study/, /\bcold\b/, /\borrery\b/, /\b26 h ago\b/, /model-quill/, /500,000|\b500(?:\.0)?k/, /not saved:/, /copy resume command/]);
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

  it('is drawn for a session left 30 days ago', () => {
    const lastTs = NOW - 30 * 24 * HOUR;

    const cards = cardsIn(screenOf(responseOf([{ ...COLD, startTs: lastTs, lastTs, expiresAt: lastTs + HOUR }])));

    expect(cards.map((card) => said(card).includes('30 days ago'))).toEqual([true]);
  });

  it('shows its session id in no text, popover or title', () => {
    const markup = screenOf(responseOf([COLD, { ...WARM, id: `${ID}-two` }]));

    expect({ cards: cardsIn(markup).length, shown: [textIn(markup), ...hovers(markup)].filter((text) => text.includes(ID)) }).toEqual({ cards: 2, shown: [] });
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

describe('the wake sentence', () => {
  // The figures are in the format of spec ui-declutter-and-cache-actions Behaviour 2, 3 and 5 and Failure 4, "500k" being 500K here.
  const rows: { name: string; session: ContinueSession; text: RegExp }[] = [
    {
      name: 'cold',
      session: COLD,
      text: /not saved: a hosted session cannot be saved\. waking it re-reads 500k tokens \(~\$30\)\./,
    },
    {
      name: 'warm',
      session: WARM,
      text: /still warm: waking it now re-reads 500k tokens \(~\$1\.50\) from the cache\. once cold, it costs ~\$30\. if it is still open in a terminal, go back to that one\./,
    },
    {
      name: 'cold, unpriced',
      session: UNPRICED,
      text: /not saved: a hosted session cannot be saved\. waking it re-reads 500k tokens \(no price\b[^)$]*\)\./,
    },
  ];

  it.each(rows)('reads whole on a $name card', ({ session, text }) => {
    expect(said(drawn(session))).toMatch(text);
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
