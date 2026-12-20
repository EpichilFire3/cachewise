import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BreakDots } from '../ui/components/BreakDots';
import { LineChart } from '../ui/components/LineChart';
import type { AxisDot } from '../ui/components/TimeAxis';
import { ZoneStrip } from '../ui/components/ZoneStrip';
import { bothSheets, declared, elementAt, elementOf, firstOpenTag, openAncestors, ownRules, rulesCovering, sheetRules } from './theme';

// Ticket #58: layout faults the visual audit does not measure. The browser's layout is absent here, so each is
// read as the rule, or the markup, that prevents it. The charts on the shared time axis keep to their panel
// another way (spec e4 Behaviour 35): they "fit their panel at any width with text at its normal size and never
// scroll sideways".

const SCROLL = elementOf('<div class="scroll">');
const BADGE = elementOf('<span class="badge">');
const PREFIX_PAIR = elementOf('<div class="prefix-pair">');
const CHART = elementOf('<svg class="chart">');

describe('layout on a narrow screen', () => {
  it('positions the scrolling wrapper, so hidden text inside it cannot widen the page', () => {
    expect(declared(ownRules(SCROLL, 'scroll'), ['position'])).toContain('relative');
  });

  it('keeps a badge on one line', () => {
    expect(declared(ownRules(BADGE, 'badge'), ['white-space'])).toEqual(['nowrap']);
  });

  it('lets a prefix box be as narrow as its panel', () => {
    expect(declared(ownRules(PREFIX_PAIR, 'prefix-pair'), ['grid-template-columns']).join()).toMatch(/minmax\(\s*min\([^)]*100%\s*\)/);
  });

  it('gives a chart a least width', () => {
    expect(declared(ownRules(CHART, 'chart'), ['min-width'])).toEqual(['50rem']);
  });

  it('draws the line chart in the scrolling wrapper', () => {
    const chart = createElement(LineChart, { title: 'Line', series: [{ id: 's', label: 'S', points: [{ x: 0, y: 1, tip: 'p' }] }], formatX: String, formatY: String });

    expect(renderToStaticMarkup(chart)).toMatch(/<div class="scroll"><svg\b[^>]*class="chart"/);
  });

  const dots: AxisDot[] = [
    { key: 'd1', minutes: 10, kind: 'cold', name: 'cold return', tip: 'a' },
    { key: 'd2', minutes: 20, kind: 'busy', name: 'busy break', tip: 'b' },
  ];

  it.each([
    { name: 'break dots', chart: createElement(BreakDots, { title: 'Breaks', dots, busyCold: 0 }) },
    {
      name: 'zone strip',
      chart: createElement(ZoneStrip, { title: 'Zones', zones: [{ key: 'z1', action: 'nothing', number: 1, name: 'Nothing', fromMin: 0, toMin: 480, tip: 'c', text: 'd' }], dots, busyCold: 0 }),
    },
  ])('fits the $name to its panel, with no sideways scroll, no least width and no scaled text', ({ chart }) => {
    const markup = renderToStaticMarkup(chart);
    // The outermost drawing that holds a mark: the legend's own shapes hold none.
    const at = [...markup.matchAll(/<svg\b/g)].map((m) => m.index ?? 0).find((start) => elementAt(markup, start).includes('data-tip='));
    const tag = at === undefined ? '' : firstOpenTag(markup.slice(at));
    const least = declared(rulesCovering(elementOf(tag), undefined, undefined, bothSheets), ['min-width', 'min-inline-size']).at(-1) ?? '0';

    expect({
      drawn: tag !== '',
      scrolls: openAncestors(markup, at ?? 0).some((e) => e.classes.includes('scroll')),
      least: /^(?:0(?:px|rem)?|auto)$/.test(least) ? 'none' : least,
      scaled: /\sviewBox=/i.test(tag),
    }).toEqual({ drawn: true, scrolls: false, least: 'none', scaled: false });
  });
});

describe('the rail in Accessible', () => {
  it('sets a state word in the text colour and leaves the icon its own', () => {
    const word = sheetRules('../ui/shell.css').filter((rule) => rule.selectors.includes('.shell-live .icon-label > span:not(.icon)'));

    expect(declared(word, ['color'])).toEqual(['var(--fg)']);
  });
});
