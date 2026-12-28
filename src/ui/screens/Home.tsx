import type { Week } from '../../core/week';
import { formatDayTime, formatDuration, priced, sessionName, unpricedTokens } from '../../core/wording';
import { useReplay, useWeek } from '../api/history';
import { useLive } from '../api/live';
import { Column } from '../components/Column';
import { NoLogs } from '../components/NoLogs';
import { CostsNote } from '../components/CostsNote';
import { Statement } from '../components/Figure';
import { Setup, setupTimes } from '../components/Setup';
import { TimeAway, TIME_AWAY_HEADING } from '../components/TimeAway';
import { useDisplayMode } from '../lib/displayMode';
import { routeFragment } from '../lib/route';

const OPENING =
  'Claude Code keeps what it has read of your conversation in a cache for 5 minutes, or for an hour in some sessions. Come back later than that and it has to read the whole conversation from scratch. cachewise shows the clock, what coming back will cost, and what to do before you walk away.';

const SETUP_LINK = <a href={routeFragment({ name: 'setup' })}>Set it up in two steps</a>;

/** The opening, which waits for nothing: its link to setup shows while the live state loads and after it fails, and goes only when that state says setup is done. */
function Opening() {
  const { data, isError } = useLive();
  const isDone = data !== undefined && !isError && setupTimes(data) !== null;
  return (
    <section className="panel">
      <p>
        {OPENING}
        {!isDone && <> {SETUP_LINK}</>}
      </p>
    </section>
  );
}

function Slider() {
  const { data, isPending, error } = useReplay();
  if (isPending) return <section className="panel"><h2>{TIME_AWAY_HEADING}</h2><p role="status">Loading...</p></section>;
  if (error) return <section className="panel"><h2>{TIME_AWAY_HEADING}</h2><p role="alert">Could not load the replay numbers: {error.message}</p></section>;
  return <TimeAway replay={data} />;
}

/** What the week says when somebody came back, cold or not. */
function Returns({ week }: { week: Week }) {
  const isExact = useDisplayMode() === 'accessible';
  const { returns, cold } = week;
  if (cold === 0) {
    return <p>{returns === 1 ? 'The one time' : `All ${returns} times`} you came back, the cache was still warm.</p>;
  }
  const total = { cost: week.extra, tokens: week.tokens, pricedTokens: week.pricedTokens };
  const { costliest } = week;
  return (
    <>
      <p>
        {returns === 1 ? 'The one time' : `${cold} of the ${returns} times`} you came back, the cache had gone cold. In all, <Statement {...priced(total)} more />
        {unpricedTokens(total, isExact)} had to be read from scratch. The other screens call this a rewrite.
      </p>
      {costliest && (
        <p>
          The costliest was <a href={routeFragment({ name: 'session', id: costliest.sessionId })}>{sessionName(costliest)}</a>: you came back {formatDayTime(costliest.at)}, after {formatDuration(costliest.awayMs)} away, and{' '}
          <Statement tokens={costliest.tokens} cost={costliest.extra} more /> had to be read from scratch.
        </p>
      )}
    </>
  );
}

function LastWeek() {
  const { data, isPending, error } = useWeek();
  const heading = <h2>Your last 7 days</h2>;
  if (isPending) return <section className="panel">{heading}<p role="status">Loading...</p></section>;
  if (error) return <section className="panel">{heading}<p role="alert">Could not load the last 7 days: {error.message}</p></section>;
  const { week } = data;

  return (
    <section className="panel">
      {heading}
      {!data.found ? (
        <>
          <NoLogs logDir={data.logDir} />
          <p>{SETUP_LINK}.</p>
        </>
      ) : week.sessions === 0 ? (
        <>
          <p>No Claude Code sessions in the last 7 days.</p>
          <p>{SETUP_LINK}.</p>
        </>
      ) : week.returns === 0 ? (
        <p>You did not come back to a waiting session in the last 7 days.</p>
      ) : (
        <Returns week={week} />
      )}
    </section>
  );
}

const NEXT: { screen: 'live' | 'replay' | 'concept'; link: string; clause: string }[] = [
  { screen: 'live', link: 'Is a session warm now', clause: 'one card for each running session, with its countdown.' },
  { screen: 'replay', link: 'What would have been cheaper', clause: 'your past sessions priced again under other cache policies.' },
  { screen: 'concept', link: 'Where this is going', clause: 'a simulation of saves for local models.' },
];

/** The first screen: what cachewise is, what a break costs, what the last 7 days cost, and setup in two steps; the setup address opens it with focus on that heading. Its title, opening and links wait for nothing; each section loads on its own. */
export function Home({ isSetup = false }: { isSetup?: boolean }) {
  return (
    <Column title="cachewise">
      <CostsNote />
      <Opening />
      <Slider />
      <LastWeek />
      <Setup isTarget={isSetup} />
      <section className="panel">
        <h2>Where to go next</h2>
        <ul>
          {NEXT.map(({ screen, link, clause }) => (
            <li key={screen}>
              <a href={routeFragment({ name: screen })}>{link}</a>: {clause}
            </li>
          ))}
        </ul>
      </section>
    </Column>
  );
}
