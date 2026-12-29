import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { COLD, ID, WARM } from './continueFixtures';
import { clipboardRefuses, clipboardTakes, noClipboard, openContinue, type ContinuePage } from './continueRig';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, type FakeElement, type FakeNode } from './fakePage';
import { besideButton, buttonsNamed, pressButton } from './marksRig';

// Reopen on a Continue card: spec L1 Behaviour 42 (its Terminal and VS Code forms), Failure 3 (a refused clipboard),
// 6 (the Session history line) and 8 (an id that is not safe to paste). No client is stored, so the first value holds
// (Behaviour 43): VS Code for a session that ran in the VS Code extension, Terminal otherwise. The clipboard is a fake
// at the browser's boundary; a browser with none is a refusal, as in copyRewriteButton.test.ts.

const pages: ContinuePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(...sessions: ContinueSession[]): Promise<ContinuePage> {
  const page = await openContinue(sessions);
  pages.push(page);
  return page;
}

const COMMAND = `claude --resume ${ID}`;

/** An id holding a semicolon, which ends a command in a terminal. */
const UNSAFE: ContinueSession = { ...COLD, id: 'sess;cont-qx7' };

const copyButtons = (page: ContinuePage): FakeElement[] => buttonsNamed(page.root, /^copy\b/);

/** The copy button of the `nth` card (0 first). */
function copyButton(page: ContinuePage, nth = 0): FakeElement {
  const button = copyButtons(page)[nth];
  if (button === undefined) throw new Error(`no card number ${nth + 1} has a copy button`);
  return button;
}

/** The text of the first card's code block, header first: the smallest element around the copy button that holds the command. */
const codeBlock = (page: ContinuePage): string => besideButton(copyButton(page), new RegExp(COMMAND));

/** The text of the page, each element's text kept whole. */
const pageText = (page: ContinuePage): string => norm(page.root.textContent);

/** The links "Open in VS Code" that have an address. */
const codeLinks = (page: ContinuePage): number => elementsIn(page.root).filter((e) => e.nodeName === 'A' && e.hasAttribute('href') && norm(e.textContent).includes('open in vs code')).length;

describe('Reopen in a terminal', () => {
  // Most recent first: the warm card is the first, the cold one the second.
  it('puts the resume command of the pressed card on the clipboard', async () => {
    const written = clipboardTakes();
    const page = await open(COLD, { ...WARM, id: 'sess-newer' });

    await pressButton(page, copyButton(page, 1));

    expect(written).toEqual([COMMAND]);
  });

  it('heads the command with the folder to run it in', async () => {
    const page = await open(COLD);

    const places = [codeBlock(page).indexOf('/home/u/work/orrery'), codeBlock(page).indexOf(COMMAND)];
    expect({ missing: places.filter((at) => at < 0), places }).toEqual({ missing: [], places: [...places].sort((a, b) => a - b) });
  });

  // What the header says without a folder is not in the spec.
  it('shows and copies the command when the log records no folder', async () => {
    const written = clipboardTakes();
    const page = await open({ ...COLD, projectPath: null });
    const shown = codeBlock(page).includes(COMMAND);

    await pressButton(page, copyButton(page));

    expect({ shown, written }).toEqual({ shown: true, written: [COMMAND] });
  });
});

describe('Reopen in VS Code', () => {
  it('shows the link and the Session history line, and no resume command', async () => {
    const page = await open({ ...COLD, isVsCode: true });

    const text = pageText(page);
    expect({ links: codeLinks(page), history: text.includes("or: session history, then 'lens study'"), command: text.includes('--resume') }).toEqual({ links: 1, history: true, command: false });
  });
});

/** Gives the page a selection, which the fake page lacks, holding the whole of one node; returns the text it holds, '' when none. */
function selectionOn(page: ContinuePage): () => string {
  const held: { node: FakeNode | null } = { node: null };
  const take = (node: FakeNode | null): void => {
    held.node = node;
  };
  const selection = {
    anchorNode: null,
    anchorOffset: 0,
    focusNode: null,
    focusOffset: 0,
    rangeCount: 0,
    removeAllRanges: () => take(null),
    empty: () => take(null),
    selectAllChildren: take,
    setBaseAndExtent: take,
    addRange: (range: { node: FakeNode | null }) => take(range.node),
  };
  const createRange = (): object => {
    const range: { node: FakeNode | null; selectNode: (node: FakeNode) => void; selectNodeContents: (node: FakeNode) => void } = {
      node: null,
      selectNode: (node) => {
        range.node = node;
      },
      selectNodeContents: (node) => {
        range.node = node;
      },
    };
    return range;
  };
  vi.stubGlobal('getSelection', () => selection);
  Object.assign(page.root.ownerDocument ?? {}, { getSelection: () => selection, createRange });
  return () => held.node?.textContent.trim() ?? '';
}

describe('a browser that refuses the clipboard', () => {
  const rows: { browser: string; setUp: () => void }[] = [
    { browser: 'a refused write', setUp: clipboardRefuses },
    { browser: 'no clipboard', setUp: noClipboard },
  ];

  it.each(rows)('selects the command and says to copy it by hand given $browser', async ({ setUp }) => {
    setUp();
    const page = await open(COLD);
    const selected = selectionOn(page);
    const before = pageText(page).includes('by hand');

    await pressButton(page, copyButton(page));

    expect({ before, after: pageText(page).includes('by hand'), selected: selected() }).toEqual({ before: false, after: true, selected: COMMAND });
  });
});

describe('an id a terminal could act on', () => {
  it('shows why there is no command and offers nothing to copy', async () => {
    const page = await open(UNSAFE);

    const text = pageText(page);
    expect({ why: /\bno\b[^.]*\bcommand\b[^.]*\bcharacters\b[^.]*\bterminal\b/.test(text), command: text.includes('--resume'), copies: copyButtons(page).length }).toEqual({
      why: true,
      command: false,
      copies: 0,
    });
  });

  it('offers no link under the VS Code choice', async () => {
    const page = await open({ ...UNSAFE, isVsCode: true });

    expect({ named: pageText(page).includes('lens study'), links: codeLinks(page), command: pageText(page).includes('--resume') }).toEqual({ named: true, links: 0, command: false });
  });
});
