import { useEffect, useRef } from 'react';
import { coldTimes, prefixCost, typicalOf } from '../../core/howItWorks';
import { WINDOW_MS } from '../../core/keepWarm';
import { savedPercent } from '../../core/replay';
import type { Week } from '../../core/week';
import { formatDuration, priced, sessionName } from '../../core/wording';
import type { ReplayResponse } from '../../server/app';
import { useReplay, useWeek } from '../api/history';
import { useLive } from '../api/live';
import { CacheDiagram } from '../components/CacheDiagram';
import { Column } from '../components/Column';
import { CostsNote } from '../components/CostsNote';
import { Count, CountCell, Dollars } from '../components/Figure';
import { Icon } from '../components/Icon';
import { StateChip } from '../components/StateChip';
import { COMPARE_ID, routeFragment } from '../lib/route';

const WHY =
  'An AI agent re-reads your whole conversation before every reply. A cache lets it skip what it has already read, so replies start sooner and cost a fraction. Know when the cache runs out and you save time and money on every message.';
const DEFINITION =
  "Cache: the model's short-term memory of your conversation. It lasts 5 minutes or 1 hour after the last message. Reply in time and nothing is re-read.";

/** What a late reply costs and what the cache has saved; nothing while the replay is not there, which the panel under it says. */
function Stakes({ replay }: { replay: ReplayResponse }) {
  const { how } = typicalOf(replay);
  const paid = replay.replay.policies.find((p) => p.id === 'actual')?.total;
  const { uncached } = replay.replay;
  const percent = replay.found && paid ? savedPercent(paid, uncached) : null;
  return (
    <div className="stakes">
      <p className="panel lead">A late reply costs {coldTimes(how).times}x more</p>
      {paid && percent !== null && (
        <div className="panel">
          <p className="lead">The cache saved you {percent}%</p>
          <p>
            <Dollars cost={paid} /> instead of <Dollars cost={uncached} />
          </p>
        </div>
      )}
    </div>
  );
}

/** The same conversation twice: back in time, and back late. */
function Compare({ replay }: { replay: ReplayResponse }) {
  const { how, isExample } = typicalOf(replay);
  return (
    <>
      <div className="versus">
        <div className="versus-side warm">
          <h3>Back in time</h3>
          <StateChip state="waiting" />
          <p>
            reuses <Count n={how.tokens} />
          </p>
          <p className="context">
            <Dollars cost={prefixCost(how, 0)} />
          </p>
        </div>
        <div className="versus-side cold">
          <h3>Back late</h3>
          <StateChip state="cold" />
          <p>
            re-reads <Count n={how.tokens} />
          </p>
          <p className="context">
            <Dollars cost={prefixCost(how, Infinity)} /> ({coldTimes(how).times}x)
          </p>
        </div>
      </div>
      <small>{isExample ? 'For an example conversation, not one of yours.' : `For your typical conversation on ${how.model}.`}</small>
    </>
  );
}

/** The tiles of a week somebody came back in. */
function Returns({ week }: { week: Week }) {
  const { returns, cold, costliest } = week;
  const total = { cost: week.extra, tokens: week.tokens, pricedTokens: week.pricedTokens };
  const { cost } = priced(total);
  const unpriced = week.pricedTokens > 0 ? week.tokens - week.pricedTokens : 0;
  return (
    <>
      <dl className="tiles">
        <div>
          <dt>Late returns</dt>
          <dd>
            {cold} of {returns}
          </dd>
        </div>
        {cold > 0 && (
          <>
            <div>
              <dt>Tokens re-read</dt>
              <dd>
                <CountCell n={week.tokens} />
              </dd>
            </div>
            <div>
              <dt>Extra cost</dt>
              <dd>{cost ? <Dollars cost={cost} /> : 'no price'}</dd>
              {unpriced > 0 && (
                <dd className="tile-note">
                  <Count n={unpriced} /> with no price
                </dd>
              )}
            </div>
            {costliest && (
              <div>
                <dt>Worst break</dt>
                <dd>
                  <a href={routeFragment({ name: 'session', id: costliest.sessionId })}>{sessionName(costliest)}</a>
                </dd>
                <dd className="tile-note">{formatDuration(costliest.awayMs)} away</dd>
                <dd className="tile-note">
                  <Count n={costliest.tokens} />
                </dd>
              </div>
            )}
          </>
        )}
      </dl>
      {cold === 0 && <p>None came back late.</p>}
    </>
  );
}

