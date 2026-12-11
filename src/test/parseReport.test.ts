import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SettingsResponse } from '../server/app';
import {
  assistant,
  getJson,
  humanPrompt,
  jsonl,
  loadDirs,
  loadFixture,
  oneSession,
  removeTempDirs,
  SEC,
  T0,
  taskNotification,
  tempDir,
  toolResult,
  user,
  writeTree,
} from './jsonl';

afterEach(removeTempDirs);

describe('GET /api/settings parse report', () => {
  it('counts an unparseable line as skipped and not a half-written last line', async () => {
    const halfWritten = assistant({ id: 'msg_2', at: T0 + 2 * SEC }).slice(0, 40);
    const loaded = await loadFixture({
      'proj-a/sess-1.jsonl': jsonl(humanPrompt(T0), 'this is not json', assistant({ id: 'msg_1', at: T0 + 1 * SEC })) + halfWritten,
    });

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.skipped).toBe(1);
  });

  it('counts the lines read', async () => {
    const loaded = await loadFixture(
      oneSession(humanPrompt(T0), assistant({ id: 'msg_1', at: T0 + 1 * SEC }), toolResult(T0 + 2 * SEC, 'toolu_1')),
    );

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.linesRead).toBe(3);
  });

  it('counts wakeups per wake cause including other', async () => {
    const loaded = await loadFixture(
      oneSession(
        humanPrompt(T0),
        assistant({ id: 'msg_1', at: T0 + 1 * SEC, stop: 'end_turn' }),
        taskNotification(T0 + 10 * SEC, 'toolu_x'),
        assistant({ id: 'msg_2', at: T0 + 11 * SEC, stop: 'end_turn' }),
        user({ at: T0 + 15 * SEC, content: 'continue', origin: 'auto-continuation' }),
        assistant({ id: 'msg_3', at: T0 + 20 * SEC, stop: 'end_turn' }),
        humanPrompt(T0 + 120 * SEC),
      ),
    );

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.wakeCauses).toEqual({
      'task notification': 1,
      'subagent hand-back': 0,
      'scheduled wakeup': 0,
      other: 1,
    });
  });

  it('counts user entries with cause other', async () => {
    const loaded = await loadFixture(
      oneSession(
        humanPrompt(T0),
        user({ at: T0 + 10 * SEC, content: 'continue', origin: 'auto-continuation' }),
        assistant({ id: 'msg_1', at: T0 + 11 * SEC }),
      ),
    );

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.otherUser).toBe(1);
  });

  it('counts a task notification with no starting tool call', async () => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 }), taskNotification(T0 + 60 * SEC, 'toolu_missing')));

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.orphanNotifications).toBe(1);
  });

  it('counts requests with cache writes but no TTL split', async () => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0, usage: { unsplit: 100 } })));

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.unsplitWrites).toBe(1);
  });

  it('counts a negative request gap from out-of-order timestamps', async () => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 + 10 * SEC }), assistant({ id: 'msg_2', at: T0 + 5 * SEC })));

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect(body.report.negativeGaps).toBe(1);
  });

  // Spec Failure 35.
  const noLogRows: { name: string; prepare: (logDir: string) => Promise<void> }[] = [
    { name: 'missing', prepare: async () => {} },
    { name: 'empty', prepare: async (logDir) => { await mkdir(logDir, { recursive: true }); } },
    { name: 'holding no transcript', prepare: async (logDir) => { await writeTree(logDir, { 'proj-a/notes.txt': 'notes' }); } },
  ];

  it.each(noLogRows)('says no logs were found and names the folder checked when the log folder is $name', async ({ prepare }) => {
    const root = await tempDir();
    const logDir = join(root, 'logs');
    const homeDir = join(root, 'home');
    await mkdir(homeDir, { recursive: true });
    await prepare(logDir);
    const loaded = await loadDirs({ logDir, homeDir });

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    expect({ found: body.found, logDir: body.logDir }).toEqual({ found: false, logDir });
  });
});

describe('GET /api/settings price file', () => {
  it('shows the shipped price file with seeded multipliers, checked dates and unverified flags', async () => {
    const loaded = await loadFixture(oneSession(assistant({ id: 'msg_1', at: T0 })));

    const body = await getJson<SettingsResponse>(loaded.app, '/api/settings');

    // Spec Behaviour 9: write multipliers seeded 1.25 and 2.0; every shipped entry unverified; each has a checked date.
    // Ticket #15: the cache-read multiplier differs by model, 0.025 on claude-fable-5-2, 0.05 on claude-opus-5-5
    // and claude-sonnet-5-5, 0.1 on claude-haiku-5-5, while the write multipliers and the unverified flag are the
    // same on every entry, so the entries fall into one shape per cache-read multiplier.
    const kinds = [
      ...new Set(Object.values(body.prices).map((p) => JSON.stringify([p.write5mMult, p.write1hMult, p.readMult, p.verified, typeof p.checked]))),
    ].sort();
    expect(kinds).toEqual(['[1.25,2,0.025,false,"string"]', '[1.25,2,0.05,false,"string"]', '[1.25,2,0.1,false,"string"]']);
  });
});
