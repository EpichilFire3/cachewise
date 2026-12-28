import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodeBlock } from '../ui/components/CodeBlock';
import { fakeClockAndFrames, pressKeyOn, stubMotion } from './conceptRig';
import { clipboardRefuses, clipboardTakes } from './continueRig';
import { inheritedAt, mainChain, pixels, valueAt } from './controlRig';
import { elOf, norm, settle } from './detailsRig';
import { type ModePage, openMode, restoreStorage } from './displayModeRig';
import { clickOn, elementsIn, FakeElement, type FakeNode } from './fakePage';
import { fakeNotification } from './liveFixtures';
import { HOOK_SNIPPET, liveState, openSetup, POWERSHELL_SNIPPET } from './setupRig';
import { NOW } from './shellFixtures';
import { elementWithValues, hides, openAncestors } from './theme';

// Ticket #94, spec L1 Behaviour 16 (copy feedback), 17 (the header, the height and the size of a code block) and 18
// (one choice of operating system for every block, kept in the browser), and Failure 3 (a refused clipboard). That a
// block never wraps, copies its text exactly and selects it on a refusal is in setupSnippets.test.ts. Blocks are
// mounted on the fake page of displayModeRig.ts; the clock, the clipboard, the platform and the storage are faked.

const pages: ModePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Block = Parameters<typeof CodeBlock>[0];

const BOTH: Block = {
  label: 'alpha snippet',
  file: '~/.claude/alpha.json',
  text: 'alpha posix line\nalpha second line',
  windows: { file: '%USERPROFILE%\\.claude\\alpha.json', text: 'alpha windows line\nalpha second line' },
};
const OTHER: Block = {
  label: 'bravo snippet',
  file: '~/.claude/bravo.json',
  text: 'bravo posix line',
  windows: { file: '%USERPROFILE%\\.claude\\bravo.json', text: 'bravo windows line' },
};
const ONE: Block = { label: 'charlie command', file: 'Terminal', text: 'charlie only line' };

const POSIX = 'macos / linux';
const WINDOWS = 'windows';

/** A browser on this platform, by each of the ways a page can ask. */
interface Platform {
  userAgent: string;
  platform: string;
  userAgentData: { platform: string; mobile: boolean };
}

