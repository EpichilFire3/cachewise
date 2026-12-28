import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveResponse } from '../server/liveRoutes';
import { LiveCard } from '../ui/components/LiveCard';
import { Shell } from '../ui/Shell';
import { chainAt, declarationsAt, elementsNamed, mainChain, pixels, shapeOf, type State, valueAt, WIDE } from './controlRig';
import { removeTempDirs } from './jsonl';
import { renderSeeded, textIn } from './screens';
import { NOW, WAITING } from './shellFixtures';
import { screenData, SCREENS, shellScreen } from './shellScreens';
import { attrOf, type El, elementWithValues } from './theme';

// Ticket #94, spec L1 Behaviour 11 (32 px controls with a 14 px label; 44 px in Accessible and, for actions, at 40rem
// and below), 12 (hover, pressed and disabled styles) and 15 (disclosures). The suite has no layout, so a height is
// the one the stylesheets declare for the control inside a screen's main content (controlRig.ts).

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const BUTTON = '<button type="button">';

const CONTROLS: { name: string; tag: string }[] = [
  { name: 'button', tag: BUTTON },
  { name: 'primary button', tag: '<button type="button" class="primary">' },
  { name: 'text input', tag: '<input type="text">' },
  { name: 'number input', tag: '<input type="number">' },
  { name: 'select', tag: '<select>' },
];

const placed = (tag: string, mode: 'regular' | 'accessible' = 'regular'): El[] => [...mainChain(mode), elementWithValues(tag)];

/** The height the rules give: the larger of a height and a least height; 0 when they give neither. */
function heightOf(chain: El[], width: number): number {
  const sizes = [valueAt(chain, ['height', 'block-size'], width), valueAt(chain, ['min-height', 'min-block-size'], width)];
  return Math.max(0, ...sizes.filter((size) => size !== undefined).map(pixels).filter(Number.isFinite));
}

describe('the height of a control', () => {
  it.each(CONTROLS)('makes a $name 32 px tall in Regular at 1440 wide', ({ tag }) => {
    expect(heightOf(placed(tag), WIDE)).toBe(32);
  });

  it.each(CONTROLS)('makes a $name 44 px tall in Accessible', ({ tag }) => {
    expect(heightOf(placed(tag, 'accessible'), WIDE)).toBe(44);
  });

  // 40rem is 640 px.
  const widths: { width: number; height: number }[] = [
    { width: 390, height: 44 },
    { width: 640, height: 44 },
    { width: 641, height: 32 },
  ];

  it.each(widths)('makes a button $height px tall at $width px wide', ({ width, height }) => {
    expect(heightOf(placed(BUTTON), width)).toBe(height);
  });

  it.each(CONTROLS)('letters a $name at 14 px', ({ tag }) => {
    const size = valueAt(placed(tag), ['font-size', 'font']) ?? 'none given';

    expect(size).toMatch(/(?:^|\s)(?:0?\.875rem|14px)(?:$|[\s/])/);
  });
});

