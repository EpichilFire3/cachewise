import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RewriteCause } from '../core/rewrites';
import { HOUR, jsonl, loadFixture, removeTempDirs, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { withOrigin } from './origins';
import { fiveCauses, noRewrites, oneRewrite, threeUnpriced } from './rewriteTotalsFixtures';
import { hovers, popovers, sessionsMarkup } from './screens';

// Spec m4 Behaviour 15 to 17, Failure 19 and 20 (totals) on the Sessions screen, through the
// static-markup harness. A totals row is a <tr> whose text begins with its cause (ledger Ruling T1);
// counts are matched as standalone numbers and tokens as rounded ones, "30k" being 30K in lower case. TZ is pinned so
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

// Ticket #73, Behaviour 32 and 33: the plain name each cause's row begins with, lower case as textOf gives it.
const PLAIN_NAMES: Record<RewriteCause, string> = {
  compaction: 'conversation compacted',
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

/** The text of a cause's row after the cause's name. */
const afterName = (markup: string, cause: RewriteCause): string => causeRow(markup, cause).text.slice(PLAIN_NAMES[cause].length);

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

  it.each(rows)('shows the $cause row with its number and rewritten tokens', async ({ cause, count, tokens }) => {
    const text = afterName(await screenOf(fiveCauses), cause);

    expect({ count: count.test(text), tokens: text.includes(tokens) }).toEqual({ count: true, tokens: true });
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

  // Spec ui-declutter-and-cache-actions Behaviour 3 words a cost under a cent "<$0.01" and gives nothing at all no form of
  // its own, so that wording of the zero cost is let through (Ruling, #93 findings C).
  it.each(zeroRows)('shows the $cause row as zeros when it has no rewrite', async ({ cause }) => {
    const text = afterName(await screenOf(oneRewrite), cause).replace('<$0.01', '');

    expect({ zero: /\b0\b/.test(text), otherDigit: /[1-9]/.test(text) }).toEqual({ zero: true, otherDigit: false });
  });

  it('links the expiry row to the Replay screen', async () => {
    expect(causeRow(await screenOf(fiveCauses), 'expiry').markup).toContain('href="#/replay"');
  });

  // Behaviour 13 (totals row): the compaction's own call is not in the log and so is not in the cost.
  // Asserted by the stems "log" and "cost", as rewritesList.test.ts does (its Ruling 2), on the row text
  // after the cause's name (Ruling T10).
  it('says on the compaction row, and on no other cause row, that the compaction call is not in the log or the cost', async () => {
    const markup = await screenOf(fiveCauses);

    const says = (cause: RewriteCause): boolean => {
      const text = afterName(markup, cause);
      return text.includes('log') && text.includes('cost');
    };
    expect(CAUSES.map((cause) => ({ cause, says: says(cause) }))).toEqual([
      { cause: 'compaction', says: true },
      { cause: 'expiry', says: false },
      { cause: 'model switch', says: false },
      { cause: 'early prefix change', says: false },
      { cause: 'unknown', says: false },
    ]);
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

describe('no rewrites', () => {
  // Failure 19 quotes "No rewrites in these logs."
  it('says no rewrites in these logs when no loaded session has one', async () => {
    expect(textOf(await screenOf(noRewrites))).toContain('no rewrites in these logs.');
  });

  it('shows none of the five cause rows when no loaded session has a rewrite', async () => {
    const rows = rowsOf(await screenOf(noRewrites));

    expect(rows.filter((r) => CAUSES.some((cause) => r.text.startsWith(PLAIN_NAMES[cause]))).map((r) => r.text)).toEqual([]);
  });

  it('does not say no rewrites in these logs when a session has one', async () => {
    expect(textOf(await screenOf(oneRewrite))).not.toContain('no rewrites in these logs');
  });
});

describe('rewrites with no price', () => {
  // threeUnpriced: 3 rewrites with no price; no row count, token count or date reads 3, and the
  // requests with no price number 4 (Ruling T7). The note is looked for from the totals table on.
  it('says how many rewrites had no price', async () => {
    const markup = await screenOf(threeUnpriced);

    const from = markup.lastIndexOf('<table', causeRow(markup, 'compaction').index);
    const text = textOf(markup.slice(from));
    expect({ count: /\b3\b/.test(text), noPrice: text.includes('no price') }).toEqual({ count: true, noPrice: true });
  });
});
