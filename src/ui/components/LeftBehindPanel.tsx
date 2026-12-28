import type { LeftBehind, LeftBehindRow } from '../../core/leftBehind';
import { formatDuration } from '../../core/wording';
import { routeFragment } from '../lib/route';
import { Count, CountCell } from './Figure';

function KindRow({ kind, count, tokens, heldMs }: LeftBehindRow & { kind: string }) {
  return (
    <tr>
      <td data-label="Kind">{kind}</td>
      <td className="num" data-label="Count">{count}</td>
      <td className="num" data-label="Tokens left cached">
        <CountCell n={tokens} />
      </td>
      <td className="num" data-label="Held unused">{formatDuration(heldMs)}</td>
    </tr>
  );
}

/** The cache held, unread, after finished conversations (spec Behaviour 63, Failure 9). */
export function LeftBehindPanel({ leftBehind }: { leftBehind: LeftBehind }) {
  const { ended, summaries, total } = leftBehind;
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
                <KindRow kind="Sessions ended" {...ended} />
                <KindRow kind="Summaries" {...summaries} />
              </tbody>
              <tfoot>
                <KindRow kind="Total" {...total} />
              </tfoot>
            </table>
          </div>
        </>
      )}
      <p>Not on your bill: it is provider memory held for nobody.</p>
      <a href={routeFragment({ name: 'concept', scene: 'flush' })}>See the flush idea</a>
    </section>
  );
}
