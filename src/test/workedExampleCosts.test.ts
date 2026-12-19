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
import { inMode } from './chartTipsRig';
import { settle } from './detailsRig';
import { type ModePage, restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement, type FakeNode, focusOnto } from './fakePage';
import { jsonl, T0 } from './jsonl';
import { tipsOn } from './moneyScan';
import { PREFIX, PRICE, REPLAY_MODEL, req } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said, tableHeaded, tips } from './statementText';

// Spec e2-tokens-first Behaviour 3, 7 and 23 on the Guide's How it works: the worked example's sentence in the
// full form, the drawings' captions and the graph's marker in the short form, all at two decimals. The prefix is
// 100,000 tokens at $1 per million on the 1-hour window, its price not verified: read 0.01 (0.008 to 0.0125),
// written 0.20 (0.16 to 0.25). At two decimals the read price's ends print the same, so it shows once; at the
// default decimals it would read $0.0080 to $0.0125. The example shown with no logs reads for $0.05 and writes
// for $1.00. Text is lower case (statementText.ts).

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

/** The text under a node with every popover left out, a tag read as a space. */
function seenIn(node: FakeNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node instanceof FakeElement && node.hasAttribute('popover')) return '';
  return ` ${node.childNodes.map(seenIn).join('')} `;
}

/** What a reader sees of the panel whose heading starts with the words: the smallest element that holds the heading and every caption. */
function panelOf(page: ModePage, heading: string, captions: string[]): string {
  const start = elementsIn(page.root).findLast((e) => said(seenIn(e)).startsWith(heading));
  if (start === undefined) throw new Error(`no heading starts with "${heading}"`);
  for (let node: FakeNode | null = start; node !== null; node = node.parentNode) {
    const text = said(seenIn(node));
    if (captions.every((caption) => text.includes(caption))) return text;
  }
  throw new Error(`no panel under "${heading}" holds the captions ${captions.join(' and ')}`);
}

describe('the worked example', () => {
  const READ = '100,000 tokens (about $0.01 at api prices)';
  const WRITTEN = '100,000 tokens (about $0.16 to $0.25 at api prices)';
  const EXAMPLE_READ = '100,000 tokens (about $0.05 at api prices)';
  const EXAMPLE_WRITTEN = '100,000 tokens (about $1.00 at api prices)';
  const rows: { what: string; sessions: () => SessionView[]; away: number; stated: string; other: string }[] = [
    { what: 'a history', sessions: () => [oneWrite()], away: 60, stated: READ, other: WRITTEN },
    { what: 'a history', sessions: () => [oneWrite()], away: 61, stated: WRITTEN, other: READ },
    { what: 'no logs', sessions: () => [], away: 60, stated: EXAMPLE_READ, other: EXAMPLE_WRITTEN },
    { what: 'no logs', sessions: () => [], away: 61, stated: EXAMPLE_WRITTEN, other: EXAMPLE_READ },
  ];

  it.each(rows)('states $stated when the time away is dragged to $away minutes over $what', async ({ sessions, away, stated, other }) => {
    const text = await inMode(
      'regular',
      howItWorks,
      async (page) => {
        await dragTo(page, away);
        return said(page.markup());
      },
      replayOf(sessions()),
    );

    expect({ stated: text.includes(stated), other: text.includes(other) }).toEqual({ stated: true, other: false });
  });

  it("says the model's price at API prices in a popover", () => {
    const texts = tips(renderSeeded(replayOf([oneWrite()]), createElement(HowItWorks), NOW));

    expect(texts).toContainEqual(expect.stringContaining('at api prices: input $1 per 1m tokens'));
  });

  // Behaviour 7 quotes the phrase of the graph's panel.
  it('says "Cost of the next message at API prices"', () => {
    expect(said(renderSeeded(replayOf([oneWrite()]), createElement(HowItWorks), NOW))).toContain('cost of the next message at api prices');
  });

  // Behaviour 7 and 23: the panel's heading or a sentence above the drawings says it, so the captions, in the short form, do not.
  it('says at API prices once in the panel of the warm and cold drawings, before their captions', async () => {
    const panel = await inMode(
      'regular',
      howItWorks,
      async (page) => {
        await dragTo(page, 60);
        return panelOf(page, 'the prefix, warm and cold', [READ_SHORT, WRITE_SHORT]);
      },
      replayOf([oneWrite()]),
    );
    const aboveCaptions = panel.slice(0, Math.min(panel.indexOf(READ_SHORT), panel.indexOf(WRITE_SHORT)));

    expect({ inPanel: count(panel, 'at api prices'), aboveCaptions: count(aboveCaptions, 'at api prices') }).toEqual({ inPanel: 1, aboveCaptions: 1 });
  });
});

