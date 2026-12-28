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
import { bothSheets, declared, elementWithValues, openAncestors, splitTop, type Rule } from './theme';
import { selects } from './timeAxisRig';

// Spec e4-replay-and-session-pages Behaviour 20 and 21, Failure 40: Notify before cold opens with "At your current
// timing, <M> before cold, cachewise would have sent <K> notifications over <D> days. The most they could have saved is
// <cost statement of the ceiling>: no log says why you came back.", and its table becomes blocks of labelled values at
// 40rem and below. Its figures and lengths are in the format of spec ui-declutter Behaviour 2 to 4 (ticket #93):
// "10 min", "5.1M tokens (~$46)". Text is lower case.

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
      /^at your current timing, 10 min before cold, cachewise would have sent 123 notifications over 21 days\. the most they could have saved is 5\.1m tokens \(~\$46(?![\d,.])[^)]*\): no log says why you came back\./,
    );
  });

  it('counts one notification in the singular', () => {
    const text = textOf(hookOf([{ ...CURRENT, notifies: 1 }], 1));

    // Spec ui-declutter Behaviour 4 gives no form for a length of one day, so the count alone is read after "over".
    expect(text).toMatch(/^at your current timing, 10 min before cold, cachewise would have sent 1 notification over /);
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
  const REM_PX = 16;
  const NARROW_PX = 40 * REM_PX;
  const WIDE_PX = 1440;

  /** The widths in px a media query list matches, one range per comma-separated query; a query with no width bound spans every width. */
  const rangesOf = (media: string): { min: number; max: number }[] =>
    splitTop(media.replace(/^@media\s*/i, '').toLowerCase(), ',').map((query) => {
      const px = (n: string | undefined, unit: string | undefined): number => parseFloat(n ?? '0') * (unit === 'px' ? 1 : REM_PX);
      let min = 0;
      let max = Infinity;
      for (const m of query.matchAll(/(min|max)-width\s*:\s*([\d.]+)(px|rem|em)/g)) {
        if (m[1] === 'min') min = Math.max(min, px(m[2], m[3]));
        else max = Math.min(max, px(m[2], m[3]));
      }
      for (const m of query.matchAll(/\bwidth\s*(<=|>=|<|>)\s*([\d.]+)(px|rem|em)/g)) {
        if (m[1]?.startsWith('<')) max = Math.min(max, px(m[2], m[3]));
        else min = Math.max(min, px(m[2], m[3]));
      }
      for (const m of query.matchAll(/([\d.]+)(px|rem|em)\s*(?:<=|<)\s*width/g)) min = Math.max(min, px(m[1], m[2]));
      return { min, max };
    });

  /** Whether the rule applies at a viewport this wide: unconditional, or in a media query one of whose ranges includes the width. */
  const appliesAt =
    (width: number) =>
    (rule: Rule): boolean =>
      rule.media === null || rangesOf(rule.media).some((range) => range.min <= width && width <= range.max);
  /** Rules inside a media query that includes the width: the ones that make a narrow viewport differ. */
  const conditionallyAt =
    (width: number) =>
    (rule: Rule): boolean =>
      rule.media !== null && appliesAt(width)(rule);
  const STACKS = /^(?:block|grid|flex)$/;

  /** The columns' words, as hookReplayScreens.test.ts names them. */
  const LABELS = ['notif', 'day', 'near miss', 'ceiling', 'back in time', 'never resumed'];

  /** Each opening tag of the table's rows or cells, with the elements around it. */
  const tagsOf = (markup: string, tag: RegExp) =>
    [...markup.matchAll(tag)].map((m) => ({ at: m.index ?? 0, chain: [...openAncestors(markup, m.index ?? 0, elementWithValues), elementWithValues(m[0])] }));

  it('makes each row a block of labelled values at 40rem and below', () => {
    const markup = markupOf(hookOf([OTHER, CURRENT], 21));
    const rows = tagsOf(markup, /<tr\b[^>]*>(?=(?:(?!<\/tr>)[\s\S])*<td\b)/g);
    const reaching = (chains: ReturnType<typeof tagsOf>, props: string[], width: number): string[] =>
      chains.map(({ chain }) => declared(bothSheets.filter(conditionallyAt(width)).filter((rule) => rule.selectors.some((selector) => selects(selector, chain))), props).at(-1) ?? 'none given');

    // A label is written in the row, or is an attribute that generated content prints.
    const printsAttributes = declared(bothSheets.filter((rule) => rule.selectors.some((s) => /::?(?:before|after)/.test(s))), ['content']).some((value) => value.startsWith('attr('));
    const labelsIn = rows.map(({ at }) => {
      const row = markup.slice(at, markup.indexOf('</tr>', at));
      const attributes = [...row.matchAll(/\sdata-[\w-]+="([^"]*)"/g)].map((m) => m[1] ?? '').join(' ').toLowerCase();
      return [said(row), ...[attributes].filter(() => printsAttributes)].join(' ');
    });

    expect({
      blocks: reaching(rows, ['display'], NARROW_PX).map((value) => STACKS.test(value)),
      blocksOnAPhone: reaching(rows, ['display'], 320).map((value) => STACKS.test(value)),
      unlabelled: labelsIn.map((text) => LABELS.filter((label) => !text.includes(label))),
    }).toEqual({ blocks: [true, true], blocksOnAPhone: [true, true], unlabelled: [[], []] });
  });

  // Behaviour 21: "At 1440 wide no column is cut off or scrolled; at 40rem and below each row becomes a block of
  // labelled values." Every media query is read as its list of ranges, and the rules that apply at 1440 wide (90rem),
  // whatever range of the list they sit in, make no row or cell a block: at 1440 the table is a table. The wider
  // bounds of the stacking ranges are not asserted.
  it('leaves the rows and cells as table parts at 1440 wide', () => {
    const markup = markupOf(hookOf([OTHER, CURRENT], 21));
    const cells = tagsOf(markup, /<t[rd]\b[^>]*>/g);
    const elsewhere = bothSheets.filter(appliesAt(WIDE_PX));

    const displays = cells.flatMap(({ chain }) => declared(elsewhere.filter((rule) => rule.selectors.some((selector) => selects(selector, chain))), ['display']));

    expect({ cells: cells.length > 0, stacking: displays.filter((value) => STACKS.test(value)) }).toEqual({ cells: true, stacking: [] });
  });

  // Behaviour 21: "At 1440 wide no column is cut off or scrolled". Read as rules: at 1440 wide no rule gives the table
  // or a cell a width or least width that is not its panel's, or hides what overflows a cell.
  it('keeps the table within its panel at 1440 wide', () => {
    const markup = markupOf(hookOf([OTHER, CURRENT], 21));
    const table = tagsOf(markup, /<table\b[^>]*>/g);
    const cells = tagsOf(markup, /<t[rdh]\b[^>]*>/g);
    const outside = bothSheets.filter(appliesAt(WIDE_PX));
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
