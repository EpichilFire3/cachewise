import type { QueryKey } from '@tanstack/react-query';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Money, PriceFile } from '../core/pricing';
import { replayHistory } from '../core/replay';
import { buildSession, type SessionView } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import type { ReplayResponse } from '../server/app';
import { CostGraph } from '../ui/components/CostGraph';
import { PrefixBlocks } from '../ui/components/PrefixBlocks';
import { HowItWorks } from '../ui/screens/HowItWorks';
import { beyondFigure, inMode } from './chartTipsRig';
import { settle } from './detailsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { elementsIn, focusOnto } from './fakePage';
import { jsonl, T0 } from './jsonl';
import { tipsOn } from './moneyScan';
import { PREFIX, PRICE, REPLAY_MODEL, req } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said, tableHeaded, tips } from './statementText';

// Ticket #93 Behaviour 2, 3, 6 and 8 on the Guide's How it works: the worked example's sentence, the drawings'
// captions and the graph's marker each give the rounded tokens and the one estimate. The prefix is 100,000 tokens at
// $1 per million on the 1-hour window, its price not verified: read 0.01 (0.008 to 0.0125), written 0.20 (0.16 to
// 0.25). The example shown with no logs reads for $0.05 and writes for $1.00. Text is lower case (statementText.ts).

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const UNVERIFIED: PriceFile = { [REPLAY_MODEL]: { ...PRICE, verified: false } };

/** One request that wrote the prefix to the 1-hour cache. */
const oneWrite = (): SessionView => buildSession('sess-1', 'proj-a', parseTranscript(jsonl(req('msg_1', T0, { write1h: PREFIX }))), [], UNVERIFIED).view;

function replayOf(sessions: SessionView[]): [QueryKey, unknown][] {
  const response: ReplayResponse = {
    logDir: '/logs',
    found: sessions.length > 0,
    replay: replayHistory(sessions, UNVERIFIED),
    hook: { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } },
  };
  return [[['replay'], response]];
}

const howItWorks = async (): Promise<ReactElement> => createElement((await import('../ui/screens/HowItWorks')).HowItWorks);

/** Drags the time away to the minute. */
async function dragTo(page: ModePage, minutes: number): Promise<void> {
  const slider = elementsIn(page.root).find((e) => e.nodeName === 'INPUT' && (e.type === 'range' || e.getAttribute('type') === 'range'));
  if (slider === undefined) throw new Error('the screen shows no slider');
  slider.fire('pointerdown');
  focusOnto(slider);
  slider.edit(() => String(minutes));
  slider.fire('pointerup');
  slider.fire('change');
  await settle();
}

/** The sentence of the slider, up to the end of its first statement. */
const sentenceIn = (text: string): string => /your next message finds .*?\)/.exec(text)?.[0] ?? 'no sentence';

const READ_SAID = '100k tokens (~$0.01)';
const WRITTEN_SAID = '100k tokens (~$0.20)';

