import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Costliest, Week } from '../core/week';
import { beyondFigure } from './chartTipsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { DEFINITION, headings, HOME_TITLE, type HomeOptions, LAST_WEEK, noLogsReplay, openHome, SECTIONS, sectionMarkup, WARM_OR_COLD, weekOfHome, WHY } from './homeRig';
import { T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { said, tips } from './statementText';

// Spec ui-declutter-and-cache-actions Behaviour 27 (Home's title, why and definition), 31 (the last 7 days as stat
// tiles) and 32 (no "Where to go next"), and Failure 1 and 2 (no logs, loading, failing). The "Warm or cold" panel is in
// workedExampleCosts.test.ts, what Home ends with in setupSection.test.ts. Home is mounted over a stand-in server
// (homeRig.ts). Text is lower case and leaves popovers out (statementText.ts).

const open: ModePage[] = [];

async function home(options: HomeOptions = {}): Promise<ModePage> {
  const page = await openHome(options);
  open.push(page);
  return page;
}

afterEach(async () => {
  for (const page of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const COSTLIEST: Costliest = {
  sessionId: 'sess-dear',
  title: 'Alpha study',
  project: 'proj-qx7',
  startTs: T0 - 48 * 60 * MIN,
  at: Date.parse('2026-12-04T09:41:00.000Z'),
  awayMs: 45 * MIN,
  tokens: 120_000,
  extra: { point: 1.1, low: 1, high: 1.25 },
};

/** Three late returns of seven. The extra cost is between a dollar and $10, so it has two decimals. */
const SOME_LATE: Partial<Week> = { returns: 7, cold: 3, tokens: 250_000, pricedTokens: 250_000, extra: { point: 1.5, low: 1.2, high: 1.88 }, costliest: COSTLIEST };

const NO_RETURNS = 'no returns in the last 7 days.';
const ALL_IN_TIME = 'none came back late.';

const lastWeek = (page: ModePage): string => said(sectionMarkup(page.markup(), LAST_WEEK));

/** Every link with its text and its address. */
const links = (markup: string): { text: string; href: string }[] =>
  [...markup.matchAll(/<a\b[^>]*\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => ({ text: said(m[2] ?? ''), href: m[1] ?? '' }));

const sessionLinks = (page: ModePage): { text: string; href: string }[] => links(page.markup()).filter(({ href }) => href.startsWith('#/sessions/'));

/** The parts that wait for nothing. */
function fixedParts(markup: string): { title: boolean; why: boolean; definition: boolean } {
  const text = said(markup);
  return { title: headings(markup).some((h) => h.level === 'h1' && h.text === HOME_TITLE), why: text.includes(WHY), definition: text.includes(DEFINITION) };
}

const ALL_FIXED = { title: true, why: true, definition: true };

/** Behaviour 28's two arrow labels, which the diagram alone holds. */
const isDiagramDrawn = (markup: string): boolean =>
  ['warm: only what is new is read', 'cold: the whole conversation is read again'].every((label) => said(markup).includes(label));

describe('Home', () => {
  it('has its title as its only h1', async () => {
    const page = await home();

    expect(headings(page.markup()).filter((h) => h.level === 'h1').map((h) => h.text)).toEqual([HOME_TITLE]);
  });

  it('says why and then what a cache is, in the words of the spec', async () => {
    const text = said((await home()).markup());

    expect({ why: text.includes(WHY), definitionAfter: text.indexOf(DEFINITION) > text.indexOf(WHY) }).toEqual({ why: true, definitionAfter: true });
  });

  it('holds its sections in order', async () => {
    const page = await home({ week: weekOfHome(SOME_LATE) });

    expect(headings(page.markup()).map((h) => h.text).filter((text) => SECTIONS.includes(text))).toEqual([HOME_TITLE, WARM_OR_COLD, LAST_WEEK]);
  });

  // Behaviour 32: "Home has no "Where to go next" panel".
  it('has no Where to go next', async () => {
    expect(said((await home()).markup())).not.toContain('where to go next');
  });

  // Behaviour 1: the words no screen uses.
  it('uses none of the retired words', async () => {
    const text = said((await home({ week: weekOfHome(SOME_LATE) })).markup());

    expect(
      text.match(/\b(?:rewrit\w*|prefix\w*|wake costs?|exposure|hosted session|stale shelf|away gaps?|near miss(?:es)?|ceiling|not saved|read from scratch|polic(?:y|ies)|ties?|verdicts?)\b/g) ?? [],
    ).toEqual([]);
  });
});

describe('Your last 7 days', () => {
  const rows: { what: string; week: Partial<Week>; text: string }[] = [
    { what: 'some late returns', week: SOME_LATE, text: '3 of 7' },
    { what: 'one return, late', week: { ...SOME_LATE, returns: 1, cold: 1 }, text: '1 of 1' },
    { what: 'returns that were all in time', week: { returns: 4 }, text: '0 of 4' },
    { what: 'one return, in time', week: { returns: 1 }, text: '0 of 1' },
  ];

  it.each(rows)('reads "$text" given $what', async ({ week, text }) => {
    expect(lastWeek(await home({ week: weekOfHome(week) }))).toContain(text);
  });

  it('reads 15 of 449 and 1.8M given 15 late returns of 449 that re-read 1,823,292 tokens', async () => {
    const text = lastWeek(await home({ week: weekOfHome({ ...SOME_LATE, returns: 449, cold: 15, tokens: 1_823_292, pricedTokens: 1_823_292 }) }));

    expect(['15 of 449', '1.8m'].filter((figure) => !text.includes(figure))).toEqual([]);
  });

  // "With returns that were all in time ... the one line "None came back late." replaces the other three tiles."
  it('replaces the other three tiles with one line when all returns were in time', async () => {
    const page = await home({ week: weekOfHome({ returns: 4 }) });
    const text = lastWeek(page);

    expect({ line: text.includes(ALL_IN_TIME), cost: text.includes('$'), sessions: sessionLinks(page) }).toEqual({ line: true, cost: false, sessions: [] });
  });

  const without: { what: string; week: Partial<Week> }[] = [
    { what: 'sessions and no return', week: {} },
    { what: 'no session', week: { sessions: 0 } },
  ];

  it.each(without)('is one line given $what', async ({ week }) => {
    const text = said((await home({ week: weekOfHome(week) })).markup());

    expect({ line: text.includes(NO_RETURNS), tiles: /\b\d+ of \d+\b/.test(text) }).toEqual({ line: true, tiles: false });
  });

  // Failure 1: "the last-7-days tiles are not drawn", and no "Your last 7 days".
  it('is not drawn given no logs', async () => {
    const text = said((await home({ replay: noLogsReplay(), week: weekOfHome({ sessions: 0 }, false) })).markup());

    expect({ home: text.includes(HOME_TITLE), week: text.includes(LAST_WEEK) }).toEqual({ home: true, week: false });
  });

  it('states the tokens re-read and their extra cost', async () => {
    const page = await home({ week: weekOfHome(SOME_LATE) });
    const text = lastWeek(page);

    // Behaviour 8: the prices named once on the screen.
    expect({ tokens: /\b250k\b/.test(text), cost: text.includes('~$1.50'), prices: said(page.markup()).split('at api prices').length - 1 }).toEqual({ tokens: true, cost: true, prices: 1 });
  });

  // Behaviour 6: the counts 3 and 7 are not rounded, so they have none.
  it('gives each rounded figure a tooltip with its exact count or range, and nothing else one', async () => {
    const shown = tips(sectionMarkup((await home({ week: weekOfHome(SOME_LATE) })).markup(), LAST_WEEK));

    expect({ missing: ['250,000 tokens.', '$1.20 to $1.88.', '120,000 tokens.'].filter((exact) => !shown.some((tip) => tip.includes(exact))), beyond: beyondFigure(shown) }).toEqual({
      missing: [],
      beyond: [],
    });
  });

  it('links the worst break to its session by its name', async () => {
    expect(sessionLinks(await home({ week: weekOfHome(SOME_LATE) }))).toEqual([{ href: '#/sessions/sess-dear', text: expect.stringContaining('alpha study') }]);
  });

  it('names an untitled worst break by its project', async () => {
    const page = await home({ week: weekOfHome({ ...SOME_LATE, costliest: { ...COSTLIEST, title: null } }) });

    expect(sessionLinks(page)).toEqual([{ href: '#/sessions/sess-dear', text: expect.stringContaining('proj-qx7') }]);
  });

  it('says how long the worst break was and what it re-read', async () => {
    const text = lastWeek(await home({ week: weekOfHome(SOME_LATE) }));

    expect({ away: /\b45\s?m(?:in(?:ute)?s?)?\b/.test(text), tokens: /\b120k\b/.test(text) }).toEqual({ away: true, tokens: true });
  });

  // The tokens tile counts every late return; only a return with a price has an extra cost.
  it('counts the tokens of a return with no price', async () => {
    const text = lastWeek(await home({ week: weekOfHome({ ...SOME_LATE, tokens: 300_000, unpriced: 1 }) }));

    expect({ tokens: /\b300k\b/.test(text), cost: text.includes('~$1.50') }).toEqual({ tokens: true, cost: true });
  });

  it('states no dollar figure when no late return has a price', async () => {
    const week = weekOfHome({ ...SOME_LATE, pricedTokens: 0, extra: { point: 0, low: 0, high: 0 }, unpriced: 3, costliest: { ...COSTLIEST, extra: null } });

    const text = lastWeek(await home({ week }));

    expect({ tokens: /\b250k\b/.test(text), dollars: text.includes('$') }).toEqual({ tokens: true, dollars: false });
  });
});

describe('sections that load on their own', () => {
  const FAILED = /\b(?:could not|couldn't|cannot|can't|failed)\b/;

  const failures: { section: string; options: HomeOptions; stands: RegExp }[] = [
    { section: 'the week', options: { week: 'fails' }, stands: /\breuses 100k tokens\b/ },
    { section: 'the typical conversation', options: { replay: 'fails', week: weekOfHome(SOME_LATE) }, stands: /\b3 of 7\b/ },
  ];

  it.each(failures)('says $section could not be loaded and keeps the rest', async ({ options, stands }) => {
    const markup = (await home(options)).markup();
    const text = said(markup);

    expect({ failed: FAILED.test(text), stands: stands.test(text), diagram: isDiagramDrawn(markup), fixed: fixedParts(markup) }).toEqual({
      failed: true,
      stands: true,
      diagram: true,
      fixed: ALL_FIXED,
    });
  });

  it('says nothing failed when both load', async () => {
    expect(said((await home({ week: weekOfHome(SOME_LATE) })).markup())).not.toMatch(FAILED);
  });

  it('shows the title, the why and the definition while both load', async () => {
    const markup = (await home({ week: 'waits', replay: 'waits' })).markup();

    expect({ loading: markup.includes('role="status"'), fixed: fixedParts(markup) }).toEqual({ loading: true, fixed: ALL_FIXED });
  });
});
