import { useState } from 'react';
import { firstClient, isWarmAt, type Client } from '../../core/continue';
import { isColdAt, type LiveCard } from '../../core/live';
import { tokenTotal } from '../../core/sessions';
import type { SessionSummary } from '../../server/app';
import { useContinue, useSessions } from '../api/history';
import { useLive } from '../api/live';
import { Capped } from '../components/Capped';
import { Icon } from '../components/Icon';
import { RowReopen } from '../components/Reopen';
import { StateChip } from '../components/StateChip';
import { useClient } from '../lib/client';
import { useNow } from '../lib/useNow';
import { NoLogs } from '../components/NoLogs';
import { RewriteTotalsTable } from '../components/RewriteTotalsTable';
import { CostCell, TokenCell } from '../components/Figure';
import { CostsNote } from '../components/CostsNote';
import { SessionNameCell } from '../components/SessionNameCell';
import { SessionCost } from '../components/SessionTips';
import { routeFragment } from '../lib/route';
import { markedName } from '../../core/marks';
import { costTotal, formatDayTime, priced, sessionName } from '../../core/wording';

const ROW_LIMIT = 50;

type SortKey = 'name' | 'project' | 'lastTs' | 'requestCount' | 'cost' | 'tokens';

/** A column with no key is not sortable. */
const COLUMNS: { key?: SortKey; label: string; numeric?: boolean }[] = [
  { key: 'name', label: 'Session' },
  { key: 'project', label: 'Project' },
  { label: 'State' },
  { key: 'lastTs', label: 'Last active', numeric: true },
  { key: 'requestCount', label: 'Requests', numeric: true },
  { key: 'tokens', label: 'Tokens', numeric: true },
  { key: 'cost', label: 'Cost', numeric: true },
  { label: 'Reopen' },
];

/** null: a session with no request of its own sorts after every dated one, in either direction (Failure 55). */
function sortValue(s: SessionSummary, key: SortKey): number | string | null {
  if (key === 'name') return markedName(s);
  if (key === 'cost') return s.cost.point;
  if (key === 'lastTs') return s.lastTs ?? null;
  return key === 'tokens' ? tokenTotal(s.inputs.tokens) : s[key];
}

interface RowProps {
  session: SessionSummary;
  client: Client;
  /** The session's live card, when it is running. */
  card: LiveCard | undefined;
  now: number;
}

/** Working and the end of a running session's window come from its live card, which is newer than the list. */
function Row({ session: s, client, card, now }: RowProps) {
  const isWorking = card?.state === 'working' && !isColdAt(card, now);
  const expiresAt = card?.expiresAt ?? s.coldSince;
  const lastTs = card?.lastTs ?? s.lastTs;
  return (
    <tr>
      <SessionNameCell session={s} />
      <td data-label="Project">{s.project}</td>
      <td data-label="State">{expiresAt === null ? '-' : <StateChip state={isWorking ? 'working' : isWarmAt({ expiresAt }, now) ? 'waiting' : 'cold'} />}</td>
      <td className="num" data-label="Last active">{lastTs === undefined ? 'no requests' : formatDayTime(lastTs)}</td>
      <td className="num" data-label="Requests">{s.requestCount}</td>
      <td className="num" data-label="Tokens">
        <TokenCell n={tokenTotal(s.inputs.tokens)} />
      </td>
      <td className="num" data-label="Cost">
        <SessionCost session={s} />
      </td>
      <td data-label="Reopen">{!isWorking && <RowReopen id={s.id} name={sessionName(s)} client={client} />}</td>
    </tr>
  );
}

export function Sessions() {
  const { data, isPending, error } = useSessions();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'cost', desc: true });
  const continued = useContinue();
  const [client] = useClient(firstClient(continued.data?.sessions ?? []));
  const live = useLive();
  const now = useNow();

  if (isPending) return <section className="panel"><p role="status">Loading sessions...</p></section>;
  if (error) return <section className="panel"><p role="alert">Could not load sessions: {error.message}</p></section>;
  if (!data.found) return <section className="panel"><NoLogs logDir={data.logDir} /></section>;

  if (data.sessions.length === 0) {
    return (
      <section className="panel">
        <p className="empty" role="status">
          No sessions in the log folder yet. A session appears here once Claude Code has run one; the <a href={routeFragment({ name: 'guide', section: 'first-visit' })}>Guide</a> shows what to do first.
        </p>
      </section>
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
    <>
      <CostsNote />
      <section className="panel">
        <p>All past sessions.</p>
        <Capped items={rows} cap={ROW_LIMIT}>
          {(shown) => (
            <div className="scroll">
              <table className="sortable">
                <thead>
                  <tr>
                    {COLUMNS.map(({ key, label, numeric }) => (
                      <th key={label} className={numeric ? 'num' : undefined} aria-sort={key && (sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none')}>
                        {key ? (
                          <button type="button" className="quiet" onClick={() => setSort({ key, desc: sort.key === key ? !sort.desc : true })}>
                            {label}
                            {sort.key === key && (
                              <>
                                {' '}
                                <Icon name={sort.desc ? 'arrow-down' : 'arrow-up'} />
                              </>
                            )}
                          </button>
                        ) : (
                          label
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <Row key={s.id} session={s} client={client} card={live.data?.cards.find((c) => c.sessionId === s.id)} now={now} />
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5}>Total</td>
                    <td className="num" data-label="Tokens">
                      <TokenCell n={tokenTotal(data.totals.inputs.tokens)} />
                    </td>
                    <td className="num" data-label="Cost">
                      <CostCell tokens={tokenTotal(data.totals.inputs.tokens)} cost={priced(costTotal(data.totals.cost, data.totals.inputs)).cost} />
                      {data.totals.unpriced > 0 && <span className="warn"> - {data.totals.unpriced} requests have no price and are left out</span>}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Capped>
      </section>
      <RewriteTotalsTable totals={data.totals.rewrites} />
    </>
  );
}
