import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { COLD, NOW, WARM, withClass } from './continueFixtures';
import { openContinue, type ContinuePage } from './continueRig';
import { restoreStorage } from './displayModeRig';
import { HOUR, SEC } from './jsonl';
import { MIN } from './replayFixtures';
import { said } from './statementText';

// Ticket #75, spec e5-continue-screen Behaviour 12 (the chip reads cold from the moment the window ends, with no
// reload; ticket #94 takes the countdown out of the chip) and the ticket's "warm, cold and age follow the clock in the browser".
// The screen is mounted and the clock runs; nothing is fetched meanwhile (Behaviour 30).

const pages: ContinuePage[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close();
  restoreStorage();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open(session: ContinueSession): Promise<ContinuePage> {
  const page = await openContinue([session]);
  pages.push(page);
  return page;
}

const chip = (page: ContinuePage): string => said(withClass(page.markup(), 'badge')[0] ?? '');

describe('the clock', () => {
  // Ticket #94, spec L1 Behaviour 14: the chip of a Warm session says "Warm" and no more, so no countdown runs in it.
  it('keeps the chip at Warm while the window runs', async () => {
    const page = await open(WARM);
    const before = chip(page);

    await page.pass(10 * SEC);

    expect({ before, after: chip(page) }).toEqual({ before: 'warm', after: 'warm' });
  });

  it('turns the card cold when its window ends, with no request', async () => {
    const page = await open(WARM);
    const before = { chip: chip(page).startsWith('warm'), asked: page.asked() };

    await page.pass(3 * MIN + 14 * SEC);

    // Spec L1 Behaviour 47: the large figure of a Cold card.
    expect({ before: before.chip, chip: chip(page), figure: said(page.markup()).includes('re-reads 500k tokens (~$30)'), fetches: page.asked() - before.asked }).toEqual({
      before: true,
      chip: 'cold',
      figure: true,
      fetches: 0,
    });
  });

  it('ages the card while Continue is open', async () => {
    const page = await open({ ...COLD, lastTs: NOW - 10 * SEC, expiresAt: NOW - 10 * SEC + HOUR });
    const before = page.text().includes('just now');

    await page.pass(MIN);

    expect({ before, after: page.text().includes('1 min ago') }).toEqual({ before: true, after: true });
  });
});
