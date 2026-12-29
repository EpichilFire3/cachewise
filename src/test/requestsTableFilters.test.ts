import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isOn } from './clientRig';
import { chainAt, elementsNamed, valueAt } from './controlRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { assistant, compaction, HOUR, humanPrompt, loadFixture, oneSession, onlyId, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { PRICED, requestLine } from './rewriteTotalsFixtures';
import { detailMarkup } from './screens';
import { ALL, controlsNamed, COPY, onSessionPage, pressNamed, requestColumn, requestRows, TECHNICAL } from './sessionPageRig';
import { tableHeaded } from './statementText';

// The Requests table of a session's page: spec ui-declutter-and-cache-actions Behaviour 52 (its chips, its pager, its
// header in view, its technical columns), 53 (the copy button, always visible), Failure 15 (a session with no re-read) and
// Behaviour 1 (the words of the page). Which rows are re-reads is in rewritesList.test.ts; pages of 24, 25 and 26 requests
// are in cappedScreens.test.ts. Ticket #104, Behaviour 94: the two figure columns are "Tokens re-read" and "Extra cost" under
// the chip "Re-reads", "Tokens" and "Cost" under the other two. Every request adds uncached tokens of its own, so its total
// names its row under those two. Text is lower case. TZ is pinned to UTC, so T0 reads 10:00.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  restoreStorage();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const RE_READS = /^re-reads\b/;
const BREAKS = /^breaks\b/;
const NEXT = /\bnext\b/;

const CHIPS: { chip: string; name: RegExp }[] = [
  { chip: 're-reads', name: RE_READS },
  { chip: 'breaks', name: BREAKS },
  { chip: 'all', name: ALL },
];

/** The filter chips that are chosen, by the state they give assistive technology. */
const chosen = (page: ModePage): string[] => CHIPS.filter(({ name }) => controlsNamed(page.root, name).some(isOn)).map(({ chip }) => chip);

const tokens = (page: ModePage): string[] => requestColumn(page.markup(), 'tokens');

/** The requests, from 0, that read none of the 100,000 cached tokens and wrote them again. */
const RE_READ_AT = [60, 120, 180, 240];

/** 260 requests 10 seconds apart, 4 of them re-reads; request k totals 101,000 + 1,000 x k tokens. */
const LONG: Files = oneSession(
  ...Array.from({ length: 260 }, (_, k) => {
    const input = 1_000 * (k + 1);
    return requestLine(`msg_${k}`, T0 + k * 10 * SEC, k === 0 || RE_READ_AT.includes(k) ? { write1h: 100_000, input } : { read: 100_000, input });
  }),
);

/** A first request of 101,000 tokens, a warm one of 102,000 after a 7-minute break, and a re-read of 103,000 after no break. */
const BREAK_AND_RE_READ: Files = oneSession(
  assistant({ id: 'msg_1', at: T0, stop: 'end_turn', usage: { write1h: 100_000, input: 1_000 } }),
  humanPrompt(T0 + 7 * MIN),
  requestLine('msg_2', T0 + 7 * MIN + SEC, { read: 100_000, input: 2_000 }),
  requestLine('msg_3', T0 + 8 * MIN, { write1h: 100_000, input: 3_000 }),
);

describe('a session with 260 requests of which 4 are re-reads', () => {
  it('opens on the chip Re-reads with 4 rows', async () => {
    const seen = await onSessionPage(LONG, (page) => ({
      chosen: chosen(page),
      times: requestColumn(page.markup(), 'time')
        .map((cell) => /\b\d\d:\d\d\b/.exec(cell)?.[0])
        .sort(),
      tokens: requestColumn(page.markup(), 'tokens re-read'),
    }));

    // Requests 60, 120, 180 and 240, ten minutes apart; each wrote the 100,000 cached tokens again.
    expect(seen).toEqual({ chosen: ['re-reads'], times: ['10:10', '10:20', '10:30', '10:40'], tokens: ['100k', '100k', '100k', '100k'] });
  });

  it('shows 25 rows under the chip All', async () => {
    const seen = await onSessionPage(LONG, async (page) => {
      await pressNamed(page.root, ALL);
      return { chosen: chosen(page), rows: requestRows(page.markup()).length };
    });

    expect(seen).toEqual({ chosen: ['all'], rows: 25 });
  });

  // 260 is ten pages of 25 and one of 10.
  it('pages through all its requests 25 at a time', async () => {
    const turned = await onSessionPage(LONG, async (page) => {
      await pressNamed(page.root, ALL);
      const read = [tokens(page)];
      for (let turn = 0; turn < 10; turn++) {
        await pressNamed(page.root, NEXT);
        read.push(tokens(page));
      }
      return read;
    });

    expect({ rows: turned.map((page) => page.length), requests: new Set(turned.flat()).size }).toEqual({ rows: [25, 25, 25, 25, 25, 25, 25, 25, 25, 25, 10], requests: 260 });
  });
});

