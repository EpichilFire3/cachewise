import { useState } from 'react';
import { formatHourMinute } from '../../core/wording';
import { useCheckPlanUsage } from '../api/live';
import { useNow } from '../lib/useNow';
import { Icon } from './Icon';

// Behaviour 40: two bars. The answer also carries the week limits of single models, which are not drawn.
const DRAWN = new Set(['session', 'all models']);

/** The button that reads the subscription's plan usage on a press, and the answer to that press until the page is left. */
export function CheckPlanUsage() {
  const { mutate, isPending, data, error } = useCheckPlanUsage();
  const [pressedAt, setPressedAt] = useState(0);
  const elapsed = Math.max(0, Math.floor((useNow() - pressedAt) / 1000));
  return (
    <>
      <button
        type="button"
        className="with-icon"
        disabled={isPending}
        onClick={() => {
          setPressedAt(Date.now());
          mutate();
        }}
      >
        <Icon name="gauge" />
        {isPending ? `Checking plan usage... ${elapsed} s` : 'Check plan usage'}
      </button>
      {error && <p role="alert">Could not check plan usage: {error.message}</p>}
      {data && !data.ok && <p role="status">{data.message}</p>}
      {data?.ok && (
        <section aria-label="Plan usage">
          <p>Plan usage as of {formatHourMinute(data.at)}</p>
          {data.lines.filter((line) => DRAWN.has(line.label)).map((line) => (
            <label key={line.label} className="usage">
              {line.label.charAt(0).toUpperCase() + line.label.slice(1)} {line.percent}%, {line.reset === null ? 'reset time not read' : `resets ${line.reset}`}
              <progress max={100} value={line.percent} />
            </label>
          ))}
        </section>
      )}
    </>
  );
}