describe('the worked example', () => {
  const rows: { what: string; sessions: () => SessionView[]; away: number; stated: string }[] = [
    { what: 'a history', sessions: () => [oneWrite()], away: 60, stated: READ_SAID },
    { what: 'a history', sessions: () => [oneWrite()], away: 61, stated: WRITTEN_SAID },
    { what: 'no logs', sessions: () => [], away: 60, stated: '100k tokens (~$0.05)' },
    { what: 'no logs', sessions: () => [], away: 61, stated: '100k tokens (~$1.00)' },
  ];

  // The captions under the slider state both costs, so the sentence is read alone.
  it.each(rows)('states $stated when the time away is dragged to $away minutes over $what', async ({ sessions, away, stated }) => {
    const text = await inMode(
      'regular',
      howItWorks,
      async (page) => {
        await dragTo(page, away);
        return said(page.markup());
      },
      replayOf(sessions()),
    );

    expect(sentenceIn(text)).toContain(stated);
  });

  // Behaviour 6: a tooltip names no price. A chart's one popover is empty until a hover fills it.
  it("says the exact tokens and no model's price in a tooltip", () => {
    const texts = tips(renderSeeded(replayOf([oneWrite()]), createElement(HowItWorks), NOW)).filter((tip) => tip !== '');

    expect({ exact: texts.some((tip) => tip.startsWith('100,000 tokens.')), beyond: beyondFigure(texts) }).toEqual({ exact: true, beyond: [] });
  });

  // Behaviour 8: the words "at API prices" are the one line's, so the graph's panel goes without them.
  it('says "Cost of the next message" with no "at API prices" after it', () => {
    const text = said(renderSeeded(replayOf([oneWrite()]), createElement(HowItWorks), NOW));

    expect({ titled: text.includes('cost of the next message'), priced: text.includes('cost of the next message at api prices') }).toEqual({ titled: true, priced: false });
  });

  it('leaves at API prices out of the panel of the warm and cold drawings', async () => {
    const markup = await inMode(
      'regular',
      howItWorks,
      async (page) => {
        await dragTo(page, 60);
        return page.markup();
      },
      replayOf([oneWrite()]),
    );
    const panel = markup
      .split(/(?=<section\b)/)
      .map(said)
      .find((text) => text.includes(READ_SAID) && text.includes(WRITTEN_SAID));

    expect({ found: panel !== undefined, mentions: count(panel ?? '', 'at api prices') }).toEqual({ found: true, mentions: 0 });
  });
});

const READ_COST: Money = { point: 0.01, low: 0.008, high: 0.0125 };
const WRITE_COST: Money = { point: 0.2, low: 0.16, high: 0.25 };

const count = (text: string, phrase: string): number => text.toLowerCase().split(phrase).length - 1;

describe("the drawings' captions", () => {
  it('state the read and the cold cost while the cache is warm', () => {
    const text = said(renderToStaticMarkup(createElement(PrefixBlocks, { tokens: PREFIX, isRead: true, warmth: 0.5, cost: READ_COST, coldCost: WRITE_COST })));

    expect([READ_SAID, WRITTEN_SAID].filter((caption) => !text.includes(caption))).toEqual([]);
  });

  it('state the write cost on both drawings past the window', () => {
    const text = said(renderToStaticMarkup(createElement(PrefixBlocks, { tokens: PREFIX, isRead: false, warmth: 0, cost: WRITE_COST, coldCost: WRITE_COST })));

    expect(count(text, WRITTEN_SAID)).toBeGreaterThanOrEqual(2);
  });
});

describe("the cost graph's costs", () => {
  const GRAPH = { windowMinutes: 60, read: READ_COST, write: WRITE_COST, tokens: PREFIX };
  const graphAt = (awayMinutes: number): string => renderToStaticMarkup(createElement(CostGraph, { ...GRAPH, awayMinutes }));
  const graph = async (): Promise<ReactElement> => createElement((await import('../ui/components/CostGraph')).CostGraph, { ...GRAPH, awayMinutes: 20 });

  // Either estimate may stand elsewhere in the graph; the one the marker reads is there more often.
  const sides: { side: string; away: number; far: number; cost: string }[] = [
    { side: 'read', away: 60, far: 61, cost: '~$0.01' },
    { side: 'write', away: 61, far: 60, cost: '~$0.20' },
  ];

  it.each(sides)('read $cost on the marker at $away minutes', ({ away, far, cost }) => {
    expect(count(graphAt(away), cost)).toBeGreaterThan(count(graphAt(far), cost));
  });

  // Behaviour 8: the screen's one line says it, so the tips and the value cells do not.
  it('leave at API prices out of the chart tips', async () => {
    const texts = (await inMode('regular', graph, (page) => tipsOn(page.root))).map((tip) => tip.text.toLowerCase());

    expect({ opened: texts.length > 0, repeated: texts.filter((text) => text.includes('at api prices')) }).toEqual({ opened: true, repeated: [] });
  });

  it('leave at API prices out of the value cells in Accessible', async () => {
    const cells = (await inMode('accessible', graph, (page) => tableHeaded(page.markup(), /./).rows)).flat();

    expect({ priced: cells.some((cell) => cell.includes('$')), repeated: cells.filter((cell) => cell.includes('at api prices')) }).toEqual({ priced: true, repeated: [] });
  });
});
