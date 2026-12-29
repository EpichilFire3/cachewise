import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BreakBars } from '../ui/components/BreakBars';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { chainAt, elementsNamed, valueAt } from './controlRig';
import { homeOver } from './homeMarkup';
import { axisStart } from './timeAxisRig';
import { bothSheets, declared, type El, elementOf, firstOpenTag, openAncestors, ownRules, rulesCovering, sheetRules, splitTop } from './theme';

// Ticket #58: layout faults the visual audit does not measure. The browser's layout is absent here, so each is
// read as the rule, or the markup, that prevents it. The chart on the time axis keeps to its panel
// another way (spec e4 Behaviour 35): such charts "fit their panel at any width with text at its normal size and never
// scroll sideways".

const SCROLL = elementOf('<div class="scroll">');
const BADGE = elementOf('<span class="badge">');

afterEach(() => {
  vi.useRealTimers();
});

/** The request timeline the Guide shows: its drawing's opening tag, and the elements around that drawing. */
function timelineDrawing(): { tag: string; around: El[] } {
  const markup = renderToStaticMarkup(createElement(RequestTimeline, { requests: [{ ts: 0, window: '5m' }, { ts: 60_000, window: '5m' }] }));
  const found = /<svg\b[^>]*\sclass="(?:[^"]* )?timeline(?: [^"]*)?"[^>]*>/.exec(markup);
  if (found === null) throw new Error('the request timeline draws no svg.timeline');
  return { tag: found[0], around: openAncestors(markup, found.index) };
}

/** The innermost element of Home that holds both columns of "Warm or cold", with the elements around it. */
function warmOrColdChain(): El[] {
  const markup = homeOver();
  const pair = elementsNamed(markup, ['div', 'dl', 'ul', 'ol', 'section', 'figure']).filter(({ whole }) => /Back in time/.test(whole) && /Back late/.test(whole)).at(-1);
  if (pair === undefined) throw new Error('Home shows no "Back in time" beside "Back late"');
  return chainAt(markup, pair.at);
}

/** How many columns the rules lay the element's two children in at a window width: a grid by its tracks, a flex box by its direction. */
function columnsAt(chain: El[], width: number): number {
  const display = valueAt(chain, ['display'], width) ?? 'block';
  if (display.includes('flex')) return (valueAt(chain, ['flex-direction'], width) ?? 'row').startsWith('column') ? 1 : 2;
  const tracks = display.includes('grid') ? (valueAt(chain, ['grid-template-columns'], width) ?? 'none') : 'none';
  const repeated = /^repeat\(\s*(\d+)/.exec(tracks)?.[1];
  return repeated === undefined ? splitTop(tracks, ' ').length : Number(repeated);
}

describe('layout on a narrow screen', () => {
  it('positions the scrolling wrapper, so hidden text inside it cannot widen the page', () => {
    expect(declared(ownRules(SCROLL, 'scroll'), ['position'])).toContain('relative');
  });

  it('draws the request timeline as a chart inside the scrolling wrapper', () => {
    const { tag, around } = timelineDrawing();

    expect({ chart: elementOf(tag).classes.includes('chart'), scrolls: around.some((e) => e.classes.includes('scroll')) }).toEqual({ chart: true, scrolls: true });
  });

  it('gives a chart a least width', () => {
    const rulesOnDrawing = rulesCovering(elementOf(timelineDrawing().tag), undefined, undefined, bothSheets);

    expect(declared(rulesOnDrawing, ['min-width', 'min-inline-size']).at(-1)).toBe('50rem');
  });

  it('keeps a badge on one line', () => {
    expect(declared(ownRules(BADGE, 'badge'), ['white-space'])).toEqual(['nowrap']);
  });

  // The owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4) over Behaviour 30: the two columns stand side by side at every width.
  it('keeps the Warm or cold columns of Home side by side at every width', () => {
    const chain = warmOrColdChain();

    expect({ wide: columnsAt(chain, 1440), above: columnsAt(chain, 641), at: columnsAt(chain, 640), phone: columnsAt(chain, 390) }).toEqual({ wide: 2, above: 2, at: 2, phone: 2 });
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
