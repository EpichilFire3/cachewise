import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusUrl, sessionOrigin } from '../core/focus';
import { clickTarget } from '../server/clickTarget';
import { fixtureDirs, humanPrompt, jsonl, removeTempDirs, SEC, T0, tempDir, type Files } from './jsonl';
import { liveReq, liveSession, WAKE_1H } from './liveFixtures';
import { HELPER, installExtension, VSCODE_SERVER, VSCODE_WINDOWS, withOrigin } from './origins';

// Ticket #28, Behaviour 20 and the click target constraint: a click opens the session in VS Code when its
// transcript records that the VS Code extension started it and the session-focus helper is installed; when
// either is false or cannot be determined, it opens the session's detail page in cachewise. HOME points at
// a temporary folder, so the extensions of the machine running the tests are never read.

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDirs();
});

const FOLDER = '/home/u/work';

describe('focusUrl', () => {
  it('writes the helper address with an empty ipc', () => {
    expect(decodeURIComponent(focusUrl('sess-1', FOLDER))).toBe(
      'vscode://epichilfire3.claude-session-focus/focus?session=sess-1&ipc=&folder=/home/u/work',
    );
  });

  // The pattern admits no raw space, plus, ampersand or hash inside a value.
  it('percent-encodes the session id and folder', () => {
    const id = 'a b&c';
    const folder = '/home/u/R&D #1 + 100% café';

    const parts = /^vscode:\/\/epichilfire3\.claude-session-focus\/focus\?session=([^&#+ ]*)&ipc=&folder=([^&#+ ]*)$/.exec(focusUrl(id, folder));

    expect(parts?.slice(1).map(decodeURIComponent)).toEqual([id, folder]);
  });
});

describe('sessionOrigin', () => {
  const prompt = humanPrompt(T0 - SEC);
  const rows: { name: string; lines: string[]; folder: string | null; isVsCode: boolean }[] = [
    {
      name: 'a session the VS Code extension started',
      lines: [withOrigin(prompt, { cwd: FOLDER, entrypoint: 'claude-vscode' })],
      folder: FOLDER,
      isVsCode: true,
    },
    { name: 'a session the terminal started', lines: [withOrigin(prompt, { cwd: FOLDER, entrypoint: 'cli' })], folder: FOLDER, isVsCode: false },
    {
      name: 'a session the terminal started and VS Code continued as started by the terminal',
      lines: [withOrigin(prompt, { cwd: FOLDER, entrypoint: 'cli' }), withOrigin(prompt, { cwd: FOLDER, entrypoint: 'claude-vscode' })],
      folder: FOLDER,
      isVsCode: false,
    },
    { name: 'no entrypoint as not from VS Code', lines: [withOrigin(prompt, { cwd: FOLDER })], folder: FOLDER, isVsCode: false },
    { name: 'no folder as null', lines: [withOrigin(prompt, { entrypoint: 'claude-vscode' })], folder: null, isVsCode: true },
    {
      name: 'fields of the wrong type as absent',
      lines: [withOrigin(prompt, { cwd: 42, entrypoint: ['claude-vscode'] })],
      folder: null,
      isVsCode: false,
    },
    {
      name: 'the entries after a line that is not JSON',
      lines: ['{"cwd": "/cut', withOrigin(prompt, { cwd: FOLDER, entrypoint: 'claude-vscode' })],
      folder: FOLDER,
      isVsCode: true,
    },
    { name: 'an empty transcript as no folder, not from VS Code', lines: [], folder: null, isVsCode: false },
  ];

  it.each(rows)('reads $name', ({ lines, folder, isVsCode }) => {
    expect(sessionOrigin(jsonl(...lines))).toEqual({ folder, isVsCode });
  });
});

describe('clickTarget', () => {
  const PORT = 4321;

  /** A session's two lines, the first carrying the origin fields. */
  function linesWith(origin: Record<string, unknown>): string[] {
    return [withOrigin(humanPrompt(T0 - SEC), origin), liveReq('msg_1', T0, WAKE_1H, 'end_turn')];
  }

  /** The click target of a session over a log folder holding `files`, with these extensions installed. */
  async function targetOf(id: string, files: Files, extensions: string[], vscodeFolder: string = VSCODE_SERVER): Promise<string> {
    const userHome = await tempDir();
    await Promise.all(extensions.map((name) => installExtension(userHome, name, vscodeFolder)));
    vi.stubEnv('HOME', userHome);
    const { logDir } = await fixtureDirs(files);
    return clickTarget(liveSession(linesWith({}), id), logDir, PORT);
  }

  const fromVsCode = { 'proj-a/sess-1.jsonl': jsonl(...linesWith({ cwd: FOLDER, entrypoint: 'claude-vscode' })) };

  it('opens the session in VS Code when the extension started it and the helper is installed', async () => {
    const target = await targetOf('sess-1', fromVsCode, ['ms-python.python-2026.1.0', HELPER]);

    expect(decodeURIComponent(target)).toBe(
      'vscode://epichilfire3.claude-session-focus/focus?session=sess-1&ipc=&folder=/home/u/work',
    );
  });

  // Ticket #41, Behaviour 9: the helper in the Windows VS Code extensions folder focuses VS Code, as it does in the WSL server's.
  it('opens the session in VS Code when the helper is installed in the Windows VS Code extensions folder', async () => {
    const target = await targetOf('sess-1', fromVsCode, ['ms-python.python-2026.1.0', HELPER], VSCODE_WINDOWS);

    expect(decodeURIComponent(target)).toBe(
      'vscode://epichilfire3.claude-session-focus/focus?session=sess-1&ipc=&folder=/home/u/work',
    );
  });

  const otherwise: { name: string; files: Files; extensions: string[] }[] = [
    { name: 'no extensions folder exists', files: fromVsCode, extensions: [] },
    { name: 'only other extensions are installed', files: fromVsCode, extensions: ['other.claude-session-focus-0.1.0'] },
    {
      name: 'the terminal started the session',
      files: { 'proj-a/sess-1.jsonl': jsonl(...linesWith({ cwd: FOLDER, entrypoint: 'cli' })) },
      extensions: [HELPER],
    },
    {
      name: 'the transcript names no entrypoint',
      files: { 'proj-a/sess-1.jsonl': jsonl(...linesWith({ cwd: FOLDER })) },
      extensions: [HELPER],
    },
    {
      name: 'the transcript names no folder',
      files: { 'proj-a/sess-1.jsonl': jsonl(...linesWith({ entrypoint: 'claude-vscode' })) },
      extensions: [HELPER],
    },
    { name: 'the transcript cannot be read', files: {}, extensions: [HELPER] },
  ];

  it.each(otherwise)('opens the detail page when $name', async ({ files, extensions }) => {
    const target = await targetOf('sess-1', files, extensions);

    expect(target).toBe('http://127.0.0.1:4321/#/sessions/sess-1');
  });

  it('percent-encodes the session id in the detail page address', async () => {
    const target = await targetOf('a b', {}, []);

    expect(target).toBe('http://127.0.0.1:4321/#/sessions/a%20b');
  });
});
