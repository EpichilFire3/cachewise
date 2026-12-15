// Pure: takes a transcript's text, returns numbers and labels only. The only text that
// leaves this function is the session titles (spec Addendum 2, 52), because ParsedFile is what the parse cache stores.
// The request records' fingerprints (shape, settings, message hashes) are compared here and dropped: only which part differs is kept.

/** Bump when ParsedFile or the rules below change; every cache entry of another version is re-read. */
export const PARSER_VERSION = 4;

export type StopReason = 'tool_use' | 'end_turn' | 'other';
export type UserClass = 'human' | 'task' | 'handback' | 'other';
/** The parts of a request's prefix a request record can show changed. */
export type PrefixPart = 'tools' | 'system prompt' | 'earlier messages' | 'settings';
/** The miss reasons Claude Code recorded that decide a rewrite cause; any other value is 'other' and decides nothing. */
export type MissReason = 'model_changed' | 'system_changed' | 'tools_changed' | 'messages_changed' | 'other';

export interface RawRequest {
  ts: number;
  model: string;
  input: number;
  read: number;
  write5m: number;
  write1h: number;
  /** Cache writes the log gave without a TTL split. */
  writeUnsplit: number;
  output: number;
  stop: StopReason;
  /** Index of the segment: the number of compactions before this request. */
  segment: number;
  /** Start time from the request's record; absent when the log holds no record for it. */
  startTs?: number;
  /** The parts that differ from the request before it in the file; absent when either has no record or the records cannot say. */
  changed?: PrefixPart[];
  /** The miss reason Claude Code recorded on the response; absent when it recorded none. */
  missReason?: MissReason;
}

export interface BackgroundTask {
  start: number;
  /** null: no notification by the end of the log, the task is still running. */
  end: number | null;
}

export interface ParseCounts {
  linesRead: number;
  skipped: number;
  otherUser: number;
  orphanNotifications: number;
  unsplitWrites: number;
}

export interface ParsedFile {
  parserVersion: number;
  requests: RawRequest[];
  /** User entries that are prompts or wake causes; tool results and meta entries are left out. */
  prompts: { ts: number; cls: UserClass }[];
  scheduleCalls: number[];
  tasks: BackgroundTask[];
  lastTs: number;
  /** Time of the first timestamped entry of any kind; null when no entry carries one. */
  firstTs: number | null;
  /** The latest title entry of each kind in log order; null when the log has none. */
  customTitle: string | null;
  generatedTitle: string | null;
  /** The session this one was forked from, named by the entries it copied; null for a session that is no fork. */
  forkedFrom: string | null;
  counts: ParseCounts;
}

interface Block {
  type?: string;
  id?: string;
  name?: string;
  text?: string;
  input?: { run_in_background?: boolean };
}

interface Entry {
  type?: string;
  subtype?: string;
  uuid?: string;
  id?: string;
  /** On a response: the id of the request record it answers. */
  requestRef?: string;
  /** On a request record: the shape (system prompt and tools) it sent, by hash; the shape entry holds the content. */
  shapeHash?: string;
  shape?: { system?: unknown; tools?: unknown };
  params?: Record<string, unknown>;
  /** On a request record: the record its messages continue, how many of that record's messages it keeps, and the hashes of the rest. */
  base?: string;
  keep?: number;
  tail?: unknown;
  timestamp?: string;
  forkedFrom?: { sessionId?: unknown };
  isMeta?: boolean;
  origin?: { kind?: string };
  promptSource?: string;
  customTitle?: unknown;
  aiTitle?: unknown;
  message?: {
    id?: string;
    model?: unknown;
    diagnostics?: { cache_miss_reason?: { type?: unknown } };
    stop_reason?: string | null;
    content?: string | Block[];
    usage?: {
      input_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
      output_tokens?: number;
      cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
    };
  };
}

/** What one request record holds, as fingerprints compared in memory and never stored. */
interface Fingerprints {
  startTs: number;
  shape: string;
  settings: string;
  /** null: the record continues one that is not in the file, so its messages cannot be listed. */
  messages: string[] | null;
}

