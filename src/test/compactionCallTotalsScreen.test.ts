import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fourCalls } from './compactionCallFixtures';
import { HOUR, loadFixture, removeTempDirs, T0 } from './jsonl';
import { textOf } from './liveFixtures';
import { sessionsMarkup } from './screens';

// Ticket #38 criterion 8 on the Sessions screen, through the static-markup harness. The line is the text
// from "compaction calls (estimated)" to the first close of a tr, p, li, div, dl or section element after it
// (Ruling S9). fourCalls: 4 calls, 2 cold, 3 started by Claude Code, 420,000 summarised, 0.618 estimated;
// counts are matched as standalone numbers, tokens and dollars rounded, "420k" being 420K in lower case.
// TZ is pinned as rewriteTotalsScreen.test.ts pins it.

beforeEach(() => {
  vi.stubEnv('TZ', 'UTC');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await removeTempDirs();
});

const SCREEN_NOW = T0 + 6 * HOUR;

const LINE = /compaction calls\s*\(estimated\)/;

// Ticket #73, Behaviour 32 and 33, with ticket #104, Behaviour 93 for the first: the plain name each cause's row begins
// with, lower case as textOf gives it.
const CAUSE_NAMES = ['conversation summarised', 'cache timed out', 'model changed', 'start of the prompt changed', 'cause not found'];

async function screen(): Promise<string> {
  return sessionsMarkup(await loadFixture(fourCalls), SCREEN_NOW);
}

function lineStart(markup: string): number {
  const found = LINE.exec(markup.toLowerCase());
  if (found === null) throw new Error('the screen has no compaction calls (estimated) line');
  return found.index;
}

function lineText(markup: string): string {
  const start = lineStart(markup);
  const rest = markup.slice(start);
  const close = /<\/(tr|p|li|div|dl|section)>/.exec(rest);
  return textOf(rest.slice(0, close === null ? rest.length : close.index));
}

/** Start of the last totals row: a <tr> whose text begins with a cause, as rewriteTotalsScreen.test.ts finds it. */
function lastCauseRow(markup: string): number {
  const rows = [...markup.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map((m) => ({ text: textOf(m[0]).trim(), index: m.index ?? -1 }));
  const starts = CAUSE_NAMES.map((name) => rows.find((r) => r.text.startsWith(name))?.index ?? -1);
  if (starts.some((index) => index < 0)) throw new Error('the screen lacks a cause row');
  return Math.max(...starts);
}

describe('compaction calls line', () => {
  it('shows one compaction calls (estimated) line', async () => {
    const text = textOf(await screen());

    expect(text.split('compaction calls (estimated)').length - 1).toBe(1);
  });

  it('places the line under the totals per rewrite cause', async () => {
    const markup = await screen();

    expect(lineStart(markup)).toBeGreaterThan(lastCauseRow(markup));
  });

  it('shows how many calls, how many ran cold, how many Claude Code started, the summarised tokens and the estimated cost', async () => {
    const text = lineText(await screen());

    expect({
      count: /\b4\b/.test(text),
      cold: /\b2\b/.test(text),
      auto: /\b3\b/.test(text),
      tokens: text.includes('420k'),
      cost: text.includes('~$0.62'),
    }).toEqual({ count: true, cold: true, auto: true, tokens: true, cost: true });
  });
});
