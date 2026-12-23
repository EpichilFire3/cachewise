import { EarlyChange } from '../components/EarlyChange';
import { GuideHeading } from '../components/GuideHeading';
import { NoLogs } from '../components/NoLogs';
import { RequestTimeline } from '../components/RequestTimeline';
import { isExampleReplay, TimeAway } from '../components/TimeAway';
import { useReplay } from '../api/history';
import { routeFragment } from '../lib/route';

const CHANGED_AT = 3;

/** The Guide's last section: the theory, with the loaded history's numbers or made-up ones. The slider is Home's, shared; the request timeline after it follows it. */
export function HowItWorks() {
  const { data, isPending, error } = useReplay();

  if (isPending) return <section className="panel"><GuideHeading section="how" /><p role="status">Loading...</p></section>;
  if (error) return <section className="panel"><GuideHeading section="how" /><p role="alert">Could not load the replay numbers: {error.message}</p></section>;
  const isExample = isExampleReplay(data);

  return (
    <>
      <section className="panel">
        <GuideHeading section="how" />
        <p>A cache that goes cold makes the next message cost more: the whole prefix, the conversation the request sends, is written again instead of read. Drag the time away and watch it happen.</p>
        {!data.found && <NoLogs logDir={data.logDir} isInGuide />}
        {isExample && (
          <p className="empty">
            These are examples: there is no priced request in the history, so the screen uses made-up numbers. Run a session on a model that has a price and they become yours; <a href={routeFragment({ name: 'settings' })}>Settings</a>{' '}
            lists the models that have one.
          </p>
        )}
      </section>
      <TimeAway replay={data}>
        {({ how, minutes }) => (
          <>
            <section className="panel">
              <h2>Your requests in order</h2>
              <p>
                {isExample ? 'A made-up row of requests' : 'Your requests on the cache timeline of that request'}, ending at the median request, and what the time away does to its window.
              </p>
              <RequestTimeline requests={how.requests} awayMinutes={minutes} />
            </section>
            <section className="panel">
              <h2>Why the start of the prefix matters</h2>
              <EarlyChange tokens={how.tokens} changedAt={CHANGED_AT} />
            </section>
          </>
        )}
      </TimeAway>
    </>
  );
}
