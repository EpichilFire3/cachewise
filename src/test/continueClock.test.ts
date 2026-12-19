import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContinueSession } from '../core/continue';
import { COLD, NOW, WARM, withClass } from './continueFixtures';
import { openContinue, type ContinuePage } from './continueRig';
import { restoreStorage } from './displayModeRig';
import { HOUR, SEC } from './jsonl';
import { MIN } from './replayFixtures';
import { said } from './statementText';

// Ticket #75, spec e5-continue-screen Behaviour 12 (the chip counts down each second and reads cold from the
// moment the window ends, with no reload) and the ticket's "warm, cold and age follow the clock in the browser".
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

/** The seconds the chip gives the session, NaN when it gives none. */
function secondsLeft(page: ContinuePage): number {
  const [, minutes, seconds] = /^warm, (\d+):(\d{2}) left$/.exec(chip(page)) ?? [];
  return Number(minutes) * 60 + Number(seconds);
}

describe('the clock', () => {
  // The screen's once-per-second clock is not aligned to the reading, so ten seconds show as 9 to 11.
  it('counts the chip down while Continue is open', async () => {
    const page = await open(WARM);
    const before = secondsLeft(page);

    await page.pass(10 * SEC);

    expect([9, 10, 11]).toContain(before - secondsLeft(page));
  });

  it('turns the card cold when its window ends, with no request', async () => {
    const page = await open(WARM);
    const before = { chip: chip(page).startsWith('warm'), asked: page.asked() };

    await page.pass(3 * MIN + 14 * SEC);

    expect({ before: before.chip, chip: chip(page), sentence: page.text().includes('not saved: a hosted session cannot be saved.'), fetches: page.asked() - before.asked }).toEqual({
      before: true,
      chip: 'cold',
      sentence: true,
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
