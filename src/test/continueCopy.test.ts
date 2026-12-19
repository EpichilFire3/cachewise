import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { COLD, ID, WARM } from './continueFixtures';
import { clipboardRefuses, clipboardTakes, noClipboard, openContinue, type ContinuePage } from './continueRig';
import { norm } from './detailsRig';
import { restoreStorage } from './displayModeRig';
import { elementsIn, FakeElement } from './fakePage';
import { hovers, textIn } from './screens';

// Ticket #75, spec e5-continue-screen Behaviour 16 (Copy) and 17, Failure 37 (a refused clipboard) and 38 (an id
// a terminal could act on). The clipboard is a fake at the browser's boundary; a browser with none is a refusal,
// as in copyRewriteButton.test.ts.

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

/** An id holding a semicolon, which ends a command in a terminal. */
const UNSAFE_ID = 'sess;cont-qx7';
const UNSAFE: ContinueSession = { ...COLD, id: UNSAFE_ID };

/** The text of each status line on the page that says something was copied. */
function copiedLines(page: ContinuePage): string[] {
  return elementsIn(page.root)
    .filter((e) => e.getAttribute('role') === 'status')
    .map((e) => e.textContent.replace(/\s+/g, ' ').trim())
    .filter((text) => text.startsWith('Copied'));
}

describe('Copy resume command', () => {
  // Most recent first: the warm card is the first, the cold one the second.
  it('puts the resume command of the pressed card on the clipboard', async () => {
    const written = clipboardTakes();
    const page = await open(COLD, { ...WARM, id: 'sess-newer' });

    await page.press('copy resume command', 1);

    expect(written).toEqual([`claude --resume ${ID}`]);
  });

  it('says where to paste it', async () => {
    clipboardTakes();
    const page = await open(COLD);

    await page.press('copy resume command');

    expect(page.text()).toContain('copied. paste it in a terminal in /home/u/work/orrery');
  });

  it('says only to paste it in a terminal when the log records no folder', async () => {
    clipboardTakes();
    const page = await open({ ...COLD, projectPath: null });

    await page.press('copy resume command');

    expect(copiedLines(page)).toEqual(['Copied. Paste it in a terminal.']);
  });

  it('shows neither the session id nor the command after a copy', async () => {
    clipboardTakes();
    const page = await open(COLD);

    await page.press('copy resume command');

    const shown = [textIn(page.markup()), ...hovers(page.markup())];
    expect({ copied: copiedLines(page).length, id: shown.filter((text) => text.includes(ID)), command: shown.filter((text) => text.includes('--resume')) }).toEqual({
      copied: 1,
      id: [],
      command: [],
    });
  });
});

interface Box {
  label: string;
  readOnly: boolean;
  text: string;
}

function labelAround(element: FakeElement): string {
  for (let node = element.parentNode; node !== null; node = node.parentNode) {
    if (node instanceof FakeElement && node.nodeName === 'LABEL') return norm(node.textContent);
  }
  return '';
}

/** The text boxes on the page. React writes a box's first text as its default value. */
function boxes(page: ContinuePage): Box[] {
  return elementsIn(page.root)
    .filter((e) => e.nodeName === 'TEXTAREA')
    .map((e) => ({ label: labelAround(e), readOnly: e.hasAttribute('readonly'), text: e.value || e.defaultValue || e.textContent }));
}

describe('a browser that refuses the clipboard', () => {
  const rows: { browser: string; setUp: () => void; session: ContinueSession; button: string; what: string; text: string }[] = [
    { browser: 'a refused write', setUp: clipboardRefuses, session: COLD, button: 'copy resume command', what: 'the command', text: `claude --resume ${ID}` },
    { browser: 'no clipboard', setUp: noClipboard, session: COLD, button: 'copy resume command', what: 'the command', text: `claude --resume ${ID}` },
    { browser: 'a refused write', setUp: clipboardRefuses, session: UNSAFE, button: 'copy session id', what: 'the session id alone', text: UNSAFE_ID },
  ];

  it.each(rows)('shows $what in a read-only box given $browser', async ({ setUp, session, button, text }) => {
    setUp();
    const page = await open(session);

    await page.press(button);

    expect({ boxes: boxes(page), copied: copiedLines(page) }).toEqual({
      boxes: [{ label: expect.stringContaining('copy it by hand'), readOnly: true, text }],
      copied: [],
    });
  });
});

describe('an id a terminal could act on', () => {
  it('offers Copy session id and says why there is no command', async () => {
    const page = await open(UNSAFE);

    const text = page.text();
    expect({
      id: text.includes('copy session id'),
      command: text.includes('copy resume command'),
      why: /\bno\b[^.]*\bcommand\b[^.]*\bcharacters\b[^.]*\bterminal\b/.test(text),
    }).toEqual({ id: true, command: false, why: true });
  });

  it('copies the session id alone and says so', async () => {
    const written = clipboardTakes();
    const page = await open(UNSAFE);

    await page.press('copy session id');

    expect({ written, said: copiedLines(page) }).toEqual({ written: [UNSAFE_ID], said: ['Copied the session id.'] });
  });
});
