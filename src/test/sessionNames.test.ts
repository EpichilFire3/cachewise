import { afterEach, describe, expect, it, vi } from 'vitest';
import { tokenTotal, type RunTask } from '../core/sessions';
import { sessionName } from '../core/wording';
import type { SessionDetailResponse, SessionsResponse } from '../server/app';
import { runName } from '../ui/lib/format';
import { assistant, detailPath, getJson, HOUR, humanPrompt, jsonl, loadFixture, onlyId, removeTempDirs, SEC, T0, type Files, type Loaded } from './jsonl';
import { textOf } from './liveFixtures';
import { withOrigin } from './origins';
import { detailMarkup, hovers, sessionsMarkup } from './screens';
import { aiTitle, customTitle, metaJson, runPaths } from './titles';

// Spec Behaviour 52 (Addendum 2): a session is named by its latest custom title, else its latest
// generated title, else its project name and start time, else its project name alone. Failure 56: a
// missing, unreadable or description-less metadata file gives the fallback and is not counted as a parse
// failure; title and metadata entries change no count. Ticket #50, Behaviour 12: a session or subagent run
// id appears in no visible text, hovers included. Behaviour 13: a run under its parent is named "<agent
// type> <description>", elsewhere with "(<parent session name>)" after it; the description alone with no
// agent type; "subagent" with no task metadata; a colon after the agent type in plain text, a badge in the
// interface. Behaviour 11: the project name is the last folder of the working folder the log records.

afterEach(async () => {
  vi.useRealTimers();
  await removeTempDirs();
});

const SESSION_ID = 'c0ffee12-names';
const RUN_FILE = 'agent-7f3e91';
const paths = runPaths('proj-a', SESSION_ID, RUN_FILE);
const AI = 'Context and compaction settings';
const CUSTOM = 'Compaction study';
const SCREEN_NOW = T0 + HOUR;

function oneFile(...lines: string[]): Files {
  return { [paths.session]: jsonl(...lines) };
}

const request = (): string => assistant({ id: 'msg_1', at: T0 });

describe('session title', () => {
  const rows: { name: string; lines: string[]; title: string | null }[] = [
    { name: 'an ai-title and a later custom title', lines: [aiTitle(AI, SESSION_ID), request(), customTitle(CUSTOM, SESSION_ID)], title: CUSTOM },
    { name: 'a custom title and a later ai-title', lines: [customTitle(CUSTOM, SESSION_ID), request(), aiTitle(AI, SESSION_ID)], title: CUSTOM },
    { name: 'an ai-title only', lines: [request(), aiTitle(AI, SESSION_ID)], title: AI },
    { name: 'two custom titles', lines: [customTitle('First draft', SESSION_ID), request(), customTitle(CUSTOM, SESSION_ID)], title: CUSTOM },
    { name: 'no title', lines: [request()], title: null },
  ];

  it.each(rows)('names the session $title when its log carries $name', async ({ lines, title }) => {
    const loaded = await loadFixture(oneFile(...lines));

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => s.title)).toEqual([title]);
  });
});

/** The working folder the session's entries record: its project name is "jsonrag" (Behaviour 11). */
const inFolder = (line: string): string => withOrigin(line, { cwd: '/home/a/jsonrag' });

/** The spec's examples: a session titled AI then CUSTOM, with one subagent run whose metadata is `meta` (none when null). */
function namesFixture(meta: string | null): Files {
  const files: Files = {
    [paths.session]: jsonl(aiTitle(AI, SESSION_ID), inFolder(humanPrompt(T0 - SEC)), inFolder(request()), customTitle(CUSTOM, SESSION_ID)),
    [paths.run]: jsonl(assistant({ id: 'msg_a1', at: T0 + 10 * SEC })),
  };
  return meta === null ? files : { ...files, [paths.meta]: meta };
}

const FULL_META = metaJson({ description: 'Decide repo name', agentType: 'general-purpose' });

