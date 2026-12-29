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
import { useIsNarrow } from '../lib/useIsNarrow';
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

/** A column with no key is not sortable. The narrow layout in styles.css finds the cells by their place here. */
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

/** The order each column takes from "Sort by": names A to Z, the newest and the largest first (Behaviour 92). */
const isDescFirst = (key: SortKey): boolean => key !== 'name' && key !== 'project';

/** A running session's live card is newer than the list: the cell shows this time and the column sorts by it. */
const lastTsOf = (s: SessionSummary, card: LiveCard | undefined): number | undefined => card?.lastTs ?? s.lastTs;

/** null: a session with no request of its own sorts after every dated one, in either direction (Failure 55). */
function sortValue(s: SessionSummary, key: SortKey, card: LiveCard | undefined): number | string | null {
  if (key === 'name') return markedName(s);
  if (key === 'cost') return s.cost.point;
  if (key === 'lastTs') return lastTsOf(s, card) ?? null;
  return key === 'tokens' ? tokenTotal(s.inputs.tokens) : s[key];
}

interface RowProps {
  session: SessionSummary;
  /** null: not known yet, so there is no form to shape Reopen by. */
  client: Client | null;
  /** The session's live card, when it is running. */
  card: LiveCard | undefined;
  now: number;
}

/** Working and the end of a running session's window come from its live card, which is newer than the list. */
function Row({ session: s, client, card, now }: RowProps) {
  const isWorking = card?.state === 'working' && !isColdAt(card, now);
  const expiresAt = card?.expiresAt ?? s.coldSince;
  const lastTs = lastTsOf(s, card);
  return (
    <tr>
      <SessionNameCell session={s} />
      <td data-label="Project">{s.project}</td>
      <td data-label="State">{expiresAt === null ? '-' : <StateChip state={isWorking ? 'working' : isWarmAt({ expiresAt }, now) ? 'waiting' : 'cold'} />}</td>
      <td className="num" data-label="Last active">{lastTs === undefined ? 'no requests' : formatDayTime(lastTs)}</td>
      <td className="num" data-label="Requests" data-unit={s.requestCount === 1 ? 'request' : 'requests'}>{s.requestCount}</td>
      <td className="num" data-label="Tokens">
        <TokenCell n={tokenTotal(s.inputs.tokens)} />
      </td>
      <td className="num" data-label="Cost">
        <SessionCost session={s} />
      </td>
      <td data-label="Reopen">{!isWorking && client && <RowReopen id={s.id} name={sessionName(s)} ownName={s.marks?.name} client={client} />}</td>
    </tr>
  );
}

export function Sessions() {
  const { data, isPending, error } = useSessions();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'cost', desc: true });
  const continued = useContinue();
  // Until the person chooses, the Continue query names the client to start with.
  const [client] = useClient(continued.data ? firstClient(continued.data.sessions) : null);
  const live = useLive();
  const now = useNow();
  const isNarrow = useIsNarrow();

  if (isPending) return <section className="panel"><p role="status">Loading sessions...</p></section>;
  if (error) return <section className="panel"><p role="alert">Could not load sessions: {error.message}</p></section>;
  if (!data.found) return <section className="panel"><NoLogs logDir={data.logDir} /></section>;

  if (data.sessions.length === 0) {
    return (
      <section className="panel">
        <p className="empty" role="status">
          No sessions in the log folder yet. A session appears here once Claude Code has run one; the <a href={routeFragment({ name: 'guide', section: 'actions' })}>Guide</a> shows what you can do.
        </p>
      </section>
    );
  }

  const cardOf = (id: string): LiveCard | undefined => live.data?.cards.find((c) => c.sessionId === id);
  // "Sort by" shows only the column, so where it stands in for the headers the direction is that column's own.
  const isDesc = isNarrow ? isDescFirst(sort.key) : sort.desc;
  const rows = [...data.sessions].sort((a, b) => {
    const [x, y] = [sortValue(a, sort.key, cardOf(a.id)), sortValue(b, sort.key, cardOf(b.id))];
    if (x === y) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    const order = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : x < y ? -1 : 1;
    return order * (isDesc ? -1 : 1);
  });

  return (
    <>
      <CostsNote />
      <section className="panel">
        <p>All past sessions.</p>
        {!client && continued.error && <p role="alert">Could not load sessions: {continued.error.message}</p>}
        <label className="sort-by">
          Sort by
          <select value={sort.key} onChange={(e) => setSort({ key: e.target.value as SortKey, desc: isDescFirst(e.target.value as SortKey) })}>
            {COLUMNS.map(({ key, label }) => key && <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <Capped items={rows} cap={ROW_LIMIT}>
          {(shown) => (
            <div className="scroll">
              <table className="sessions">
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
                    <Row key={s.id} session={s} client={client} card={cardOf(s.id)} now={now} />
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td />
                    <td />
                    <td />
                    <td />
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
