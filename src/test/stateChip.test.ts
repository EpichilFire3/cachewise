import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IconName } from '../ui/components/Icon';
import { StateChip } from '../ui/components/StateChip';
import { chainAt, fillAt, mainChain, shapeIn, shapeOf } from './controlRig';
import { textIn } from './screens';

// Ticket #94, spec L1 Behaviour 1 ("exactly three words: Working, Warm, Cold") and 14 ("State chips (Working, Warm,
// Cold) are filled with their state tint, carry an icon and the word, and are never links"). A session waiting for the
// person is a warm one. The icons are those of the bundle's three states.

afterEach(() => {
  vi.useRealTimers();
});

type ChipState = Parameters<typeof StateChip>[0]['state'];

const ROWS: { state: ChipState; word: string; icon: IconName }[] = [
  { state: 'working', word: 'Working', icon: 'activity' },
  { state: 'waiting', word: 'Warm', icon: 'flame' },
  { state: 'cold', word: 'Cold', icon: 'snowflake' },
];

const chip = (state: ChipState): string => renderToStaticMarkup(createElement(StateChip, { state }));

describe('a state chip', () => {
  it.each(ROWS)('reads $word beside its icon and is not a link', ({ state, word, icon }) => {
    const markup = chip(state);

    expect({ text: textIn(markup), icon: shapeIn(markup) === shapeOf(icon), link: /<a\b|\shref=|role="link"/.test(markup) }).toEqual({ text: word, icon: true, link: false });
  });

  it('fills the chip of each state with a tint of its own', () => {
    const fills = ROWS.map(({ state }) => fillAt([...mainChain(), ...chainAt(chip(state), 0)]));

    expect({ filled: fills.filter((fill) => fill !== null).length, different: new Set(fills).size }).toEqual({ filled: 3, different: 3 });
  });
});
