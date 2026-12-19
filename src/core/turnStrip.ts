// Pure: the marks of a session's turn strip, where each sits on its row, and what each says. The screen draws what this returns and measures nothing.
import { MINUTE } from './keepWarm';
import type { AwayGapView, RequestView, SessionView } from './sessions';
import { causeLabel, compactCount, formatDuration, formatTime, formatTokens } from './wording';

export interface StripMark {
  /** Names the request's row in the Requests table: its segment and its place in that segment's log order. */
  key: string;
  request: RequestView;
  segment: number;
  /** The time since the request before it in log order, across a compaction; 0 when the log runs backwards; null for the first. */
  gapMs: number | null;
  prevTs: number | null;
  /** The break this request is the first at or after the end of; null for any other, a wakeup inside an away gap among them. */
  breakGap: AwayGapView | null;
  /** The first request of a segment after the first: a compaction came before it. */
  isAfterCompaction: boolean;
  /** How many compactions came between the request before it in log order and this one: more than one when compactions followed each other with no request between. */
  compactionsBefore: number;
  /** Compactions logged after the last request, none on any other mark. Only the calls that recorded numbers are known, as in the Rewrites table. */
  compactionsAfter: number;
}

/** Names a request's row in the Requests table: its segment and its place in that segment's log order. One spelling for the strip's marks and the rows they press. */
export const markKey = (segment: number, logIndex: number): string => `${segment}-${logIndex}`;

/** The requests of the session's own conversation in log order, the order request gaps are measured in. */
export function stripMarks(session: Pick<SessionView, 'timelines' | 'awayGaps' | 'compactionCalls'>): StripMark[] {
  const inLog = [...session.timelines]
    .sort((a, b) => a.segment - b.segment)
    .flatMap((t) => [...t.requests].sort((a, b) => a.logIndex - b.logIndex).map((request) => ({ request, segment: t.segment })));
  const byTime = inLog.map((entry, at) => ({ ts: entry.request.ts, at })).sort((a, b) => a.ts - b.ts || a.at - b.at);
  // Each closed away gap names the first request at or after its end.
  const endedBy = new Map<number, AwayGapView>();
  for (const gap of session.awayGaps) {
    if (gap.end === null) continue;
    const end = gap.end;
    const first = byTime.find((entry) => entry.ts >= end);
    if (first && !endedBy.has(first.at)) endedBy.set(first.at, gap);
  }
  // A compaction no request follows is in the calls with no request time and a time after the last request.
  const lastTs = inLog.at(-1)?.request.ts ?? 0;
  const trailing = session.compactionCalls.filter((call) => call.requestTs === null && call.ts >= lastTs).length;
  return inLog.map(({ request, segment }, at) => {
    const prev = inLog[at - 1];
    const compactionsBefore = prev ? segment - prev.segment : 0;
    return {
      key: markKey(segment, request.logIndex),
      request,
      segment,
      gapMs: prev ? Math.max(0, request.ts - prev.request.ts) : null,
      prevTs: prev?.request.ts ?? null,
      breakGap: endedBy.get(at) ?? null,
      isAfterCompaction: compactionsBefore > 0,
      compactionsBefore,
      compactionsAfter: at === inLog.length - 1 ? trailing : 0,
    };
  });
}

/** What a mark's hover and the chart's values table say about its request (Behaviour 30). */
export function markTip(mark: StripMark): string {
  const { request: r } = mark;
  const lines = [`${formatTime(r.ts)}, ${r.model}, ${r.badge}`];
  lines.push(mark.gapMs === null ? 'the first request' : `${formatDuration(mark.gapMs)} since the request before it`);
  if (mark.breakGap?.end != null) lines.push(`the first request after a ${formatDuration(mark.breakGap.end - mark.breakGap.start)} break`);
  if (mark.isAfterCompaction) lines.push('the first request after a compaction');
  if (r.rewrite) lines.push(`${causeLabel(r.rewrite)}, rewrote ${formatTokens(r.rewrite.tokens)}`);
  return lines.join('\n');
}

