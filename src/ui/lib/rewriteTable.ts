import type { Rewrite } from '../../core/rewrites';
import type { RequestView } from '../../core/sessions';
import { formatDayTime, formatDuration, NOT_IN_LOG } from '../../core/wording';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The copied table keeps the weekday and the seconds: it is data to line up with a log, not a figure on a screen. */
function logTime(ts: number): string {
  const d = new Date(ts);
  return `${DAYS[d.getDay()]} ${formatDayTime(ts)}:${String(d.getSeconds()).padStart(2, '0')}`;
}

/** A cache window's length as a sentence or a cell says it: 5 minutes, 1 hour. */
export const WINDOWS = { '5m': '5 minutes', '1h': '1 hour' } as const;
const COLUMNS = [
  'time',
  'request gap',
  'model',
  'cache window',
  'input',
  'read',
  'written on 5 minutes',
  'written on 1 hour',
  'output',
  'rewrite cause',
  'recorded or worked out',
  'message id',
  'request id',
  'Claude Code version',
];

/** One cell of a GitHub table: the log's ids, versions and model names are foreign text, so a pipe or a line break cannot end the cell or the row. */
const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ');

function rowOf(r: RequestView, cause: Rewrite | null): string[] {
  const { tokens } = r;
  return [
    logTime(r.ts),
    r.gapMs === null ? '-' : formatDuration(r.gapMs),
    r.model,
    r.isWindowRecorded ? WINDOWS[r.window] : NOT_IN_LOG,
    String(tokens.input),
    String(tokens.read),
    String(tokens.write5m),
    String(tokens.write1h),
    String(tokens.output),
    cause ? cause.cause : '-',
    cause ? (cause.isRecorded ? 'recorded' : 'worked out') : '-',
    r.messageId ?? NOT_IN_LOG,
    r.requestId ?? NOT_IN_LOG,
    r.version ?? NOT_IN_LOG,
  ];
}

/** A GitHub Markdown table of the request before a rewrite and the request that rewrote: numbers, times, models, causes, ids and versions, no transcript text (Behaviour 16, 17). */
export function rewriteTable(before: RequestView, request: RequestView, rewrite: Rewrite): string {
  const line = (cells: string[]): string => `| ${cells.map(cell).join(' | ')} |`;
  return [COLUMNS, COLUMNS.map(() => '---'), rowOf(before, null), rowOf(request, rewrite)].map(line).join('\n');
}
