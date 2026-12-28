import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import type { Charts, Zone, ZoneAction } from '../core/replayCharts';
import { type ZoneBar, ZoneStrip } from '../ui/components/ZoneStrip';
import { axisShare } from '../ui/lib/timeAxis';
import { Replay } from '../ui/screens/Replay';
import { ZoneList } from '../ui/screens/ReplayCharts';
import { ZonesNote, ZonesSentence } from '../ui/screens/ReplaySentences';
import { chartsOf, replay } from './replayFixtures';
import { renderSeeded, withoutPopovers } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { cheapReads, fillsAt, markStarts, panelWith, spanAt } from './timeAxisRig';
import { replayed, responseOf, sectionUnder, twoWrites, unpricedWrites } from './verdictFixtures';

// Spec e4-replay-and-session-pages Behaviour 10, 13 and 15, Failure 38 and 39: the panel "What should I do for a gap
// this long?". At PRICE's prices the zones are: do nothing to 5 minutes, the 1-hour window to 1 hour, let it go cold
// to 8 hours (replayCharts.test.ts). Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

const HEADING = 'what should i do for a gap this long?';

const screenOf = (result: ReplayResult): string => renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW);

// The lengths as ticket #93 Behaviour 4 writes them; the window keeps its name.
const FIRST_TWO = 'under 5 min, do nothing: it is still warm. up to 1 h, be on the 1-hour window.';

describe('the sentence of the zones', () => {
  const sentenceOf = (charts: Charts): string => {
    if (charts.median === null) throw new Error('the charts carry no median prefix');
    return said(renderToStaticMarkup(createElement(ZonesSentence, { charts })));
  };

  it('opens the panel with the zones read out in order', () => {
    const text = said(sectionUnder(screenOf(replay()), HEADING));

    expect(text.slice(0, FIRST_TWO.length)).toBe(FIRST_TWO);
    expect(text.slice(FIRST_TWO.length)).toContain('let it go cold');
  });

  // No zone of going cold here, so only the choice without pings can name it.
  it('says in a ping zone that cachewise does not send pings and what is cheapest there without them', () => {
    const zone = (action: ZoneAction, fromMin: number, toMin: number, without: ZoneAction[] = []): Zone => ({ action, fromMin, toMin, costs: [0.01, 0.01], pings: [0, 0], without });
    const zones = [zone('nothing', 0, 5), zone('oneHour', 5, 60), zone('pings', 60, 480, ['cold'])];

    const text = sentenceOf({ ...chartsOf([]).charts, zones });

    expect(text.slice(0, FIRST_TWO.length)).toBe(FIRST_TWO);
    expect(text.slice(FIRST_TWO.length)).toMatch(/cachewise (?:does not send|sends no(?:ne)?\b)[\s\S]*\bgo(?:ing)? cold\b/);
  });

  it('says nothing of sending pings when there is no ping zone', () => {
    expect(sentenceOf(chartsOf([]).charts)).not.toMatch(/\bpings?\b/);
  });
});

describe('the zones on the screen', () => {
  // Failure 39: "the zones draw without dots". twoWrites() has priced requests and no human prompt, so no break.
  it('draws the zones without dots when there is no break', () => {
    const result = replayed(twoWrites());

    const panel = panelWith(withoutPopovers(screenOf(result)), HEADING);

    expect({ breaks: result.breaks.length, zones: result.charts.zones.length > 0, marks: markStarts(panel).length }).toEqual({ breaks: 0, zones: true, marks: result.charts.zones.length });
  });

  it('puts one sentence in place of the zones with no priced request', () => {
    const section = sectionUnder(screenOf(replayed(unpricedWrites())), HEADING);

    expect({ sentence: said(section), drawing: section.includes('<svg') }).toEqual({ sentence: expect.stringMatching(/^[^.?!]+\.$/), drawing: false });
  });
});

const bar = (action: ZoneAction, fromMin: number, toMin: number, number = 1): ZoneBar => ({
  key: `${action}-${fromMin}`,
  action,
  number,
  name: `Short ${action} qz`,
  fromMin,
  toMin,
  cost: `cost of zone ${number}`,
  text: `text of zone ${number}`,
});

const strip = (zones: ZoneBar[]): string => withoutPopovers(renderToStaticMarkup(createElement(ZoneStrip, { title: 'Zones', zones, dots: [], busyCold: 0 })));

