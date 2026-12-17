import { afterEach, describe, expect, it } from 'vitest';
import type { RequestView } from '../core/sessions';
import { rewriteTable } from '../ui/lib/rewriteTable';
import { assistant, humanPrompt, MODEL, oneSession, PRIVATE, removeTempDirs, SEC, T0, toolResult, toolUse } from './jsonl';
import { MIN } from './replayFixtures';
import { BEFORE_TS, COL, COLUMNS, copyFixture, inputsOf, labelled, NOT_IN_LOG, plain, REWRITE_TS, tableOf, type CopyInputs } from './copyRewriteFixtures';
import { recordedLines } from './requestRecords';
import { customTitle } from './titles';

// Spec Behaviour 16 and 17, Failure 25 and the constraint that the copy table holds no transcript text.
// copyFixture: the request before (msg_c1: input 7, read 100,000, output 3) and the rewrite (msg_c2:
// input 17, read 21,000, written 79,000 for 5 minutes, output 29, cause worked out as unknown). Number
// cells are compared without thousands separators (ledger Ruling C4); the cause cells by the words the
// spec uses (Ruling C6). Request id and version are added to the served requests (Ruling C9).

afterEach(removeTempDirs);

async function labelledTable(): Promise<ReturnType<typeof tableOf>> {
  const { before, request, rewrite } = labelled(await inputsOf(copyFixture, BEFORE_TS, REWRITE_TS));
  return tableOf(rewriteTable(before, request, rewrite));
}

const TOKEN_COLS = [COL.input, COL.read, COL.write5m, COL.write1h, COL.output];
const FILLED_COLS = [COL.time, COL.gap, COL.model, COL.window, ...TOKEN_COLS, COL.messageId, COL.requestId, COL.version];

describe('rewriteTable', () => {
  it('is a header, a delimiter row and two rows', async () => {
    const table = await labelledTable();

    expect({
      lines: table.lines,
      delimiter: table.delimiter.every((cell) => /^:?-+:?$/.test(cell)),
      rows: table.rows.length,
    }).toEqual({ lines: 4, delimiter: true, rows: 2 });
  });

  it('gives the header and both rows fourteen cells', async () => {
    const table = await labelledTable();

    expect([table.header.length, ...table.rows.map((row) => row.length)]).toEqual([COLUMNS, COLUMNS, COLUMNS]);
  });

  it('puts the request before first and the rewriting request second', async () => {
    const table = await labelledTable();

    expect(table.rows.map((row) => row[COL.messageId])).toEqual(['msg_c1', 'msg_c2']);
  });

  const tokenRows: { row: string; at: number; tokens: string[] }[] = [
    { row: 'the request before', at: 0, tokens: ['7', '100000', '0', '0', '3'] },
    { row: 'the rewriting request', at: 1, tokens: ['17', '21000', '79000', '0', '29'] },
  ];

  it.each(tokenRows)('fills input, read, written on 5 minutes, written on 1 hour and output in order on $row', async ({ at, tokens }) => {
    const table = await labelledTable();

    expect(TOKEN_COLS.map((col) => plain(table.rows[at]?.[col]))).toEqual(tokens);
  });

  it('names the model on both rows', async () => {
    const table = await labelledTable();

    expect(table.rows.map((row) => row[COL.model])).toEqual([MODEL, MODEL]);
  });

  it('holds - in both cause cells of the request before', async () => {
    const table = await labelledTable();

    expect([table.rows[0]?.[COL.cause], table.rows[0]?.[COL.named]]).toEqual(['-', '-']);
  });

  it('names the rewrite cause on the rewriting row', async () => {
    const table = await labelledTable();

    expect((table.rows[1]?.[COL.cause] ?? '').toLowerCase()).toContain('unknown');
  });

  it('says worked out when the log did not name the cause', async () => {
    const table = await labelledTable();

    expect((table.rows[1]?.[COL.named] ?? '').toLowerCase()).toContain('worked out');
  });

  it('says recorded when the log named the cause', async () => {
    // A recorded tools_changed on the second of two recorded requests a minute apart.
    const recorded = oneSession(
      ...recordedLines([
        { id: 'msg_1', at: T0 + 5 * SEC, startAt: T0, usage: { write5m: 100_000 } },
        { id: 'msg_2', at: T0 + 65 * SEC, startAt: T0 + 60 * SEC, usage: { write5m: 100_000 }, shape: 'more tools', missReason: 'tools_changed' },
      ]),
    );
    const { before, request, rewrite } = labelled(await inputsOf(recorded, T0 + 5 * SEC, T0 + 65 * SEC));

    const named = (tableOf(rewriteTable(before, request, rewrite)).rows[1]?.[COL.named] ?? '').toLowerCase();

    expect({ recorded: named.includes('recorded'), workedOut: named.includes('worked out') }).toEqual({ recorded: true, workedOut: false });
  });

  it('carries the message id, request id and Claude Code version of each request', async () => {
    const table = await labelledTable();

    expect(table.rows.map((row) => [row[COL.messageId], row[COL.requestId], row[COL.version]])).toEqual([
      ['msg_c1', 'req_before_01', '2.1.250'],
      ['msg_c2', 'req_after_02', '2.1.251'],
    ]);
  });

  it('fills every time, gap, window, number, id and version cell', async () => {
    const table = await labelledTable();

    const unfilled = table.rows.flatMap((row, r) =>
      FILLED_COLS.filter((col) => ['', '-', NOT_IN_LOG].includes(row[col] ?? '')).map((col) => `row ${r} column ${col}`),
    );
    expect(unfilled).toEqual([]);
  });
});