describe('the chip Breaks', () => {
  it('shows the request that came back from a break, with the length of the break', async () => {
    const seen = await onSessionPage(BREAK_AND_RE_READ, async (page) => {
      await pressNamed(page.root, BREAKS);
      return { chosen: chosen(page), tokens: tokens(page), breaks: requestColumn(page.markup(), 'break') };
    });

    expect(seen).toEqual({ chosen: ['breaks'], tokens: ['102k'], breaks: [expect.stringContaining('7 min')] });
  });
});

describe('a session with no re-read', () => {
  const quiet: { what: string; files: Files; rows: number }[] = [
    { what: 'one request', files: oneSession(requestLine('msg_1', T0, { write1h: 100_000 })), rows: 1 },
    {
      what: 'every request after the first reading the cache',
      files: oneSession(requestLine('msg_1', T0, { write1h: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 100_000 }), requestLine('msg_3', T0 + 2 * MIN, { read: 100_000 })),
      rows: 3,
    },
  ];

  it.each(quiet)('opens on the chip All with its $rows rows, given $what', async ({ files, rows }) => {
    const seen = await onSessionPage(files, (page) => ({ chosen: chosen(page), rows: requestRows(page.markup()).length }));

    expect(seen).toEqual({ chosen: ['all'], rows });
  });
});

describe('the columns of the Requests table', () => {
  const PLAIN = ['time', 'state', 'break', 'why re-read'];
  const BY_CHIP: { chip: string; name: RegExp; figures: string[] }[] = [
    { chip: 're-reads', name: RE_READS, figures: ['tokens re-read', 'extra cost'] },
    { chip: 'breaks', name: BREAKS, figures: ['tokens', 'cost'] },
    { chip: 'all', name: ALL, figures: ['tokens', 'cost'] },
  ];

  const headings = (page: ModePage): string[] => tableHeaded(page.markup(), /why re-read/).headings;
  /** The columns that are not there; a figure's heading is matched whole, since "tokens" also begins "tokens re-read". */
  const missing = (found: string[], figures: string[]): string[] => [
    ...PLAIN.filter((column) => !found.some((heading) => heading.startsWith(column))),
    ...figures.filter((column) => !found.includes(column)),
  ];

  // The copy button (Behaviour 53) may stand in a column of its own, so a seventh is let through before the press.
  it.each(BY_CHIP)('are the six plain ones, and more after Show technical columns is pressed, under the chip $chip', async ({ name, figures }) => {
    const seen = await onSessionPage(BREAK_AND_RE_READ, async (page) => {
      await pressNamed(page.root, name);
      const before = headings(page);
      await pressNamed(page.root, TECHNICAL);
      return { before, after: headings(page) };
    });

    expect({ before: missing(seen.before, figures), after: missing(seen.after, figures), few: seen.before.length <= 7, more: seen.after.length > seen.before.length }).toEqual({
      before: [],
      after: [],
      few: true,
      more: true,
    });
  });

  // The second request wrote the 100,000 cached tokens again, 0.39 more than reading them, beside 3,000 tokens of its own.
  it("hold a re-read's own tokens and extra cost under Re-reads, and its request's tokens under All", async () => {
    const files = oneSession(requestLine('msg_1', T0, { write1h: 100_000 }, PRICED), requestLine('msg_2', T0 + MIN, { write1h: 100_000, input: 3_000 }, PRICED));

    const seen = await onSessionPage(files, async (page) => {
      const reRead = { tokens: requestColumn(page.markup(), 'tokens re-read'), extra: requestColumn(page.markup(), 'extra cost') };
      await pressNamed(page.root, ALL);
      return { reRead, all: tokens(page).sort() };
    });

    expect(seen).toEqual({ reRead: { tokens: ['100k'], extra: [expect.stringMatching(/\$0\.39(?!\d)/)] }, all: ['100k', '103k'] });
  });
});

