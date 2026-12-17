import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UsageLine } from '../core/planUsage';
import { startServer, type Running } from '../server/start';
import { assistant, fixtureDirs, oneSession, readTree, T0, tempDir } from './jsonl';
import { closeRigs, LIVE_NOW, openEvents, startRig, type LiveRig } from './liveFixtures';
import { CONTRIBUTION_NAMES, noClaudeOnPath, putStandIn, USAGE_ARGS, type StandIn, type StandInKind } from './planUsageStandIn';

// Ticket #46 on the running app: spec Behaviour 40 to 42, Failure 48 and 49, and the Data flow of plan
// usage. A press is POST /api/live/plan-usage on the app buildApp returns; every failure the spec words is
// a 200 answer with ok false and the spec's words in message (bundle, Seams). `claude` is the stand-in of
// planUsageStandIn.ts, first on PATH. The clock is frozen at LIVE_NOW and runs on from there (Date only),
// as the other server test files do.

let running: Running | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
  vi.setSystemTime(LIVE_NOW);
});

afterEach(async () => {
  vi.useRealTimers();
  await running?.close();
  running = undefined;
  vi.unstubAllEnvs();
  await closeRigs();
});

const PRESS = '/api/live/plan-usage';

interface Answer {
  status: number;
  body: { ok: boolean; at: number; lines?: UsageLine[]; message?: string };
  text: string;
}

async function press(app: Hono, path: string = PRESS, init: RequestInit = {}): Promise<Answer> {
  const response = await app.request(path, { method: 'POST', ...init });
  const text = await response.text();
  return { status: response.status, body: JSON.parse(text) as Answer['body'], text };
}

/** The real app over a log folder holding one session, started after `claude` is set up. */
async function appWith(standIn: () => Promise<StandIn>): Promise<{ rig: LiveRig; claude: StandIn }> {
  const claude = await standIn();
  const rig = await startRig(await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 }))));
  return { rig, claude };
}

const withKind = (kind: StandInKind) => () => putStandIn(kind);

const byLabel = (lines: UsageLine[] | undefined): UsageLine[] =>
  [...(lines ?? [])].sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));

/** Text only a plan usage answer carries: its labels, reset texts and the program's own words. */
const PLAN_USAGE_MARKERS = ['Asia/Kolkata', 'all models', 'Fable', 'Current session', '11%'];

describe('a press', () => {
  it("answers the session line and both week lines of the stand-in's output", async () => {
    const { rig } = await appWith(withKind('answers'));

    const answer = await press(rig.app);

    expect({ status: answer.status, ok: answer.body.ok, lines: byLabel(answer.body.lines) }).toEqual({
      status: 200,
      ok: true,
      lines: byLabel([
        { label: 'session', percent: 11, reset: 'Dec 16, 7:30pm (Asia/Kolkata)' },
        { label: 'all models', percent: 36, reset: 'Dec 18, 7:30pm (Asia/Kolkata)' },
        { label: 'Fable', percent: 0, reset: 'Dec 18, 7:30pm (Asia/Kolkata)' },
      ]),
    });
  });

  it('answers no contributions line, skill or subagent name', async () => {
    const { rig } = await appWith(withKind('answers'));

    const answer = await press(rig.app);

    expect({ ok: answer.body.ok, leaked: CONTRIBUTION_NAMES.filter((name) => answer.text.includes(name)) }).toEqual({ ok: true, leaked: [] });
  });

  // Ruling 11: the answer's time lies between the press and the 20-second limit, in milliseconds.
  it('stamps the answer with its time in milliseconds', async () => {
    const { rig } = await appWith(withKind('answers'));

    const answer = await press(rig.app);

    expect({ afterPress: answer.body.at >= LIVE_NOW, withinLimit: answer.body.at <= LIVE_NOW + 20_000 }).toEqual({ afterPress: true, withinLimit: true });
  });
});

describe('the command', () => {
  it('runs claude with -p --no-session-persistence /usage', async () => {
    const { rig, claude } = await appWith(withKind('answers'));

    await press(rig.app);

    expect((await claude.runs()).map((start) => start.args)).toEqual([USAGE_ARGS]);
  });

  it('runs the same fixed arguments whatever the request carries', async () => {
    const { rig, claude } = await appWith(withKind('answers'));

    await press(rig.app, `${PRESS}?arg=--permission-mode%3DbypassPermissions&model=opus`, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ args: ['--model', 'opus'], command: '/cost', prompt: '; touch pwned' }),
    });

    expect((await claude.runs()).map((start) => start.args)).toEqual([USAGE_ARGS]);
  });

  it('runs claude in the system temporary folder', async () => {
    const { rig, claude } = await appWith(withKind('answers'));

    await press(rig.app);

    expect((await claude.runs()).map((start) => start.cwd)).toEqual([await realpath(tmpdir())]);
  });

  // Ruling 10: run directly, the stand-in's parent is the process the app runs in.
  it('runs claude directly, not through a shell', async () => {
    const { rig, claude } = await appWith(withKind('answers'));

    await press(rig.app);

    expect((await claude.runs()).map((start) => start.ppid)).toEqual([process.pid]);
  });
});

