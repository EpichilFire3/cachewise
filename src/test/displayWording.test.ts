import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HookReplay as Hook, HookRow } from '../core/hook';
import type { Money } from '../core/pricing';
import { replayHistory, type ReplayResult } from '../core/replay';
import type { ReplayResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { HookLine, HookReplay } from '../ui/screens/HookReplay';
import { LiveSettings } from '../ui/screens/LiveSettings';
import { Replay } from '../ui/screens/Replay';
import { ZonesSentence } from '../ui/screens/ReplaySentences';
import { humanPrompt, SEC, T0 } from './jsonl';
import { fakeNotification, textOf } from './liveFixtures';
import { MIN, PRICES, req, session } from './replayFixtures';
import { popovers, renderSeeded, withoutPopovers } from './screens';
import { selectLabelled } from './settingRows';
import { liveResponse, NOW } from './shellFixtures';
import { said } from './statementText';

// Ticket #31 (a browser pass; no spec, the ticket body is the authority): the hook line over a range, the lead time
// at one minute, the hook table's tooltips at one minute, and the token count in the text of the zones, which took the break-even curve's place (spec e4 Behaviour 10).

afterEach(() => {
  vi.unstubAllGlobals();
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

  it('still says the near-miss figure is the most the hook could have saved', () => {
    const text = said(render(createElement(HookLine, { hook: RANGE })));

    // Spec ui-declutter-and-cache-actions Behaviour 3: the point, in whole dollars from $10 on; Behaviour 65: "Saves at most <T> tokens (<estimate>)."
    expect(text).toContain('saves at most 2.3m tokens (~$18)');
  });
});

// Spec ui-declutter-and-cache-actions Behaviour 4: a length reads "3 min", so one and two take the same word.
const minuteRows: { minutes: number; words: RegExp; wrong: RegExp }[] = [
  { minutes: 1, words: /\b1 min\b/, wrong: /\b1 (?:mins|minutes)\b/ },
  { minutes: 2, words: /\b2 min\b/, wrong: /\b2 (?:mins|minute)\b/ },
];

describe('minutes before cold', () => {
  // Behaviour 65: Settings names the lead time in its select, "10 min", and not in the help line under it.
  it.each(minuteRows)('are written in the right number in the lead time select at $minutes', ({ minutes, words, wrong }) => {
    fakeNotification('granted');
    const base = liveResponse([]);
    const live: LiveResponse = { ...base, settings: { ...base.settings, notifyBeforeMinutes: minutes } };

    const text = selectLabelled(renderSeeded([[['live'], live]], createElement(LiveSettings), NOW), 'Lead time').selected.join(' ');

    expect({ said: words.test(text), wrong: wrong.test(text) }).toEqual({ said: true, wrong: false });
  });

  // Behaviour 6: a row's one tooltip holds its exact count and names no minutes; Failure 4: with a confirmed price, the count only.
  it.each(minuteRows)("are not named by the hook table's one tooltip a row, nor in the wrong number in its cells, at $minutes", ({ minutes, wrong }) => {
    const markup = render(createElement(HookReplay, { hook: hookOf({ minutes }) }));
    const table = /<table\b[\s\S]*?<\/table>/.exec(markup)?.[0] ?? '';

    expect({ tips: popovers(table), wrong: wrong.test(textOf(table)) }).toEqual({ tips: [expect.stringMatching(/^(?:2,300,000|5,100,000) tokens\.$/)], wrong: false });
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
  const sentence = said(render(createElement(ZonesSentence, { charts })));
  const shown = withoutPopovers(replayMarkup(replay))
    .replace(/<title[^>]*>[\s\S]*?<\/title>/g, '')
    .replace(/<details\b[\s\S]*?<\/details>/g, '');
  const section = shown.split(/(?=<h[1-6]\b)/).find((part) => sentence !== '' && said(part).includes(sentence));
  if (section === undefined) throw new Error('the Replay screen has no panel with the sentence of the zones');
  return said(section);
}

describe('zones text', () => {
  it('writes its token count rounded to whole K', () => {
    const text = zonesText(replayOfTwo());

    expect({ rounded: text.includes('109k tokens'), exact: /109,?207/.test(text) }).toEqual({ rounded: true, exact: false });
  });
});
