import { spawn } from 'node:child_process';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { createServer as createNetServer, type Server as NetServer, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { fixtureDirs } from './jsonl';
import { closeRigs, deadline, liveOf, startRig } from './liveFixtures';

// Spec cachewise-others Addendum 1, Behaviour 34 (a statusLine entry whose command is one line, `node -e`
// and a program, the same for sh, Git Bash, PowerShell and cmd), Behaviour 35 (the printed line: "cache warm,
// <n> min left" rounded down, "cache warm, under 1 min left", "cache cold", "cache: no data yet"; nothing
// posted with no prompt_cache), Behaviour 36 (posts {"session_id", "prompt_cache"} and nothing else to
// http://127.0.0.1:<port>/api/statusline, prints nothing more, exits 0), Failure 47 (cachewise stopped: line
// printed, exit 0 within 300 ms more than `node -e 0`; connect limit 250 ms, request limit 1 s) and the
// technical constraint (no `$`, backtick, double quote, `%` or backslash in the program). The command runs
// through sh with the status line input on stdin, as Claude Code runs it; a local listener on 127.0.0.1 is
// the declared stand-in for cachewise. The snippet reads the real clock, so expires_at (epoch seconds, ledger
// Ruling S8) is set from the real clock with a margin of seconds either side of each minute boundary.

const FULL_ID = '3f2b1c9e-8d4a-4e6f-9b1a-2c3d4e5f6a7b';

interface Received {
  method: string;
  path: string;
  body: string;
}

interface Listener {
  port: number;
  /** The next request not yet taken, in arrival order. */
  next: () => Promise<Received>;
}

const httpServers: HttpServer[] = [];
const hanging: { server: NetServer; sockets: Socket[] }[] = [];

afterEach(async () => {
  await Promise.all(
    httpServers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
  await Promise.all(
    hanging.splice(0).map(
      ({ server, sockets }) =>
        new Promise<void>((resolve) => {
          sockets.forEach((s) => s.destroy());
          server.close(() => resolve());
        }),
    ),
  );
  await closeRigs();
});

/** An HTTP listener on 127.0.0.1 that records every request and answers 200 {"ok":true}. */
function openListener(): Promise<Listener> {
  const arrived: Received[] = [];
  const waiting: ((got: Received) => void)[] = [];
  const server = createHttpServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const got: Received = { method: req.method ?? '', path: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') };
      const waiter = waiting.shift();
      if (waiter === undefined) arrived.push(got);
      else waiter(got);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  httpServers.push(server);
  const next = (): Promise<Received> =>
    new Promise((resolve) => {
      const got = arrived.shift();
      if (got === undefined) waiting.push(resolve);
      else resolve(got);
    });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      resolve({ port: address.port, next });
    });
  });
}

/** A server on 127.0.0.1 that accepts connections and never answers. */
function neverAnswers(): Promise<number> {
  const sockets: Socket[] = [];
  const server = createNetServer((socket) => {
    sockets.push(socket);
  });
  hanging.push({ server, sockets });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      resolve(address.port);
    });
  });
}

/** A port on 127.0.0.1 that was just free and has nothing listening on it. */
function stoppedPort(): Promise<number> {
  const server = createNetServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('no port'));
        return;
      }
      server.close(() => resolve(address.port));
    });
  });
}

interface Run {
  code: number | null;
  stdout: string;
  ms: number;
}

/** Runs a command as Claude Code runs a status line: through sh, the input on stdin, stdout captured. */
function runStatusLine(command: string, input: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, stdout: Buffer.concat(chunks).toString('utf8'), ms: performance.now() - started }));
    // The command may exit before it reads its input; a closed pipe then is not what is measured.
    child.stdin.once('error', () => undefined);
    child.stdin.end(input);
  });
}

/** The printed line: stdout without its one closing newline. */
const lineOf = (stdout: string): string => stdout.replace(/\r?\n$/, '');

interface Entry {
  statusLine?: { type?: unknown; command?: unknown };
}

function commandOf(snippet: string): string {
  const command = (JSON.parse(snippet) as Entry).statusLine?.command;
  if (typeof command !== 'string') throw new Error('the status line snippet has no command');
  return command;
}

/** The snippet command the app shows when its configured port is `port`. */
async function snippetFor(port: number): Promise<string> {
  const rig = await startRig(await fixtureDirs({}), port);
  return commandOf((await liveOf(rig.app)).statusLineSnippet);
}

