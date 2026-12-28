// Pure: takes a transcript's text, returns numbers and labels only. The only text that
// leaves this function is the session titles and the working folders (spec Addendum 2, 52; ui-revision 11), because ParsedFile is what the parse cache stores.
// The request records' fingerprints are compared in requestRecords.ts and dropped: only which part differs is kept.
import { VSCODE_ENTRYPOINT } from './focus';
import { addRecord, addShape, newRecords, readRequest, toMissReason, type MissReason, type PrefixPart, type Records, type RecordEntry } from './requestRecords';

/** Bump when ParsedFile or the rules below change; every cache entry of another version is re-read. */
export const PARSER_VERSION = 9;

export type StopReason = 'tool_use' | 'end_turn' | 'other';
export type UserClass = 'human' | 'task' | 'handback' | 'other';

/** The numbers Claude Code records with a compaction: the context it summarised and the summary it wrote (the context left after it). */
export interface CompactionNumbers {
  trigger: 'manual' | 'auto';
  contextTokens: number;
  summaryTokens: number;
  durationMs: number;
}

export interface CompactionRecord {
  /** When the compaction finished, which is when its boundary entry is logged. */
  ts: number;
  /** How many requests of the file were logged before the boundary: the one before it is `requests[before - 1]`, the one after `requests[before]`. */
  before: number;
  /** null: an older Claude Code recorded no numbers. */
  numbers: CompactionNumbers | null;
}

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
  /** Labels the copy table shows, absent when the log does not carry them (older Claude Code versions): the API's message id, Claude Code's request id and its version. */
  messageId?: string;
  requestId?: string;
  version?: string;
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
  /** Every compaction boundary in log order, whether or not a request follows it. */
  compactions: CompactionRecord[];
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
  /** The working folders (`cwd`) the entries record, each once, in the order first seen; they name the session's project. */
  cwds: string[];
  /** The first entrypoint the entries record names the VS Code extension; absent otherwise. */
  isVsCode?: true;
  counts: ParseCounts;
}

interface Block {
  type?: string;
  id?: string;
  name?: string;
  text?: string;
  input?: { run_in_background?: boolean };
}

interface Entry extends RecordEntry {
  type?: string;
  subtype?: string;
  uuid?: string;
  /** On a response: the id of the request record it answers. */
  requestRef?: string;
  requestId?: unknown;
  version?: unknown;
  timestamp?: string;
  forkedFrom?: { sessionId?: unknown };
  cwd?: unknown;
  entrypoint?: unknown;
  compactMetadata?: { trigger?: unknown; preTokens?: unknown; postTokens?: unknown; durationMs?: unknown };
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

function toCompactionNumbers(meta: Entry['compactMetadata']): CompactionNumbers | null {
  const { trigger, preTokens, postTokens, durationMs } = meta ?? {};
  const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if ((trigger !== 'manual' && trigger !== 'auto') || !isCount(preTokens) || !isCount(postTokens) || !isCount(durationMs)) return null;
  return { trigger, contextTokens: preTokens, summaryTokens: postTokens, durationMs };
}

const labelOf = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

const titleOf = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function parseTranscript(text: string): ParsedFile {
  const compactions: CompactionRecord[] = [];
  const out: ParsedFile = {
    parserVersion: PARSER_VERSION,
    requests: [],
    compactions,
    prompts: [],
    scheduleCalls: [],
    tasks: [],
    lastTs: 0,
    firstTs: null,
    customTitle: null,
    generatedTitle: null,
    forkedFrom: null,
    cwds: [],
    counts: { linesRead: 0, skipped: 0, otherUser: 0, orphanNotifications: 0, unsplitWrites: 0 },
  };
  const byMessage = new Map<string, RawRequest>();
  const records = newRecords();
  const openTasks = new Map<string, BackgroundTask>();
  const lines = text.split('\n');
  const lastIsPartial = !text.endsWith('\n');
  let segment = 0;
  let entrypoint: string | undefined;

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
    const cwd = labelOf(entry.cwd);
    if (cwd && !out.cwds.includes(cwd)) out.cwds.push(cwd);
    entrypoint ??= labelOf(entry.entrypoint);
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
      compactions.push({ ts: Number.isFinite(ts) ? ts : out.lastTs, before: out.requests.length, numbers: toCompactionNumbers(entry.compactMetadata) });
    } else if (entry.type === 'api-request-shape') {
      addShape(entry, records);
    } else if (entry.type === 'api-request' && Number.isFinite(ts)) {
      addRecord(entry, ts, records);
    } else if (entry.type === 'assistant' && Number.isFinite(ts)) {
      readAssistant(entry, ts, segment, out, byMessage, records, openTasks);
    } else if (entry.type === 'user' && Number.isFinite(ts)) {
      readUser(entry, ts, out, openTasks);
    }
  });
  if (entrypoint === VSCODE_ENTRYPOINT) out.isVsCode = true;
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
    Object.assign(fresh, readRequest(entry.requestRef, records));
    if (missReason) fresh.missReason = missReason;
    for (const [name, value] of [['messageId', message.id], ['requestId', entry.requestId], ['version', entry.version]] as const) {
      const label = labelOf(value);
      if (label) fresh[name] = label;
    }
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
