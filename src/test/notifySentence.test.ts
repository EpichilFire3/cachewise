import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Replay } from '../ui/screens/Replay';
import { replay } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { HOOK } from './shellScreens';
import { said, tableHeaded } from './statementText';
import { responseOf } from './verdictFixtures';

// Spec Behaviour 59: "What-if has ... no notify table". The answer still carries a hook replay with a row, so a table
// or a sentence of it would be drawn. Settings keeps its line (hookReplayScreens.test.ts). Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

const markup = (): string => renderSeeded([[['replay'], { ...responseOf(replay()), hook: HOOK }]], createElement(Replay), NOW);

describe('notify before cold on What-if', () => {
  // By the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4) the breaks panel has no table either.
  it('has no table', () => {
    const screen = markup();

    expect(said(screen)).toContain('how long are your breaks?');
    expect(() => tableHeaded(screen, /near miss|never resumed/)).toThrow('no table has a heading');
  });

  it('has no heading and no sentence', () => {
    const text = said(markup());

    expect({ drawn: text.includes('how long are your breaks?'), left: ['notify before cold', 'near miss', 'cachewise would have sent'].filter((phrase) => text.includes(phrase)) }).toEqual({ drawn: true, left: [] });
  });
});