/** The program after `node -e `, without the one pair of double quotes cmd needs around it, when there is one. */
function programOf(command: string): string {
  const after = command.slice('node -e '.length);
  return after.startsWith('"') && after.endsWith('"') ? after.slice(1, -1) : after;
}

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** Claude Code's status line input: the session, a working folder, a transcript path and, when given, prompt_cache. */
function statusInput(promptCache: unknown, sessionId: string = FULL_ID): string {
  const input: Record<string, unknown> = {
    session_id: sessionId,
    transcript_path: `/home/someone/.claude/projects/-work-my-app/${sessionId}.jsonl`,
    cwd: '/work/my app',
    workspace: { current_dir: '/work/my app', project_dir: '/work/my app' },
    model: { id: 'claude-model', display_name: 'Model' },
    version: '2.1.260',
  };
  if (promptCache !== undefined) input['prompt_cache'] = promptCache;
  return JSON.stringify(input);
}

/** A warm 5-minute prompt_cache with 4 min 50 s left from now. */
function warmCache(): Record<string, unknown> {
  return { ttl: '5m', warm: true, expires_at: nowSeconds() + 290, requests: 4, misses: 0 };
}

describe('status line snippet entry', () => {
  it('offers a command statusLine entry', async () => {
    const rig = await startRig(await fixtureDirs({}), 47213);

    const snippet = (await liveOf(rig.app)).statusLineSnippet;

    expect((JSON.parse(snippet) as Entry).statusLine?.type).toBe('command');
  });

  // Behaviour 34: "a `statusLine` entry ... whose command is one line, `node -e` and a program".
  it('is one node -e line', async () => {
    const command = await snippetFor(47213);

    expect({ startsWithNodeE: command.startsWith('node -e '), oneLine: !/[\r\n]/.test(command) }).toEqual({ startsWithNodeE: true, oneLine: true });
  });

  // Technical constraint: "The snippet's program uses no `$`, backtick, double quote, `%` or backslash".
  const banned: { name: string; char: string }[] = [
    { name: 'dollar sign', char: '$' },
    { name: 'backtick', char: '`' },
    { name: 'percent sign', char: '%' },
    { name: 'backslash', char: '\\' },
  ];

  it.each(banned)('holds no $name in its command', async ({ char }) => {
    const command = await snippetFor(47213);

    expect(command).not.toContain(char);
  });

  // The program may be wrapped in one pair of double quotes for cmd; inside it there is none.
  it('holds no double quote inside the program', async () => {
    const command = await snippetFor(47213);

    expect(programOf(command)).not.toContain('"');
  });

  // Failure 47: "Its connect has a limit of its own of 250 ms". Ledger Ruling S3: a refused connect on POSIX ends
  // at once, so the separate limit is seen in the command text.
  it('names a 250 ms limit in its command', async () => {
    const command = await snippetFor(47213);

    expect(command).toMatch(/(?<![\d.])250(?![\d.])/);
  });
});

