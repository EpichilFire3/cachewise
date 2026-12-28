import { useState } from 'react';
import { tokenTotal } from '../../core/sessions';
import type { SessionSummary } from '../../server/app';
import { useSessions } from '../api/history';
import { Capped } from '../components/Capped';
import { NoLogs } from '../components/NoLogs';
import { RewriteTotalsTable } from '../components/RewriteTotalsTable';
import { Column } from '../components/Column';
import { Tip } from '../components/Tip';
import { SessionNameCell } from '../components/SessionNameCell';
import { SessionCost } from '../components/SessionTips';
import { TipRow } from '../components/TipRow';
import { costTip, formatTokens, projectTip, tokensTip } from '../lib/format';
import { routeFragment } from '../lib/route';
import { markedName } from '../../core/marks';
import { costTotal, formatTime, totalStatement } from '../../core/wording';

const ROW_LIMIT = 50;

type SortKey = 'name' | 'project' | 'startTs' | 'requestCount' | 'cost' | 'tokens' | 'subagentCount';

const COLUMNS: { key: SortKey; label: string; numeric?: boolean }[] = [
  { key: 'name', label: 'Session' },
  { key: 'project', label: 'Project' },
  { key: 'startTs', label: 'Started', numeric: true },
  { key: 'requestCount', label: 'Requests', numeric: true },
  { key: 'tokens', label: 'Tokens', numeric: true },
  { key: 'cost', label: 'Cost at API prices', numeric: true },
  { key: 'subagentCount', label: 'Subagent runs', numeric: true },
];

/** null: a session with no start sorts after every dated one, in either direction (Failure 55). */
function sortValue(s: SessionSummary, key: SortKey): number | string | null {
  if (key === 'name') return markedName(s);
  if (key === 'cost') return s.cost.point;
  return key === 'tokens' ? tokenTotal(s.inputs.tokens) : s[key];
}

export function Sessions({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, isPending, error } = useSessions();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'cost', desc: true });

  if (isPending) return <Column title="All sessions"><section className="panel"><p role="status">Loading sessions...</p></section></Column>;
  if (error) return <Column title="All sessions"><section className="panel"><p role="alert">Could not load sessions: {error.message}</p></section></Column>;
  if (!data.found) return <Column title="All sessions"><section className="panel"><NoLogs logDir={data.logDir} /></section></Column>;

  if (data.sessions.length === 0) {
    return (
      <Column title="All sessions">
        <section className="panel">
          <p className="empty" role="status">
            No sessions in the log folder yet. A session appears here once Claude Code has run one; the <a href={routeFragment({ name: 'guide', section: 'first-visit' })}>Guide</a> shows what to do first.
          </p>
        </section>
      </Column>
    );
  }

  const rows = [...data.sessions].sort((a, b) => {
    const [x, y] = [sortValue(a, sort.key), sortValue(b, sort.key)];
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return (x < y ? -1 : 1) * (sort.desc ? -1 : 1);
  });

  return (
    <Column title="All sessions">
      <section className="panel">
        <p>
          Every session in the log folder, whether or not it made a request of its own. <a href={routeFragment({ name: 'continue' })}>Continue</a> has the ones you can pick up again.
        </p>
        <Capped items={rows} cap={ROW_LIMIT}>
          {(shown) => (
            <div className="scroll">
              <table className="sortable">
                <thead>
                  <tr>
                    {COLUMNS.map((c) => (
                      <th key={c.key} className={c.numeric ? 'num' : undefined} aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                        <button type="button" className="quiet" onClick={() => setSort({ key: c.key, desc: sort.key === c.key ? !sort.desc : true })}>
                          {c.label}
                          {sort.key === c.key && <span aria-hidden="true"> {sort.desc ? '↓' : '↑'}</span>}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <TipRow cols={COLUMNS.length} key={s.id}>
                      <SessionNameCell session={s} onOpen={onOpen} />
                      <td data-label="Project">
                        <Tip tip={projectTip(s)}>{s.project}</Tip>
                      </td>
                      <td className="num" data-label="Started">
                        {s.startTs === null ? (
                          <Tip tip="no entry of this session's log carries a timestamp">no requests</Tip>
                        ) : (
                          <Tip tip={s.requestCount > 0 ? 'first request of the session' : 'first entry of the session: it has no request'}>{formatTime(s.startTs)}</Tip>
                        )}
                      </td>
                      <td className="num" data-label="Requests">
                        <Tip tip="distinct message ids in the session file, subagent runs not included">{s.requestCount}</Tip>
                      </td>
                      <td className="num" data-label="Tokens">
                        <Tip tip={tokensTip(s.inputs.tokens)}>{formatTokens(tokenTotal(s.inputs.tokens))}</Tip>
                      </td>
                      <td className="num" data-label="Cost at API prices">
                        <SessionCost session={s} />
                      </td>
                      <td className="num" data-label="Subagent runs">
                        <Tip tip="subagent run files stored under this session">{s.subagentCount}</Tip>
                      </td>
                    </TipRow>
                  ))}
                </tbody>
                <tfoot>
                  <TipRow cols={COLUMNS.length}>
                    <td colSpan={4}>Total</td>
                    <td className="num" data-label="Tokens">
                      <Tip tip={tokensTip(data.totals.inputs.tokens)}>{formatTokens(tokenTotal(data.totals.inputs.tokens))}</Tip>
                    </td>
                    <td className="num" data-label="Cost at API prices">
                      <Tip tip={costTip('sum of all the session costs', data.totals.inputs)}>{totalStatement(costTotal(data.totals.cost, data.totals.inputs), { form: 'short' })}</Tip>
                      {data.totals.unpriced > 0 && (
                        <span className="warn">
                          {' '}
                          - <Tip tip="requests whose model has no price-file entry, left out of the cost">{data.totals.unpriced}</Tip> requests have no price and are left out
                        </span>
                      )}
                    </td>
                    <td />
                  </TipRow>
                </tfoot>
              </table>
            </div>
          )}
        </Capped>
      </section>
      <RewriteTotalsTable totals={data.totals.rewrites} />
    </Column>
  );
}