interface Records {
  /** Shape content by hash, as strings to compare. */
  shapes: Map<string, { system: string; tools: string }>;
  byId: Map<string, Fingerprints>;
  /** The record of the latest request, null when that request had none. */
  previous: Fingerprints | null;
}

const MISS_REASONS = new Set<string>(['model_changed', 'system_changed', 'tools_changed', 'messages_changed']);

const toMissReason = (type: unknown): MissReason | undefined =>
  typeof type !== 'string' ? undefined : MISS_REASONS.has(type) ? (type as MissReason) : 'other';

function addRecord(entry: Entry, ts: number, records: Records): void {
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

const SCHEDULE_TOOLS = new Set(['ScheduleWakeup', 'CronCreate']);
const TASK_TAG = '<task-notification';

function toStop(reason: string | null | undefined): StopReason {
  if (reason === 'tool_use' || reason === 'end_turn') return reason;
  return 'other';
}

/** The prompt class of a user entry, or null for a tool result or a meta entry. */
function classify(entry: Entry, text: string): UserClass | null {
  const content = entry.message?.content;
  if (Array.isArray(content) && content.some((b) => b?.type === 'tool_result')) return null;
  const kind = entry.origin?.kind;
  if (kind) {
    if (kind === 'human') return 'human';
    if (kind === 'task-notification') return 'task';
    return kind === 'peer' ? 'handback' : 'other';
  }
  if (entry.isMeta) return null;
  const source = entry.promptSource;
  if (source === 'typed' || source === 'sdk') return 'human';
  if (source === 'system') return 'other';
  if (text.startsWith(TASK_TAG)) return 'task';
  const isPlainText = typeof content === 'string' || (Array.isArray(content) && content.every((b) => b?.type === 'text'));
  return !source && isPlainText ? 'human' : 'other';
}

function textOf(content: string | Block[] | undefined): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b?.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('\n');
}

const titleOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function parseTranscript(text: string): ParsedFile {
  const out: ParsedFile = {
    parserVersion: PARSER_VERSION,
    requests: [],
    prompts: [],
    scheduleCalls: [],
    tasks: [],
    lastTs: 0,
    firstTs: null,
    customTitle: null,
    generatedTitle: null,
    forkedFrom: null,
    counts: { linesRead: 0, skipped: 0, otherUser: 0, orphanNotifications: 0, unsplitWrites: 0 },
  };
  const byMessage = new Map<string, RawRequest>();
  const records: Records = { shapes: new Map(), byId: new Map(), previous: null };
  const openTasks = new Map<string, BackgroundTask>();
  const lines = text.split('\n');
  const lastIsPartial = !text.endsWith('\n');
  let segment = 0;

  lines.forEach((line, index) => {
    if (!line.trim()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      parsed = null;
    }
    // A line that is valid JSON but not an object (null, a number, a string, an array) is no entry, so it is skipped like text that is not JSON.
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      // The last line of a file still being written is not yet written, not unparseable.
      if (!(lastIsPartial && index === lines.length - 1)) out.counts.skipped++;
      return;
    }
    const entry = parsed as Entry;
    out.counts.linesRead++;
    // A copied entry belongs to its source session: it counts as nothing here, its timestamp included (Behaviour 11).
    const source = entry.forkedFrom?.sessionId;
    if (typeof source === 'string' && source) {
      out.forkedFrom ??= source;
      return;
    }
    const ts = Date.parse(entry.timestamp ?? '');
    if (Number.isFinite(ts)) {
      out.lastTs = Math.max(out.lastTs, ts);
      out.firstTs = Math.min(out.firstTs ?? ts, ts);
    }

    if (entry.type === 'custom-title') {
      out.customTitle = titleOf(entry.customTitle) ?? out.customTitle;
    } else if (entry.type === 'ai-title') {
      out.generatedTitle = titleOf(entry.aiTitle) ?? out.generatedTitle;
    } else if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      segment++;
    } else if (entry.type === 'api-request-shape' && entry.shapeHash) {
      records.shapes.set(entry.shapeHash, { system: JSON.stringify(entry.shape?.system), tools: JSON.stringify(entry.shape?.tools) });
    } else if (entry.type === 'api-request' && Number.isFinite(ts)) {
      addRecord(entry, ts, records);
    } else if (entry.type === 'assistant' && Number.isFinite(ts)) {
      readAssistant(entry, ts, segment, out, byMessage, records, openTasks);
    } else if (entry.type === 'user' && Number.isFinite(ts)) {
      readUser(entry, ts, out, openTasks);
    }
  });
  return out;
}

