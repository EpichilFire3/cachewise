import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../core/sessions';
import { stripMarks } from '../core/turnStrip';
import type { SessionDetailResponse } from '../server/app';
import { TurnStrip } from '../ui/components/TurnStrip';
import { hoverWorking, inMode, type Mode, triggersIn } from './chartTipsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { HOUR, T0 } from './jsonl';
import { MIN, req, session } from './replayFixtures';
import { renderSeeded } from './screens';
import { requestColumn, topText, unlabelled, viewMarkup } from './sessionPageRig';
import { said } from './statementText';
import { sessionsResponse } from './themeScreens';

// Spec ui-declutter-and-cache-actions Behaviour 94: a re-read's figures are the same in the lead, in its row under the chip
// "Re-reads" and at its mark on the turn strip. A request re-reads what the request before it cached and it did not read,
// at most what it wrote. A re-read token costs $1.15 per million more (PRICE, replayFixtures.ts). Text is lower case.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The page of the view in the mode, which opens on the chip Re-reads. */
function onPage<T>(mode: Mode, view: SessionView, read: (page: ModePage) => T | Promise<T>): Promise<T> {
  const detail: SessionDetailResponse = { ...view, notifies: [] };
  const data: [QueryKey, unknown][] = [
    [['sessions'], sessionsResponse()],
    [['sessions', view.id], detail],
  ];
  return inMode(mode, async () => createElement((await import('../ui/screens/SessionDetail')).SessionDetail, { id: view.id }), read, data);
}

/**
 * Re-reads of 229,400, 229,300 and 229,200 tokens: 687,900, which reads 688K where the three rounded rows, 229K each, add
 * up to 687K. Each request sends 5,000 more tokens that are no part of its re-read.
 */
const threeReReads = (): SessionView =>
  session([
    req('msg_1', T0, { write5m: 300_000 }),
    req('msg_2', T0 + 6 * MIN, { write5m: 229_400, input: 5_000 }),
    req('msg_3', T0 + 12 * MIN, { write5m: 229_300, input: 5_000 }),
    req('msg_4', T0 + 18 * MIN, { write5m: 229_200, input: 5_000 }),
  ]);

describe('the rows under Re-reads', () => {
  // Accessible prints every digit.
  it('add up to the 688K of the lead before rounding', async () => {
    const exact = await onPage('accessible', threeReReads(), (page) => {
      const markup = page.markup();
      return { lead: topText(markup).includes('687,900'), rows: requestColumn(markup, 'tokens re-read').map((cell) => /[\d,]+/.exec(cell)?.[0]).sort() };
    });

    expect({ rounded: unlabelled(viewMarkup(threeReReads()), { 'tokens re-read': '688k' }), ...exact }).toEqual({ rounded: [], lead: true, rows: ['229,200', '229,300', '229,400'] });
  });

  // 687,900 x 1.15e-6 = 0.791, and 0.264 a row. A whole request costs 0.29.
  it("give each re-read its own extra cost beside the lead's total", () => {
    const markup = viewMarkup(threeReReads());

    expect({ lead: unlabelled(markup, { 'extra cost': '~$0.79' }), rows: requestColumn(markup, 'extra cost').map((cell) => /~\$[\d.]+/.exec(cell)?.[0]) }).toEqual({ lead: [], rows: ['~$0.26', '~$0.26', '~$0.26'] });
  });
});

/** The second request read 21,000 of the 100,000 cached, so it re-read 79,000; it wrote 90,000 and sent 114,000 in all. */
const partly = (): SessionView => session([req('msg_1', T0, { write5m: 100_000 }), req('msg_2', T0 + MIN, { read: 21_000, write5m: 90_000, input: 3_000 })]);

const RE_READ = /\b79(?:,000|k)\b/i;
const OTHER_COUNTS = /\b(?:90|100|114)(?:,000|k)\b/i;

describe("a re-read's mark on the turn strip", () => {
  it("prints the tokens re-read at a re-read's mark", () => {
    const text = said(renderSeeded([], createElement(TurnStrip, { marks: stripMarks(partly()), onPress: () => undefined }), T0 + HOUR));

    expect({ reRead: RE_READ.test(text), other: OTHER_COUNTS.exec(text)?.[0] }).toEqual({ reRead: true, other: undefined });
  });

  it("describes a re-read's mark by the figure of its row under Re-reads", async () => {
    const seen = await onPage('regular', partly(), async (page) => {
      const mark = elementsIn(page.root).filter((e) => e.hasAttribute('data-tip'))[1];
      const trigger = triggersIn(page.root).find(({ element }) => element === mark);
      if (mark === undefined || trigger === undefined) throw new Error('the second request has no mark with a description');
      const row = requestColumn(page.markup(), 'tokens re-read');
      return { row, description: `${mark.getAttribute('aria-label') ?? ''} ${(await hoverWorking(trigger)) ?? ''}` };
    });

    expect({ row: seen.row, reRead: RE_READ.test(seen.description), other: OTHER_COUNTS.exec(seen.description)?.[0] }).toEqual({ row: ['79k'], reRead: true, other: undefined });
  });
});
