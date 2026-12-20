import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookReplay as Hook, HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import { replayHistory, type ReplayResult } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import { HookLine, HookReplay } from '../ui/screens/HookReplay';
import { Replay } from '../ui/screens/Replay';
import { ZonesSentence } from '../ui/screens/ReplaySentences';
import { humanPrompt, SEC, T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN, PRICES, req, session } from './replayFixtures';
import { popovers, renderSeeded, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';

// Ticket #31 (a browser pass; no spec, the ticket body is the authority): the hook line over a range and
// at one minute, the hook table's popovers at one minute (Behaviour 16: in Regular a figure's working opens in a popover), and the token count in the text of the zones, which took the break-even curve's place (spec e4 Behaviour 10).

afterEach(() => {
  vi.useRealTimers();
});

const exact = (value: number): Money => ({ point: value, low: value, high: value });

/** One current row; 3 in the ceiling, 1 back in time and 1 never resumed make the 5 notifies. */
function hookOf(patch: Partial<HookRow>): Hook {
  const row: HookRow = {
    minutes: 10,
    current: true,
    notifies: 5,
    perDay: 5,
    nearMisses: { count: 2, money: exact(17.75), tokens: 2_300_000, pricedTokens: 2_300_000 },
    ceiling: { count: 3, money: exact(45.93), tokens: 5_100_000, pricedTokens: 5_100_000 },
    backInTime: 1,
    neverResumed: 1,
    ...patch,
  };
  return { gaps: 5, unpricedGaps: 0, rows: [row], inputs: { prices: {}, days: 1 } };
}

const render = (screen: ReactElement): string => renderSeeded([], screen, NOW);

const lineText = (hook: Hook): string => textOf(render(createElement(HookLine, { hook })));

/** The ticket's near-miss figure, "$14.20 to $22.19". */
const RANGE = hookOf({ nearMisses: { count: 2, money: { point: 17.75, low: 14.2, high: 22.19 }, tokens: 2_300_000, pricedTokens: 2_300_000 } });

describe('HookLine over a near-miss range', () => {
  it('does not put "up to" in front of two amounts', () => {
    expect(lineText(RANGE)).not.toMatch(/up to \$[\d.,]+ (to|-|and|or) \$/);
  });

  // The wording is not stated: "up to" the top amount, or any sentence with "most" or "maximum", is accepted.
  it('still says the near-miss figure is the most the hook could have saved', () => {
    const text = lineText(RANGE);

    expect({ top: text.includes('$22.19'), most: /up to \$22\.19|\bmost\b|\bmaximum\b/.test(text) }).toEqual({ top: true, most: true });
  });
});

const minuteRows: { minutes: number; words: RegExp; wrong: RegExp }[] = [
  { minutes: 1, words: /\b1 minute\b/, wrong: /\b1 minutes\b/ },
  { minutes: 2, words: /\b2 minutes\b/, wrong: /\b2 minute\b/ },
];

describe('minutes before cold', () => {
  it.each(minuteRows)('are written in the right number in the hook line at $minutes', ({ minutes, words, wrong }) => {
    const text = lineText(hookOf({ minutes }));

    expect({ said: words.test(text), wrong: wrong.test(text) }).toEqual({ said: true, wrong: false });
  });

  it.each(minuteRows)("are written in the right number in the hook table's hovers at $minutes", ({ minutes, words, wrong }) => {
    const texts = popovers(render(createElement(HookReplay, { hook: hookOf({ minutes }) })));

    expect({ said: texts.some((text) => words.test(text)), wrong: texts.filter((text) => wrong.test(text)) }).toEqual({ said: true, wrong: [] });
  });
});

/** The replay of two requests of 109,207 tokens each, so the median prefix is 109,207, with a 10-minute away gap between them. */
function replayOfTwo(): ReplayResult {
  const view = session([
    humanPrompt(T0 - SEC),
    req('msg_1', T0, { write1h: 109_207 }, 'end_turn'),
    humanPrompt(T0 + 10 * MIN),
    req('msg_2', T0 + 10 * MIN + SEC, { read: 109_207 }, 'end_turn'),
  ]);
  return replayHistory([view], PRICES);
}

function replayMarkup(replay: ReplayResult): string {
  const hook: Hook = { gaps: 0, unpricedGaps: 0, rows: [], inputs: { prices: {}, days: 1 } };
  const response: ReplayResponse = { logDir: '/logs', found: true, replay, hook };
  return renderSeeded([[['replay'], response]], createElement(Replay), NOW);
}

/**
 * What a reader sees of the zones panel of the Replay screen, popovers, SVG titles and the folded chart values
 * left out: from its heading to the next one. Behaviour 10 has the panel open with the sentence that reads the
 * zones out, so the panel is the one holding that sentence.
 */
function zonesText(replay: ReplayResult): string {
  const { charts } = replay;
  if (charts.median === null) throw new Error('the charts carry no median prefix');
  const sentence = said(render(createElement(ZonesSentence, { charts, median: charts.median })));
  const shown = withoutPopovers(replayMarkup(replay))
    .replace(/<title[^>]*>[\s\S]*?<\/title>/g, '')
    .replace(/<details\b[\s\S]*?<\/details>/g, '');
  const section = shown.split(/(?=<h[1-6]\b)/).find((part) => sentence !== '' && said(part).includes(sentence));
  if (section === undefined) throw new Error('the Replay screen has no panel with the sentence of the zones');
  return said(section);
}

describe('zones text', () => {
  it('writes its token count with a thousands separator', () => {
    const text = zonesText(replayOfTwo());

    expect({ separated: text.includes('109,207 tokens'), bare: text.includes('109207') }).toEqual({ separated: true, bare: false });
  });
});
