import type { QueryKey } from '@tanstack/react-query';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { buildLiveCards, type LiveCard } from '../core/live';
import type { ContinueResponse } from '../server/app';
import { Continue } from '../ui/screens/Continue';
import { ContinueScreen } from '../ui/screens/ContinueScreen';
import { chooseClient, visit, type ClientLabel } from './clientRig';
import { cardIn, COLD, ID, NOW, responseOf, UNPRICED, wakeOf, WARM } from './continueFixtures';
import { openContinue, type ContinuePage } from './continueRig';
import { closeDemos, demoApp } from './demoRig';
import { elOf, norm, settle } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, FakeElement, type FakeNode } from './fakePage';
import { getJson, HOUR, humanPrompt, SEC, T0 } from './jsonl';
import { ctxAt, liveOf, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { buttonNamed, buttonsNamed, cardNamed, chipCounts, labelOf, left, openMarked, pressNamed, toggleChip, type MarkedPage } from './marksRig';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn } from './screens';
import { said } from './statementText';
import { hides } from './theme';

// What a Continue card says and offers in each state: spec L1 Behaviour 47 (the figure, the countdown, the menu, at most
// 30 visible words), 48 (renaming) and 1 (the words no screen uses). Its order and its meta line are in
// continueScreen.test.ts, its one primary control and one menu in controlKinds.test.ts.

const closers: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  await closeDemos();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(...sessions: ContinueSession[]): Promise<ContinuePage> {
  const page = await openContinue(sessions);
  closers.push(page.close);
  return page;
}

async function openKept(...sessions: ContinueSession[]): Promise<MarkedPage> {
  const page = await openMarked(sessions);
  closers.push(page.close);
  return page;
}

/** The text of the only card, lower case, popovers left out. */
const cardText = (session: ContinueSession): string => said(cardIn(renderSeeded([[['continue'], responseOf([session])]], createElement(Continue), NOW)));

const cardElements = (root: FakeElement): FakeElement[] => elementsIn(root).filter((e) => elOf(e).classes.includes('continue-card'));

describe('the large figure', () => {
  it('reads Re-reads 564K tokens (~$1.41) for a Cold session of 564,112 tokens', () => {
    const session: ContinueSession = { ...COLD, tokens: { input: 112, read: 560_000, write: 4_000 }, wake: wakeOf(564_112, 0.06, 1.41) };

    expect(cardText(session)).toContain('re-reads 564k tokens (~$1.41)');
  });

  // The window has 3 minutes 12 seconds left; after it, the session costs $30 to re-read.
  it('has the countdown beside the Warm chip and what the session costs after it', () => {
    const text = cardText(WARM);

    expect({ countdown: /\bwarm 3:12\b/.test(text), after: text.includes('~$30 after 3:12.') }).toEqual({ countdown: true, after: true });
  });
});

/** The live state's card of a session whose last request, a minute before NOW, stopped for a tool. */
function workingCard(): LiveCard {
  const view = liveSession([humanPrompt(NOW - MIN - SEC), liveReq('msg_1', NOW - MIN, WAKE_1H, 'tool_use')], ID);
  const [card] = buildLiveCards([view], { [ID]: NOW - SEC }, ctxAt(NOW));
  if (card === undefined) throw new Error('the fixture session is not live');
  return card;
}

describe('the card of a session Claude is working in', () => {
  it('says so in place of the figure, is counted as Warm and has no Reopen', async () => {
    const page = await open({ ...COLD, lastTs: NOW - MIN, expiresAt: NOW - MIN + HOUR });

    await page.push([workingCard()]);

    const text = said(cardIn(page.markup()));
    expect({
      says: text.includes('claude is working.'),
      chip: /\bworking\b(?!\.)/.test(text),
      figure: /\b(?:reuses|re-reads)\b/.test(text),
      command: text.includes('--resume'),
      copies: buttonsNamed(page.root, /^copy\b/).length,
      warm: chipCounts(page.root).warm,
    }).toEqual({ says: true, chip: true, figure: false, command: false, copies: 0, warm: 1 });
  });
});

/** The popovers of the element that hold buttons: its overflow menus. */
const menusIn = (root: FakeElement): FakeElement[] => elementsIn(root).filter((e) => e.hasAttribute('popover') && elementsIn(e).some((x) => x.nodeName === 'BUTTON'));

describe('the overflow menu', () => {
  const rows: { state: string; marks: Pick<ContinueSession, 'marks'>; items: string[] }[] = [
    { state: 'not pinned', marks: {}, items: ['archive', 'pin', 'rename'] },
    { state: 'pinned', marks: { marks: { pinned: true } }, items: ['archive', 'rename', 'unpin'] },
  ];

  it.each(rows)('holds $items on a card that is $state', async ({ marks, items }) => {
    const page = await openKept(left('Lens study', 26 * HOUR, marks));

    const menus = menusIn(cardNamed(page.root, 'lens study')).map((menu) => buttonsNamed(menu, /./).map(labelOf).sort());
    expect(menus).toEqual([items]);
  });
});

/** Whether the element, or one around it, is hidden by an attribute or by a rule of the theme. */
function isHidden(element: FakeElement): boolean {
  const parent = element.parentNode;
  return hides(elOf(element)) || (parent instanceof FakeElement && isHidden(parent));
}

