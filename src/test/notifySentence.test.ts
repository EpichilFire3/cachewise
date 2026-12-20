import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { replayHook, type HookReplay as Hook, type HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import { HookReplay } from '../ui/screens/HookReplay';
import { HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { bothSheets, declared, elementWithValues, inMedia, openAncestors } from './theme';
import { selects } from './timeAxisRig';

// Spec e4-replay-and-session-pages Behaviour 20 and 21, Failure 40: Notify before cold opens with "At your current
// timing, <M> minutes before cold, cachewise would have sent <K> notifications over <D> days. The most they could have
// saved is <cost statement of the ceiling>: no log says why you came back.", and its table becomes blocks of labelled
// values at 40rem and below. Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

const exact = (value: number): Money => ({ point: value, low: value, high: value });

const CURRENT: HookRow = {
  minutes: 10,
  current: true,
  notifies: 123,
  perDay: 6,
  nearMisses: { count: 41, money: exact(17.75), tokens: 2_300_000, pricedTokens: 2_300_000 },
  ceiling: { count: 72, money: exact(45.93), tokens: 5_100_000, pricedTokens: 5_100_000 },
  backInTime: 38,
  neverResumed: 13,
};

const OTHER: HookRow = {
  minutes: 5,
  current: false,
  notifies: 99,
  perDay: 4.7,
  nearMisses: { count: 30, money: exact(11.25), tokens: 1_900_000, pricedTokens: 1_900_000 },
  ceiling: { count: 60, money: exact(33.21), tokens: 4_700_000, pricedTokens: 4_700_000 },
  backInTime: 27,
  neverResumed: 12,
};

const hookOf = (rows: HookRow[], days: number): Hook => ({ gaps: 200, unpricedGaps: 0, rows, inputs: { prices: {}, days } });

const markupOf = (hook: Hook): string => withoutPopovers(renderSeeded([], createElement(HookReplay, { hook }), NOW));

/** The section as it is read, its heading left out. */
const textOf = (hook: Hook): string => said(markupOf(hook).replace(/<(h[1-6])\b[\s\S]*?<\/\1>/g, ''));

describe('the sentence of notify before cold', () => {
  it('opens with what the current timing would have sent and the most it could have saved', () => {
    expect(textOf(hookOf([OTHER, CURRENT], 21))).toMatch(
      /^at your current timing, 10 minutes before cold, cachewise would have sent 123 notifications over 21 days\. the most they could have saved is 5,100,000 tokens \(about \$45\.93[^)]*\): no log says why you came back\./,
    );
  });

  it('counts one notification in the singular', () => {
    const text = textOf(hookOf([{ ...CURRENT, notifies: 1 }], 1));

    expect(text).toMatch(/^at your current timing, 10 minutes before cold, cachewise would have sent 1 notification over 1 day\./);
  });

  // The turn ended at T0 on the 1-hour window and the person came back 90 minutes later, so one notification at 10
  // minutes before cold. The first and last requests are 48 hours apart.
  it('counts the days of the loaded history', () => {
    const gap = liveSession([humanPrompt(T0 - 5 * SEC), liveReq('msg_end', T0, WAKE_1H, 'end_turn'), humanPrompt(T0 + 90 * MIN)]);
    const last = liveSession([liveReq('msg_last', T0 + 48 * HOUR, WAKE_1H, 'tool_use')], 'sess-last');

    expect(textOf(replayHook([gap, last], 10, T0 + 100 * HOUR))).toContain('would have sent 1 notification over 2 days.');
  });
});

describe('the table at 40rem and below', () => {
  const NARROW = inMedia(/max-width\s*:\s*40rem|width\s*<=\s*40rem/);
  /** The columns' words, as hookReplayScreens.test.ts names them. */
  const LABELS = ['notif', 'day', 'near miss', 'ceiling', 'back in time', 'never resumed'];

  /** Each opening tag of the table's rows or cells, with the elements around it. */
  const tagsOf = (markup: string, tag: RegExp) =>
    [...markup.matchAll(tag)].map((m) => ({ at: m.index ?? 0, chain: [...openAncestors(markup, m.index ?? 0, elementWithValues), elementWithValues(m[0])] }));

  it('makes each row a block of labelled values at 40rem and below', () => {
    const markup = markupOf(hookOf([OTHER, CURRENT], 21));
    const rows = tagsOf(markup, /<tr\b[^>]*>(?=(?:(?!<\/tr>)[\s\S])*<td\b)/g);
    const narrow = bothSheets.filter(NARROW);
    const reaching = (chains: ReturnType<typeof tagsOf>, props: string[]): string[] =>
      chains.map(({ chain }) => declared(narrow.filter((rule) => rule.selectors.some((selector) => selects(selector, chain))), props).at(-1) ?? 'none given');

    // A label is written in the row, or is an attribute that generated content prints.
    const printsAttributes = declared(bothSheets.filter((rule) => rule.selectors.some((s) => /::?(?:before|after)/.test(s))), ['content']).some((value) => value.startsWith('attr('));
    const labelsIn = rows.map(({ at }) => {
      const row = markup.slice(at, markup.indexOf('</tr>', at));
      const attributes = [...row.matchAll(/\sdata-[\w-]+="([^"]*)"/g)].map((m) => m[1] ?? '').join(' ').toLowerCase();
      return [said(row), ...[attributes].filter(() => printsAttributes)].join(' ');
    });

    expect({
      blocks: reaching(rows, ['display']).map((value) => /^(?:block|grid|flex)$/.test(value)),
      unlabelled: labelsIn.map((text) => LABELS.filter((label) => !text.includes(label))),
    }).toEqual({ blocks: [true, true], unlabelled: [[], []] });
  });

  // Behaviour 21: "at 40rem and below each row becomes a block of labelled values", so above 40rem the rows are table
  // rows: no rule outside the 40rem query, whatever its width, makes a row or a cell a block.
  it('stacks the rows at no width but 40rem', () => {
    const markup = markupOf(hookOf([OTHER, CURRENT], 21));
    const cells = tagsOf(markup, /<t[rd]\b[^>]*>/g);
    const elsewhere = bothSheets.filter((rule) => !NARROW(rule) && (rule.media === null || /max-width|width\s*<=/.test(rule.media)));

    const displays = cells.flatMap(({ chain }) => declared(elsewhere.filter((rule) => rule.selectors.some((selector) => selects(selector, chain))), ['display']));

    expect({ cells: cells.length > 0, stacking: displays.filter((value) => /^(?:block|grid|flex)$/.test(value)) }).toEqual({ cells: true, stacking: [] });
  });

  // Behaviour 21: "At 1440 wide no column is cut off or scrolled". Read as rules: no rule gives the table or a cell a
  // width or least width that is not its panel's, or hides what overflows a cell.
  it('keeps the table within its panel at any wider width', () => {
    const markup = markupOf(hookOf([OTHER, CURRENT], 21));
    const table = tagsOf(markup, /<table\b[^>]*>/g);
    const cells = tagsOf(markup, /<t[rdh]\b[^>]*>/g);
    const outside = bothSheets.filter((rule) => !NARROW(rule));
    const reaching = (chains: ReturnType<typeof tagsOf>, props: string[]): string[] =>
      chains.flatMap(({ chain }) => declared(outside.filter((rule) => rule.selectors.some((selector) => selects(selector, chain))), props));

    expect({
      table: table.length,
      widths: reaching(table, ['width', 'inline-size']).filter((value) => !/^(?:100%|auto)$/.test(value)),
      least: reaching(table, ['min-width', 'min-inline-size']).filter((value) => !/^(?:0(?:px|rem)?|auto|none)$/.test(value)),
      clipped: reaching(cells, ['overflow', 'overflow-x']).filter((value) => /hidden|clip/.test(value)),
    }).toEqual({ table: 1, widths: [], least: [], clipped: [] });
  });
});
