import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compareOptions } from '../core/verdict';
import type { ReplayResponse } from '../server/app';
import { Replay } from '../ui/screens/Replay';
import { closeDemos, demoApp } from './demoRig';
import { getJson, removeTempDirs } from './jsonl';
import { OPTION_NAMES } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { declared, elementOf, resolve, rootVars, rulesCovering, unconditional } from './theme';
import { fillsAt, withBreaks } from './timeAxisRig';
import { costing, responseOf, sectionUnder } from './verdictFixtures';

// The bars of "Which setting is cheapest?" on What-if: spec ui-declutter-and-cache-actions Behaviour 96. A bar's place is
// read from its drawing, as in policyBars.test.ts: a span given in shares of the chart's width. The warning colour is the
// one the .warn rule gives, as in colourDistinction.test.ts. Text is lower case (statementText.ts).

afterEach(async () => {
  await closeDemos();
  vi.useRealTimers();
  await removeTempDirs();
});

interface Bar {
  /** The markup from the option's name to the next option's. */
  part: string;
  from: number;
  to: number;
  /** Every fill the bar is given, var() resolved. */
  fills: string;
}

/** The value of the property in the tag, as an attribute or in its style, when it is a share of the width. */
function share(tag: string, name: string): number | null {
  const found = new RegExp(`(?:\\s${name}="|[";\\s]${name}:\\s*)(-?[\\d.]+)%`).exec(tag);
  return found === null ? null : Number(found[1]);
}

/** The horizontal span a tag draws; null for none, for a line up and down, and for one as wide as the chart. */
function spanOf(tag: string): { from: number; to: number } | null {
  const [x1, x2] = [share(tag, 'x1'), share(tag, 'x2')];
  const [x, width] = [share(tag, 'x') ?? share(tag, 'left'), share(tag, 'width')];
  const ends = x1 !== null && x2 !== null ? [Math.min(x1, x2), Math.max(x1, x2)] : x !== null && width !== null ? [x, x + width] : [];
  const [from, to] = ends;
  return from === undefined || to === undefined || to <= from || to - from >= 99 ? null : { from, to };
}

/** The bar of an option on the screen: the longest span drawn between its name and the next option's. */
function barOf(answer: ReplayResponse, now: number, option: keyof typeof OPTION_NAMES): Bar {
  const screen = renderSeeded([[['replay'], answer]], createElement(Replay), now);
  const page = withoutPopovers(screen);
  const bars = sectionUnder(screen, 'which setting is cheapest?').split('<table')[0] ?? '';
  const start = page.indexOf(bars);
  const starts = Object.values(OPTION_NAMES).map((name) => bars.toLowerCase().indexOf(name));
  const own = bars.toLowerCase().indexOf(OPTION_NAMES[option]);
  if (own < 0) throw new Error(`no bar is named ${OPTION_NAMES[option]}`);
  const part = bars.slice(own, Math.min(bars.length, ...starts.filter((at) => at > own)));
  const [bar] = [...part.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)]
    .flatMap((m) => {
      const span = spanOf(m[0]);
      return span === null ? [] : [{ ...span, at: start + own + (m.index ?? 0) }];
    })
    .sort((a, b) => b.to - b.from - (a.to - a.from));
  if (bar === undefined) throw new Error(`${OPTION_NAMES[option]} draws no bar`);
  return { part, from: bar.from, to: bar.to, fills: fillsAt(page, bar.at) };
}

/** What was done cost $100: everything on the 1-hour cache saves $10, the main chat $5, and the helpers cost $4 more. */
const history = (): ReplayResponse =>
  responseOf(withBreaks(costing({ all1h: { cost: 90, written: 4_000_000 }, mainOn1h: { cost: 95, written: 4_500_000 }, subagentsOn1h: { cost: 104, written: 5_200_000 } })));

const lengthOf = ({ from, to }: Bar): number => to - from;

const warningColour = (): string => resolve(declared(rulesCovering(elementOf('<span class="warn">')), ['color']).at(-1) ?? 'no .warn rule', rootVars(unconditional)).toLowerCase();

describe('the bars of the settings', () => {
  it('runs each saving right of the centre line and the dearer option left of it', () => {
    const [everything, main, helpers] = (['all1h', 'mainOn1h', 'subagentsOn1h'] as const).map((id) => barOf(history(), NOW, id));

    expect({ everything: everything?.from, main: main?.from }).toEqual({ everything: expect.closeTo(helpers?.to ?? Number.NaN, 1), main: expect.closeTo(helpers?.to ?? Number.NaN, 1) });
  });

  it('draws the dearer option alone in the warning colour', () => {
    const warned = (['all1h', 'mainOn1h', 'subagentsOn1h'] as const).filter((id) => barOf(history(), NOW, id).fills.includes(warningColour()));

    expect(warned).toEqual(['subagentsOn1h']);
  });

  it('labels the dearer option with its estimate and more', () => {
    expect(said(barOf(history(), NOW, 'subagentsOn1h').part)).toMatch(/(?<!\S)~\$4\.00 more\b/);
  });
});

describe('the bars of the demo', () => {
  // The clock is frozen at the demo's startup, as in demoWhatIf.test.ts.
  it('gives the cheapest setting of the demo the longest bar, to the right', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    const answer = await getJson<ReplayResponse>((await demoApp(start)).app, '/api/replay');
    const cheapest = compareOptions(answer.replay).winner?.option.id;

    const bars = (['all1h', 'mainOn1h', 'subagentsOn1h'] as const).map((id) => ({ id, bar: barOf(answer, start, id) })).sort((a, b) => lengthOf(b.bar) - lengthOf(a.bar));

    const [longest, second] = bars;
    expect({ longest: longest?.id, alone: lengthOf(longest?.bar ?? { part: '', from: 0, to: 0, fills: '' }) > lengthOf(second?.bar ?? { part: '', from: 0, to: 0, fills: '' }), warned: longest?.bar.fills.includes(warningColour()) }).toEqual({
      longest: cheapest,
      alone: true,
      warned: false,
    });
    expect(longest?.bar.from).toBeGreaterThanOrEqual(Math.max(...bars.map(({ bar }) => bar.from)) - 0.1);
  });
});
