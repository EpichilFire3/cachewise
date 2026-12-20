import { mkdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mark, MarkChange } from '../core/marks';
import type { ContinueResponse, SessionsResponse } from '../server/app';
import { startServer, type Running } from '../server/start';
import { assistant, fixtureDirs, getJson, HOUR, jsonl, loadDirs, loadFixture, readTree, removeTempDirs, tempDir, writeTree } from './jsonl';
import { send } from './liveFixtures';
import { AT, keptMarks, marksFiles, marksIn, putMarks, putRaw, TWO } from './marksHome';

// Ticket #76, PUT /api/marks on the real app: spec e5-continue-screen Behaviour 21, 27 and 28, Failure 40 to 42 and
// 45, and the Technical constraints on the marks file. Only the clock is faked, frozen at AT.

let running: Running | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AT);
});

afterEach(async () => {
  await running?.close();
  running = undefined;
  vi.useRealTimers();
  await removeTempDirs();
});

const NAME: MarkChange = { name: 'Dawn optics' };

describe('a change', () => {
  const rows: { name: string; change: MarkChange; mark: Mark }[] = [
    { name: 'a name', change: NAME, mark: { name: 'Dawn optics' } },
    { name: 'a pin', change: { pinned: true }, mark: { pinned: true } },
    { name: 'a drop', change: { dropped: true }, mark: { droppedAt: AT } },
  ];

  it.each(rows)('gives $name to both lists', async ({ change, mark }) => {
    const { app } = await loadFixture(TWO);

    const answer = await putMarks(app, ['sess-1'], change);

    const expected = { 'sess-1': mark, 'sess-2': null };
    expect({ answer, cards: await marksIn(app, '/api/continue'), rows: await marksIn(app, '/api/sessions') }).toEqual({
      answer: { status: 200, body: { marks: { 'sess-1': mark } } },
      cards: expected,
      rows: expected,
    });
  });

  it('changes every session the request names', async () => {
    const { app, homeDir } = await loadFixture(TWO);

    await putMarks(app, ['sess-1', 'sess-2'], { dropped: true });

    expect(await keptMarks(homeDir)).toEqual({ 'sess-1': { droppedAt: AT }, 'sess-2': { droppedAt: AT } });
  });

  it('keeps a name, a pin and a drop after a restart', async () => {
    const first = await loadFixture(TWO);
    await putMarks(first.app, ['sess-1'], NAME);
    await putMarks(first.app, ['sess-1'], { pinned: true });
    await putMarks(first.app, ['sess-2'], { dropped: true });

    const second = await loadDirs(first);

    expect(await marksIn(second.app, '/api/continue')).toEqual({ 'sess-1': { name: 'Dawn optics', pinned: true }, 'sess-2': { droppedAt: AT } });
  });

  const offs: { name: string; change: MarkChange; rest: Mark }[] = [
    { name: 'the name', change: { name: null }, rest: { pinned: true, droppedAt: AT } },
    { name: 'the pin', change: { pinned: false }, rest: { name: 'Dawn optics', droppedAt: AT } },
    { name: 'the drop', change: { dropped: false }, rest: { name: 'Dawn optics', pinned: true } },
  ];

  it.each(offs)('takes off $name and keeps the other marks', async ({ change, rest }) => {
    const { app, homeDir } = await loadFixture(TWO);
    await putMarks(app, ['sess-1'], NAME);
    await putMarks(app, ['sess-1'], { pinned: true });
    await putMarks(app, ['sess-1'], { dropped: true });

    await putMarks(app, ['sess-1'], change);

    expect(await keptMarks(homeDir)).toEqual({ 'sess-1': rest });
  });

  it('removes the entry when its last mark is taken off', async () => {
    const { app, homeDir } = await loadFixture(TWO);
    await putMarks(app, ['sess-1', 'sess-2'], { pinned: true });

    await putMarks(app, ['sess-1'], { pinned: false });

    expect(await keptMarks(homeDir)).toEqual({ 'sess-2': { pinned: true } });
  });

  it('keeps the drop of a session that made a new request', async () => {
    const loaded = await loadFixture(TWO);
    await putMarks(loaded.app, ['sess-1'], { dropped: true });
    await writeTree(loaded.logDir, { 'proj-a/sess-1.jsonl': `${TWO['proj-a/sess-1.jsonl'] ?? ''}${jsonl(assistant({ id: 'msg_3', at: AT + HOUR }))}` });
    const moved = new Date('2026-12-06T00:00:00.000Z');
    await utimes(join(loaded.logDir, 'proj-a/sess-1.jsonl'), moved, moved);
    const later = await loadDirs(loaded);

    const { sessions } = await getJson<ContinueResponse>(later.app, '/api/continue');

    const found = sessions.find((s) => s.id === 'sess-1');
    expect({ lastTs: found?.lastTs, marks: found?.marks }).toEqual({ lastTs: AT + HOUR, marks: { droppedAt: AT } });
  });

  it('changes no total when a session is dropped', async () => {
    const { app } = await loadFixture(TWO);
    const before = await getJson<SessionsResponse>(app, '/api/sessions');

    await putMarks(app, ['sess-1'], { dropped: true });

    const after = await getJson<SessionsResponse>(app, '/api/sessions');
    expect({ rows: after.sessions.map((s) => s.id).sort(), totals: after.totals }).toEqual({ rows: ['sess-1', 'sess-2'], totals: before.totals });
  });

  it('writes nothing to the log folder', async () => {
    const { app, logDir } = await loadFixture(TWO);

    const answer = await putMarks(app, ['sess-1'], NAME);

    expect({ status: answer.status, logs: await readTree(logDir) }).toEqual({ status: 200, logs: TWO });
  });
});

