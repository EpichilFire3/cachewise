import { useLive } from '../api/live';
import { LiveCard } from '../components/LiveCard';
import { NoLogs } from '../components/NoLogs';

export function Live() {
  const { data, isPending, error } = useLive();

  if (isPending) return <><h1>Live</h1><p role="status">Loading live view...</p></>;
  if (error) return <><h1>Live</h1><p role="alert">Could not load the live view: {error.message}</p></>;
  if (!data.found) return <><h1>Live</h1><NoLogs logDir={data.logDir} /></>;

  return (
    <section>
      <h1>Live</h1>
      {data.cards.length === 0 ? (
        <p className="empty" role="status">
          no live session
        </p>
      ) : (
        data.cards.map((card) => <LiveCard key={card.sessionId} card={card} />)
      )}
    </section>
  );
}
