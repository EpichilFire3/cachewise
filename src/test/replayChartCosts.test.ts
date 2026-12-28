import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Replay } from '../ui/screens/Replay';
import { beyondFigure, inMode, workingsIn } from './chartTipsRig';
import { restoreStorage } from './displayModeRig';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { tableHeaded } from './statementText';
import { withBreaks } from './timeAxisRig';
import { costing, responseOf } from './verdictFixtures';

// Spec Behaviour 59: each row of the break table reads "with its estimate", in the format of ticket #93 Behaviour 3 and
// 8: one dollar figure marked as an estimate, and no "at API prices". Ticket #93 Behaviour 6: a tip holds an exact
// count and a range and nothing else. In a costing() history actual costs $100. Text is lower case.

afterEach(() => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const response = () => responseOf(withBreaks(costing({ all1h: { cost: 90, written: 4_000_000 } })));

describe('the cost of a return', () => {
  it('is one estimate in every row of the break table', () => {
    const { headings, rows } = tableHeaded(renderSeeded([[['replay'], response()]], createElement(Replay), NOW), /^cost per return$/);
    const at = headings.indexOf('cost per return');
    const costs = rows.map((row) => row[at] ?? '');

    expect(costs).toHaveLength(3);
    expect(costs.filter((cost) => !/(?:~\$\d|<\$0\.01)/.test(cost) || cost.split('$').length !== 2 || cost.includes('at api prices'))).toEqual([]);
  });
});

describe('the tips of What-if', () => {
  it('hold nothing but an exact count and a range', async () => {
    const build = async () => createElement((await import('../ui/screens/Replay')).Replay);

    const opened = await inMode('regular', build, (page) => workingsIn(page.root), [[['replay'], response()]]);

    expect({ opened: opened.some((tip) => tip !== null), beyond: beyondFigure(opened) }).toEqual({ opened: true, beyond: [] });
  });
});
