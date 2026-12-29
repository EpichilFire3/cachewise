import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TimelineRequest } from '../core/howItWorks';
import { RequestTimeline } from '../ui/components/RequestTimeline';
import { T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { attrOf, declared, elementOf, firstOpenTag, resolve, rootVars, rulesCovering, unconditional } from './theme';

// Ticket #31 (a browser pass; no spec, the ticket body is the authority): the caption under the request
// timeline is shown whole. The drawing clips at its viewBox and scales with it, text included, so what
// fits the viewBox fits at 1280 and at 800 pixels. There is no layout here: the caption's extent is
// worked out from its x, its anchor, its font size and a width per character. The timeline ends at its last request
// since ticket #95, with no time away after it, and no spec words the caption, so it is found by its place.

/** Width per character in em: "this request, then the time away" is 16.4 em over its 32 characters in DejaVu Sans, the widest likely fallback font. */
const CHAR = 0.52;
/** How far q and y reach below the baseline, and h and t above it, in em. */
const BELOW = 0.2;
const ABOVE = 0.76;
const BROWSER_FONT_SIZE = 16;

/** The share of the text that lies left of its x. */
const LEFT_OF_X: Record<string, number> = { start: 0, middle: 0.5, end: 1 };

/** The largest font size that reaches the text, in the drawing's units, at any page width. */
function fontSize(svgTag: string, textTag: string): number {
  const anyWidth = (): boolean => true;
  const fromRules = [svgTag, textTag].flatMap((tag) => declared(rulesCovering(elementOf(tag), undefined, anyWidth), ['font-size']));
  const fromAttrs = [svgTag, textTag].flatMap((tag) => attrOf(tag, 'font-size') ?? []);
  const set = [...fromRules, ...fromAttrs];
  const sizes = (set.length > 0 ? set : ['1rem']).map((value) => {
    const [, size, unit = 'px'] = /^([\d.]+)(rem|em|px)?$/.exec(resolve(value, rootVars(unconditional))) ?? [];
    return Number(size) * (unit === 'px' ? 1 : BROWSER_FONT_SIZE);
  });
  return Math.max(...sizes);
}

/** The pieces of the caption: the lowest line of text in the svg. */
function captionPieces(markup: string): { tag: string; text: string }[] {
  const texts = [...markup.matchAll(/<text\b[^>]*>[\s\S]*?<\/text>/g)].map((m) => ({ tag: firstOpenTag(m[0]), text: textOf(m[0]).trim() })).filter(({ text }) => text !== '');
  const lowest = Math.max(...texts.map(({ tag }) => Number(attrOf(tag, 'y'))));
  return texts.filter(({ tag }) => Number(attrOf(tag, 'y')) === lowest);
}

/** The pieces of the caption that reach outside the svg's viewBox. */
function cutPieces(markup: string): string[] {
  const svgTag = /<svg\b[^>]*>/.exec(markup)?.[0] ?? '';
  const [minX = NaN, minY = NaN, width = NaN, height = NaN] = (attrOf(svgTag, 'viewBox') ?? '').split(/[\s,]+/).map(Number);
  return captionPieces(markup)
    .filter(({ tag, text }) => {
      const size = fontSize(svgTag, tag);
      const length = text.length * CHAR * size;
      const left = Number(attrOf(tag, 'x')) - length * (LEFT_OF_X[attrOf(tag, 'text-anchor') ?? 'start'] ?? NaN);
      const y = Number(attrOf(tag, 'y'));
      const inside = left >= minX && left + length <= minX + width && y - ABOVE * size >= minY && y + BELOW * size <= minY + height;
      return !inside;
    })
    .map(({ text }) => text);
}

/** Requests on the 1-hour window, 30 minutes apart. */
function requests(count: number): TimelineRequest[] {
  return Array.from({ length: count }, (_, k) => ({ ts: T0 + k * 30 * MIN, window: '1h' }));
}

describe('RequestTimeline caption', () => {
  const rows: { what: string; count: number }[] = [
    { what: '3 requests that fit', count: 3 },
    { what: '100 requests that do not fit', count: 100 },
  ];

  it.each(rows)('is drawn whole inside the timeline after $what', ({ count }) => {
    const markup = renderToStaticMarkup(createElement(RequestTimeline, { requests: requests(count) }));

    expect({ said: captionPieces(markup).length > 0, cut: cutPieces(markup) }).toEqual({ said: true, cut: [] });
  });
});
