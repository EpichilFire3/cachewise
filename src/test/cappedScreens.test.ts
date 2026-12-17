import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { SessionDetail } from '../ui/screens/SessionDetail';
import { Sessions } from '../ui/screens/Sessions';
import { pad, sessionsOf, TITLES } from './cappedFixtures';
import { mount, type Page } from './detailsRig';
import { assistant, detailPath, getJson, HOUR, humanPrompt, jsonl, loadFixture, oneSession, onlyId, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { detailMarkup, renderSeeded } from './screens';
import { buttonWith } from './themeScreens';
import { metaJson, runPaths } from './titles';

// ui-revision Behaviour 20, Failure 33 and Failure 34 on the screens that cap a long list:
// - Session page: subagent runs ordered by cost, highest first, 10 shown; "Show all 119" under 119 runs.
// - Sessions: the full list sorted by the current sort, then the first 50 rows (a sort changed while the list
//   is closed: cappedSortChange.test.ts).
// - Request timeline: 200 rows, on the same shared control.
// The control is absent where N is not above the cap. A row is shown when its unique name is in the shown
// text (ledger Ruling 3).

const pages: Page[] = [];

afterEach(async () => {
  for (const page of pages.splice(0)) await page.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await removeTempDirs();
});

const NOW = T0 + 4 * HOUR;

// Sessions over cappedFixtures.ts: every sortable field rises with the session number (ledger Ruling 2).
function sessionsScreen(count: number): string {
  return renderSeeded([[['sessions'], sessionsOf(count)]], createElement(Sessions, { onOpen: () => undefined }), NOW);
}

describe('Sessions', () => {
  it('shows show all 51 under 51 sessions', () => {
    expect(textOf(sessionsScreen(51))).toContain('show all 51');
  });

  it('shows no Show all control for 50 sessions', () => {
    expect(textOf(sessionsScreen(50))).not.toContain('show all');
  });

  it('shows the first 50 sessions of the current sort', () => {
    const markup = sessionsScreen(51);

    const text = textOf(markup);
    const direction = /<th\b[^>]*\saria-sort="(ascending|descending)"/.exec(markup)?.[1] ?? null;
    expect([
      { direction: 'ascending', hidden: ['session 51'] },
      { direction: 'descending', hidden: ['session 01'] },
    ]).toContainEqual({ direction, hidden: TITLES.filter((title) => !text.includes(title)) });
  });
});

// Session page. Run k of n is named "Probe rrr", rrr its cost rank r = (k x 37 mod n) + 1, so the runs' file
// and id order is not their cost order. Each run makes one request on the shipped price file's
// claude-sonnet-5-5 (input 2 per million) of r x 10,000 uncached input tokens: a cost of 0.02 x r.
const RUNS_ID = 'sess-runs';
const PRICED = 'claude-sonnet-5-5';

function runsFixture(count: number): Files {
  const files: Files = { [`proj-a/${RUNS_ID}.jsonl`]: jsonl(humanPrompt(T0 - SEC), assistant({ id: 'msg_1', at: T0, model: PRICED })) };
  for (let k = 0; k < count; k++) {
    const rank = ((k * 37) % count) + 1;
    const paths = runPaths('proj-a', RUNS_ID, `agent-${pad(k, 3)}`);
    files[paths.run] = jsonl(assistant({ id: `msg_r${k}`, at: T0 + (k + 1) * SEC, model: PRICED, usage: { input: rank * 10_000, output: 0 } }));
    files[paths.meta] = metaJson({ description: `Probe ${pad(rank, 3)}`, toolUseId: `toolu_meta_${k}` });
  }
  return files;
}

function probes(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `probe ${pad(i + 1, 3)}`);
}

async function runsMarkup(count: number): Promise<string> {
  const loaded = await loadFixture(runsFixture(count));
  return detailMarkup(loaded, RUNS_ID, NOW);
}

async function runsPage(count: number): Promise<Page> {
  const loaded = await loadFixture(runsFixture(count));
  const sessions = await getJson<SessionsResponse>(loaded.app, '/api/sessions');
  const detail = await getJson<SessionDetailResponse>(loaded.app, detailPath(RUNS_ID));
  const page = await mount(createElement(SessionDetail, { id: RUNS_ID }), NOW, [
    [['sessions'], sessions],
    [['sessions', RUNS_ID], detail],
  ]);
  pages.push(page);
  return page;
}

describe('session page subagent runs', () => {
  it('shows the 10 highest-cost runs of 119, highest first', async () => {
    const text = textOf(await runsMarkup(119));

    const shown = probes(119)
      .filter((probe) => text.includes(probe))
      .sort((a, b) => text.indexOf(a) - text.indexOf(b));
    expect(shown).toEqual(['probe 119', 'probe 118', 'probe 117', 'probe 116', 'probe 115', 'probe 114', 'probe 113', 'probe 112', 'probe 111', 'probe 110']);
  });

  it('shows show all 119 under 119 runs', async () => {
    expect(textOf(await runsMarkup(119))).toContain('show all 119');
  });

  it('shows all 119 runs after Show all 119 is pressed', async () => {
    const page = await runsPage(119);

    await page.press('show all 119');

    const text = page.text();
    expect(probes(119).filter((probe) => !text.includes(probe))).toEqual([]);
  });

  it('shows no Show all control for 10 runs', async () => {
    expect(textOf(await runsMarkup(10))).not.toContain('show all');
  });

  it('shows the control show all 11 for 11 runs', async () => {
    expect(textOf(await runsMarkup(11))).toContain('show all 11');
  });
});

// Request timeline: one session of n requests a minute apart on one timeline, none ending a turn.
async function timelineMarkup(count: number): Promise<string> {
  const loaded = await loadFixture(oneSession(humanPrompt(T0 - SEC), ...Array.from({ length: count }, (_, k) => assistant({ id: `msg_${k}`, at: T0 + k * MIN }))));
  return detailMarkup(loaded, onlyId(loaded), NOW);
}

describe('request timeline', () => {
  it('shows show all 201 under 201 requests', async () => {
    expect(textOf(await timelineMarkup(201))).toContain('show all 201');
  });

  it('shows no Show all control for 200 requests', async () => {
    expect(textOf(await timelineMarkup(200))).not.toContain('show all');
  });

  // The shared control: the same quiet button every capped list ends with (Behaviour 5 and 6: class quiet).
  it("draws the timeline's Show all control as a quiet button", async () => {
    expect(buttonWith(await timelineMarkup(201), 'show all 201').classes).toContain('quiet');
  });
});
