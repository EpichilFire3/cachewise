import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHistory } from '../core/replay';
import type { Rewrite, RewriteCause, RewriteTotals } from '../core/rewrites';
import type { SessionView } from '../core/sessions';
import { causeAdvice, causeLabel, causeName } from '../core/wording';
import type { ReplayResponse } from '../server/app';
import type { WindowsStatus } from '../server/windowsNotify';
import { rewriteTable } from '../ui/lib/rewriteTable';
import { Guide } from '../ui/screens/Guide';
import { inMode, type Mode } from './chartTipsRig';
import { COL, tableOf } from './copyRewriteFixtures';
import { restoreStorage } from './displayModeRig';
import { assistant, compaction, own, SEC, T0 } from './jsonl';
import { fakeNotification, textOf } from './liveFixtures';
import { MIN, PRICES, REPLAY_MODEL, req, session } from './replayFixtures';
import { recordedLines } from './requestRecords';
import { NO_REWRITES, SWITCHED_MODEL } from './rewriteTotalsFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';
import { readRepoFile } from './theme';

// Spec e4-replay-and-session-pages Behaviour 32, 33 and 36: each rewrite cause's plain name and the line saying
// what to do about it, where each is printed, and the glossary's term kept in the copied table. Both names and
// lines are the spec's own words. Alerts are proved by rewriteAlerts.test.ts and rewriteAlertLive.test.ts.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const NAMES: { cause: RewriteCause; name: string }[] = [
  { cause: 'compaction', name: 'Conversation compacted' },
  { cause: 'expiry', name: 'Cache timed out' },
  { cause: 'model switch', name: 'Model changed' },
  { cause: 'early prefix change', name: 'Start of the prompt changed' },
  { cause: 'unknown', name: 'Cause not found' },
];

const COMPACTION_LINE =
  'Nothing to fix: a summary is a new start. Compacting just before a break, while the cache is warm, costs less than compacting after it.';
const EXPIRY_LINE = 'Come back inside the cache window, or use the 1-hour window. Notify before cold, in Settings, can call you back in time.';
const MODEL_LINE = 'Pick the model at the start: each model keeps a cache of its own.';
const PREFIX_LINE = 'Change tools, MCP servers, the system prompt and settings between sessions, not during one.';

const MODES: { mode: Mode }[] = [{ mode: 'regular' }, { mode: 'accessible' }];

/** The replay the Guide reads: one priced request that wrote 100,000 tokens for 1 hour. */
const guideReplay = (): ReplayResponse => ({
  logDir: '/logs/checked-here',
  found: true,
  replay: replayHistory([session([req('msg_1', T0, { write1h: 100_000 })])], PRICES),
  hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } },
});

const occurrences = (text: string, part: string): number => text.split(part.toLowerCase()).length - 1;

describe('the plain name of a cause', () => {
  it.each(NAMES)('is "$name" for $cause', ({ cause, name }) => {
    expect(causeName(cause)).toBe(name);
  });

  it('is followed by what changed for an early prefix change', () => {
    const rewrite: Rewrite = { tokens: 40_000, cause: 'early prefix change', changed: ['tools'], isRecorded: false, also: [], isDetailMissing: false, extra: null };

    expect(causeLabel(rewrite)).toBe('Start of the prompt changed: tools');
  });
});

