import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Replay } from '../ui/screens/Replay';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf, sectionsOf } from './verdictFixtures';

// Spec Behaviour 59: "What-if has no zone strip, no dot strip": the two panels that held them, "What should I do for a
// gap this long?" and "How often do I outlast the cache?", are one, "How long are your breaks?". Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

const screen = (): string => renderSeeded([[['replay'], responseOf(withBreaks(costing({})))]], createElement(Replay), NOW);

describe('the panels of the two strips', () => {
  it('are one panel on break lengths', () => {
    const headings = sectionsOf(screen()).map((section) => section.heading);

    expect({ breaks: headings.filter((heading) => heading === 'how long are your breaks?').length, strips: headings.filter((heading) => /gap this long|outlast the cache/.test(heading)) }).toEqual({ breaks: 1, strips: [] });
  });

  it('leave no sentence of theirs', () => {
    const text = said(screen());

    expect({ drawn: text.includes('how long are your breaks?'), left: ['do nothing: it is still warm', 'outlasted 5 min'].filter((phrase) => text.includes(phrase)) }).toEqual({ drawn: true, left: [] });
  });
});