// A row is 100 wide and every horizontal position is a share of it, so the first render needs no measurement.
const [START, END] = [4, 96];
/** The width of one minute on the strip: a gap is drawn from 1 to 10 minutes. Marks are at most 8px wide with their stroke whatever the width, so this is worked out for the narrowest panel (300px): 3.6% is 10.8px, which leaves marks one minute apart 2.8px clear of each other. Wider and 200 requests a minute apart would not fit the 8 rows the strip opens with. */
const MINUTE_SHARE = 3.6;
const MIN_MINUTES = 1;
const MAX_MINUTES = 10;
/** Label width: a share per character, worked out for the narrowest panel the page is drawn in (300px), so a label that fits its share there fits at any wider panel. */
const CHAR_SHARE = 2.7;
const LABEL_PAD = 2;
/** Compactions that followed each other with no request between share one gap: their dividers stand this far apart. */
const DIVIDER_STEP = 0.8;
const MOST_LANES = 3;

interface PlacedMark {
  mark: StripMark;
  x: number;
}

interface PlacedLabel {
  /** The centre of the label's box. */
  x: number;
  /** 0 is the lane nearest the marks. */
  lane: number;
  text: string;
}

interface PlacedBreak {
  /** The gap's own space on the strip, where the break mark sits at the centre. */
  from: number;
  to: number;
}

export interface StripRow {
  marks: PlacedMark[];
  labels: PlacedLabel[];
  breaks: PlacedBreak[];
  /** Where a compaction divider stands. */
  dividers: number[];
  lanes: number;
}

interface Fit {
  marks: PlacedMark[];
  labels: PlacedLabel[];
  breaks: PlacedBreak[];
  dividers: number[];
  next: number;
}

const widthOf = (text: string): number => text.length * CHAR_SHARE + LABEL_PAD;

/** Where a mark would go from `from` on a row whose labels are `taken`, or null when it does not fit: the space runs out of the row, or a label has no free lane. A mark that opens a row keeps its gap as leading space, so a row may hold fewer marks. */
function fit(mark: StripMark, taken: PlacedLabel[], from: number): Fit | null {
  const long = mark.gapMs !== null && mark.gapMs > MAX_MINUTES * MINUTE;
  const space = mark.gapMs === null ? 0 : Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, mark.gapMs / MINUTE)) * MINUTE_SHARE;
  const x = from + space;
  if (x > END) return null;
  const wanted: { x: number; text: string }[] = [];
  if (long && mark.gapMs !== null) wanted.push({ x: from + space / 2, text: formatDuration(mark.gapMs) });
  if (mark.request.rewrite) wanted.push({ x, text: compactCount(mark.request.rewrite.tokens) });
  const labels: PlacedLabel[] = [];
  for (const { x: at, text } of wanted) {
    const width = widthOf(text);
    const left = Math.min(100 - width, Math.max(0, at - width / 2));
    const lane = Array.from({ length: MOST_LANES }, (_, i) => i).find((i) =>
      [...taken, ...labels].every((l) => l.lane !== i || left >= l.x + widthOf(l.text) / 2 + 1 || left + width + 1 <= l.x - widthOf(l.text) / 2),
    );
    if (lane === undefined) return null;
    labels.push({ x: left + width / 2, lane, text });
  }
  return {
    marks: [{ mark, x }],
    labels,
    breaks: long ? [{ from, to: x }] : [],
    dividers: [
      ...Array.from({ length: mark.compactionsBefore }, (_, i) => Math.max(0, x - MINUTE_SHARE / 2 - i * DIVIDER_STEP)),
      ...Array.from({ length: mark.compactionsAfter }, (_, i) => Math.min(100, x + MINUTE_SHARE / 2 + i * DIVIDER_STEP)),
    ],
    next: x,
  };
}

/** The strip cut into rows: marks in log order at their share of the row's width, a gap drawn from 1 to 10 minutes wide, a longer one at 10 with a break mark and its length written, labels in lanes where none covers another, and a new row where the next mark or label does not fit (Behaviour 27, 28, Failure 45). */
export function layoutStrip(marks: StripMark[]): StripRow[] {
  const rows: StripRow[] = [];
  let x = START;
  for (const mark of marks) {
    const last = rows.at(-1);
    const fitted = last ? fit(mark, last.labels, x) : null;
    const placed = fitted ?? fit(mark, [], START);
    if (!placed) continue;
    const row = fitted && last ? last : { marks: [], labels: [], breaks: [], dividers: [], lanes: 0 };
    if (row !== last) rows.push(row);
    row.marks.push(...placed.marks);
    row.labels.push(...placed.labels);
    row.breaks.push(...placed.breaks);
    row.dividers.push(...placed.dividers);
    row.lanes = Math.max(0, ...row.labels.map((l) => l.lane + 1));
    x = placed.next;
  }
  return rows;
}
