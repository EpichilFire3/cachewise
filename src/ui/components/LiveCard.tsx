import { computeWarmth, inputTotal, isColdAt, isEnding, lastShare, pendingFuse, type LiveCard as Card } from '../../core/live';
import { historyLine, leadSentence } from '../../core/liveSentence';
import { tokenTotal } from '../../core/sessions';
import { differs, missesLine, saysLine } from '../../core/statusLine';
import type { CSSProperties } from 'react';
import { useCancelNotify } from '../api/live';
import { EXPOSURE_NOTE, formatCountdown } from '../lib/format';
import { formatDayTime, formatHourMinute, sessionName, WINDOW_NAMES } from '../../core/wording';
import { useDisplayMode } from '../lib/displayMode';
import { useNow } from '../lib/useNow';
import { Capped } from './Capped';
import { Cue, CUE_OF_STATE } from './Cue';
import { Fuse } from './Fuse';
import { RunName } from './RunName';
import { Count, Dollars, Statement } from './Figure';

interface LiveCardProps {
  card: Card;
}

/** The card's first sentence, with the cost inside it. */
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

/** What the person's own breaks say about returning in time, or the caption that the advice is from prices alone. */
function History({ card, now }: { card: Card; now: number }) {
  const line = historyLine(card, now);
  if (!line) return null;
  const text = (
    <>
      {line.before}
      {line.figure}
      {line.after}
    </>
  );
  return <p>{line.kind === 'caption' ? <small>{text}</small> : text}</p>;
}

/** Claude Code's own reading of the cache, from the status line report, beside cachewise's countdown; it is marked when the two disagree. */
function ClaudeCodeSays({ card, now, isCold, isOutside }: { card: Card; now: number; isCold: boolean; isOutside: boolean }) {
  const report = card.statusLine;
  if (!report) return null;
  const isDiffering = differs(report, { window: card.window, expiresAt: card.expiresAt, isCold }, now);
  if (isDiffering !== isOutside) return null;
  const misses = missesLine(report);
  return (
    <>
      <p>{saysLine(report, now)}</p>
      {misses && <p>{misses}</p>}
      {isDiffering && <p className="warn">differs from cachewise&apos;s reading</p>}
    </>
  );
}

function WarmthMeter({ card, now, cold }: { card: Card; now: number; cold: boolean }) {
  const share = cold ? 0 : computeWarmth(card.lastTs, card.expiresAt, now);
  const percent = Math.round(share * 100);
  const reading = `${percent}% of the ${WINDOW_NAMES[card.window]} left; expires at ${formatHourMinute(card.expiresAt)}`;
  const isDraining = isEnding(card, now);
  const style = { '--warmth': share, ...(isDraining && { '--last': lastShare(card) }) } as CSSProperties;
  return (
    <div
      className={isDraining ? 'meter ended' : 'meter'}
      role="meter"
      aria-label="cache warmth"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={reading}
      tabIndex={0}
      style={style}
    />
  );
}

/** The runs still warm, one per line, with the time each has left. */
function WarmRuns({ runs, now }: { runs: Card['runs']; now: number }) {
  const warm = runs.filter((run) => run.expiresAt > now);
  if (warm.length === 0) return null;
  return (
    <ul>
      {warm.map((run) => (
        <li key={run.id}>
          <RunName task={run.task} />: {formatCountdown(run.expiresAt - now)} left
        </li>
      ))}
    </ul>
  );
}

/** The cold runs fold into one line that opens to them (Behaviour 20). */
function ColdRuns({ runs, now }: { runs: Card['runs']; now: number }) {
  const cold = runs.filter((run) => run.expiresAt <= now);
  if (cold.length === 0) return null;
  const coldSince = cold.reduce((latest, run) => Math.max(latest, run.expiresAt), 0);
  return (
    <ul>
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
    </ul>
  );
}

export function LiveCard({ card }: LiveCardProps) {
  const now = useNow();
  const cancel = useCancelNotify();
  const isAccessible = useDisplayMode() === 'accessible';
  const left = card.expiresAt - now;
  const state = isColdAt(card, now) ? 'cold' : card.state;
  const label = state === 'working' ? 'agent working' : state === 'waiting' ? 'waiting for you' : `cold since ${formatDayTime(card.expiresAt)}`;
  const { wake } = card;
  const name = sessionName(card);
  const lastTokens = <Count n={tokenTotal(card.lastTokens)} />;

  const isCold = state === 'cold';
  const fuse = pendingFuse(card, now);
  const details = (
    <>
      {wake ? (
        <p>
          wake cost now: re-reads <Statement tokens={wake.tokens} cost={wake.now} />; after expiry: rewrites it for <Dollars cost={wake.cold} />, a penalty of <Dollars cost={wake.penalty} />; last request {lastTokens} with its reply
        </p>
      ) : (
        <p className="warn">
          no price for this model, last request {lastTokens} with its reply
        </p>
      )}
      {!isCold && (
        <p>
          switching model here now: rewrites{' '}
          {wake ? (
            <Statement tokens={wake.tokens} cost={wake.penalty} more />
          ) : (
            <span className="warn">
              <Statement tokens={inputTotal(card.lastTokens)} cost={null} />
            </span>
          )}{' '}
          <small>This {EXPOSURE_NOTE}.</small>
        </p>
      )}
      <ClaudeCodeSays card={card} now={now} isCold={isCold} isOutside={false} />
      <ColdRuns runs={card.runs} now={now} />
    </>
  );

  return (
    <article className="card">
      <h2>
        {name} {card.title && <small>{card.project}</small>}{' '}
        <span className={`badge state-${state}${isEnding(card, now) ? ' ended' : ''}`}>
          <Cue kind={CUE_OF_STATE[state]} /> {label}
        </span>
      </h2>
      <Lead card={card} now={now} />
      <History card={card} now={now} />
      <WarmthMeter card={card} now={now} cold={isCold} />
      {!isCold && <p>{formatCountdown(left)} left</p>}
      {fuse && (
        <Fuse share={fuse.share} text={`notify in ${formatCountdown(fuse.due - now)}`}>
          {' '}
          <button type="button" aria-label="Cancel notify" onClick={() => cancel.mutate(card.sessionId)} disabled={cancel.isPending}>
            Cancel
          </button>
        </Fuse>
      )}
      <ClaudeCodeSays card={card} now={now} isCold={isCold} isOutside />
      <WarmRuns runs={card.runs} now={now} />
      {isAccessible ? (
        <div className="details">{details}</div>
      ) : (
        <details>
          <summary>Details</summary>
          <div className="details">{details}</div>
        </details>
      )}
    </article>
  );
}
