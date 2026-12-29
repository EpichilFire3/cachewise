import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Rewrite, RewriteCause, RewriteTotals } from '../core/rewrites';
import { causeLabel, causeName } from '../core/wording';
import type { WindowsStatus } from '../server/windowsNotify';
import { rewriteTable } from '../ui/lib/rewriteTable';
import { inMode, type Mode } from './chartTipsRig';
import { COL, tableOf } from './copyRewriteFixtures';
import { restoreStorage } from './displayModeRig';
import { assistant, compaction, own, SEC, T0 } from './jsonl';
import { fakeNotification, textOf } from './liveFixtures';
import { MIN, REPLAY_MODEL, req, session } from './replayFixtures';
import { recordedLines } from './requestRecords';
import { NO_REWRITES, SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { COPY, requestColumn, viewMarkup } from './sessionPageRig';
import { liveResponse } from './shellFixtures';
import { said, tableHeaded } from './statementText';
import { readRepoFile } from './theme';

// Spec e4-replay-and-session-pages Behaviour 32 and 36 and spec ui-declutter-and-cache-actions Behaviour 50 and 52: each
// re-read cause's plain name, the spec's own words, where it is printed, what to do about it, and the glossary's term
// kept in the copied table. Ticket #104, Behaviour 93 names the re-read after a compaction "Conversation summarised", "and
// its cell holds nothing else". Alerts are proved by rewriteAlerts.test.ts and rewriteAlertLive.test.ts.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NAMES: { cause: RewriteCause; name: string }[] = [
  { cause: 'compaction', name: 'Conversation summarised' },
  { cause: 'expiry', name: 'Cache timed out' },
  { cause: 'model switch', name: 'Model changed' },
  { cause: 'early prefix change', name: 'Start of the prompt changed' },
  { cause: 'unknown', name: 'Cause not found' },
];

const MODES: { mode: Mode }[] = [{ mode: 'regular' }, { mode: 'accessible' }];

describe('the plain name of a cause', () => {
  it.each(NAMES)('is "$name" for $cause', ({ cause, name }) => {
    expect(causeName(cause)).toBe(name);
  });

  it('is followed by what changed for an early prefix change', () => {
    const rewrite: Rewrite = { tokens: 40_000, cause: 'early prefix change', changed: ['tools'], isRecorded: false, also: [], isDetailMissing: false, extra: null };

    expect(causeLabel(rewrite)).toBe('Start of the prompt changed: tools');
  });
});

const write = (id: string, at: number, tokens = 40_000): string => req(id, at, { write5m: tokens });
const switched = (id: string, at: number): string => assistant({ id, at, model: SWITCHED_MODEL, usage: { write5m: 40_000 } });

/** Two recorded requests a minute apart, the second with more tools. */
const toolsChanged = (): string[] =>
  recordedLines([
    { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 40_000 }, model: REPLAY_MODEL },
    { id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 40_000 }, model: REPLAY_MODEL, shape: 'more tools' },
  ]);

/** The Why re-read cells of the rows the session's Requests table opens on, its re-reads (Behaviour 52). */
const whyCells = (lines: string[]): string[] => requestColumn(viewMarkup(session(lines)), 'why re-read');