async function drawn(files: Files): Promise<string> {
  const loaded = await loadFixture(files);
  return detailMarkup(loaded, onlyId(loaded), T0 + HOUR);
}

// The suite has no layout, so what holds the header in view and what shows the button is read in the stylesheets.
describe('what the stylesheets give the Requests table', () => {
  it('keeps its header in view while the table scrolls', async () => {
    const markup = await drawn(BREAK_AND_RE_READ);
    const heading = elementsNamed(markup, ['th']).find(({ whole }) => textOf(whole).trim().startsWith('why re-read'));
    if (heading === undefined) throw new Error('the table has no heading Why re-read');

    const chain = chainAt(markup, heading.at);
    const held = chain
      .map((el, at) => ({ el, chain: chain.slice(0, at + 1) }))
      .filter(({ el }) => ['thead', 'tr', 'th'].includes(el.tag))
      .filter((part) => valueAt(part.chain, ['position']) === 'sticky')
      .map((part) => valueAt(part.chain, ['top', 'inset-block-start']) ?? 'no edge');

    expect({ sticky: held.length > 0, loose: held.filter((edge) => !/\d/.test(edge)) }).toEqual({ sticky: true, loose: [] });
  });

  it("shows a re-read's copy button without a hover", async () => {
    const markup = await drawn(BREAK_AND_RE_READ);
    const buttons = elementsNamed(markup, ['button']).filter(({ whole }) => COPY.test(whole.toLowerCase()));

    const hidden = buttons.flatMap(({ at }) => {
      const chain = chainAt(markup, at);
      return chain.flatMap((_el, end) => {
        const part = chain.slice(0, end + 1);
        return [valueAt(part, ['display']) === 'none', valueAt(part, ['visibility']) === 'hidden', Number(valueAt(part, ['opacity']) ?? '1') === 0].filter(Boolean);
      });
    });

    expect({ buttons: buttons.length, hidden: hidden.length }).toEqual({ buttons: 1, hidden: 0 });
  });
});

// Behaviour 1: "Given any screen other than a session page's technical columns, when it is rendered in any state, then its
// text contains none of" these.
describe("the words of a session's page", () => {
  const BANNED = /\b(?:rewrites?|prefix(?:es)?|wake costs?|exposure|hosted sessions?|stale shelf|away gaps?|near miss(?:es)?|ceilings?|not saved|read from scratch|policy|policies|ties?|verdicts?)\b/g;

  /** A re-read a minute after the first request, one after a compaction, and one after a 7-minute break that outlived the 5-minute cache. */
  const EVENTFUL: Files = oneSession(
    requestLine('msg_1', T0, { write5m: 100_000 }),
    requestLine('msg_2', T0 + MIN, { read: 21_000, write5m: 79_000 }),
    compaction(T0 + 90 * SEC),
    assistant({ id: 'msg_3', at: T0 + 2 * MIN, stop: 'end_turn', usage: { write5m: 30_000 } }),
    humanPrompt(T0 + 9 * MIN),
    requestLine('msg_4', T0 + 9 * MIN + SEC, { write5m: 30_000 }),
  );

  it.each(CHIPS)('hold none of the replaced words under the chip $chip', async ({ name }) => {
    const seen = await onSessionPage(EVENTFUL, async (page) => {
      await pressNamed(page.root, name);
      const markup = page.markup();
      return { rows: requestRows(markup).length > 0, banned: textOf(markup).match(BANNED) ?? [] };
    });

    expect(seen).toEqual({ rows: true, banned: [] });
  });
});
