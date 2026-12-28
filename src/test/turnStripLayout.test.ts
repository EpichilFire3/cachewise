import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionView } from '../core/sessions';
import { layoutStrip, markFacts, stripMarks, type StripMark, type StripRow } from '../core/turnStrip';
import { compaction, humanPrompt, SEC, T0, taskNotification } from './jsonl';
import { MIN, req, session, times, workingSession } from './replayFixtures';
import { openingRow } from './turnStripRig';

// Spec e4-replay-and-session-pages Behaviour 27, 28 and 30, Failure 44 and 45, over the pure functions of the turn
// strip: which marks it has, where they stand and what each says. Positions are compared with each other, never
// with a unit, as the spec gives none.

const CACHED = 40_000;

/** A request on a warm cache: it reads all of it. */
const warm = (id: string, at: number, stop = 'tool_use'): string => req(id, at, { read: CACHED }, stop);

const start = (stop = 'tool_use'): string => req('msg_1', T0, { write1h: CACHED }, stop);

const layoutOf = (view: SessionView): StripRow[] => layoutStrip(stripMarks(view));

/** The x of every mark of a strip that is one row. */
function oneRow(rows: StripRow[]): { row: StripRow; xs: number[] } {
  const [row] = rows;
  if (row === undefined || rows.length !== 1) throw new Error(`the strip has ${rows.length} rows, not 1`);
  return { row, xs: row.marks.map((placed) => placed.x) };
}

const at = (xs: number[], index: number): number => xs[index] ?? Number.NaN;

describe('the marks of the strip', () => {
  it('are one per request of the session itself, across a compaction', () => {
    const view = session([start(), warm('msg_2', T0 + MIN), compaction(T0 + 2 * MIN), req('msg_3', T0 + 4 * MIN, { write1h: 10_000 })], [[warm('msg_r', T0 + 90 * SEC)]]);

    expect(stripMarks(view).map((mark) => mark.request.ts)).toEqual([T0, T0 + MIN, T0 + 4 * MIN]);
  });

  // Failure 45: the third request's time runs backwards.
  it('stay in log order when a time runs backwards', () => {
    const view = session([start(), warm('msg_2', T0 + 5 * MIN), warm('msg_3', T0 + 2 * MIN)]);

    expect(stripMarks(view).map(({ request, gapMs }) => ({ ts: request.ts, gapMs }))).toEqual([
      { ts: T0, gapMs: null },
      { ts: T0 + 5 * MIN, gapMs: 5 * MIN },
      { ts: T0 + 2 * MIN, gapMs: 0 },
    ]);
  });

  it('measure the gap across a compaction', () => {
    const view = session([start(), compaction(T0 + MIN), req('msg_2', T0 + 3 * MIN, { write1h: 10_000 })]);

    expect(stripMarks(view).map(({ gapMs, isAfterCompaction }) => ({ gapMs, isAfterCompaction }))).toEqual([
      { gapMs: null, isAfterCompaction: false },
      { gapMs: 3 * MIN, isAfterCompaction: true },
    ]);
  });

  it('carry the break on its first request alone, not on a wakeup inside it', () => {
    const view = session([
      start('end_turn'),
      taskNotification(T0 + 3 * MIN - SEC, 'toolu_x'),
      warm('msg_2', T0 + 3 * MIN, 'end_turn'),
      humanPrompt(T0 + 7 * MIN),
      warm('msg_3', T0 + 8 * MIN),
      warm('msg_4', T0 + 9 * MIN),
    ]);

    expect(stripMarks(view).map(({ breakGap }) => breakGap?.end ?? null)).toEqual([null, null, T0 + 7 * MIN, null]);
  });

  it('are none for a session with no request', () => {
    expect(stripMarks(session([humanPrompt(T0)]))).toEqual([]);
  });
});

