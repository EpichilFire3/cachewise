import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import { HOUR, jsonl, loadFixture, removeTempDirs, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { withOrigin } from './origins';
import { fiveCauses, noRewrites, oneRewrite, threeUnpriced } from './rewriteTotalsFixtures';
import { hovers, popovers, sessionsMarkup } from './screens';
import { tableHeaded } from './statementText';

// Spec m4 Behaviour 15 to 17, Failure 19 and 20 (totals) and spec ui-declutter-and-cache-actions Behaviour 1 and 50 on
// the Sessions screen, through the static-markup harness. A totals row is a <tr> whose text begins with its cause (ledger
// Ruling T1); times are matched as standalone numbers and tokens as rounded ones, "30k" being 30K in lower case. TZ is pinned so
// no date or time in the markup depends on the machine (Ruling T7).

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

// Six hours after T0: no relative time on the screen reads 3 (Ruling T7).
const SCREEN_NOW = T0 + 6 * HOUR;

const CAUSES: RewriteCause[] = ['compaction', 'expiry', 'model switch', 'early prefix change', 'unknown'];

// Ticket #73, Behaviour 32 and 33, with ticket #104, Behaviour 93 for compaction: the plain name each cause's row begins
// with, lower case as textOf gives it.
const PLAIN_NAMES: Record<RewriteCause, string> = {
  compaction: 'conversation summarised',
  expiry: 'cache timed out',
  'model switch': 'model changed',
  'early prefix change': 'start of the prompt changed',
  unknown: 'cause not found',
};

// Ticket #50, Behaviour 11: each project is named from the working folder its logs record. The fixtures' two
// log folders record /home/a/work/app and /home/a/oss/app, so their project names read "work/app" and "oss/app".
const WORKING_FOLDERS: Record<string, string> = { 'proj-a': '/home/a/work/app', 'proj-b': '/home/a/oss/app' };
const PROJECT_NAMES = ['work/app', 'oss/app'];

/** The same files with every entry recording the working folder of its log folder. */
function inWorkingFolders(files: Files): Files {
  return Object.fromEntries(
    Object.entries(files).map(([path, text]) => {
      const cwd = WORKING_FOLDERS[path.split('/')[0] ?? ''];
      if (cwd === undefined) throw new Error(`no working folder for ${path}`);
      const lines = text.split('\n').filter((line) => line !== '');
      return [path, jsonl(...lines.map((line) => withOrigin(line, { cwd })))];
    }),
  );
}

async function screenOf(files: Files): Promise<string> {
  return sessionsMarkup(await loadFixture(inWorkingFolders(files)), SCREEN_NOW);
}

/** A session row: its text carries one of the projects' names. */
const isSessionRow = (r: Row): boolean => PROJECT_NAMES.some((name) => r.text.includes(name));

interface Row {
  markup: string;
  text: string;
  index: number;
}

function rowsOf(markup: string): Row[] {
  return [...markup.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => ({ markup: m[0], text: textOf(m[0]).trim(), index: m.index ?? -1 }));
}

function causeRow(markup: string, cause: RewriteCause): Row {
  const found = rowsOf(markup).find((r) => r.text.startsWith(PLAIN_NAMES[cause]));
  if (found === undefined) throw new Error(`the screen has no ${PLAIN_NAMES[cause]} row`);
  return found;
}

/** A cause's cells under Times and Tokens, two of the columns spec ui-declutter-and-cache-actions Behaviour 50 gives the totals. */
function timesAndTokens(markup: string, cause: RewriteCause): { times: string; tokens: string } {
  const { headings, rows } = tableHeaded(markup, /what to do/);
  const row = rows.find(([first = '']) => first.startsWith(PLAIN_NAMES[cause]));
  if (row === undefined) throw new Error(`the totals have no ${PLAIN_NAMES[cause]} row`);
  const under = (heading: string): string => row[headings.findIndex((h) => h.startsWith(heading))] ?? '';
  return { times: under('times'), tokens: under('tokens') };
}

describe('project names', () => {
  // Behaviour 11: two last folders "app" each carry the folder above. A tooltip exists only on a rounded figure
  // (spec ui-declutter-and-cache-actions Behaviour 6), so none holds the full path.
  it('names the session rows work/app and oss/app, with no working folder in a hover', async () => {
    const markup = await screenOf(fiveCauses);

    const rows = rowsOf(markup);
    const tips = [...popovers(markup), ...hovers(markup)];
    expect({
      names: PROJECT_NAMES.map((name) => rows.some((r) => r.text.includes(name))),
      paths: tips.filter((tip) => tip.includes('/home/a/')),
      folders: ['proj-a', 'proj-b'].map((folder) => markup.includes(folder)),
    }).toEqual({ names: [true, true], paths: [], folders: [false, false] });
  });
});

describe('totals table', () => {
  const rows: { cause: RewriteCause; count: RegExp; tokens: string }[] = [
    { cause: 'compaction', count: /\b1\b/, tokens: '30k' },
    { cause: 'expiry', count: /\b1\b/, tokens: '30k' },
    { cause: 'model switch', count: /\b1\b/, tokens: '50k' },
    { cause: 'early prefix change', count: /\b1\b/, tokens: '100k' },
    { cause: 'unknown', count: /\b2\b/, tokens: '179k' },
  ];

  it.each(rows)('shows the $cause row with its times and re-read tokens', async ({ cause, count, tokens }) => {
    expect(timesAndTokens(await screenOf(fiveCauses), cause)).toEqual({ times: expect.stringMatching(count), tokens });
  });

  it('places the totals table under the session list', async () => {
    const markup = await screenOf(fiveCauses);

    const sessionRows = rowsOf(markup).filter(isSessionRow);
    if (sessionRows.length === 0) throw new Error('the screen has no session row');
    const lastSession = Math.max(...sessionRows.map((r) => r.index));
    const firstCause = Math.min(...CAUSES.map((cause) => causeRow(markup, cause).index));
    expect(firstCause).toBeGreaterThan(lastSession);
  });

  // oneRewrite has a single unknown rewrite, so these four causes have none.
  const zeroRows: { cause: RewriteCause }[] = [{ cause: 'compaction' }, { cause: 'expiry' }, { cause: 'model switch' }, { cause: 'early prefix change' }];

  // The zero cost is read in sessionsCosts.test.ts; What to do is advice, which may hold a digit of its own.
  it.each(zeroRows)('shows the $cause row as zeros when it has no re-read', async ({ cause }) => {
    expect(timesAndTokens(await screenOf(oneRewrite), cause)).toEqual({ times: expect.stringMatching(/^0\b/), tokens: '0' });
  });

  it('links the expiry row to the Replay screen', async () => {
    expect(causeRow(await screenOf(fiveCauses), 'expiry').markup).toContain('href="#/replay"');
  });

  // Ticket #104, Behaviour 93: the cause's cell holds its name and nothing else, and the note that the summarising call is
  // not in the log is shown only while "Show technical columns" is on, a switch this screen does not have.
  it('names the compaction row with nothing beside the name, and no note that the summarising call is not in the log', async () => {
    const markup = await screenOf(fiveCauses);

    const cells = tableHeaded(markup, /what to do/).rows.map(([first = '']) => first);
    const note = /(?:compaction|summaris)[^.]{0,40}\bnot in the log\b/.exec(textOf(markup))?.[0] ?? null;
    expect({ cells: cells.filter((cell) => cell.startsWith(PLAIN_NAMES.compaction)), note }).toEqual({ cells: ['conversation summarised'], note: null });
  });

  // threeUnpriced: the earliest request is at T0 (sess-ta's start), the latest at T0 + 1 h 1 min
  // (sess-tb's second request, a minute after that session's start). The period is looked for after the
  // last session row, so a session's Started time cannot supply it (Ruling T3).
  it('names the period from the earliest to the latest request', async () => {
    const markup = await screenOf(threeUnpriced);

    const sessionRows = rowsOf(markup).filter(isSessionRow);
    const last =sessionRows[sessionRows.length - 1];
    if (last === undefined) throw new Error('the screen has no session row');
    const text = textOf(markup.slice(last.index + last.markup.length));
    // A clock time with a date reads "27 Dec 14:17" (spec ui-declutter-and-cache-actions Behaviour 4); T0 is 5 Dec 10:00 in UTC.
    const from = text.indexOf('5 dec 10:00');
    const to = text.indexOf('5 dec 11:01');
    expect({ from: from >= 0, to: to >= 0, fromFirst: from < to }).toEqual({ from: true, to: true, fromFirst: true });
  });

  it('says Claude Code deletes old transcripts', async () => {
    const sentences = textOf(await screenOf(fiveCauses)).split('.');

    expect(sentences.some((s) => s.includes('claude code') && s.includes('delet') && s.includes('transcript'))).toBe(true);
  });
});

describe('no re-reads', () => {
  it('shows none of the five cause rows when no loaded session has a re-read', async () => {
    const rows = rowsOf(await screenOf(noRewrites));

    expect(rows.filter((r) => CAUSES.some((cause) => r.text.startsWith(PLAIN_NAMES[cause]))).map((r) => r.text)).toEqual([]);
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 1: "Given any screen other than a session page's technical columns, when
// it is rendered in any state, then its text contains none of" these.
describe('the words of the screen', () => {
  const BANNED = ['rewrite', 'prefix', 'wake cost', 'exposure', 'hosted session', 'stale shelf', 'away gap', 'near miss', 'ceiling', 'not saved', 'read from scratch', 'policy', 'tie', 'verdict'];

  const states: { state: string; files: Files }[] = [
    { state: 'every cause', files: fiveCauses },
    { state: 're-reads with no price', files: threeUnpriced },
    { state: 'no re-read', files: noRewrites },
  ];

  it.each(states)('hold none of the replaced words with $state', async ({ files }) => {
    const text = textOf(await screenOf(files));

    expect(BANNED.filter((word) => new RegExp(`\\b${word}s?\\b`).test(text))).toEqual([]);
  });
});

describe('re-reads with no price', () => {
  // threeUnpriced: 3 re-reads with no price; no row count, token count or date reads 3, and the
  // requests with no price number 4 (Ruling T7). The note is looked for from the totals table on.
  it('says how many re-reads had no price', async () => {
    const markup = await screenOf(threeUnpriced);

    const from = markup.lastIndexOf('<table', causeRow(markup, 'compaction').index);
    const text = textOf(markup.slice(from));
    expect({ count: /\b3\b/.test(text), noPrice: text.includes('no price') }).toEqual({ count: true, noPrice: true });
  });
});
