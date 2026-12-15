import { useState } from 'react';
import { EXAMPLE, maxAway, prefixCost, warmthAfter, type HowItWorks as Numbers } from '../../core/howItWorks';
import { MINUTE, staysWarm, WINDOW_MS } from '../../core/keepWarm';
import { useReplay } from '../api/history';
import { CostGraph } from '../components/CostGraph';
import { Details, DetailsButton } from '../components/Details';
import { EarlyChange } from '../components/EarlyChange';
import { NoLogs } from '../components/NoLogs';
import { PrefixBlocks } from '../components/PrefixBlocks';
import { RequestTimeline } from '../components/RequestTimeline';
import { Tip } from '../components/Tip';
import { formatDuration, formatTokens, PREFIX_TIP, prefixCostTip, priceTip } from '../lib/format';
import { formatMoney } from '../../core/wording';
import { usePlayback } from '../lib/usePlayback';

const WINDOW_NAMES = { '5m': '5-minute', '1h': '1-hour' };
const CHANGED_AT = 3;

function Explainer({ how, isExample }: { how: Numbers; isExample: boolean }) {
  const [chosen, setMinutes] = useState(0);
  const max = maxAway(how.window);
  // New numbers can shorten the range (another window, or the example replaced); the slider stays on it.
  const minutes = Math.min(chosen, max);
  const playback = usePlayback(minutes, max, setMinutes);
  const windowName = `${WINDOW_NAMES[how.window]} window`;
  const isRead = staysWarm(minutes * MINUTE, how.window);
  const cost = prefixCost(how, minutes);
  const away = formatDuration(minutes * MINUTE);
  const prices = priceTip(how.model, how.price);

  return (
    <>
      <Details>
        <DetailsButton of="the prefix size and the cost after the time away" />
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
          <Tip tip={prefixCostTip(how.tokens, isRead, cost, prices)}>{formatMoney(cost, 2)}</Tip>.
        </p>
      </Details>
      <h2>The prefix, warm and cold</h2>
      <Details>
        <DetailsButton of="the prefix sizes and costs" />
        <PrefixBlocks tokens={how.tokens} isRead={isRead} warmth={warmthAfter(how.window, minutes)} cost={cost} coldCost={prefixCost(how, Infinity)} inputs={prices} />
      </Details>
      <h2>Your requests in order</h2>
      <p>
        {isExample ? 'A made-up row of requests' : 'Your requests on the cache timeline of that request'}, ending at the median request, and what the time away does to its window.
      </p>
      <RequestTimeline requests={how.requests} awayMinutes={minutes} />
      <h2>Cost of the next message</h2>
      <CostGraph windowMinutes={WINDOW_MS[how.window] / MINUTE} read={prefixCost(how, 0)} write={prefixCost(how, Infinity)} awayMinutes={minutes} inputs={`${formatTokens(how.tokens)} of prefix\n${prices}`} />
      <h2>Why the start of the prefix matters</h2>
      <Details>
        <DetailsButton of="the prefix sizes in this illustration" />
        <EarlyChange tokens={how.tokens} changedAt={CHANGED_AT} />
      </Details>
    </>
  );
}

export function HowItWorks() {
  const { data, isPending, error } = useReplay();

  if (isPending) return <><h1>How it works</h1><p role="status">Loading...</p></>;
  if (error) return <><h1>How it works</h1><p role="alert">Could not load the replay numbers: {error.message}</p></>;
  const mine = data.found ? data.replay.howItWorks : null;

  return (
    <section>
      <h1>How it works</h1>
      <p>A cache that goes cold makes the next message cost more: the whole prefix is written again instead of read. Drag the time away and watch it happen.</p>
      {!data.found && <NoLogs logDir={data.logDir} />}
      {!mine && <p className="empty">These are examples: there is no priced request in the history, so the screen uses made-up numbers.</p>}
      <Explainer how={mine ?? EXAMPLE} isExample={!mine} />
    </section>
  );
}