describe('status line snippet run by sh', () => {
  // Behaviour 36 and the technical constraint: the working folder and transcript path never cross.
  it('posts only session_id and prompt_cache to /api/statusline when the input also holds a working folder and transcript path', async () => {
    const listener = await openListener();
    const command = await snippetFor(listener.port);
    const cache = warmCache();

    await runStatusLine(command, statusInput(cache));

    const got = await deadline(2_000, listener.next(), 'the snippet request');
    expect({ method: got.method, path: got.path, body: JSON.parse(got.body) as unknown }).toEqual({
      method: 'POST',
      path: '/api/statusline',
      body: { session_id: FULL_ID, prompt_cache: cache },
    });
  }, 10_000);

  // Behaviour 36: "prints nothing more, and exits 0 whatever happened".
  it('prints its line and exits 0 when a listener answers', async () => {
    const listener = await openListener();
    const command = await snippetFor(listener.port);

    const run = await runStatusLine(command, statusInput(warmCache()));

    expect({ code: run.code, line: lineOf(run.stdout) }).toEqual({ code: 0, line: 'cache warm, 4 min left' });
  }, 10_000);

  // Behaviour 35, each line from the input alone. Minutes are whole and rounded down: 4 min 50 s reads 4.
  const lines: { given: string; cache: () => unknown; line: string }[] = [
    { given: 'warm with 4 min 50 s left', cache: warmCache, line: 'cache warm, 4 min left' },
    { given: 'warm 1-hour with 50 min 10 s left', cache: () => ({ ttl: '1h', warm: true, expires_at: nowSeconds() + 3010 }), line: 'cache warm, 50 min left' },
    { given: 'warm with 1 min 30 s left', cache: () => ({ ttl: '5m', warm: true, expires_at: nowSeconds() + 90 }), line: 'cache warm, 1 min left' },
    { given: 'warm with 30 s left', cache: () => ({ ttl: '5m', warm: true, expires_at: nowSeconds() + 30 }), line: 'cache warm, under 1 min left' },
    { given: 'warm with expires_at passed', cache: () => ({ ttl: '5m', warm: true, expires_at: nowSeconds() - 60 }), line: 'cache cold' },
    { given: 'warm false with expires_at in the future', cache: () => ({ ttl: '5m', warm: false, expires_at: nowSeconds() + 290 }), line: 'cache cold' },
    { given: 'warm false with no expires_at', cache: () => ({ ttl: '5m', warm: false }), line: 'cache cold' },
    { given: 'no prompt_cache', cache: () => undefined, line: 'cache: no data yet' },
    { given: 'warm neither true nor false', cache: () => ({ ttl: '5m', warm: 'yes', expires_at: nowSeconds() + 290 }), line: 'cache: no data yet' },
    { given: 'warm true and expires_at a string', cache: () => ({ ttl: '5m', warm: true, expires_at: 'soon' }), line: 'cache: no data yet' },
    { given: 'warm true and no expires_at', cache: () => ({ ttl: '5m', warm: true }), line: 'cache: no data yet' },
  ];

  it.each(lines)('prints $line for $given', async ({ cache, line }) => {
    const listener = await openListener();
    const command = await snippetFor(listener.port);

    const run = await runStatusLine(command, statusInput(cache()));

    expect(lineOf(run.stdout)).toBe(line);
  }, 10_000);

  // Behaviour 35: "Nothing is posted in this case." Absence is shown by a sentinel run after it: the first
  // request the listener sees must be the sentinel's.
  it('posts nothing for an input with no prompt_cache', async () => {
    const listener = await openListener();
    const command = await snippetFor(listener.port);

    await runStatusLine(command, statusInput(undefined, 'sess-no-data'));
    await runStatusLine(command, statusInput(warmCache()));

    const first = await deadline(2_000, listener.next(), 'the first snippet request');
    expect((JSON.parse(first.body) as { session_id?: unknown }).session_id).toBe(FULL_ID);
  }, 10_000);

  // Behaviour 35: with warm neither true nor false "the post still goes".
  it('still posts a prompt_cache whose warm is neither true nor false', async () => {
    const listener = await openListener();
    const command = await snippetFor(listener.port);
    const cache = { ttl: '5m', warm: 'yes', expires_at: nowSeconds() + 290 };

    await runStatusLine(command, statusInput(cache));

    const got = await deadline(2_000, listener.next(), 'the snippet request');
    expect(JSON.parse(got.body) as unknown).toEqual({ session_id: FULL_ID, prompt_cache: cache });
  }, 10_000);
});

describe('status line snippet with cachewise not answering', () => {
  // Failure 47: "With cachewise stopped, the status line snippet prints its line, gives up the post, and exits 0
  // within 300 ms more than `node -e 0` takes on the same machine".
  it('prints its line and exits 0 within 300 ms of a bare node -e 0 with nothing listening', async () => {
    const command = await snippetFor(await stoppedPort());
    const bare = await runStatusLine('node -e 0', '');

    const run = await runStatusLine(command, statusInput(warmCache()));

    expect({ code: run.code, line: lineOf(run.stdout), within300ms: run.ms <= bare.ms + 300 }).toEqual({
      code: 0,
      line: 'cache warm, 4 min left',
      within300ms: true,
    });
  }, 10_000);

  // Failure 47: "the whole request a limit of 1 second". Ledger Ruling S6: an upper bound only, since the
  // snippet may ignore the answer and exit sooner.
  it('exits 0 within 1.3 s of a bare node -e 0 against a listener that never answers', async () => {
    const command = await snippetFor(await neverAnswers());
    const bare = await runStatusLine('node -e 0', '');

    const run = await runStatusLine(command, statusInput(warmCache()));

    expect({ code: run.code, line: lineOf(run.stdout), withinRequestLimit: run.ms <= bare.ms + 1_300 }).toEqual({
      code: 0,
      line: 'cache warm, 4 min left',
      withinRequestLimit: true,
    });
  }, 10_000);
});
