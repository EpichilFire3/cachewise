import { chmod, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mark, MarkChange } from '../core/marks';
import type { ContinueResponse } from '../server/app';
import { buildApp } from '../server/start';
import { closeDemos, demoApp } from './demoRig';
import { assistant, fixtureDirs, getJson, jsonl, loadDirs, readTree, T0, writeTree, type Dirs, type Files } from './jsonl';
import { closeRigs, startRig } from './liveFixtures';
import { AT, keptMarks, marksFiles, marksIn, putMarks, TWO } from './marksHome';

// Ticket #76, the marks file: spec e5-continue-screen Behaviour 28 and 29 (the demo), Failure 43 (a damaged file)
// and 44 (a session whose log is gone), and the Technical constraints on the file. The clock is frozen at AT.

const notes: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(AT);
  notes.length = 0;
  const note = (...args: unknown[]): void => {
    notes.push(args.map(String).join(' '));
  };
  vi.spyOn(console, 'error').mockImplementation(note);
  vi.spyOn(console, 'warn').mockImplementation(note);
  vi.spyOn(console, 'log').mockImplementation(note);
  vi.spyOn(console, 'info').mockImplementation(note);
});

afterEach(async () => {
  await closeDemos();
  vi.restoreAllMocks();
  vi.useRealTimers();
  await closeRigs();
});

/** The two sessions' logs, and a home folder holding these files. */
async function homeWith(files: Files): Promise<Dirs> {
  const dirs = await fixtureDirs(TWO);
  await writeTree(dirs.homeDir, files);
  return dirs;
}

/** Pins sess-2 on a server started on the folders: what marks.json then holds, and the other marks files as text. */
async function pinOn(dirs: Dirs): Promise<{ status: number; files: Files; kept: unknown }> {
  const { app } = await loadDirs(dirs);
  const { status } = await putMarks(app, ['sess-2'], { pinned: true });
  const files = Object.entries(await marksFiles(dirs.homeDir)).filter(([name]) => name !== 'marks.json');
  return { status, files: Object.fromEntries(files), kept: await keptMarks(dirs.homeDir) };
}

const CUT_OFF = '{"sess-1":{"name":"Dawn op';
const NONE = { 'sess-1': null, 'sess-2': null };

describe('a marks file damaged as a whole', () => {
  const rows: { name: string; content: string }[] = [
    { name: 'is cut off', content: CUT_OFF },
    { name: 'is empty', content: '' },
    { name: 'holds null', content: 'null' },
    { name: 'holds an array', content: '[{"name":"Dawn optics"}]' },
    { name: 'holds a string', content: '"Dawn optics"' },
  ];

  it.each(rows)('keeps a file that $name beside the new one', async ({ content }) => {
    const dirs = await homeWith({ 'marks.json': content });

    const after = await pinOn(dirs);

    expect(after).toEqual({ status: 200, files: { 'marks.json.bad': content }, kept: { 'sess-2': { pinned: true } } });
  });

  it('starts the server with no marks', async () => {
    const { app } = await loadDirs(await homeWith({ 'marks.json': CUT_OFF }));

    expect(await marksIn(app, '/api/continue')).toEqual(NONE);
  });

  it('writes nothing before the first change', async () => {
    const dirs = await homeWith({ 'marks.json': CUT_OFF });
    const { app } = await loadDirs(dirs);

    await marksIn(app, '/api/continue');

    expect(await marksFiles(dirs.homeDir)).toEqual({ 'marks.json': CUT_OFF });
  });

  it('sets the damaged file aside once', async () => {
    const dirs = await homeWith({ 'marks.json': CUT_OFF });
    const { app } = await loadDirs(dirs);
    await putMarks(app, ['sess-1'], { pinned: true });

    await putMarks(app, ['sess-2'], { pinned: true });

    const files = await marksFiles(dirs.homeDir);
    expect({ names: Object.keys(files).sort(), bad: files['marks.json.bad'] }).toEqual({ names: ['marks.json', 'marks.json.bad'], bad: CUT_OFF });
  });

  const taken: { name: string; taken: string; earlier: Files }[] = [
    { name: 'marks.json.bad.2', taken: 'marks.json.bad is taken', earlier: { 'marks.json.bad': 'kept first' } },
    { name: 'marks.json.bad.3', taken: 'marks.json.bad and marks.json.bad.2 are taken', earlier: { 'marks.json.bad': 'kept first', 'marks.json.bad.2': 'kept second' } },
  ];

  it.each(taken)('keeps the file as $name when $taken', async ({ name, earlier }) => {
    const dirs = await homeWith({ ...earlier, 'marks.json': CUT_OFF });

    const after = await pinOn(dirs);

    expect(after).toEqual({ status: 200, files: { ...earlier, [name]: CUT_OFF }, kept: { 'sess-2': { pinned: true } } });
  });
});

describe('a marks file with one damaged entry', () => {
  const rows: { name: string; entry: unknown }[] = [
    { name: 'has a name that is a number', entry: { name: 5 } },
    { name: 'has a pin that is a string', entry: { name: 'Prism', pinned: 'yes' } },
    { name: 'has a drop that is a string', entry: { droppedAt: 'yesterday' } },
    { name: 'is null', entry: null },
    { name: 'is a string', entry: 'Prism' },
    { name: 'is an array', entry: ['Prism'] },
  ];
  const SOUND: Mark = { name: 'Dawn optics', pinned: true };

  it.each(rows)('keeps the sound entries and the old file when an entry $name', async ({ entry }) => {
    const content = JSON.stringify({ 'sess-1': SOUND, 'sess-2': entry });
    const dirs = await homeWith({ 'marks.json': content });

    const after = await pinOn(dirs);

    expect(after).toEqual({ status: 200, files: { 'marks.json.bad': content }, kept: { 'sess-1': SOUND, 'sess-2': { pinned: true } } });
  });

  it('starts the server without that entry and with the rest', async () => {
    const { app } = await loadDirs(await homeWith({ 'marks.json': JSON.stringify({ 'sess-1': SOUND, 'sess-2': { name: 5 } }) }));

    expect(await marksIn(app, '/api/continue')).toEqual({ 'sess-1': SOUND, 'sess-2': null });
  });
});