/** The last 7 days; with no log folder found there is no week to speak of, so no panel. */
function LastWeek() {
  const { data, isPending, error } = useWeek();
  if (data && !data.found) return null;
  return (
    <section className="panel">
      <h2>Your last 7 days</h2>
      {isPending ? (
        <p role="status">Loading...</p>
      ) : error ? (
        <p role="alert">Could not load the last 7 days: {error.message}</p>
      ) : data.week.returns === 0 ? (
        <p>No returns in the last 7 days.</p>
      ) : (
        <Returns week={data.week} />
      )}
    </section>
  );
}

/** Home's last word: connect, or that both steps are done, or that this is the demo. It shows the button while the live state loads and after it fails. */
function Connect() {
  const { data, isError } = useLive();
  const live = isError ? undefined : data;
  if (live?.demo) return <p>This is sample data. Run cachewise without --demo to connect.</p>;
  if (live && live.receipts.firstHookAt !== null && live.receipts.firstStatusLineAt !== null) {
    return (
      <p className="card-actions">
        <span className="badge chip connection">
          <Icon name="check" /> Connected
        </span>
        <a href={routeFragment({ name: 'settings' })}>Settings</a>
      </p>
    );
  }
  return (
    <p>
      <a className="button primary" href={routeFragment({ name: 'setup' })}>
        Connect your sessions (2 steps)
      </a>
    </p>
  );
}

/** What a person scrolls or moves about with; pointerdown includes a press on the scrollbar. */
const ACTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** The first screen, and the one that explains the cache: why, what it is, the drawing, what is at stake, and the last 7 days. Each section loads on its own. */
export function Home({ section }: { section?: 'warm-or-cold' }) {
  const { data, isPending, error } = useReplay();
  const hasActed = useRef(false);
  useEffect(() => {
    if (!section) return;
    document.getElementById(COMPARE_ID)?.focus();
    hasActed.current = false;
    const act = () => {
      hasActed.current = true;
    };
    for (const type of ACTS) document.addEventListener(type, act, { passive: true });
    return () => {
      for (const type of ACTS) document.removeEventListener(type, act);
    };
  }, [section]);
  // What the numbers add above the panel moves it. Follow it only if the person has done nothing since arriving: a touch or wheel scroll leaves the focus on the heading, and the scroll position also moves by itself as the browser anchors the page.
  useEffect(() => {
    const heading = section && document.getElementById(COMPARE_ID);
    if (heading && heading === document.activeElement && !hasActed.current) heading.scrollIntoView({ block: 'nearest' });
  }, [section, isPending]);

  return (
    <Column title="Keep your agent's memory warm">
      <div className="details">
        <p>{WHY}</p>
        <p className="lead">{DEFINITION}</p>
      </div>
      <CacheDiagram kept={data ? formatDuration(WINDOW_MS[typicalOf(data).how.window]) : '5 min or 1 h'} />
      {data && !error && <Stakes replay={data} />}
      <section className="panel">
        <h2 id={COMPARE_ID} tabIndex={-1}>
          Warm or cold
        </h2>
        {isPending ? <p role="status">Loading...</p> : error ? <p role="alert">Could not load the replay numbers: {error.message}</p> : <Compare replay={data} />}
      </section>
      <LastWeek />
      <CostsNote />
      <Connect />
    </Column>
  );
}
