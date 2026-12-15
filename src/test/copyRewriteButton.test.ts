import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { CopyRewrite } from '../ui/components/CopyRewrite';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { BEFORE_TS, COL, copyFixture, inputsOf, REWRITE_TS, tableOf } from './copyRewriteFixtures';
import { mount, type Page } from './detailsRig';
import { elementsIn, type FakeDocument } from './fakePage';
import { compaction, detailPath, getJson, HOUR, humanPrompt, jsonl, loadFixture, oneSession, onlyId, PRIVATE, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { detailMarkup } from './screens';
import { customTitle, metaJson, runPaths } from './titles';

// Spec Behaviour 16, Failure 26 and the constraint that the copy table holds no transcript text, on the
// session page and the Copy button. The suite has no browser: the page is the fake page of fakePage.ts
// and the clipboard, an external boundary of the browser, is a fake navigator.clipboard (bundle,
// Harness). A browser with no clipboard is a refusal (ledger Ruling C8); the text box is a textarea,
// input, pre, code or output element (Ruling C7).

const pages: Page[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const NOW = T0 + HOUR;

type Answer = 'takes' | 'refuses';

/** A fake navigator whose clipboard takes or refuses what is written; returns what it took. Reads are unhandled. */
function fakeClipboard(answer: Answer): string[] {
  const written: string[] = [];
  const unhandled = (): Promise<never> => Promise.reject(new Error('the fake clipboard answers writeText only'));
  const clipboard = {
    writeText: (text: string): Promise<void> => {
      if (answer === 'refuses') return Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
      written.push(text);
      return Promise.resolve();
    },
    readText: unhandled,
    read: unhandled,
    write: unhandled,
    addEventListener: (): undefined => undefined,
    removeEventListener: (): undefined => undefined,
    dispatchEvent: (): boolean => false,
  };
  vi.stubGlobal('navigator', { userAgent: 'cachewise-test', language: 'en', clipboard });
  return written;
}

/** A navigator with no clipboard, as a browser outside a secure context gives. */
function noClipboard(): void {
  vi.stubGlobal('navigator', { userAgent: 'cachewise-test', language: 'en' });
}

async function open(tree: ReactElement, data?: Parameters<typeof mount>[2]): Promise<Page> {
  const page = await mount(tree, NOW, data);
  pages.push(page);
  return page;
}

/** The session page of the fixture's only session on the fake page, its queries seeded from the routes. */
async function sessionPage(files: Files): Promise<Page> {
  const loaded = await loadFixture(files);
  const id = onlyId(loaded);
  const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
  const detail = await getJson<SessionDetailResponse>(loaded.app, detailPath(id));
  return open(createElement(SessionDetail, { id, onBack: () => undefined }), [
    [['sessions'], sessions],
    [['sessions', id], detail],
  ]);
}

/** The markup of the Rewrites list: from the heading whose text begins "rewrites" to the next heading. */
function rewritesMarkup(markup: string): string {
  const headings = [...markup.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/g)];
  const at = headings.findIndex((m) => textOf(m[2] ?? '').trim().startsWith('rewrites'));
  const start = headings[at]?.index;
  if (start === undefined) throw new Error('the page has no Rewrites heading');
  return markup.slice(start, headings[at + 1]?.index ?? markup.length);
}

/** What the text boxes on the page hold: their value, default value, value attribute and text. */
function boxTexts(): string[] {
  const page = document as unknown as FakeDocument;
  return elementsIn(page.body)
    .filter((element) => ['TEXTAREA', 'INPUT', 'PRE', 'CODE', 'OUTPUT'].includes(element.nodeName))
    .flatMap((element) => [element.value, element.defaultValue, element.getAttribute('value') ?? '', element.textContent]);
}

describe('Copy on the Rewrites list', () => {
  it('gives each row of the Rewrites list a Copy button', async () => {
    // Two rewrites: msg_c2 (unknown) and msg_c3, 8 minutes after a 5-minute write (expiry).
    const files = oneSession(
      requestLine('msg_c0', T0, { write5m: 100_000 }),
      requestLine('msg_c1', T0 + MIN, { read: 100_000 }),
      requestLine('msg_c2', T0 + 2 * MIN, { read: 21_000, write5m: 79_000 }),
      requestLine('msg_c3', T0 + 10 * MIN, { write5m: 100_000 }),
    );
    const loaded = await loadFixture(files);

    const section = rewritesMarkup(await detailMarkup(loaded, onlyId(loaded), NOW));

    const buttons = [...section.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].filter((m) => textOf(m[1] ?? '').includes('copy'));
    expect(buttons).toHaveLength(2);
  });

  it('copies the request before and the rewriting request as the table', async () => {
    const written = fakeClipboard('takes');
    const page = await sessionPage(copyFixture);

    await page.press('copy');

    expect(written.map((text) => tableOf(text).rows.map((row) => row[COL.messageId]))).toEqual([['msg_c1', 'msg_c2']]);
  });

  it('takes the last request before a compaction as the request before the first request after it', async () => {
    const written = fakeClipboard('takes');
    const page = await sessionPage(
      oneSession(
        requestLine('msg_k0', T0, { write5m: 100_000 }),
        requestLine('msg_k1', T0 + MIN, { read: 100_000 }),
        compaction(T0 + 90 * SEC),
        requestLine('msg_k2', T0 + 2 * MIN, { write5m: 30_000 }),
      ),
    );

    await page.press('copy');

    expect(written.map((text) => tableOf(text).rows.map((row) => row[COL.messageId]))).toEqual([['msg_k1', 'msg_k2']]);
  });

  it('copies no title, run task, project or transcript text', async () => {
    // The only rewrite is the run's, so its row on the list names the run by its PRIVATE task.
    const paths = runPaths(`${PRIVATE}-proj`, 'sess-pv', 'agent-pv');
    const files: Files = {
      [paths.session]: jsonl(
        customTitle(`Study ${PRIVATE}`, 'sess-pv'),
        humanPrompt(T0 - SEC, `fix ${PRIVATE}`),
        requestLine('msg_s0', T0, { write5m: 100_000 }),
        requestLine('msg_s1', T0 + MIN, { read: 100_000 }),
      ),
      [paths.run]: jsonl(requestLine('msg_r0', T0 + 2 * MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 3 * MIN, { read: 19_000, write5m: 31_000 })),
      [paths.meta]: metaJson({ description: `Index ${PRIVATE}`, agentType: 'Explore' }),
    };
    const written = fakeClipboard('takes');
    const page = await sessionPage(files);

    await page.press('copy');

    expect({ copied: written.length, private: written.some((text) => text.includes(PRIVATE)) }).toEqual({ copied: 1, private: false });
  });
});

describe('CopyRewrite when the clipboard is refused', () => {
  async function copyButton(): Promise<Page> {
    return open(createElement(CopyRewrite, await inputsOf(copyFixture, BEFORE_TS, REWRITE_TS)));
  }

  it('says copy it by hand when the browser refuses the clipboard', async () => {
    fakeClipboard('refuses');
    const page = await copyButton();

    await page.press('copy');

    expect(page.text()).toContain('copy it by hand');
  });

  it('shows the table in a text box when the browser refuses the clipboard', async () => {
    fakeClipboard('refuses');
    const page = await copyButton();

    await page.press('copy');

    expect(boxTexts().some((text) => text.includes('msg_c1') && text.includes('msg_c2') && text.includes('|'))).toBe(true);
  });

  it('says copy it by hand when the browser offers no clipboard', async () => {
    noClipboard();
    const page = await copyButton();

    await page.press('copy');

    expect(page.text()).toContain('copy it by hand');
  });
});