describe("the Why re-read column of a session's page", () => {
  const shown: { cause: RewriteCause; name: string; lines: string[] }[] = [
    { cause: 'compaction', name: 'conversation summarised', lines: [write('msg_1', T0), compaction(T0 + 30 * SEC), write('msg_2', T0 + MIN, 30_000)] },
    { cause: 'expiry', name: 'cache timed out', lines: [write('msg_1', T0), write('msg_2', T0 + 6 * MIN)] },
    { cause: 'model switch', name: 'model changed', lines: [write('msg_1', T0), switched('msg_2', T0 + MIN)] },
    { cause: 'early prefix change', name: 'start of the prompt changed: tools', lines: toolsChanged() },
  ];

  // The session's first request is no re-read, so each table opens on one row.
  it.each(shown)('reads "$name" for $cause', ({ name, lines }) => {
    expect(whyCells(lines)).toEqual([expect.stringContaining(name)]);
  });

  // The re-read's copy button (Behaviour 53) may stand in any cell, so it is left out.
  it('holds nothing but the name for a re-read that follows a compaction', () => {
    const markup = viewMarkup(session([write('msg_1', T0), compaction(T0 + 30 * SEC), write('msg_2', T0 + MIN, 30_000)]));
    const withoutCopy = markup.replace(/<button\b[\s\S]*?<\/button>/g, (button) => (COPY.test(button.toLowerCase()) ? '' : button));

    expect(requestColumn(withoutCopy, 'why re-read')).toEqual(['conversation summarised']);
  });

  // Round 3 item 2: one unknown rewrite keeps its own reason. With no request record the detail is missing; two
  // recorded requests of the same shape show no change.
  const unchanged = (): string[] =>
    recordedLines([
      { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 40_000 }, model: REPLAY_MODEL },
      { id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 40_000 }, model: REPLAY_MODEL },
    ]);
  const reasons: { reason: string; lines: string[] }[] = [
    { reason: 'the log lacks the detail', lines: [write('msg_1', T0), write('msg_2', T0 + MIN)] },
    { reason: 'nothing in the request changed', lines: unchanged() },
  ];

  it.each(reasons)('names the cause of one unknown rewrite with its reason, $reason', ({ reason, lines }) => {
    expect(whyCells(lines)).toEqual([expect.stringContaining(`cause not found: ${reason}`)]);
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 50: "Why the cache was re-read" is a table with the columns Cause,
// Times, Tokens, Cost and What to do, "the last at most 8 words per cell". The advice itself is not quoted.
describe('the What to do column of the totals', () => {
  /** Two re-reads of every cause. */
  const totals: RewriteTotals = {
    ...NO_REWRITES,
    causes: NO_REWRITES.causes.map((row) => ({ ...row, count: 2, tokens: 60_000, pricedTokens: 60_000 })),
    period: { from: T0, to: T0 + MIN },
  };

  const totalsMarkup = (mode: Mode): Promise<string> =>
    inMode(
      mode,
      async () => {
        const { RewriteTotalsTable } = await import('../ui/components/RewriteTotalsTable');
        return createElement(RewriteTotalsTable, { totals });
      },
      (page) => page.markup(),
    );

  it.each(MODES)('stands in a row whose Cause cell holds nothing but the name for compaction in $mode', async ({ mode }) => {
    const causes = tableHeaded(await totalsMarkup(mode), /what to do/).rows.map(([first = '']) => first);

    expect(causes.filter((cell) => cell.startsWith('conversation'))).toEqual(['conversation summarised']);
  });

  it.each(MODES)('says what to do about each cause in 1 to 8 words in $mode', async ({ mode }) => {
    const table = tableHeaded(await totalsMarkup(mode), /what to do/);
    const at = table.headings.findIndex((heading) => heading.includes('what to do'));
    const counts = NAMES.map(({ name }) => {
      const cell = table.rows.find((row) => (row[0] ?? '').startsWith(name.toLowerCase()))?.[at] ?? '';
      return { name, words: cell.split(/\s+/).filter((word) => word !== '').length };
    });
    expect(counts.filter(({ words }) => words < 1 || words > 8)).toEqual([]);
  });
});

// Settings names no cause (spec ui-declutter-and-cache-actions Behaviour 65: the switch's one help line is quoted
// whole). Text inside popovers is read too. The Guide no longer speaks of rewrite alerts (Behaviour 69).
describe('the rewrite alert lines', () => {
  const OLD_TERMS = ['model switch', 'early prefix change', 'unknown cause'];

  // The help line is read as printed, popovers left out: the count is rounded in Regular, with the exact count in
  // its tooltip, and printed exact in Accessible (spec ui-declutter-and-cache-actions, Data flow "A cost" step 4).
  const HELP: { mode: Mode; help: string }[] = [
    { mode: 'regular', help: 'when 20k tokens or more are re-read for a reason other than time.' },
    { mode: 'accessible', help: 'when 20,000 tokens or more are re-read for a reason other than time.' },
  ];

  it.each(HELP)('say in Settings when an alert comes and use no old term in $mode', async ({ mode, help }) => {
    fakeNotification('granted');
    const status: WindowsStatus = { available: true, hasEntry: false, hasIcon: false, entry: 'HKCU:\\Software\\Example\\entry-qx7', iconPath: null, removeCommand: 'Remove-Both-qx7' };

    const markup = await inMode(
      mode,
      async () => createElement((await import('../ui/screens/LiveSettings')).LiveSettings),
      (page) => page.markup(),
      [
        [['live'], liveResponse([])],
        [['live', 'windows'], status],
      ],
    );

    const text = textOf(markup);
    expect({ help: said(markup).includes(help), old: OLD_TERMS.filter((term) => text.includes(term)) }).toEqual({ help: true, old: [] });
  });
});

describe('the copied table', () => {
  const copied: { term: string; name: string; lines: string[] }[] = [
    { term: 'compaction', name: 'conversation summarised', lines: [write('msg_1', T0), compaction(T0 + 30 * SEC), write('msg_2', T0 + MIN, 30_000)] },
    { term: 'expiry', name: 'cache timed out', lines: [write('msg_1', T0), write('msg_2', T0 + 6 * MIN)] },
    { term: 'model switch', name: 'model changed', lines: [write('msg_1', T0), switched('msg_2', T0 + MIN)] },
    { term: 'early prefix change', name: 'start of the prompt changed', lines: toolsChanged() },
    { term: 'unknown', name: 'cause not found', lines: [write('msg_1', T0), write('msg_2', T0 + MIN)] },
  ];

  it.each(copied)("keeps the glossary's term $term", ({ term, name, lines }) => {
    const [before, request] = own(session(lines));
    if (before === undefined || request === undefined || request.rewrite === null) throw new Error('the second request of the fixture is no rewrite');

    const cell = (tableOf(rewriteTable(before, request, request.rewrite)).rows[1]?.[COL.cause] ?? '').toLowerCase();

    expect({ term: cell.includes(term), name: cell.includes(name) }).toEqual({ term: true, name: false });
  });
});

// Behaviour 36's four entries, with the facts it gives for each: cold return is Behaviour 16's, tie Behaviour 2's.
// A definition is the 300 characters after its term, in lower case.
const NEW_ENTRIES: { term: string; facts: RegExp[] }[] = [
  { term: 'Break', facts: [/\baway gap (?:that|which)\b[^.]{0,20}\bended\b/] },
  { term: 'Cold return', facts: [/\bbreak\b/, /\brequest\b/, /\brewrite\b/, /\bexpir(?:y|ed)\b|\btimed out\b/] },
  { term: 'Verdict', facts: [/\bsentence\b/, /\bquestion\b/, /\bhow (?:much|many)\b/, /\bhistory\b/] },
  { term: 'Tie', facts: [/\bcosts?\b/, /\b2\s?(?:%|percent)/, /\bactual(?:ly)?\b|\bwas paid\b/] },
];

describe('the glossary document', () => {
  // Behaviour 36 names the entry: break, an away gap that has ended. An entry is a line that opens with the term.
  it('has an entry for Break', () => {
    expect(readRepoFile('../../docs/CONTEXT.md')).toMatch(/^[#|*\s-]*Break(?:\.?\*\*|\s*[:|(]|\s+-|\s*$)/im);
  });

  it.each(NEW_ENTRIES)('defines $term in its entry', ({ term, facts }) => {
    const entry = new RegExp(`^[#|*\\s-]*${term}(?:\\.?\\*\\*|\\s*[:|(]|\\s+-|\\s*$)([\\s\\S]{0,300})`, 'im').exec(readRepoFile('../../docs/CONTEXT.md'));
    const definition = (entry?.[1] ?? '').replace(/[*_`]/g, '').replace(/\s+/g, ' ').toLowerCase();

    expect(facts.filter((fact) => !fact.test(definition)).map(String)).toEqual([]);
  });
});
