import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Concept } from '../ui/screens/Concept';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { bothSheets, compoundCovers, type El, elementWithValues, lastCompound, openAncestors, resolve, rootVars, unconditional } from './theme';

// Spec e7-concept-walkthrough item 36 (Addendum 1): the filled part of the memory bar is one flat colour, the
// warm end of the heat ramp, whatever its length, and its empty part keeps the neutral colour it shares with
// the disk bar. A bar is a .meter element with the class memory or disk; its filled part is its ::before and
// its empty part its own background. The bars are found on the drawn screen, inside the shell's element in
// each display mode, and the unconditional rules of both stylesheets are read against them, the most specific
// winning and the later of two equals.

afterEach(() => {
  vi.useRealTimers();
});

const MODES = [{ mode: 'regular' }, { mode: 'accessible' }];

/** Design tokens, heat-0 (coldest) to heat-4 (hottest). */
const HEAT = ['#2b2a6b', '#7a2a8f', '#c43a6e', '#ec7a2c', '#f6c443'];
const HOTTEST = '#f6c443';

type Part = 'filled' | 'empty';

interface Placed {
  el: El;
  ancestors: El[];
}

function bar(name: 'memory' | 'disk', mode: string): Placed {
  const markup = `<div class="shell" data-mode="${mode}">${renderSeeded([], createElement(Concept, { beat: 'working' }), NOW)}</div>`;
  for (const tag of markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)) {
    const el = elementWithValues(tag[0]);
    if (el.classes.includes('meter') && el.classes.includes(name)) return { el, ancestors: openAncestors(markup, tag.index ?? 0, elementWithValues) };
  }
  throw new Error(`the screen draws no ${name} bar`);
}

const BEFORE = /::?before$/;

/** Whether a selector without a state reaches the part; every compound left of the last must cover an ancestor. */
function reaches(selector: string, part: Part, { el, ancestors }: Placed): boolean {
  const last = lastCompound(selector);
  const own = last.replace(BEFORE, '');
  if ((own !== last) !== (part === 'filled') || /:(?!(?:is|where|not)\()/.test(own) || !compoundCovers(own, el)) return false;
  let rest = selector.slice(0, selector.length - last.length).replace(/[\s>+~]+$/, '');
  while (rest !== '') {
    const compound = lastCompound(rest);
    if (!ancestors.some((ancestor) => compoundCovers(compound, ancestor))) return false;
    rest = rest.slice(0, rest.length - compound.length).replace(/[\s>+~]+$/, '');
  }
  return true;
}

/** Specificity as one number: ids, then classes, attributes and pseudo-classes, then tags. */
function weight(selector: string): number {
  const counted = selector.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, '').replace(BEFORE, '');
  const count = (kind: RegExp): number => counted.match(kind)?.length ?? 0;
  return count(/#[\w-]+/g) * 10_000 + count(/\.[\w-]+|\[[^\]]*\]|:(?!(?:is|not)\()[\w-]+/g) * 100 + count(/(?:^|[\s>+~(])[a-zA-Z][\w-]*/g);
}

/** The background the part ends up with: its colour, and its image when it has one. */
function backgroundOf(placed: Placed, part: Part): { colour: string; image: string } {
  const vars = rootVars(unconditional);
  const winning = bothSheets
    .filter(unconditional)
    .map((rule) => ({ rule, weights: rule.selectors.filter((selector) => reaches(selector, part, placed)).map(weight) }))
    .filter(({ weights }) => weights.length > 0)
    .sort((a, b) => Math.max(...a.weights) - Math.max(...b.weights));

  let colour = 'none';
  let image = 'none';
  for (const [prop, raw] of winning.flatMap(({ rule }) => rule.decls)) {
    const value = resolve(raw, vars).toLowerCase().trim();
    if (prop === 'background' || prop === 'background-color') colour = value;
    if (prop === 'background') image = /gradient\(|url\(/.test(value) ? value : 'none';
    if (prop === 'background-image') image = value;
  }
  return { colour, image };
}

describe('the memory bar', () => {
  it.each(MODES)('is filled with the one warmest colour of the heat ramp in $mode', ({ mode }) => {
    expect(backgroundOf(bar('memory', mode), 'filled')).toEqual({ colour: HOTTEST, image: 'none' });
  });

  it.each(MODES)('has the empty part of the disk bar, a colour that is not on the heat ramp, in $mode', ({ mode }) => {
    const memory = backgroundOf(bar('memory', mode), 'empty');
    const disk = backgroundOf(bar('disk', mode), 'empty');

    expect({ memory, coloured: memory.colour !== 'none', heat: HEAT.filter((stop) => `${memory.colour} ${memory.image}`.includes(stop)) }).toEqual({ memory: disk, coloured: true, heat: [] });
  });
});
