// `cachewise --demo`: a made-up log folder copied into the temp folder with every timestamp moved to the present, kept
// alive by a ticker (spec Behaviour 24 to 27, Failure 30 and 31). Nothing here reads the person's own folders.
import { appendFile, mkdir, mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { assistant, humanPrompt, jsonl, SEC } from '../test/jsonl';
import { withOrigin } from '../test/origins';
import sample from './demoLogs.json';

const MINUTE = 60 * SEC;
/** How long before startup the newest entry of the sample falls. */
const NEWEST_LAG_MS = 3 * MINUTE;
/** Under the 5-minute cache window, so one of the two ticking sessions is always warm. */
const TICK_MS = 4 * MINUTE;

interface TickerSession {
  /** The session's file under the log folder. */
  file: string;
  cwd: string;
  model: string;
  /** Tokens of the cached prefix a tick reads; the sample's builder ends the session near it. */
  context: number;
}

/** The two sessions the ticker alternates between, first one first. buildDemoLogs.ts writes their history. */
export const TICKER_SESSIONS: readonly [TickerSession, TickerSession] = [
  { file: '-home-demo-work-orchard-api/3f1c9a7e-5b2d-4c8e-9a11-0d7e6b4a2c01.jsonl', cwd: '/home/demo/work/orchard-api', model: 'claude-sonnet-5-5', context: 177_000 },
  { file: '-home-demo-work-app/7a42d0c6-18e3-4f5b-b2c9-6e91a0d35f02.jsonl', cwd: '/home/demo/work/app', model: 'claude-sonnet-5-5', context: 157_000 },
];

const PROMPTS = ['Next, cover the empty case with a test.', 'Looks right, now tidy the naming.', 'Can you run it once more and show the output?', 'Good, add a short note to the changelog.'];

/** A folder that could not be created or filled; the message names it, the cause says why. */
export class DemoFolderError extends Error {
  constructor(folder: string, cause: unknown) {
    super(`cannot create or fill the demo folder ${folder}`, { cause });
  }
}

export interface Demo {
  logDir: string;
  homeDir: string;
  /** Resolves once every ticker write already started has finished, so the log folder can then be removed. */
  stopTicker: () => Promise<void>;
}

async function makeFolder(name: string): Promise<string> {
  const prefix = join(tmpdir(), name);
  try {
    return await mkdtemp(prefix);
  } catch (cause) {
    throw new DemoFolderError(prefix, cause);
  }
}

/** The text with the `timestamp` of every entry that has one moved by `offset`; other lines are kept as they are. */
function shiftLines(text: string, offset: number): { text: string; newest: number } {
  let newest = 0;
  const lines = text.split('\n').map((line) => {
    let entry: { timestamp?: unknown } | null;
    try {
      entry = JSON.parse(line) as { timestamp?: unknown } | null;
    } catch {
      return line;
    }
    const at = typeof entry?.timestamp === 'string' ? Date.parse(entry.timestamp) : NaN;
    if (Number.isNaN(at)) return line;
    newest = Math.max(newest, at + offset);
    return JSON.stringify({ ...entry, timestamp: new Date(at + offset).toISOString() });
  });
  return { text: lines.join('\n'), newest };
}

/** Writes one request to the next ticking session, a prompt then its reply, built by the builders the sample is built with. */
function startTicker(logDir: string): Promise<() => Promise<void>> {
  let count = 0;
  let timer: NodeJS.Timeout | undefined;
  let isStopped = false;
  const writing = new Set<Promise<void>>();
  const stop = (): void => {
    isStopped = true;
    clearInterval(timer);
  };
  async function tick(): Promise<void> {
    const session = TICKER_SESSIONS[count % TICKER_SESSIONS.length] as TickerSession;
    const fresh = 500 + (count % 5) * 120;
    const at = Date.now();
    const lines = [
      humanPrompt(at - 8 * SEC, PROMPTS[count % PROMPTS.length]),
      assistant({ id: `msg_demo_tick_${count}`, at, model: session.model, stop: 'end_turn', usage: { input: 12, read: session.context + count * fresh, write5m: fresh, output: 300 } }),
    ].map((line) => withOrigin(line, { cwd: session.cwd }));
    try {
      await appendFile(join(logDir, session.file), jsonl(...lines));
      count++;
    } catch (error) {
      // Once: the ticker is stopped here, so no later tick can log it again. The demo keeps serving what it has.
      stop();
      console.error('cachewise demo: a ticker write failed, the ticker is stopped:', error);
    }
  }
  return tick().then(() => {
    if (!isStopped) {
      timer = setInterval(() => {
        const write = tick();
        writing.add(write);
        void write.finally(() => writing.delete(write));
      }, TICK_MS);
      timer.unref();
    }
    return async () => {
      stop();
      await Promise.all(writing);
    };
  });
}

/**
 * Makes the demo's two temp folders, copies the sample into the log folder with every timestamp moved by one offset so that the
 * newest entry falls 3 minutes before `startedAt`, and writes the first ticker request.
 */
export async function prepareDemo(startedAt = Date.now()): Promise<Demo> {
  const homeDir = await makeFolder('cachewise-demo-home-');
  const logDir = await makeFolder('cachewise-demo-logs-');
  const files = Object.entries(sample as Record<string, string>);
  const offset = startedAt - NEWEST_LAG_MS - Math.max(...files.map(([file, text]) => (file.endsWith('.jsonl') ? shiftLines(text, 0).newest : 0)));
  try {
    for (const [file, text] of files) {
      const path = join(logDir, file);
      await mkdir(dirname(path), { recursive: true });
      const shifted = file.endsWith('.jsonl') ? shiftLines(text, offset) : { text, newest: 0 };
      await writeFile(path, shifted.text);
      // The live view counts a session as live by its file's modification time, which a copy would set to now.
      if (shifted.newest > 0) await utimes(path, shifted.newest / 1000, shifted.newest / 1000);
    }
  } catch (cause) {
    throw new DemoFolderError(logDir, cause);
  }
  return { logDir, homeDir, stopTicker: await startTicker(logDir) };
}
