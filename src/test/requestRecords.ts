import { assistant, compaction, iso, MODEL, PRIVATE, type Usage } from './jsonl';

// Request records as Claude Code versions that write them emit them (bundle, Externals): an
// api-request line before each response, one api-request-shape line per distinct shapeHash, one
// api-request-blob line per message hash, and the response's assistant line carrying requestRef and,
// when Claude Code recorded one, message.diagnostics.cache_miss_reason. A request's message hash list
// is the first `keep` hashes of its base request's list followed by its `tail` (Ruling 8).

/** Marker placed in every fingerprint a record carries; it must never come back out. */
export const FP = 'fingerprint-marker-qx7';

export const SESSION_ID = 'sess-1';

export type ShapeKey = 'base' | 'more tools' | 'other system';

interface Tool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

const BASH: Tool = { name: 'Bash', description: `runs a command ${PRIVATE}`, input_schema: { type: 'object', properties: {} } };
const READ: Tool = { name: 'Read', description: `reads a file ${PRIVATE}`, input_schema: { type: 'object', properties: {} } };
const SYSTEM = [{ type: 'text', text: `you are a coding agent ${PRIVATE}` }];

/** 'more tools' differs from 'base' in its tools only; 'other system' in its system prompt only. */
const SHAPES: Record<ShapeKey, { system: { type: string; text: string }[]; tools: Tool[] }> = {
  base: { system: SYSTEM, tools: [BASH] },
  'more tools': { system: SYSTEM, tools: [BASH, READ] },
  'other system': { system: [{ type: 'text', text: `you are a reviewing agent ${PRIVATE}` }], tools: [BASH] },
};

const shapeHash = (key: ShapeKey): string => `${FP}-shape-${key.replace(' ', '-')}`;

export interface Turn {
  /** The response's message id. */
  id: string;
  /** Reply time: the assistant line's timestamp. */
  at: number;
  usage: Usage;
  /** Start time on the request's record; absent: the log holds no record for this request. */
  startAt?: number;
  model?: string;
  shape?: ShapeKey;
  effort?: string;
  thinking?: string;
  /** The request's message list by short name; by default the list of the turn before it plus one more. */
  messages?: string[];
  /** The cache_miss_reason type Claude Code recorded on the response. */
  missReason?: string;
  /** A compaction marker at this time, written before this turn. */
  compactionBefore?: number;
}

function commonPrefix(a: string[], b: string[]): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n += 1;
  return n;
}

/** The transcript line with the cache miss reason Claude Code records on a response: message.diagnostics.cache_miss_reason. */
export function withMissReason(line: string, missReason: string): string {
  const entry = JSON.parse(line) as Record<string, unknown> & { message: Record<string, unknown> };
  return JSON.stringify({ ...entry, message: { ...entry.message, diagnostics: { cache_miss_reason: { type: missReason } } } });
}

function withResponseFields(line: string, ref: string, missReason: string | undefined): string {
  const entry = JSON.parse(missReason === undefined ? line : withMissReason(line, missReason)) as Record<string, unknown>;
  return JSON.stringify({ ...entry, requestRef: ref });
}

/** The lines of a transcript whose requests are the given turns, in order. */
export function recordedLines(turns: Turn[], sessionId = SESSION_ID): string[] {
  const lines: string[] = [];
  const shapesWritten = new Set<ShapeKey>();
  const blobsWritten = new Set<string>();
  let prev: { ref: string; messageId: string; messages: string[] } | null = null;
  for (const [k, turn] of turns.entries()) {
    if (turn.compactionBefore !== undefined) lines.push(compaction(turn.compactionBefore));
    const model = turn.model ?? MODEL;
    const reply = assistant({ id: turn.id, at: turn.at, model, usage: turn.usage });
    if (turn.startAt === undefined) {
      lines.push(reply);
      continue;
    }
    const shape = turn.shape ?? 'base';
    if (!shapesWritten.has(shape)) {
      shapesWritten.add(shape);
      lines.push(JSON.stringify({ type: 'api-request-shape', sessionId, shapeHash: shapeHash(shape), timestamp: iso(turn.startAt), shape: SHAPES[shape] }));
    }
    const names = turn.messages ?? Array.from({ length: k + 1 }, (_, i) => `m${i}`);
    const messages = names.map((name) => `${FP}-msg-${name}`);
    const keep = prev === null ? 0 : commonPrefix(prev.messages, messages);
    const tail = messages.slice(keep);
    for (const hash of tail) {
      if (blobsWritten.has(hash)) continue;
      blobsWritten.add(hash);
      lines.push(JSON.stringify({ type: 'api-request-blob', sessionId, hash, message: { role: 'user', content: `message ${PRIVATE}` } }));
    }
    const ref = `req_${k}`;
    const record: Record<string, unknown> = {
      type: 'api-request',
      sessionId,
      id: ref,
      timestamp: iso(turn.startAt),
      shapeHash: shapeHash(shape),
      params: {
        model,
        thinking: { type: turn.thinking ?? 'enabled', budget_tokens: 4000 },
        output_config: { effort: turn.effort ?? 'medium' },
        max_tokens: 32000,
        betas: ['context-beta'],
      },
      thread: prev === null ? { type: 'create' } : { type: 'continue', previous_message_id: prev.messageId },
      keep,
      tail,
      cacheControl: [{ type: 'ephemeral' }],
      requestDigest: `${FP}-digest-${k}`,
    };
    if (prev !== null) record['base'] = prev.ref;
    lines.push(JSON.stringify(record));
    lines.push(withResponseFields(reply, ref, turn.missReason));
    prev = { ref, messageId: turn.id, messages };
  }
  return lines;
}