describe('a name', () => {
  const rows: { name: string; raw: string; kept: string }[] = [
    { name: 'a name with spaces around it', raw: '  Dawn optics  ', kept: 'Dawn optics' },
    { name: 'a name with a line break in it', raw: 'Dawn\noptics', kept: 'Dawn optics' },
    { name: 'a name with line breaks around it', raw: '\r\nDawn optics\n', kept: 'Dawn optics' },
    { name: 'a name with a tab, a bell and a null byte in it', raw: 'a\tb\u0007c\u0000d', kept: 'a b c d' },
    { name: 'a name with markup, quotes and an accent', raw: '<b>Dawn</b> "caf\u00e9" \\ %s', kept: '<b>Dawn</b> "caf\u00e9" \\ %s' },
    { name: 'a name that reads null', raw: 'null', kept: 'null' },
  ];

  it.each(rows)('keeps $name as $kept', async ({ raw, kept }) => {
    const { app, homeDir } = await loadFixture(TWO);

    await putMarks(app, ['sess-1'], { name: raw });

    expect(await keptMarks(homeDir)).toEqual({ 'sess-1': { name: kept } });
  });

  const blanks: { name: string; raw: string }[] = [
    { name: 'empty', raw: '' },
    { name: 'only spaces', raw: '   ' },
  ];

  it.each(blanks)('is removed by a name that is $name', async ({ raw }) => {
    const { app } = await loadFixture(TWO);
    await putMarks(app, ['sess-1'], NAME);

    const answer = await putMarks(app, ['sess-1'], { name: raw });

    expect({ status: answer.status, marks: await marksIn(app, '/api/continue') }).toEqual({ status: 200, marks: { 'sess-1': null, 'sess-2': null } });
  });

  it('accepts a name of 80 characters', async () => {
    const { app, homeDir } = await loadFixture(TWO);

    const answer = await putMarks(app, ['sess-1'], { name: 'x'.repeat(80) });

    expect({ status: answer.status, kept: await keptMarks(homeDir) }).toEqual({ status: 200, kept: { 'sess-1': { name: 'x'.repeat(80) } } });
  });
});

