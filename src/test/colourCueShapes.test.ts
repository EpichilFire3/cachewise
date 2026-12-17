import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveCard as Card } from '../core/live';
import { Cue } from '../ui/components/Cue';
import { Icon, type IconName } from '../ui/components/Icon';
import { LiveCard } from '../ui/components/LiveCard';
import { T0 } from './jsonl';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { cardAt, NOW, WAITING } from './shellFixtures';

// Spec Behaviour 17: "In Regular, every colour cue is paired with a shape (a dot, an arrow or an icon) and
// needs no word: a cache state shows its colour and its state icon; "costs more" or "worse" is warn red with
// an up arrow; "saves" or "better" is the foreground colour with a down arrow." The bundle maps each cue to
// its icon (Cue.tsx CUES: working activity, warm flame, cold snowflake, more arrow-up, less arrow-down) and
// each cache state to its cue (CUE_OF_STATE: working working, waiting warm, cold cold). A shape is read as
// the inner markup of the Icon of that name (ledger Ruling K). Rendered in Regular, the default, with no
// stored mode.

afterEach(() => {
  vi.useRealTimers();
});

/** The drawing inside the first svg of the markup; empty when there is none. */
function shapeIn(markup: string): string {
  return /<svg\b[^>]*>([\s\S]*?)<\/svg>/.exec(markup)?.[1] ?? '';
}

function shapeOf(name: IconName): string {
  return shapeIn(renderToStaticMarkup(createElement(Icon, { name, label: 'reference' })));
}

describe('a colour cue in Regular', () => {
  const rows: { kind: Parameters<typeof Cue>[0]['kind']; icon: IconName; other: IconName }[] = [
    { kind: 'working', icon: 'activity', other: 'flame' },
    { kind: 'warm', icon: 'flame', other: 'snowflake' },
    { kind: 'cold', icon: 'snowflake', other: 'flame' },
    { kind: 'more', icon: 'arrow-up', other: 'arrow-down' },
    { kind: 'less', icon: 'arrow-down', other: 'arrow-up' },
  ];

  it.each(rows)('draws the $icon shape with the $kind cue, not the $other shape', ({ kind, icon, other }) => {
    const markup = renderToStaticMarkup(createElement(Cue, { kind }));

    expect({ shape: shapeOf(icon) !== '', own: markup.includes(shapeOf(icon)), other: markup.includes(shapeOf(other)) }).toEqual({
      shape: true,
      own: true,
      other: false,
    });
  });
});

describe('a live card in Regular', () => {
  // The three states of shellMarkup.test.ts: a tool-use stop is working, an end-turn stop is waiting, and
  // the same end-turn stop 61 minutes after a 1-hour write is cold.
  const COLD_AT = T0 + 61 * MIN;
  const rows: { state: string; card: Card; now: number; icon: IconName }[] = [
    { state: 'working', card: cardAt('tool_use', NOW), now: NOW, icon: 'activity' },
    { state: 'waiting', card: WAITING, now: NOW, icon: 'flame' },
    { state: 'cold', card: cardAt('end_turn', COLD_AT), now: COLD_AT, icon: 'snowflake' },
  ];

  it.each(rows)('shows the $icon state icon on a $state card', ({ card, now, icon }) => {
    const markup = renderSeeded([], createElement(LiveCard, { card }), now);

    expect({ shape: shapeOf(icon) !== '', shown: markup.includes(shapeOf(icon)) }).toEqual({ shape: true, shown: true });
  });
});
