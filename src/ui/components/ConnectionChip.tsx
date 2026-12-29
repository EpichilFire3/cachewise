import { formatHourMinute } from '../../core/wording';
import { Icon } from './Icon';

/** Whether a setup route has had a post since the server started, and when the first one came; `at` null: none yet. The demo connects to nothing. */
export function ConnectionChip({ demo, at }: { demo?: true; at: number | null }) {
  return (
    <span className="badge chip connection">
      {demo ? (
        <>
          <Icon name="flask-conical" /> Sample data
        </>
      ) : at === null ? (
        'Not connected'
      ) : (
        <>
          <Icon name="check" /> Connected {formatHourMinute(at)}
        </>
      )}
    </span>
  );
}