describe('Sessions names', () => {
  it('names the session Compaction study', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));

    expect(textOf(await sessionsMarkup(loaded, SCREEN_NOW))).toContain('compaction study');
  });

  it('keeps the project jsonrag beside the name', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));

    expect(textOf(await sessionsMarkup(loaded, SCREEN_NOW))).toContain('jsonrag');
  });

  it('shows no session id outside a hover', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));

    expect(textOf(await sessionsMarkup(loaded, SCREEN_NOW))).not.toContain(onlyId(loaded).toLowerCase());
  });

  // Behaviour 12: the id appears in no visible text, so in no hover either.
  it('shows the session id in no hover', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));

    expect(hovers(await sessionsMarkup(loaded, SCREEN_NOW)).filter((h) => h.includes(onlyId(loaded)))).toEqual([]);
  });
});

describe('sessionName', () => {
  // Behaviour 52: the title, else (no timestamped entry, Failure 55) the project name alone.
  const rows: { name: string; session: { title: string | null; project: string; startTs: number | null }; expected: string }[] = [
    { name: 'a titled session', session: { title: CUSTOM, project: 'proj-a', startTs: T0 }, expected: CUSTOM },
    { name: 'an untitled session with no start', session: { title: null, project: 'proj-a', startTs: null }, expected: 'proj-a' },
    { name: 'a session with no title key and no start', session: { title: null, project: 'proj-a', startTs: null }, expected: 'proj-a' },
  ];

  it.each(rows)('names $name as $expected', ({ session, expected }) => {
    expect(sessionName(session)).toBe(expected);
  });

  // Ruling 13: the time format is not specified; the name carries the project and something more, never the epoch.
  it('names an untitled session with a start time by its project and that time', () => {
    const name = sessionName({ title: null, project: 'proj-a', startTs: T0 });

    expect({ project: name.includes('proj-a'), more: name !== 'proj-a', epoch: name.includes('1970') }).toEqual({
      project: true,
      more: true,
      epoch: false,
    });
  });
});

describe('subagent task', () => {
  const rows: { name: string; meta: string | null; task: RunTask | null }[] = [
    { name: 'a metadata file with description and agent type', meta: FULL_META, task: { description: 'Decide repo name', agentType: 'general-purpose' } },
    { name: 'a metadata file with a description and no agent type', meta: JSON.stringify({ description: 'Decide repo name', isBuiltIn: true }), task: { description: 'Decide repo name', agentType: null } },
    { name: 'no metadata file', meta: null, task: null },
    { name: 'a metadata file that is not JSON', meta: '{"description": "Decide repo', task: null },
    { name: 'a metadata file with no description', meta: metaJson({ agentType: 'general-purpose' }), task: null },
  ];

  it.each(rows)('keeps task $task from $name', async ({ meta, task }) => {
    const loaded = await loadFixture(namesFixture(meta));

    const body = await getJson<SessionDetailResponse>(loaded.app, detailPath(onlyId(loaded)));

    expect(body.subagents.map((r) => r.task)).toEqual([task]);
  });

  // Failure 56 and Ruling 9: the parse failure count is the report's skipped count.
  const failureRows: { name: string; meta: string | null }[] = [
    { name: 'missing', meta: null },
    { name: 'not JSON', meta: '{"description": "Decide repo' },
    { name: 'without a description', meta: metaJson({ agentType: 'general-purpose' }) },
  ];

  it.each(failureRows)('counts no parse failure for a metadata file that is $name', async ({ meta }) => {
    const loaded = await loadFixture(namesFixture(meta));

    expect(loaded.history.report.skipped).toBe(0);
  });
});

describe('runName', () => {
  // Behaviour 13: in plain text the agent type is followed by a colon; under the parent no brackets, elsewhere
  // the parent's session name in brackets.
  const titled = { title: CUSTOM, project: 'proj-a', startTs: T0 };
  const bare = { title: null, project: 'proj-a', startTs: null };
  const full: RunTask = { description: 'Decide repo name', agentType: 'general-purpose' };
  const noType: RunTask = { description: 'Decide repo name', agentType: null };
  const rows: { name: string; task: RunTask | null; session: typeof titled | typeof bare; isUnderParent: boolean; expected: string }[] = [
    { name: 'a run with description and agent type under its parent', task: full, session: titled, isUnderParent: true, expected: 'general-purpose: Decide repo name' },
    { name: 'a run with description and agent type elsewhere', task: full, session: titled, isUnderParent: false, expected: 'general-purpose: Decide repo name (Compaction study)' },
    {
      name: "the spec's ship-reviewer run elsewhere",
      task: { description: 'Ship re-review #23 Standards', agentType: 'ship-reviewer' },
      session: titled,
      isUnderParent: false,
      expected: 'ship-reviewer: Ship re-review #23 Standards (Compaction study)',
    },
    { name: 'a run with no agent type under its parent', task: noType, session: titled, isUnderParent: true, expected: 'Decide repo name' },
    { name: 'a run with no agent type elsewhere', task: noType, session: titled, isUnderParent: false, expected: 'Decide repo name (Compaction study)' },
    { name: 'a run with no task under its parent', task: null, session: titled, isUnderParent: true, expected: 'subagent' },
    { name: 'a run with no task elsewhere in a titled session', task: null, session: titled, isUnderParent: false, expected: 'subagent (Compaction study)' },
    { name: 'a run with no task elsewhere in a session named by its project alone', task: null, session: bare, isUnderParent: false, expected: 'subagent (proj-a)' },
  ];

  it.each(rows)('names $name $expected', ({ task, session, isUnderParent, expected }) => {
    expect(runName(task, session, isUnderParent)).toBe(expected);
  });
});

