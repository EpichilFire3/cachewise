import { computeWarmth, isColdAt, isEnding, pendingFuse, type LiveCard as Card } from '../../core/live';
import { firstClient } from '../../core/continue';
import { WINDOW_MS } from '../../core/keepWarm';
import { leadSentence } from '../../core/liveSentence';
import { formatCountdown, formatDuration, formatHourMinute, sessionName, WINDOW_NAMES } from '../../core/wording';
import { useId, type CSSProperties } from 'react';
import { useContinue } from '../api/history';
import { useCancelNotify } from '../api/live';
import { useClient } from '../lib/client';
import { useNow } from '../lib/useNow';
import { CostBreakdown } from './CostBreakdown';
import { Statement } from './Figure';
import { Fuse } from './Fuse';
import { Icon } from './Icon';
import { Reopen } from './Reopen';
import { StateChip } from './StateChip';

interface LiveCardProps {
  card: Card;
}

/** The card's one sentence, with the cost inside it. */
function Lead({ card, now }: { card: Card; now: number }) {
  const { before, figure, after } = leadSentence(card, now);
  return (
    <p className="lead">
      {before}
      {figure && <Statement {...figure} />}
      {after}
    </p>
  );
}

/** How much of the window is left, with the window's length at its end. It is read, not operated, so it takes no focus. */
function WarmthMeter({ card, now }: { card: Card; now: number }) {
  const id = useId();
  const share = computeWarmth(card.lastTs, card.expiresAt, now);
  const percent = Math.round(share * 100);
  const reading = `${percent}% of the ${WINDOW_NAMES[card.window]} left; expires at ${formatHourMinute(card.expiresAt)}`;
  return (
    <div className="meter-row">
      <div className="meter" role="meter" aria-labelledby={id} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={reading} style={{ '--warmth': share } as CSSProperties} />
      <small id={id}>{formatDuration(WINDOW_MS[card.window])}</small>
    </div>
  );
}

export function LiveCard({ card }: LiveCardProps) {
  const now = useNow();
  const cancel = useCancelNotify();
  // Every card reads the one Continue query, which names the client to start with before the person chooses; until then there is none to shape Reopen by.
  const { data, error } = useContinue();
  const [client] = useClient(data ? firstClient(data.sessions) : null);
  const state = isColdAt(card, now) ? 'cold' : card.state;
  const fuse = pendingFuse(card, now);

  return (
    <article className="card live-card">
      <h2>{sessionName(card)}</h2>
      <div className="live-head">
        <span className="project-chip">
          <Icon name="folder" /> {card.project}
        </span>
        <StateChip state={state} isEnding={isEnding(card, now)} />
        {state === 'waiting' && (
          <span className="countdown">
            <Icon name="clock" label="Time left" /> {formatCountdown(card.expiresAt - now)}
          </span>
        )}
      </div>
      {state === 'waiting' && <WarmthMeter card={card} now={now} />}
      <Lead card={card} now={now} />
      {fuse && (
        <Fuse
          share={fuse.share}
          text={
            <>
              <Icon name="bell" /> Warning at {formatHourMinute(fuse.due)}
            </>
          }
        >
          {' '}
          <button type="button" aria-label="Cancel notify" onClick={() => cancel.mutate(card.sessionId)} disabled={cancel.isPending}>
            Cancel
          </button>
        </Fuse>
      )}
      {state !== 'working' && client && <Reopen id={card.sessionId} name={sessionName(card)} ownName={data?.sessions.find((s) => s.id === card.sessionId)?.marks?.name} projectPath={card.projectPath} client={client} isPrimary={state === 'cold'} />}
      {state !== 'working' && !client && error && <p role="alert">Could not load sessions: {error.message}</p>}
      <CostBreakdown card={card} state={state} now={now} />
    </article>
  );
}
