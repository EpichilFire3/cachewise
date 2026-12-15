// Pure: reads the request records of a transcript (a record precedes each response and holds fingerprints of what it sent)
// and compares each with the one before it. Fingerprints stay in this module's memory; only which part differs leaves it.

/** The parts of a request's prefix a request record can show changed. */
export type PrefixPart = 'tools' | 'system prompt' | 'earlier messages' | 'settings';

/** The miss reasons Claude Code recorded that decide a rewrite cause. */
export const DECIDING_MISS_REASONS = ['model_changed', 'system_changed', 'tools_changed', 'messages_changed'] as const;
export type DecidingMissReason = (typeof DECIDING_MISS_REASONS)[number];
/** Any other recorded value is 'other' and decides nothing. */
export type MissReason = DecidingMissReason | 'other';

/** The entry fields a request record and a shape entry use; the parser's entry type extends it. */
export interface RecordEntry {
  /** On a request record: its id. */
  id?: string;
  /** On a request record: the shape (system prompt and tools) it sent, by hash; the shape entry holds the content. */
  shapeHash?: string;
  shape?: { system?: unknown; tools?: unknown };
  params?: Record<string, unknown>;
  /** On a request record: the record its messages continue, how many of that record's messages it keeps, and the hashes of the rest. */
  base?: string;
  keep?: number;
  tail?: unknown;
}

/** What one request record holds, as fingerprints compared in memory and never stored. */
interface Fingerprints {
  startTs: number;
  shape: string;
  settings: string;
  /** null: the record continues one that is not in the file, so its messages cannot be listed. */
  messages: string[] | null;
}

export interface Records {
  /** Shape content by hash, as strings to compare. */
  shapes: Map<string, { system: string; tools: string }>;
  byId: Map<string, Fingerprints>;
  /** The record of the latest request, null when that request had none. */
  previous: Fingerprints | null;
}

export const newRecords = (): Records => ({ shapes: new Map(), byId: new Map(), previous: null });

export const toMissReason = (type: unknown): MissReason | undefined =>
  typeof type !== 'string' ? undefined : (DECIDING_MISS_REASONS.find((reason) => reason === type) ?? 'other');

export function addShape(entry: RecordEntry, records: Records): void {
  if (!entry.shapeHash) return;
  records.shapes.set(entry.shapeHash, { system: JSON.stringify(entry.shape?.system), tools: JSON.stringify(entry.shape?.tools) });
}

export function addRecord(entry: RecordEntry, ts: number, records: Records): void {
  if (typeof entry.id !== 'string') return;
  const { model: _model, ...settings } = entry.params ?? {};
  const tail = Array.isArray(entry.tail) ? entry.tail.filter((h): h is string => typeof h === 'string') : [];
  const kept = typeof entry.keep === 'number' ? entry.keep : 0;
  const base = entry.base === undefined ? undefined : records.byId.get(entry.base)?.messages;
  records.byId.set(entry.id, {
    startTs: ts,
    shape: entry.shapeHash ?? '',
    settings: JSON.stringify(settings),
    messages: kept === 0 ? tail : base && base.length >= kept ? [...base.slice(0, kept), ...tail] : null,
  });
}

/** The parts that differ between two request records; null when none is seen to differ and something could not be compared. */
function changedParts(before: Fingerprints, after: Fingerprints, shapes: Records['shapes']): PrefixPart[] | null {
  const parts: PrefixPart[] = [];
  let isBlind = false;
  if (before.shape !== after.shape) {
    const [x, y] = [shapes.get(before.shape), shapes.get(after.shape)];
    if (!x || !y) isBlind = true;
    else {
      if (x.tools !== y.tools) parts.push('tools');
      if (x.system !== y.system) parts.push('system prompt');
    }
  }
  if (!before.messages || !after.messages) isBlind = true;
  else if (after.messages.length < before.messages.length || before.messages.some((h, i) => h !== after.messages?.[i])) parts.push('earlier messages');
  if (before.settings !== after.settings) parts.push('settings');
  return parts.length === 0 && isBlind ? null : parts;
}

/**
 * The start time and changed parts of the request a response answers, and the request becomes the one the next is compared with.
 * Called once per request: the repeats of a message id do not move the comparison.
 */
export function readRequest(requestRef: string | undefined, records: Records): { startTs?: number; changed?: PrefixPart[] } {
  const record = (requestRef && records.byId.get(requestRef)) || null;
  const changed = record && records.previous ? changedParts(records.previous, record, records.shapes) : null;
  records.previous = record;
  return { ...(record && { startTs: record.startTs }), ...(changed && { changed }) };
}
