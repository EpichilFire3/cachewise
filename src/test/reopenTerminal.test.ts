import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildLiveCards } from '../core/live';
import type { ContinueResponse, SessionDetailResponse, SessionsResponse } from '../server/app';
import { LiveCard } from '../ui/components/LiveCard';
import { Continue } from '../ui/screens/Continue';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { cardIn, COLD, ID, NOW, responseOf } from './continueFixtures';
import { chainAt, elementsNamed, inheritedAt, mainChain, type Placed, shapeOf, valueAt } from './controlRig';
import { assistant, detailPath, getJson, HOUR, humanPrompt, jsonl, loadFixture, removeTempDirs, SEC, T0 } from './jsonl';
import { ctxAt, liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { withOrigin } from './origins';
import { MIN } from './replayFixtures';
import { renderSeeded, textIn, withoutPopovers } from './screens';
import { attrOf, type El, elementOf, hides } from './theme';
import { customTitle } from './titles';

// Spec ui-declutter-and-cache-actions Addendum 1, Behaviour 88: Reopen's Terminal form on a Continue card, a Live card
// and a session's page. No client is chosen and no session ran in VS Code, so each has that form (Behaviour 43). The
// suite has no layout, so the row, the cut and the scrolling are the rules that make them (controlRig.ts).

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const FOLDER = '/home/u/work/orrery';

interface Host {
  host: string;
  /** The markup that holds the form and no other Reopen, popovers left out. */
  draw: () => Promise<string>;
  id: string;
}

function continueCard(): Promise<string> {
  return Promise.resolve(withoutPopovers(cardIn(renderSeeded([[['continue'], responseOf([COLD])]], createElement(Continue), NOW))));
}

function liveCard(): Promise<string> {
  const now = T0 + 61 * MIN;
  const [card] = buildLiveCards([liveSession([humanPrompt(T0 - SEC), liveReq('msg_1', T0, WAKE_1H, 'end_turn')])], { 'sess-1': now - MIN }, ctxAt(now));
  if (card === undefined) throw new Error('the fixture session is not live');
  const markup = renderSeeded([[['continue'], responseOf([])]], createElement(LiveCard, { card: { ...card, title: 'Lens study', projectPath: FOLDER } }), now);
  return Promise.resolve(withoutPopovers(markup));
}

/** The page's top, which ends at the first mark of its strip: the tables under it have copy buttons of their own. */
async function sessionPage(): Promise<string> {
  const id = 'sess-lens';
  const lines = [humanPrompt(T0 - SEC), assistant({ id: 'msg_1', at: T0, stop: 'end_turn', usage: { write1h: 100_000 } })].map((line) => withOrigin(line, { cwd: FOLDER, entrypoint: 'cli' }));
  const { app } = await loadFixture({ [`proj-a/${id}.jsonl`]: jsonl(customTitle('Lens study', id), ...lines) });
  const markup = withoutPopovers(
    renderSeeded(
      [
        [['sessions'], await getJson<SessionsResponse>(app, '/api/sessions')],
        [['sessions', id], await getJson<SessionDetailResponse>(app, detailPath(id))],
        [['continue'], await getJson<ContinueResponse>(app, '/api/continue')],
      ],
      createElement(SessionDetail, { id }),
      T0 + 2 * HOUR,
    ),
  );
  const mark = markup.search(/\sdata-tip="/);
  return mark < 0 ? markup : markup.slice(0, markup.lastIndexOf('<', mark));
}

const HOSTS: Host[] = [
  { host: 'a Continue card', draw: continueCard, id: ID },
  { host: 'a Live card', draw: liveCard, id: 'sess-1' },
  { host: "a session's page", draw: sessionPage, id: 'sess-lens' },
];

const smallest = (found: Placed[], what: string): Placed => {
  const [first] = [...found].sort((a, b) => a.whole.length - b.whole.length);
  if (first === undefined) throw new Error(`no element holds ${what}`);
  return first;
};

const everyElement = (markup: string): Placed[] => elementsNamed(markup, ['[a-z][\\w-]*']);

/** An element's text with its tags taken out and no space left, so a text drawn in several elements reads whole. */
const solid = (markup: string): string => markup.replace(/<[^>]*>/g, '');

/** The buttons that copy: by their words, their name or their icon. */
const copyButtons = (markup: string): Placed[] =>
  elementsNamed(markup, ['button']).filter(({ open, whole }) => /\bcopy\b/i.test(`${textIn(whole)} ${attrOf(open, 'aria-label') ?? ''}`) || whole.includes(shapeOf('copy')));

const blockOf = (markup: string, command: string): Placed => smallest(everyElement(markup).filter(({ whole }) => solid(whole).includes(command) && solid(whole).includes(FOLDER)), 'the folder and the command');

/** The innermost element whose whole text is this. */
const elementSaying = (markup: string, text: string): Placed => smallest(everyElement(markup).filter(({ whole }) => solid(whole).replace(/[\u200e\u200f\u2066-\u2069]/g, '').trim() === text), text);

/** The element with those around it, inside a screen's main content. */
const placed = (markup: string, { at }: Placed): El[] => [...mainChain(), ...chainAt(markup, at)];

describe.each(HOSTS)('the Terminal form of Reopen on $host', ({ draw, id }) => {
  const command = `claude --resume ${id}`;

  // By the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4) the copy control is the icon button in the block's header.
  it('has one copy control, the icon button of the code block', async () => {
    const buttons = copyButtons(await draw());

    expect(buttons.map(({ open, whole }) => ({ text: textIn(whole), icon: whole.includes(shapeOf('copy')), block: elementOf(open).classes.includes('code-copy') }))).toEqual([{ text: '', icon: true, block: true }]);
  });

  it("names the session in the button's accessible name", async () => {
    expect(copyButtons(await draw()).map(({ open }) => attrOf(open, 'aria-label'))).toEqual(['Copy the resume command of Lens study']);
  });

  // The block's one button is the copy control, by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4).
  it('has a block of the folder and the command with no empty line and the copy button in it', async () => {
    const { whole } = blockOf(await draw(), command);

    const empty = elementsNamed(whole, ['p', 'pre', 'div', 'code']).filter((e) => textIn(e.whole) === '' && !hides(elementOf(e.open)));
    const lines = solid(elementsNamed(whole, ['pre'])[0]?.whole ?? '').split('\n');
    expect({ text: textIn(whole).replace(/[\u200e\u200f\u2066-\u2069]/g, ''), lines, empty: empty.map(({ open }) => open), buttons: elementsNamed(whole, ['button']).length }).toEqual({
      text: `${FOLDER} ${command}`,
      lines: [command],
      empty: [],
      buttons: 1,
    });
  });

  // The button stands in the header with the folder, by the owner's ruling of 2026-12-29 (spec ui-declutter Addendum 4).
  it('lays the folder and the button on one row', async () => {
    const markup = await draw();
    const row = placed(
      markup,
      smallest(
        everyElement(markup).filter(({ whole }) => solid(whole).includes(FOLDER) && copyButtons(whole).length > 0),
        'the folder and its button',
      ),
    );

    expect({ row: /\b(?:flex|grid)\b/.test(valueAt(row, ['display']) ?? ''), stacks: /\bcolumn/.test(valueAt(row, ['flex-direction', 'flex-flow']) ?? '') }).toEqual({ row: true, stacks: false });
  });
});

describe('the folder of the Terminal form', () => {
  it('stays on one line, cut with an ellipsis from its left end', async () => {
    const markup = await continueCard();
    const chain = placed(markup, elementSaying(markup, FOLDER));
    // The element that cuts is the folder's own or one close around it.
    const cutting = chain.map((_el, i) => chain.slice(0, i + 1)).findLast((part) => valueAt(part, ['text-overflow']) === 'ellipsis') ?? [];

    expect({
      hidden: /\b(?:hidden|clip)\b/.test(valueAt(cutting, ['overflow', 'overflow-x']) ?? ''),
      oneLine: /\bnowrap\b/.test(inheritedAt(cutting, ['white-space', 'text-wrap']) ?? ''),
      fromLeft: inheritedAt(cutting, ['direction']) ?? cutting.at(-1)?.values?.['dir'],
    }).toEqual({ hidden: true, oneLine: true, fromLeft: 'rtl' });
  });
});

describe('the command of the Terminal form', () => {
  // 40rem is 640 px.
  it.each([{ width: 390 }, { width: 640 }])('scrolls sideways inside the block at $width px', async ({ width }) => {
    const markup = await continueCard();
    const chain = placed(markup, elementSaying(markup, `claude --resume ${ID}`));
    const block = placed(markup, blockOf(markup, `claude --resume ${ID}`));

    const inBlock = chain.map((_el, i) => chain.slice(0, i + 1)).slice(block.length - 1);
    // A bare pre keeps the browser's own white-space.
    const space = inheritedAt(chain, ['white-space', 'text-wrap'], width) ?? (chain.some(({ tag }) => tag === 'pre') ? 'pre' : 'normal');
    expect({ oneLine: /^(?:pre|nowrap)$/.test(space), scrolls: inBlock.some((part) => /^(?:auto|scroll)\b/.test(valueAt(part, ['overflow', 'overflow-x'], width) ?? '')) }).toEqual({ oneLine: true, scrolls: true });
  });
});
