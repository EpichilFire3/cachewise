import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BreakBars } from '../ui/components/BreakBars';
import { LineChart } from '../ui/components/LineChart';
import { axisStart } from './timeAxisRig';
import { bothSheets, declared, elementOf, firstOpenTag, openAncestors, ownRules, rulesCovering, sheetRules } from './theme';

// Ticket #58: layout faults the visual audit does not measure. The browser's layout is absent here, so each is
// read as the rule, or the markup, that prevents it. The chart on the time axis keeps to its panel
// another way (spec e4 Behaviour 35): such charts "fit their panel at any width with text at its normal size and never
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

  // Spec Behaviour 59: the histogram stands "on the existing time axis".
  it('fits the break bars to their panel, with no sideways scroll, no least width and no scaled text', () => {
    const markup = renderToStaticMarkup(createElement(BreakBars, { title: 'Breaks', bins: [{ fromMin: 5, toMin: 15, warm: 3, cold: 2 }] }));
    const at = axisStart(markup);
    const tag = firstOpenTag(markup.slice(at));
    const least = declared(rulesCovering(elementOf(tag), undefined, undefined, bothSheets), ['min-width', 'min-inline-size']).at(-1) ?? '0';

    expect({
      drawn: tag !== '',
      scrolls: openAncestors(markup, at).some((e) => e.classes.includes('scroll')),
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