describe('the space between two marks', () => {
  // Each strip: a 1-minute gap, then the gap under test. Its width is counted in widths of the 1-minute gap.
  const gaps: { what: string; gapMs: number; minutes: number; breaks: number }[] = [
    { what: '30 seconds', gapMs: 30 * SEC, minutes: 1, breaks: 0 },
    { what: '1 minute', gapMs: MIN, minutes: 1, breaks: 0 },
    { what: '5 minutes', gapMs: 5 * MIN, minutes: 5, breaks: 0 },
    { what: '10 minutes', gapMs: 10 * MIN, minutes: 10, breaks: 0 },
    { what: '10 minutes and 1 second', gapMs: 10 * MIN + SEC, minutes: 10, breaks: 1 },
    { what: '25 minutes', gapMs: 25 * MIN, minutes: 10, breaks: 1 },
    { what: 'a time that runs backwards', gapMs: -30 * SEC, minutes: 1, breaks: 0 },
  ];

  it.each(gaps)('is $minutes wide with $breaks break marks for $what', ({ gapMs, minutes, breaks }) => {
    const { row, xs } = oneRow(layoutOf(workingSession([MIN, gapMs])));

    expect({ minutes: (at(xs, 2) - at(xs, 1)) / (at(xs, 1) - at(xs, 0)), breaks: row.breaks.length }).toEqual({ minutes: expect.closeTo(minutes, 1), breaks });
  });

  it('holds the break mark of a long gap', () => {
    const { row, xs } = oneRow(layoutOf(workingSession([MIN, 25 * MIN])));

    const centres = row.breaks.map(({ from, to }) => (from + to) / 2);
    expect(centres.map((x) => x > at(xs, 1) && x < at(xs, 2))).toEqual([true]);
  });

  it('is to scale across a compaction', () => {
    const { xs } = oneRow(layoutOf(session([start(), warm('msg_2', T0 + MIN), compaction(T0 + 2 * MIN), req('msg_3', T0 + 5 * MIN, { write1h: 1_000 })])));

    expect((at(xs, 2) - at(xs, 1)) / (at(xs, 1) - at(xs, 0))).toBeCloseTo(4, 1);
  });
});

// Behaviour 27 and 29 as ruled (ledger, Round 3 item 1): a mark that opens a row keeps its gap as leading space.
// A row starts where the strip's first mark, which has no gap, stands.
describe('the space before a mark that opens a row', () => {
  const gaps: { what: string; gapMs: number; minutes: number; breaks: number }[] = [
    { what: '30 seconds', gapMs: 30 * SEC, minutes: 1, breaks: 0 },
    { what: '5 minutes', gapMs: 5 * MIN, minutes: 5, breaks: 0 },
    { what: '10 minutes', gapMs: 10 * MIN, minutes: 10, breaks: 0 },
    { what: '25 minutes', gapMs: 25 * MIN, minutes: 10, breaks: 1 },
  ];

  it.each(gaps)('is $minutes wide with $breaks break marks for $what', ({ gapMs, minutes, breaks }) => {
    const rows = layoutStrip(openingRow(gapMs));

    const [first = [], second = []] = rows.map((row) => row.marks.map((placed) => placed.x));
    expect({ minutes: (at(second, 0) - at(first, 0)) / (at(first, 1) - at(first, 0)), breaks: rows.map((row) => row.breaks.length) }).toEqual({
      minutes: expect.closeTo(minutes, 1),
      breaks: [0, breaks],
    });
  });

  it('holds the break mark of a long gap', () => {
    const [first, second] = layoutStrip(openingRow(25 * MIN));

    const start = first?.marks[0]?.x ?? Number.NaN;
    const opener = second?.marks[0]?.x ?? Number.NaN;
    expect(second?.breaks.map(({ from, to }) => (from + to) / 2).map((x) => x > start && x < opener)).toEqual([true]);
  });
});

describe('a compaction divider', () => {
  it('stands between the requests on either side of each compaction', () => {
    const view = session([
      start(),
      compaction(T0 + MIN),
      req('msg_2', T0 + 2 * MIN, { write1h: 1_000 }),
      warm('msg_3', T0 + 4 * MIN),
      compaction(T0 + 5 * MIN),
      req('msg_4', T0 + 6 * MIN, { write1h: 1_000 }),
    ]);

    const { row, xs } = oneRow(layoutOf(view));

    const [one = Number.NaN, two = Number.NaN] = [...row.dividers].sort((a, b) => a - b);
    expect({ count: row.dividers.length, one: one > at(xs, 0) && one < at(xs, 1), two: two > at(xs, 2) && two < at(xs, 3) }).toEqual({ count: 2, one: true, two: true });
  });
});

/** `count` requests a minute apart, each after the first a rewrite of 40,000 tokens. */
const rewriting = (count: number): StripMark[] => stripMarks(session(Array.from({ length: count }, (_, k) => req(`msg_${k}`, T0 + k * MIN, { write5m: CACHED }))));

