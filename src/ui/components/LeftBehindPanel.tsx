import type { LeftBehind } from '../../core/leftBehind';
import { formatDuration } from '../../core/wording';
import { routeFragment } from '../lib/route';
import { Count, CountCell } from './Figure';

/** The cache held, unread, after finished conversations (spec Behaviour 63, Failure 9). */
export function LeftBehindPanel({ leftBehind }: { leftBehind: LeftBehind }) {
  const { ended, summaries, total } = leftBehind;
  const rows = [
    { kind: 'Sessions ended', ...ended },
    { kind: 'Summaries', ...summaries },
    { kind: 'Total', ...total },
  ];
  return (
    <section className="panel">
      <h2>Cache left behind</h2>
      {ended.count === 0 ? (
        <p className="empty">No finished session yet.</p>
      ) : (
        <>
          <p>
            Deleting the cache when a session is archived would have freed <Count n={ended.tokens} />, held unused for {formatDuration(ended.heldMs)} in total.
          </p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Kind</th>
                  <th className="num">Count</th>
                  <th className="num">Tokens left cached</th>
                  <th className="num">Held unused</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.kind}>
                    <td data-label="Kind">{r.kind}</td>
                    <td className="num" data-label="Count">{r.count}</td>
                    <td className="num" data-label="Tokens left cached">
                      <CountCell n={r.tokens} />
                    </td>
                    <td className="num" data-label="Held unused">{formatDuration(r.heldMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p>Not on your bill: it is provider memory held for nobody.</p>
      <a href={routeFragment({ name: 'concept', scene: 'flush' })}>See the flush idea</a>
    </section>
  );
}
