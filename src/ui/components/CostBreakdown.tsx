import { inputTotal, type LiveCard } from '../../core/live';
import { differs, missesLine, saysLine } from '../../core/statusLine';
import { formatCountdown, formatHourMinute } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { Capped } from './Capped';
import { CostCell, TokenCell } from './Figure';
import { RunName } from './RunName';

interface CostBreakdownProps {
  card: LiveCard;
  state: LiveCard['state'];
  now: number;
}

/** How many helper runs show before "Show all". */
const HELPERS_SHOWN = 3;

/** A card's cost arithmetic, one case per row (a model switch priced as the extra over a reply now), and its helper runs; absent when there is neither. Accessible opens it. */
export function CostBreakdown({ card, state, now }: CostBreakdownProps) {
  const isExact = useDisplayMode() === 'accessible';
  const { wake, statusLine } = card;
  const tokens = inputTotal(card.lastTokens);
  const rows =
    state === 'working'
      ? []
      : [
          { when: 'Reply now', cost: (state === 'cold' ? wake?.cold : wake?.now) ?? null },
          ...(state === 'waiting'
            ? [
                { when: `Reply after ${formatHourMinute(card.expiresAt)}`, cost: wake?.cold ?? null },
                { when: 'Switch model now', cost: wake?.penalty ?? null, isExtra: true },
              ]
            : []),
        ];
  const isDiffering = statusLine !== null && differs(statusLine, { window: card.window, expiresAt: card.expiresAt, isCold: state === 'cold' }, now);
  const says = isDiffering ? saysLine(statusLine, now) : null;
  // The runs with the most time left first.
  const runs = [...card.runs].sort((a, b) => b.expiresAt - a.expiresAt);
  const hasCosts = rows.length > 0 || says !== null;
  if (!hasCosts && runs.length === 0) return null;
  const misses = statusLine && missesLine(statusLine);

  return (
    <details open={isExact || undefined}>
      <summary>Cost breakdown</summary>
      <div className="details">
        {hasCosts && (
          <div className="scroll">
            <table className="keep">
              <thead>
                <tr>
                  <th>When</th>
                  <th className="num">Tokens</th>
                  <th className="num">Cost</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.when}>
                    <td data-label="When">{row.when}</td>
                    <td className="num" data-label="Tokens">
                      <TokenCell n={tokens} />
                    </td>
                    <td className="num" data-label="Cost">
                      <CostCell tokens={tokens} cost={row.cost} />
                      {'isExtra' in row && row.cost && ' extra'}
                    </td>
                  </tr>
                ))}
                {says && (
                  <tr>
                    <td className="warn" colSpan={3}>
                      {says}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        {runs.length > 0 && (
          <Capped items={runs} cap={HELPERS_SHOWN}>
            {(shown) => (
              <div className="scroll">
                <table className="keep">
                  <thead>
                    <tr>
                      <th>Helper</th>
                      <th className="num">Tokens</th>
                      <th>Cache</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((run) => (
                      <tr key={run.id}>
                        <td data-label="Helper">
                          <RunName task={run.task} />
                        </td>
                        <td className="num" data-label="Tokens">
                          <TokenCell n={run.tokens} isTrigger />
                        </td>
                        <td data-label="Cache">{run.expiresAt > now ? `${formatCountdown(run.expiresAt - now)} left` : 'Cold'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Capped>
        )}
        {misses && <small>Claude Code counts {misses}.</small>}
      </div>
    </details>
  );
}