const READ_COST: Money = { point: 0.01, low: 0.008, high: 0.0125 };
const WRITE_COST: Money = { point: 0.2, low: 0.16, high: 0.25 };
const READ_SHORT = '100.0k tokens, $0.01';
const WRITE_SHORT = '100.0k tokens, $0.16 to $0.25';

const count = (text: string, phrase: string): number => text.toLowerCase().split(phrase).length - 1;

describe("the drawings' captions", () => {
  it('state the read and the cold cost in the short form while the cache is warm', () => {
    const text = said(renderToStaticMarkup(createElement(PrefixBlocks, { tokens: PREFIX, isRead: true, warmth: 0.5, cost: READ_COST, coldCost: WRITE_COST })));

    expect([READ_SHORT, WRITE_SHORT].filter((caption) => !text.includes(caption))).toEqual([]);
  });

  it('state the write cost in the short form on both drawings past the window', () => {
    const text = said(renderToStaticMarkup(createElement(PrefixBlocks, { tokens: PREFIX, isRead: false, warmth: 0, cost: WRITE_COST, coldCost: WRITE_COST })));

    expect(count(text, WRITE_SHORT)).toBeGreaterThanOrEqual(2);
  });
});

describe("the cost graph's costs", () => {
  const GRAPH = { windowMinutes: 60, read: READ_COST, write: WRITE_COST, tokens: PREFIX };
  const graphAt = (awayMinutes: number): string => renderToStaticMarkup(createElement(CostGraph, { ...GRAPH, awayMinutes }));
  const graph = async (): Promise<ReactElement> => createElement((await import('../ui/components/CostGraph')).CostGraph, { ...GRAPH, awayMinutes: 20 });

  // Either statement may stand elsewhere in the graph; the one the marker reads is there more often.
  const sides: { side: string; away: number; far: number; cost: string }[] = [
    { side: 'read', away: 60, far: 61, cost: READ_SHORT },
    { side: 'write', away: 61, far: 60, cost: WRITE_SHORT },
  ];

  it.each(sides)('read $cost on the marker at $away minutes', ({ away, far, cost }) => {
    expect(count(graphAt(away), cost)).toBeGreaterThan(count(graphAt(far), cost));
  });

  // Behaviour 7: the panel says it, so the tips and the value cells do not.
  it('leave at API prices out of the chart tips', async () => {
    const texts = (await inMode('regular', graph, (page) => tipsOn(page.root))).map((tip) => tip.text.toLowerCase());

    expect({ opened: texts.length > 0, repeated: texts.filter((text) => text.includes('at api prices')) }).toEqual({ opened: true, repeated: [] });
  });

  it('leave at API prices out of the value cells in Accessible', async () => {
    const cells = (await inMode('accessible', graph, (page) => tableHeaded(page.markup(), /./).rows)).flat();

    expect({ priced: cells.some((cell) => cell.includes('$')), repeated: cells.filter((cell) => cell.includes('at api prices')) }).toEqual({ priced: true, repeated: [] });
  });
});
