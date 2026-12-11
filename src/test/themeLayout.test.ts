import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_INPUTS } from '../core/sessions';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { Shell } from '../ui/Shell';
import { humanPrompt, SEC, T0 } from './jsonl';
import { liveReq, liveSession, SESSION_ID, textOf, WAKE_1H } from './liveFixtures';
import { MIN } from './replayFixtures';
import { renderSeeded } from './screens';
import { NOW as SHELL_NOW } from './shellFixtures';
import { buttonsIn, compoundCovers, declared, elementOf, firstOpenTag, lastCompound, rules, rulesCovering, words, type El, type Rule } from './theme';

// Ticket #21 (a browser pass on the theme; no spec, the ticket body is the authority). Every link that
// is not in the rail takes the accent colour, the not-found page's "Go to Live" link among them; a
// session name drawn as a button is left-aligned; a numeric table cell never wraps (a cost or a token
// count on one line); the "Back to Sessions" button sits one spacing unit above the heading below it.
// The theme's stylesheet is read as text and matched against the markup the screens render.

afterEach(() => {
  vi.useRealTimers();
});

const NOW = T0 + 2 * MIN;

const view = liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')]);

function sessionsResponse(): SessionsResponse {
  return {
    logDir: '/logs',
    found: true,
    sessions: [
      {
        id: view.id,
        project: view.project,
        title: null,
        startTs: view.startTs,
        requestCount: view.requestCount,
        subagentCount: 0,
        cost: view.cost,
        unpriced: view.unpriced,
        ownCost: view.cost,
        checkedDates: ['2026-11-30'],
        inputs: NO_INPUTS,
      },
    ],
    totals: { cost: view.cost, unpriced: view.unpriced, inputs: NO_INPUTS },
  };
}

function sessionsMarkup(): string {
  return renderSeeded([[['sessions'], sessionsResponse()]], createElement(Sessions, { onOpen: () => undefined }), NOW);
}

function detailMarkup(): string {
  const detail: SessionDetailResponse = { ...view, notifies: [] };
  return renderSeeded(
    [
      [['sessions'], sessionsResponse()],
      [['sessions', SESSION_ID], detail],
    ],
    createElement(SessionDetail, { id: SESSION_ID, onBack: () => undefined }),
    NOW,
  );
}

function notFoundMarkup(): string {
  return renderSeeded([], createElement(Shell, { route: { name: 'notFound' } }), SHELL_NOW);
}

/** The opening tag of the first link whose text contains the phrase. */
function linkWith(markup: string, phrase: string): El {
  const link = [...markup.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].find((m) => textOf(m[1] ?? '').includes(phrase));
  return elementOf(firstOpenTag(link?.[0] ?? ''));
}

/** The opening tag of the first button whose text contains the phrase. */
function buttonWith(markup: string, phrase: string): El {
  return elementOf(buttonsIn(markup).find((b) => textOf(b.inner).includes(phrase))?.tag ?? '');
}

/** The opening tag of the first button inside a td. */
function buttonInCell(markup: string): El {
  const inCell = buttonsIn(markup).find((b) => [...markup.slice(0, b.index).matchAll(/<(td|th)[\s>]/g)].at(-1)?.[1] === 'td');
  return elementOf(inCell?.tag ?? '');
}

/** True when the compound's only pseudo-classes are the link states, :is, :where and :not (Ruling: link rule). */
function linkStateOnly(compound: string): boolean {
  return !compound.replace(/:(?:is|where|not)\((?:[^()]|\([^()]*\))*\)/g, '').replace(/:(?:link|visited|any-link)\b/g, '').includes(':');
}

/** Unconditional rules whose selector's last compound covers the link, link-state pseudo-classes allowed. */
function linkRules(el: El): Rule[] {
  if (el.tag === '') return [];
  return rules.filter(
    (rule) =>
      rule.media === null &&
      rule.selectors.some((s) => {
        const compound = lastCompound(s);
        return linkStateOnly(compound) && compoundCovers(compound, el);
      }),
  );
}

/** The td cells holding a figure: a money figure ("$..." or "-$...") or a token count ("... tokens"). */
function figureCells(markup: string): { text: string; el: El }[] {
  return [...markup.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)]
    .map((m) => ({ text: textOf(m[1] ?? '').trim(), el: elementOf(firstOpenTag(m[0])) }))
    .filter((cell) => /^-?\$\d/.test(cell.text) || /\d tokens$/.test(cell.text));
}

/** The bottom margins the rules declare, shorthands read by their position. */
function bottomMargins(from: Rule[]): string[] {
  return from.flatMap((rule) =>
    rule.decls.flatMap(([prop, value]) => {
      const w = words(value);
      if (prop === 'margin-bottom' || prop === 'margin-block-end') return [value.toLowerCase()];
      if (prop === 'margin') return [(w.length >= 3 ? w[2] : w[0]) ?? ''];
      if (prop === 'margin-block') return [(w.length >= 2 ? w[1] : w[0]) ?? ''];
      return [];
    }),
  );
}

describe('links', () => {
  const targets: { name: string; el: () => El }[] = [
    { name: 'a plain link', el: () => ({ tag: 'a', classes: [], attrs: ['href'] }) },
    { name: "the not-found page's Go to Live link", el: () => linkWith(notFoundMarkup(), 'go to live') },
  ];

  it.each(targets)('colours $name in the accent colour', ({ el }) => {
    expect(declared(linkRules(el()), ['color'])).toContain('var(--accent)');
  });
});

describe('session names', () => {
  it('left-aligns a session name button in the Sessions table', () => {
    const aligns = declared(rulesCovering(buttonInCell(sessionsMarkup())), ['text-align']);

    expect({ left: aligns.some((v) => v === 'left' || v === 'start'), aligns }).toMatchObject({ left: true });
  });
});

describe('figure cells', () => {
  const screens: { name: string; markup: () => string }[] = [
    { name: 'the Sessions table', markup: sessionsMarkup },
    { name: 'the session detail', markup: detailMarkup },
  ];

  it.each(screens)('keeps every figure cell of $name on one line', ({ markup }) => {
    const cells = figureCells(markup());
    const wrapping = cells.filter((cell) => !declared(rulesCovering(cell.el), ['white-space', 'text-wrap', 'text-wrap-mode']).includes('nowrap'));

    expect({ found: cells.length > 0, wrapping: wrapping.map((cell) => cell.text) }).toEqual({ found: true, wrapping: [] });
  });
});

describe('back button', () => {
  it('leaves one spacing unit below the Back to Sessions button', () => {
    expect(bottomMargins(rulesCovering(buttonWith(detailMarkup(), 'back to sessions')))).toContain('var(--space)');
  });
});
