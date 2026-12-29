import { useState, type ReactNode } from 'react';
import type { CompactionCallEntry } from '../../core/compactionCalls';
import { tokenTotal, type RequestView } from '../../core/sessions';
import { markKey, type StripMark } from '../../core/turnStrip';
import { causeLabel, estimate, formatDaySeconds, formatDayTime, formatDuration, fullDollars, NOT_IN_LOG, WINDOW_LENGTHS } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { requestRowId } from '../lib/route';
import { CompactionCallCell } from './CompactionCallCell';
import { CopyRewrite } from './CopyRewrite';
import { Cue } from './Cue';
import { CostCell, TokenCell } from './Figure';
import { Icon } from './Icon';
import { StateChip } from './StateChip';

const PAGE_SIZE = 25;

const FILTERS = [
  { id: 'reReads', label: 'Re-reads', keeps: (m: StripMark) => m.request.rewrite !== null },
  { id: 'breaks', label: 'Breaks', keeps: (m: StripMark) => m.breakGap !== null },
  { id: 'all', label: 'All', keeps: () => true },
] as const;
type Filter = (typeof FILTERS)[number]['id'];

const rowsUnder = (marks: StripMark[], filter: Filter): StripMark[] => marks.filter(FILTERS.find((f) => f.id === filter)!.keeps).sort((a, b) => a.request.ts - b.request.ts);

const TECHNICAL: { label: string; numeric?: boolean; cell: (r: RequestView, isExact: boolean) => ReactNode }[] = [
  { label: 'Exact time', cell: (r) => formatDaySeconds(r.ts) },
  { label: 'Model', cell: (r) => r.model },
  { label: 'Gap', numeric: true, cell: (r) => (r.gapMs === null ? '-' : formatDuration(r.gapMs)) },
  { label: 'Stop', cell: (r) => r.stop },
  { label: 'Cache window', cell: (r) => (r.isWindowRecorded ? WINDOW_LENGTHS[r.window] : NOT_IN_LOG) },
  { label: 'Input', numeric: true, cell: (r) => <TokenCell n={r.tokens.input} /> },
  { label: 'Read', numeric: true, cell: (r) => <TokenCell n={r.tokens.read} /> },
  { label: 'Written, 5-minute', numeric: true, cell: (r) => <TokenCell n={r.tokens.write5m} /> },
  { label: 'Written, 1-hour', numeric: true, cell: (r) => <TokenCell n={r.tokens.write1h} /> },
  { label: 'Written, unsplit', numeric: true, cell: (r) => <TokenCell n={r.tokens.writeUnsplit} /> },
  { label: 'Output', numeric: true, cell: (r) => <TokenCell n={r.tokens.output} /> },
  { label: 'Tokens re-read', numeric: true, cell: (r) => (r.rewrite ? <TokenCell n={r.rewrite.tokens} /> : '-') },
  { label: 'Extra cost', numeric: true, cell: (r, isExact) => (r.rewrite?.extra ? (isExact ? fullDollars(r.rewrite.extra) : estimate(r.rewrite.extra.point)) : '-') },
  { label: 'Message id', cell: (r) => r.messageId ?? NOT_IN_LOG },
  { label: 'Request id', cell: (r) => r.requestId ?? NOT_IN_LOG },
  { label: 'Claude Code version', cell: (r) => r.version ?? NOT_IN_LOG },
];

function State({ badge }: { badge: RequestView['badge'] }) {
  if (badge !== 'uncached') return <StateChip state={badge === 'warm' ? 'waiting' : 'cold'} />;
  return (
    <span className="badge uncached">
      <Cue kind="uncached" /> uncached
    </span>
  );
}

interface RequestsTableProps {
  /** One conversation's requests in log order (core/turnStrip stripMarks). */
  marks: StripMark[];
  calls: CompactionCallEntry[];
  /** The request a press on the turn strip named; given for the session's own conversation, whose rows alone carry ids. */
  target?: { key: string } | null;
}

