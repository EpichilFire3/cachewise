import { afterEach, describe, expect, it } from 'vitest';
import { PARSER_VERSION, parseTranscript, type RawRequest } from '../core/transcript';
import { loadHistory } from '../server/history';
import { loadParseCache, saveParseCache, type ParseCache } from '../server/parseCache';
import { fixtureDirs, jsonl, loadDirs, loadFixture, oneSession, onlySessionDetail, own, removeTempDirs, T0, type Dirs } from './jsonl';
import { MIN } from './replayFixtures';
import { requestLine } from './rewriteTotalsFixtures';

afterEach(removeTempDirs);

// Spec Behaviour 18 and the constraint that the parser change takes the next parser version: a parse
// cache written by the previous version, which kept no labels, is not reused. The transcript helper
// writes each request's message id (message.id); the request id and the Claude Code version are keys
// at the top level of an assistant entry (ledger "Bundle, round 1", Externals), added by labelled().

const twoRequests = oneSession(requestLine('msg_1', T0, { write5m: 100_000 }), requestLine('msg_2', T0 + MIN, { read: 100_000 }));

/** An assistant entry line with Claude Code's request id and version at the top level of the entry. */
function labelled(line: string, requestId: string, version: string): string {
  return JSON.stringify({ ...(JSON.parse(line) as Record<string, unknown>), requestId, version });
}

// Two requests with different labels, so a label taken from the other request shows.
const firstLabelled = labelled(requestLine('msg_1', T0, { write5m: 100_000 }), 'req_011CWa1', '2.1.242');
const secondLabelled = labelled(requestLine('msg_2', T0 + MIN, { read: 100_000 }), 'req_011CWb2', '2.1.250');

const byTime = <R extends { ts: number }>(rs: R[]): R[] => [...rs].sort((a, b) => a.ts - b.ts);

describe('parseTranscript request labels', () => {
  it('keeps the request id of each assistant entry', () => {
    const parsed = parseTranscript(jsonl(firstLabelled, secondLabelled));

    expect(byTime(parsed.requests).map((r) => r.requestId)).toEqual(['req_011CWa1', 'req_011CWb2']);
  });

  it('keeps the Claude Code version of each assistant entry', () => {
    const parsed = parseTranscript(jsonl(firstLabelled, secondLabelled));

    expect(byTime(parsed.requests).map((r) => r.version)).toEqual(['2.1.242', '2.1.250']);
  });
});

/** A request as the previous parser cached it: no labels. */
function unlabelled(r: RawRequest): RawRequest {
  return { ts: r.ts, model: r.model, input: r.input, read: r.read, write5m: r.write5m, write1h: r.write1h, writeUnsplit: r.writeUnsplit, output: r.output, stop: r.stop, segment: r.segment };
}

/** The log folder, with a parse cache as the previous parser version wrote it. */
async function withPreviousCache(): Promise<Dirs> {
  const dirs = await fixtureDirs(twoRequests);
  await loadHistory(dirs.logDir, dirs.homeDir);
  const cache = await loadParseCache(dirs.homeDir);
  const previous: ParseCache = Object.fromEntries(
    Object.entries(cache).map(([path, entry]) => [
      path,
      { ...entry, parsed: { ...entry.parsed, parserVersion: PARSER_VERSION - 1, requests: entry.parsed.requests.map(unlabelled) } },
    ]),
  );
  await saveParseCache(dirs.homeDir, previous);
  return dirs;
}

describe('a parse cache from the previous parser version', () => {
  it('reads the transcript again', async () => {
    const dirs = await withPreviousCache();

    const restarted = await loadHistory(dirs.logDir, dirs.homeDir);

    expect(restarted.filesRead).toBe(1);
  });

  it('serves the labels of a transcript read again', async () => {
    const restarted = await loadDirs(await withPreviousCache());

    const body = await onlySessionDetail(restarted);

    expect(own(body).map((r) => r.messageId).sort()).toEqual(['msg_1', 'msg_2']);
  });
});

describe('GET /api/sessions/:id labels', () => {
  it('carries the message id of each request', async () => {
    const body = await onlySessionDetail(await loadFixture(twoRequests));

    expect(own(body).map((r) => r.messageId).sort()).toEqual(['msg_1', 'msg_2']);
  });

  it('carries the request id of each request', async () => {
    const body = await onlySessionDetail(await loadFixture(oneSession(firstLabelled, secondLabelled)));

    expect(byTime(own(body)).map((r) => r.requestId)).toEqual(['req_011CWa1', 'req_011CWb2']);
  });

  it('carries the Claude Code version of each request', async () => {
    const body = await onlySessionDetail(await loadFixture(oneSession(firstLabelled, secondLabelled)));

    expect(byTime(own(body)).map((r) => r.version)).toEqual(['2.1.242', '2.1.250']);
  });
});
