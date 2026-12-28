import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { humanPrompt, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';
import { popovers, renderSeeded, withoutPopovers } from './screens';
import { attrOf, classesIn, declared, elementAt, inMedia, rules, unconditional, type Rule } from './theme';

// Spec Behaviour 12 to 16, Failure 32 and the inline-style constraint: each live card shows one meter
// between its lead and its time row (spec L1 Behaviour 12), role "meter", minimum 0, maximum 100, value warmth x 100
// rounded, label "cache warmth", its length as one inline custom property, a value text "<n>% of the
// <window> window left; expires at <HH:MM>"; an empty track with value 0 and no fill (Ruling 9) on a cold or expired card; subagent
// run lines carry no meter. The meter's rules in the theme's stylesheet glide its length over one
// second, not under prefers-reduced-motion: reduce, and lay the heat ramp along the track (Ruling 11).
// The card's last request is at T0; a 5-minute write expires at T0 + 5 min, a 1-hour write at T0 + 1 h.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** A session whose last request is at T0, with two subagent runs that wrote 5-minute cache before it. */
function cardOf(stop: string, usage: Usage, builtAt: number): Card {
  const view = liveSession([humanPrompt(T0 - MIN), liveReq('msg_1', T0, usage, stop)], 'sess-1', [
    [liveReq('msg_a', T0 - 40 * SEC, WAKE_5M, 'end_turn')],
    [liveReq('msg_b', T0 - 30 * SEC, WAKE_5M, 'end_turn')],
  ]);
  const [card] = buildLiveCards([view], { 'sess-1': builtAt - MIN }, ctxAt(builtAt));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

function render(card: Card, now: number): string {
  return renderSeeded([], createElement(LiveCard, { card }), now);
}

const METER = /<[a-zA-Z][\w-]*\b[^>]*\srole="meter"[^>]*>/g;

function meters(markup: string): string[] {
  return [...markup.matchAll(METER)].map((m) => m[0]);
}

/** The meter's opening tag; the empty string when the card has none. */
function meterOf(markup: string): string {
  return meters(markup)[0] ?? '';
}

/** Half of a 5-minute window left: 150 s after the last request. */
const HALF = T0 + 150 * SEC;

describe('warmth meter markup', () => {
  const states: { state: string; stop: string }[] = [
    { state: 'working', stop: 'tool_use' },
    { state: 'waiting', stop: 'end_turn' },
  ];

  it.each(states)('draws exactly one meter on a $state card with two subagent runs', ({ stop }) => {
    const markup = render(cardOf(stop, WAKE_5M, HALF), HALF);

    expect(meters(markup)).toHaveLength(1);
  });

  it('exposes the meter with minimum 0, maximum 100, value 50 and the label cache warmth', () => {
    const meter = meterOf(render(cardOf('end_turn', WAKE_5M, HALF), HALF));

    expect({
      min: attrOf(meter, 'aria-valuemin'),
      max: attrOf(meter, 'aria-valuemax'),
      now: attrOf(meter, 'aria-valuenow'),
      label: attrOf(meter, 'aria-label'),
    }).toEqual({ min: '0', max: '100', now: '50', label: 'cache warmth' });
  });

  // Spec L1 Behaviour 12 (ticket #81): the lead opens with "Reply by" (Behaviour 2); at HALF the time row counts down from 2:30.
  it('places the meter after the lead sentence and before the time row', () => {
    const shown = withoutPopovers(render(cardOf('end_turn', WAKE_5M, HALF), HALF)).toLowerCase();

    const positions = [shown.search(/<h[1-6]\b/), shown.indexOf('reply by'), shown.indexOf(meterOf(shown)), shown.indexOf('2:30')];

    expect({ found: positions.every((p) => p >= 0), ordered: [...positions].sort((a, b) => a - b) }).toEqual({ found: true, ordered: positions });
  });

  it('carries the meter length as one inline custom property', () => {
    const meter = meterOf(render(cardOf('end_turn', WAKE_5M, HALF), HALF));

    expect(attrOf(meter, 'style') ?? '').toMatch(/^\s*--[\w-]+\s*:[^;]+;?\s*$/);
  });

  it('carries no inline style on the card besides the meter length', () => {
    const markup = render(cardOf('end_turn', WAKE_5M, HALF), HALF);

    expect([...markup.matchAll(/\sstyle="/g)]).toHaveLength(1);
  });

  // Behaviour 13: warmth x 100 rounded to a whole number. 77 s of 300 left is 25.67 -> 26; 76 s is 25.33 -> 25.
  const values: { name: string; at: number; value: string }[] = [
    { name: 'at the last request', at: T0, value: '100' },
    { name: 'with 150 s of 300 left', at: T0 + 150 * SEC, value: '50' },
    { name: 'with 77 s of 300 left', at: T0 + 223 * SEC, value: '26' },
    { name: 'with 76 s of 300 left', at: T0 + 224 * SEC, value: '25' },
  ];

  it.each(values)('publishes value $value $name', ({ at, value }) => {
    const meter = meterOf(render(cardOf('end_turn', WAKE_5M, at), at));

    expect(attrOf(meter, 'aria-valuenow')).toBe(value);
  });

  // T0 is 10:00 UTC.
  const windows: { window: string; usage: Usage; now: number; clock: string }[] = [
    { window: '5-minute', usage: WAKE_5M, now: T0 + 150 * SEC, clock: '10:05' },
    { window: '1-hour', usage: WAKE_1H, now: T0 + 30 * MIN, clock: '11:00' },
  ];

  // Spec ui-declutter Behaviour 6 (ticket #93): a tooltip exists only on a rounded figure, so the meter has none; its
  // reading, with the clock time as HH:MM (Behaviour 4), is its value text.
  it.each(windows)('states the percent, the $window window and the expiry clock time in the meter value text and in no tooltip', ({ window, usage, now, clock }) => {
    const markup = render(cardOf('end_turn', usage, now), now);

    const reading = new RegExp(`50% of the ${window} window left; expires at ${clock}(?!:?\\d)`);
    expect({
      value: reading.test(attrOf(meterOf(markup), 'aria-valuetext') ?? ''),
      tooltips: popovers(markup).filter((text) => text.includes('window left')),
    }).toEqual({ value: true, tooltips: [] });
  });

  // Failure 32: a cold card, and a card whose expiry passed after it was built (the clock ticked on).
  const empty: { name: string; stop: string; builtAt: number; now: number }[] = [
    { name: 'a cold card', stop: 'end_turn', builtAt: T0 + 6 * MIN, now: T0 + 6 * MIN },
    { name: 'a working card whose expiry has passed', stop: 'tool_use', builtAt: T0 + 4 * MIN, now: T0 + 6 * MIN },
  ];

  it.each(empty)('publishes value 0 on $name', ({ stop, builtAt, now }) => {
    const meter = meterOf(render(cardOf(stop, WAKE_5M, builtAt), now));

    expect(attrOf(meter, 'aria-valuenow')).toBe('0');
  });

  it.each(empty)('draws no fill on $name', ({ stop, builtAt, now }) => {
    const meter = meterOf(render(cardOf(stop, WAKE_5M, builtAt), now));
    const length = /^\s*--[\w-]+\s*:\s*([^;]+)/.exec(attrOf(meter, 'style') ?? '')?.[1]?.trim();

    expect(length).toMatch(/^0(\.0+)?(%|px|rem)?$/);
  });
});

/** Classes on the meter element and inside it, from a drawn card. */
function meterClasses(): string[] {
  const markup = render(cardOf('end_turn', WAKE_5M, HALF), HALF);
  return classesIn(elementAt(markup, markup.indexOf(meterOf(markup))));
}

function mentions(rule: Rule, classes: string[]): boolean {
  return rule.selectors.some((s) => classes.some((c) => new RegExp(`\\.${c.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`).test(s)));
}

describe('warmth meter rules', () => {
  it('glides the meter length over one second', () => {
    const classes = meterClasses();
    const transitions = declared(
      rules.filter((rule) => unconditional(rule) && mentions(rule, classes)),
      ['transition', 'transition-duration'],
    );

    expect({ oneSecond: transitions.some((v) => /(^|[\s,])(1s|1000ms)([\s,]|$)/.test(v)), transitions }).toMatchObject({ oneSecond: true });
  });

  it('does not glide the meter under prefers-reduced-motion: reduce', () => {
    const classes = meterClasses();
    const reduced = rules.filter(
      (rule) => inMedia(/prefers-reduced-motion\s*:\s*reduce/)(rule) && (mentions(rule, classes) || rule.selectors.some((s) => s.startsWith('*'))),
    );
    const transitions = declared(reduced, ['transition', 'transition-duration']);

    expect({ still: transitions.some((v) => /^none$|(^|[\s,])0m?s([\s,]|$)/.test(v)), transitions }).toMatchObject({ still: true });
  });

  it('lays the heat ramp from heat-0 at the left to heat-4 at the right along the meter', () => {
    const classes = meterClasses();
    const backgrounds = declared(
      rules.filter((rule) => unconditional(rule) && mentions(rule, classes)),
      ['background', 'background-image'],
    );
    const stops = ['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'];
    const ramps = backgrounds.filter((v) => {
      const positions = stops.map((s) => v.indexOf(s));
      return /linear-gradient\(\s*(to right|90deg)/.test(v) && positions.every((p, i) => p >= 0 && (i === 0 || p > (positions[i - 1] ?? -1)));
    });

    expect({ ramp: ramps.length > 0, backgrounds }).toMatchObject({ ramp: true });
  });
});
