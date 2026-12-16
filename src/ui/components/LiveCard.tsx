import { computeWarmth, inputTotal, isColdAt, type LiveCard as Card, type WakeCosts } from '../../core/live';
import { tokenTotal } from '../../core/sessions';
import { differs, missesLine, saysLine } from '../../core/statusLine';
import type { CSSProperties } from 'react';
import { useCancelNotify } from '../api/live';
import { EXPOSURE_NOTE, forkTip, formatClock, formatCountdown, formatTokens, priceTip, runName, tokensTip } from '../lib/format';
import { formatDayTime, formatMoney, sessionName } from '../../core/wording';
import { useNow } from '../lib/useNow';
import { Details, DetailsButton } from './Details';
import { Tip } from './Tip';

interface LiveCardProps {
  card: Card;
}

const wakeTip = (what: string, wake: WakeCosts): string =>
  [
    `${what}: ${wake.tokens} input tokens (uncached input, reads and writes of the last request) x the prices below`,
    'output tokens are left out: they are unknown before the reply',
    priceTip(wake.model, wake.price),
  ].join('\n');

function Recommendation({ card, wake }: { card: Card; wake: WakeCosts }) {
  const r = card.recommendation;
  if (!r) return null;
  const tip = `P of a human prompt before expiry, given the time away so far: ${(r.probability * 100).toFixed(0)}%; threshold: ${(r.threshold * 100).toFixed(1)}% (read multiplier over write multiplier minus read multiplier)`;
  if (!r.advised) {
    return (
      <p>
        <Tip tip={`${tip}\nNo advice: the replay does not yet support it, or the history holds fewer than 30 non-busy away gaps. Waking costs about ${formatMoney(wake.cold, 2)}, ${formatMoney(wake.penalty, 2)} more than now.`}>
          <span className="badge">calculator only</span>
        </Tip>
      </p>
    );
  }
  return (
    <p className="advice">
      <Tip tip={tip}>
        {r.worthReturning
          ? `worth returning before ${formatClock(card.expiresAt)} (saves about ${formatMoney(wake.penalty, 2)})`
          : `fine to let it cool (waking costs about ${formatMoney(wake.cold, 2)})`}
      </Tip>
    </p>
  );
}

/** Claude Code's own reading of the cache, from the status line report, beside cachewise's countdown; it is marked when the two disagree. */
function ClaudeCodeSays({ card, now, isCold }: { card: Card; now: number; isCold: boolean }) {
  const report = card.statusLine;
  if (!report) return null;
  const misses = missesLine(report);
  return (
    <>
      <p>{saysLine(report, now)}</p>
      {misses && <p>{misses}</p>}
      {differs(report, { window: card.window, expiresAt: card.expiresAt, isCold }, now) && <p className="warn">differs from cachewise&apos;s reading</p>}
    </>
  );
}

function WarmthMeter({ card, now, cold }: { card: Card; now: number; cold: boolean }) {
  const share = cold ? 0 : computeWarmth(card.lastTs, card.expiresAt, now);
  const percent = Math.round(share * 100);
  const windowName = card.window === '5m' ? '5-minute' : '1-hour';
  const reading = `${percent}% of the ${windowName} window left; expires at ${formatClock(card.expiresAt)}`;
  return (
    <div
      className="meter"
      role="meter"
      aria-label="cache warmth"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={reading}
      title={reading}
      tabIndex={0}
      style={{ '--warmth': share } as CSSProperties}
    />
  );
}

export function LiveCard({ card }: LiveCardProps) {
  const now = useNow();
  const cancel = useCancelNotify();
  const left = card.expiresAt - now;
  const state = isColdAt(card, now) ? 'cold' : card.state;
  const label = state === 'working' ? 'agent working' : state === 'waiting' ? 'waiting for you' : `cold since ${formatDayTime(card.expiresAt)}`;
  const { wake } = card;
  const name = sessionName(card);
  const lastTokens = (
    <Tip tip={`the last request's ${tokensTip(card.lastTokens)}`}>{formatTokens(tokenTotal(card.lastTokens))}</Tip>
  );

  return (
    <Details>
      <article className="card">
        <h2>
          <Tip tip={`session ${card.sessionId}, project ${card.project}${forkTip(card.forkedFrom)}`}>{name}</Tip> {card.title && <small>{card.project}</small>}{' '}
          <span className={`badge state-${state}`}>{label}</span>
        </h2>
        <WarmthMeter card={card} now={now} cold={state === 'cold'} />
        <DetailsButton of={name} />
        {state !== 'cold' && (
          <p>
            <Tip tip={`from the last request at ${formatClock(card.lastTs)} to the end of its ${card.window === '5m' ? '5-minute' : '1-hour'} window at ${formatClock(card.expiresAt)}`}>
              {formatCountdown(left)} left
            </Tip>
          </p>
        )}
        <ClaudeCodeSays card={card} now={now} isCold={state === 'cold'} />
        {card.notifyDue !== null && card.notifyDue > now && (
          <p>
            <Tip tip={`the notify hook fires at ${formatClock(card.notifyDue)} unless you prompt or cancel`}>notify in {formatCountdown(card.notifyDue - now)}</Tip>{' '}
            <button type="button" onClick={() => cancel.mutate(card.sessionId)} disabled={cancel.isPending}>
              Cancel notify
            </button>
          </p>
        )}
        {wake ? (
          <p>
            wake cost now <Tip tip={wakeTip('read multiplier', wake)}>{formatMoney(wake.now, 2)}</Tip>, after expiry{' '}
            <Tip tip={wakeTip(`${card.window === '5m' ? '5-minute' : '1-hour'} write multiplier`, wake)}>{formatMoney(wake.cold, 2)}</Tip>, penalty{' '}
            <Tip tip={wakeTip('after expiry minus now', wake)}>{formatMoney(wake.penalty, 2)}</Tip>, last request {lastTokens}
          </p>
        ) : (
          <p className="warn">
            no price for this model, last request {lastTokens}
          </p>
        )}
        {state !== 'cold' && (
          <p>
            switching model here now: {formatTokens(inputTotal(card.lastTokens))},{' '}
            {wake ? <>about <Tip tip={wakeTip('write price for the window less the read price', wake)}>{formatMoney(wake.penalty, 2)}</Tip></> : <span className="warn">no price</span>}{' '}
            <small>This {EXPOSURE_NOTE}.</small>
          </p>
        )}
        {state === 'waiting' && wake && <Recommendation card={card} wake={wake} />}
        {card.runs.length > 0 && (
          <ul>
            {card.runs.map((run) => (
              <li key={run.id}>
                <Tip tip={`subagent run ${run.id}`}>{runName(run.task, card)}</Tip>:{' '}
                {run.expiresAt > now ? `${formatCountdown(run.expiresAt - now)} left` : `cold since ${formatDayTime(run.expiresAt)}`}
              </li>
            ))}
          </ul>
        )}
      </article>
    </Details>
  );
}