describe('a card whose session is being renamed', () => {
  it('has Save as its primary button, Cancel as a text button and no other action', async () => {
    const page = await openKept(left('Lens study', 26 * HOUR));

    await pressNamed(page, cardNamed(page.root, 'lens study'), /^rename\b/);

    const [card] = cardElements(page.root);
    if (card === undefined) throw new Error('the screen shows no card');
    const shown = buttonsNamed(card, /./).filter((button) => !isHidden(button));
    const kinds = (label: RegExp): string[] => elOf(buttonNamed(card, label)).classes.filter((name) => ['primary', 'quiet'].includes(name));
    expect({
      save: kinds(/^save\b/),
      cancel: kinds(/^cancel\b/),
      primaries: shown.filter((button) => elOf(button).classes.includes('primary')).map(labelOf),
      others: shown.map(labelOf).filter((label) => /^(?:copy|rename|pin|unpin|archive|restore)\b/.test(label)),
      menus: menusIn(card).filter((menu) => shown.some((button) => button.getAttribute('popovertarget') === menu.getAttribute('id'))).length,
    }).toEqual({ save: ['primary'], cancel: ['quiet'], primaries: [expect.stringMatching(/^save\b/) as unknown], others: [], menus: 0 });
  });
});

/** The text a person sees: popovers and hidden elements left out, a space at the edges of each element. */
function visibleText(node: FakeNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node instanceof FakeElement && (node.hasAttribute('popover') || hides(elOf(node)))) return ' ';
  return ` ${node.childNodes.map(visibleText).join('')} `;
}

/** How many words a person sees; a word holds a letter or a digit, so the slashes of the meta line are none. */
const wordsIn = (node: FakeNode): number =>
  visibleText(node)
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

describe('the words of the demo with the Terminal choice', () => {
  /** The demo's Pick up tab with every session listed. */
  async function openDemo(): Promise<FakeElement> {
    const start = T0 + 72 * HOUR;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    const { app } = await demoApp(start);
    const page = await visit(await getJson<ContinueResponse>(app, '/api/continue'), { now: start, live: await liveOf(app) });
    closers.push(page.unmount);
    await chooseClient(page.root, 'Terminal');
    clickOn(buttonNamed(page.root, /^idle\s*\d+$/));
    await settle();
    return page.root;
  }

  it('are 30 or fewer on every card', async () => {
    const counts = cardElements(await openDemo()).map((card) => ({ card: norm(visibleText(card)), words: wordsIn(card) }));

    expect({ drawn: counts.length > 0, over: counts.filter(({ words }) => words > 30) }).toEqual({ drawn: true, over: [] });
  });

  // 12 words, under the 15 the spec allows; a longer line around the sentence would count more.
  it('are the 12 of the subtitle', async () => {
    const subtitle = elementsIn(await openDemo()).findLast((e) => norm(e.textContent).includes('resume a past session. warm ones are cheap; cold ones re-read everything.'));
    if (subtitle === undefined) throw new Error('Pick up has no subtitle');

    expect(wordsIn(subtitle)).toBe(12);
  });
});

// Behaviour 1's list of what no screen says.
const BANNED = /\b(?:rewrites?|prefix(?:es)?|wake costs?|exposure|hosted sessions?|stale shelf|away gaps?|near miss(?:es)?|ceilings?|not saved|read from scratch|policy|policies|ties?|verdicts?)\b/g;

const banned = (markup: string): string[] => textIn(markup).toLowerCase().match(BANNED) ?? [];

describe('the words Pick up does not use', () => {
  const idle: ContinueSession = { ...COLD, id: 'sess-idle', title: 'Idle study', lastTs: NOW - 72 * HOUR, expiresAt: NOW - 71 * HOUR };
  const every: ContinueSession[] = [
    COLD,
    { ...WARM, id: 'sess-warm', title: 'Warm study' },
    { ...UNPRICED, id: 'sess-unpriced', title: 'Unpriced study' },
    { ...COLD, id: 'sess;unsafe', title: 'Unsafe study' },
    idle,
    { ...idle, id: 'sess-pinned', title: 'Pinned study', marks: { pinned: true } },
    { ...COLD, id: 'sess-archived', title: 'Archived study', marks: { droppedAt: NOW - HOUR } },
  ];
  const clients: { client: ClientLabel }[] = [{ client: 'Terminal' }, { client: 'VS Code' }, { client: 'Claude app' }];

  it.each(clients)('are on no card, tooltip or menu under the $client choice', async ({ client }) => {
    const page = await open(...every);
    await toggleChip(page, 'idle');
    await toggleChip(page, 'archived');

    await chooseClient(page.root, client);

    expect({ cards: cardElements(page.root).length, banned: banned(page.markup()) }).toEqual({ cards: 7, banned: [] });
  });

  const empty: { state: string; data: [QueryKey, unknown][] }[] = [
    { state: 'while it loads', data: [] },
    { state: 'when no logs were found', data: [[['continue'], { ...responseOf([]), found: false }]] },
    { state: 'when there is no session', data: [[['continue'], responseOf([])]] },
  ];

  it.each(empty)('are not there $state', ({ data }) => {
    const markup = renderSeeded(data, createElement(ContinueScreen, { tab: 'continue' }), NOW);

    expect({ drawn: textIn(markup).includes('Pick up'), banned: banned(markup) }).toEqual({ drawn: true, banned: [] });
  });
});