describe('the line saying what to do', () => {
  const lines: { cause: RewriteCause; line: string }[] = [
    { cause: 'compaction', line: COMPACTION_LINE },
    { cause: 'expiry', line: EXPIRY_LINE },
    { cause: 'model switch', line: MODEL_LINE },
    { cause: 'early prefix change', line: PREFIX_LINE },
  ];

  it.each(lines)('is the line of the spec for $cause', ({ cause, line }) => {
    expect(causeAdvice(cause)).toBe(line);
  });

  // The explanations are today's and the ticket does not quote them: each reason has its own.
  it('says nothing to do for each reason an unknown cause has, with its explanation', () => {
    const [missing, same] = [causeAdvice('unknown', true), causeAdvice('unknown', false)];

    expect({ missing, same, differ: missing !== same }).toEqual({ missing: expect.stringMatching(/^Nothing to do: \S/), same: expect.stringMatching(/^Nothing to do: \S/), differ: true });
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

/**
 * The Rewrites section of the session in the mode: what is printed, no popover opened, lower case. With `belowTable`,
 * only what is printed after the first table closes: the working a cause cell's tip prints inside the rows is left out.
 */
const rewritesText = (view: SessionView, mode: Mode, belowTable = false): Promise<string> =>
  inMode(
    mode,
    async () => {
      const { Rewrites } = await import('../ui/components/Rewrites');
      return createElement(Rewrites, { session: view });
    },
    (page) => {
      const markup = page.markup();
      if (!belowTable) return said(markup);
      const end = markup.indexOf('</table>');
      if (end < 0) throw new Error('the Rewrites section prints no table');
      return said(markup.slice(end + '</table>'.length));
    },
  );

describe("a session's Rewrites section", () => {
  const shown: { cause: RewriteCause; name: string; lines: string[] }[] = [
    { cause: 'compaction', name: 'conversation compacted', lines: [write('msg_1', T0), compaction(T0 + 30 * SEC), write('msg_2', T0 + MIN, 30_000)] },
    { cause: 'expiry', name: 'cache timed out', lines: [write('msg_1', T0), write('msg_2', T0 + 6 * MIN)] },
    { cause: 'model switch', name: 'model changed', lines: [write('msg_1', T0), switched('msg_2', T0 + MIN)] },
    { cause: 'early prefix change', name: 'start of the prompt changed: tools', lines: toolsChanged() },
  ];

  it.each(shown)('reads "$name" for $cause', async ({ name, lines }) => {
    expect(await rewritesText(session(lines), 'regular')).toContain(name);
  });

  // Two expiry rewrites and one compaction: one line for each cause, none for a cause that is absent.
  it.each(MODES)('prints one line for each cause present in $mode', async ({ mode }) => {
    const view = session([write('msg_1', T0), write('msg_2', T0 + 6 * MIN), write('msg_3', T0 + 12 * MIN), compaction(T0 + 13 * MIN), write('msg_4', T0 + 14 * MIN, 30_000)]);

    const text = await rewritesText(view, mode, true);

    expect({
      expiry: occurrences(text, EXPIRY_LINE),
      compaction: occurrences(text, COMPACTION_LINE),
      model: occurrences(text, MODEL_LINE),
      prefix: occurrences(text, PREFIX_LINE),
    }).toEqual({ expiry: 1, compaction: 1, model: 0, prefix: 0 });
  });

  // Round 3 item 2: one unknown rewrite keeps its own reason. With no request record the detail is missing; two
  // recorded requests of the same shape show no change.
  const unchanged = (): string[] =>
    recordedLines([
      { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 40_000 }, model: REPLAY_MODEL },
      { id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 40_000 }, model: REPLAY_MODEL },
    ]);
  const reasons: { reason: string; lines: string[]; isDetailMissing: boolean }[] = [
    { reason: 'the log lacks the detail', lines: [write('msg_1', T0), write('msg_2', T0 + MIN)], isDetailMissing: true },
    { reason: 'nothing in the request changed', lines: unchanged(), isDetailMissing: false },
  ];

  it.each(reasons)('names the cause of one unknown rewrite with its reason, $reason', async ({ reason, lines }) => {
    expect(await rewritesText(session(lines), 'regular')).toContain(`cause not found: ${reason}`);
  });

  // The line of each reason is today's explanation, which the spec does not quote: it is told from the other
  // reason's line and from the totals' line of both by causeAdvice, whose own lines are tested above.
  it.each(reasons.flatMap((row) => MODES.map(({ mode }) => ({ ...row, mode }))))('prints the line of that reason alone for "$reason" in $mode', async ({ lines, isDetailMissing, mode }) => {
    const text = await rewritesText(session(lines), mode, true);

    const has = (line: string): boolean => text.includes(line.toLowerCase());
    expect({ own: has(causeAdvice('unknown', isDetailMissing)), other: has(causeAdvice('unknown', !isDetailMissing)), both: has(causeAdvice('unknown')) }).toEqual({
      own: true,
      other: false,
      both: false,
    });
  });
});

describe('the Sessions totals', () => {
  /** By default two expiry rewrites and one model switch; no rewrite of any other cause. */
  const totals = (counts: Partial<Record<RewriteCause, number>> = { expiry: 2, 'model switch': 1 }): RewriteTotals => {
    return {
      ...NO_REWRITES,
      causes: NO_REWRITES.causes.map((row) => {
        const count = counts[row.cause] ?? 0;
        return { ...row, count, tokens: count * 30_000, pricedTokens: count * 30_000 };
      }),
      period: { from: T0, to: T0 + MIN },
    };
  };

  it.each(MODES)('print the line in the row of each cause with a rewrite, and in no other, in $mode', async ({ mode }) => {
    const markup = await inMode(
      mode,
      async () => {
        const { RewriteTotalsTable } = await import('../ui/components/RewriteTotalsTable');
        return createElement(RewriteTotalsTable, { totals: totals() });
      },
      (page) => withoutPopovers(page.markup()),
    );

    const rows = [...markup.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => said(m[0]));
    const has = (name: string, line: string): boolean | undefined => rows.find((row) => row.startsWith(name))?.includes(line.toLowerCase());
    expect({
      expiry: has('cache timed out', EXPIRY_LINE),
      model: has('model changed', MODEL_LINE),
      compaction: has('conversation compacted', COMPACTION_LINE),
      prefix: has('start of the prompt changed', PREFIX_LINE),
      unknown: has('cause not found', 'nothing to do:'),
    }).toEqual({ expiry: true, model: true, compaction: false, prefix: false, unknown: false });
  });

  // Round 3 item 2: a total can hold rewrites of both reasons, so its one line gives them as alternatives. The
  // ruling words the line only as an example; the facts are read by the words it uses for them.
  it.each(MODES)('give the two reasons of an unknown cause as alternatives in one line in $mode', async ({ mode }) => {
    const markup = await inMode(
      mode,
      async () => {
        const { RewriteTotalsTable } = await import('../ui/components/RewriteTotalsTable');
        return createElement(RewriteTotalsTable, { totals: totals({ unknown: 2 }) });
      },
      (page) => withoutPopovers(page.markup()),
    );

    const row = [...markup.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => said(m[0])).find((text) => text.startsWith('cause not found')) ?? '';
    const [, line = '', ...more] = row.split('nothing to do:');
    expect({
      more: more.length,
      missing: /\brecord\b.*\bmissing\b|\bmissing\b.*\brecord\b/.test(line),
      unchanged: /\bno change\b/.test(line),
      alternatives: /\bor\b/.test(line),
    }).toEqual({ more: 0, missing: true, unchanged: true, alternatives: true });
  });
});

// Round 3 item 4: what the Guide says of rewrite alerts names the three causes that send one (rewriteAlerts.test.ts)
// by their plain names. Settings names no cause (spec ui-declutter-and-cache-actions Behaviour 65: the switch's one help
// line is quoted whole). Text inside popovers is read too.
describe('the rewrite alert lines', () => {
  const ALERTING = ['model changed', 'start of the prompt changed', 'cause not found'];
  const OLD_TERMS = ['model switch', 'early prefix change', 'unknown cause'];
  const PLAIN = { missing: [], old: [] };

  const namesIn = (text: string): { missing: string[]; old: string[] } => ({
    missing: ALERTING.filter((name) => !text.includes(name)),
    old: OLD_TERMS.filter((term) => text.includes(term)),
  });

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

    expect({ help: said(markup).includes(help), old: namesIn(textOf(markup)).old }).toEqual({ help: true, old: [] });
  });

  // The Guide keeps the terms elsewhere: beside the plain names in the glossary, and "model switch" in what it says
  // of exposure. Only its paragraphs, list items and definitions that speak of an alert are read.
  it.each(MODES)('name the causes by their plain names in the Guide in $mode', async ({ mode }) => {
    const markup = await inMode(
      mode,
      async () => createElement((await import('../ui/screens/Guide')).Guide),
      (page) => page.markup(),
      [[['replay'], guideReplay()]],
    );

    const passages = [...markup.matchAll(/(?:<dt\b[^>]*>[\s\S]*?<\/dt>\s*)?<(p|li|dd)\b[^>]*>[\s\S]*?<\/\1>/g)].map((m) => textOf(m[0]));
    expect(namesIn(passages.filter((text) => /\balerts?\b/.test(text)).join(' '))).toEqual(PLAIN);
  });
});

