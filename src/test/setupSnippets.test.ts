import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipboardRefuses, clipboardTakes, noClipboard } from './continueRig';
import { elOf } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement, type FakeNode } from './fakePage';
import { HOOK_SNIPPET, openSetup, POWERSHELL_SNIPPET, type SetupPage, snippetElement, STATUS_LINE_SNIPPET } from './setupRig';
import { bothSheets, declared, type El, type Rule, rulesCovering } from './theme';

// Spec e3-landing-and-setup Behaviour 26 and 27 and Failure 44: a snippet on Home and on Settings is shown whole,
// wraps, and is copied exactly as the server sent it; a refused clipboard leaves it in a text box. The fake page
// has no layout, so the wrapping is read as the rules that cause it, as phoneLayout.test.ts does.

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

const SNIPPETS: { screen: Screen; what: string; text: string }[] = [
  { screen: 'home', what: 'status line', text: STATUS_LINE_SNIPPET },
  { screen: 'home', what: 'hook', text: HOOK_SNIPPET },
  { screen: 'home', what: 'PowerShell hook', text: POWERSHELL_SNIPPET },
  { screen: 'settings', what: 'status line', text: STATUS_LINE_SNIPPET },
  { screen: 'settings', what: 'hook', text: HOOK_SNIPPET },
  { screen: 'settings', what: 'PowerShell hook', text: POWERSHELL_SNIPPET },
];

const copiedCount = ({ page }: SetupPage): number => page.text().match(/\bcopied\b/g)?.length ?? 0;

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

describe('a snippet', () => {
  it.each(SNIPPETS)('shows the $what snippet whole on $screen', async ({ screen, text }) => {
    const { page } = await opened(screen);

    expect(snippetElement(page, text).textContent.trim()).toBe(text);
  });

  it.each(SCREENS)('wraps a snippet on $screen instead of scrolling it', async ({ screen }) => {
    const { page } = await opened(screen);
    const shown = snippetElement(page, STATUS_LINE_SNIPPET);

    const space = inherited(shown, ['white-space'], ['pre']);
    const breaks = inherited(shown, ['overflow-wrap', 'word-wrap', 'word-break', 'line-break'], []);

    expect({ wraps: space.some((v) => ['pre-wrap', 'break-spaces'].includes(v)), breaksWords: breaks.some((v) => ['anywhere', 'break-word', 'break-all'].includes(v)) }).toEqual({
      wraps: true,
      breaksWords: true,
    });
  });

  it.each(SNIPPETS)('copies exactly the $what snippet on $screen', async ({ screen, text }) => {
    const written = clipboardTakes();
    const page = await opened(screen);

    await page.copy(text);

    expect(written).toEqual([text]);
  });

  it.each(SCREENS)('says Copied after a copy on $screen', async ({ screen }) => {
    clipboardTakes();
    const page = await opened(screen);
    const before = copiedCount(page);

    await page.copy(STATUS_LINE_SNIPPET);

    expect(copiedCount(page)).toBeGreaterThan(before);
  });
});

/** The texts of the text boxes on the page. React writes a box's first text as its default value. */
function boxes({ page }: SetupPage): string[] {
  return elementsIn(page.root)
    .filter((e) => e.nodeName === 'TEXTAREA')
    .map((e) => e.value || e.defaultValue || e.textContent);
}

describe('a browser that refuses the clipboard', () => {
  const rows: { screen: Screen; browser: string; setUp: () => void }[] = [
    { screen: 'home', browser: 'a refused write', setUp: clipboardRefuses },
    { screen: 'home', browser: 'no clipboard', setUp: noClipboard },
    { screen: 'settings', browser: 'a refused write', setUp: clipboardRefuses },
  ];

  it.each(rows)('shows the text in a box to copy by hand given $browser on $screen', async ({ screen, setUp }) => {
    setUp();
    const page = await opened(screen);
    const before = { box: boxes(page).includes(HOOK_SNIPPET), copied: copiedCount(page) };

    await page.copy(HOOK_SNIPPET);

    expect({ before: before.box, after: boxes(page).includes(HOOK_SNIPPET), copied: copiedCount(page) - before.copied }).toEqual({ before: false, after: true, copied: 0 });
  });
});
