import { computeWarmth, inputTotal, isColdAt, type LiveCard as Card, type WakeCosts } from '../../core/live';
import { tokenTotal } from '../../core/sessions';
import { differs, missesLine, saysLine } from '../../core/statusLine';
import type { CSSProperties, MouseEventHandler } from 'react';
import { useCancelNotify } from '../api/live';
import { EXPOSURE_NOTE, formatClock, formatCountdown, formatTokens, nameTip, priceTip, projectTip, tokensTip } from '../lib/format';
import { costStatement, formatDayTime, sessionName, WINDOW_LENGTHS, WINDOW_NAMES } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { useNow } from '../lib/useNow';
import { Capped } from './Capped';
import { Cue, CUE_OF_STATE } from './Cue';
import { RunName } from './RunName';
import { Tip } from './Tip';
import { TipOn } from './TipOn';
import { WorkingList } from './WorkingList';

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
        <Tip tip={`${tip}\nNo advice: the replay does not yet support it, or the history holds fewer than 30 non-busy away gaps. Waking costs ${costStatement(wake.tokens, wake.cold, { penalty: wake.penalty, decimals: 2 })}.`}>
          <span className="badge">calculator only</span>
        </Tip>
      </p>
    );
  }
  return (
    <p className="advice">
      <Tip tip={tip}>
        {r.worthReturning
          ? `worth returning before ${formatClock(card.expiresAt)}: after that it rewrites ${costStatement(wake.tokens, wake.penalty, { more: true, decimals: 2 })}`
          : `fine to let it cool: waking it then rewrites ${costStatement(wake.tokens, wake.cold, { decimals: 2 })}`}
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
  const reading = `${percent}% of the ${WINDOW_NAMES[card.window]} left; expires at ${formatClock(card.expiresAt)}`;
  const isAccessible = useDisplayMode() === 'accessible';
  const meter = (id?: string, onClick?: MouseEventHandler) => (
    <div
      className="meter"
      role="meter"
      aria-label="cache warmth"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={reading}
      aria-describedby={id}
      tabIndex={0}
      onClick={onClick}
      style={{ '--warmth': share } as CSSProperties}
    />
  );
  if (isAccessible) {
    return (
      <>
        {meter()}
        <WorkingList items={[{ figure: 'cache warmth', tip: reading }]} />
      </>
    );
  }
  return <TipOn tip={reading} trigger={({ id, onClick }) => meter(id, onClick)} />;
}

/** Working and warm runs one per line; the cold ones fold into one line that opens to them (Behaviour 20). */
function Runs({ runs, now }: { runs: Card['runs']; now: number }) {
  const cold = runs.filter((run) => run.expiresAt <= now);
  const coldSince = cold.reduce((latest, run) => Math.max(latest, run.expiresAt), 0);
  return (
    <ul>
      {runs
        .filter((run) => run.expiresAt > now)
        .map((run) => (
          <li key={run.id}>
            <RunName task={run.task} />: {formatCountdown(run.expiresAt - now)} left
          </li>
        ))}
      {cold.length > 0 && (
        <li>
          {cold.length} subagent {cold.length === 1 ? 'run' : 'runs'} cold, cold since {formatDayTime(coldSince)}
          <Capped items={cold} cap={0}>
            {(shown) =>
              shown.length > 0 && (
                <ul>
                  {shown.map((run) => (
                    <li key={run.id}>
                      <RunName task={run.task} />: cold since {formatDayTime(run.expiresAt)}
                    </li>
                  ))}
                </ul>
              )
            }
          </Capped>
        </li>
      )}
    </ul>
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
    <article className="card">
      <h2>
        {nameTip(card) ? <Tip tip={nameTip(card)}>{name}</Tip> : name} {card.title && <small><Tip tip={projectTip(card)}>{card.project}</Tip></small>}{' '}
        <span className={`badge state-${state}`}>
          <Cue kind={CUE_OF_STATE[state]} /> {label}
        </span>
      </h2>
      <WarmthMeter card={card} now={now} cold={state === 'cold'} />
      {state !== 'cold' && (
        <p>
          <Tip tip={`from the last request at ${formatClock(card.lastTs)} to the end of its ${WINDOW_NAMES[card.window]} at ${formatClock(card.expiresAt)}`}>
            {formatCountdown(left)} left
          </Tip>
        </p>
      )}
      <ClaudeCodeSays card={card} now={now} isCold={state === 'cold'} />
      {card.notifyDue !== null && card.notifyDue > now && (
        <p>
          <Tip tip={`the notify hook fires at ${formatClock(card.notifyDue)} unless you prompt or cancel`}>notify in {formatCountdown(card.notifyDue - now)}</Tip>{' '}
          <button type="button" className="primary" onClick={() => cancel.mutate(card.sessionId)} disabled={cancel.isPending}>
            Cancel notify
          </button>
        </p>
      )}
      {wake ? (
        <p>
          wake cost now: re-reads <Tip tip={wakeTip('read multiplier', wake)}>{costStatement(wake.tokens, wake.now, { form: 'full', decimals: 2 })}</Tip>; after expiry: rewrites{' '}
          <Tip tip={wakeTip(`${WINDOW_LENGTHS[card.window]} write multiplier, and the penalty, after expiry minus now`, wake)}>
            {costStatement(wake.tokens, wake.cold, { penalty: wake.penalty, decimals: 2 })}
          </Tip>
          ; last request {lastTokens} with its reply
        </p>
      ) : (
        <p className="warn">
          no price for this model, last request {lastTokens} with its reply
        </p>
      )}
      {state !== 'cold' && (
        <p>
          switching model here now: rewrites{' '}
          {wake ? (
            <Tip tip={wakeTip('write price for the window less the read price', wake)}>{costStatement(wake.tokens, wake.penalty, { more: true, decimals: 2 })}</Tip>
          ) : (
            <span className="warn">{costStatement(inputTotal(card.lastTokens), null)}</span>
          )}{' '}
          <small>This {EXPOSURE_NOTE}.</small>
        </p>
      )}
      {state === 'waiting' && wake && <Recommendation card={card} wake={wake} />}
      {card.runs.length > 0 && <Runs runs={card.runs} now={now} />}
    </article>
  );
}