describe('the copied table', () => {
  const copied: { term: string; name: string; lines: string[] }[] = [
    { term: 'compaction', name: 'conversation compacted', lines: [write('msg_1', T0), compaction(T0 + 30 * SEC), write('msg_2', T0 + MIN, 30_000)] },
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

describe("the Guide's glossary", () => {
  function glossaryText(): string {
    const markup = renderSeeded([[['replay'], guideReplay()]], createElement(Guide, {}), NOW);
    const headings = [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ at: m.index ?? 0, text: textOf(m[2] ?? '') }));
    const from = headings.find((h) => h.text.includes('glossary'))?.at;
    if (from === undefined) throw new Error('the Guide has no Glossary heading');
    return textOf(markup.slice(from, headings.find((h) => h.at > from && h.text.includes('how it works'))?.at ?? markup.length));
  }

  // Beside: no more than 25 characters between the two, in either order.
  it.each(NAMES)('gives "$name" beside $cause', ({ cause, name }) => {
    const plain = name.toLowerCase();

    expect(glossaryText()).toMatch(new RegExp(`${plain}.{0,25}\\b${cause}\\b|\\b${cause}\\b.{0,25}${plain}`));
  });

  // Not "break-even", which is an entry of its own.
  it.each(NEW_ENTRIES)('defines $term', ({ term, facts }) => {
    const definitions = [...glossaryText().matchAll(new RegExp(`\\b${term.toLowerCase()}\\b(?!-)(?=(.{0,300}))`, 'g'))].map((m) => m[1] ?? '');

    const missing = definitions.map((text) => facts.filter((fact) => !fact.test(text)));

    expect(missing).toContainEqual([]);
  });
});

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
