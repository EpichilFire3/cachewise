import type { Rewrite } from '../core/rewrites';
import type { RequestView } from '../core/sessions';
import { loadFixture, oneSession, onlySessionDetail, own, T0, type Files } from './jsonl';
import { FakeDocument } from './fakePage';
import { MIN } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';

// Inputs and readers for the copy table (spec Behaviour 16 and 17, Failure 25 and 26). The requests
// come from GET /api/sessions/:id over a synthetic transcript; the table is read as GitHub Markdown:
// leading and trailing pipes optional, the first line the header, the second the delimiter row
// (ledger Ruling C5).

/** The page a rig has installed as the global document, typed as the fake page; it throws when the global is not that page. */
export function installedPage(): FakeDocument {
  const page = document;
  if (!(page instanceof FakeDocument)) throw new Error('the global document is not the fake page; mount a tree first');
  return page;
}

/** Column positions, in the order Behaviour 17 gives. */
export const COL = {
  time: 0,
  gap: 1,
  model: 2,
  window: 3,
  input: 4,
  read: 5,
  write5m: 6,
  write1h: 7,
  output: 8,
  cause: 9,
  named: 10,
  messageId: 11,
  requestId: 12,
  version: 13,
} as const;

export const COLUMNS = 14;

export const NOT_IN_LOG = 'not in the log';

/**
 * A first write of 100,000 at T0, a warm read of all of it a minute later (the request before), and at
 * T0 + 2 min a rewrite that reads 21,000 and writes 79,000 for 5 minutes. No request records, so the
 * cause is worked out (unknown). The helper writes the message id and no request id or version.
 */
export const copyFixture: Files = oneSession(
  requestLine('msg_c0', T0, { input: 5, write5m: 100_000, output: 2 }),
  requestLine('msg_c1', T0 + MIN, { input: 7, read: 100_000, output: 3 }),
  requestLine('msg_c2', T0 + 2 * MIN, { input: 17, read: 21_000, write5m: 79_000, output: 29 }),
);

export const BEFORE_TS = T0 + MIN;
export const REWRITE_TS = T0 + 2 * MIN;

export interface CopyInputs {
  before: RequestView;
  request: RequestView;
  rewrite: Rewrite;
}

/** The request before and the rewriting request of the only session, as GET /api/sessions/:id serves them. */
export async function inputsOf(files: Files, beforeTs: number, requestTs: number): Promise<CopyInputs> {
  const body = await onlySessionDetail(await loadFixture(files));
  const requests = own(body);
  const before = requests.find((r) => r.ts === beforeTs);
  const request = requests.find((r) => r.ts === requestTs);
  if (before === undefined || request === undefined) throw new Error('the fixture lacks the request before or the rewriting request');
  if (request.rewrite === null) throw new Error('the rewriting request of the fixture carries no rewrite');
  return { before, request, rewrite: request.rewrite };
}

/** The same inputs with a request id and a Claude Code version on both requests (ledger Ruling C9). */
export function labelled(inputs: CopyInputs): CopyInputs {
  return {
    before: { ...inputs.before, requestId: 'req_before_01', version: '2.1.250' },
    request: { ...inputs.request, requestId: 'req_after_02', version: '2.1.251' },
    rewrite: inputs.rewrite,
  };
}

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

export interface Table {
  lines: number;
  header: string[];
  delimiter: string[];
  rows: string[][];
}

export function tableOf(text: string): Table {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const [header = '', delimiter = '', ...rows] = lines;
  return { lines: lines.length, header: cells(header), delimiter: cells(delimiter), rows: rows.map(cells) };
}

/** A number cell with its thousands separators taken out (ledger Ruling C4). */
export const plain = (cell: string | undefined): string => (cell ?? '').replaceAll(',', '');
