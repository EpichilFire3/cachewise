import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipboardRefuses, clipboardTakes, noClipboard } from './continueRig';
import { elOf, norm, settle } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement, type FakeNode } from './fakePage';
import { type CodeTabName, HOOK_SNIPPET, openSetup, POWERSHELL_SNIPPET, type SetupPage, snippetElement, STATUS_LINE_SNIPPET } from './setupRig';
import { bothSheets, declared, type El, type Rule, rulesCovering } from './theme';

// Ticket #94, spec L1 Behaviour 16 and 17 and Failure 3: a snippet on Home and on Settings is shown whole under its
// tab, never wraps, and is copied exactly as the server sent it; a refused clipboard leaves it selected. The fake
// page has no layout, so the scrolling is read as the rules that cause it, as phoneLayout.test.ts does.

type Screen = 'home' | 'settings';

const open: SetupPage[] = [];

async function opened(screen: Screen): Promise<SetupPage> {
  const page = await openSetup({ screen });
  open.push(page);
  return page;
}

afterEach(async () => {
  for (const { page } of open.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const SCREENS: { screen: Screen }[] = [{ screen: 'home' }, { screen: 'settings' }];

const SNIPPETS: { screen: Screen; what: string; tab: CodeTabName; text: string }[] = [
  { screen: 'home', what: 'status line', tab: 'macos / linux', text: STATUS_LINE_SNIPPET },
  { screen: 'home', what: 'hook', tab: 'macos / linux', text: HOOK_SNIPPET },
  { screen: 'home', what: 'PowerShell hook', tab: 'windows', text: POWERSHELL_SNIPPET },
  { screen: 'settings', what: 'status line', tab: 'macos / linux', text: STATUS_LINE_SNIPPET },
  { screen: 'settings', what: 'hook', tab: 'macos / linux', text: HOOK_SNIPPET },
  { screen: 'settings', what: 'PowerShell hook', tab: 'windows', text: POWERSHELL_SNIPPET },
];

/** Whether the copy button above the snippet says Copied. */
const saysCopied = (page: SetupPage, text: string): boolean => /\bcopied\b/.test(page.copyLabel(text));

/** Rules that hold at 390 px: the unconditional ones and those for a window up to some width. */
const onPhone = (rule: Rule): boolean => rule.media === null || /max-width/.test(rule.media);

/** What the nearest element, from the snippet's outwards, says of an inherited property; a bare pre keeps the browser's own white-space. */
function inherited(from: FakeElement, props: string[], ofBarePre: string[]): string[] {
  for (let node: FakeNode | null = from; node !== null; node = node.parentNode) {
    if (!(node instanceof FakeElement)) continue;
    const el: El = elOf(node);
    const values = declared(rulesCovering(el, undefined, onPhone, bothSheets), props);
    if (values.length > 0) return values;
    if (el.tag === 'pre' && ofBarePre.length > 0) return ofBarePre;
  }
  return [];
}

/** The snippet's code block: the innermost element holding both the snippet and the copy button of the header above it. */
function codeBlockOf({ page }: SetupPage, text: string): FakeElement {
  const all = elementsIn(page.root);
  const shown = snippetElement(page, text);
  const button = all
    .slice(0, all.indexOf(shown))
    .filter((e) => e.nodeName === 'BUTTON' && e.getAttribute('role') !== 'tab')
    .at(-1);
  for (let node: FakeNode | null = shown; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && button !== undefined && node.contains(button)) return node;
  }
  throw new Error('no code block holds the snippet and its copy button');
}

/** The text under the node, without what is not drawn. */
function seenText(node: FakeNode): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node instanceof FakeElement) {
    const covering = rulesCovering(elOf(node));
    if (node.hasAttribute('hidden') || declared(covering, ['display']).includes('none') || declared(covering, ['visibility']).includes('hidden')) return '';
  }
  return node.childNodes.map(seenText).join(' ');
}

describe('a snippet', () => {
  // Behaviour 17: a text with both variants has a tab for each.
  it.each(SNIPPETS)('shows the $what snippet whole on $screen', async ({ screen, tab, text }) => {
    const { page, tab: press } = await opened(screen);

    await press(tab);

    expect(snippetElement(page, text).textContent.trim()).toBe(text);
  });

  // Behaviour 17: "Its body never wraps: lines keep their breaks and the block scrolls sideways."
  it.each(SCREENS)('keeps the lines of a snippet on $screen and scrolls it sideways', async ({ screen }) => {
    const { page } = await opened(screen);
    const shown = snippetElement(page, STATUS_LINE_SNIPPET);

    const space = inherited(shown, ['white-space'], ['pre']);
    const overflow = inherited(shown, ['overflow', 'overflow-x'], []);

    expect({ space: [...new Set(space)], scrolls: overflow.some((v) => /^(?:auto|scroll)\b/.test(v)) }).toEqual({ space: ['pre'], scrolls: true });
  });

  it.each(SNIPPETS)('copies exactly the $what snippet on $screen', async ({ screen, tab, text }) => {
    const written = clipboardTakes();
    const page = await opened(screen);
    await page.tab(tab);

    await page.copy(text);

    expect(written).toEqual([text]);
  });

  // Behaviour 16: "the button shows the check and "Copied", and 2 seconds later shows the copy icon again."
  it.each(SCREENS)('says Copied for 2 seconds after a copy on $screen', async ({ screen }) => {
    clipboardTakes();
    const page = await opened(screen);
    const before = saysCopied(page, STATUS_LINE_SNIPPET);

    await page.copy(STATUS_LINE_SNIPPET);

    const after = saysCopied(page, STATUS_LINE_SNIPPET);
    await vi.advanceTimersByTimeAsync(2000);
    await settle();
    expect({ before, after, later: saysCopied(page, STATUS_LINE_SNIPPET) }).toEqual({ before: false, after: true, later: false });
  });
});

describe('a browser that refuses the clipboard', () => {
  const rows: { screen: Screen; browser: string; setUp: () => void }[] = [
    { screen: 'home', browser: 'a refused write', setUp: clipboardRefuses },
    { screen: 'home', browser: 'no clipboard', setUp: noClipboard },
    { screen: 'settings', browser: 'a refused write', setUp: clipboardRefuses },
  ];

  // Failure 3: "the block's text is selected and a line says to copy it by hand."
  it.each(rows)('selects the text to copy by hand and says so given $browser on $screen', async ({ screen, setUp }) => {
    setUp();
    const page = await opened(screen);
    await page.tab('macos / linux');
    const saysByHand = (): boolean => /\bby hand\b/.test(norm(seenText(codeBlockOf(page, HOOK_SNIPPET))));
    const before = { selected: page.selected(), saysByHand: saysByHand() };

    await page.copy(HOOK_SNIPPET);

    expect({ before, after: { selected: page.selected(), saysByHand: saysByHand() }, copied: saysCopied(page, HOOK_SNIPPET) }).toEqual({
      before: { selected: '', saysByHand: false },
      after: { selected: HOOK_SNIPPET, saysByHand: true },
      copied: false,
    });
  });
});