describe('a refused change', () => {
  const PIN = { pinned: true };
  const bodies: { name: string; body: string }[] = [
    { name: 'a body that is not JSON', body: '{"ids":' },
    { name: 'a body that is null', body: 'null' },
    { name: 'a body that is an array', body: '[]' },
    { name: 'a request with no ids', body: JSON.stringify({ change: PIN }) },
    { name: 'a request with an empty list of ids', body: JSON.stringify({ ids: [], change: PIN }) },
    { name: 'ids that are one string', body: JSON.stringify({ ids: 'sess-1', change: PIN }) },
    { name: 'an id that is a number', body: JSON.stringify({ ids: ['sess-1', 2], change: PIN }) },
    { name: 'a request with no change', body: JSON.stringify({ ids: ['sess-1'] }) },
    { name: 'a change that sets nothing', body: JSON.stringify({ ids: ['sess-1'], change: {} }) },
    { name: 'a change that sets two fields', body: JSON.stringify({ ids: ['sess-1'], change: { pinned: true, dropped: true } }) },
    { name: 'a change of an unknown field', body: JSON.stringify({ ids: ['sess-1'], change: { archived: true } }) },
    { name: 'a name that is a number', body: JSON.stringify({ ids: ['sess-1'], change: { name: 5 } }) },
    { name: 'a pin that is a string', body: JSON.stringify({ ids: ['sess-1'], change: { pinned: 'true' } }) },
    { name: 'a drop that is a number', body: JSON.stringify({ ids: ['sess-1'], change: { dropped: 1 } }) },
    { name: 'a pin that is null', body: JSON.stringify({ ids: ['sess-1'], change: { pinned: null } }) },
    { name: 'a name of 81 characters', body: JSON.stringify({ ids: ['sess-1'], change: { name: 'x'.repeat(81) } }) },
  ];

  it.each(bodies)('refuses $name with 400 and writes nothing', async ({ body }) => {
    const { app, homeDir } = await loadFixture(TWO);

    const answer = await putRaw(app, body);

    expect({ status: answer.status, files: await marksFiles(homeDir), marks: await marksIn(app, '/api/continue') }).toEqual({
      status: 400,
      files: {},
      marks: { 'sess-1': null, 'sess-2': null },
    });
  });

  it('answers 404 and writes nothing when no id is known', async () => {
    const { app, homeDir } = await loadFixture(TWO);

    const answer = await putMarks(app, ['gone-1', 'gone-2'], { dropped: true });

    expect({ status: answer.status, files: await marksFiles(homeDir) }).toEqual({ status: 404, files: {} });
  });

  it('skips an unknown id and changes the known ones', async () => {
    const { app, homeDir } = await loadFixture(TWO);

    const answer = await putMarks(app, ['sess-1', 'gone-1', 'sess-2'], { dropped: true });

    const marks = { 'sess-1': { droppedAt: AT }, 'sess-2': { droppedAt: AT } };
    expect({ answer, kept: await keptMarks(homeDir) }).toEqual({ answer: { status: 200, body: { marks } }, kept: marks });
  });

  // The other forms of a foreign host and origin are foreignRequests.test.ts's: one check for every route.
  const foreign: { name: string; from: (port: number) => { host: string; origin?: string } }[] = [
    { name: 'origin', from: (port) => ({ host: `127.0.0.1:${port}`, origin: 'http://evil.example' }) },
    { name: 'host', from: (port) => ({ host: `evil.example:${port}` }) },
  ];

  it.each(foreign)('refuses a foreign $name with 403 and writes nothing', async ({ from }) => {
    const dirs = await fixtureDirs(TWO);
    const uiDir = join(await tempDir(), 'ui');
    await mkdir(uiDir, { recursive: true });
    await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>cachewise</title>');
    running = await startServer({ port: 0, ...dirs }, uiDir);

    const answer = await send(running.port, { method: 'PUT', path: '/api/marks', ...from(running.port), body: JSON.stringify({ ids: ['sess-1'], change: PIN }) });

    expect({ status: answer.status, files: await marksFiles(dirs.homeDir) }).toEqual({ status: 403, files: {} });
  });
});

describe('two changes sent at once', () => {
  const rows: { name: string; second: string; kept: Record<string, Mark> }[] = [
    { name: 'two sessions', second: 'sess-2', kept: { 'sess-1': { name: 'Dawn optics' }, 'sess-2': { pinned: true } } },
    { name: 'one session', second: 'sess-1', kept: { 'sess-1': { name: 'Dawn optics', pinned: true } } },
  ];

  it.each(rows)('keeps both of two changes sent at once to $name', async ({ second, kept }) => {
    const { app, homeDir } = await loadFixture(TWO);

    const answers = await Promise.all([putMarks(app, ['sess-1'], NAME), putMarks(app, [second], { pinned: true })]);

    expect({ statuses: answers.map((a) => a.status), kept: await keptMarks(homeDir) }).toEqual({ statuses: [200, 200], kept });
  });
});
