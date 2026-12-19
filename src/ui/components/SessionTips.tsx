import { costTotal, sessionName, totalStatement, unpricedTokens, type Named } from '../../core/wording';
import type { SessionSummary } from '../../server/app';
import { costTip, nameTip } from '../lib/format';
import { Icon } from './Icon';
import { Tip } from './Tip';

/** The info icon whose popover says where a session's name came from; nothing when the name needs no explaining. */
export function NameTip({ session }: { session: Named & Parameters<typeof nameTip>[0] }) {
  const tip = nameTip(session);
  return tip ? (
    <Tip tip={tip} of={sessionName(session)}>
      <Icon name="info" label="about this session's name" />
    </Tip>
  ) : null;
}

/** A session's cost with its roll-up in a popover, and a warning after it when some requests had no price. */
export function SessionCost({ session: s }: { session: SessionSummary }) {
  const own = costTotal(s.ownCost, s.inputs.own);
  return (
    <>
      <Tip tip={costTip(`session ${totalStatement(own)}${unpricedTokens(own)} plus ${s.subagentCount} subagent runs`, s.inputs)}>
        {totalStatement(costTotal(s.cost, s.inputs), { form: 'short' })}
      </Tip>
      {s.unpriced > 0 && (
        <span className="warn">
          {' '}
          - <Tip tip="requests whose model has no price-file entry, left out of the cost">{s.unpriced}</Tip> no price
        </span>
      )}
    </>
  );
}