describe('the states of a control', () => {
  /** The properties the state changes from their resting value. */
  function changedBy(state: State, chain: El[]): string[] {
    return declarationsAt(chain, WIDE, state)
      .filter(([prop, value]) => value !== declarationsAt(chain).filter(([p]) => p === prop).at(-1)?.[1])
      .map(([prop]) => prop);
  }

  const rows: { name: string; tag: string; state: State }[] = [
    { name: 'button', tag: BUTTON, state: 'hover' },
    { name: 'button', tag: BUTTON, state: 'active' },
    { name: 'link', tag: '<a href="#/live">', state: 'hover' },
    { name: 'link', tag: '<a href="#/live">', state: 'active' },
    { name: 'select', tag: '<select>', state: 'hover' },
    { name: 'select', tag: '<select>', state: 'active' },
  ];

  it.each(rows)('gives a $name a $state style that differs from its resting style', ({ tag, state }) => {
    expect(changedBy(state, placed(tag)).length).toBeGreaterThan(0);
  });

  const disabled: { name: string; tag: string }[] = [
    { name: 'button', tag: '<button type="button" disabled="">' },
    { name: 'text input', tag: '<input type="text" disabled="">' },
    { name: 'number input', tag: '<input type="number" disabled="">' },
    { name: 'select', tag: '<select disabled="">' },
  ];

  it.each(disabled)('draws a disabled $name at half opacity with a not-allowed cursor', ({ tag }) => {
    const chain = placed(tag);

    expect({ opacity: Number(valueAt(chain, ['opacity'])), cursor: valueAt(chain, ['cursor']) }).toEqual({ opacity: 0.5, cursor: 'not-allowed' });
  });

  /** The Settings screen of the demo, whose three alert and hook switches are locked (demoScreens.test.ts). */
  async function demoSettings(): Promise<string> {
    const data = (await screenData()).map(([key, value]): [QueryKey, unknown] => (key.join('/') === 'live' ? [key, { ...(value as LiveResponse), demo: true }] : [key, value]));
    return renderSeeded(data, createElement(Shell, { route: { name: 'settings' } }), NOW);
  }

  /** How strongly the last element of the chain is drawn: its opacity times that of everything around it. */
  function drawnOpacity(chain: El[]): number {
    const holding = chain.map((el) => ({ ...el, attrs: [...el.attrs, 'data-holds-disabled'], values: { ...el.values, 'data-holds-disabled': '' } }));
    return holding.map((_el, i) => Number(valueAt(holding.slice(0, i + 1), ['opacity']) ?? '1')).reduce((all, one) => all * one, 1);
  }

  it('draws each locked switch of the demo at half opacity', async () => {
    const markup = await demoSettings();

    const locked = elementsNamed(markup, ['input']).filter(({ open }) => attrOf(open, 'type') === 'checkbox' && attrOf(open, 'disabled') !== undefined);

    expect(locked.map(({ at }) => drawnOpacity(chainAt(markup, at)))).toEqual([0.5, 0.5, 0.5]);
  });
});

describe('a disclosure', () => {
  it('draws a chevron and a label on every disclosure', async () => {
    const screens = [...(await Promise.all(SCREENS.map(({ route }) => shellScreen(route)))), renderSeeded([], createElement(LiveCard, { card: WAITING }), NOW)];
    const summaries = screens.flatMap((markup) => elementsNamed(markup, ['summary']).map(({ whole }) => whole));

    const bare = summaries.filter((summary) => !summary.includes(shapeOf('chevron-right')) || textIn(summary) === '').map(textIn);
    expect({ found: summaries.length > 0, bare }).toEqual({ found: true, bare: [] });
  });

  /** The turns given to the parts of the Details heading of a Live card, from the summary inwards to its icon. */
  function turns(isOpen: boolean): string[] {
    const markup = renderSeeded([], createElement(LiveCard, { card: WAITING }), NOW);
    const summary = elementsNamed(markup, ['summary'])[0];
    if (summary === undefined) throw new Error('the card has no disclosure');
    const icon = chainAt(markup, summary.at + summary.whole.search(/<svg\b/));
    const chain = [...mainChain(), ...icon].map((el) => (el.tag === 'details' && isOpen ? { ...el, attrs: [...el.attrs, 'open'], values: { ...el.values, open: '' } } : el));
    return chain
      .map((el, i) => ({ el, turn: valueAt(chain.slice(0, i + 1), ['transform', 'rotate']) ?? 'none' }))
      .slice(chain.findIndex((el) => el.tag === 'summary'))
      .map(({ turn }) => turn)
      .filter((turn) => /[1-9][\d.]*(?:deg|turn|rad)/.test(turn));
  }

  it('rotates the chevron of an open disclosure', () => {
    expect({ closed: turns(false).length, open: turns(true).length }).toEqual({ closed: 0, open: 1 });
  });

  it('gives a disclosure the focus ring of a button', () => {
    const ring = (tag: string): [string, string][] => declarationsAt(placed(tag), WIDE, 'focus-visible').filter(([prop]) => prop.startsWith('outline'));

    expect({ button: ring(BUTTON).length > 0, disclosure: ring('<summary>') }).toEqual({ button: true, disclosure: ring(BUTTON) });
  });
});
