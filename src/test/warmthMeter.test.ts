import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards, type LiveCard as Card } from '../core/live';
import { LiveCard } from '../ui/components/LiveCard';
import { humanPrompt, SEC, T0, type Usage } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H, WAKE_5M } from './liveFixtures';
import { MIN } from './replayFixtures';
import { popovers, renderSeeded, textIn, withoutPopovers } from './screens';
import { attrOf, classesIn, declared, elementAt, inMedia, rules, unconditional, type Rule } from './theme';

// Spec Behaviour 12 to 16 and the inline-style constraint, and Behaviour 35 of ticket #98: a Warm live card shows one
// meter under its countdown, role "meter", minimum 0, maximum 100, value warmth x 100
// rounded, a name that names its cache window ("5 min" or "1 h"), its length as one inline custom property, a value text "<n>% of the
// <window> window left; expires at <HH:MM>"; a Working card and a Cold one have none; helper
// runs carry no meter. The meter's rules in the theme's stylesheet glide its length over one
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

/** The meter's name: the text of what aria-labelledby points to, else its aria-label. */
function nameOf(markup: string, meter: string): string {
  const ids = attrOf(meter, 'aria-labelledby')?.split(/\s+/).filter((id) => id !== '');
  if (ids === undefined) return attrOf(meter, 'aria-label') ?? '';
  const tags = [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)];
  return ids
    .map((id) => {
      const at = tags.find((m) => attrOf(m[0], 'id') === id)?.index;
      return at === undefined ? '' : textIn(elementAt(markup, at));
    })
    .join(' ');
}

/** Half of a 5-minute window left: 150 s after the last request. */
const HALF = T0 + 150 * SEC;

describe('warmth meter markup', () => {
  // Behaviour 35: "while Warm, the meter".
  const states: { state: string; stop: string; count: number }[] = [
    { state: 'Working', stop: 'tool_use', count: 0 },
    { state: 'Warm', stop: 'end_turn', count: 1 },
  ];

  it.each(states)('draws $count meters on a $state card with two helper runs', ({ stop, count }) => {
    const markup = render(cardOf(stop, WAKE_5M, HALF), HALF);

    expect(meters(markup)).toHaveLength(count);
  });

  // Behaviour 35: "one label at its end naming the cache window"; this session wrote to the 5-minute one.
  it('exposes the meter with minimum 0, maximum 100, value 50 and a name naming the 5 min window', () => {
    const markup = render(cardOf('end_turn', WAKE_5M, HALF), HALF);
    const meter = meterOf(markup);

    expect({
      min: attrOf(meter, 'aria-valuemin'),
      max: attrOf(meter, 'aria-valuemax'),
      now: attrOf(meter, 'aria-valuenow'),
      name: nameOf(markup, meter),
    }).toEqual({ min: '0', max: '100', now: '50', name: expect.stringMatching(/\b5 min\b/) as unknown });
  });

  // Behaviour 35: "top to bottom", the name, the row with the countdown, then the meter; at HALF the countdown reads 2:30.
  it('places the meter after the name and the countdown', () => {
    const shown = withoutPopovers(render(cardOf('end_turn', WAKE_5M, HALF), HALF)).toLowerCase();

    const positions = [shown.search(/<h[1-6]\b/), shown.indexOf('2:30'), shown.search(/\srole="meter"/)];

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

  // Behaviour 35: "A Cold card has no meter". A cold card, and a card whose expiry passed after it was built (the clock ticked on).
  const empty: { name: string; stop: string; builtAt: number; now: number }[] = [
    { name: 'a cold card', stop: 'end_turn', builtAt: T0 + 6 * MIN, now: T0 + 6 * MIN },
    { name: 'a warm card whose expiry has passed', stop: 'end_turn', builtAt: T0 + 4 * MIN, now: T0 + 6 * MIN },
  ];

  it.each(empty)('draws no meter on $name', ({ stop, builtAt, now }) => {
    expect(meters(render(cardOf(stop, WAKE_5M, builtAt), now))).toEqual([]);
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
