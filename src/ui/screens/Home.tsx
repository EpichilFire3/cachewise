import type { Week } from '../../core/week';
import { costStatement, formatDuration, formatTime, formatTokens, sessionName, totalStatement, unpricedTokens } from '../../core/wording';
import { useReplay, useWeek } from '../api/history';
import { useLive } from '../api/live';
import { Column } from '../components/Column';
import { NoLogs } from '../components/NoLogs';
import { Sentence } from '../components/Sentence';
import { Setup, setupTimes } from '../components/Setup';
import { TimeAway, TIME_AWAY_HEADING } from '../components/TimeAway';
import { Tip } from '../components/Tip';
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

/** What the week says when somebody came back, cold or not; each count carries the rule it was made by. */
function Returns({ week }: { week: Week }) {
  const { returns, cold } = week;
  const rule = `a return is a human prompt that ended an away gap between ${formatTime(week.from)} and ${formatTime(week.to)}; it is cold when the first request after it rewrote the cache because the window had run out`;
  if (cold === 0) {
    return <Sentence><Tip tip={`${returns} returns, none cold: ${rule}`}>{returns === 1 ? 'The one time' : `All ${returns} times`}</Tip> you came back, the cache was still warm.</Sentence>;
  }
  const total = { cost: week.extra, tokens: week.tokens, pricedTokens: week.pricedTokens };
  const { costliest } = week;
  const tip = `${formatTokens(week.tokens)}: what the cold returns rewrote; the extra cost prices ${formatTokens(week.pricedTokens)} at the write price of each window less its read price${week.unpriced > 0 ? `, and ${week.unpriced} cold returns have no price` : ''}`;
  const costliestTip = costliest
    ? `${formatTokens(costliest.tokens)}: what this return rewrote; ${costliest.extra ? 'the extra cost is the write price of each window less its read price' : 'it has no price'}`
    : '';
  return (
    <>
      <Sentence>
        <Tip tip={`${cold} cold returns of ${returns}: ${rule}`}>{returns === 1 ? 'The one time' : `${cold} of the ${returns} times`}</Tip> you came back, the cache had gone cold. In all,{' '}
        <Tip tip={tip}>{totalStatement(total, { form: 'full', more: true, decimals: 2 })}</Tip>
        {unpricedTokens(total)} had to be read from scratch. The other screens call this a rewrite.
      </Sentence>
      {costliest && (
        <Sentence>
          The costliest was <a href={routeFragment({ name: 'session', id: costliest.sessionId })}>{sessionName(costliest)}</a>: you came back {formatTime(costliest.at)}, after{' '}
          <Tip tip={`from the end-of-turn request at ${formatTime(costliest.at - costliest.awayMs)} to the human prompt at ${formatTime(costliest.at)}`}>{formatDuration(costliest.awayMs)}</Tip> away, and{' '}
          <Tip tip={costliestTip}>{costStatement(costliest.tokens, costliest.extra, { form: 'full', more: true, decimals: 2 })}</Tip> had to be read from scratch.
        </Sentence>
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