describe('the strip of zones', () => {
  it('gives each zone its number and its short name', () => {
    const text = said(strip([bar('nothing', 0, 5, 71), bar('oneHour', 5, 60, 72), bar('cold', 60, 480, 73)]));

    expect(['71', '72', '73', 'short nothing qz', 'short onehour qz', 'short cold qz'].filter((part) => !text.includes(part))).toEqual([]);
  });

  it('draws a zone from its first length to its last', () => {
    const markup = strip([bar('nothing', 0, 5, 1), bar('oneHour', 5, 60, 2), bar('cold', 60, 480, 3)]);

    const span = spanAt(markup, markStarts(markup)[1] ?? -1);

    expect(span).toEqual({ from: expect.closeTo(axisShare(5), 0), to: expect.closeTo(axisShare(60), 0) });
  });

  // The heat ramp runs from --heat-0, the coldest, to --heat-4, the hottest (howItWorksDrawings.test.ts).
  const WARM_END = /--heat-[34]\b|#f6c443/;
  const COLD_END = /--heat-[01]\b|#2b2a6b|#7a2a8f/;

  const fillsOf = (action: ZoneAction): string => {
    const markup = strip([bar(action, 0, 480)]);
    return fillsAt(markup, markStarts(markup)[0] ?? -1);
  };

  const filled: { action: ZoneAction; end: string }[] = [
    { action: 'nothing', end: 'warm' },
    { action: 'oneHour', end: 'warm' },
    { action: 'cold', end: 'cold' },
  ];

  it.each(filled)('fills $action from the $end end of the heat ramp', ({ action, end }) => {
    const fills = fillsOf(action);

    expect({ warm: WARM_END.test(fills), cold: COLD_END.test(fills) }).toEqual({ warm: end === 'warm', cold: end === 'cold' });
  });

  it('draws a ping zone with no fill', () => {
    const fills = fillsOf('pings');

    expect({ empty: /\b(?:none|transparent)\b/.test(fills), heat: /--heat-/.test(fills) }).toEqual({ empty: true, heat: false });
  });
});

describe('the numbered list of the zones', () => {
  // A read costs 0.005 and a ping 0.00505. The pings are the cheapest from 13 of them, 0.07065, to 23, 0.12115, at
  // 108 minutes; past it the 5-minute write, 0.125, is.
  it('lists the range, the action and the cost of every zone', () => {
    const markup = withoutPopovers(renderToStaticMarkup(createElement(ZoneList, cheapReads())));

    const items = [...markup.matchAll(/<li\b[\s\S]*?<\/li>/g)].map((m) => said(m[0]));
    expect(markup).toContain('<ol');
    expect(items).toEqual([
      expect.stringMatching(/^(?=.*\b5 min)(?=.*do nothing, it is still warm).*<\$0\.01(?!\d)/),
      expect.stringMatching(/^(?=.*\b1 h\b)(?=.*be on the 1-hour window).*<\$0\.01(?!\d)/),
      expect.stringMatching(/^(?=.*\b1 h 48 min)(?=.*pings \(cachewise sends none\)).*\$0\.07(?!\d).*\$0\.12(?!\d)/),
      expect.stringMatching(/^(?=.*\b1 h 48 min)(?=.*let it go cold).*\$0\.13(?!\d)/),
    ]);
  });
});

describe('the line under the strip', () => {
  const facts: { fact: string; marker: RegExp }[] = [
    { fact: 'that the costs are for one gap at the median prefix', marker: /\b(?:one|a single) gap\b[^.]*\bmedian prefix\b/ },
    { fact: 'which prefix that is', marker: /(?<![\d.,])100k tokens\b/ },
    { fact: 'that 1-hour writes cost more each time', marker: /\b1-hour writes?\b[^.]*\bmore\b/ },
    { fact: 'that the ranked bars count what the strip leaves out', marker: /\bleaves? (?:that |this |it |them )?out\b[^.]*\bbars\b/ },
  ];

  it.each(facts)('says under the strip $fact', ({ marker }) => {
    const { median } = chartsOf([]);

    expect(said(renderToStaticMarkup(createElement(ZonesNote, { median })))).toMatch(marker);
  });
});
