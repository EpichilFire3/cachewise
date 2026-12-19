import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Histogram } from '../ui/components/Histogram';
import { LineChart } from '../ui/components/LineChart';
import { declared, elementOf, ownRules, sheetRules } from './theme';

// Ticket #58: layout faults the visual audit does not measure. The browser's layout is absent here, so each is
// read as the rule, or the markup, that prevents it.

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

  it.each([
    { name: 'line chart', chart: createElement(LineChart, { title: 'Line', series: [{ id: 's', label: 'S', points: [{ x: 0, y: 1, tip: 'p' }] }], formatX: String, formatY: String }) },
    { name: 'histogram', chart: createElement(Histogram, { title: 'Gaps', bars: [{ label: '0-5', nonBusy: { value: 1, tip: 'a' }, busy: { value: 1, tip: 'b' } }] }) },
  ])('draws the $name in the scrolling wrapper', ({ chart }) => {
    expect(renderToStaticMarkup(chart)).toMatch(/<div class="scroll"><svg\b[^>]*class="chart"/);
  });
});

describe('the rail in Accessible', () => {
  it('sets a state word in the text colour and leaves the icon its own', () => {
    const word = sheetRules('../ui/shell.css').filter((rule) => rule.selectors.includes('.shell-live .icon-label > span:not(.icon)'));

    expect(declared(word, ['color'])).toEqual(['var(--fg)']);
  });
});
