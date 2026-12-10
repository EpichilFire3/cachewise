import { useState } from 'react';
import type { SessionSummary } from '../../server/app';
import { useSessions } from '../api/history';
import { NoLogs } from '../components/NoLogs';
import { Tip } from '../components/Tip';
import { formatMoney, formatTime } from '../lib/format';

type SortKey = 'project' | 'startTs' | 'requestCount' | 'cost';

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'project', label: 'Project' },
  { key: 'startTs', label: 'Started' },
  { key: 'requestCount', label: 'Requests' },
  { key: 'cost', label: 'Actual cost' },
];

const sortValue = (s: SessionSummary, key: SortKey): number | string => (key === 'cost' ? s.cost.point : s[key]);

export function Sessions({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, isPending, error } = useSessions();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'cost', desc: true });

  if (isPending) return <p>Loading sessions...</p>;
  if (error) return <p role="alert">Could not load sessions: {error.message}</p>;
  if (!data.found) return <NoLogs logDir={data.logDir} />;

  const rows = [...data.sessions].sort((a, b) => {
    const [x, y] = [sortValue(a, sort.key), sortValue(b, sort.key)];
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.desc ? -1 : 1);
  });

  return (
    <section>
      <h1>Sessions</h1>
      <table>
        <thead>
          <tr>
            {COLUMNS.map((c) => (
              <th key={c.key} aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                <button type="button" onClick={() => setSort({ key: c.key, desc: sort.key === c.key ? !sort.desc : true })}>
                  {c.label}
                </button>
              </th>
            ))}
            <th>Subagent runs</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td>
                <button type="button" className="link" onClick={() => onOpen(s.id)}>
                  {s.project}
                </button>
              </td>
              <td>
                <Tip tip={`first request of session ${s.id}`}>{formatTime(s.startTs)}</Tip>
              </td>
              <td className="num">
                <Tip tip="distinct message ids in the session file, subagent runs not included">{s.requestCount}</Tip>
              </td>
              <td className="num">
                <Tip
                  tip={`session ${formatMoney(s.ownCost)} plus ${s.subagentCount} subagent runs\nprice file checked ${s.checkedDates.join(', ') || 'n/a'}${s.unpriced ? `\n${s.unpriced} requests have no price and are left out` : ''}`}
                >
                  {formatMoney(s.cost)}
                </Tip>
                {s.unpriced > 0 && <span className="warn"> - {s.unpriced} no price</span>}
              </td>
              <td className="num">{s.subagentCount}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={3}>Total</td>
            <td className="num">
              <Tip tip="sum of the session costs above, price-less requests left out">{formatMoney(data.totals.cost)}</Tip>
              {data.totals.unpriced > 0 && <span className="warn"> - {data.totals.unpriced} requests have no price and are left out</span>}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