const ON_WINDOWS: Platform = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32', userAgentData: { platform: 'Windows', mobile: false } };
const ON_MAC: Platform = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', userAgentData: { platform: 'macOS', mobile: false } };
const ON_LINUX: Platform = { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64', userAgentData: { platform: 'Linux', mobile: false } };

/** The blocks, each in a section of its own, then the copy icon and the check, each in a section too. */
async function openBlocks(blocks: Block[], platform?: Platform): Promise<{ page: ModePage; sections: FakeElement[] }> {
  const build = async (): Promise<ReactElement> => {
    fakeClockAndFrames();
    stubMotion(false);
    if (platform !== undefined) vi.stubGlobal('navigator', { ...platform, language: 'en' });
    const code = await import('../ui/components/CodeBlock');
    const { Icon } = await import('../ui/components/Icon');
    return createElement(
      'div',
      null,
      ...blocks.map((block) => createElement('section', { key: block.label }, createElement(code.CodeBlock, block))),
      createElement('section', { key: 'copy' }, createElement(Icon, { name: 'copy' })),
      createElement('section', { key: 'check' }, createElement(Icon, { name: 'check' })),
    );
  };
  const page = await openMode({ kind: 'working' }, build, NOW);
  pages.push(page);
  return { page, sections: elementsIn(page.root).filter((e) => e.nodeName === 'SECTION') };
}

function sectionAt(sections: FakeElement[], index: number): FakeElement {
  const section = sections[index];
  if (section === undefined) throw new Error(`the page has no section number ${index + 1}`);
  return section;
}

const tabsIn = (within: FakeElement): FakeElement[] => elementsIn(within).filter((e) => e.getAttribute('role') === 'tab');
const selectedIn = (within: FakeElement): string[] => tabsIn(within).filter((tab) => String(tab.getAttribute('aria-selected')) === 'true').map((tab) => norm(tab.textContent));

function tabNamed(within: FakeElement, name: string): FakeElement {
  const tab = tabsIn(within).find((e) => norm(e.textContent) === name);
  if (tab === undefined) throw new Error(`the block has no tab named ${name}`);
  return tab;
}

function copyButton(within: FakeElement): FakeElement {
  const button = elementsIn(within).find((e) => e.nodeName === 'BUTTON' && e.getAttribute('role') !== 'tab');
  if (button === undefined) throw new Error('the block has no copy button');
  return button;
}

async function press(element: FakeElement): Promise<void> {
  clickOn(element);
  await settle();
}

/** What the icon in the element draws, whether React built its shapes or set them as text. */
function drawing(within: FakeElement): string {
  return elementsIn(within)
    .flatMap((e) => {
      const inner: unknown = Reflect.get(e, 'innerHTML');
      const shape = e.namespaceURI.endsWith('svg') && e.nodeName !== 'svg' ? [`${e.nodeName} ${JSON.stringify([...e.attributes])}`] : [];
      return [...shape, ...(typeof inner === 'string' ? [inner] : [])];
    })
    .join('|');
}

/** The elements and texts a person sees in the section, the button and what is in it left out. */
function seenOutside(node: FakeNode, button: FakeElement): string[] {
  if (node === button) return [];
  if (node.nodeType === 3) return [node.nodeValue ?? ''];
  if (node instanceof FakeElement && hides(elOf(node))) return [];
  return [node.nodeName, ...node.childNodes.flatMap((child) => seenOutside(child, button))];
}

describe('the header of a code block', () => {
  it('holds the tabs, the file and the copy button in that order above the text', async () => {
    const { sections } = await openBlocks([BOTH], ON_LINUX);
    const all = elementsIn(sectionAt(sections, 0));
    const holding = (text: string): number => all.findLastIndex((e) => e.textContent.includes(text));

    const places = [all.indexOf(tabNamed(sectionAt(sections, 0), POSIX)), all.indexOf(tabNamed(sectionAt(sections, 0), WINDOWS)), holding(BOTH.file), all.indexOf(copyButton(sectionAt(sections, 0))), holding(BOTH.text)];

    expect({ missing: places.filter((place) => place < 0), places }).toEqual({ missing: [], places: [...places].sort((a, b) => a - b) });
  });

  it('names the file of the tab shown', async () => {
    const { sections } = await openBlocks([BOTH], ON_LINUX);
    const block = sectionAt(sections, 0);

    await press(tabNamed(block, WINDOWS));

    expect({ windows: block.textContent.includes('%USERPROFILE%\\.claude\\alpha.json'), posix: block.textContent.includes('~/.claude/alpha.json') }).toEqual({ windows: true, posix: false });
  });

  it('has no tabs when the text has one variant', async () => {
    const { sections } = await openBlocks([ONE], ON_LINUX);
    const block = sectionAt(sections, 0);

    expect({ tabs: tabsIn(block).length, file: block.textContent.includes('Terminal'), text: block.textContent.includes('charlie only line') }).toEqual({ tabs: 0, file: true, text: true });
  });
});

describe('the body of a code block', () => {
  const markup = renderToStaticMarkup(createElement(CodeBlock, ONE));
  const around = () => [...mainChain(), ...openAncestors(markup, markup.indexOf(ONE.text), elementWithValues)];

  // 20rem is 320 px.
  it('is at most 20rem tall and scrolls beyond that', () => {
    const chain = around();
    const capped = chain
      .map((_el, i) => chain.slice(0, i + 1))
      .filter((part) => valueAt(part, ['max-height', 'max-block-size'], 390) !== undefined)
      .map((part) => ({ tall: pixels(valueAt(part, ['max-height', 'max-block-size'], 390) ?? ''), scrolls: /auto|scroll/.test(valueAt(part, ['overflow', 'overflow-y'], 390) ?? '') }));

    expect(capped).toEqual([{ tall: 320, scrolls: true }]);
  });

  it('letters the code at 14 px', () => {
    expect(inheritedAt(around(), ['font-size', 'font'])).toMatch(/(?:^|\s)(?:0?\.875rem|14px)(?:$|[\s/])/);
  });
});

describe('copying from a code block', () => {
  it('shows the check for 2 seconds after a copy, then the copy icon again', async () => {
    clipboardTakes();
    const { sections } = await openBlocks([ONE]);
    const button = copyButton(sectionAt(sections, 0));
    const names = new Map([
      [drawing(sectionAt(sections, 1)), 'copy'],
      [drawing(sectionAt(sections, 2)), 'check'],
    ]);
    const shown = (): string => names.get(drawing(button)) ?? 'another icon';
    const before = shown();

    await press(button);

    const after = shown();
    await vi.advanceTimersByTimeAsync(1900);
    await settle();
    const late = shown();
    await vi.advanceTimersByTimeAsync(100);
    await settle();
    expect({ icons: names.size, before, after, late, later: shown() }).toEqual({ icons: 2, before: 'copy', after: 'check', late: 'check', later: 'copy' });
  });

  it('changes nothing outside the button after a copy', async () => {
    clipboardTakes();
    const { sections } = await openBlocks([BOTH]);
    const block = sectionAt(sections, 0);
    const button = copyButton(block);
    const before = seenOutside(block, button);

    await press(button);

    expect(seenOutside(block, button)).toEqual(before);
  });

  // The criterion: "the block's text is selected and a line says to copy it by hand". The rest of the wording is open.
  it('says to copy by hand when the clipboard refuses', async () => {
    clipboardRefuses();
    const opened = await openSetup({ screen: 'settings' });
    pages.push(opened.page);
    await opened.tab(POSIX);
    const says = (): boolean => /\bby hand\b/.test(`${norm(opened.page.root.textContent)} ${opened.copyLabel(HOOK_SNIPPET)}`);
    const before = says();

    await opened.copy(HOOK_SNIPPET);

    expect({ before, after: says() }).toEqual({ before: false, after: true });
  });
});

describe('the chosen operating system', () => {
  it('shows the Windows tab on every block once it is chosen on one', async () => {
    const { sections } = await openBlocks([BOTH, OTHER], ON_LINUX);

    await press(tabNamed(sectionAt(sections, 0), WINDOWS));

    const second = sectionAt(sections, 1);
    expect({ selected: selectedIn(second), windows: second.textContent.includes('bravo windows line'), posix: second.textContent.includes('bravo posix line') }).toEqual({
      selected: [WINDOWS],
      windows: true,
      posix: false,
    });
  });

  it('still shows a text with one variant once Windows is chosen', async () => {
    const { sections } = await openBlocks([BOTH, ONE], ON_LINUX);

    await press(tabNamed(sectionAt(sections, 0), WINDOWS));

    expect(sectionAt(sections, 1).textContent).toContain('charlie only line');
  });

  /** What the browser's storage holds. */
  function stored(): [string, string][] {
    const { localStorage } = globalThis;
    return Array.from({ length: localStorage.length }, (_, k) => localStorage.key(k) ?? '').map((key) => [key, localStorage.getItem(key) ?? '']);
  }

  it('shows the Windows tab on Settings after it was chosen on Home in an earlier visit', async () => {
    const home = await openSetup({ screen: 'home' });
    await home.tab(WINDOWS);
    const kept = stored();
    await home.page.unmount();

    const build = async (): Promise<ReactElement> => {
      fakeNotification('granted');
      for (const [key, value] of kept) globalThis.localStorage.setItem(key, value);
      const { LiveSettings } = await import('../ui/screens/LiveSettings');
      return createElement(LiveSettings);
    };
    const settings = await openMode({ kind: 'working' }, build, NOW, [[['live'], liveState()]]);
    pages.push(settings);

    const text = settings.root.textContent;
    expect({ windows: text.includes(POWERSHELL_SNIPPET), posix: text.includes(HOOK_SNIPPET) }).toEqual({ windows: true, posix: false });
  });

  const platforms: { platform: string; browser: Platform; tab: string }[] = [
    { platform: 'Windows', browser: ON_WINDOWS, tab: WINDOWS },
    { platform: 'macOS', browser: ON_MAC, tab: POSIX },
    { platform: 'Linux', browser: ON_LINUX, tab: POSIX },
  ];

  it.each(platforms)('opens on $tab on $platform', async ({ browser, tab }) => {
    const { sections } = await openBlocks([BOTH], browser);

    expect(selectedIn(sectionAt(sections, 0))).toEqual([tab]);
  });

  const moves: { key: string; browser: Platform; from: string; to: string }[] = [
    { key: 'ArrowRight', browser: ON_LINUX, from: POSIX, to: WINDOWS },
    { key: 'ArrowLeft', browser: ON_WINDOWS, from: WINDOWS, to: POSIX },
  ];

  it.each(moves)('moves to $to on $key', async ({ key, browser, from, to }) => {
    const { page, sections } = await openBlocks([BOTH], browser);
    const block = sectionAt(sections, 0);

    await pressKeyOn(tabNamed(block, from), key, false);

    const lists = elementsIn(block).filter((e) => e.getAttribute('role') === 'tablist').length;
    expect({ lists, selected: selectedIn(block), focus: page.root.ownerDocument?.activeElement === tabNamed(block, to) }).toEqual({ lists: 1, selected: [to], focus: true });
  });
});
