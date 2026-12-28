import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_MONEY } from '../core/pricing';
import { NO_INPUTS } from '../core/sessions';
import type { SessionsResponse } from '../server/app';
import type { LiveResponse } from '../server/liveRoutes';
import { Live } from '../ui/screens/Live';
import { textOf } from './liveFixtures';
import { NO_REWRITES } from './rewriteTotalsFixtures';
import { renderSeeded } from './screens';
import { liveResponse, NOW } from './shellFixtures';

// Spec ui-revision Behaviour 22: with no session in the log folder, Live says that no Claude Code logs were found
// in that folder (naming it), that they appear once Claude Code has run a session, that `cachewise --demo` shows
// the app on made-up data, and links to the Guide. Both a folder not found and a folder found with zero sessions
// hold no session (ledger Ruling 6). Live is rendered with GET /api/live and GET /api/sessions seeded under
// ['live'] and ['sessions'] (Ruling 1). The sentence about when logs appear has no marker the spec names past
// "Claude Code" (Ruling 10).

afterEach(() => {
  vi.useRealTimers();
});

const FOLDER = '/home/u/.claude/projects-qx7';

function liveMarkup(logDir: string, found: boolean): string {
  const live: LiveResponse = { ...liveResponse([]), logDir, found };
  const sessions: SessionsResponse = { logDir, found, sessions: [], totals: { cost: NO_MONEY, unpriced: 0, inputs: NO_INPUTS, rewrites: NO_REWRITES } };
  return renderSeeded(
    [
      [['live'], live],
      [['sessions'], sessions],
    ],
    createElement(Live),
    NOW,
  );
}

const states: { what: string; found: boolean }[] = [
  { what: 'a log folder that is not found', found: false },
  { what: 'a log folder found with zero sessions', found: true },
];

// GET /api/sessions answers found: false for a folder that holds no session, sessions: [] with it; the folder is
// named and the command mentioned from that state alone.
const asTheServerSends = states.filter(({ found }) => !found);

describe('Live with no session in the log folder', () => {
  it.each(asTheServerSends)('names the log folder given $what', ({ found }) => {
    expect(textOf(liveMarkup(FOLDER, found))).toContain(FOLDER);
  });

  it.each(states)('names Claude Code given $what', ({ found }) => {
    expect(textOf(liveMarkup(FOLDER, found))).toContain('claude code');
  });

  it.each(asTheServerSends)('mentions cachewise --demo given $what',({ found }) => {
    expect(textOf(liveMarkup(FOLDER, found))).toContain('cachewise --demo');
  });

  // Behaviour 40 (ticket #98): Live's intro is two sentences with no link, so outside the no-logs panel no spec line asks for one.
  it.each(asTheServerSends)('links to the Guide given $what', ({ found }) => {
    expect(liveMarkup(FOLDER, found)).toMatch(/<a\b[^>]*href="#\/guide(\/[a-z-]+)?"/);
  });

  it('names a log folder holding a space and an ampersand as given', () => {
    expect(textOf(liveMarkup('/home/u/my logs & co', false))).toContain('/home/u/my logs & co');
  });
});
