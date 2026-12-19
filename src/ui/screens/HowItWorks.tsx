import { useState } from 'react';
import { EXAMPLE, maxAway, prefixCost, warmthAfter, type HowItWorks as Numbers } from '../../core/howItWorks';
import { MINUTE, staysWarm, WINDOW_MS } from '../../core/keepWarm';
import { useReplay } from '../api/history';
import { CostGraph } from '../components/CostGraph';
import { EarlyChange } from '../components/EarlyChange';
import { NoLogs } from '../components/NoLogs';
import { PrefixBlocks } from '../components/PrefixBlocks';
import { GuideHeading } from '../components/GuideHeading';
import { RequestTimeline } from '../components/RequestTimeline';
import { Tip } from '../components/Tip';
import { formatDuration, formatTokens, PREFIX_TIP, prefixCostTip, priceTip } from '../lib/format';
import { costStatement, WINDOW_NAMES } from '../../core/wording';
import { routeFragment } from '../lib/route';
import { usePlayback } from '../lib/usePlayback';

const CHANGED_AT = 3;

function Explainer({ how, isExample }: { how: Numbers; isExample: boolean }) {
  const [chosen, setMinutes] = useState(0);
  const max = maxAway(how.window);
  // New numbers can shorten the range (another window, or the example replaced); the slider stays on it.
  const minutes = Math.min(chosen, max);
  const playback = usePlayback(minutes, max, setMinutes);
  const windowName = WINDOW_NAMES[how.window];
  const isRead = staysWarm(minutes * MINUTE, how.window);
  const cost = prefixCost(how, minutes);
  const away = formatDuration(minutes * MINUTE);
  const prices = priceTip(how.model, how.price);

  return (
    <>
      <section className="panel">
        <p>
          {isExample ? 'Example numbers, not yours: ' : 'The request at the median prefix of the loaded history, the one the Replay curves use: '}
          <Tip tip={`${PREFIX_TIP}\n${prices}`}>{formatTokens(how.tokens)}</Tip> of prefix on {how.model}, {windowName}.
        </p>
        <div className="slider">
          <label htmlFor="time-away">Time away</label>
          <input
            id="time-away"
            type="range"
            min={0}
            max={max}
            step={1}
            value={minutes}
            aria-valuetext={away}
            onChange={(e) => {
              playback.pause();
              setMinutes(Number(e.target.value));
            }}
          />
          <output htmlFor="time-away">{away}</output>
          <button type="button" onClick={playback.toggle}>
            {playback.playing ? 'Pause' : 'Play'}
          </button>
        </div>
        <p role="status">
          After {away} away the next message {isRead ? 'finds the cache warm and reads the prefix from it' : `finds the cache cold and writes the prefix again`}:{' '}
          <Tip tip={prefixCostTip(how.tokens, isRead, cost, prices)}>{costStatement(how.tokens, cost, { form: 'full', decimals: 2 })}</Tip>.
        </p>
      </section>
      <section className="panel">
        <h2>The prefix, warm and cold, at API prices</h2>
        <PrefixBlocks tokens={how.tokens} isRead={isRead} warmth={warmthAfter(how.window, minutes)} cost={cost} coldCost={prefixCost(how, Infinity)} inputs={prices} />
      </section>
      <section className="panel">
        <h2>Your requests in order</h2>
        <p>
          {isExample ? 'A made-up row of requests' : 'Your requests on the cache timeline of that request'}, ending at the median request, and what the time away does to its window.
        </p>
        <RequestTimeline requests={how.requests} awayMinutes={minutes} />
      </section>
      <section className="panel">
        <h2>Cost of the next message at API prices</h2>
        <CostGraph windowMinutes={WINDOW_MS[how.window] / MINUTE} read={prefixCost(how, 0)} write={prefixCost(how, Infinity)} awayMinutes={minutes} tokens={how.tokens} inputs={`${formatTokens(how.tokens)} of prefix\n${prices}`} />
      </section>
      <section className="panel">
        <h2>Why the start of the prefix matters</h2>
        <EarlyChange tokens={how.tokens} changedAt={CHANGED_AT} />
      </section>
    </>
  );
}

/** The Guide's last section: the theory, with the loaded history's numbers or made-up ones. */
export function HowItWorks() {
  const { data, isPending, error } = useReplay();

  if (isPending) return <section className="panel"><GuideHeading section="how" /><p role="status">Loading...</p></section>;
  if (error) return <section className="panel"><GuideHeading section="how" /><p role="alert">Could not load the replay numbers: {error.message}</p></section>;
  const mine = data.found ? data.replay.howItWorks : null;

  return (
    <>
      <section className="panel">
        <GuideHeading section="how" />
        <p>A cache that goes cold makes the next message cost more: the whole prefix is written again instead of read. Drag the time away and watch it happen.</p>
        {!data.found && <NoLogs logDir={data.logDir} isInGuide />}
        {!mine && (
          <p className="empty">
            These are examples: there is no priced request in the history, so the screen uses made-up numbers. Run a session on a model that has a price and they become yours; <a href={routeFragment({ name: 'settings' })}>Settings</a>{' '}
            lists the models that have one.
          </p>
        )}
      </section>
      <Explainer how={mine ?? EXAMPLE} isExample={!mine} />
    </>
  );
}
