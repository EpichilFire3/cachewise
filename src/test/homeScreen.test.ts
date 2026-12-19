import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Costliest, Week } from '../core/week';
import { triggersIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { type HomeOptions, type HomePage, LOG_DIR, openHome, weekOfHome } from './homeRig';
import { T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { said } from './statementText';

// Spec e3-landing-and-setup Behaviour 5, 6 and 9 (Home's title, opening, order and links), 21 to 23 (the words
// of the last 7 days) and Failure 37 to 40 (loading, failing, no logs, no price, no request). The setup section
// and every link to it are the next ticket's. Home is mounted over a stand-in server (homeRig.ts). Text is
// lower case and leaves popovers out (statementText.ts). TZ is pinned so a clock time reads the same anywhere.

const open: HomePage[] = [];

async function home(options: HomeOptions = {}): Promise<HomePage> {
  const opened = await openHome(options);
  open.push(opened);
  return opened;
}

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const SLIDER = 'drag to see what a break costs';
const LAST_WEEK = 'your last 7 days';
const NEXT = 'where to go next';
const SECTIONS = ['cachewise', SLIDER, LAST_WEEK, 'set up in two steps', NEXT];

const OPENING =
  'claude code keeps what it has read of your conversation in a cache for 5 minutes, or for an hour in some sessions. ' +
  'come back later than that and it has to read the whole conversation from scratch. ' +
  'cachewise shows the clock, what coming back will cost, and what to do before you walk away.';

interface Heading {
  level: string;
  text: string;
  from: number;
  to: number;
}

function headings(markup: string): Heading[] {
  return [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({
    level: m[1] ?? '',
    text: said(m[2] ?? ''),
    from: m.index ?? 0,
    to: (m.index ?? 0) + m[0].length,
  }));
}

/** The markup between a section's heading and the next section's. */
function sectionMarkup(markup: string, name: string): string {
  const all = headings(markup).filter((h) => SECTIONS.includes(h.text));
  const at = all.findIndex((h) => h.text === name);
  const found = all[at];
  if (found === undefined) throw new Error(`Home has no section headed "${name}"`);
  return markup.slice(found.to, all[at + 1]?.from ?? markup.length);
}

const lastWeek = ({ page }: HomePage): string => said(sectionMarkup(page.markup(), LAST_WEEK));

/** Every link with its text, its address and the words between it and the next link. */
function links(markup: string): { text: string; href: string; after: string }[] {
  return [...markup.matchAll(/<a\b[^>]*\shref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map((m) => {
    const rest = markup.slice((m.index ?? 0) + m[0].length);
    const next = rest.search(/<a\b/);
    return { text: said(m[2] ?? ''), href: m[1] ?? '', after: said(next < 0 ? rest : rest.slice(0, next)) };
  });
}

const NEXT_LINKS = [
  { text: 'is a session warm now', href: '#/live' },
  { text: 'what would have been cheaper', href: '#/replay' },
  { text: 'where this is going', href: '#/concept' },
];

/** The parts that wait for nothing. */
function fixedParts(markup: string): { title: boolean; opening: boolean; links: string[] } {
  const shown = links(sectionMarkup(markup, NEXT));
  return {
    title: headings(markup).some((h) => h.level === 'h1' && h.text === 'cachewise'),
    opening: said(markup).includes(OPENING),
    links: NEXT_LINKS.map(({ text }) => shown.find((link) => link.text.includes(text))?.href ?? 'none'),
  };
}

const ALL_FIXED = { title: true, opening: true, links: ['#/live', '#/replay', '#/concept'] };

describe('Home', () => {
  it('names the product in its only h1', async () => {
    const { page } = await home();

    expect(headings(page.markup()).filter((h) => h.level === 'h1').map((h) => h.text)).toEqual(['cachewise']);
  });

  it('opens with the sentences of the spec', async () => {
    const { page } = await home();

    expect(said(page.markup())).toContain(OPENING);
  });

  it('holds its sections in order', async () => {
    const { page } = await home();
    const shown = headings(page.markup()).map((h) => h.text);

    expect(shown.filter((text) => ['cachewise', SLIDER, LAST_WEEK, NEXT].includes(text))).toEqual(['cachewise', SLIDER, LAST_WEEK, NEXT]);
  });

  it.each(NEXT_LINKS)('ends with a link "$text" to $href and a clause after it', async ({ text, href }) => {
    const { page } = await home();
    const shown = links(sectionMarkup(page.markup(), NEXT));

    expect(shown.find((link) => link.text.includes(text))).toMatchObject({ href, after: expect.stringMatching(/[a-z]+ [a-z]+/) });
  });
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

/** Three cold returns of seven. The extra cost is over a dollar, so it has two decimals by every rule. */
const SOME_COLD: Partial<Week> = { returns: 7, cold: 3, tokens: 250_000, pricedTokens: 250_000, extra: { point: 1.5, low: 1.2, high: 1.88 }, costliest: COSTLIEST };

describe('Your last 7 days', () => {
  const rows: { what: string; week: Partial<Week>; text: string }[] = [
    { what: 'some cold returns', week: SOME_COLD, text: '3 of the 7 times you came back, the cache had gone cold.' },
    { what: 'one return, cold', week: { ...SOME_COLD, returns: 1, cold: 1 }, text: 'the one time you came back, the cache had gone cold.' },
    { what: 'returns and none cold', week: { returns: 4 }, text: 'all 4 times you came back, the cache was still warm.' },
    { what: 'one return, not cold', week: { returns: 1 }, text: 'the one time you came back, the cache was still warm.' },
    { what: 'sessions and no return', week: {}, text: 'you did not come back to a waiting session in the last 7 days.' },
    { what: 'no session', week: { sessions: 0 }, text: 'no claude code sessions in the last 7 days.' },
  ];

  it.each(rows)('reads "$text" given $what', async ({ week, text }) => {
    expect(lastWeek(await home({ week: weekOfHome(week) }))).toContain(text);
  });

  it('names the folder checked given no logs', async () => {
    const text = lastWeek(await home({ week: weekOfHome({ sessions: 0 }, false) }));

    expect({ message: /\bno logs\b/.test(text), folder: text.includes(LOG_DIR) }).toEqual({ message: true, folder: true });
  });

  it('states the tokens read from scratch and their extra cost', async () => {
    const text = lastWeek(await home({ week: weekOfHome(SOME_COLD) }));

    expect({ statement: /250,000 tokens \(about \$1\.20 to \$1\.88 more\b/.test(text), scratch: text.includes('from scratch'), prices: text.includes('at api prices') }).toEqual({
      statement: true,
      scratch: true,
      prices: true,
    });
  });

  it('says rewrite once', async () => {
    const text = lastWeek(await home({ week: weekOfHome(SOME_COLD) }));

    expect(text.match(/\brewrites?\b/g)).toHaveLength(1);
  });

  it('gives every figure a working', async () => {
    const { page } = await home({ week: weekOfHome(SOME_COLD) });
    const worked = triggersIn(page.root)
      .filter(({ popover }) => popover.textContent.trim() !== '')
      .map(({ element }) => element.textContent);

    const bare = ['3', '7', '250,000', '120,000'].filter((figure) => !worked.some((text) => new RegExp(`(?<![\\d,.:])${figure}(?![\\d,:])`).test(text)));

    expect(bare).toEqual([]);
  });

  it('links the costliest cold return to its session detail by its name', async () => {
    const { page } = await home({ week: weekOfHome(SOME_COLD) });

    expect(links(sectionMarkup(page.markup(), LAST_WEEK)).filter((link) => link.href.startsWith('#/sessions/'))).toMatchObject([
      { href: '#/sessions/sess-dear', text: expect.stringContaining('alpha study') },
    ]);
  });

  it('names an untitled costliest session by its project', async () => {
    const { page } = await home({ week: weekOfHome({ ...SOME_COLD, costliest: { ...COSTLIEST, title: null } }) });

    expect(links(sectionMarkup(page.markup(), LAST_WEEK)).find((link) => link.href === '#/sessions/sess-dear')?.text).toContain('proj-qx7');
  });

  it('says when the person came back, after how long and at what cost', async () => {
    const text = lastWeek(await home({ week: weekOfHome(SOME_COLD) }));

    expect({ when: text.includes('09:41'), away: /\b45\s?m(?:in(?:ute)?s?)?\b/.test(text), cost: /120,000 tokens \(about \$1\.00 to \$1\.25/.test(text) }).toEqual({ when: true, away: true, cost: true });
  });

  it('links no session when no return was cold', async () => {
    const { page } = await home({ week: weekOfHome({ returns: 4 }) });

    expect(sectionMarkup(page.markup(), LAST_WEEK)).not.toContain('#/sessions/');
  });

  it('prices only the priced tokens and names the rest as having no price', async () => {
    const text = lastWeek(await home({ week: weekOfHome({ ...SOME_COLD, tokens: 300_000, unpriced: 1 }) }));

    expect({ priced: /250,000 tokens \(about \$1\.20 to \$1\.88 more\b/.test(text), rest: /\b50,000 tokens[^.]*\bno price\b/.test(text), mixed: /300,000 tokens \(about/.test(text) }).toEqual({
      priced: true,
      rest: true,
      mixed: false,
    });
  });

  it('says there is no price when no cold return has one', async () => {
    const week = weekOfHome({ ...SOME_COLD, pricedTokens: 0, extra: { point: 0, low: 0, high: 0 }, unpriced: 3, costliest: { ...COSTLIEST, extra: null } });

    const text = lastWeek(await home({ week }));

    expect({ total: /250,000 tokens[^.]*\bno price\b/.test(text), costliest: /120,000 tokens[^.]*\bno price\b/.test(text), dollars: text.includes('$') }).toEqual({ total: true, costliest: true, dollars: false });
  });
});

describe('sections that load on their own', () => {
  const FAILED = /\b(?:could not|couldn't|cannot|can't|failed)\b/;

  const failures: { section: string; options: HomeOptions; failed: string; other: string; stands: RegExp }[] = [
    { section: 'the week', options: { week: 'fails' }, failed: LAST_WEEK, other: SLIDER, stands: /your next message finds the cache warm/ },
    { section: 'the slider', options: { replay: 'fails' }, failed: SLIDER, other: LAST_WEEK, stands: /you did not come back to a waiting session/ },
  ];

  it.each(failures)('says $section could not be loaded and keeps the rest', async ({ options, failed, other, stands }) => {
    const { page } = await home(options);
    const markup = page.markup();

    const otherText = said(sectionMarkup(markup, other));

    expect({ failed: FAILED.test(said(sectionMarkup(markup, failed))), otherFailed: FAILED.test(otherText), stands: stands.test(otherText), fixed: fixedParts(markup) }).toEqual({
      failed: true,
      otherFailed: false,
      stands: true,
      fixed: ALL_FIXED,
    });
  });

  it('shows the title, the opening and the links while both sections load', async () => {
    const { page } = await home({ week: 'waits', replay: 'waits' });
    const markup = page.markup();

    const loading = [SLIDER, LAST_WEEK].map((name) => sectionMarkup(markup, name).includes('role="status"'));

    expect({ loading, fixed: fixedParts(markup) }).toEqual({ loading: [true, true], fixed: ALL_FIXED });
  });
});
