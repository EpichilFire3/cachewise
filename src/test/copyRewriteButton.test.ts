import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inMode } from './chartTipsRig';
import { BEFORE_TS, COL, copyFixture, inputsOf, installedPage, REWRITE_TS, tableOf } from './copyRewriteFixtures';
import { restoreStorage } from './displayModeRig';
import { elementsIn } from './fakePage';
import { compaction, humanPrompt, jsonl, oneSession, PRIVATE, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { MIN } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';
import { ALL, controlsNamed, COPY, onSessionPage, pressNamed, requestRows } from './sessionPageRig';
import { customTitle, metaJson, runPaths } from './titles';

// Spec Behaviour 16, Failure 26 and the constraint that the copy table holds no transcript text, on the
// session page and the Copy button. The suite has no browser: the page is the fake page of fakePage.ts
// and the clipboard, an external boundary of the browser, is a fake navigator.clipboard (bundle,
// Harness). A browser with no clipboard is a refusal (ledger Ruling C8); the text box is a textarea,
// input, pre, code or output element (Ruling C7).

afterEach(async () => {
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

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

/** Presses the first re-read's copy button on the session page of the files' only session. */
const pressCopy = (files: Files): Promise<void> => onSessionPage(files, (page) => pressNamed(page.root, COPY));

/** What the text boxes on the page hold: their value, default value, value attribute and text. */
function boxTexts(): string[] {
  return elementsIn(installedPage().body)
    .filter((element) => ['TEXTAREA', 'INPUT', 'PRE', 'CODE', 'OUTPUT'].includes(element.nodeName))
    .flatMap((element) => [element.value, element.defaultValue, element.getAttribute('value') ?? '', element.textContent]);
}

describe('the copy button of a re-read row', () => {
  // Spec ui-declutter-and-cache-actions Behaviour 53: each re-read row carries one, labelled "Copy these requests as
  // Markdown"; a row that is no re-read carries none. Two of the four requests are re-reads: msg_c2 (unknown) and
  // msg_c3, 8 minutes after a 5-minute write (expiry).
  it('is on each re-read row of the Requests table and on no other', async () => {
    const files = oneSession(
      requestLine('msg_c0', T0, { write5m: 100_000 }),
      requestLine('msg_c1', T0 + MIN, { read: 100_000 }),
      requestLine('msg_c2', T0 + 2 * MIN, { read: 21_000, write5m: 79_000 }),
      requestLine('msg_c3', T0 + 10 * MIN, { write5m: 100_000 }),
    );

    const carried = await onSessionPage(files, async (page) => {
      const rows = (): number[] =>
        elementsIn(page.root)
          .filter((element) => element.nodeName === 'TR')
          .map((row) => controlsNamed(row, COPY).length)
          .filter((count) => count > 0);
      const reReads = rows();
      await pressNamed(page.root, ALL);
      return { reReads, all: rows(), listed: requestRows(page.markup()).length };
    });

    expect(carried).toEqual({ reReads: [1, 1], all: [1, 1], listed: 4 });
  });

  it('copies the request before and the re-reading request as the table', async () => {
    const written = fakeClipboard('takes');

    await pressCopy(copyFixture);

    expect(written.map((text) => tableOf(text).rows.map((row) => row[COL.messageId]))).toEqual([['msg_c1', 'msg_c2']]);
  });

  it('takes the last request before a compaction as the request before the first request after it', async () => {
    const written = fakeClipboard('takes');

    await pressCopy(
      oneSession(
        requestLine('msg_k0', T0, { write5m: 100_000 }),
        requestLine('msg_k1', T0 + MIN, { read: 100_000 }),
        compaction(T0 + 90 * SEC),
        requestLine('msg_k2', T0 + 2 * MIN, { write5m: 30_000 }),
      ),
    );

    expect(written.map((text) => tableOf(text).rows.map((row) => row[COL.messageId]))).toEqual([['msg_k1', 'msg_k2']]);
  });

  it('copies no title, run task, project or transcript text', async () => {
    // The only re-read is the session's own second request; the title, the prompt, the project and the run's task are PRIVATE.
    const paths = runPaths(`${PRIVATE}-proj`, 'sess-pv', 'agent-pv');
    const files: Files = {
      [paths.session]: jsonl(
        customTitle(`Study ${PRIVATE}`, 'sess-pv'),
        humanPrompt(T0 - SEC, `fix ${PRIVATE}`),
        requestLine('msg_s0', T0, { write5m: 100_000 }),
        requestLine('msg_s1', T0 + MIN, { read: 21_000, write5m: 79_000 }),
      ),
      [paths.run]: jsonl(requestLine('msg_r0', T0 + 2 * MIN, { write5m: 50_000 }), requestLine('msg_r1', T0 + 3 * MIN, { read: 50_000 })),
      [paths.meta]: metaJson({ description: `Index ${PRIVATE}`, agentType: 'Explore' }),
    };
    const written = fakeClipboard('takes');

    await pressCopy(files);

    expect({ copied: written.length, private: written.some((text) => text.includes(PRIVATE)) }).toEqual({ copied: 1, private: false });
  });
});

describe('CopyRewrite when the clipboard is refused', () => {
  /** What the button alone shows once it is pressed: the page's text and what its text boxes hold. */
  async function pressed(): Promise<{ text: string; boxes: string[] }> {
    const inputs = await inputsOf(copyFixture, BEFORE_TS, REWRITE_TS);
    return inMode(
      'regular',
      async () => createElement((await import('../ui/components/CopyRewrite')).CopyRewrite, inputs),
      async (page) => {
        await pressNamed(page.root, COPY);
        return { text: page.text(), boxes: boxTexts() };
      },
    );
  }

  it('says copy it by hand when the browser refuses the clipboard', async () => {
    fakeClipboard('refuses');

    expect((await pressed()).text).toContain('copy it by hand');
  });

  it('shows the table in a text box when the browser refuses the clipboard', async () => {
    fakeClipboard('refuses');

    const { boxes } = await pressed();

    expect(boxes.some((text) => text.includes('msg_c1') && text.includes('msg_c2') && text.includes('|'))).toBe(true);
  });

  it('says copy it by hand when the browser offers no clipboard', async () => {
    noClipboard();

    expect((await pressed()).text).toContain('copy it by hand');
  });
});