describe('the console', () => {
  // The spec gives no wording, so the line is found by the word "marks".
  const rows: { name: string; content: string }[] = [
    { name: 'the file could not be read', content: CUT_OFF },
    { name: 'an entry has the wrong shape', content: '{"sess-1":{"name":5}}' },
  ];

  it.each(rows)('says in its console that $name', async ({ content }) => {
    const { app } = await loadDirs(await homeWith({ 'marks.json': content }));

    await marksIn(app, '/api/continue');

    expect(notes).toContainEqual(expect.stringMatching(/\bmarks\b/i));
  });

  it('says nothing of a sound marks file', async () => {
    const { app } = await loadDirs(await homeWith({ 'marks.json': '{"sess-1":{"name":"Dawn optics"}}' }));

    const marks = await marksIn(app, '/api/continue');

    expect({ marks, said: notes.filter((line) => /\bmarks\b/i.test(line)) }).toEqual({ marks: { 'sess-1': { name: 'Dawn optics' }, 'sess-2': null }, said: [] });
  });
});

describe('a sound marks file', () => {
  it('is set aside under no other name', async () => {
    const dirs = await homeWith({ 'marks.json': '{"sess-1":{"name":"Dawn optics"}}' });

    const after = await pinOn(dirs);

    expect(after).toEqual({ status: 200, files: {}, kept: { 'sess-1': { name: 'Dawn optics' }, 'sess-2': { pinned: true } } });
  });

  it('keeps the marks of a session whose log is gone', async () => {
    const dirs = await homeWith({ 'marks.json': '{"gone":{"name":"Dawn optics"}}' });

    const { kept } = await pinOn(dirs);

    expect(kept).toEqual({ gone: { name: 'Dawn optics' }, 'sess-2': { pinned: true } });
  });

  it('brings the marks back with the log', async () => {
    const dirs = await homeWith({ 'marks.json': '{"gone":{"name":"Dawn optics"}}' });
    await pinOn(dirs);
    await writeTree(dirs.logDir, { 'proj-a/gone.jsonl': jsonl(assistant({ id: 'msg_g', at: T0 })) });

    const { app } = await loadDirs(dirs);

    expect(await marksIn(app, '/api/continue')).toEqual({ gone: { name: 'Dawn optics' }, 'sess-1': null, 'sess-2': { pinned: true } });
  });
});

describe('who can read the marks file', () => {
  const modeOf = async (path: string): Promise<number> => (await stat(path)).mode & 0o777;

  it('writes the marks file 0600 in a 0700 folder and leaves no temporary file', async () => {
    const { app, homeDir } = await startRig(await fixtureDirs(TWO));

    await putMarks(app, ['sess-1'], { pinned: true });

    expect({ folder: await modeOf(homeDir), file: await modeOf(join(homeDir, 'marks.json')), names: Object.keys(await marksFiles(homeDir)) }).toEqual({
      folder: 0o700,
      file: 0o600,
      names: ['marks.json'],
    });
  });

  it('narrows an earlier marks file to 0600 when the server starts', async () => {
    const dirs = await fixtureDirs(TWO);
    const path = join(dirs.homeDir, 'marks.json');
    await writeFile(path, '{"sess-1":{"pinned":true}}');
    await chmod(path, 0o644);

    await startRig(dirs);

    expect(await modeOf(path)).toBe(0o600);
  });
});

describe('the demo', () => {
  async function firstId(app: Parameters<typeof getJson>[0]): Promise<string> {
    const { sessions } = await getJson<ContinueResponse>(app, '/api/continue');
    const [first] = sessions;
    if (first === undefined) throw new Error('the demo has no session on Continue');
    return first.id;
  }

  const rows: { name: string; change: MarkChange; mark: Mark }[] = [
    { name: 'a name', change: { name: 'Dawn optics' }, mark: { name: 'Dawn optics' } },
    { name: 'a pin', change: { pinned: true }, mark: { pinned: true } },
    { name: 'a drop', change: { dropped: true }, mark: { droppedAt: AT } },
  ];

  it.each(rows)('shows $name in the demo and writes no marks file', async ({ change, mark }) => {
    const { app, demo } = await demoApp(AT);
    const id = await firstId(app);

    const { status } = await putMarks(app, [id], change);

    const shown = (await marksIn(app, '/api/continue'))[id];
    const files = [...Object.keys(await readTree(demo.homeDir)), ...Object.keys(await readTree(demo.logDir))];
    expect({ status, shown, files: files.filter((name) => name.includes('marks')) }).toEqual({ status: 200, shown: mark, files: [] });
  });

  it('forgets the marks when the demo stops', async () => {
    const { app, demo } = await demoApp(AT);
    const id = await firstId(app);
    await putMarks(app, [id], { pinned: true });
    const before = (await marksIn(app, '/api/continue'))[id];

    // A second start on the same folders finds only what the first one wrote.
    const again = await buildApp({ port: 0, logDir: demo.logDir, homeDir: demo.homeDir, demo: true });

    const after = (await marksIn(again.app, '/api/continue'))[id];
    await again.live.close();
    expect({ before, after }).toEqual({ before: { pinned: true }, after: null });
  });
});
