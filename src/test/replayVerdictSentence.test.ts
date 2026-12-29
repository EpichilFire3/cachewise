import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReplayResult } from '../core/replay';
import { Replay } from '../ui/screens/Replay';
import { OPTION_NAMES } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW } from './shellFixtures';
import { said } from './statementText';
import { buttonsIn, elementAt, elementOf } from './theme';
import { withBreaks } from './timeAxisRig';
import { costing, NAMES, replayed, responseOf, unpricedWrites, type ChoiceId } from './verdictFixtures';

// Spec Behaviour 54 and 55: the words What-if opens with, and the code block under them. Its figures are as ticket #93
// Behaviour 3 gives them. In a costing() history actual costs $100 over 40 breaks in 3 sessions unless given otherwise.
// Text is lower case.

afterEach(() => {
  vi.useRealTimers();
});

/** The first panel of What-if, which opens with the sentence. */
function firstPanel(result: ReplayResult): string {
  const markup = renderSeeded([[['replay'], responseOf(result)]], createElement(Replay), NOW);
  const at = [...markup.matchAll(/<[a-zA-Z][\w-]*\b[^>]*>/g)].find((m) => elementOf(m[0]).classes.includes('panel'));
  if (at === undefined) throw new Error('the screen has no panel');
  return elementAt(markup, at.index ?? 0);
}

const TITLE = 'how to turn on';
const NOTHING = 'nothing to change: no other setting saves over 2%.';

describe('the opening sentence', () => {
  const winners: { id: keyof typeof OPTION_NAMES; cost: number; saved: string }[] = [
    { id: 'all1h', cost: 90, saved: '~$10 (10%)' },
    { id: 'mainOn1h', cost: 93, saved: '~$7.00 (7%)' },
    { id: 'subagentsOn1h', cost: 96, saved: '~$4.00 (4%)' },
  ];

  it.each(winners)('names $id, what it would have saved and over what', ({ id, cost, saved }) => {
    const text = said(firstPanel(withBreaks(costing({ [id]: { cost, written: 4_000_000 } }))));

    expect(text).toContain(`${OPTION_NAMES[id]} would have saved ${saved} over your 40 breaks in 3 sessions.`);
    expect(text).not.toContain(NOTHING);
  });

  // Spec e4 Failure 40: "Counts of one read in the singular".
  it('counts one session in the singular', () => {
    const text = said(firstPanel(withBreaks(costing({ all1h: { cost: 90, written: 4_000_000 } }, { breaks: 40, sessions: 1 }))));

    expect(text).toContain('over your 40 breaks in 1 session.');
  });

  const none: { what: string; choices: Partial<Record<ChoiceId, { cost: number; written: number; pings?: number }>> }[] = [
    { what: 'nothing is cheaper', choices: {} },
    { what: 'an option saves exactly 2%', choices: { all1h: { cost: 98, written: 4_000_000 } } },
    { what: 'only a ping policy saves more', choices: { smartKeepWarm: { cost: 80, written: 3_000_000, pings: 5 } } },
  ];

  it.each(none)('says there is nothing to change when $what', ({ choices }) => {
    const text = said(firstPanel(withBreaks(costing(choices))));

    expect({ says: text.includes(NOTHING), saved: /would have saved[^.]*\bover your\b/.test(text), title: text.includes(TITLE) }).toEqual({ says: true, saved: false, title: false });
  });

  // Behaviour 54: the sentence names an option a person can turn on, whatever a ping policy costs.
  it('names no ping policy as the winner when one is cheaper than the winning option', () => {
    const text = said(firstPanel(withBreaks(costing({ smartKeepWarm: { cost: 80, written: 3_000_000, pings: 5 }, all1h: { cost: 90, written: 4_000_000 } }))));

    expect({ option: text.includes(`${OPTION_NAMES.all1h} would have saved ~$10 (10%)`), ping: text.includes(`${NAMES.smartKeepWarm} would have saved`) }).toEqual({ option: true, ping: false });
  });

  // Behaviour 55: "With too little history the existing rule and threshold decide the opening sentence, stated in at
  // most 20 words". No priced request at all is too little whatever the threshold; the words are not quoted.
  it('is at most 20 words with no priced request, and names no option', () => {
    const text = said(firstPanel(replayed(unpricedWrites())).replace(/<(h[1-6])\b[\s\S]*?<\/\1>/g, ''));
    const sentence = /^[^.]*\./.exec(text)?.[0] ?? '';

    expect(sentence).not.toBe('');
    expect(sentence.split(' ').length).toBeLessThanOrEqual(20);
    expect(text).not.toContain('would have saved');
  });
});

describe('how to turn it on', () => {
  it("is a code block with the option's setting and a copy button, under the sentence", () => {
    const panel = firstPanel(withBreaks(costing({ mainOn1h: { cost: 90, written: 4_000_000 } })));
    const text = said(panel);
    const code = /<(pre|code)\b[\s\S]*?<\/\1>/.exec(panel)?.[0] ?? '';

    expect({
      order: text.indexOf('would have saved') >= 0 && text.indexOf('would have saved') < text.indexOf(TITLE),
      setting: code.replace(/<[^>]*>/g, '').replaceAll('&quot;', '"').includes('"promptCacheTtl": "1h"'),
      copy: buttonsIn(panel).some(({ tag, inner }) => /copy/i.test(`${tag} ${inner}`)),
    }).toEqual({ order: true, setting: true, copy: true });
  });
});
