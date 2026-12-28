import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import type { ModelPrice } from '../core/pricing';
import { buildSession } from '../core/sessions';
import { parseTranscript } from '../core/transcript';
import { LiveCard } from '../ui/components/LiveCard';
import { Shell } from '../ui/Shell';
import { COLD, NOW as CONTINUE_NOW, responseOf, WARM } from './continueFixtures';
import { elementsNamed, inheritedAt, pixels, shapeOf } from './controlRig';
import { HOUR, humanPrompt, jsonl, removeTempDirs, SEC, type Usage } from './jsonl';
import { ctxAt, liveReq } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn, withoutPopovers } from './screens';
import { liveResponse } from './shellFixtures';
import { keyboardStops, SCREENS, shellScreen } from './shellScreens';
import { said, tableHeaded } from './statementText';
import { attrOf, buttonsIn, type El, elementAt, elementOf, elementWithValues, openAncestors } from './theme';

// Spec ui-declutter Behaviour 9 and 35 to 39 (ticket #98): the parts of a Live card. The last request is at 18:37 UTC
// with 152 + 400,000 + 23,000 = 423,152 tokens written for 5 minutes, so its cache ends at 18:42; a late reply costs
// 423,152 tokens at $2 per million x 1.25 = $1.058. At NOW, 18:39, the countdown reads 3:00. The order of the parts and
// the tables of a card with other states are in liveCardLayout.test.ts, the meter's values in warmthMeter.test.ts.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const LAST = Date.parse('2026-12-05T18:37:00.000Z');
const NOW = LAST + 2 * MIN;
const COLD_NOW = LAST + 6 * MIN;

const PRICE: ModelPrice = { inputPerM: 2, outputPerM: 10, write5mMult: 1.25, write1hMult: 2, readMult: 0.1, checked: '2026-11-30', verified: true };

const FIVE_MINUTES: Usage = { input: 152, read: 400_000, write5m: 23_000, output: 500 };
const ONE_HOUR: Usage = { input: 152, read: 400_000, write1h: 23_000, output: 500 };

/** The card at `now` of the session whose last request stopped with `stop`. */
function cardOf(stop: string, now: number, patch: Partial<Card> = {}, usage: Usage = FIVE_MINUTES): Card {
  const text = jsonl(humanPrompt(LAST - SEC), liveReq('msg_1', LAST, usage, stop, 'model-w'));
  const { view } = buildSession('sess-1', 'proj-a', parseTranscript(text), [], { 'model-w': PRICE });
  const [card] = buildLiveCards([view], { 'sess-1': now - MIN }, ctxAt(now));
  if (card === undefined) throw new Error('the fixture session is not live');
  return { ...card, title: 'Juliet', projectPath: '/home/u/work/orrery', ...patch };
}

// Reopen waits until the client is known, which the card reads from what GET /api/continue serves.
const render = (card: Card, now: number): string => renderSeeded([[['continue'], responseOf([])]], createElement(LiveCard, { card }), now);

const warm = (patch: Partial<Card> = {}): string => render(cardOf('end_turn', NOW, patch), NOW);
const cold = (patch: Partial<Card> = {}): string => render(cardOf('end_turn', COLD_NOW, patch), COLD_NOW);
const working = (patch: Partial<Card> = {}): string => render(cardOf('tool_use', NOW, patch), NOW);

describe('the sentence of a Warm card', () => {
  it('says 423K tokens (~$1.06) for 423,152 tokens costing 1.058', () => {
    expect(said(warm())).toContain('warm until 18:42. a late reply re-reads 423k tokens (~$1.06).');
  });
});

/** The elements around the countdown's digits on the Live screen, outermost first. */
function aroundCountdown(): El[] {
  const seeded = { ...liveResponse([cardOf('end_turn', NOW)]), now: NOW };
  const markup = renderSeeded([[['live'], seeded]], createElement(Shell, { route: { name: 'live' } }), NOW);
  const main = elementsNamed(markup, ['main'])[0];
  const inMain = main?.whole.search(/>\s*3:00(?!\d)/) ?? -1;
  if (main === undefined || inMain < 0) throw new Error('Live shows no countdown reading 3:00');
  return openAncestors(markup, main.at + inMain + 1, elementWithValues);
}

