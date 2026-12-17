import { afterEach, describe, expect, it, vi } from 'vitest';
import { findAlertRewrites, type AlertRewrite } from '../core/rewrites';
import type { RunTask } from '../core/sessions';
import { alertText } from '../core/wording';
import { assistant, HOUR, humanPrompt, jsonl, loadFixture, removeTempDirs, SEC, T0, type Files } from './jsonl';
import { liveSession, textOf } from './liveFixtures';
import { MIN } from './replayFixtures';
import { recordedLines, type Turn } from './requestRecords';
import { detailMarkup } from './screens';
import { customTitle, metaJson, runPaths } from './titles';

// Ticket #50, Behaviour 13: a subagent run under its parent (on the parent's session page) is named "<agent
// type> <description>", the agent type a badge; everywhere else "<agent type> <description> (<parent session
// name>)", in plain text with a colon after the agent type. With no agent type, the description alone, with the
// parent in brackets where the rule adds it. The spec's example: agent type "ship-reviewer", description "Ship
// re-review #23 Standards", parent session "Compaction study".

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const SESSION_ID = 'sess-ship';
const PARENT = 'Compaction study';
const paths = runPaths('proj-a', SESSION_ID, 'agent-r1');
const SHIP = metaJson({ description: 'Ship re-review #23 Standards', agentType: 'ship-reviewer' });
/** A metadata file with a description and no agent type, as sessionNames.test.ts writes one. */
const NO_TYPE = JSON.stringify({ description: 'Decide repo name', isBuiltIn: true });

/** The parent session "Compaction study" with one subagent run whose metadata file is `meta`. */
function pageFixture(meta: string): Files {
  return {
    [paths.session]: jsonl(customTitle(PARENT, SESSION_ID), humanPrompt(T0 - SEC), assistant({ id: 'msg_1', at: T0 })),
    [paths.run]: jsonl(assistant({ id: 'msg_a1', at: T0 + 10 * SEC })),
    [paths.meta]: meta,
  };
}

async function pageOf(meta: string): Promise<string> {
  const loaded = await loadFixture(pageFixture(meta));
  return detailMarkup(loaded, SESSION_ID, T0 + HOUR);
}

describe('a run on its parent session page', () => {
  it('shows the badge ship-reviewer then ship re-review #23 standards on the session page', async () => {
    expect(textOf(await pageOf(SHIP))).toContain('ship-reviewer ship re-review #23 standards');
  });

  // "In the interface the agent type is a badge" (ledger Ruling: an element whose whole text is the agent type).
  it('draws the agent type ship-reviewer as an element of its own', async () => {
    expect(await pageOf(SHIP)).toMatch(/>\s*ship-reviewer\s*</);
  });

  // "in plain text it is followed by a colon": the interface shows the badge instead.
  it('shows no colon after the agent type on the session page', async () => {
    expect(textOf(await pageOf(SHIP))).not.toMatch(/ship-reviewer\s*:/);
  });

  it("shows no bracketed parent after the run on its parent's page", async () => {
    expect(textOf(await pageOf(SHIP))).not.toContain('ship re-review #23 standards (compaction study)');
  });

  it("shows a run with no agent type by its description alone on its parent's page", async () => {
    const text = textOf(await pageOf(NO_TYPE));

    expect({ description: text.includes('decide repo name'), bracketed: text.includes('decide repo name (compaction study)') }).toEqual({
      description: true,
      bracketed: false,
    });
  });
});

// The run's requests as rewriteAlerts.test.ts writes them: model-w (priced by liveSession), the first caching
// 100,000 on the 5-minute window, the second a tools change a minute later writing 30,000: one alerting rewrite.
const SESSION_TURN: Turn = { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 100_000 }, model: 'model-w' };
const RUN_TURNS: Turn[] = [
  { id: 'msg_a1', at: T0 + 2 * MIN + 5 * SEC, startAt: T0 + 2 * MIN, usage: { write5m: 100_000 }, model: 'model-w' },
  { id: 'msg_a2', at: T0 + 3 * MIN + 5 * SEC, startAt: T0 + 3 * MIN, usage: { write5m: 30_000 }, model: 'model-w', shape: 'more tools' },
];

/** The one alerting rewrite of the run, in the session "Compaction study", with the run's task as given. */
function runAlert(task: RunTask): AlertRewrite {
  const session = liveSession([customTitle(PARENT, 'sess-1'), ...recordedLines([SESSION_TURN])], 'sess-1', [recordedLines(RUN_TURNS)]);
  const [alert] = findAlertRewrites([session]);
  if (alert === undefined || alert.run === null) throw new Error('the fixture gives no alerting rewrite in the run');
  return { ...alert, run: { ...alert.run, task } };
}

describe('a run named away from its parent', () => {
  it('names a run with no agent type by its description and its parent in brackets in its alert', () => {
    const { title, body } = alertText(runAlert({ description: 'Decide repo name', agentType: null }));

    expect(`${title} ${body}`.toLowerCase()).toContain('decide repo name (compaction study)');
  });
});
