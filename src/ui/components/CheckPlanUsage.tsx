import { useState } from 'react';
import { formatClockSeconds } from '../../core/wording';
import { useCheckPlanUsage } from '../api/live';
import { useNow } from '../lib/useNow';

/** The button that reads the subscription's plan usage on a press, and the answer to that press until the page is left. */
export function CheckPlanUsage() {
  const { mutate, isPending, data, error } = useCheckPlanUsage();
  const [pressedAt, setPressedAt] = useState(0);
  const elapsed = Math.max(0, Math.floor((useNow() - pressedAt) / 1000));
  return (
    <>
      <button
        type="button"
        className="primary"
        disabled={isPending}
        onClick={() => {
          setPressedAt(Date.now());
          mutate();
        }}
      >
        {isPending ? `Checking plan usage... ${elapsed}s` : 'Check plan usage'}
      </button>
      {error && <p role="alert">Could not check plan usage: {error.message}</p>}
      {data && !data.ok && <p role="status">{data.message}</p>}
      {data?.ok && (
        <section aria-label="Plan usage">
          <p>Plan usage as of {formatClockSeconds(data.at)}</p>
          <ul>
            {data.lines.map((line) => (
              <li key={line.label}>
                {line.label}: {line.percent}% used, {line.reset === null ? 'reset time not read' : `resets ${line.reset}`}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
