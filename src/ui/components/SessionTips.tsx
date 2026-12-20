import { markedName } from '../../core/marks';
import { costTotal, totalStatement, unpricedTokens, type Named } from '../../core/wording';
import type { SessionSummary } from '../../server/app';
import { costTip, nameTip } from '../lib/format';
import { Icon } from './Icon';
import { Tip } from './Tip';

/** The info icon whose popover says where a session's name came from; nothing when the name needs no explaining. */
export function NameTip({ session }: { session: Named & Parameters<typeof nameTip>[0] }) {
  const tip = nameTip(session);
  return tip ? (
    <Tip tip={tip} of={markedName(session)}>
      <Icon name="info" label="about this session's name" />
    </Tip>
  ) : null;
}

/** A session's cost with its roll-up in a popover, and a warning after it when some requests had no price; the plain form is for a sentence, the short one for a cell. */
export function SessionCost({ session: s, form = 'short' }: { session: SessionSummary; form?: 'plain' | 'short' }) {
  const own = costTotal(s.ownCost, s.inputs.own);
  const total = costTotal(s.cost, s.inputs);
  return (
    <>
      <Tip tip={costTip(`session ${totalStatement(own)}${unpricedTokens(own)} plus ${s.subagentCount} subagent runs`, s.inputs)}>{totalStatement(total, { form })}</Tip>
      {form === 'plain' && unpricedTokens(total)}
      {s.unpriced > 0 && (
        <span className="warn">
          {' '}
          - <Tip tip="requests whose model has no price-file entry, left out of the cost">{s.unpriced}</Tip> no price
        </span>
      )}
    </>
  );
}