describe('the label of a rewrite', () => {
  // 38,355 rewritten; then 26,355 of them read and 12,000 written again; then all read.
  it('gives its tokens in the compact form, and no other request has one', () => {
    const view = session([
      req('msg_1', T0, { write5m: 38_355 }),
      req('msg_2', T0 + MIN, { write5m: 38_355 }),
      req('msg_3', T0 + 2 * MIN, { read: 26_355, write5m: 12_000 }),
      req('msg_4', T0 + 3 * MIN, { read: 38_355 }),
    ]);

    const labels = layoutOf(view).flatMap((row) => row.labels.map((label) => label.text));

    expect({ count: labels.length, first: labels.some((text) => /\b38K/.test(text)), second: labels.some((text) => /\b12K/.test(text)) }).toEqual({
      count: 2,
      first: true,
      second: true,
    });
  });

  // Behaviour 28 at 390 wide. The widest full row stands for the 390 pixels, more than the panel's inside, and a
  // character for 5 pixels, less than any text at its normal size: a label that fails here covers its neighbour.
  it('covers no other label of its lane in a panel 390 wide', () => {
    const rows = layoutStrip(rewriting(120));
    const widest = Math.max(...rows.flatMap((row) => row.marks.map((placed) => placed.x)));

    const pairs = rows.flatMap((row) => {
      const ordered = [...row.labels].sort((a, b) => a.lane - b.lane || a.x - b.x);
      return ordered.slice(1).map((label, k) => ({ label, before: ordered[k] ?? label }));
    });
    const covering = pairs.filter(
      ({ label, before }) => label.lane === before.lane && ((label.x - before.x) / widest) * 390 < (5 * (label.text.length + before.text.length)) / 2,
    );
    expect({ labels: rows.flatMap((row) => row.labels).length, covering }).toEqual({ labels: 119, covering: [] });
  });
});

describe('the rows of the strip', () => {
  it('hold every mark once, in log order, over more than one row', () => {
    const marks = stripMarks(workingSession(times(60, 10 * MIN)));

    const rows = layoutStrip(marks);

    expect({ wrapped: rows.length > 1, keys: rows.flatMap((row) => row.marks.map((placed) => placed.mark.key)) }).toEqual({ wrapped: true, keys: marks.map((mark) => mark.key) });
  });

  it('are none for no marks', () => {
    expect(layoutStrip([])).toEqual([]);
  });

  it('are one row of one mark for one request', () => {
    expect(layoutOf(session([start()])).map((row) => row.marks.length)).toEqual([1]);
  });
});

describe('what a mark says', () => {
  // A time is shown in the machine's zone (fullTimestamps.test.ts); pinned to UTC so the clock reads off the instant.
  beforeEach(() => {
    vi.stubEnv('TZ', 'UTC');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** The second request comes 9 minutes after the first, 2 minutes after a 7-minute break ended; the third a minute on. */
  const tips = (): string[] =>
    stripMarks(
      session([
        req('msg_1', T0, { write5m: CACHED }, 'end_turn'),
        humanPrompt(T0 + 7 * MIN),
        req('msg_2', T0 + 9 * MIN, { write5m: CACHED }),
        req('msg_3', T0 + 10 * MIN, { read: CACHED }),
      ]),
    ).map((mark) => markFacts(mark).toLowerCase());

  // The facts are what the chart's values table prints in Accessible, so the count is in full (spec
  // ui-declutter-and-cache-actions Behaviour 10). In UTC the second request's clock time is 10:09; Behaviour 4 of that
  // spec allows seconds on a session page and does not ask for them here.
  const facts: { fact: string; marker: RegExp }[] = [
    { fact: 'its time', marker: /\b10:09\b/ },
    { fact: 'its model', marker: /model-r/ },
    { fact: 'that it was cold', marker: /\bcold\b/ },
    { fact: 'the time since the request before it', marker: /\b9[ -]?min/ },
    { fact: 'the break it ended', marker: /\b7[ -]?min[a-z]*[^\n]*\bbreak\b|\bbreak\b[^\n]*\b7[ -]?min/ },
    { fact: 'its plain cause', marker: /cache timed out/ },
    { fact: 'its rewritten tokens', marker: /\b40,000\b/ },
  ];

  it.each(facts)('gives $fact', ({ marker }) => {
    expect(tips()[1]).toMatch(marker);
  });

  it('gives no break and no cause for a warm request inside a turn', () => {
    const tip = tips()[2] ?? '';

    expect({ warm: /\bwarm\b/.test(tip), break: /\bbreak\b/.test(tip), cause: tip.includes('cache timed out') }).toEqual({ warm: true, break: false, cause: false });
  });
});