async function runId(loaded: Loaded): Promise<string> {
  const body = await getJson<SessionDetailResponse>(loaded.app, detailPath(onlyId(loaded)));
  const run = body.subagents[0];
  if (run === undefined) throw new Error('the fixture session has no subagent run');
  return run.id;
}

describe('Session detail run names', () => {
  // Behaviour 13: under its parent, the badge "general-purpose" then "Decide repo name", with no bracketed parent.
  it('names the run general-purpose decide repo name', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));

    expect(textOf(await detailMarkup(loaded, onlyId(loaded), SCREEN_NOW))).toContain('general-purpose decide repo name');
  });

  // Behaviour 13: with no task metadata, "subagent" under its parent, with no bracketed parent.
  it('names a run with no metadata file subagent', async () => {
    const loaded = await loadFixture(namesFixture(null));

    const text = textOf(await detailMarkup(loaded, onlyId(loaded), SCREEN_NOW));

    expect({ subagent: text.includes('subagent'), bracketed: text.includes('subagent (compaction study)'), old: text.includes('subagent of') }).toEqual({
      subagent: true,
      bracketed: false,
      old: false,
    });
  });

  it('shows no run id outside a hover', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));
    const id = await runId(loaded);

    expect(textOf(await detailMarkup(loaded, onlyId(loaded), SCREEN_NOW))).not.toContain(id.toLowerCase());
  });

  // Behaviour 12: the run id appears in no visible text, so in no hover either.
  it('shows the run id in no hover', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));
    const id = await runId(loaded);

    expect(hovers(await detailMarkup(loaded, onlyId(loaded), SCREEN_NOW)).filter((h) => h.includes(id))).toEqual([]);
  });
});

// Failure 56: title and metadata entries are not requests. claude-sonnet-5-5 (shipped price file, as
// replayApi.test.ts reads it): input 2 and output 10 per million, write 1h x2, read x0.05 (ticket #15).
// The request: 3 x 2e-6 + 90,000 x 0.1e-6 + 10,000 x 4e-6 + 500 x 10e-6 = 0.054006; 100,503 tokens.
describe('counts unchanged', () => {
  it('counts title entries as no request, cost or token', async () => {
    const loaded = await loadFixture(
      oneFile(
        aiTitle(AI, SESSION_ID),
        humanPrompt(T0 - SEC),
        assistant({ id: 'msg_1', at: T0, model: 'claude-sonnet-5-5', usage: { input: 3, read: 90_000, write1h: 10_000, output: 500 } }),
        customTitle(CUSTOM, SESSION_ID),
        aiTitle('A later generated title', SESSION_ID),
      ),
    );

    const body = await getJson<SessionsResponse>(loaded.app, '/api/sessions');

    expect(body.sessions.map((s) => ({ requests: s.requestCount, cost: s.cost.point, tokens: tokenTotal(s.inputs.tokens) }))).toEqual([
      { requests: 1, cost: expect.closeTo(0.054006, 6), tokens: 100_503 },
    ]);
  });

  it('counts a run with a metadata file as one request', async () => {
    const loaded = await loadFixture(namesFixture(FULL_META));

    const body = await getJson<SessionDetailResponse>(loaded.app, detailPath(onlyId(loaded)));

    expect(body.subagents.map((r) => r.requestCount)).toEqual([1]);
  });
});