type Label = 'messageId' | 'requestId' | 'version';

/** The request with one label taken away, as an older Claude Code leaves it. */
function without(request: RequestView, label: Label): RequestView {
  const copy: RequestView = { ...request };
  delete copy[label];
  return copy;
}

function withoutOnBoth(inputs: CopyInputs, label: Label): CopyInputs {
  return { before: without(inputs.before, label), request: without(inputs.request, label), rewrite: inputs.rewrite };
}

describe('rewriteTable labels missing from the log', () => {
  const missingRows: { name: string; label: Label; col: number }[] = [
    { name: 'message id', label: 'messageId', col: COL.messageId },
    { name: 'request id', label: 'requestId', col: COL.requestId },
    { name: 'version', label: 'version', col: COL.version },
  ];

  it.each(missingRows)('reads not in the log in the $name cell when the log has no $name', async ({ label, col }) => {
    const { before, request, rewrite } = withoutOnBoth(labelled(await inputsOf(copyFixture, BEFORE_TS, REWRITE_TS)), label);

    const table = tableOf(rewriteTable(before, request, rewrite));

    expect(table.rows.map((row) => row[col])).toEqual([NOT_IN_LOG, NOT_IN_LOG]);
  });

  // The transcript helper writes a message id and no request id or version, as an older Claude Code does.
  it('reads not in the log for the request id and version of requests whose log carries neither', async () => {
    const { before, request, rewrite } = await inputsOf(copyFixture, BEFORE_TS, REWRITE_TS);

    const table = tableOf(rewriteTable(before, request, rewrite));

    expect(table.rows.map((row) => [row[COL.requestId], row[COL.version]])).toEqual([
      [NOT_IN_LOG, NOT_IN_LOG],
      [NOT_IN_LOG, NOT_IN_LOG],
    ]);
  });
});

describe('rewriteTable privacy', () => {
  it('holds no transcript text', async () => {
    // PRIVATE in the title, the prompt, both replies, a tool call's file path and its result.
    const files = oneSession(
      customTitle(`Study ${PRIVATE}`, 'sess-1'),
      humanPrompt(T0 - SEC, `fix ${PRIVATE}`),
      assistant({
        id: 'msg_p0',
        at: T0,
        usage: { write5m: 100_000 },
        content: [
          { type: 'text', text: `reading ${PRIVATE}` },
          toolUse('toolu_1', 'Read', { file_path: `/home/${PRIVATE}/notes.md` }),
        ],
      }),
      toolResult(T0 + 30 * SEC, 'toolu_1', `contents ${PRIVATE}`),
      assistant({ id: 'msg_p1', at: T0 + MIN, usage: { read: 21_000, write5m: 79_000 }, content: [{ type: 'text', text: `done ${PRIVATE}` }] }),
    );
    const { before, request, rewrite } = await inputsOf(files, T0, T0 + MIN);

    const text = rewriteTable(before, request, rewrite);

    expect({ rows: tableOf(text).rows.length, private: text.includes(PRIVATE) }).toEqual({ rows: 2, private: false });
  });
});