function readAssistant(
  entry: Entry,
  ts: number,
  segment: number,
  out: ParsedFile,
  byMessage: Map<string, RawRequest>,
  records: Records,
  openTasks: Map<string, BackgroundTask>,
): void {
  const message = entry.message;
  const content = message?.content;
  if (Array.isArray(content)) {
    for (const block of content) {
      if (block?.type !== 'tool_use') continue;
      if (block.name && SCHEDULE_TOOLS.has(block.name)) out.scheduleCalls.push(ts);
      const runsInBackground = block.input?.run_in_background === true || block.name === 'Monitor';
      if (runsInBackground && block.id && !openTasks.has(block.id)) {
        const task: BackgroundTask = { start: ts, end: null };
        openTasks.set(block.id, task);
        out.tasks.push(task);
      }
    }
  }
  const usage = message?.usage;
  if (!message || !usage || message.model === '<synthetic>') return;

  const split5m = usage.cache_creation?.ephemeral_5m_input_tokens ?? 0;
  const split1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const written = usage.cache_creation_input_tokens ?? 0;
  const fresh: RawRequest = {
    ts,
    model: typeof message.model === 'string' ? message.model : 'unknown',
    input: usage.input_tokens ?? 0,
    read: usage.cache_read_input_tokens ?? 0,
    write5m: split5m,
    write1h: split1h,
    writeUnsplit: Math.max(0, written - split5m - split1h),
    output: usage.output_tokens ?? 0,
    stop: toStop(message.stop_reason),
    segment,
  };
  const key = message.id ?? entry.uuid ?? String(ts);
  const known = byMessage.get(key);
  const missReason = toMissReason(message.diagnostics?.cache_miss_reason?.type);
  if (!known) {
    const record = (entry.requestRef && records.byId.get(entry.requestRef)) || null;
    if (record) fresh.startTs = record.startTs;
    const changed = record && records.previous ? changedParts(records.previous, record, records.shapes) : null;
    if (changed) fresh.changed = changed;
    if (missReason) fresh.missReason = missReason;
    records.previous = record;
    byMessage.set(key, fresh);
    out.requests.push(fresh);
    if (fresh.writeUnsplit > 0) out.counts.unsplitWrites++;
    return;
  }
  // Repeats of one message id carry the same usage; the stop reason is only on the last block.
  if (message.stop_reason) known.stop = fresh.stop;
  if (missReason) known.missReason ??= missReason;
}

function readUser(entry: Entry, ts: number, out: ParsedFile, openTasks: Map<string, BackgroundTask>): void {
  const text = textOf(entry.message?.content);
  const cls = classify(entry, text);
  if (!cls) return;
  out.prompts.push({ ts, cls });
  if (cls === 'other') out.counts.otherUser++;
  if (cls !== 'task') return;
  const ids = [...text.matchAll(/<tool-use-id>([^<]+)<\/tool-use-id>/g)].map((m) => m[1]);
  // A notification with no tag names no tool call, so it is an orphan like one whose tag matches none.
  if (ids.length === 0) out.counts.orphanNotifications++;
  for (const id of ids) {
    const task = id ? openTasks.get(id) : undefined;
    if (task && task.end === null) task.end = ts;
    else out.counts.orphanNotifications++;
  }
}
