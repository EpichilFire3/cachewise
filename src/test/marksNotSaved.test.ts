import { afterEach, describe, expect, it, vi } from 'vitest';
import { restoreStorage } from './displayModeRig';
import { HOUR } from './jsonl';
import { besideButton, buttonNamed, cardNamed, fieldIn, left, openMarked, outline, pressButton, pressNamed, REASON, textOfField, typeOver, type MarkedPage } from './marksRig';

// Ticket #76, spec e5-continue-screen Failure 39 on Continue: a button is disabled while its change is saved; when
// saving fails nothing on the screen changes and "Could not save" with the reason shows beside the button that was
// pressed. The row of All sessions is in sessionsMarks.test.ts.

const pages: MarkedPage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Pinned Prism, then Alpha, then Quartz on the shelf. */
async function open(): Promise<MarkedPage> {
  const page = await openMarked([left('Alpha', 2 * HOUR), left('Prism', 3 * HOUR, { marks: { pinned: true } }), left('Quartz', 50 * HOUR)]);
  pages.push(page);
  return page;
}

const NAMES = ['alpha', 'prism', 'quartz'];
const SHOWN = ['prism', 'alpha', 'stale', 'quartz'];

/** What the failure beside the button says, and the sessions named in the same place. */
function failureAt(page: MarkedPage, card: string | null, label: RegExp): { says: boolean; names: string[] } {
  const text = besideButton(buttonNamed(card === null ? page.root : cardNamed(page.root, card), label), /could not save/);
  return { says: text.includes('could not save') && text.includes(REASON), names: NAMES.filter((name) => text.includes(name)) };
}

describe('a change that could not be saved', () => {
  // The name of another session in the same place would mean the message stands away from the button.
  const rows: { button: string; card: string; label: RegExp }[] = [
    { button: 'Pin', card: 'alpha', label: /^pin\b/ },
    { button: 'Unpin', card: 'prism', label: /^unpin\b/ },
    { button: 'Drop', card: 'alpha', label: /^drop\b/ },
    { button: 'Keep', card: 'quartz', label: /^keep\b/ },
  ];

  it.each(rows)('says so beside $button and changes nothing', async ({ card, label }) => {
    const page = await open();
    page.server.taking = 'unreachable';

    await pressNamed(page, cardNamed(page.root, card), label);

    const { says, names } = failureAt(page, card, label);
    expect({ says, others: names.filter((name) => name !== card), shown: outline(page.root) }).toEqual({ says: true, others: [], shown: SHOWN });
  });

  it("says so on the shelf's heading row for Drop all and changes nothing", async () => {
    const page = await open();
    page.server.taking = 'unreachable';

    await pressNamed(page, page.root, /^drop all\b/);

    expect({ ...failureAt(page, null, /^drop all\b/), shown: outline(page.root) }).toEqual({ says: true, names: [], shown: SHOWN });
  });

  it('says so on the undo line for Undo and changes nothing', async () => {
    const page = await open();
    await pressNamed(page, cardNamed(page.root, 'alpha'), /^drop\b/);
    page.server.taking = 'unreachable';

    await pressNamed(page, page.root, /^undo\b/);

    const { says, names } = failureAt(page, null, /^undo\b/);
    expect({ says, others: names.filter((name) => name !== 'alpha'), shown: outline(page.root) }).toEqual({
      says: true,
      others: [],
      shown: ['prism', 'dropped alpha.', 'stale', 'quartz'],
    });
  });

  it('keeps a typed name in its open field', async () => {
    const page = await open();
    await pressNamed(page, cardNamed(page.root, 'alpha'), /^name\b/);
    await typeOver(page, 'Dawn optics');
    page.server.taking = 'unreachable';

    await pressNamed(page, page.root, /^save\b/);

    expect({ field: textOfField(fieldIn(page.root)), says: failureAt(page, 'alpha', /^save\b/).says, shown: outline(page.root) }).toEqual({
      field: 'Dawn optics',
      says: true,
      shown: SHOWN,
    });
  });

  it('says so when the server answers with an error', async () => {
    const page = await open();
    page.server.taking = 'error';

    await pressNamed(page, cardNamed(page.root, 'alpha'), /^pin\b/);

    expect({ said: besideButton(buttonNamed(cardNamed(page.root, 'alpha'), /^pin\b/), /could not save/) !== '', shown: outline(page.root) }).toEqual({ said: true, shown: SHOWN });
  });
});

describe('a change being saved', () => {
  it('disables the button while its change is saved', async () => {
    const page = await open();
    page.server.taking = 'holds';
    const pin = buttonNamed(cardNamed(page.root, 'alpha'), /^pin\b/);
    await pressButton(page, pin);
    const disabled = pin.hasAttribute('disabled');

    await pressButton(page, pin);

    expect({ disabled, changes: page.server.changes }).toEqual({ disabled: true, changes: [{ ids: ['s-alpha'], change: { pinned: true } }] });
  });

  it('applies the change once it is saved', async () => {
    const page = await open();
    page.server.taking = 'holds';
    await pressNamed(page, cardNamed(page.root, 'alpha'), /^pin\b/);
    const during = outline(page.root);

    page.server.release();
    await page.pass(50);
    await page.pass(50);

    expect({ during, after: outline(page.root) }).toEqual({ during: SHOWN, after: ['alpha', 'prism', 'stale', 'quartz'] });
  });
});