describe('one run at a time', () => {
  it('starts one claude process for two presses at once', async () => {
    const { rig, claude } = await appWith(withKind('answers'));

    await Promise.all([press(rig.app), press(rig.app)]);

    expect(await claude.runs()).toHaveLength(1);
  });

  it('gives both presses at once the same answer', async () => {
    const { rig } = await appWith(withKind('answers'));

    const [first, second] = await Promise.all([press(rig.app), press(rig.app)]);

    expect({ ok: first.body.ok, same: second.body }).toEqual({ ok: true, same: first.body });
  });

  it('starts a new claude process for a press after the last run ended', async () => {
    const { rig, claude } = await appWith(withKind('answers'));
    await press(rig.app);

    await press(rig.app);

    expect(await claude.runs()).toHaveLength(2);
  });
});

describe('failures', () => {
  // Ruling 1: the backticks around claude are optional.
  it('answers that claude is not on the PATH when no claude is on it', async () => {
    await noClaudeOnPath();
    const rig = await startRig(await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 }))));

    const answer = await press(rig.app);

    expect({ status: answer.status, ok: answer.body.ok, lines: answer.body.lines, message: answer.body.message }).toEqual({
      status: 200,
      ok: false,
      lines: undefined,
      message: expect.stringMatching(/^Claude Code's `?claude`? command is not on the PATH cachewise runs with$/),
    });
  });

  // Failure 48; Ruling 15 (the stand-in's version is 2.1.348); Ruling 2 (the two readings of "an unknown version").
  const unread: { kind: StandInKind; message: RegExp }[] = [
    { kind: 'exits 2', message: /^could not read plan usage on Claude Code 2\.1\.348$/ },
    { kind: 'no session line', message: /^could not read plan usage on Claude Code 2\.1\.348$/ },
    { kind: 'exits 2, no version', message: /^could not read plan usage on (Claude Code )?an unknown version$/ },
  ];

  it.each(unread)('answers a stand-in that $kind with could not read plan usage', async ({ kind, message }) => {
    const { rig } = await appWith(withKind(kind));

    const answer = await press(rig.app);

    expect({ status: answer.status, ok: answer.body.ok, lines: answer.body.lines, message: answer.body.message }).toEqual({
      status: 200,
      ok: false,
      lines: undefined,
      message: expect.stringMatching(message),
    });
  });
});

describe('no press', () => {
  // Ruling 3: a run on a timer is not observed.
  it('starts no claude process when the server starts and a tab opens Live', async () => {
    const { rig, claude } = await appWith(withKind('answers'));
    await rig.app.request('/api/live');

    const events = await openEvents(rig.app);
    await events.next(() => true);

    expect(await claude.starts()).toEqual([]);
  });

  it('keeps the plan usage answer out of the live view', async () => {
    const { rig } = await appWith(withKind('answers'));
    const answer = await press(rig.app);

    const live = await (await rig.app.request('/api/live')).text();

    expect({ ok: answer.body.ok, leaked: PLAN_USAGE_MARKERS.filter((marker) => live.includes(marker)) }).toEqual({ ok: true, leaked: [] });
  });

  it('keeps the plan usage answer out of the live event stream', async () => {
    const { rig } = await appWith(withKind('answers'));
    const answer = await press(rig.app);

    const first = await (await openEvents(rig.app)).next(() => true);

    expect({ ok: answer.body.ok, leaked: PLAN_USAGE_MARKERS.filter((marker) => first.data.includes(marker)) }).toEqual({ ok: true, leaked: [] });
  });

  it('writes no plan usage to the home folder', async () => {
    const { rig } = await appWith(withKind('answers'));
    const answer = await press(rig.app);

    const files = await readTree(rig.homeDir);

    const holding = Object.keys(files).filter((name) => PLAN_USAGE_MARKERS.some((marker) => files[name]?.includes(marker) === true));
    expect({ ok: answer.body.ok, holding }).toEqual({ ok: true, holding: [] });
  });
});

interface Sent {
  status: number;
  body: string;
}

/** One POST of the press to the real server over node:http, with the Host and Origin named. */
function sendPress(port: number, origin: string): Promise<Sent> {
  const headers = { Host: `127.0.0.1:${port}`, Origin: origin, Connection: 'close' };
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: PRESS, headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

/** The real server on an ephemeral port, as foreignRequests.test.ts starts it, with the stand-in first on PATH. */
async function server(): Promise<{ port: number; claude: StandIn }> {
  const claude = await putStandIn('answers');
  const dirs = await fixtureDirs(oneSession(assistant({ id: 'msg_1', at: T0 })));
  const uiDir = join(await tempDir(), 'ui');
  await mkdir(uiDir, { recursive: true });
  await writeFile(join(uiDir, 'index.html'), '<!doctype html><title>cachewise</title>');
  running = await startServer({ port: 0, ...dirs }, uiDir);
  return { port: running.port, claude };
}

describe('foreign origin', () => {
  // Data flow, Plan usage, step 1: a state-changing request, so the Origin refusal applies.
  it('refuses a plan usage press with Origin http://evil.example and starts no claude', async () => {
    const { port, claude } = await server();

    const sent = await sendPress(port, 'http://evil.example');

    expect({ status: sent.status, starts: await claude.starts() }).toEqual({ status: 403, starts: [] });
  });

  it("answers a plan usage press from the server's own origin", async () => {
    const { port } = await server();

    const sent = await sendPress(port, `http://127.0.0.1:${port}`);

    expect({ status: sent.status, ok: (JSON.parse(sent.body) as { ok: boolean }).ok }).toEqual({ status: 200, ok: true });
  });
});