describe('the countdown', () => {
  it('is drawn in the 24 px size', () => {
    const size = inheritedAt(aroundCountdown(), ['font-size', 'font']) ?? '';

    expect({ px: pixels(/\d*\.?\d+(?:px|rem)/.exec(size)?.[0] ?? ''), size }).toMatchObject({ px: 24 });
  });

  it('has tabular digits', () => {
    const chain = aroundCountdown();

    expect([inheritedAt(chain, ['font-variant-numeric']), inheritedAt(chain, ['font-feature-settings'])].join(' ')).toMatch(/tabular-nums|["']tnum["']/);
  });

  // Behaviour 35: "the countdown icon"; which icon of the set it is, is not said.
  it('has an icon next to it', () => {
    const markup = withoutPopovers(warm());
    const countdowns = [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
      .filter((m) => elementOf(m[0]).classes.includes('countdown'))
      .map((m) => elementAt(markup, m.index ?? 0));

    expect(countdowns.map((whole) => ({ digits: /(?<!\d)3:00(?!\d)/.test(textIn(whole)), icon: /<svg\b/.test(whole) }))).toEqual([{ digits: true, icon: true }]);
  });
});

describe('the meter', () => {
  const windows: { window: string; usage: Usage; label: RegExp }[] = [
    { window: '5 min', usage: FIVE_MINUTES, label: /\b5 min\b/g },
    { window: '1 h', usage: ONE_HOUR, label: /\b1 h\b/g },
  ];

  it.each(windows)('has one label reading $window', ({ usage, label }) => {
    const outside = render(cardOf('end_turn', NOW, {}, usage), NOW).replace(/<details\b[\s\S]*?<\/details>/g, ' ');

    expect(said(outside).match(label) ?? []).toHaveLength(1);
  });

  it('is no focus stop, and neither is anything in it or around it', () => {
    const markup = warm();
    const at = markup.search(/<[a-zA-Z][\w-]*\b[^>]*\srole="meter"/);
    const end = at + elementAt(markup, at).length;
    const stops = keyboardStops(markup);

    const onMeter = stops.filter(({ index }) => (index >= at && index < end) || elementAt(markup, index).includes('role="meter"'));
    expect({ meter: at >= 0, stops: stops.length > 0, onMeter: onMeter.map(({ tag }) => tag) }).toEqual({ meter: true, stops: true, onMeter: [] });
  });
});

describe('the warning row', () => {
  /** The smallest element that holds the bell and the words of the warning. */
  function rowOf(markup: string): string {
    const holding = [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
      .map((m) => elementAt(markup, m.index ?? 0))
      .filter((whole) => whole.includes(shapeOf('bell')) && said(whole).includes('warning at'));
    return holding.sort((a, b) => a.length - b.length)[0] ?? '';
  }

  it('reads Warning at 18:41 with a bell and a Cancel button, apart from the sentence', () => {
    const markup = withoutPopovers(warm({ notifyDue: LAST + 4 * MIN }));
    const row = rowOf(markup);

    expect({ due: said(row).includes('warning at 18:41'), buttons: buttonsIn(row).map((button) => said(button.inner)), sentence: said(row).includes('warm until') }).toEqual({
      due: true,
      buttons: ['cancel'],
      sentence: false,
    });
  });
});

/** The names of the card's links and buttons, lower case, and of those of the primary kind. */
function controlsOf(markup: string): { all: string[]; primary: string[] } {
  const found = elementsNamed(withoutPopovers(markup), ['a', 'button']).map(({ open, whole }) => ({
    name: (attrOf(open, 'aria-label') ?? textIn(whole)).toLowerCase(),
    primary: elementOf(open).classes.includes('primary'),
  }));
  return { all: found.map(({ name }) => name), primary: found.filter(({ primary }) => primary).map(({ name }) => name) };
}

/** Whether the card has Reopen in its Terminal form: the resume command in a code block, and its copy button. */
function reopenOn(markup: string): { command: boolean; copy: boolean } {
  return { command: said(markup).includes('--resume'), copy: controlsOf(markup).all.some((name) => /^copy\b/.test(name)) };
}

// No client is chosen and no session is known to have run in VS Code, so Reopen has its Terminal form (Behaviour 42).
describe('Reopen on a Live card', () => {
  it('is the one primary control of a Cold card', () => {
    const markup = cold();

    expect({ reopen: reopenOn(markup), primary: controlsOf(markup).primary }).toEqual({ reopen: { command: true, copy: true }, primary: [expect.stringMatching(/^copy\b/) as unknown] });
  });

  it('is there on a Warm card and not primary', () => {
    const markup = warm();

    expect({ reopen: reopenOn(markup), primary: controlsOf(markup).primary }).toEqual({ reopen: { command: true, copy: true }, primary: [] });
  });

  it('is absent from a Working card', () => {
    const markup = working();

    expect({ sentence: said(markup).includes('claude is working. nothing to do.'), reopen: reopenOn(markup) }).toEqual({ sentence: true, reopen: { command: false, copy: false } });
  });
});

/** Helper runs that went cold an hour before the card's last request. */
function runs(count: number): Card['runs'] {
  return Array.from({ length: count }, (_, i) => ({
    id: `agent-${i}`,
    task: { description: `Helper n${i + 1}`, agentType: null },
    lastTs: LAST - 2 * HOUR + i * SEC,
    expiresAt: LAST - HOUR + i * SEC,
    tokens: 100_000,
  }));
}

/** The markup of each disclosure named "Cost breakdown". */
const breakdowns = (markup: string): string[] =>
  elementsNamed(markup, ['details'])
    .map(({ whole }) => whole)
    .filter((whole) => said(/<summary\b[^>]*>([\s\S]*?)<\/summary>/.exec(whole)?.[1] ?? '') === 'cost breakdown');

describe('the Cost breakdown', () => {
  it('has the one row Reply now on a Cold card with five helper runs', () => {
    const [breakdown = ''] = breakdowns(cold({ runs: runs(5) }));

    expect(tableHeaded(breakdown, /^when$/).rows.map(([when]) => when)).toEqual(['reply now']);
  });

  // Behaviour 39: "at most three rows with "Show all <n>" beyond that". Four is the first count beyond; three is in foldedLines.test.ts.
  it.each([{ count: 4 }, { count: 5 }])('shows three helper rows and Show all $count of $count runs on a Cold card', ({ count }) => {
    const [breakdown = ''] = breakdowns(cold({ runs: runs(count) }));
    const helpers = tableHeaded(breakdown, /^helper$/).rows.filter(([name]) => /helper n\d/.test(name ?? ''));

    expect({ rows: helpers.length, more: /\bshow all \d+/.exec(said(breakdown))?.[0] }).toEqual({ rows: 3, more: `show all ${count}` });
  });

  // Behaviour 39: "A card with neither table has no disclosure."
  it('is not there on a Working card with no helper run', () => {
    const markup = working();

    expect({ drawn: said(markup).includes('claude is working.'), disclosures: elementsNamed(markup, ['details']).length }).toEqual({ drawn: true, disclosures: 0 });
  });

  // Behaviour 9: "No other card has one".
  it('is on Live and on no other screen', async () => {
    const others = SCREENS.map(({ route }) => route).filter(({ name }) => name !== 'live');
    const drawn = await Promise.all(others.map(shellScreen));
    const pickUp = renderSeeded([[['continue'], responseOf([COLD, WARM])]], createElement(Shell, { route: { name: 'continue' } }), CONTINUE_NOW);

    expect({ live: breakdowns(await shellScreen({ name: 'live' })).length, others: [...drawn, pickUp].flatMap(breakdowns) }).toEqual({ live: 3, others: [] });
  });
});
