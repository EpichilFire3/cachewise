import { useState } from 'react';
import { ageOf, contextOf, copyTextOf, isWarmAt, SAFE_SESSION_ID, wakeSentence, type ContinueSession } from '../../core/continue';
import { formatDayTime, formatTime, formatTokens, sessionName, WINDOW_LENGTHS, WINDOW_NAMES } from '../../core/wording';
import { useNow } from '../lib/useNow';
import { formatClock, formatCountdown, priceTip, projectTip } from '../lib/format';
import { routeFragment } from '../lib/route';
import { Icon } from './Icon';
import { NameTip } from './SessionTips';
import { Tip } from './Tip';

type Copy = { kind: 'idle' } | { kind: 'copied' } | { kind: 'refused'; text: string };

/** The working of the context size: the three kinds of input token it adds up, and what is not in it. */
function contextTip({ tokens }: ContinueSession): string {
  const count = (n: number): string => n.toLocaleString('en-US');
  return [
    `uncached input ${count(tokens.input)} + cache reads ${count(tokens.read)} + cache writes ${count(tokens.write)} = ${formatTokens(contextOf({ tokens }))}`,
    "every input token of the session's last request; the last reply is added on top when the session goes on",
  ].join('\n');
}

/** The working of the wake sentence: which price each token count is charged at. */
function wakeTip(s: ContinueSession, isWarm: boolean): string {
  const { wake } = s;
  if (!wake) return `${s.model} has no price-file entry, so there is no dollar figure to show`;
  const cold = `${formatTokens(wake.tokens)} charged at the cache write price of the ${WINDOW_LENGTHS[s.window]} window`;
  return [
    isWarm ? `now: ${formatTokens(wake.tokens)} charged at the cache read price\nonce cold: ${cold}` : cold,
    'output tokens are left out: they are unknown before the reply',
    priceTip(wake.model, wake.price),
  ].join('\n');
}

/** Copies the resume command, or for an id a terminal could act on the id alone; a browser that refuses the clipboard gets the text in a box to copy by hand (Failure 37, 38). */
function CopyResume({ session }: { session: ContinueSession }) {
  const [copy, setCopy] = useState<Copy>({ kind: 'idle' });
  const isSafe = SAFE_SESSION_ID.test(session.id);

  async function press() {
    const text = copyTextOf(session.id);
    try {
      await navigator.clipboard.writeText(text);
      setCopy({ kind: 'copied' });
    } catch {
      setCopy({ kind: 'refused', text });
    }
  }

  const copied = isSafe ? `Copied. Paste it in a terminal${session.projectPath === null ? '' : ` in ${session.projectPath}`}.` : 'Copied the session id.';
  return (
    <>
      <p>
        <button type="button" className="primary" onClick={press}>
          {isSafe ? 'Copy resume command' : 'Copy session id'}
        </button>
        {copy.kind === 'copied' && <span role="status"> {copied}</span>}
      </p>
      {!isSafe && <small>There is no resume command: this id holds characters a terminal could act on.</small>}
      {copy.kind === 'refused' && (
        <label>
          <small>copy it by hand</small>
          <textarea readOnly rows={2} value={copy.text} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
    </>
  );
}

/** One session to pick up again; warm or cold follows the clock of the tab, so a card turns cold when its window ends with no reload (Behaviour 12). */
export function ContinueCard({ session }: { session: ContinueSession }) {
  const now = useNow();
  const isWarm = isWarmAt(session, now);
  const countdownTip = isWarm
    ? `from the last request at ${formatClock(session.lastTs)} to the end of its ${WINDOW_NAMES[session.window]} at ${formatClock(session.expiresAt)}`
    : `the ${WINDOW_NAMES[session.window]} of the last request ended on ${formatDayTime(session.expiresAt)}`;

  return (
    <article className="card continue-card">
      <div className="continue-head">
        <h3>
          <a href={routeFragment({ name: 'session', id: session.id })}>{sessionName(session)}</a>
        </h3>
        <NameTip session={session} />
        {isWarm ? (
          <a className="badge state-waiting" href={routeFragment({ name: 'live' })}>
            warm, {formatCountdown(session.expiresAt - now)} left
          </a>
        ) : (
          <span className="badge state-cold">cold</span>
        )}
        <Tip tip={countdownTip} of="cache window">
          <Icon name="info" label="about the cache window" />
        </Tip>
      </div>
      <p>
        <small>
          <Tip tip={projectTip(session)}>{session.project}</Tip>, left <Tip tip={`the last request was at ${formatTime(session.lastTs)}`}>{ageOf(now - session.lastTs)}</Tip>, {session.model}
        </small>
      </p>
      <p className="context">
        <Tip tip={contextTip(session)}>{formatTokens(contextOf(session))}</Tip> <small>of context</small>
      </p>
      <p>
        <Tip tip={wakeTip(session, isWarm)}>{wakeSentence(session, now)}</Tip>
      </p>
      <CopyResume session={session} />
    </article>
  );
}
