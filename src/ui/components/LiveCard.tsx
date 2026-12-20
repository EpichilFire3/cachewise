import { computeWarmth, inputTotal, isColdAt, pendingFuse, type LiveCard as Card, type WakeCosts } from '../../core/live';
import { historyLine, leadSentence } from '../../core/liveSentence';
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
import { Fuse } from './Fuse';
import { RunName } from './RunName';
import { Sentence } from './Sentence';
import { Tip } from './Tip';
import { TipOn } from './TipOn';
import { WorkingList } from './WorkingList';

interface LiveCardProps {
  card: Card;
}

/** How long after its window ends a card is drawn with the one-second motion of going cold; over a second, so one tick of the clock always lands in it. */
const ENDING_MS = 1500;
const isEnding = (card: Card, now: number): boolean => now > card.expiresAt && now - card.expiresAt <= ENDING_MS;

const wakeTip = (what: string, wake: WakeCosts): string =>
  [
    `${what}: ${wake.tokens} input tokens (uncached input, reads and writes of the last request) x the prices below`,
    'output tokens are left out: they are unknown before the reply',
    priceTip(wake.model, wake.price),
  ].join('\n');

/** The card's first sentence: the cost inside it is its one figure, with its working. */
function Lead({ card, now }: { card: Card; now: number }) {
  const { before, figure, after } = leadSentence(card, now);
  const { wake } = card;
  const tip = wake
    ? wakeTip(`${WINDOW_LENGTHS[card.window]} write multiplier`, wake)
    : `${formatTokens(inputTotal(card.lastTokens))} (uncached input, reads and writes of the last request); the model has no price-file entry, so there is no dollar figure`;
  return (
    <Sentence className="lead">
      {before}
      {figure && <Tip tip={tip}>{figure}</Tip>}
      {after}
    </Sentence>
  );
}

/** What the person's own breaks say about returning in time, or the caption that the advice is from prices alone. */
function History({ card, now }: { card: Card; now: number }) {
  const line = historyLine(card, now);
  if (!line) return null;
  const text = (
    <>
      {line.before}
      <Tip tip={line.tip}>{line.figure}</Tip>
      {line.after}
    </>
  );
  return <Sentence>{line.kind === 'caption' ? <small>{text}</small> : text}</Sentence>;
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
  const reading = `${percent}% of the ${WINDOW_NAMES[card.window]} left; expires at ${formatClock(card.expiresAt)}`;
  const isAccessible = useDisplayMode() === 'accessible';
  const isDraining = isEnding(card, now);
  // What the meter drains from when the window ends: the share one second before its end.
  const style = { '--warmth': share, ...(isDraining && { '--last': computeWarmth(card.lastTs, card.expiresAt, card.expiresAt - 1000) }) } as CSSProperties;
  const meter = (id?: string, onClick?: MouseEventHandler) => (
    <div
      className={isDraining ? 'meter ended' : 'meter'}
      role="meter"
      aria-label="cache warmth"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={reading}
      aria-describedby={id}
      tabIndex={0}
      onClick={onClick}
      style={style}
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
  const lastTokens = (
    <Tip tip={`the last request's ${tokensTip(card.lastTokens)}`}>{formatTokens(tokenTotal(card.lastTokens))}</Tip>
  );

  const isCold = state === 'cold';
  const fuse = pendingFuse(card, now);
  const details = (
    <>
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
      {!isCold && (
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
      <ClaudeCodeSays card={card} now={now} isCold={isCold} isOutside={false} />
      <ColdRuns runs={card.runs} now={now} />
    </>
  );

  return (
    <article className="card">
      <h2>
        {nameTip(card) ? <Tip tip={nameTip(card)}>{name}</Tip> : name} {card.title && <small><Tip tip={projectTip(card)}>{card.project}</Tip></small>}{' '}
        <span className={`badge state-${state}${isEnding(card, now) ? ' ended' : ''}`}>
          <Cue kind={CUE_OF_STATE[state]} /> {label}
        </span>
      </h2>
      <Lead card={card} now={now} />
      <History card={card} now={now} />
      <WarmthMeter card={card} now={now} cold={isCold} />
      {!isCold && (
        <p>
          <Tip tip={`from the last request at ${formatClock(card.lastTs)} to the end of its ${WINDOW_NAMES[card.window]} at ${formatClock(card.expiresAt)}`}>
            {formatCountdown(left)} left
          </Tip>
        </p>
      )}
      <ClaudeCodeSays card={card} now={now} isCold={isCold} isOutside />
      {fuse && (
        <Fuse share={fuse.share} text={`notify in ${formatCountdown(fuse.due - now)}`} working={`the notify hook fires at ${formatClock(fuse.due)} unless you prompt or cancel`}>
          {' '}
          <button type="button" aria-label="Cancel notify" onClick={() => cancel.mutate(card.sessionId)} disabled={cancel.isPending}>
            Cancel
          </button>
        </Fuse>
      )}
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
