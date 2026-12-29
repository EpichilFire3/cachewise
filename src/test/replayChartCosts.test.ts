import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { beyondFigure, inMode, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf } from './verdictFixtures';

// Ticket #93 Behaviour 6: a tip holds an exact count and a range and nothing else. In a costing() history actual costs
// $100.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const response = () => responseOf(withBreaks(costing({ all1h: { cost: 90, written: 4_000_000 } })));

describe('the tips of What-if', () => {
  it('hold nothing but an exact count and a range', async () => {
    const build = async () => createElement((await import('../ui/screens/Replay')).Replay);

    const opened = await inMode('regular', build, (page) => workingsIn(page.root), [[['replay'], response()]]);

    expect({ opened: opened.some((tip) => tip !== null), beyond: beyondFigure(opened) }).toEqual({ opened: true, beyond: [] });
  });
});