/** One conversation's requests, 25 to a page under a header that stays in view; it opens on the re-reads, or on all requests when there is none. */
export function RequestsTable({ marks, calls, target }: RequestsTableProps) {
  const isExact = useDisplayMode() === 'accessible';
  const [filter, setFilter] = useState<Filter>(() => (marks.some((m) => m.request.rewrite) ? 'reReads' : 'all'));
  const [page, setPage] = useState(0);
  const [isTechnical, setTechnical] = useState(false);
  const [reached, setReached] = useState(target);
  if (target !== reached) {
    setReached(target);
    if (target) {
      const isListed = rowsUnder(marks, filter).some((m) => m.key === target.key);
      const next = isListed ? filter : 'all';
      setFilter(next);
      setPage(Math.floor(rowsUnder(marks, next).findIndex((m) => m.key === target.key) / PAGE_SIZE));
    }
  }
  const rows = rowsUnder(marks, filter);
  // Under Re-reads the two figure columns hold what was re-read, so the rows add up to the page's lead (Behaviour 94).
  const isReReads = filter === 'reReads';
  const [tokensHead, costHead] = isReReads ? ['Tokens re-read', 'Extra cost'] : ['Tokens', 'Cost'];
  const technical = isTechnical ? TECHNICAL.filter((c) => !isReReads || (c.label !== tokensHead && c.label !== costHead)) : [];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const before = new Map(marks.slice(1).map((m, i) => [m.key, marks[i]?.request]));
  // A call shares the row of the re-read its compaction caused; one that caused none has no row to sit on.
  const rowed = new Set(marks.flatMap((m) => (m.request.rewrite?.cause === 'compaction' ? [m.request.ts] : [])));
  const unrowed = calls.filter((c) => c.requestTs === null || !rowed.has(c.requestTs));

  const unrowedLines = unrowed.map((c) => (
    <p key={c.ts}>
      Compaction at {formatDayTime(c.ts)}:
      <CompactionCallCell call={c.call} />
    </p>
  ));
  // With no request there is nothing to filter or list, and no toggle to show these lines by.
  if (marks.length === 0) return <>{unrowedLines}</>;

  return (
    <>
      <div className="toolbar">
        <div className="chips" role="group" aria-label="Show requests">
          {FILTERS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => {
                setFilter(id);
                setPage(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="toggle">
          <input type="checkbox" role="switch" checked={isTechnical} onChange={(e) => setTechnical(e.target.checked)} />
          Show technical columns
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="empty" role="status">
          No request under this filter. All shows every request.
        </p>
      ) : (
        <div className="scroll requests-scroll" tabIndex={0} role="region" aria-label="Requests table">
          <table className="requests">
            <thead>
              <tr>
                <th>Time</th>
                <th>State</th>
                <th>Break</th>
                <th className="num">{tokensHead}</th>
                <th className="num">{costHead}</th>
                <th>Why re-read</th>
                {technical.map((c) => <th key={c.label} className={c.numeric ? 'num' : undefined}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE).map((mark) => {
                const { request: r, breakGap, key } = mark;
                const prior = before.get(key);
                const call = r.rewrite?.cause === 'compaction' ? calls.find((c) => c.requestTs === r.ts)?.call : undefined;
                const shownTokens = isReReads && r.rewrite ? r.rewrite.tokens : tokenTotal(r.tokens);
                return (
                  <tr
                    key={key}
                    id={target === undefined ? undefined : requestRowId(markKey(mark.segment, r.logIndex))}
                    tabIndex={target === undefined ? undefined : -1}
                    className={target?.key === key ? 'row-target' : undefined}
                  >
                    <td data-label="Time">{formatDayTime(r.ts)}</td>
                    <td data-label="State">
                      <State badge={r.badge} />
                    </td>
                    <td className={breakGap?.end != null ? undefined : 'none'} data-label="Break">
                      {breakGap?.end != null ? formatDuration(breakGap.end - breakGap.start) : '-'}
                    </td>
                    <td className="num" data-label={tokensHead}>
                      <TokenCell n={shownTokens} />
                    </td>
                    <td className="num" data-label={costHead}>
                      <CostCell tokens={shownTokens} cost={isReReads && r.rewrite ? r.rewrite.extra : r.cost} />
                    </td>
                    <td className={r.rewrite ? undefined : 'none'} data-label="Why re-read">
                      {r.rewrite ? (
                        <>
                          {causeLabel(r.rewrite)}
                          {isTechnical && r.rewrite.cause === 'compaction' && <CompactionCallCell call={call} />}
                          {prior && (
                            <span className="block">
                              <CopyRewrite before={prior} request={r} rewrite={r.rewrite} />
                            </span>
                          )}
                        </>
                      ) : (
                        '-'
                      )}
                    </td>
                    {technical.map((c) => <td key={c.label} className={c.numeric ? 'num' : undefined} data-label={c.label}>{c.cell(r, isExact)}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="pager" aria-label="Pages of requests">
          <button type="button" className="with-icon" disabled={at === 0} onClick={() => setPage(at - 1)}>
            <Icon name="chevron-left" /> Previous
          </button>
          <span role="status">
            Page {at + 1} of {pages}
          </span>
          <button type="button" className="with-icon" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>
            Next <Icon name="chevron-right" />
          </button>
        </nav>
      )}
      {isTechnical && unrowedLines}
    </>
  );
}
